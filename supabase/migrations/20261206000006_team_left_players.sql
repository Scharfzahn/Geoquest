-- Copyright (C) 2026 CraftCode Studios
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Geoquest – Team-Duell: Wer das Spiel verlassen hat (game_players.left_at), blockiert keine Runde mehr.
-- submit_guess / finish_round zählen nur noch aktive Spieler; wer gegangen ist, kann nicht mehr tippen.

create or replace function public.submit_guess(p_round_id uuid, p_lat double precision, p_lng double precision)
returns public.guesses
language plpgsql security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  gid uuid;
  r public.rounds;
  g public.games;
  gu public.guesses;
  d double precision;
  s int;
  n_guess int;
  n_players int;
begin
  perform public._require_player();
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Ungültiger Tipp.';
  end if;

  select game_id into gid from public.rounds where id = p_round_id;
  if gid is null then
    raise exception 'Diese Runde gibt es nicht.';
  end if;
  select * into g from public.games where id = gid for update;       -- Reihenfolge sichern
  select * into r from public.rounds where id = p_round_id;
  if not exists (select 1 from public.game_players where game_id = g.id and user_id = uid) then
    raise exception 'Du bist nicht in diesem Spiel.';
  end if;
  if exists (select 1 from public.game_players where game_id = g.id and user_id = uid and left_at is not null) then
    raise exception 'Du hast das Spiel verlassen.';
  end if;
  if g.status <> 'playing' or r.finished_at is not null or r.round_no <> g.current_round then
    raise exception 'Die Runde ist schon vorbei.';
  end if;
  if r.ends_at is not null and now() > r.ends_at + interval '3 seconds' then
    raise exception 'Die Zeit ist abgelaufen.';
  end if;
  if exists (select 1 from public.guesses where round_id = r.id and user_id = uid) then
    raise exception 'Du hast in dieser Runde schon geraten.';
  end if;

  d := public._distance_m(r.lat, r.lng, p_lat, p_lng);
  s := public._score(d, (g.settings ->> 'map_size_km')::double precision);

  insert into public.guesses (round_id, game_id, user_id, lat, lng, distance_m, score)
  values (r.id, g.id, uid, p_lat, p_lng, d, s)
  returning * into gu;

  update public.game_players
     set total_score = total_score + s, guessed_round = r.round_no
   where game_id = g.id and user_id = uid;

  select count(*) into n_guess from public.guesses gu2
    join public.game_players gp2 on gp2.game_id = r.game_id and gp2.user_id = gu2.user_id
   where gu2.round_id = r.id and gp2.left_at is null;
  select count(*) into n_players from public.game_players where game_id = g.id and left_at is null;

  -- Duell: Nach dem ersten Tipp bleiben dem Gegner nur noch wenige Sekunden.
  if g.mode = 'duel' and n_guess = 1 and n_players > 1 then
    update public.rounds
       set ends_at = least(coalesce(ends_at, 'infinity'::timestamptz),
                           now() + make_interval(secs => coalesce((g.settings ->> 'guess_countdown_s')::int, 15)))
     where id = r.id;
  end if;

  if n_guess >= n_players then
    perform public._finish_round(r.id);
  end if;
  return gu;
end;
$$;

-- Runde auflösen, wenn sie fällig ist (Zeit um oder alle haben geraten).
-- Jeder Mitspieler darf das auslösen – so klappt es auch, wenn einer die Seite schließt.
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

  if n_guess >= n_players
     or (r.ends_at is not null and now() >= r.ends_at - interval '1 second')
     or (p_force and g.host_id = auth.uid()) then
    perform public._finish_round(r.id);
    return true;
  end if;
  return false;
end;
$$;
