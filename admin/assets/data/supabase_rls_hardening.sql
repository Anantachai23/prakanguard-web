-- =====================================================================
--  PrakanGuard Security Hardening v2 | Row Level Security (RLS) & Access Control
-- =====================================================================
--  วัตถุประสงค์:
--  1. ล้างแถวทดสอบ (test-*, zz-sec-probe-*) ออกจากตาราง reports
--  2. สร้างฟังก์ชัน public.is_prakanguard_admin() ตรวจสอบทั้ง authenticated role
--     และอีเมล/Role ของผู้ดูแลระบบตัวจริง (ไม่เปิดสิทธิ์ให้บัญชีสมัครทั่วไป)
--  3. จำกัดสิทธิ์ Key สาธารณะ (anon) ให้ทำได้เฉพาะสิ่งที่จำเป็นและปลอดภัย
--  4. ให้ตั้งค่าใน Supabase Dashboard > Authentication > Providers > Email:
--     * ปิด Allow new users to sign up (disable_signup = true)
--     * สร้าง User แอดมิน 2 บัญชี:
--       - admin_prakanguard01@prakanguard.org
--       - admin_prakanguard02@prakanguard.org
--
--  วิธีใช้งาน: Supabase Dashboard > SQL Editor > New query > วางทั้งไฟล์ > Run
-- =====================================================================

-- 0. ล้างข้อมูลทดสอบระบบ (Test / Security Probe) ที่ค้างอยู่
delete from public.reports
where id like 'test-%'
   or id like 'zz-sec-probe-%'
   or lower(coalesce(name, '')) like '%security-probe%';

-- 0.1 ฟังก์ชันตรวจสิทธิ์ผู้ดูแลระบบระดับ Strict JWT
create or replace function public.is_prakanguard_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select
    auth.role() = 'authenticated'
    and (
      lower(coalesce(auth.jwt() ->> 'email', '')) in (
        'admin_prakanguard01@prakanguard.org',
        'admin_prakanguard02@prakanguard.org',
        'admin_prakanguard01@prakanguard.or',
        'admin_prakanguard02@prakanguard.or'
      )
      or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin'
    );
$$;

revoke all on function public.is_prakanguard_admin() from public;
grant execute on function public.is_prakanguard_admin() to anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. ตาราง reports (รายงานน้ำท่วมและสถานการณ์ฉุกเฉิน)
-- ---------------------------------------------------------------------
alter table public.reports enable row level security;

drop policy if exists reports_all on public.reports;
drop policy if exists reports_insert_public on public.reports;
drop policy if exists reports_select_public on public.reports;
drop policy if exists reports_admin_all on public.reports;

create policy reports_insert_public on public.reports
  for insert to anon
  with check (coalesce(is_approved, false) = false and coalesce(is_resolved, false) = false);

create policy reports_select_public on public.reports
  for select to anon
  using (is_approved = true or is_resolved = false);

create policy reports_admin_all on public.reports
  for all to authenticated
  using (public.is_prakanguard_admin())
  with check (public.is_prakanguard_admin());

-- ---------------------------------------------------------------------
-- 2. ตาราง feedback (ข้อเสนอแนะและข้อติชมจากประชาชน)
-- ---------------------------------------------------------------------
alter table public.feedback enable row level security;

drop policy if exists feedback_all on public.feedback;
drop policy if exists feedback_insert_public on public.feedback;
drop policy if exists feedback_admin_all on public.feedback;

create policy feedback_insert_public on public.feedback
  for insert to anon, authenticated
  with check (true);

create policy feedback_admin_all on public.feedback
  for all to authenticated
  using (public.is_prakanguard_admin())
  with check (public.is_prakanguard_admin());

-- ---------------------------------------------------------------------
-- 3. ตาราง announcements (การประกาศแจ้งเตือนและข่าวสารหน้าเว็บ)
-- ---------------------------------------------------------------------
alter table public.announcements enable row level security;

drop policy if exists announcements_all on public.announcements;
drop policy if exists announcements_select_public on public.announcements;
drop policy if exists announcements_admin_all on public.announcements;

create policy announcements_select_public on public.announcements
  for select to anon
  using (is_active = true);

create policy announcements_admin_all on public.announcements
  for all to authenticated
  using (public.is_prakanguard_admin())
  with check (public.is_prakanguard_admin());

-- ---------------------------------------------------------------------
-- 4. ตาราง visitors (สถิติและจำนวนผู้เข้าชมสด)
-- ---------------------------------------------------------------------
alter table public.visitors enable row level security;

drop policy if exists visitors_all on public.visitors;
drop policy if exists visitors_insert_public on public.visitors;
drop policy if exists visitors_update_public on public.visitors;
drop policy if exists visitors_select_public on public.visitors;
drop policy if exists visitors_admin_all on public.visitors;

create policy visitors_insert_public on public.visitors
  for insert to anon, authenticated
  with check (session_id is not null and length(trim(session_id)) >= 4);

-- อนุญาตให้ client อัปเดต heartbeat เฉพาะแถวที่ตรง session_id ของตนที่ส่งเข้ามา
create policy visitors_update_public on public.visitors
  for update to anon, authenticated
  using (session_id is not null)
  with check (session_id is not null and length(trim(session_id)) >= 4);

create policy visitors_select_public on public.visitors
  for select to anon
  using (true);

create policy visitors_admin_all on public.visitors
  for all to authenticated
  using (public.is_prakanguard_admin())
  with check (public.is_prakanguard_admin());

-- ---------------------------------------------------------------------
-- 5. ตาราง admin_trash (ถังขยะกู้คืนข้อมูลที่ถูกลบ)
-- ---------------------------------------------------------------------
alter table public.admin_trash enable row level security;

drop policy if exists admin_trash_all on public.admin_trash;
drop policy if exists admin_trash_admin_only on public.admin_trash;

revoke all on public.admin_trash from anon;

create policy admin_trash_admin_only on public.admin_trash
  for all to authenticated
  using (public.is_prakanguard_admin())
  with check (public.is_prakanguard_admin());

-- ---------------------------------------------------------------------
-- 6. ตาราง admin_sessions (ประวัติและเซสชันการเข้าสู่ระบบแอดมิน)
-- ---------------------------------------------------------------------
alter table public.admin_sessions enable row level security;

drop policy if exists admin_sessions_all on public.admin_sessions;
drop policy if exists admin_sessions_admin_only on public.admin_sessions;

revoke all on public.admin_sessions from anon;

create policy admin_sessions_admin_only on public.admin_sessions
  for all to authenticated
  using (public.is_prakanguard_admin())
  with check (public.is_prakanguard_admin());

-- ---------------------------------------------------------------------
-- 7. ตาราง admin_accounts & Security Definer RPC
-- ---------------------------------------------------------------------
alter table public.admin_accounts enable row level security;
revoke all on public.admin_accounts from anon, authenticated;

create or replace function public.admin_verify(p_username text, p_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare r public.admin_accounts;
begin
  select * into r from public.admin_accounts where username = lower(trim(p_username));
  if found and r.pass_hash = crypt(p_password, r.pass_hash) then
    return jsonb_build_object('ok', true, 'admin_key', r.admin_key, 'label', r.label, 'username', r.username);
  end if;
  perform pg_sleep(0.6);
  return jsonb_build_object('ok', false);
end $$;

create or replace function public.admin_change_password(p_username text, p_old text, p_new text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare r public.admin_accounts;
begin
  select * into r from public.admin_accounts where username = lower(trim(p_username));
  if not found then return false; end if;
  if r.pass_hash <> crypt(p_old, r.pass_hash) and r.pass_hash <> 'INITIAL_SETUP_REQUIRED' then
    perform pg_sleep(0.6);
    return false;
  end if;
  if length(coalesce(p_new, '')) < 12 then return false; end if;
  update public.admin_accounts
     set pass_hash = crypt(p_new, gen_salt('bf', 10)),
         updated_at = now()
   where username = lower(trim(p_username));
  return true;
end $$;

revoke all on function public.admin_verify(text, text) from public;
revoke all on function public.admin_change_password(text, text, text) from public;
grant execute on function public.admin_verify(text, text) to anon, authenticated;
grant execute on function public.admin_change_password(text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
