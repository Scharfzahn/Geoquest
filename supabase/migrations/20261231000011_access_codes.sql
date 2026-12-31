-- Copyright (C) 2026 CraftCode Studios
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Geoquest – Zugänge: Ein Admin legt Namen an und bekommt je Zugang einen Code zum Anmelden.
-- Gespeichert wird nur der SHA-256 des Codes (60 Bit Zufall); der Klartext wird genau einmal zurückgegeben.
-- Eingelöst wird der Code von der Edge Function `zugang-login`.

alter table public.profiles add column is_admin boolean not null default false;
alter table public.profiles drop constraint profiles_provider_check;
alter table public.profiles add constraint profiles_provider_check
  check (provider in ('twitch', 'schulplaner', 'zugang'));

create table public.access_codes (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 1 and 40),
  code_hash    text not null unique,
  active       boolean not null default true,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);
-- Keine Policy = über die API nur für die Edge Function (service_role) erreichbar.
alter table public.access_codes enable row level security;
revoke all on public.access_codes from public, anon, authenticated;
grant select, update on public.access_codes to service_role;

-- Gesperrte Zugänge verlieren sofort jeden Zugriff (auch mit laufender Sitzung).
create or replace function public.is_player() returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and case p.provider
            when 'twitch' then exists (select 1 from public.allowed_twitch_ids a where a.twitch_id = p.provider_user_id)
            when 'zugang' then exists (select 1 from public.access_codes c where c.id::text = p.provider_user_id and c.active)
            else true
          end
  );
$$;

create or replace function public.ensure_profile() returns public.profiles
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
    if p.provider = 'zugang' and not public.is_player() then
      raise exception 'Dieser Zugang ist gesperrt.' using errcode = '42501';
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

create function public._require_admin() returns void
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public._require_player();
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then
    raise exception 'Das darf nur ein Admin.' using errcode = '42501';
  end if;
end;
$$;

-- 12 Zeichen aus 32 (ohne 0, 1, I, O) = 60 Bit, kryptografisch zufällig.
create function public._new_access_code() returns text
language sql volatile set search_path = public, extensions
as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(b, i) & 31) + 1, 1), '' order by i)
  from (select gen_random_bytes(12) as b offset 0) r, generate_series(0, 11) i;
$$;

create function public.access_list()
returns table (id uuid, name text, active boolean, created_at timestamptz, last_used_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public._require_admin();
  return query select c.id, c.name, c.active, c.created_at, c.last_used_at
    from public.access_codes c order by lower(c.name), c.created_at;
end;
$$;

-- Legt einen Zugang an und liefert den Code (nur dieses eine Mal lesbar).
create function public.access_create(p_name text) returns text
language plpgsql security definer set search_path = public
as $$
declare
  nm text := btrim(coalesce(p_name, ''));
  code text := public._new_access_code();
begin
  perform public._require_admin();
  if char_length(nm) not between 1 and 40 then
    raise exception 'Der Name muss 1 bis 40 Zeichen lang sein.';
  end if;
  insert into public.access_codes (name, code_hash, created_by)
  values (nm, encode(sha256(convert_to(code, 'UTF8')), 'hex'), auth.uid());
  return code;
end;
$$;

-- Neuer Code für denselben Zugang (Statistik bleibt); der alte Code gilt nicht mehr.
create function public.access_renew(p_id uuid) returns text
language plpgsql security definer set search_path = public
as $$
declare
  code text := public._new_access_code();
begin
  perform public._require_admin();
  update public.access_codes set code_hash = encode(sha256(convert_to(code, 'UTF8')), 'hex') where id = p_id;
  if not found then raise exception 'Diesen Zugang gibt es nicht.'; end if;
  return code;
end;
$$;

create function public.access_set_active(p_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public._require_admin();
  update public.access_codes set active = coalesce(p_active, false) where id = p_id;
  if not found then raise exception 'Diesen Zugang gibt es nicht.'; end if;
end;
$$;

revoke all on function public._require_admin(), public._new_access_code(), public.access_list(),
  public.access_create(text), public.access_renew(uuid), public.access_set_active(uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.access_list(), public.access_create(text), public.access_renew(uuid),
  public.access_set_active(uuid, boolean) to authenticated;
