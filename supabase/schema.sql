-- ============================================================================
-- FiiTools SaaS (fiitools.web.id) — Full-Stack Supabase PostgreSQL, Auth, Billing & RLS Schema
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. Tabel Paket Langganan SaaS (`saas_plans`)
create table if not exists public.saas_plans (
  id text primary key check (id in ('starter', 'pro', 'enterprise')),
  name text not null,
  price_idr integer not null check (price_idr >= 0),
  monthly_build_limit integer not null check (monthly_build_limit >= 1),
  max_zip_mb integer not null check (max_zip_mb >= 10),
  allow_private_github boolean not null default false,
  allow_release_signing boolean not null default false,
  priority_queue boolean not null default false,
  created_at timestamptz not null default now()
);

insert into public.saas_plans (
  id, name, price_idr, monthly_build_limit, max_zip_mb,
  allow_private_github, allow_release_signing, priority_queue
)
values
  ('starter', 'Starter (Gratis)', 0, 5, 50, false, true, false),
  ('pro', 'Pro Developer', 99000, 100, 200, true, true, true),
  ('enterprise', 'Studio Enterprise', 299000, 10000, 250, true, true, true)
on conflict (id) do update
set
  name = excluded.name,
  price_idr = excluded.price_idr,
  monthly_build_limit = excluded.monthly_build_limit,
  max_zip_mb = excluded.max_zip_mb,
  allow_private_github = excluded.allow_private_github,
  allow_release_signing = excluded.allow_release_signing,
  priority_queue = excluded.priority_queue;

-- 2. Tabel Pengguna SaaS (`users`) — Owner default: fiihostdev@gmail.com
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null,
  avatar_url text,
  primary_provider text not null check (primary_provider in ('google', 'github', 'email')),
  github_login text,
  password_hash text,
  role text not null default 'user' check (role in ('owner', 'user')),
  plan_id text not null default 'starter' references public.saas_plans(id),
  subscription_status text not null default 'active' check (subscription_status in ('active', 'past_due', 'canceled')),
  monthly_build_limit integer not null default 5,
  monthly_builds_used integer not null default 0,
  quota_reset_at timestamptz not null default (date_trunc('month', now()) + interval '1 month'),
  is_banned boolean not null default false,
  last_login_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.users add column if not exists password_hash text;

create index if not exists idx_users_email on public.users (lower(email));
create index if not exists idx_users_role on public.users (role);

-- 3. Tabel Identitas OAuth Terkait (`oauth_identities`)
create table if not exists public.oauth_identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  provider text not null check (provider in ('google', 'github')),
  provider_subject text not null,
  email text,
  handle text,
  created_at timestamptz not null default now(),
  unique (provider, provider_subject)
);

-- 4. Tabel Invoice / Transaksi Upgrade SaaS (`invoices`)
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  user_email text not null,
  plan_id text not null references public.saas_plans(id),
  amount_idr integer not null check (amount_idr >= 0),
  payment_method text not null default 'QRIS / Transfer Bank',
  external_ref text not null unique,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'expired')),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_invoices_user_id on public.invoices (user_id, created_at desc);

-- 5. Tabel Log Audit Keamanan Cyber (`audit_logs`)
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete set null,
  actor_email text,
  action text not null,
  ip_hash text,
  user_agent text,
  severity text not null default 'info' check (severity in ('info', 'warn', 'critical')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created_at on public.audit_logs (created_at desc);

-- 6. Tabel utama `builds` (diperluas dengan kepemilikan tenant SaaS)
create table if not exists public.builds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete set null,
  user_email text,
  source_type text not null default 'gradle_zip' check (source_type in ('gradle_zip', 'web_url', 'web_github', 'web_html', 'web_zip', 'exe_zip', 'exe_web_url', 'exe_web_github', 'exe_web_html', 'exe_web_zip')),
  project_name text not null check (char_length(project_name) between 2 and 64),
  version_name text not null check (char_length(version_name) between 1 and 32),
  build_type text not null check (build_type in ('debug', 'release')),
  input_file_path text not null,
  output_apk_url text,
  github_run_id bigint,
  status text not null default 'queued' check (status in ('queued', 'building', 'success', 'failed')),
  error_log text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.builds add column if not exists user_id uuid references public.users(id) on delete set null;
alter table public.builds add column if not exists user_email text;
alter table public.builds add column if not exists source_type text default 'gradle_zip';

do $$
begin
  alter table public.builds drop constraint if exists builds_source_type_check;
  alter table public.builds add constraint builds_source_type_check
    check (source_type in ('gradle_zip', 'web_url', 'web_github', 'web_html', 'web_zip', 'exe_zip', 'exe_web_url', 'exe_web_github', 'exe_web_html', 'exe_web_zip'));
exception when others then null;
end $$;

create index if not exists idx_builds_created_at on public.builds (created_at desc);
create index if not exists idx_builds_status on public.builds (status);
create index if not exists idx_builds_user_id on public.builds (user_id, created_at desc);

-- 7. Trigger otomatis memperbarui kolom `updated_at`
create or replace function public.handle_builds_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_builds_updated_at on public.builds;
create trigger trg_builds_updated_at
  before update on public.builds
  for each row
  execute function public.handle_builds_updated_at();

drop trigger if exists trg_users_updated_at on public.users;
create trigger trg_users_updated_at
  before update on public.users
  for each row
  execute function public.handle_builds_updated_at();

-- 8. Row Level Security (RLS) Fail-Closed pada seluruh tabel SaaS
alter table public.saas_plans enable row level security;
alter table public.users enable row level security;
alter table public.oauth_identities enable row level security;
alter table public.invoices enable row level security;
alter table public.audit_logs enable row level security;
alter table public.builds enable row level security;

drop policy if exists "Public read saas_plans" on public.saas_plans;
create policy "Public read saas_plans"
  on public.saas_plans
  for select
  to anon, authenticated
  using (true);

-- Tabel users, oauth_identities, invoices, dan audit_logs hanya boleh diakses via server API (SUPABASE_SERVICE_ROLE_KEY)
-- sehingga tidak ada kebocoran data pengguna atau log IP lewat anon key client.

drop policy if exists "Allow public read builds" on public.builds;
drop policy if exists "Users read own builds" on public.builds;
create policy "Users read own builds"
  on public.builds
  for select
  to authenticated
  using (auth.uid() = user_id);

-- 9. Aktifkan Supabase Realtime pada `builds` dan `invoices`
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'builds'
  ) then
    alter publication supabase_realtime add table public.builds;
  end if;
end $$;

-- 10. Konfigurasi Supabase Storage Buckets
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'build-inputs',
  'build-inputs',
  false,
  262144000,
  array['application/zip', 'application/x-zip-compressed', 'application/octet-stream']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'apk-outputs',
  'apk-outputs',
  true,
  524288000,
  array['application/vnd.android.package-archive', 'application/vnd.microsoft.portable-executable', 'application/x-msdownload', 'application/octet-stream']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public read apk-outputs" on storage.objects;
create policy "Public read apk-outputs"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'apk-outputs');

-- 11. Fungsi pemeliharaan otomatis
create or replace function public.prune_old_builds(keep_days integer default 30)
returns integer
language plpgsql
security definer
as $$
declare
  deleted_count integer;
begin
  delete from public.builds
  where created_at < now() - make_interval(days => greatest(keep_days, 1))
    and status in ('success', 'failed');
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;
