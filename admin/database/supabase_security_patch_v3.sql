-- =====================================================================
--  PrakanGuard Security Patch v3
--  Run in: Supabase Dashboard > SQL Editor, after supabase_rls_hardening.sql
-- =====================================================================
--  1. Hide reporter phone numbers from the public (anon) key.
--     The publishable key is visible in the browser, so a request with
--     select=* would otherwise return the phone column of every report.
--  2. Limit what anonymous visitors can change in the visitors table.
-- =====================================================================

-- 1. reports: anon may read every column except phone
revoke select on public.reports from anon;
grant select (
  id, hazard_type, name, subdistrict, district, lat, lng,
  body_level, body_level_label, depth_cm, depth_range, level,
  traffic_status, cause, official_guidance, source, photo_url,
  is_approved, is_resolved, reported_at, timestamp, created_at
) on public.reports to anon;

-- anon may insert a report, including the phone column
grant insert on public.reports to anon;

-- 2. visitors: anon may update only presence columns
revoke update on public.visitors from anon;
grant update (last_ping, page, district) on public.visitors to anon;

notify pgrst, 'reload schema';

-- Verify (expect an error for the first query, rows for the second):
--   select phone from public.reports limit 1;       -- as anon: permission denied
--   select id, name from public.reports limit 1;    -- as anon: works
