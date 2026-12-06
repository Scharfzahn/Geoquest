-- Copyright (C) 2026 CraftCode Studios
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Duell: Jede Seite (Spieler bzw. Team) hat einen EIGENEN Schadens-Multiplikator.
--  * Start ×1. Wer eine Runde gewinnt (besserer Wert), dessen Multiplikator steigt um 0,5 – ab der NÄCHSTEN Runde.
--  * Wer eine Runde verliert, fällt auf ×1 zurück. Unentschieden ändert nichts.
--  * Schaden = (bester Wert − Wert des Verlierers) × Multiplikator des GEWINNERS zu Beginn der Runde.
--  * Der frühere Rundenmultiplikator (alle zwei Runden höher, für alle gleich) entfällt (rounds.multiplier bleibt 1).
-- Außerdem: finish_round löst eine Runde nach Zeitablauf erst 2 s später auf (statt 1 s früher),
-- damit der automatisch abgegebene Pin (submit_guess nimmt Tipps bis 3 s nach Ablauf an) noch zählt.

alter table public.game_players add column multiplier numeric(4,1) not null default 1;
-- Multiplikator der Person (bzw. ihres Teams) zu Beginn der Runde, in der sie getippt hat (nur Duell)
alter table public.guesses add column multiplier numeric(4,1);

-- Pro Seite (Team-Duell: Team, sonst Spieler): bester Wert und Multiplikator zu Rundenbeginn.
create function public._round_sides(p_round_id uuid, p_teams boolean)
returns table (k text, s int, m numeric)
language sql stable security definer set search_path = public
as $$
  select case when p_teams then gp.team::text else gp.user_id::text end,
         max(gu.score)::int,
         max(gu.multiplier)
    from public.guesses gu
    join public.rounds r on r.id = gu.round_id
    join public.game_players gp on gp.game_id = r.game_id and gp.user_id = gu.user_id
   where gu.round_id = p_round_id
   group by 1;
$$;
revoke all on function public._round_sides(uuid, boolean) from public, anon, authenticated;

create or replace function public._start_round(p_game_id uuid, p_round_no int, p_lat double precision,
                                               p_lng double precision, p_pano text)
returns public.rounds
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  r public.rounds;
  tl int;
begin
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Ungültiger Ort.';
  end if;
  select * into g from public.games where id = p_game_id;
  tl := coalesce((g.settings ->> 'time_limit_s')::int, 0);
  insert into public.rounds (game_id, round_no, lat, lng, pano_id, multiplier, ends_at)
  values (p_game_id, p_round_no, p_lat, p_lng, left(p_pano, 200), 1,
          case when tl > 0 then now() + make_interval(secs => tl) end)
  returning * into r;
  update public.games set current_round = p_round_no where id = p_game_id;
  return r;
end;
$$;

create or replace function public._finish_round(p_round_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
declare
  r public.rounds;
  g public.games;
  nt int;
  best int;
  nwin int;
  win_key text;
  win_mult numeric;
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

  if g.mode = 'duel' then
    -- Multiplikator jeder Seite zu Beginn dieser Runde festhalten
    update public.guesses gu set multiplier = gp.multiplier
      from public.game_players gp
     where gu.round_id = r.id and gp.game_id = r.game_id and gp.user_id = gu.user_id;

    select max(s) into best from public._round_sides(r.id, nt >= 2);
    select count(*) into nwin from public._round_sides(r.id, nt >= 2) where s = best;

    if nwin = 1 then
      select k, m into win_key, win_mult from public._round_sides(r.id, nt >= 2) where s = best;
      -- Schaden für alle Tipps der unterlegenen Seite (Team: alle Mitglieder tragen denselben Wert)
      update public.guesses gu
         set damage = round((best - sd.s) * win_mult)::int
        from public.game_players gp, public._round_sides(r.id, nt >= 2) sd
       where gu.round_id = r.id and gp.game_id = r.game_id and gp.user_id = gu.user_id
         and sd.k = (case when nt >= 2 then gp.team::text else gp.user_id::text end)
         and sd.k <> win_key;
      update public.game_players gp
         set hp = greatest(0, gp.hp - gu.damage)
        from public.guesses gu
       where gu.round_id = r.id and gu.user_id = gp.user_id and gp.game_id = r.game_id and gu.damage > 0;
      -- Gewinner +0,5, Verlierer zurück auf ×1 (gilt ab der nächsten Runde)
      update public.game_players gp
         set multiplier = case when (case when nt >= 2 then gp.team::text else gp.user_id::text end) = win_key
                               then gp.multiplier + 0.5 else 1 end
       where gp.game_id = r.game_id;
    end if;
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

create or replace function public.finish_round(p_round_id uuid, p_force boolean default false) returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  r public.rounds;
  g public.games;
  gid uuid;
  n_guess int;
  n_players int;
begin
  perform public._require_player();
  select game_id into gid from public.rounds where id = p_round_id;
  if gid is null then
    return false;
  end if;
  select * into g from public.games where id = gid for update;
  select * into r from public.rounds where id = p_round_id;
  if not exists (select 1 from public.game_players where game_id = g.id and user_id = auth.uid()) then
    raise exception 'Du bist nicht in diesem Spiel.';
  end if;
  if r.finished_at is not null then
    return true;
  end if;
  select count(*) into n_guess from public.guesses gu2
    join public.game_players gp2 on gp2.game_id = r.game_id and gp2.user_id = gu2.user_id
   where gu2.round_id = r.id and gp2.left_at is null;
  select count(*) into n_players from public.game_players where game_id = g.id and left_at is null;

  -- Nach Zeitablauf 2 s Spielraum: Ein beim Ablauf automatisch abgegebener Pin soll noch ankommen.
  if n_guess >= n_players
     or (r.ends_at is not null and now() >= r.ends_at + interval '2 seconds')
     or (p_force and g.host_id = auth.uid()) then
    perform public._finish_round(r.id);
    return true;
  end if;
  return false;
end;
$$;
