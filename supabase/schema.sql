-- ============================================================================
-- FiiTools (fiitols.web.id) — Supabase PostgreSQL & Storage Schema
-- ============================================================================

-- 1. Extension untuk UUID generator
create extension if not exists "pgcrypto";

-- 2. Tabel utama `builds`
create table if not exists public.builds (
  id uuid primary key default gen_random_uuid(),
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

-- Index untuk query dashboard terbaru & filter status
create index if not exists idx_builds_created_at on public.builds (created_at desc);
create index if not exists idx_builds_status on public.builds (status);

-- 3. Trigger otomatis memperbarui kolom `updated_at`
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

-- 4. Row Level Security (RLS) pada tabel `builds`
alter table public.builds enable row level security;

-- Anon client hanya boleh READ (SELECT) untuk dashboard & Supabase Realtime.
-- Semua INSERT / UPDATE / DELETE wajib melewati API route Vercel atau GitHub Actions
-- yang memakai SUPABASE_SERVICE_ROLE_KEY (bypass RLS secara aman di server).
drop policy if exists "Allow public read builds" on public.builds;
create policy "Allow public read builds"
  on public.builds
  for select
  to anon, authenticated
  using (true);

-- 5. Aktifkan Supabase Realtime pada tabel `builds`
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

-- 6. Konfigurasi Supabase Storage Buckets
-- Bucket `build-inputs`: PRIVATE (unggah lewat Signed Upload URL dari /api/builds/upload-url)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'build-inputs',
  'build-inputs',
  false,
  262144000, -- 250 MB batas maksimal arsip .zip
  array['application/zip', 'application/x-zip-compressed', 'application/octet-stream']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Bucket `apk-outputs`: PUBLIC read-only untuk tautan unduh .apk langsung
-- (Atau ubah `public = false` dan gunakan createSignedUrl di backend jika ingin tautan sementara)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'apk-outputs',
  'apk-outputs',
  true,
  524288000, -- 500 MB batas maksimal output .apk
  array['application/vnd.android.package-archive', 'application/octet-stream']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 7. Kebijakan Storage RLS
-- Izinkan public membaca / mengunduh file dari bucket `apk-outputs`
drop policy if exists "Public read apk-outputs" on storage.objects;
create policy "Public read apk-outputs"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'apk-outputs');

-- Izinkan upload hanya via Signed Upload URL ke `build-inputs`
-- (Signed Upload URL memvalidasi token HMAC server-side tanpa membuka policy INSERT bebas)
-- Service Role Key digunakan oleh GitHub Actions runner untuk download `build-inputs` & upload `apk-outputs`.

-- 8. Fungsi pemeliharaan opsional agar baris database `builds` tetap ramping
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
