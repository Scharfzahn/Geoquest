-- Copyright (C) 2026 CraftCode Studios
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Geo-Bingo: Länderregel. settings.country_mode = 'off' | 'only' (nur diese Länder) | 'except' (alle außer diesen),
-- settings.countries = ISO-3166-Alpha-2-Codes (z. B. ["DE","AT"]). Ohne Länder ist der Modus immer 'off'.
-- Durchgesetzt wird die Regel im Browser (Karte lässt den Ort nicht zu, Screenshot wird abgelehnt) und beim Abstimmen
-- sehen die Mitspieler das Land des Bildes; der Server speichert und validiert nur die Einstellung.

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
    'rounds', 0, 'moving', true, 'zooming', true, 'rotating', true, 'start_hp', 6000, 'teams', 0, 'team_scoring', 'best',
    'guess_countdown_s', 15, 'map_size_km', 14916.862
  )
  from c;
$$;

revoke all on function public._clean_bingo_settings(jsonb) from public, anon, authenticated;
