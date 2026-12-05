-- Copyright (C) 2026 CraftCode Studios
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Feste search_path für die reinen Hilfsfunktionen (Supabase-Linter 0011).
alter function public._multiplier(int) set search_path = public;
alter function public._jnum(jsonb, text, numeric) set search_path = public;
alter function public._jbool(jsonb, text, boolean) set search_path = public;
alter function public._distance_m(double precision, double precision, double precision, double precision) set search_path = public;
alter function public._score(double precision, double precision) set search_path = public;
alter function public._clean_settings(text, jsonb) set search_path = public;
alter function public._new_code() set search_path = public;
alter function public.server_time() set search_path = public;
