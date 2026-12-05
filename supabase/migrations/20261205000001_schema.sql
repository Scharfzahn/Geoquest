-- Copyright (C) 2026 CraftCode Studios
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Geoquest – Schema, Sicherheitsregeln (RLS) und Spiellogik.
--
-- Grundsatz: Der Browser darf NICHTS direkt schreiben. Alles läuft über die
-- Funktionen unten (security definer). Punkte, Entfernung und Schaden berechnet
-- die Datenbank – der Browser schickt nur seinen Tipp.

-- ---------------------------------------------------------------------------
-- Tabellen
-- ---------------------------------------------------------------------------

-- Erlaubte Twitch-Konten (nur die numerische Twitch-ID, keine Namen).
-- Keine Policy = über die API von niemandem les- oder schreibbar.
create table public.allowed_twitch_ids (
  twitch_id  text primary key check (twitch_id ~ '^[0-9]+$'),
  note       text,
  created_at timestamptz not null default now()
);
alter table public.allowed_twitch_ids enable row level security;

-- Einmal benutzbare Anmelde-Kennungen des Schulplaners (Edge Function).
create table public.used_nonces (
  nonce      text primary key,
  created_at timestamptz not null default now()
);
alter table public.used_nonces enable row level security;

create table public.profiles (
  id               uuid primary key references auth.users (id) on delete cascade,
  display_name     text not null check (char_length(display_name) between 1 and 40),
  avatar_url       text,
  provider         text not null check (provider in ('twitch', 'schulplaner')),
  provider_user_id text not null,
  games_played     int    not null default 0,
  total_points     bigint not null default 0,
  best_game        int    not null default 0,
  duels_played     int    not null default 0,
  duels_won        int    not null default 0,
  created_at       timestamptz not null default now(),
  unique (provider, provider_user_id)
);
alter table public.profiles enable row level security;

create table public.games (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  host_id     uuid not null references public.profiles (id),
  mode        text not null check (mode in ('solo', 'party', 'duel')),
  status      text not null default 'lobby' check (status in ('lobby', 'playing', 'finished')),
  settings    jsonb not null default '{}'::jsonb,
  current_round int not null default 0,
  winner_id   uuid references public.profiles (id),
  created_at  timestamptz not null default now(),
  started_at  timestamptz,
  finished_at timestamptz
);
alter table public.games enable row level security;
create index games_created_idx on public.games (created_at);

create table public.game_players (
  game_id       uuid not null references public.games (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  joined_at     timestamptz not null default now(),
  total_score   int not null default 0,
  hp            int,                       -- nur im Duell
  guessed_round int not null default 0,    -- zuletzt abgegebene Runde (für „hat geraten“-Haken)
  primary key (game_id, user_id)
);
alter table public.game_players enable row level security;
create index game_players_user_idx on public.game_players (user_id);

create table public.rounds (
  id          uuid primary key default gen_random_uuid(),
  game_id     uuid not null references public.games (id) on delete cascade,
  round_no    int not null,
  lat         double precision not null,
  lng         double precision not null,
  pano_id     text,
  multiplier  numeric not null default 1,
  started_at  timestamptz not null default now(),
  ends_at     timestamptz,                 -- null = kein Zeitlimit
  finished_at timestamptz,
  unique (game_id, round_no)
);
alter table public.rounds enable row level security;

create table public.guesses (
  id         uuid primary key default gen_random_uuid(),
  round_id   uuid not null references public.rounds (id) on delete cascade,
  game_id    uuid not null references public.games (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  lat        double precision,             -- null = nicht geraten (Zeit abgelaufen)
  lng        double precision,
  distance_m double precision,
  score      int not null default 0,
  damage     int not null default 0,
  timed_out  boolean not null default false,
  created_at timestamptz not null default now(),
  unique (round_id, user_id)
);
alter table public.guesses enable row level security;
create index guesses_game_idx on public.guesses (game_id);

-- ---------------------------------------------------------------------------
-- Hilfsfunktionen für die Sicherheitsregeln
-- ---------------------------------------------------------------------------

-- Ist die angemeldete Person ein freigeschalteter Spieler?
-- (Twitch-Konten müssen zusätzlich weiterhin auf der Liste stehen.)
create function public.is_player() returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.provider <> 'twitch'
           or exists (select 1 from public.allowed_twitch_ids a where a.twitch_id = p.provider_user_id))
  );
$$;

create function public.is_game_member(p_game_id uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_player() and exists (
    select 1 from public.game_players gp where gp.game_id = p_game_id and gp.user_id = auth.uid()
  );
$$;

-- ---------------------------------------------------------------------------
-- Sicherheitsregeln: nur lesen, nur als freigeschalteter Spieler
-- ---------------------------------------------------------------------------

create policy profiles_read on public.profiles
  for select to authenticated using (public.is_player());

create policy games_read on public.games
  for select to authenticated using (public.is_game_member(id));

create policy game_players_read on public.game_players
  for select to authenticated using (public.is_game_member(game_id));

create policy rounds_read on public.rounds
  for select to authenticated using (public.is_game_member(game_id));

-- Eigene Tipps immer; die der anderen erst, wenn die Runde aufgelöst ist.
create policy guesses_read on public.guesses
  for select to authenticated using (
    public.is_game_member(game_id)
    and (user_id = auth.uid()
         or exists (select 1 from public.rounds r where r.id = round_id and r.finished_at is not null))
  );

-- ---------------------------------------------------------------------------
-- Spielregeln (Punkte, Entfernung)
-- ---------------------------------------------------------------------------

-- Entfernung in Metern (Haversine, mittlerer Erdradius).
create function public._distance_m(lat1 double precision, lng1 double precision,
                                   lat2 double precision, lng2 double precision)
returns double precision
language sql immutable
as $$
  select 2 * 6371008.8 * asin(least(1, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  )));
$$;

-- Punkte: 5000 · e^(−10 · Entfernung / Kartengröße). Die Weltkarte hat 14 916,862 km.
-- Bis 25 m gibt es die vollen 5000 Punkte.
create function public._score(p_distance_m double precision, p_map_size_km double precision default 14916.862)
returns int
language sql immutable
as $$
  select case
    when p_distance_m <= 25 then 5000
    else least(5000, round(5000 * exp(-10 * (p_distance_m / 1000.0) / p_map_size_km))::int)
  end;
$$;

-- Schaden-Multiplikator im Duell: Runde 1–2 ×1, 3–4 ×1,5, 5–6 ×2, 7–8 ×2,5 …
create function public._multiplier(p_round_no int) returns numeric
language sql immutable
as $$ select 1 + 0.5 * floor((p_round_no - 1) / 2.0); $$;

-- Zahl / Wahrheitswert aus JSON lesen, sonst Standardwert.
create function public._jnum(p jsonb, p_key text, p_default numeric) returns numeric
language sql immutable
as $$ select case when jsonb_typeof(p -> p_key) = 'number' then (p ->> p_key)::numeric else p_default end; $$;

create function public._jbool(p jsonb, p_key text, p_default boolean) returns boolean
language sql immutable
as $$ select case when jsonb_typeof(p -> p_key) = 'boolean' then (p ->> p_key)::boolean else p_default end; $$;

-- Einstellungen auf erlaubte Werte begrenzen.
create function public._clean_settings(p_mode text, p jsonb) returns jsonb
language sql immutable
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
    'start_hp', 6000,
    'guess_countdown_s', 15,
    'map_size_km', 14916.862
  );
$$;

create function public._new_code() returns text
language plpgsql volatile
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text;
  i int;
begin
  loop
    c := '';
    for i in 1..6 loop
      c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.games where code = c);
  end loop;
  return c;
end;
$$;

create function public._require_player() returns void
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Bitte melde dich an.' using errcode = '28000';
  end if;
  if not public.is_player() then
    raise exception 'Dieses Konto ist nicht freigeschaltet.' using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profil anlegen (Twitch). Schulplaner-Profile legt die Edge Function an.
-- ---------------------------------------------------------------------------

create function public.ensure_profile() returns public.profiles
language plpgsql security definer set search_path = public, auth
as $$
declare
  uid uuid := auth.uid();
  p public.profiles;
  ident record;
  tid text;
  nm text;
  av text;
begin
  if uid is null then
    raise exception 'Bitte melde dich an.' using errcode = '28000';
  end if;

  select * into p from public.profiles where id = uid;
  if found then
    if p.provider = 'twitch'
       and not exists (select 1 from public.allowed_twitch_ids a where a.twitch_id = p.provider_user_id) then
      raise exception 'Dieses Twitch-Konto ist nicht (mehr) freigeschaltet.' using errcode = '42501';
    end if;
    return p;
  end if;

  -- identities.provider_id ist serverseitig gesetzt (user_metadata kann der Nutzer selbst ändern!)
  select * into ident from auth.identities where user_id = uid and provider = 'twitch' limit 1;
  if not found then
    raise exception 'Dieses Konto ist nicht freigeschaltet.' using errcode = '42501';
  end if;

  tid := coalesce(ident.provider_id, ident.identity_data ->> 'provider_id', ident.identity_data ->> 'sub');
  if tid is null or not exists (select 1 from public.allowed_twitch_ids a where a.twitch_id = tid) then
    raise exception 'Dieses Twitch-Konto ist nicht freigeschaltet.' using errcode = '42501';
  end if;

  nm := left(coalesce(nullif(ident.identity_data ->> 'name', ''),
                      nullif(ident.identity_data ->> 'preferred_username', ''),
                      nullif(ident.identity_data ->> 'nickname', ''), 'Spieler'), 40);
  av := coalesce(ident.identity_data ->> 'picture', ident.identity_data ->> 'avatar_url');

  insert into public.profiles (id, display_name, avatar_url, provider, provider_user_id)
  values (uid, nm, av, 'twitch', tid)
  returning * into p;
  return p;
end;
$$;

-- ---------------------------------------------------------------------------
-- Spiel anlegen, beitreten, verlassen
-- ---------------------------------------------------------------------------

create function public.create_game(p_mode text, p_settings jsonb default '{}'::jsonb)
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
  return g;
end;
$$;

create function public.join_game(p_code text) returns public.games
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
  maxp := case g.mode when 'solo' then 1 when 'duel' then 2 else 20 end;
  select count(*) into n from public.game_players where game_id = g.id;
  if n >= maxp then
    raise exception 'Der Raum ist voll.';
  end if;
  insert into public.game_players (game_id, user_id, hp)
  values (g.id, auth.uid(), case when g.mode = 'duel' then (g.settings ->> 'start_hp')::int end);
  return g;
end;
$$;

create function public.update_settings(p_game_id uuid, p_settings jsonb) returns public.games
language plpgsql security definer set search_path = public
as $$
declare g public.games;
begin
  perform public._require_player();
  select * into g from public.games where id = p_game_id for update;
  if not found or g.host_id <> auth.uid() then
    raise exception 'Nur der Host kann die Einstellungen ändern.';
  end if;
  if g.status <> 'lobby' then
    raise exception 'Das Spiel hat schon begonnen.';
  end if;
  update public.games set settings = public._clean_settings(g.mode, coalesce(p_settings, '{}'::jsonb))
  where id = g.id returning * into g;
  return g;
end;
$$;

create function public.leave_game(p_game_id uuid) returns void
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
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rundenablauf
-- ---------------------------------------------------------------------------

create function public._start_round(p_game_id uuid, p_round_no int, p_lat double precision,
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
  values (p_game_id, p_round_no, p_lat, p_lng, left(p_pano, 200),
          case when g.mode = 'duel' then public._multiplier(p_round_no) else 1 end,
          case when tl > 0 then now() + make_interval(secs => tl) end)
  returning * into r;
  update public.games set current_round = p_round_no where id = p_game_id;
  return r;
end;
$$;

create function public.start_game(p_game_id uuid, p_lat double precision, p_lng double precision,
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
  update public.games set status = 'playing', started_at = now() where id = g.id;
  r := public._start_round(g.id, 1, p_lat, p_lng, p_pano);
  return r;
end;
$$;

-- Nächste Runde. Im Party-Modus macht das der Host, im Duell geht es automatisch
-- weiter (jeder der beiden darf, ein paar Sekunden nach der Auflösung).
-- p_from_round macht den Aufruf wiederholbar: Ist die Runde schon weiter, passiert nichts.
create function public.advance_round(p_game_id uuid, p_from_round int, p_lat double precision,
                                     p_lng double precision, p_pano text default null)
returns public.rounds
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  r public.rounds;
begin
  perform public._require_player();
  select * into g from public.games where id = p_game_id for update;
  if not found or not exists (select 1 from public.game_players where game_id = g.id and user_id = auth.uid()) then
    raise exception 'Du bist nicht in diesem Spiel.';
  end if;
  if g.status <> 'playing' then
    raise exception 'Das Spiel läuft nicht (mehr).';
  end if;
  if g.current_round <> p_from_round then
    select * into r from public.rounds where game_id = g.id and round_no = g.current_round;
    return r;   -- schon erledigt
  end if;
  select * into r from public.rounds where game_id = g.id and round_no = g.current_round;
  if r.finished_at is null then
    raise exception 'Die Runde ist noch nicht vorbei.';
  end if;
  if g.mode <> 'duel' and g.host_id <> auth.uid() then
    raise exception 'Nur der Host startet die nächste Runde.';
  end if;
  if g.mode = 'duel' and now() < r.finished_at + interval '4 seconds' then
    raise exception 'Einen Moment noch …';
  end if;
  return public._start_round(g.id, g.current_round + 1, p_lat, p_lng, p_pano);
end;
$$;

create function public.submit_guess(p_round_id uuid, p_lat double precision, p_lng double precision)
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

  select count(*) into n_guess from public.guesses where round_id = r.id;
  select count(*) into n_players from public.game_players where game_id = g.id;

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
create function public.finish_round(p_round_id uuid, p_force boolean default false) returns boolean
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
  select count(*) into n_guess from public.guesses where round_id = r.id;
  select count(*) into n_players from public.game_players where game_id = g.id;

  if n_guess >= n_players
     or (r.ends_at is not null and now() >= r.ends_at - interval '1 second')
     or (p_force and g.host_id = auth.uid()) then
    perform public._finish_round(r.id);
    return true;
  end if;
  return false;
end;
$$;

-- Intern: Runde auflösen (Nicht-Tipper bekommen 0 Punkte, im Duell wird Schaden verteilt).
create function public._finish_round(p_round_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
declare
  r public.rounds;
  g public.games;
  mx int;
begin
  select * into r from public.rounds where id = p_round_id for update;
  if r.finished_at is not null then
    return;
  end if;
  select * into g from public.games where id = r.game_id;

  insert into public.guesses (round_id, game_id, user_id, timed_out, score)
  select r.id, r.game_id, gp.user_id, true, 0
    from public.game_players gp
   where gp.game_id = r.game_id
     and not exists (select 1 from public.guesses x where x.round_id = r.id and x.user_id = gp.user_id);

  if g.mode = 'duel' then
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

create function public._finish_game(p_game_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
declare
  g public.games;
  w uuid;
begin
  select * into g from public.games where id = p_game_id for update;
  if g.status = 'finished' then
    return;
  end if;

  if g.mode = 'duel' then
    select user_id into w from public.game_players where game_id = g.id order by hp desc, total_score desc, joined_at limit 1;
  else
    select user_id into w from public.game_players where game_id = g.id order by total_score desc, joined_at limit 1;
  end if;

  update public.games set status = 'finished', finished_at = now(), winner_id = w where id = g.id;

  if g.mode = 'duel' then
    update public.profiles p
       set duels_played = duels_played + 1,
           duels_won = duels_won + (case when p.id = w then 1 else 0 end)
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

-- Uhr des Servers (für den Countdown im Browser).
create function public.server_time() returns timestamptz
language sql stable
as $$ select now(); $$;

-- ---------------------------------------------------------------------------
-- Rechte: nur die öffentlichen Funktionen sind für angemeldete Nutzer aufrufbar
-- ---------------------------------------------------------------------------

revoke all on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.ensure_profile(),
  public.create_game(text, jsonb),
  public.join_game(text),
  public.update_settings(uuid, jsonb),
  public.leave_game(uuid),
  public.start_game(uuid, double precision, double precision, text),
  public.advance_round(uuid, int, double precision, double precision, text),
  public.submit_guess(uuid, double precision, double precision),
  public.finish_round(uuid, boolean),
  public.server_time(),
  public.is_player(),
  public.is_game_member(uuid)
to authenticated;

revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.games, public.game_players, public.rounds, public.guesses to authenticated;

-- ---------------------------------------------------------------------------
-- Echtzeit
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table public.games, public.game_players, public.rounds, public.guesses;
