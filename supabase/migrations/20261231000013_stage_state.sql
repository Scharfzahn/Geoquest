-- Copyright (C) 2026 CraftCode Studios
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Geoquest – Präsentation auf einem fremden Gerät: Der Raum-Code genügt, ohne Anmeldung (nur lesen).
-- Weil jeder mit dem Code zusehen darf, stehen Ort und Tipps einer Runde erst nach der Auflösung in der Antwort.
-- Nur für Räume mit Mitspielern, höchstens einen Tag alt und bis eine Stunde nach Spielende.

create function public.stage_state(p_code text) returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'game', jsonb_build_object(
      'id', g.id, 'code', g.code, 'mode', g.mode, 'status', g.status, 'settings', g.settings, 'host_id', g.host_id,
      'current_round', g.current_round, 'winner_id', g.winner_id, 'winner_team', g.winner_team, 'ends_at', g.ends_at),
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
          'user_id', gp.user_id, 'name', p.display_name, 'avatar', coalesce(p.avatar_url, ''), 'joined_at', gp.joined_at,
          -- total_score steigt schon beim Tippen: Punkte der laufenden Runde abziehen, sonst verrät der Stand die Güte des Tipps
          'total_score', gp.total_score - coalesce((
            select sum(x.score) from public.guesses x join public.rounds r on r.id = x.round_id
            where x.game_id = g.id and x.user_id = gp.user_id and r.finished_at is null), 0),
          'hp', gp.hp, 'team', gp.team, 'guessed_round', gp.guessed_round, 'left_at', gp.left_at,
          'done_at', gp.done_at, 'votes_done_at', gp.votes_done_at, 'bingo_found', gp.bingo_found, 'bingo_lines', gp.bingo_lines)
        order by gp.joined_at)
      from public.game_players gp join public.profiles p on p.id = gp.user_id where gp.game_id = g.id), '[]'),
    'rounds', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', r.id, 'round_no', r.round_no, 'ends_at', r.ends_at, 'finished_at', r.finished_at,
          'lat', case when r.finished_at is not null then r.lat end,
          'lng', case when r.finished_at is not null then r.lng end)
        order by r.round_no)
      from public.rounds r where r.game_id = g.id), '[]'),
    'guesses', coalesce((
      select jsonb_agg(jsonb_build_object(
          'round_id', x.round_id, 'user_id', x.user_id, 'lat', x.lat, 'lng', x.lng, 'distance_m', x.distance_m, 'score', x.score))
      from public.guesses x join public.rounds r on r.id = x.round_id
      where x.game_id = g.id and r.finished_at is not null), '[]'))
  from public.games g
  where g.code = upper(p_code) and g.mode <> 'solo'
    and g.created_at > now() - interval '1 day'
    and (g.finished_at is null or g.finished_at > now() - interval '1 hour');
$$;

revoke all on function public.stage_state(text) from public, anon, authenticated;
grant execute on function public.stage_state(text), public.server_time() to anon, authenticated;
