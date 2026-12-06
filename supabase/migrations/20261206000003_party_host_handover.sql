-- Copyright (C) 2026 CraftCode Studios
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Party: Verlässt der Host ein laufendes Spiel, geht die Host-Rolle an den Mitspieler, der als Nächstes
-- beigetreten ist. Der Stand des Gehenden bleibt gespeichert (er kann über die Adresse zurückkommen).
-- Lobby und Duell verhalten sich unverändert (siehe 20261205000001_schema.sql).

create or replace function public.leave_game(p_game_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  other uuid;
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
