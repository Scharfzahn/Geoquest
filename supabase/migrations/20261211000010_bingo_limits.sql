-- Copyright (C) 2026 CraftCode Studios
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Geo-Bingo: (1) settings.max_per_country (0 = unbegrenzt, sonst 1–25 Bilder je Land; wird im Browser durchgesetzt),
-- (2) Nachspielzeit: Bilder werden noch 8 s nach Ablauf der Suchzeit angenommen, die Abstimmung beginnt frühestens 10 s danach
--     (vorher 3 s / 2 s – wer am Ende noch einen Begriff eintrug, kam oft zu spät).

create or replace function public._clean_bingo_settings(p jsonb) returns jsonb
language sql immutable set search_path = public
as $$
  with c as (
    select coalesce(jsonb_agg(code order by code), '[]'::jsonb) as list
    from (
      select distinct upper(v) as code
      from jsonb_array_elements_text(
        case when jsonb_typeof(p -> 'countries') = 'array' then p -> 'countries' else '[]'::jsonb end
      ) as v
      where upper(v) ~ '^[A-Z]{2}$'
      limit 250
    ) x
  )
  select jsonb_build_object(
    'grid', least(greatest(public._jnum(p, 'grid', 3), 3), 5)::int,
    'terms', public._clean_terms(p -> 'terms', ((least(greatest(public._jnum(p, 'grid', 3), 3), 5)::int) ^ 2)::int),
    'time_limit_s',
      case when public._jnum(p, 'time_limit_s', 1200) <= 0 then 0
           else least(greatest(public._jnum(p, 'time_limit_s', 1200), 60), 7200)::int end,
    'country_mode',
      case when jsonb_array_length(c.list) > 0 and p ->> 'country_mode' in ('only', 'except') then p ->> 'country_mode' else 'off' end,
    'countries',
      case when jsonb_array_length(c.list) > 0 and p ->> 'country_mode' in ('only', 'except') then c.list else '[]'::jsonb end,
    'max_per_country', least(greatest(round(public._jnum(p, 'max_per_country', 0)), 0), 25)::int,
    'rounds', 0, 'moving', true, 'zooming', true, 'rotating', true, 'start_hp', 6000, 'teams', 0, 'team_scoring', 'best',
    'guess_countdown_s', 15, 'map_size_km', 14916.862
  )
  from c;
$$;
revoke all on function public._clean_bingo_settings(jsonb) from public, anon, authenticated;

create or replace function public.bingo_shot(p_game_id uuid, p_term int, p_pano text,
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
  if g.ends_at is not null and now() > g.ends_at + interval '8 seconds' then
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


create or replace function public.bingo_end_play(p_game_id uuid, p_force boolean default false) returns public.games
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
    elsif g.ends_at is null or now() < g.ends_at + interval '10 seconds' then
      return g;
    end if;
    perform public._bingo_to_voting(g.id);
    perform public._bingo_advance(g.id);
  end if;
  select * into g from public.games where id = g.id;
  return g;
end;
$$;
