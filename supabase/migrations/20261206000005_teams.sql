-- Copyright (C) 2026 CraftCode Studios
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Teams (wie die Team-Duelle bei GeoGuessr, dazu Teams im Party-Modus).
--
-- Jeder spielt für sich und gibt seinen eigenen Tipp ab; gewertet wird pro Team:
--  * Team-Duell (settings.teams = 2): zwei Teams mit gemeinsamen Lebenspunkten (alle Mitglieder tragen denselben
--    hp-Wert). Pro Runde zählt der BESTE Tipp jedes Teams. Das schlechtere Team verliert
--    (bester Tipp des besseren Teams − eigener bester Tipp) × Multiplikator. Nach dem ersten Tipp (egal von wem)
--    bleiben allen anderen guess_countdown_s Sekunden. Wer geht, lässt sein Team weiterspielen; geht der Letzte
--    eines Teams, gibt das Team auf.
--  * Party mit Teams (settings.teams = 2–4): feste Rundenzahl wie bisher. Teamwertung je Runde:
--    settings.team_scoring = 'best' (bester Tipp des Teams) oder 'avg' (gerundeter Durchschnitt der Mitglieder).
--    Team-Gesamt = Summe der Rundenwerte. games.winner_team = Siegerteam; winner_id bleibt der beste Einzelspieler.
-- Teams werden in der Lobby gewählt (set_team); Beitretende kommen automatisch ins kleinste Team.

alter table public.game_players add column team smallint check (team between 1 and 4);
alter table public.games add column winner_team smallint check (winner_team between 1 and 4);
-- Wer ein Team-Duell verlassen hat (das Team spielt weiter, der Client zeigt ihn ausgegraut).
alter table public.game_players add column left_at timestamptz;

-- ---------------------------------------------------------------------------
-- Einstellungen: teams (Party 0/2/3/4, Duell 0/2), team_scoring (nur Party: best/avg)
-- ---------------------------------------------------------------------------

create or replace function public._clean_settings(p_mode text, p jsonb) returns jsonb
language sql immutable set search_path = public
as $$
  select jsonb_build_object(
    'rounds',
      case when p_mode = 'duel' then 0
           else least(greatest(public._jnum(p, 'rounds', 5), 1), 20)::int end,
    'time_limit_s',
      case when public._jnum(p, 'time_limit_s', case p_mode when 'party' then 120 when 'duel' then 180 else 0 end) <= 0 then 0
           else least(greatest(public._jnum(p, 'time_limit_s', 120), 10), 600)::int end,
    'moving',   public._jbool(p, 'moving', true),
    'zooming',  public._jbool(p, 'zooming', true),
    'rotating', public._jbool(p, 'rotating', true),
    'start_hp',
      case when p_mode = 'duel'
           then (round(least(greatest(public._jnum(p, 'start_hp', 6000), 1000), 20000) / 100) * 100)::int
           else 6000 end,
    'teams',
      case when p_mode = 'party' then
             case when public._jnum(p, 'teams', 0) < 2 then 0 else least(public._jnum(p, 'teams', 0), 4)::int end
           when p_mode = 'duel' then
             case when public._jnum(p, 'teams', 0) >= 2 then 2 else 0 end
           else 0 end,
    'team_scoring',
      case when p_mode = 'party' and p ->> 'team_scoring' = 'avg' then 'avg' else 'best' end,
    'guess_countdown_s', 15,
    'map_size_km', 14916.862
  );
$$;

-- ---------------------------------------------------------------------------
-- Team-Helfer (intern)
-- ---------------------------------------------------------------------------

-- Team mit den wenigsten Mitgliedern (bei Gleichstand das mit der kleinsten Nummer).
create function public._smallest_team(p_game_id uuid, p_teams int) returns int
language sql stable set search_path = public
as $$
  select t from generate_series(1, p_teams) t
  order by (select count(*) from public.game_players gp where gp.game_id = p_game_id and gp.team = t), t
  limit 1;
$$;

-- Teams aufräumen: ohne Teams alle auf null; mit Teams kommt jeder ohne (gültiges) Team ins kleinste Team.
create function public._assign_teams(p_game_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
declare
  n int;
  p record;
begin
  select coalesce((settings ->> 'teams')::int, 0) into n from public.games where id = p_game_id;
  if n < 2 then
    update public.game_players set team = null where game_id = p_game_id and team is not null;
    return;
  end if;
  update public.game_players set team = null where game_id = p_game_id and team > n;
  for p in select user_id from public.game_players where game_id = p_game_id and team is null order by joined_at loop
    update public.game_players set team = public._smallest_team(p_game_id, n)
     where game_id = p_game_id and user_id = p.user_id;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Lobby
-- ---------------------------------------------------------------------------

create or replace function public.create_game(p_mode text, p_settings jsonb default '{}'::jsonb)
returns public.games
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  s jsonb;
begin
  perform public._require_player();
  if p_mode not in ('solo', 'party', 'duel') then
    raise exception 'Unbekannter Spielmodus.';
  end if;
  s := public._clean_settings(p_mode, coalesce(p_settings, '{}'::jsonb));

  insert into public.games (code, host_id, mode, settings)
  values (public._new_code(), auth.uid(), p_mode, s)
  returning * into g;

  insert into public.game_players (game_id, user_id, hp)
  values (g.id, auth.uid(), case when p_mode = 'duel' then (s ->> 'start_hp')::int end);
  perform public._assign_teams(g.id);
  return g;
end;
$$;

create or replace function public.join_game(p_code text) returns public.games
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  n int;
  maxp int;
begin
  perform public._require_player();
  select * into g from public.games where code = upper(trim(p_code)) for update;
  if not found then
    raise exception 'Diesen Raum gibt es nicht.';
  end if;
  if exists (select 1 from public.game_players where game_id = g.id and user_id = auth.uid()) then
    return g;   -- schon drin (z. B. Seite neu geladen)
  end if;
  if g.status <> 'lobby' then
    raise exception 'Das Spiel läuft schon oder ist vorbei.';
  end if;
  maxp := case g.mode
            when 'solo' then 1
            when 'duel' then case when coalesce((g.settings ->> 'teams')::int, 0) >= 2 then 8 else 2 end
            else 20 end;
  select count(*) into n from public.game_players where game_id = g.id;
  if n >= maxp then
    raise exception 'Der Raum ist voll.';
  end if;
  insert into public.game_players (game_id, user_id, hp)
  values (g.id, auth.uid(), case when g.mode = 'duel' then (g.settings ->> 'start_hp')::int end);
  perform public._assign_teams(g.id);
  return g;
end;
$$;

create or replace function public.update_settings(p_game_id uuid, p_settings jsonb) returns public.games
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  s jsonb;
  n int;
begin
  perform public._require_player();
  select * into g from public.games where id = p_game_id for update;
  if not found or g.host_id <> auth.uid() then
    raise exception 'Nur der Host kann die Einstellungen ändern.';
  end if;
  if g.status <> 'lobby' then
    raise exception 'Das Spiel hat schon begonnen.';
  end if;
  s := public._clean_settings(g.mode, coalesce(p_settings, '{}'::jsonb));
  -- Vom Team-Duell zurück auf 1 gegen 1 geht nur mit höchstens zwei Spielern
  select count(*) into n from public.game_players where game_id = g.id;
  if g.mode = 'duel' and (s ->> 'teams')::int = 0 and n > 2 then
    raise exception 'Im Raum sind mehr als zwei Spieler – dafür braucht es das Team-Duell.';
  end if;
  update public.games set settings = s where id = g.id returning * into g;
  perform public._assign_teams(g.id);
  return g;
end;
$$;

-- Team wählen (Lobby): jeder für sich selbst, der Host auch für andere.
create function public.set_team(p_game_id uuid, p_user_id uuid, p_team int) returns void
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  n int;
begin
  perform public._require_player();
  select * into g from public.games where id = p_game_id for update;
  if not found or not exists (select 1 from public.game_players where game_id = g.id and user_id = auth.uid()) then
    raise exception 'Du bist nicht in diesem Spiel.';
  end if;
  if g.status <> 'lobby' then
    raise exception 'Das Spiel hat schon begonnen.';
  end if;
  n := coalesce((g.settings ->> 'teams')::int, 0);
  if n < 2 then
    raise exception 'In diesem Raum wird ohne Teams gespielt.';
  end if;
  if p_team is null or p_team < 1 or p_team > n then
    raise exception 'Dieses Team gibt es nicht.';
  end if;
  if coalesce(p_user_id, auth.uid()) <> auth.uid() and g.host_id <> auth.uid() then
    raise exception 'Nur der Host kann andere Spieler einteilen.';
  end if;
  update public.game_players set team = p_team
   where game_id = g.id and user_id = coalesce(p_user_id, auth.uid());
  if not found then
    raise exception 'Diesen Spieler gibt es in diesem Raum nicht.';
  end if;
end;
$$;

create or replace function public.leave_game(p_game_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  other uuid;
  my_team int;
begin
  perform public._require_player();
  select * into g from public.games where id = p_game_id for update;
  if not found or not exists (select 1 from public.game_players where game_id = g.id and user_id = auth.uid()) then
    return;
  end if;

  if g.status = 'lobby' then
    delete from public.game_players where game_id = g.id and user_id = auth.uid();
    select user_id into other from public.game_players where game_id = g.id order by joined_at limit 1;
    if other is null then
      delete from public.games where id = g.id;
    elsif g.host_id = auth.uid() then
      update public.games set host_id = other where id = g.id;
    end if;
  elsif g.status = 'playing' and g.mode = 'duel' and coalesce((g.settings ->> 'teams')::int, 0) >= 2 then
    -- Team-Duell: Das Team spielt ohne den Gehenden weiter. Ist er der Letzte seines Teams, gibt das Team auf.
    select team into my_team from public.game_players where game_id = g.id and user_id = auth.uid();
    update public.game_players set left_at = now() where game_id = g.id and user_id = auth.uid();
    if not exists (select 1 from public.game_players
                    where game_id = g.id and team = my_team and user_id <> auth.uid() and left_at is null) then
      update public.game_players set hp = 0 where game_id = g.id and team = my_team;
      perform public._finish_game(g.id);
    end if;
  elsif g.status = 'playing' and g.mode = 'duel' then
    -- Aufgeben: der Gegner gewinnt.
    update public.game_players set hp = 0 where game_id = g.id and user_id = auth.uid();
    perform public._finish_game(g.id);
  elsif g.status = 'playing' and g.mode = 'party' and g.host_id = auth.uid() then
    -- Host-Wechsel: nächster Mitspieler nach Beitrittszeit
    select user_id into other from public.game_players
     where game_id = g.id and user_id <> auth.uid() order by joined_at limit 1;
    if other is not null then
      update public.games set host_id = other where id = g.id;
    end if;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Start
-- ---------------------------------------------------------------------------

create or replace function public.start_game(p_game_id uuid, p_lat double precision, p_lng double precision,
                                             p_pano text default null)
returns public.rounds
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  n int;
  nt int;
  filled int;
  r public.rounds;
begin
  perform public._require_player();
  select * into g from public.games where id = p_game_id for update;
  if not found or g.host_id <> auth.uid() then
    raise exception 'Nur der Host kann das Spiel starten.';
  end if;
  if g.status <> 'lobby' then
    raise exception 'Das Spiel hat schon begonnen.';
  end if;
  perform public._assign_teams(g.id);
  nt := coalesce((g.settings ->> 'teams')::int, 0);
  select count(*) into n from public.game_players where game_id = g.id;
  select count(distinct team) into filled from public.game_players where game_id = g.id and team is not null;
  if g.mode = 'duel' and nt = 0 and n <> 2 then
    raise exception 'Für ein Duell braucht es genau zwei Spieler.';
  end if;
  if g.mode = 'duel' and nt >= 2 and filled < 2 then
    raise exception 'In jedem Team muss mindestens ein Spieler sein.';
  end if;
  if g.mode = 'party' and nt >= 2 and filled < 2 then
    raise exception 'Für Teams müssen mindestens zwei Teams besetzt sein.';
  end if;
  if g.mode = 'duel' then
    update public.game_players set hp = (g.settings ->> 'start_hp')::int where game_id = g.id;
  end if;
  update public.games set status = 'playing', started_at = now() where id = g.id;
  r := public._start_round(g.id, 1, p_lat, p_lng, p_pano);
  return r;
end;
$$;

-- ---------------------------------------------------------------------------
-- Auflösen und Spielende
-- ---------------------------------------------------------------------------

create or replace function public._finish_round(p_round_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
declare
  r public.rounds;
  g public.games;
  mx int;
  nt int;
begin
  select * into r from public.rounds where id = p_round_id for update;
  if r.finished_at is not null then
    return;
  end if;
  select * into g from public.games where id = r.game_id;
  nt := coalesce((g.settings ->> 'teams')::int, 0);

  insert into public.guesses (round_id, game_id, user_id, timed_out, score)
  select r.id, r.game_id, gp.user_id, true, 0
    from public.game_players gp
   where gp.game_id = r.game_id
     and not exists (select 1 from public.guesses x where x.round_id = r.id and x.user_id = gp.user_id);

  if g.mode = 'duel' and nt >= 2 then
    -- Team-Duell: Teamwert = bester Tipp des Teams; das schlechtere Team verliert die Differenz × Multiplikator.
    with ts as (
      select gp.team, max(gu.score) as s
        from public.guesses gu
        join public.game_players gp on gp.game_id = r.game_id and gp.user_id = gu.user_id
       where gu.round_id = r.id
       group by gp.team
    )
    update public.guesses gu
       set damage = round(((select max(s) from ts) - ts.s) * r.multiplier)::int
      from public.game_players gp, ts
     where gu.round_id = r.id and gp.game_id = r.game_id and gp.user_id = gu.user_id and ts.team = gp.team;
    update public.game_players gp
       set hp = greatest(0, gp.hp - d.dmg)
      from (select gp2.team, max(gu.damage) as dmg
              from public.guesses gu
              join public.game_players gp2 on gp2.game_id = r.game_id and gp2.user_id = gu.user_id
             where gu.round_id = r.id
             group by gp2.team) d
     where gp.game_id = r.game_id and gp.team = d.team;
  elsif g.mode = 'duel' then
    select coalesce(max(score), 0) into mx from public.guesses where round_id = r.id;
    -- Wer weniger Punkte hat als der Beste, verliert (Differenz × Multiplikator) Lebenspunkte.
    update public.guesses set damage = round((mx - score) * r.multiplier)::int where round_id = r.id;
    update public.game_players gp
       set hp = greatest(0, gp.hp - gu.damage)
      from public.guesses gu
     where gu.round_id = r.id and gu.user_id = gp.user_id and gp.game_id = r.game_id;
  end if;

  update public.rounds set finished_at = now() where id = r.id;

  if g.mode = 'duel' then
    if exists (select 1 from public.game_players where game_id = g.id and hp <= 0) then
      perform public._finish_game(g.id);
    end if;
  elsif r.round_no >= coalesce((g.settings ->> 'rounds')::int, 5) then
    perform public._finish_game(g.id);
  end if;
end;
$$;

create or replace function public._finish_game(p_game_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  w uuid;
  wt int;
  nt int;
begin
  select * into g from public.games where id = p_game_id for update;
  if g.status = 'finished' then
    return;
  end if;
  nt := coalesce((g.settings ->> 'teams')::int, 0);

  if g.mode = 'duel' and nt >= 2 then
    -- Siegerteam: mehr Lebenspunkte, bei Gleichstand mehr Punkte insgesamt
    select team into wt from public.game_players where game_id = g.id
     group by team order by max(hp) desc, sum(total_score) desc, team limit 1;
    select user_id into w from public.game_players where game_id = g.id and team = wt
     order by total_score desc, joined_at limit 1;
  elsif g.mode = 'duel' then
    select user_id into w from public.game_players where game_id = g.id order by hp desc, total_score desc, joined_at limit 1;
  else
    select user_id into w from public.game_players where game_id = g.id order by total_score desc, joined_at limit 1;
    if nt >= 2 then
      -- Party mit Teams: Summe der Teamwerte je Runde (bester Tipp oder gerundeter Durchschnitt)
      select t.team into wt
        from (select gp.team, gu.round_id,
                     case when g.settings ->> 'team_scoring' = 'avg' then round(avg(gu.score))::int else max(gu.score) end as s
                from public.guesses gu
                join public.game_players gp on gp.game_id = g.id and gp.user_id = gu.user_id
               where gu.game_id = g.id and gp.team is not null
               group by gp.team, gu.round_id) t
       group by t.team
       order by sum(t.s) desc, t.team
       limit 1;
    end if;
  end if;

  update public.games set status = 'finished', finished_at = now(), winner_id = w, winner_team = wt where id = g.id;

  if g.mode = 'duel' then
    update public.profiles p
       set duels_played = duels_played + 1,
           duels_won = duels_won + (case when (wt is not null and gp.team = wt) or (wt is null and p.id = w) then 1 else 0 end)
      from public.game_players gp
     where gp.game_id = g.id and gp.user_id = p.id;
  else
    update public.profiles p
       set games_played = games_played + 1,
           total_points = total_points + gp.total_score,
           best_game = greatest(best_game, gp.total_score)
      from public.game_players gp
     where gp.game_id = g.id and gp.user_id = p.id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rechte: Helfer bleiben intern, set_team ist für angemeldete Spieler
-- ---------------------------------------------------------------------------

revoke all on function public._smallest_team(uuid, int) from public, anon, authenticated;
revoke all on function public._assign_teams(uuid) from public, anon, authenticated;
revoke all on function public.set_team(uuid, uuid, int) from public, anon;
grant execute on function public.set_team(uuid, uuid, int) to authenticated;
