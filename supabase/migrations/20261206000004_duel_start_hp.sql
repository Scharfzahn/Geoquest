-- Copyright (C) 2026 CraftCode Studios
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Duell: Die Lebenspunkte (start_hp) sind einstellbar (1.000–20.000, in 100er-Schritten, Standard 6.000).
-- Andere Modi behalten 6.000 (der Wert wird dort nicht benutzt). Beim Start bekommen beide Duell-Spieler
-- die eingestellten Lebenspunkte (Einstellungen können in der Lobby noch geändert werden).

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
    'guess_countdown_s', 15,
    'map_size_km', 14916.862
  );
$$;

create or replace function public.start_game(p_game_id uuid, p_lat double precision, p_lng double precision,
                                             p_pano text default null)
returns public.rounds
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  n int;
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
  select count(*) into n from public.game_players where game_id = g.id;
  if g.mode = 'duel' and n <> 2 then
    raise exception 'Für ein Duell braucht es genau zwei Spieler.';
  end if;
  if g.mode = 'duel' then
    update public.game_players set hp = (g.settings ->> 'start_hp')::int where game_id = g.id;
  end if;
  update public.games set status = 'playing', started_at = now() where id = g.id;
  r := public._start_round(g.id, 1, p_lat, p_lng, p_pano);
  return r;
end;
$$;
