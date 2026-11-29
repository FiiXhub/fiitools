-- ============================================================================
-- FiiTools — Jadwal Otomatis Retensi Artefak Build (> 7 Hari) via pg_cron + pg_net
-- Jalankan skrip ini di Supabase Dashboard -> SQL Editor.
-- ============================================================================

-- 1. Aktifkan ekstensi penjadwalan & HTTP async bawaan Supabase
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 2. Simpan secret webhook di Supabase Vault (JANGAN tulis secret langsung di SQL!)
-- Ganti 'ISI_DENGAN_BUILD_WEBHOOK_SECRET_ANDA' lalu jalankan sekali bila belum ada:
-- select vault.create_secret('ISI_DENGAN_BUILD_WEBHOOK_SECRET_ANDA', 'fiitools_webhook_secret');
-- Opsional bila memakai domain lain:
-- select vault.create_secret('https://www.fiitools.web.id/api/builds/cleanup', 'fiitools_cleanup_url');

-- 3. Fungsi pembersihan terjadwal (memanggil Storage API via webhook FiiTools agar
--    penghapusan objek di bucket `apk-outputs` mengikuti aturan Storage resmi Supabase)
create or replace function public.trigger_apk_cleanup_7d()
returns void
language plpgsql
security definer
set search_path = public, extensions, net
as $$
declare
  v_secret text;
  v_url text;
begin
  select decrypted_secret
    into v_secret
    from vault.decrypted_secrets
   where name = 'fiitools_webhook_secret'
   limit 1;

  select decrypted_secret
    into v_url
    from vault.decrypted_secrets
   where name = 'fiitools_cleanup_url'
   limit 1;

  if v_url is null or v_url = '' then
    v_url := 'https://www.fiitools.web.id/api/builds/cleanup';
  end if;

  if v_secret is null or v_secret = '' then
    raise notice 'Vault secret fiitools_webhook_secret belum disetel; lewati panggilan HTTP cleanup.';
    return;
  end if;

  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    body := jsonb_build_object('retention_days', 7)
  );
end;
$$;

-- 4. Jadwalkan PG Cron setiap hari pukul 03:00 UTC untuk memangkas artefak > 7 hari
do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id
  from cron.job
  where jobname = 'fiitools-apk-cleanup-7d'
  limit 1;

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;

  perform cron.schedule(
    'fiitools-apk-cleanup-7d',
    '0 3 * * *',
    'select public.trigger_apk_cleanup_7d();'
  );
end $$;
