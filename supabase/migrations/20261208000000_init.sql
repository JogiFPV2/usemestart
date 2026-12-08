-- Useme star: schemat bazy (wersja 1)
-- Uruchom w Supabase: SQL Editor -> wklej całość -> Run (albo `supabase db push`).

create extension if not exists supabase_vault with schema vault;

-- ── Administratorzy panelu ─────────────────────────────────────────────
-- Tylko adresy e-mail z tej tabeli mają dostęp do danych.
create table if not exists public.admins (
  email text primary key
);
alter table public.admins enable row level security;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.admins where lower(email) = lower(auth.jwt() ->> 'email'));
$$;

create policy "admin czyta admins" on public.admins for select to authenticated using (public.is_admin());

-- ── Dostawcy AI ───────────────────────────────────────────────────────
create table if not exists public.providers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  base_url text not null,          -- np. https://api.groq.com/openai/v1
  model text not null,             -- np. llama-3.3-70b-versatile
  tier text not null default 'free' check (tier in ('free','cheap','paid')),
  priority int not null default 100, -- mniejsza liczba = wcześniej w swojej grupie
  enabled boolean not null default true,
  max_tokens int not null default 16000,
  secret_id uuid,                  -- id sekretu w Supabase Vault (klucz API)
  key_hint text,                   -- ostatnie 4 znaki klucza, do podglądu
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.providers enable row level security;
create policy "admin czyta providers" on public.providers for select to authenticated using (public.is_admin());
create policy "admin zmienia providers" on public.providers for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin usuwa providers" on public.providers for delete to authenticated using (public.is_admin());
-- insert tylko przez funkcję save_provider (klucz idzie do Vault)

-- Zapis dostawcy razem z kluczem. Klucz trafia zaszyfrowany do Vault i nigdy nie wraca do przeglądarki.
create or replace function public.save_provider(
  p_id uuid, p_name text, p_base_url text, p_model text, p_tier text,
  p_priority int, p_enabled boolean, p_max_tokens int, p_api_key text
) returns uuid
language plpgsql security definer set search_path = public, vault
as $$
declare
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_secret uuid;
begin
  if not public.is_admin() then raise exception 'brak uprawnień'; end if;

  insert into public.providers (id, name, base_url, model, tier, priority, enabled, max_tokens)
  values (v_id, p_name, rtrim(p_base_url, '/'), p_model, p_tier, coalesce(p_priority,100), coalesce(p_enabled,true), coalesce(p_max_tokens,16000))
  on conflict (id) do update set
    name = excluded.name, base_url = excluded.base_url, model = excluded.model, tier = excluded.tier,
    priority = excluded.priority, enabled = excluded.enabled, max_tokens = excluded.max_tokens, updated_at = now();

  if p_api_key is not null and length(trim(p_api_key)) > 0 then
    select secret_id into v_secret from public.providers where id = v_id;
    if v_secret is null then
      v_secret := vault.create_secret(trim(p_api_key), 'provider_' || v_id::text, 'Klucz API dostawcy ' || p_name);
    else
      perform vault.update_secret(v_secret, trim(p_api_key));
    end if;
    update public.providers set secret_id = v_secret, key_hint = right(trim(p_api_key), 4) where id = v_id;
  end if;
  return v_id;
end;
$$;
revoke all on function public.save_provider from public, anon;
grant execute on function public.save_provider to authenticated;

-- Odczyt klucza: TYLKO service_role (worker w GitHub Actions i funkcja Edge).
create or replace function public.get_provider_key(p_id uuid)
returns text
language sql stable security definer set search_path = public, vault
as $$
  select ds.decrypted_secret from public.providers p
  join vault.decrypted_secrets ds on ds.id = p.secret_id
  where p.id = p_id;
$$;
revoke all on function public.get_provider_key from public, anon, authenticated;
grant execute on function public.get_provider_key to service_role;

-- Usunięcie dostawcy razem z sekretem
create or replace function public.delete_provider(p_id uuid)
returns void
language plpgsql security definer set search_path = public, vault
as $$
declare v_secret uuid;
begin
  if not public.is_admin() then raise exception 'brak uprawnień'; end if;
  select secret_id into v_secret from public.providers where id = p_id;
  delete from public.providers where id = p_id;
  if v_secret is not null then delete from vault.secrets where id = v_secret; end if;
end;
$$;
revoke all on function public.delete_provider from public, anon;
grant execute on function public.delete_provider to authenticated;

-- ── Ogłoszenia ────────────────────────────────────────────────────────
create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  url text,
  title text,
  description text,                -- treść ogłoszenia wklejona przez Pawła
  budget text,
  status text not null default 'new'
    check (status in ('new','queued','running','ready','failed','approved','rejected')),
  forced_provider_id uuid references public.providers(id) on delete set null,
  analysis jsonb,                  -- wynik analizy AI (wymagania, kategoria, warianty)
  error text,
  run_url text,                    -- link do przebiegu GitHub Actions
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.listings enable row level security;
create policy "admin wszystko listings" on public.listings for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ── Prototypy (3 na ogłoszenie) ───────────────────────────────────────
create table if not exists public.prototypes (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  variant int not null check (variant between 1 and 3),
  name text,
  style text,
  description text,
  features jsonb,
  html_path text,                  -- ścieżka w Storage (bucket prototypes)
  desktop_png text,
  mobile_png text,
  provider_used text,
  created_at timestamptz not null default now(),
  unique (listing_id, variant)
);
alter table public.prototypes enable row level security;
create policy "admin wszystko prototypes" on public.prototypes for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ── Oferta ────────────────────────────────────────────────────────────
create table if not exists public.offers (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  offer_text text,                 -- gotowy tekst oferty po polsku (do edycji i skopiowania)
  extra_features jsonb,            -- propozycje dodatkowych funkcji
  questions jsonb,                 -- pytania do klienta
  estimated_days int,
  price_hint text,
  provider_used text,
  updated_at timestamptz not null default now()
);
alter table public.offers enable row level security;
create policy "admin wszystko offers" on public.offers for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ── Log wywołań AI (do porównania kosztów i jakości) ──────────────────
create table if not exists public.ai_calls (
  id bigint generated always as identity primary key,
  listing_id uuid references public.listings(id) on delete cascade,
  step text,
  provider text,
  model text,
  ok boolean,
  error text,
  prompt_tokens int,
  completion_tokens int,
  ms int,
  created_at timestamptz not null default now()
);
alter table public.ai_calls enable row level security;
create policy "admin czyta ai_calls" on public.ai_calls for select to authenticated using (public.is_admin());

-- ── Storage: publiczny bucket na prototypy i screenshoty ──────────────
-- Publiczny, żeby link do podglądu działał u klienta i w Telegramie.
-- Ścieżki zawierają losowe UUID, więc nie da się ich zgadnąć.
insert into storage.buckets (id, name, public)
values ('prototypes', 'prototypes', true)
on conflict (id) do nothing;
