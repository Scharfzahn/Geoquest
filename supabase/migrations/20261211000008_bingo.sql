-- Copyright (C) 2026 CraftCode Studios
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Geoquest – Geo-Bingo (Modus „bingo“).
--
-- Ablauf: Lobby (Host legt Begriffe fest: Raster 3×3 bis 5×5) → „playing“ (alle erkunden Street View frei und machen
-- „Screenshots“ zu Begriffen) → „voting“ (jeder sieht die Bilder der anderen und stimmt mit Ja/Nein ab, ob der Begriff zu sehen ist)
-- → „finished“ (Auswertung). Ein „Screenshot“ ist nur ein Verweis (Panorama-ID + Blickrichtung + Zoom), kein Bild:
-- nichts wird kopiert oder gespeichert, die anderen sehen dasselbe Street-View-Bild live bei Google.
--
-- Wertung: Ein Bild zählt, wenn mindestens so viele Ja- wie Nein-Stimmen da sind (Gleichstand zählt, ohne Stimmen zählt es auch).
-- Punkte = 1 je anerkanntem Begriff + 2 je vollständiger Linie (Reihe, Spalte, Diagonale).
-- Bilder der anderen sind erst in der Abstimmung lesbar (Sicherheitsregeln), Stimmen nur die eigenen.

alter table public.games drop constraint games_mode_check;
alter table public.games add constraint games_mode_check check (mode in ('solo', 'party', 'duel', 'bingo'));
alter table public.games drop constraint games_status_check;
alter table public.games add constraint games_status_check check (status in ('lobby', 'playing', 'voting', 'finished'));

alter table public.games add column ends_at timestamptz;                 -- Ende der Suchphase (null = kein Zeitlimit)
alter table public.game_players add column done_at timestamptz;          -- „Ich bin fertig“ (Suchphase)
alter table public.game_players add column votes_done_at timestamptz;    -- „Abstimmung abgeschlossen“
alter table public.game_players add column bingo_found smallint not null default 0;
alter table public.game_players add column bingo_lines smallint not null default 0;

create table public.bingo_shots (
  id         uuid primary key default gen_random_uuid(),
  game_id    uuid not null references public.games (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  term_idx   smallint not null check (term_idx between 0 and 24),
  pano_id    text not null check (char_length(pano_id) between 1 and 200),
  lat        double precision not null,
  lng        double precision not null,
  heading    real not null,
  pitch      real not null,
  zoom       real not null,
  yes_votes  smallint,                       -- erst nach der Auswertung gesetzt
  no_votes   smallint,
  accepted   boolean,
  created_at timestamptz not null default now(),
  unique (game_id, user_id, term_idx)
);
alter table public.bingo_shots enable row level security;
create index bingo_shots_game_idx on public.bingo_shots (game_id);

create table public.bingo_votes (
  shot_id  uuid not null references public.bingo_shots (id) on delete cascade,
  voter_id uuid not null references public.profiles (id) on delete cascade,
  game_id  uuid not null references public.games (id) on delete cascade,
  ok       boolean not null,
  primary key (shot_id, voter_id)
);
alter table public.bingo_votes enable row level security;
create index bingo_votes_game_idx on public.bingo_votes (game_id);

-- Eigene Bilder immer; die der anderen erst in der Abstimmung und danach.
create policy bingo_shots_read on public.bingo_shots
  for select to authenticated using (
    public.is_game_member(game_id)
    and (user_id = auth.uid()
         or exists (select 1 from public.games g where g.id = game_id and g.status in ('voting', 'finished')))
  );
-- Stimmen: nur die eigenen (das Ergebnis steht danach in bingo_shots).
create policy bingo_votes_read on public.bingo_votes
  for select to authenticated using (public.is_game_member(game_id) and voter_id = auth.uid());

revoke all on public.bingo_shots, public.bingo_votes from anon, authenticated;
grant select on public.bingo_shots, public.bingo_votes to authenticated;

-- ---------------------------------------------------------------------------
-- Einstellungen: grid (3–5), terms (genau grid² Begriffe), time_limit_s (Suchzeit insgesamt, 0 = keine)
-- ---------------------------------------------------------------------------

-- Begriffe säubern: trimmen, Leerzeichen zusammenfassen, auf 40 Zeichen kürzen, Doppelte (ohne Groß/Klein) und Leere entfernen.
create function public._clean_terms(p jsonb, p_n int) returns jsonb
language plpgsql immutable set search_path = public
as $$
declare
  t text;
  k text;
  seen text[] := '{}';
  res jsonb := '[]'::jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'array' then
    return res;
  end if;
  for t in select jsonb_array_elements_text(p) loop
    t := left(regexp_replace(btrim(t), '\s+', ' ', 'g'), 40);
    k := lower(t);
    continue when t = '' or k = any (seen);
    seen := seen || k;
    res := res || to_jsonb(t);
    exit when jsonb_array_length(res) >= p_n;
  end loop;
  return res;
end;
$$;

create function public._clean_bingo_settings(p jsonb) returns jsonb
language sql immutable set search_path = public
as $$
  select jsonb_build_object(
    'grid', least(greatest(public._jnum(p, 'grid', 3), 3), 5)::int,
    'terms', public._clean_terms(p -> 'terms', ((least(greatest(public._jnum(p, 'grid', 3), 3), 5)::int) ^ 2)::int),
    'time_limit_s',
      case when public._jnum(p, 'time_limit_s', 1200) <= 0 then 0
           else least(greatest(public._jnum(p, 'time_limit_s', 1200), 60), 7200)::int end,
    'rounds', 0, 'moving', true, 'zooming', true, 'rotating', true, 'start_hp', 6000, 'teams', 0, 'team_scoring', 'best',
    'guess_countdown_s', 15, 'map_size_km', 14916.862
  );
$$;

create or replace function public._clean_settings(p_mode text, p jsonb) returns jsonb
language sql immutable set search_path = public
as $$
  select case when p_mode = 'bingo' then public._clean_bingo_settings(p) else
    jsonb_build_object(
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
    )
  end;
$$;

-- ---------------------------------------------------------------------------
-- Lobby: Modus zulassen (bis 12 Spieler), Verlassen im laufenden Spiel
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
  if p_mode not in ('solo', 'party', 'duel', 'bingo') then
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
            when 'bingo' then 12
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

-- ---------------------------------------------------------------------------
-- Ablauf (intern)
-- ---------------------------------------------------------------------------

-- Auswertung: Stimmen zählen, Punkte vergeben, Spiel beenden.
create function public._bingo_finish(p_game_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  pl record;
  sh record;
  grid int;
  cells boolean[];
  n_found int;
  n_lines int;
  i int;
  w uuid;
begin
  select * into g from public.games where id = p_game_id for update;
  if not found or g.status = 'finished' then
    return;
  end if;
  grid := coalesce((g.settings ->> 'grid')::int, 3);

  -- Ja ≥ Nein zählt (Gleichstand und „keine Stimme“ zählen auch)
  update public.bingo_shots s
     set yes_votes = v.y, no_votes = v.n, accepted = (v.y >= v.n)
    from (select s2.id,
                 count(bv.ok) filter (where bv.ok) as y,
                 count(bv.ok) filter (where not bv.ok) as n
            from public.bingo_shots s2
            left join public.bingo_votes bv on bv.shot_id = s2.id
           where s2.game_id = g.id
           group by s2.id) v
   where s.id = v.id;

  for pl in select user_id from public.game_players where game_id = g.id loop
    cells := array_fill(false, array[grid * grid]);
    for sh in select term_idx from public.bingo_shots where game_id = g.id and user_id = pl.user_id and accepted loop
      cells[sh.term_idx + 1] := true;
    end loop;
    select count(*) into n_found from unnest(cells) c where c;
    n_lines := 0;
    for i in 0 .. grid - 1 loop
      if (select bool_and(cells[i * grid + j + 1]) from generate_series(0, grid - 1) j) then n_lines := n_lines + 1; end if;
      if (select bool_and(cells[j * grid + i + 1]) from generate_series(0, grid - 1) j) then n_lines := n_lines + 1; end if;
    end loop;
    if (select bool_and(cells[j * grid + j + 1]) from generate_series(0, grid - 1) j) then n_lines := n_lines + 1; end if;
    if (select bool_and(cells[j * grid + (grid - 1 - j) + 1]) from generate_series(0, grid - 1) j) then n_lines := n_lines + 1; end if;
    update public.game_players
       set bingo_found = n_found, bingo_lines = n_lines, total_score = n_found + 2 * n_lines
     where game_id = g.id and user_id = pl.user_id;
  end loop;

  select user_id into w from public.game_players where game_id = g.id
   order by total_score desc, bingo_found desc, joined_at limit 1;

  update public.games set status = 'finished', finished_at = now(), winner_id = w where id = g.id;
  update public.profiles p set games_played = games_played + 1
    from public.game_players gp where gp.game_id = g.id and gp.user_id = p.id;
end;
$$;

-- Wechsel Suchphase → Abstimmung bzw. Abstimmung → Auswertung, sobald alle aktiven Spieler soweit sind.
create function public._bingo_advance(p_game_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
begin
  select * into g from public.games where id = p_game_id for update;
  if not found then
    return;
  end if;
  if g.status = 'playing' then
    if exists (select 1 from public.game_players where game_id = g.id and left_at is null and done_at is null) then
      return;
    end if;
    perform public._bingo_to_voting(g.id);
    select * into g from public.games where id = g.id;
  end if;
  if g.status = 'voting'
     and not exists (select 1 from public.game_players where game_id = g.id and left_at is null and votes_done_at is null) then
    perform public._bingo_finish(g.id);
  end if;
end;
$$;

create function public._bingo_to_voting(p_game_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
begin
  update public.games set status = 'voting' where id = p_game_id and status = 'playing';
  update public.game_players set done_at = coalesce(done_at, now()) where game_id = p_game_id;
  -- Wer nichts zum Abstimmen hat (keine Bilder der anderen), ist sofort fertig.
  update public.game_players gp set votes_done_at = coalesce(votes_done_at, now())
   where gp.game_id = p_game_id
     and not exists (select 1 from public.bingo_shots s where s.game_id = p_game_id and s.user_id <> gp.user_id);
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
  elsif g.mode = 'bingo' and g.status in ('playing', 'voting') then
    -- Wer geht, ist fertig; seine Bilder bleiben in der Abstimmung. Hostrolle geht an den Nächsten.
    update public.game_players
       set left_at = now(), done_at = coalesce(done_at, now()), votes_done_at = coalesce(votes_done_at, now())
     where game_id = g.id and user_id = auth.uid();
    if g.host_id = auth.uid() then
      select user_id into other from public.game_players
       where game_id = g.id and user_id <> auth.uid() and left_at is null order by joined_at limit 1;
      if other is not null then
        update public.games set host_id = other where id = g.id;
      end if;
    end if;
    if not exists (select 1 from public.game_players where game_id = g.id and left_at is null) then
      perform public._bingo_finish(g.id);
    else
      perform public._bingo_advance(g.id);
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
-- Öffentliche Funktionen
-- ---------------------------------------------------------------------------

-- Host startet: es müssen genau grid² Begriffe feststehen.
create function public.bingo_start(p_game_id uuid) returns public.games
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  tl int;
begin
  perform public._require_player();
  select * into g from public.games where id = p_game_id for update;
  if not found or g.host_id <> auth.uid() then
    raise exception 'Nur der Host kann das Spiel starten.';
  end if;
  if g.mode <> 'bingo' then
    raise exception 'Das ist kein Bingo-Spiel.';
  end if;
  if g.status <> 'lobby' then
    raise exception 'Das Spiel hat schon begonnen.';
  end if;
  if jsonb_array_length(coalesce(g.settings -> 'terms', '[]'::jsonb)) <> (g.settings ->> 'grid')::int ^ 2 then
    raise exception 'Es fehlen noch Begriffe für das Bingo-Feld.';
  end if;
  tl := coalesce((g.settings ->> 'time_limit_s')::int, 0);
  update public.games
     set status = 'playing', started_at = now(),
         ends_at = case when tl > 0 then now() + make_interval(secs => tl) end
   where id = g.id returning * into g;
  return g;
end;
$$;

-- „Screenshot“: Verweis auf das aktuelle Street-View-Bild (pro Begriff ein Bild, ein neues ersetzt das alte).
create function public.bingo_shot(p_game_id uuid, p_term int, p_pano text,
                                  p_lat double precision, p_lng double precision,
                                  p_heading double precision, p_pitch double precision, p_zoom double precision)
returns public.bingo_shots
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  me public.game_players;
  s public.bingo_shots;
begin
  perform public._require_player();
  select * into g from public.games where id = p_game_id for update;
  select * into me from public.game_players where game_id = p_game_id and user_id = auth.uid();
  if g.id is null or me.user_id is null then
    raise exception 'Du bist nicht in diesem Spiel.';
  end if;
  if g.mode <> 'bingo' or g.status <> 'playing' then
    raise exception 'Gerade kann kein Bild gespeichert werden.';
  end if;
  if me.left_at is not null or me.done_at is not null then
    raise exception 'Du bist schon fertig.';
  end if;
  if g.ends_at is not null and now() > g.ends_at + interval '3 seconds' then
    raise exception 'Die Zeit ist abgelaufen.';
  end if;
  if p_term is null or p_term < 0 or p_term >= (g.settings ->> 'grid')::int ^ 2 then
    raise exception 'Diesen Begriff gibt es nicht.';
  end if;
  if p_pano is null or btrim(p_pano) = '' or char_length(p_pano) > 200
     or p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180
     or p_heading is null or p_pitch is null or p_zoom is null then
    raise exception 'Ungültiges Bild.';
  end if;

  insert into public.bingo_shots (game_id, user_id, term_idx, pano_id, lat, lng, heading, pitch, zoom)
  values (g.id, auth.uid(), p_term, p_pano, p_lat, p_lng,
          ((p_heading::numeric % 360) + 360) % 360,
          least(greatest(p_pitch, -90), 90),
          least(greatest(p_zoom, 0), 8))
  on conflict (game_id, user_id, term_idx) do update
     set pano_id = excluded.pano_id, lat = excluded.lat, lng = excluded.lng,
         heading = excluded.heading, pitch = excluded.pitch, zoom = excluded.zoom, created_at = now()
  returning * into s;
  return s;
end;
$$;

create function public.bingo_remove_shot(p_game_id uuid, p_term int) returns void
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
begin
  perform public._require_player();
  select * into g from public.games where id = p_game_id for update;
  if not found or g.mode <> 'bingo' or g.status <> 'playing'
     or not exists (select 1 from public.game_players where game_id = g.id and user_id = auth.uid() and done_at is null and left_at is null) then
    raise exception 'Gerade kann kein Bild entfernt werden.';
  end if;
  delete from public.bingo_shots where game_id = g.id and user_id = auth.uid() and term_idx = p_term;
end;
$$;

-- „Ich bin fertig“ – sind alle fertig, beginnt die Abstimmung.
create function public.bingo_done(p_game_id uuid) returns public.games
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
begin
  perform public._require_player();
  select * into g from public.games where id = p_game_id for update;
  if not found or g.mode <> 'bingo' or not exists (select 1 from public.game_players where game_id = g.id and user_id = auth.uid()) then
    raise exception 'Du bist nicht in diesem Spiel.';
  end if;
  if g.status = 'playing' then
    update public.game_players set done_at = coalesce(done_at, now()) where game_id = g.id and user_id = auth.uid();
    perform public._bingo_advance(g.id);
  end if;
  select * into g from public.games where id = g.id;
  return g;
end;
$$;

-- Suchphase beenden: Host jederzeit (p_force), sonst jeder, sobald die Zeit um ist (2 s Nachfrist). Zu früh = nichts passiert.
create function public.bingo_end_play(p_game_id uuid, p_force boolean default false) returns public.games
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
begin
  perform public._require_player();
  select * into g from public.games where id = p_game_id for update;
  if not found or g.mode <> 'bingo' or not exists (select 1 from public.game_players where game_id = g.id and user_id = auth.uid()) then
    raise exception 'Du bist nicht in diesem Spiel.';
  end if;
  if g.status = 'playing' then
    if p_force then
      if g.host_id <> auth.uid() then
        raise exception 'Nur der Host kann die Suche beenden.';
      end if;
    elsif g.ends_at is null or now() < g.ends_at + interval '2 seconds' then
      return g;
    end if;
    perform public._bingo_to_voting(g.id);
    perform public._bingo_advance(g.id);
  end if;
  select * into g from public.games where id = g.id;
  return g;
end;
$$;

-- Abstimmen (p_ok null = Stimme zurücknehmen). Nicht über die eigenen Bilder.
create function public.bingo_vote(p_shot_id uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public
as $$
declare
  s public.bingo_shots;
  g public.games;
begin
  perform public._require_player();
  select * into s from public.bingo_shots where id = p_shot_id;
  if not found then
    raise exception 'Dieses Bild gibt es nicht.';
  end if;
  select * into g from public.games where id = s.game_id for update;
  if not exists (select 1 from public.game_players where game_id = g.id and user_id = auth.uid() and left_at is null) then
    raise exception 'Du bist nicht in diesem Spiel.';
  end if;
  if g.status <> 'voting' then
    raise exception 'Gerade wird nicht abgestimmt.';
  end if;
  if s.user_id = auth.uid() then
    raise exception 'Über deine eigenen Bilder stimmst du nicht ab.';
  end if;
  if exists (select 1 from public.game_players where game_id = g.id and user_id = auth.uid() and votes_done_at is not null) then
    raise exception 'Du hast die Abstimmung schon abgeschlossen.';
  end if;
  if p_ok is null then
    delete from public.bingo_votes where shot_id = s.id and voter_id = auth.uid();
  else
    insert into public.bingo_votes (shot_id, voter_id, game_id, ok) values (s.id, auth.uid(), g.id, p_ok)
    on conflict (shot_id, voter_id) do update set ok = excluded.ok;
  end if;
end;
$$;

create function public.bingo_votes_done(p_game_id uuid) returns public.games
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
begin
  perform public._require_player();
  select * into g from public.games where id = p_game_id for update;
  if not found or g.mode <> 'bingo' or not exists (select 1 from public.game_players where game_id = g.id and user_id = auth.uid()) then
    raise exception 'Du bist nicht in diesem Spiel.';
  end if;
  if g.status = 'voting' then
    update public.game_players set votes_done_at = coalesce(votes_done_at, now()) where game_id = g.id and user_id = auth.uid();
    perform public._bingo_advance(g.id);
  end if;
  select * into g from public.games where id = g.id;
  return g;
end;
$$;

-- Host: Abstimmung sofort beenden (z. B. wenn jemand nicht mehr da ist).
create function public.bingo_end_voting(p_game_id uuid) returns public.games
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
begin
  perform public._require_player();
  select * into g from public.games where id = p_game_id for update;
  if not found or g.mode <> 'bingo' or g.host_id <> auth.uid() then
    raise exception 'Nur der Host kann die Abstimmung beenden.';
  end if;
  if g.status = 'voting' then
    perform public._bingo_finish(g.id);
  end if;
  select * into g from public.games where id = g.id;
  return g;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rechte
-- ---------------------------------------------------------------------------

revoke all on function public._clean_terms(jsonb, int) from public, anon, authenticated;
revoke all on function public._clean_bingo_settings(jsonb) from public, anon, authenticated;
revoke all on function public._bingo_finish(uuid) from public, anon, authenticated;
revoke all on function public._bingo_advance(uuid) from public, anon, authenticated;
revoke all on function public._bingo_to_voting(uuid) from public, anon, authenticated;

revoke all on function public.bingo_start(uuid) from public, anon;
revoke all on function public.bingo_shot(uuid, int, text, double precision, double precision, double precision, double precision, double precision) from public, anon;
revoke all on function public.bingo_remove_shot(uuid, int) from public, anon;
revoke all on function public.bingo_done(uuid) from public, anon;
revoke all on function public.bingo_end_play(uuid, boolean) from public, anon;
revoke all on function public.bingo_vote(uuid, boolean) from public, anon;
revoke all on function public.bingo_votes_done(uuid) from public, anon;
revoke all on function public.bingo_end_voting(uuid) from public, anon;
grant execute on function public.bingo_start(uuid) to authenticated;
grant execute on function public.bingo_shot(uuid, int, text, double precision, double precision, double precision, double precision, double precision) to authenticated;
grant execute on function public.bingo_remove_shot(uuid, int) to authenticated;
grant execute on function public.bingo_done(uuid) to authenticated;
grant execute on function public.bingo_end_play(uuid, boolean) to authenticated;
grant execute on function public.bingo_vote(uuid, boolean) to authenticated;
grant execute on function public.bingo_votes_done(uuid) to authenticated;
grant execute on function public.bingo_end_voting(uuid) to authenticated;
