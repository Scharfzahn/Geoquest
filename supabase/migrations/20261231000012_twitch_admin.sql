-- Copyright (C) 2026 CraftCode Studios
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Geoquest – Admins (profiles.is_admin) geben Twitch-Konten per Twitch-Name frei.
-- Der Name gilt nur bis zum ersten Login; danach zählt die Twitch-ID (Namen können den Besitzer wechseln).

create table public.allowed_twitch_names (
  login      text primary key check (login ~ '^[a-z0-9_]{3,25}$'),
  created_at timestamptz not null default now()
);
alter table public.allowed_twitch_names enable row level security;
revoke all on public.allowed_twitch_names from public, anon, authenticated;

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

  -- identities.provider_id ist serverseitig gesetzt (user_metadata kann der Nutzer selbst ändern!)
  select * into ident from auth.identities where user_id = uid and provider = 'twitch' limit 1;
  tid := coalesce(ident.provider_id, ident.identity_data ->> 'provider_id', ident.identity_data ->> 'sub');
  -- Von einem Admin per Name freigegeben: beim Login auf die feste Twitch-ID umschreiben, der Name verfällt.
  -- (Vor der Profil-Prüfung, damit auch ein entferntes und neu freigegebenes Konto wieder hineinkommt.)
  if tid is not null then
    delete from public.allowed_twitch_names n where n.login = lower(ident.identity_data ->> 'name') returning n.login into nm;
    if found then
      insert into public.allowed_twitch_ids (twitch_id, note) values (tid, nm) on conflict (twitch_id) do nothing;
    end if;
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

  if ident.user_id is null then
    raise exception 'Dieses Konto ist nicht freigeschaltet.' using errcode = '42501';
  end if;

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

-- key = Twitch-ID bzw. (pending) der noch nicht eingelöste Name.
create function public.twitch_list()
returns table (key text, name text, pending boolean)
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public._require_admin();
  return query
    select a.twitch_id, coalesce(p.display_name, a.note, a.twitch_id), false
      from public.allowed_twitch_ids a
      left join public.profiles p on p.provider = 'twitch' and p.provider_user_id = a.twitch_id
    union all
    select n.login, n.login, true from public.allowed_twitch_names n
    order by 3 desc, 2;
end;
$$;

create function public.twitch_allow(p_login text) returns void
language plpgsql security definer set search_path = public
as $$
declare
  l text := lower(btrim(coalesce(p_login, '')));
begin
  perform public._require_admin();
  if l !~ '^[a-z0-9_]{3,25}$' then
    raise exception 'Das ist kein gültiger Twitch-Name.';
  end if;
  insert into public.allowed_twitch_names (login) values (l) on conflict do nothing;
end;
$$;

create function public.twitch_remove(p_key text, p_pending boolean) returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public._require_admin();
  if p_pending then
    delete from public.allowed_twitch_names where login = p_key;
  else
    delete from public.allowed_twitch_ids where twitch_id = p_key;
  end if;
end;
$$;

revoke all on function public.twitch_list(), public.twitch_allow(text), public.twitch_remove(text, boolean)
  from public, anon, authenticated;
grant execute on function public.twitch_list(), public.twitch_allow(text), public.twitch_remove(text, boolean) to authenticated;
