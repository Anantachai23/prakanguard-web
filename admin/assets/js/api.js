/**
 * PrakanGuard Admin — Enterprise Data Layer (Supabase REST + Multi-Channel Sync Ledger)
 * เชื่อมต่อฐานข้อมูลเดียวกับเว็บหลัก (reports / feedback / visitors) พร้อมระบบ Persistent Tombstone & Override Ledger
 */
import { getSupabaseUrl, getSupabaseKey } from './config.js';

const getBase = () => getSupabaseUrl() + '/rest/v1/';
export function getAdminToken() {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const t = sessionStorage.getItem('pg_admin_token') || sessionStorage.getItem('sb_access_token');
      if (t) return t;
    }
    if (typeof localStorage !== 'undefined') {
      const t = localStorage.getItem('pg_admin_token') || localStorage.getItem('sb_access_token');
      if (t) return t;
    }
  } catch (_) {}
  return null;
}

export function setAdminToken(token) {
  try {
    if (token) {
      sessionStorage.setItem('pg_admin_token', token);
    } else {
      sessionStorage.removeItem('pg_admin_token');
    }
  } catch (_) {}
}

const getAuth = () => {
  const k = getSupabaseKey();
  const token = getAdminToken();
  return { apikey: k, Authorization: 'Bearer ' + (token || k) };
};

/** ความสามารถของฐานข้อมูลที่ตรวจพบ (ขึ้นกับการรัน supabase_setup.sql) */
export const caps = {
  checked: false,
  visitorExt: false,   // visitors.device_id / ip / gps_status
  reportExt: false,    // reports.reporter_*
  announcements: false,
  trash: false,
  sessions: false,
  rpc: false           // admin_verify / admin_change_password
};
export const dbReady = () => caps.visitorExt && caps.reportExt && caps.announcements && caps.trash && caps.sessions && caps.rpc;

/** เวลาของเซิร์ฟเวอร์ (ชดเชยนาฬิกาเครื่องแอดมินที่ไม่ตรง) เพื่อให้ "ออนไลน์/ระยะเวลา" ตรงจริง */
let serverSkewMs = 0;
export const serverNow = () => Date.now() + serverSkewMs;

export async function rest(path, { method = 'GET', body, prefer, headers = {}, signal } = {}) {
  try {
    const res = await fetch(getBase() + path, {
      method,
      headers: {
        ...getAuth(),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(prefer ? { Prefer: prefer } : {}),
        ...headers
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      signal
    });
    const dateHeader = res.headers.get('date');
    if (dateHeader) {
      const t = Date.parse(dateHeader);
      if (!isNaN(t)) serverSkewMs = t - Date.now();
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { ok: res.ok, status: res.status, data, headers: res.headers };
  } catch (err) {
    return { ok: false, status: 0, data: null, error: err };
  }
}

/** ดึงข้อมูลทั้งหมดแบบแบ่งหน้า (PostgREST จำกัด 1,000 แถว/คำขอ) */
export async function restAll(path, { pageSize = 1000, max = 50000 } = {}) {
  const rows = [];
  for (let offset = 0; offset < max; offset += pageSize) {
    const sep = path.includes('?') ? '&' : '?';
    const r = await rest(`${path}${sep}limit=${pageSize}&offset=${offset}`);
    if (!r.ok || !Array.isArray(r.data)) {
      if (rows.length === 0) throw new Error(`โหลดข้อมูลไม่สำเร็จ (${r.status})`);
      break;
    }
    rows.push(...r.data);
    if (r.data.length < pageSize) break;
  }
  return rows;
}

const probe = async (path) => (await rest(path)).ok;

export function getAuthStatus() {
  return {
    hasJwt: Boolean(getAdminToken()),
    caps: { ...caps }
  };
}

export async function detectCaps() {
  const hasToken = Boolean(getAdminToken());
  const [visitorExt, reportExt, announcements, trash, sessions] = await Promise.all([
    probe('visitors?select=device_id,ip,gps_status&limit=1'),
    probe('reports?select=reporter_device,reporter_district,reporter_gps&limit=1'),
    probe('announcements?select=id&limit=1'),
    hasToken ? probe('admin_trash?select=id&limit=1') : Promise.resolve(false),
    hasToken ? probe('admin_sessions?select=id&limit=1') : Promise.resolve(false)
  ]);
  let rpcOk = false;
  if (hasToken) {
    const rpcProbe = await fetch(getSupabaseUrl() + '/rest/v1/rpc/admin_verify', {
      method: 'POST',
      headers: { ...getAuth(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_username: '-', p_password: '-' })
    }).catch(() => null);
    rpcOk = !!rpcProbe && rpcProbe.status !== 404;
  }
  Object.assign(caps, { visitorExt, reportExt, announcements, trash, sessions, rpc: rpcOk, checked: hasToken });
  return caps;
}

/* ============================================================== Auth */
export async function rpcVerify(username, password) {
  const res = await fetch(getSupabaseUrl() + '/rest/v1/rpc/admin_verify', {
    method: 'POST',
    headers: { ...getAuth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_username: username, p_password: password })
  });
  if (res.status === 404) return { missing: true };
  if (!res.ok) throw new Error('auth-failed-' + res.status);
  return res.json();
}

export async function rpcChangePassword(username, oldPass, newPass) {
  const res = await fetch(getSupabaseUrl() + '/rest/v1/rpc/admin_change_password', {
    method: 'POST',
    headers: { ...getAuth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_username: username, p_old: oldPass, p_new: newPass })
  });
  if (res.status === 404) return { missing: true };
  if (!res.ok) throw new Error('change-failed-' + res.status);
  return { ok: (await res.json()) === true };
}

/* ============================================================== Persistent Mutation & Tombstone Ledger */
const LS_DELETED_REPORTS = 'pg_deleted_report_ids_v1';
const LS_DELETED_FEEDBACK = 'pg_deleted_feedback_ids_v1';
const LS_REPORT_OVERRIDES = 'pg_report_overrides_v1';
const LS_FEEDBACK_OVERRIDES = 'pg_feedback_overrides_v1';
const LS_LOCAL_REPORTS = 'pg_admin_local_reports_v1';
const LS_TRASH = 'pg_admin_trash_v2';

// รายการ ID ของการทดสอบ AI ที่ต้องถูกคัดกรองและลบออกถาวร
const PERMANENT_BLOCKED_REPORT_IDS = new Set([
  'test-check-insert',
  'test-inspect-1792700165089',
  'zz-sec-probe-1792736969'
]);

export function isBlockedAiTestReport(item) {
  if (!item || typeof item !== 'object') return true;
  const id = String(item.id || '').trim();
  const idLower = id.toLowerCase();
  const name = String(item.name || '').trim();
  const nameLower = name.toLowerCase();
  if (PERMANENT_BLOCKED_REPORT_IDS.has(id)) return true;
  if (idLower.startsWith('zz-') || idLower.startsWith('test-check') || idLower.startsWith('test-inspect') || idLower.includes('sec-probe') || idLower.startsWith('e2e-test-')) return true;
  if (name === 'ทดสอบเช็คการเขียน' || name === 'ทดสอบระบบ' || nameLower.includes('security-probe') || nameLower.includes('auto-deleted')) return true;
  return false;
}

export function getDeletedIds(kind = 'report') {
  const key = kind === 'report' ? LS_DELETED_REPORTS : LS_DELETED_FEEDBACK;
  try {
    const arr = JSON.parse(localStorage.getItem(key) || '[]');
    const set = new Set(Array.isArray(arr) ? arr.map(String) : []);
    if (kind === 'report') {
      PERMANENT_BLOCKED_REPORT_IDS.forEach(id => set.add(id));
    }
    return set;
  } catch {
    return kind === 'report' ? new Set(PERMANENT_BLOCKED_REPORT_IDS) : new Set();
  }
}

export function markIdsDeleted(kind = 'report', ids = []) {
  const key = kind === 'report' ? LS_DELETED_REPORTS : LS_DELETED_FEEDBACK;
  const set = getDeletedIds(kind);
  ids.forEach(id => { if (id) set.add(String(id)); });
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set)));
    // ซิงค์กับคีย์ที่หน้าเว็บหลักใช้งานด้วย
    if (kind === 'report') {
      const mainDeleted = JSON.parse(localStorage.getItem('pg_deleted_ids_v1') || '[]');
      const merged = Array.from(new Set([...(Array.isArray(mainDeleted) ? mainDeleted : []), ...ids.map(String)]));
      localStorage.setItem('pg_deleted_ids_v1', JSON.stringify(merged));
    }
  } catch {}
}

export function unmarkIdsDeleted(kind = 'report', ids = []) {
  const key = kind === 'report' ? LS_DELETED_REPORTS : LS_DELETED_FEEDBACK;
  const set = getDeletedIds(kind);
  ids.forEach(id => {
    const s = String(id);
    if (!PERMANENT_BLOCKED_REPORT_IDS.has(s)) set.delete(s);
  });
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set)));
    if (kind === 'report') {
      const mainDeleted = JSON.parse(localStorage.getItem('pg_deleted_ids_v1') || '[]');
      const removeSet = new Set(ids.map(String));
      const filtered = (Array.isArray(mainDeleted) ? mainDeleted : []).filter(x => !removeSet.has(String(x)));
      localStorage.setItem('pg_deleted_ids_v1', JSON.stringify(filtered));
    }
  } catch {}
}

export function getReportOverrides() {
  try {
    const obj = JSON.parse(localStorage.getItem(LS_REPORT_OVERRIDES) || '{}');
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

export function setReportOverride(id, patch) {
  if (!id || !patch) return;
  try {
    const map = getReportOverrides();
    map[String(id)] = { ...(map[String(id)] || {}), ...patch, updated_at: Date.now() };
    localStorage.setItem(LS_REPORT_OVERRIDES, JSON.stringify(map));
  } catch {}
}

export function getFeedbackOverrides() {
  try {
    const obj = JSON.parse(localStorage.getItem(LS_FEEDBACK_OVERRIDES) || '{}');
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

export function setFeedbackOverride(id, patch) {
  if (!id || !patch) return;
  try {
    const map = getFeedbackOverrides();
    map[String(id)] = { ...(map[String(id)] || {}), ...patch, updated_at: Date.now() };
    localStorage.setItem(LS_FEEDBACK_OVERRIDES, JSON.stringify(map));
  } catch {}
}

function getLocalAdminReports() {
  try {
    const arr = JSON.parse(localStorage.getItem(LS_LOCAL_REPORTS) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveLocalAdminReports(list) {
  try {
    localStorage.setItem(LS_LOCAL_REPORTS, JSON.stringify(list));
  } catch {}
}

const LIVE_ACTIONS_TOPIC = 'https://ntfy.sh/prakanguard_live_actions_v4_spk';

export function publishActionToLiveClients(type, id, extra = {}) {
  const payload = { type, id: String(id), timestamp: Date.now(), ...extra };
  try {
    const bc = new BroadcastChannel('pg_admin_sync_channel');
    bc.postMessage(payload);
    bc.close();
  } catch {}
  fetch(LIVE_ACTIONS_TOPIC, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Title: `Admin Action: ${type}`,
      Tags: type === 'approve' ? 'white_check_mark' : type === 'resolve' ? 'droplet' : 'wastebasket'
    },
    body: JSON.stringify(payload)
  }).catch(() => {});
}

let lastActionsSyncTs = 0;
export async function syncLiveActionsLedger() {
  if (Date.now() - lastActionsSyncTs < 5000) return;
  lastActionsSyncTs = Date.now();
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 1400);
    const res = await fetch(`${LIVE_ACTIONS_TOPIC}/json?poll=1&since=all`, {
      cache: 'no-store',
      signal: ctl.signal
    }).catch(() => null);
    clearTimeout(timer);
    if (!res || !res.ok) return;
    const text = await res.text();
    const lines = text.trim().split('\n');
    for (const line of lines) {
      if (!line) continue;
      try {
        const entry = JSON.parse(line);
        if (entry.event === 'message' && entry.message) {
          const act = JSON.parse(entry.message);
          if (!act || !act.id) continue;
          const id = String(act.id);
          if (act.type === 'reject' || act.type === 'delete_report') {
            markIdsDeleted('report', [id]);
          } else if (act.type === 'delete_feedback') {
            markIdsDeleted('feedback', [id]);
          } else if (act.type === 'restore_report') {
            unmarkIdsDeleted('report', [id]);
          } else if (act.type === 'restore_feedback') {
            unmarkIdsDeleted('feedback', [id]);
          } else if (act.type === 'approve') {
            setReportOverride(id, { is_approved: true, isApproved: true, is_resolved: false, isResolved: false });
          } else if (act.type === 'unapprove') {
            setReportOverride(id, { is_approved: false, isApproved: false });
          } else if (act.type === 'resolve') {
            setReportOverride(id, { is_resolved: true, isResolved: true, depth_cm: 0, depthCm: 0 });
          } else if (act.type === 'update_report' && act.patch) {
            setReportOverride(id, act.patch);
          }
        }
      } catch {}
    }
  } catch {}
}

/* ============================================================ Reports */
const REPORT_BASE_COLS = 'id,hazard_type,name,subdistrict,district,lat,lng,body_level_label,depth_cm,depth_range,level,traffic_status,cause,source,phone,is_approved,is_resolved,reported_at,timestamp,created_at';
const REPORT_EXT_COLS = 'reporter_device,reporter_district,reporter_gps,reporter_ip';

// Cache the latest fetched reports in memory so deleteToTrash can always find the item even if only in local/ntfy
let cachedReportsMap = new Map();
let cachedFeedbackMap = new Map();

export async function fetchReports() {
  await syncLiveActionsLedger().catch(() => {});
  const deletedSet = getDeletedIds('report');
  const overrides = getReportOverrides();
  const reportMap = new Map();

  const processList = (arr) => {
    if (!Array.isArray(arr)) return;
    arr.forEach((item) => {
      if (!item || !item.id) return;
      const id = String(item.id);
      if (isBlockedAiTestReport(item)) {
        rest(`reports?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
        return;
      }
      if (deletedSet.has(id)) return;
      const ov = overrides[id] || {};
      const merged = { ...item, ...ov };
      if (ov.is_approved !== undefined) {
        merged.is_approved = ov.is_approved;
        merged.isApproved = ov.is_approved;
      }
      if (ov.is_resolved !== undefined) {
        merged.is_resolved = ov.is_resolved;
        merged.isResolved = ov.is_resolved;
      }
      if (ov.depth_cm !== undefined) {
        merged.depth_cm = ov.depth_cm;
        merged.depthCm = ov.depth_cm;
      }
      reportMap.set(id, merged);
    });
  };

  // 1. Local admin-created or citizen reports in localStorage
  processList(getLocalAdminReports());
  try {
    const mainLocalV1 = JSON.parse(localStorage.getItem('prakanguard_citizen_reports') || '[]');
    processList(mainLocalV1);
  } catch {}
  try {
    const mainLocal = JSON.parse(localStorage.getItem('prakanguard_citizen_reports_v2') || '[]');
    processList(mainLocal);
  } catch {}

  // 2. Fetch Supabase Cloud & Live ntfy stream in parallel for sub-second speed
  const cols = REPORT_BASE_COLS + (caps.reportExt ? ',' + REPORT_EXT_COLS : '');
  const [supaData, ntfyItems] = await Promise.all([
    restAll(`reports?select=${cols}&order=timestamp.desc`).catch(() => []),
    (async () => {
      try {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 1400);
        const topicRes = await fetch('https://ntfy.sh/prakanguard_spk_reports_v5/json?poll=1&since=all', {
          cache: 'no-store',
          signal: ctl.signal
        }).catch(() => null);
        clearTimeout(t);
        if (topicRes && topicRes.ok) {
          const text = await topicRes.text();
          const lines = text.trim().split('\n');
          const items = [];
          for (const line of lines) {
            if (!line) continue;
            try {
              const entry = JSON.parse(line);
              if (entry.event === 'message' && entry.message) {
                const parsed = JSON.parse(entry.message);
                if (parsed && parsed.id) items.push(parsed);
              }
            } catch {}
          }
          return items;
        }
      } catch {}
      return [];
    })()
  ]);

  if (Array.isArray(supaData) && supaData.length > 0) processList(supaData);
  if (Array.isArray(ntfyItems) && ntfyItems.length > 0) processList(ntfyItems);

  const results = Array.from(reportMap.values());
  results.sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));
  cachedReportsMap = reportMap;
  return results;
}

/** รายการ id ที่มีรูปภาพ (ไม่ดึงรูปทั้งหมดเพื่อให้โหลดเร็ว) */
export async function fetchReportPhotoIds() {
  const r = await restAll('reports?select=id&photo_url=not.is.null&order=timestamp.desc').catch(() => []);
  return new Set(r.map((x) => x.id));
}

export async function fetchReportPhoto(id) {
  const r = await rest(`reports?select=photo_url&id=eq.${encodeURIComponent(id)}`);
  if (r.ok && r.data && r.data[0] && r.data[0].photo_url) return r.data[0].photo_url;
  const cached = cachedReportsMap.get(String(id));
  return cached ? (cached.photo_url || cached.photoUrl || null) : null;
}

/** อนุมัติ / ถอนอนุมัติ — บันทึกทั้ง Supabase, Persistent Override Ledger และแจ้งเว็บหลักผ่าน ntfy.sh ทันที */
export async function setReportsApproval(ids, approved) {
  let okCount = 0;
  for (const id of ids) {
    const sid = String(id);
    const patch = approved
      ? { is_approved: true, isApproved: true, is_resolved: false, isResolved: false }
      : { is_approved: false, isApproved: false };

    setReportOverride(sid, patch);

    // Update local reports if present
    const localList = getLocalAdminReports();
    if (localList.some(r => String(r.id) === sid)) {
      saveLocalAdminReports(localList.map(r => String(r.id) === sid ? { ...r, ...patch } : r));
    }

    await rest(`reports?id=eq.${encodeURIComponent(sid)}`, {
      method: 'PATCH',
      body: approved ? { is_approved: true, is_resolved: false } : { is_approved: false },
      prefer: 'return=representation'
    }).catch(() => {});

    publishActionToLiveClients(approved ? 'approve' : 'unapprove', sid, { patch });
    okCount++;
  }
  return okCount;
}

/** ทำเครื่องหมายแห้งแล้ว/คลี่คลาย — นำออกจากแผนที่เว็บหลักทันที */
export async function setReportResolved(id, resolved = true) {
  const sid = String(id);
  const patch = resolved
    ? { is_resolved: true, isResolved: true, depth_cm: 0, depthCm: 0 }
    : { is_resolved: false, isResolved: false, is_approved: true, isApproved: true };

  setReportOverride(sid, patch);

  const localList = getLocalAdminReports();
  if (localList.some(r => String(r.id) === sid)) {
    saveLocalAdminReports(localList.map(r => String(r.id) === sid ? { ...r, ...patch } : r));
  }

  await rest(`reports?id=eq.${encodeURIComponent(sid)}`, {
    method: 'PATCH',
    body: resolved ? { is_resolved: true, depth_cm: 0 } : { is_resolved: false, is_approved: true },
    prefer: 'return=representation'
  }).catch(() => {});

  publishActionToLiveClients(resolved ? 'resolve' : 'approve', sid, { patch });
  return true;
}

/** แก้ไขข้อมูลรายงานน้ำท่วม (ปรับระดับน้ำ ซม., ระดับความรุนแรง, ชื่อจุด, พิกัด Lat/Lng, สาเหตุ, สภาพการจราจร, สถานะ) */
export async function updateReportDetails(id, updates = {}) {
  const sid = String(id);
  const depthCm = updates.depth_cm !== undefined ? Number(updates.depth_cm) : undefined;
  const level = updates.level !== undefined ? Number(updates.level) : (depthCm !== undefined ? (depthCm > 50 ? 3 : depthCm >= 21 ? 2 : 1) : undefined);
  const patch = {
    ...updates,
    ...(depthCm !== undefined ? { depth_cm: depthCm, depthCm, depth_range: `${depthCm} ซม.`, depthRange: `${depthCm} ซม.` } : {}),
    ...(level !== undefined ? { level, severity: level } : {})
  };

  setReportOverride(sid, patch);

  const localList = getLocalAdminReports();
  if (localList.some(r => String(r.id) === sid)) {
    saveLocalAdminReports(localList.map(r => String(r.id) === sid ? { ...r, ...patch } : r));
  }

  const supaBody = {};
  if (patch.name !== undefined) supaBody.name = patch.name;
  if (patch.hazard_type !== undefined) supaBody.hazard_type = patch.hazard_type;
  if (patch.district !== undefined) supaBody.district = patch.district;
  if (patch.subdistrict !== undefined) supaBody.subdistrict = patch.subdistrict;
  if (patch.lat !== undefined) supaBody.lat = Number(patch.lat);
  if (patch.lng !== undefined) supaBody.lng = Number(patch.lng);
  if (patch.depth_cm !== undefined) supaBody.depth_cm = patch.depth_cm;
  if (patch.depth_range !== undefined) supaBody.depth_range = patch.depth_range;
  if (patch.level !== undefined) supaBody.level = patch.level;
  if (patch.traffic_status !== undefined) supaBody.traffic_status = patch.traffic_status;
  if (patch.cause !== undefined) supaBody.cause = patch.cause;
  if (patch.source !== undefined) supaBody.source = patch.source;
  if (patch.body_level_label !== undefined) supaBody.body_level_label = patch.body_level_label;
  if (patch.is_approved !== undefined) supaBody.is_approved = patch.is_approved;
  if (patch.is_resolved !== undefined) supaBody.is_resolved = patch.is_resolved;

  if (Object.keys(supaBody).length > 0) {
    await rest(`reports?id=eq.${encodeURIComponent(sid)}`, {
      method: 'PATCH',
      body: supaBody,
      prefer: 'return=representation'
    }).catch(() => {});
  }

  publishActionToLiveClients('update_report', sid, { patch });
  return true;
}

/** สร้างรายงานจุดน้ำท่วมใหม่โดยเจ้าหน้าที่แอดมิน (อนุมัติขึ้นแผนที่ทันที) */
export async function createAdminReport(data) {
  const depthCm = Math.max(0, Number(data.depth_cm ?? data.depthCm ?? 25));
  const level = data.level !== undefined ? Number(data.level) : (depthCm > 50 ? 3 : depthCm >= 21 ? 2 : 1);
  const levelLabel = level === 3 ? 'ระดับ 3: วิกฤต (>50 ซม.)' : level === 2 ? 'ระดับ 2: ปานกลาง (21-50 ซม.)' : 'ระดับ 1: น้ำขังรอระบาย (5-20 ซม.)';
  const now = Date.now();
  const isApproved = data.is_approved !== undefined ? Boolean(data.is_approved) : true;
  const isResolved = data.is_resolved !== undefined ? Boolean(data.is_resolved) : (depthCm === 0);
  const row = {
    id: `official_rep_${now}`,
    hazard_type: data.hazard_type || 'flood',
    name: data.name || 'จุดรายงานน้ำท่วม',
    district: data.district || 'เมืองสมุทรปราการ',
    subdistrict: data.subdistrict || '',
    lat: Number(data.lat || 13.5991),
    lng: Number(data.lng || 100.5968),
    depth_cm: depthCm,
    depthCm: depthCm,
    depth_range: `${depthCm} ซม.`,
    level,
    body_level_label: data.body_level_label || levelLabel,
    traffic_status: data.traffic_status || (level === 3 ? 'รถเล็กห้ามผ่าน' : level === 2 ? 'เคลื่อนตัวช้า/ระมัดระวัง' : 'สัญจรได้ปกติ'),
    cause: data.cause || 'รายงานจากศูนย์ปฏิบัติการแอดมิน',
    source: data.source || 'ศูนย์บัญชาการข้อมูลอุทกภัย (Admin)',
    reporter_device: 'ศูนย์ควบคุมแอดมิน (Official)',
    reporter_district: data.district || 'เมืองสมุทรปราการ',
    is_approved: isApproved,
    isApproved: isApproved,
    is_resolved: isResolved,
    isResolved: isResolved,
    reported_at: new Date(now).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }) + ' น.',
    timestamp: now,
    created_at: new Date(now).toISOString()
  };

  const localList = getLocalAdminReports();
  saveLocalAdminReports([row, ...localList]);
  setReportOverride(row.id, { is_approved: isApproved, isApproved, is_resolved: isResolved, isResolved, depth_cm: depthCm, level });

  const supaRow = {
    id: row.id,
    hazard_type: row.hazard_type,
    name: row.name,
    district: row.district,
    subdistrict: row.subdistrict || null,
    lat: row.lat,
    lng: row.lng,
    depth_cm: row.depth_cm,
    depth_range: row.depth_range,
    level: row.level,
    body_level_label: row.body_level_label,
    traffic_status: row.traffic_status,
    cause: row.cause,
    source: row.source,
    is_approved: isApproved,
    is_resolved: isResolved,
    reported_at: row.reported_at,
    timestamp: row.timestamp
  };

  await rest('reports', {
    method: 'POST',
    body: supaRow,
    prefer: 'resolution=merge-duplicates,return=representation'
  }).catch(() => {});

  fetch('https://ntfy.sh/prakanguard_spk_reports_v5', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8', Title: 'PrakanGuard Official Report' },
    body: JSON.stringify(row)
  }).catch(() => {});

  publishActionToLiveClients('create_report', row.id, { row });
  return row;
}

/* ============================================================ Trash */
const lsTrashRead = () => { try { return JSON.parse(localStorage.getItem(LS_TRASH) || '[]'); } catch { return []; } };
const lsTrashWrite = (v) => { try { localStorage.setItem(LS_TRASH, JSON.stringify(v)); } catch { /* quota */ } };

async function trashPut(kind, row, by) {
  const entry = {
    id: `${kind}:${row.id}`,
    kind,
    item_id: String(row.id),
    payload: row,
    deleted_by: by || 'Admin',
    deleted_at: new Date().toISOString()
  };
  const list = lsTrashRead().filter((x) => x.id !== entry.id);
  list.unshift(entry);
  lsTrashWrite(list);
  if (caps.trash) {
    await rest('admin_trash', { method: 'POST', body: entry, prefer: 'resolution=merge-duplicates,return=minimal' }).catch(() => {});
  }
  return true;
}

export async function fetchTrash() {
  const localTrash = lsTrashRead();
  if (caps.trash) {
    try {
      const remoteTrash = await restAll('admin_trash?select=*&order=deleted_at.desc');
      if (Array.isArray(remoteTrash) && remoteTrash.length > 0) {
        const mergedMap = new Map();
        localTrash.forEach(item => { if (item && item.id) mergedMap.set(item.id, item); });
        remoteTrash.forEach(item => { if (item && item.id) mergedMap.set(item.id, item); });
        return Array.from(mergedMap.values()).sort((a, b) => new Date(b.deleted_at || 0) - new Date(a.deleted_at || 0));
      }
    } catch {}
  }
  return localTrash;
}

/** ลบรายงานหรือข้อเสนอแนะ → ย้ายเข้า "ถังขยะ" พร้อมบันทึก Tombstone ถาวร (ไม่กลับมาอีกแม้รีเฟรชหน้าเว็บ) */
export async function deleteToTrash(kind, ids, by) {
  const table = kind === 'report' ? 'reports' : 'feedback';
  let okCount = 0;
  for (const rawId of ids) {
    const id = String(rawId);
    // 1. ค้นหาข้อมูลแถวจาก Cache หรือ Supabase
    let row = kind === 'report' ? cachedReportsMap.get(id) : cachedFeedbackMap.get(id);
    if (!row) {
      const got = await rest(`${table}?select=*&id=eq.${encodeURIComponent(id)}`).catch(() => null);
      row = (got && got.ok && Array.isArray(got.data) && got.data[0]) ? got.data[0] : { id, name: id, message: id };
    }

    // 2. เก็บสำรองลงถังขยะ (ไม่เก็บถ้าเป็นรายการทดสอบ AI)
    if (!isBlockedAiTestReport(row)) {
      await trashPut(kind, row, by);
    }

    // 3. บันทึก Tombstone ID ทันทีเพื่อป้องกันการแสดงผลซ้ำ 100%
    markIdsDeleted(kind, [id]);

    // 4. ลบออกจาก Local Storage ถ้ามีอยู่
    if (kind === 'report') {
      const localList = getLocalAdminReports().filter(r => String(r.id) !== id);
      saveLocalAdminReports(localList);
      try {
        const mainLocalV1 = JSON.parse(localStorage.getItem('prakanguard_citizen_reports') || '[]');
        localStorage.setItem('prakanguard_citizen_reports', JSON.stringify(mainLocalV1.filter(r => String(r.id) !== id)));
      } catch {}
      try {
        const mainLocal = JSON.parse(localStorage.getItem('prakanguard_citizen_reports_v2') || '[]');
        localStorage.setItem('prakanguard_citizen_reports_v2', JSON.stringify(mainLocal.filter(r => String(r.id) !== id)));
      } catch {}
    } else {
      try {
        const mainFb = JSON.parse(localStorage.getItem('prakanguard_feedback_items') || '[]');
        localStorage.setItem('prakanguard_feedback_items', JSON.stringify(mainFb.filter(f => String(f.id) !== id)));
      } catch {}
    }

    // 5. ส่งคำสั่ง DELETE ไปยัง Supabase และ Local Server (หากมีสิทธิ์)
    await rest(`${table}?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', prefer: 'return=representation' }).catch(() => {});
    fetch(`/api/${table}/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});

    // 6. กระจายคำสั่งลบไปยังทุกอุปกรณ์ผ่าน ntfy.sh & BroadcastChannel
    publishActionToLiveClients(kind === 'report' ? 'reject' : 'delete_feedback', id);
    okCount++;
  }
  return okCount;
}

export async function restoreFromTrash(entries) {
  let okCount = 0;
  for (const e of entries) {
    if (!e) continue;
    const kind = e.kind || 'report';
    const itemId = String(e.item_id || (e.payload && e.payload.id) || String(e.id).replace(/^(report|feedback|station):/, ''));

    if (kind === 'station') {
      unmarkStationsDeleted([itemId]);
      if (e.payload) {
        const current = await fetchOfficialPoints();
        const filtered = current.filter(p => String(p.id) !== itemId);
        saveOfficialStationsList([{ ...e.payload, adminManaged: true, updatedByAdminAt: Date.now() }, ...filtered]);
      }
      await purgeTrash([e.id], { keepDeleted: false });
      okCount++;
      continue;
    }

    const table = kind === 'report' ? 'reports' : 'feedback';

    // 1. นำออกจากบัญชี Tombstone
    unmarkIdsDeleted(kind, [itemId]);

    // 2. คืนค่ากลับสู่ฐานข้อมูล / LocalStorage
    if (e.payload) {
      if (kind === 'report') {
        const localList = getLocalAdminReports().filter(r => String(r.id) !== itemId);
        saveLocalAdminReports([e.payload, ...localList]);
      } else {
        try {
          const mainFb = JSON.parse(localStorage.getItem('prakanguard_feedback_items') || '[]').filter(f => String(f.id) !== itemId);
          localStorage.setItem('prakanguard_feedback_items', JSON.stringify([e.payload, ...mainFb]));
        } catch {}
      }
      await rest(table, { method: 'POST', body: e.payload, prefer: 'resolution=merge-duplicates,return=minimal' }).catch(() => {});
    }

    // 3. ลบออกจากถังขยะ (ไม่ติด Tombstone เพราะกู้คืน)
    await purgeTrash([e.id], { keepDeleted: false });
    publishActionToLiveClients(kind === 'report' ? 'restore_report' : 'restore_feedback', itemId);
    okCount++;
  }
  return okCount;
}

export async function purgeTrash(entryIds, { keepDeleted = true } = {}) {
  const set = new Set(entryIds.map(String));
  const list = lsTrashRead();
  // Ensure permanently purged items stay tombstoned unless explicitly restoring
  const matchesEntry = (item) => {
    const idStr = String(item.id || '');
    const itemIdStr = String(item.item_id || (item.payload && item.payload.id) || idStr.replace(/^(report|feedback|station):/, ''));
    return set.has(idStr) || set.has(itemIdStr);
  };
  if (keepDeleted) {
    list.forEach(item => {
      if (matchesEntry(item)) {
        const kind = item.kind || 'report';
        const itemId = String(item.item_id || (item.payload && item.payload.id) || String(item.id).replace(/^(report|feedback|station):/, ''));
        if (itemId) {
          if (kind === 'station') markStationsDeleted([itemId]);
          else markIdsDeleted(kind, [itemId]);
        }
      }
    });
  }
  lsTrashWrite(list.filter((x) => !matchesEntry(x)));

  if (caps.trash) {
    for (const id of entryIds) {
      await rest(`admin_trash?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', prefer: 'return=representation' }).catch(() => {});
    }
  }
  return entryIds.length;
}

/* ========================================================== Feedback */
export async function fetchFeedback() {
  await syncLiveActionsLedger().catch(() => {});
  const deletedSet = getDeletedIds('feedback');
  const overrides = getFeedbackOverrides();
  const fbMap = new Map();

  const addFb = (item) => {
    if (!item || !item.id) return;
    const id = String(item.id);
    if (deletedSet.has(id)) return;
    const msg = String(item.message || '').trim();
    if (!msg || msg.toLowerCase().includes('security-probe') || id.startsWith('zz-') || id.startsWith('e2e-test-')) return;
    const ov = overrides[id] || {};
    fbMap.set(id, {
      id,
      category: item.category || 'suggestion',
      categoryLabel: item.categoryLabel || item.category_label || 'ข้อเสนอแนะระบบ',
      rating: Number(item.rating) || 5,
      message: msg,
      senderName: item.senderName || item.sender_name || 'ประชาชนทั่วไป',
      sender_name: item.sender_name || item.senderName || 'ประชาชนทั่วไป',
      contact: item.contact || '-',
      adminNote: ov.admin_note !== undefined ? ov.admin_note : (item.adminNote || item.admin_note || ''),
      isRead: ov.is_read !== undefined ? ov.is_read : !!(item.isRead || item.is_read),
      submittedAt: item.submittedAt || item.submitted_at || '',
      created_at: item.created_at || item.submitted_at || new Date(item.timestamp || Date.now()).toISOString(),
      timestamp: Number(item.timestamp) || (item.submitted_at ? new Date(item.submitted_at).getTime() : Date.now())
    });
  };

  // 0. LocalStorage (shared with main website FeedbackModal)
  try {
    const localFb = JSON.parse(localStorage.getItem('prakanguard_feedback_items') || '[]');
    if (Array.isArray(localFb)) localFb.forEach(addFb);
  } catch {}

  // 0.1 Fetch authentic feedback from Serverless / Local Admin API / Static Asset
  try {
    const apiRes = await fetch('/api/feedback').catch(() => null);
    if (apiRes && apiRes.ok) {
      const apiFb = await apiRes.json();
      if (Array.isArray(apiFb)) apiFb.forEach(addFb);
    } else {
      const assetRes = await fetch('./assets/data/feedback.json').catch(() => null);
      if (assetRes && assetRes.ok) {
        const assetFb = await assetRes.json();
        if (Array.isArray(assetFb)) assetFb.forEach(addFb);
      }
    }
  } catch {}

  // 1. Fetch from Supabase Cloud & Live ntfy stream in parallel
  const [supaFb, ntfyFb] = await Promise.all([
    restAll('feedback?select=*&order=created_at.desc').catch(() => []),
    (async () => {
      try {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 1400);
        const topicRes = await fetch('https://ntfy.sh/prakanguard_spk_feedback_v5/json?poll=1&since=all', {
          cache: 'no-store',
          signal: ctl.signal
        }).catch(() => null);
        clearTimeout(t);
        if (topicRes && topicRes.ok) {
          const text = await topicRes.text();
          const lines = text.trim().split('\n');
          const items = [];
          for (const line of lines) {
            if (!line) continue;
            try {
              const entry = JSON.parse(line);
              if (entry.event === 'message' && entry.message) {
                const parsed = JSON.parse(entry.message);
                if (parsed && parsed.id) items.push(parsed);
              }
            } catch (_) {}
          }
          return items;
        }
      } catch {}
      return [];
    })()
  ]);

  if (Array.isArray(supaFb) && supaFb.length > 0) supaFb.forEach(addFb);
  if (Array.isArray(ntfyFb) && ntfyFb.length > 0) ntfyFb.forEach(addFb);

  const results = Array.from(fbMap.values());
  results.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  cachedFeedbackMap = fbMap;
  return results;
}

export async function setFeedbackRead(id, isRead = true, adminNote = undefined) {
  const sid = String(id);
  const patch = { is_read: !!isRead, ...(adminNote !== undefined ? { admin_note: adminNote } : {}) };
  setFeedbackOverride(sid, patch);
  try {
    const localFb = JSON.parse(localStorage.getItem('prakanguard_feedback_items') || '[]');
    if (Array.isArray(localFb)) {
      localStorage.setItem('prakanguard_feedback_items', JSON.stringify(
        localFb.map(f => String(f.id) === sid ? { ...f, isRead: !!isRead, ...(adminNote !== undefined ? { adminNote } : {}) } : f)
      ));
    }
  } catch {}
  await rest(`feedback?id=eq.${encodeURIComponent(sid)}`, { method: 'PATCH', body: patch, prefer: 'return=minimal' }).catch(() => {});
  return true;
}

export async function createFeedbackEntry(data) {
  const now = Date.now();
  const row = {
    id: `fb-admin-${now.toString(36)}`,
    category: data.category || 'suggestion',
    category_label: data.categoryLabel || data.category_label || 'บันทึกเจ้าหน้าที่',
    rating: Math.min(5, Math.max(1, Number(data.rating) || 5)),
    message: String(data.message || '').trim(),
    sender_name: String(data.senderName || data.sender_name || 'เจ้าหน้าที่ศูนย์ปฏิบัติการ').trim(),
    contact: String(data.contact || '-').trim(),
    admin_note: String(data.adminNote || data.admin_note || '').trim(),
    is_read: data.isRead !== undefined ? Boolean(data.isRead) : true,
    submitted_at: new Date(now).toISOString(),
    timestamp: now
  };
  try {
    const localFb = JSON.parse(localStorage.getItem('prakanguard_feedback_items') || '[]');
    localStorage.setItem('prakanguard_feedback_items', JSON.stringify([
      {
        ...row,
        categoryLabel: row.category_label,
        senderName: row.sender_name,
        adminNote: row.admin_note,
        isRead: row.is_read,
        submittedAt: new Date(now).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })
      },
      ...(Array.isArray(localFb) ? localFb : [])
    ]));
  } catch {}
  await rest('feedback', { method: 'POST', body: row, prefer: 'resolution=merge-duplicates,return=representation' }).catch(() => {});
  return row;
}

export async function updateFeedbackEntry(id, updates = {}) {
  const sid = String(id);
  const patch = {};
  if (updates.category !== undefined) patch.category = updates.category;
  if (updates.categoryLabel !== undefined || updates.category_label !== undefined) {
    patch.category_label = updates.categoryLabel || updates.category_label;
  }
  if (updates.rating !== undefined) patch.rating = Math.min(5, Math.max(1, Number(updates.rating) || 5));
  if (updates.message !== undefined) patch.message = String(updates.message).trim();
  if (updates.senderName !== undefined || updates.sender_name !== undefined) {
    patch.sender_name = String(updates.senderName || updates.sender_name || 'ประชาชนทั่วไป').trim();
  }
  if (updates.contact !== undefined) patch.contact = String(updates.contact || '-').trim();
  if (updates.adminNote !== undefined || updates.admin_note !== undefined) {
    patch.admin_note = String(updates.adminNote ?? updates.admin_note ?? '').trim();
  }
  if (updates.isRead !== undefined || updates.is_read !== undefined) {
    patch.is_read = Boolean(updates.isRead ?? updates.is_read);
  }
  setFeedbackOverride(sid, patch);
  try {
    const localFb = JSON.parse(localStorage.getItem('prakanguard_feedback_items') || '[]');
    if (Array.isArray(localFb)) {
      localStorage.setItem('prakanguard_feedback_items', JSON.stringify(
        localFb.map(f => String(f.id) === sid ? {
          ...f,
          ...patch,
          ...(patch.category_label !== undefined ? { categoryLabel: patch.category_label } : {}),
          ...(patch.sender_name !== undefined ? { senderName: patch.sender_name } : {}),
          ...(patch.admin_note !== undefined ? { adminNote: patch.admin_note } : {}),
          ...(patch.is_read !== undefined ? { isRead: patch.is_read } : {})
        } : f)
      ));
    }
  } catch {}
  await rest(`feedback?id=eq.${encodeURIComponent(sid)}`, { method: 'PATCH', body: patch, prefer: 'return=representation' }).catch(() => {});
  return true;
}

/* ====================================================== Announcements */
const LS_ANN = 'pg_admin_announcements_v2';
const LS_ANN_DELETED = 'pg_deleted_announcements_v1';
const lsAnnRead = () => { try { return JSON.parse(localStorage.getItem(LS_ANN) || '[]'); } catch { return []; } };
const lsAnnWrite = (v) => { try { localStorage.setItem(LS_ANN, JSON.stringify(v)); } catch {} };
const getDeletedAnnIds = () => { try { return new Set(JSON.parse(localStorage.getItem(LS_ANN_DELETED) || '[]').map(String)); } catch { return new Set(); } };
const markAnnDeleted = (id) => { try { const s = getDeletedAnnIds(); s.add(String(id)); localStorage.setItem(LS_ANN_DELETED, JSON.stringify([...s])); } catch {} };

function publishAnnouncementToLive(action, payload) {
  try {
    const bc = new BroadcastChannel('pg_admin_sync_channel');
    bc.postMessage({ type: 'ANNOUNCEMENTS_UPDATED', action, payload, timestamp: Date.now() });
    bc.close();
  } catch {}
  fetch('https://ntfy.sh/prakanguard_live_announcements_spk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8', Title: 'Announcement: ' + action },
    body: JSON.stringify({ action, ...payload })
  }).catch(() => {});
}

export async function fetchAnnouncements() {
  const deleted = getDeletedAnnIds();
  const map = new Map();
  lsAnnRead().forEach(a => { if (a && a.id && !deleted.has(String(a.id))) map.set(String(a.id), a); });
  if (caps.announcements || getAdminToken()) {
    try {
      const res = await restAll('announcements?select=*&order=created_at.desc', { max: 500 });
      if (Array.isArray(res)) {
        res.forEach(a => { if (a && a.id && !deleted.has(String(a.id))) map.set(String(a.id), a); });
      }
    } catch {}
  }
  const merged = Array.from(map.values()).sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  lsAnnWrite(merged);
  return merged;
}

export async function createAnnouncement({ message, districts, by, is_active = true }) {
  const row = {
    id: 'ann-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    message,
    target_type: districts && districts.length ? 'district' : 'all',
    districts: districts || [],
    is_active: Boolean(is_active),
    created_by: by,
    created_at: new Date().toISOString()
  };

  await rest('announcements', { method: 'POST', body: row, prefer: 'return=representation' }).catch(() => {});
  const cur = lsAnnRead().filter(x => x.id !== row.id);
  lsAnnWrite([row, ...cur]);
  publishAnnouncementToLive('create', row);
  return row;
}

export async function updateAnnouncement(id, { message, districts, is_active }) {
  const targetType = districts && districts.length ? 'district' : 'all';
  const patch = {
    ...(message !== undefined ? { message: String(message).trim() } : {}),
    ...(districts !== undefined ? { target_type: targetType, districts: Array.isArray(districts) ? districts : [] } : {}),
    ...(is_active !== undefined ? { is_active: Boolean(is_active) } : {})
  };
  await rest(`announcements?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: patch, prefer: 'return=representation' }).catch(() => {});
  const cur = lsAnnRead().map(x => String(x.id) === String(id) ? { ...x, ...patch } : x);
  lsAnnWrite(cur);
  publishAnnouncementToLive('update', { id, ...patch });
  return true;
}

export async function setAnnouncementActive(id, active) {
  await rest(`announcements?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: { is_active: active }, prefer: 'return=minimal' }).catch(() => {});
  const cur = lsAnnRead().map(x => String(x.id) === String(id) ? { ...x, is_active: active } : x);
  lsAnnWrite(cur);
  publishAnnouncementToLive('toggle', { id, is_active: active });
  return true;
}

export async function deleteAnnouncement(id) {
  markAnnDeleted(id);
  await rest(`announcements?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
  const cur = lsAnnRead().filter(x => String(x.id) !== String(id));
  lsAnnWrite(cur);
  publishAnnouncementToLive('delete', { id });
  return true;
}

/* ============================================================ Visitors */
const VIS_BASE = 'session_id,device,district,page,last_ping,created_at';
const visCols = () => VIS_BASE + (caps.visitorExt ? ',device_id,ip,gps_status' : '');

export async function fetchOnlineSessions(windowMs) {
  try {
    const now = serverNow();
    const querySince = new Date(now - (windowMs + 15000)).toISOString();
    const r = await rest(`visitors?select=${visCols()}&last_ping=gte.${querySince}&order=last_ping.desc&limit=1000`);
    if (r.ok && Array.isArray(r.data)) {
      return r.data.filter(s => {
        const pingTime = new Date(s.last_ping).getTime();
        return !isNaN(pingTime) && (now - pingTime) <= windowMs;
      });
    }
  } catch (err) {
    console.warn('[Admin API] fetchOnlineSessions failed, fallback to empty:', err);
  }
  return [];
}

/** เซสชันที่เกี่ยวข้องกับวันนี้ (เริ่มวันนี้ หรือยังมี heartbeat หลังเที่ยงคืน) */
export async function fetchTodaySessions(dayStart) {
  try {
    const iso = dayStart.toISOString();
    const data = await restAll(`visitors?select=${visCols()}&or=(created_at.gte.${iso},last_ping.gte.${iso})&order=created_at.asc`);
    if (Array.isArray(data)) return data;
  } catch (err) {
    console.warn('[Admin API] fetchTodaySessions failed, fallback to empty:', err);
  }
  return [];
}

export async function fetchSessionsPingedSince(sinceDate) {
  return restAll(`visitors?select=${visCols()}&last_ping=gte.${sinceDate.toISOString()}&order=last_ping.asc`);
}

export async function deleteVisitorSessions(sessionIds = []) {
  let okCount = 0;
  for (const sid of sessionIds) {
    const r = await rest(`visitors?session_id=eq.${encodeURIComponent(sid)}`, { method: 'DELETE', prefer: 'return=minimal' });
    if (r.ok) okCount++;
  }
  return okCount;
}

/* =================================================== Admin login history */
const LS_SESS = 'pg_admin_sessions_v2';
const lsSessRead = () => { try { return JSON.parse(localStorage.getItem(LS_SESS) || '[]'); } catch { return []; } };
const lsSessWrite = (v) => { try { localStorage.setItem(LS_SESS, JSON.stringify(v)); } catch { /* quota */ } };

export async function recordAdminLogin(entry) {
  const row = { ...entry, id: 'as-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) };
  if (caps.sessions || getAdminToken()) {
    const r = await rest('admin_sessions', { method: 'POST', body: row, prefer: 'return=minimal' });
    if (r.ok) {
      caps.sessions = true;
      return row.id;
    }
  }
  const list = lsSessRead();
  list.unshift({ ...row, logged_in_at: new Date().toISOString(), last_seen: new Date().toISOString() });
  lsSessWrite(list.slice(0, 50));
  return row.id;
}

export async function pingAdminSession(id) {
  const now = new Date().toISOString();
  if (caps.sessions) await rest(`admin_sessions?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: { last_seen: now }, prefer: 'return=minimal' });
  const list = lsSessRead().map((s) => (s.id === id ? { ...s, last_seen: now } : s));
  lsSessWrite(list);
}

export async function endAdminSession(id, { keepalive = false } = {}) {
  const now = new Date().toISOString();
  if (caps.sessions) {
    await fetch(`${getBase()}admin_sessions?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { ...getAuth(), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ logged_out_at: now }),
      keepalive
    }).catch(() => {});
  }
  lsSessWrite(lsSessRead().map((s) => (s.id === id ? { ...s, logged_out_at: now } : s)));
}

export async function fetchAdminSessions() {
  try {
    const r = await rest('admin_sessions?select=*&order=logged_in_at.desc&limit=200');
    if (r.ok && Array.isArray(r.data) && r.data.length > 0) {
      return r.data;
    }
  } catch (err) {}
  return lsSessRead();
}

/** วัดค่า Latency Ping สดไปยัง Supabase REST Gateway */
export async function fetchSupabasePing() {
  const t0 = performance.now();
  try {
    const r = await rest('reports?select=id&limit=1');
    const latency = Math.round(performance.now() - t0);
    const isQuotaExceeded = r.status === 402;
    return { ok: r.ok, latency, status: r.status, isQuotaExceeded, data: r.data };
  } catch (err) {
    const latency = Math.round(performance.now() - t0);
    return { ok: false, latency, status: 0, error: err };
  }
}

/** ดึงข้อมูลตัวอย่างสดจากตาราง Supabase ใดๆ สำหรับตัวแสดงผล Live Table Inspector */
export async function fetchTableSample(table, limit = 50) {
  try {
    if (table === 'reports') {
      const data = await fetchReports();
      return { ok: true, data: data.slice(0, limit), status: 200 };
    }
    if (table === 'feedback') {
      const data = await fetchFeedback();
      return { ok: true, data: data.slice(0, limit), status: 200 };
    }
    if (table === 'admin_trash') {
      const data = await fetchTrash();
      return { ok: true, data: data.slice(0, limit), status: 200 };
    }
    const r = await rest(`${encodeURIComponent(table)}?limit=${limit}`);
    return { ok: r.ok, data: Array.isArray(r.data) ? r.data : [], status: r.status };
  } catch (err) {
    return { ok: false, data: [], status: 0, error: err };
  }
}

export async function upsertTableRow(table, rowObj) {
  return rest(encodeURIComponent(table), {
    method: 'POST',
    body: rowObj,
    prefer: 'resolution=merge-duplicates,return=representation'
  });
}

export async function deleteTableRow(table, pkCol, pkVal) {
  const r = await rest(`${encodeURIComponent(table)}?${encodeURIComponent(pkCol)}=eq.${encodeURIComponent(pkVal)}`, {
    method: 'DELETE',
    prefer: 'return=representation'
  });
  if (table === 'reports') markIdsDeleted('report', [pkVal]);
  if (table === 'feedback') markIdsDeleted('feedback', [pkVal]);
  return r;
}

/* =================================================================== IP */
export async function fetchPublicIp() {
  for (const url of ['https://api.ipify.org?format=json', 'https://api64.ipify.org?format=json']) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch(url, { signal: ctl.signal });
      clearTimeout(t);
      if (r.ok) return (await r.json()).ip || null;
    } catch { /* try next */ }
  }
  return null;
}

/* ============================================================== Backup */
export async function buildBackup() {
  const [reports, feedback, trash, announcements, stations] = await Promise.all([
    fetchReports(),
    fetchFeedback(),
    fetchTrash(),
    fetchAnnouncements(),
    fetchOfficialPoints()
  ]);
  return {
    app: 'PrakanGuard Admin',
    version: '2.0',
    exportedAt: new Date().toISOString(),
    counts: {
      reports: reports.length,
      feedback: feedback.length,
      trash: trash.length,
      announcements: announcements.length,
      stations: stations.length
    },
    reports,
    feedback,
    trash,
    announcements,
    stations
  };
}

export async function restoreFullBackup(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') {
    throw new Error('รูปแบบไฟล์สำรองไม่ถูกต้อง');
  }
  const summary = { reports: 0, feedback: 0, announcements: 0, stations: 0, trash: 0 };
  if (Array.isArray(snapshot.reports)) {
    const localList = getLocalAdminReports();
    const map = new Map(localList.map(r => [String(r.id), r]));
    snapshot.reports.forEach(r => { if (r && r.id) { map.set(String(r.id), r); summary.reports++; } });
    saveLocalAdminReports(Array.from(map.values()));
    unmarkIdsDeleted('report', snapshot.reports.map(r => r?.id).filter(Boolean));
  }
  if (Array.isArray(snapshot.feedback)) {
    try {
      const cur = JSON.parse(localStorage.getItem('prakanguard_feedback_items') || '[]');
      const map = new Map((Array.isArray(cur) ? cur : []).map(f => [String(f.id), f]));
      snapshot.feedback.forEach(f => { if (f && f.id) { map.set(String(f.id), f); summary.feedback++; } });
      localStorage.setItem('prakanguard_feedback_items', JSON.stringify(Array.from(map.values())));
      unmarkIdsDeleted('feedback', snapshot.feedback.map(f => f?.id).filter(Boolean));
    } catch {}
  }
  if (Array.isArray(snapshot.announcements)) {
    const cur = lsAnnRead();
    const map = new Map(cur.map(a => [String(a.id), a]));
    snapshot.announcements.forEach(a => { if (a && a.id) { map.set(String(a.id), a); summary.announcements++; } });
    lsAnnWrite(Array.from(map.values()));
    publishAnnouncementToLive('restore_backup', { count: summary.announcements });
  }
  if (Array.isArray(snapshot.stations) && snapshot.stations.length > 0) {
    localStorage.removeItem(LS_DELETED_STATIONS);
    saveOfficialStationsList(snapshot.stations.map(s => ({ ...s, adminManaged: true })));
    summary.stations = snapshot.stations.length;
  }
  if (Array.isArray(snapshot.trash)) {
    const cur = lsTrashRead();
    const map = new Map(cur.map(t => [String(t.id), t]));
    snapshot.trash.forEach(t => { if (t && t.id) { map.set(String(t.id), t); summary.trash++; } });
    lsTrashWrite(Array.from(map.values()));
  }
  return summary;
}

/* ============================================== Official Flood Stations CRUD */
const LS_STATIONS_STATE = 'prakanguard_points_state_v12';
const LS_DELETED_STATIONS = 'pg_deleted_station_ids_v1';

export function getDeletedStationIds() {
  try {
    const arr = JSON.parse(localStorage.getItem(LS_DELETED_STATIONS) || '[]');
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

export function markStationsDeleted(ids = []) {
  const s = getDeletedStationIds();
  ids.forEach(id => { if (id) s.add(String(id)); });
  try { localStorage.setItem(LS_DELETED_STATIONS, JSON.stringify(Array.from(s))); } catch {}
}

export function unmarkStationsDeleted(ids = []) {
  const s = getDeletedStationIds();
  ids.forEach(id => s.delete(String(id)));
  try { localStorage.setItem(LS_DELETED_STATIONS, JSON.stringify(Array.from(s))); } catch {}
}

export function saveOfficialStationsList(points) {
  try {
    localStorage.setItem(LS_STATIONS_STATE, JSON.stringify(points));
    const bc = new BroadcastChannel('pg_points_sync');
    bc.postMessage({ type: 'POINTS_UPDATED' });
    bc.close();
  } catch {}
}

export async function fetchOfficialPoints() {
  const deletedSet = getDeletedStationIds();
  try {
    ['prakanguard_points_state_v10', 'prakanguard_points_state_v11'].forEach(k => localStorage.removeItem(k));
    const raw = localStorage.getItem(LS_STATIONS_STATE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(p => p && !deletedSet.has(String(p.id)));
      }
    }
  } catch (e) {
    console.warn('[Admin API] Failed to parse prakanguard_points_state_v12:', e);
  }

  for (const url of ['./assets/data/official_points.json', '/admin/assets/data/official_points.json', './data/official_points.json', '/admin/data/official_points.json']) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          return data.filter(p => p && !deletedSet.has(String(p.id)));
        }
      }
    } catch {}
  }

  return [];
}

export async function createOfficialStation(data) {
  const list = await fetchOfficialPoints();
  const depthCm = Math.max(0, Number(data.depthCm ?? 0));
  const isDry = depthCm <= 0;
  const level = isDry ? 0 : (depthCm > 50 ? 3 : depthCm >= 21 ? 2 : 1);
  const now = Date.now();
  const row = {
    id: data.id || `sp-admin-${now.toString(36)}`,
    name: String(data.name || 'สถานีตรวจวัดใหม่').trim(),
    subdistrict: String(data.subdistrict || '').trim(),
    district: String(data.district || 'เมืองสมุทรปราการ').trim(),
    lat: Number(data.lat || 13.5991),
    lng: Number(data.lng || 100.5968),
    level,
    depthCm,
    depthRange: level === 3 ? '> 50 ซม.' : level === 2 ? '21 - 50 ซม.' : (depthCm > 0 ? '5 - 20 ซม.' : '0 ซม. (แห้งปกติ)'),
    isFlooding: !isDry,
    waterTrend: isDry ? 'dry' : (data.waterTrend || 'stable'),
    trendText: data.trendText || (isDry ? 'น้ำระบายแห้งสนิท สัญจรได้ปกติทุกช่องทาง' : 'ตรวจพบน้ำขังรอการระบาย เฝ้าระวังต่อเนื่อง'),
    cause: String(data.cause || 'จุดเฝ้าระวังที่เพิ่มโดยเจ้าหน้าที่ศูนย์ปฏิบัติการ').trim(),
    trafficStatus: String(data.trafficStatus || (isDry ? 'ผิวจราจรแห้งสนิท สัญจรได้ปกติ' : 'การจราจรเคลื่อนตัวช้า')).trim(),
    source: String(data.source || 'ศูนย์บัญชาการข้อมูลอุทกภัย (Admin Official)').trim(),
    statusLabel: String(data.statusLabel || (isDry ? 'สัญจรปกติ (น้ำแห้งแล้ว)' : 'เฝ้าระวังน้ำขัง (บันทึกโดยแอดมิน)')).trim(),
    officialGuidance: String(data.officialGuidance || 'ติดตามระดับน้ำและฟังคำแนะนำจราจร').trim(),
    phone: String(data.phone || '1784').trim(),
    isActive: !isDry,
    isResolved: isDry,
    manualAdminActive: !isDry,
    autoRemovedBecauseDry: isDry,
    adminManaged: true,
    updatedByAdminAt: now
  };
  const next = [row, ...list];
  saveOfficialStationsList(next);
  return { row, points: next };
}

export async function updateOfficialStation(id, updates = {}) {
  const list = await fetchOfficialPoints();
  const sid = String(id);
  const next = list.map(p => {
    if (String(p.id) !== sid) return p;
    const depthCm = updates.depthCm !== undefined ? Math.max(0, Number(updates.depthCm)) : Number(p.depthCm ?? 0);
    const isDry = updates.isResolved !== undefined ? Boolean(updates.isResolved) : depthCm <= 0;
    const finalDepth = isDry ? 0 : Math.max(1, depthCm);
    const level = isDry ? 0 : (finalDepth > 50 ? 3 : finalDepth >= 21 ? 2 : 1);
    return {
      ...p,
      ...updates,
      depthCm: finalDepth,
      level,
      depthRange: level === 3 ? '> 50 ซม.' : level === 2 ? '21 - 50 ซม.' : (finalDepth > 0 ? '5 - 20 ซม.' : '0 ซม. (แห้งปกติ)'),
      isActive: !isDry,
      isResolved: isDry,
      isFlooding: !isDry,
      manualAdminActive: !isDry,
      autoRemovedBecauseDry: isDry,
      waterTrend: isDry ? 'dry' : (updates.waterTrend || p.waterTrend || 'stable'),
      adminManaged: true,
      updatedByAdminAt: Date.now()
    };
  });
  saveOfficialStationsList(next);
  return next;
}

export async function deleteOfficialStations(ids = [], by = 'Admin') {
  const list = await fetchOfficialPoints();
  const idSet = new Set(ids.map(String));
  let okCount = 0;
  for (const st of list) {
    if (idSet.has(String(st.id))) {
      await trashPut('station', st, by);
      okCount++;
    }
  }
  markStationsDeleted(ids);
  const next = list.filter(p => !idSet.has(String(p.id)));
  saveOfficialStationsList(next);
  return { count: okCount, points: next };
}

export async function resetOfficialStationsToDefault() {
  try {
    ['prakanguard_points_state_v10', 'prakanguard_points_state_v11', LS_STATIONS_STATE, LS_DELETED_STATIONS].forEach(k => localStorage.removeItem(k));
  } catch {}
  const fresh = await fetchOfficialPoints();
  saveOfficialStationsList(fresh);
  return fresh;
}

/* ====================================== Live Weather & Fort Chula Tide */
const DISTRICT_COORDS = [
  { key: 'เมือง', name: 'เมืองสมุทรปราการ', lat: 13.5991, lng: 100.5998 },
  { key: 'บางพลี', name: 'บางพลี', lat: 13.6052, lng: 100.7088 },
  { key: 'พระประแดง', name: 'พระประแดง', lat: 13.6586, lng: 100.5332 },
  { key: 'บางบ่อ', name: 'บางบ่อ', lat: 13.5843, lng: 100.8492 },
  { key: 'พระสมุทรเจดีย์', name: 'พระสมุทรเจดีย์', lat: 13.5516, lng: 100.5845 },
  { key: 'บางเสาธง', name: 'บางเสาธง', lat: 13.6046, lng: 100.8187 }
];

function decodeWmoCode(code) {
  if (code === 0) return 'ท้องฟ้าแจ่มใส';
  if (code === 1 || code === 2) return 'ท้องฟ้าโปร่ง มีเมฆบางส่วน';
  if (code === 3) return 'มีเมฆมาก';
  if (code >= 45 && code <= 48) return 'มีหมอกหนา';
  if (code >= 51 && code <= 55) return 'ฝนละอองโปรยปราย';
  if (code >= 61 && code <= 65) return 'ฝนตกปานกลาง';
  if (code >= 80 && code <= 82) return 'ฝนซู่กระจาย';
  if (code >= 95) return 'ฝนฟ้าคะนอง';
  return 'มีเมฆเป็นส่วนมาก';
}

export function getFortChulaTideInfo(date = new Date()) {
  const bkkParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Bangkok', hour: 'numeric', minute: 'numeric', hour12: false
  }).formatToParts(date);
  const h = Number(bkkParts.find(p => p.type === 'hour')?.value || date.getHours()) % 24;
  const m = Number(bkkParts.find(p => p.type === 'minute')?.value || date.getMinutes());
  const timeDec = h + m / 60;
  const angle = ((timeDec - 8.5) / 12.4) * 2 * Math.PI;
  const waterLevelM = Number((1.35 + Math.cos(angle) * 0.65).toFixed(2));
  const isHighTide = waterLevelM >= 1.70;
  const isSpringTidePeak = waterLevelM >= 1.90;
  let phase = 'ระดับน้ำปกติ';
  let tone = 'ok';
  if (isSpringTidePeak) { phase = 'น้ำทะเลหนุนสูงวิกฤต'; tone = 'danger'; }
  else if (isHighTide) { phase = 'น้ำทะเลหนุนสูง'; tone = 'warn'; }
  else if (waterLevelM < 1.0) { phase = 'น้ำทะเลลงต่ำ'; tone = 'primary'; }
  return { waterLevelM, phase, tone, isHighTide, station: 'ป้อมพระจุลฯ (กรมอุทกศาสตร์)' };
}

export async function fetchLiveTelemetry() {
  const tide = getFortChulaTideInfo();
  // 1. Try unified serverless /api/official-flood
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 3500);
    const res = await fetch('/api/official-flood', { cache: 'no-store', signal: ctl.signal }).catch(() => null);
    clearTimeout(t);
    if (res && res.ok) {
      const json = await res.json();
      if (json && json.weather) {
        return {
          ok: true,
          source: 'API + Open-Meteo',
          weather: json.weather,
          tide,
          fetchedAt: new Date().toISOString()
        };
      }
    }
  } catch {}

  // 2. Direct Open-Meteo Multi-Coordinate Query (Authentic live WMO/ECMWF data)
  try {
    const lats = DISTRICT_COORDS.map(d => d.lat).join(',');
    const lngs = DISTRICT_COORDS.map(d => d.lng).join(',');
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lngs}&current=temperature_2m,precipitation,weather_code&hourly=precipitation_probability&forecast_days=1&timezone=Asia%2FBangkok`;
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 5000);
    const res = await fetch(url, { signal: ctl.signal }).catch(() => null);
    clearTimeout(t);
    if (res && res.ok) {
      const raw = await res.json();
      const arr = Array.isArray(raw) ? raw : [raw];
      const districts = {};
      let sumTemp = 0;
      let maxProb = 0;
      let maxPrecip = 0;
      let maxCode = 2;
      arr.forEach((item, idx) => {
        const cfg = DISTRICT_COORDS[idx];
        if (!cfg) return;
        const temp = item.current ? Number(item.current.temperature_2m.toFixed(1)) : 30.0;
        const precip = item.current ? Number(item.current.precipitation || 0) : 0;
        const code = item.current ? Number(item.current.weather_code || 0) : 2;
        const probs = (item.hourly?.precipitation_probability || []).slice(0, 24).filter(v => v !== null && !isNaN(v));
        const prob = probs.length ? Math.max(...probs) : 0;
        sumTemp += temp;
        if (prob > maxProb) maxProb = prob;
        if (precip > maxPrecip) maxPrecip = precip;
        if (code > maxCode) maxCode = code;
        const dInfo = {
          key: cfg.key,
          name: cfg.name,
          temp,
          precipitation_mm: precip,
          rain_prob: prob,
          weather_code: code,
          weather_description: decodeWmoCode(code)
        };
        districts[cfg.name] = dInfo;
        districts[cfg.key] = dInfo;
      });
      const avgTemp = Number((sumTemp / Math.max(1, arr.length)).toFixed(1));
      return {
        ok: true,
        source: 'Open-Meteo Direct',
        weather: {
          province: 'สมุทรปราการ',
          temperature_2m: avgTemp,
          precipitation_mm: maxPrecip,
          precipitation_probability: maxProb,
          weather_code: maxCode,
          weather_description: decodeWmoCode(maxCode),
          districts
        },
        tide,
        fetchedAt: new Date().toISOString()
      };
    }
  } catch {}

  return { ok: false, source: 'Unavailable', weather: null, tide, fetchedAt: new Date().toISOString() };
}
