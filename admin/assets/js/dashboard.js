/**
 * PrakanGuard Admin Command Center — Official Operations Dashboard Controller
 */
import {
  DISTRICTS, ONLINE_WINDOW_MS, LIVE_REFRESH_MS, CHART_REFRESH_MS,
  getSupabaseUrl, getSupabaseKey, setCustomSupabaseConfig, resetSupabaseConfig,
  DEFAULT_SUPABASE_URL, DEFAULT_SUPABASE_KEY
} from './config.js';
import {
  $, $$, h, icon, esc, csvCell, toast, confirmDialog, openModal,
  dateTime, timeOnly, duration, timeAgo, startOfBangkokDay, nf,
  normPage, normDistrict, levelInfo, classifyDevice, deviceLabel, shortId, downloadFile,
  isAudioMuted, setAudioMuted,
  playApprovalChime, playNavClickSound, playRefreshSound, playSyncSuccessChime,
  playThemeSound, playWarningSound, playNotificationAlertSound, showApprovalSuccessDialog
} from './core.js';
import {
  detectCaps, caps, getAuthStatus, fetchReports, fetchFeedback, fetchTrash,
  fetchOnlineSessions, fetchTodaySessions, setReportsApproval, setReportResolved,
  deleteToTrash, restoreFromTrash, purgeTrash, fetchAnnouncements,
  createAnnouncement, updateAnnouncement, setAnnouncementActive, deleteAnnouncement,
  fetchAdminSessions, buildBackup, restoreFullBackup, serverNow, fetchPublicIp, rest,
  fetchSupabasePing, fetchTableSample, fetchOfficialPoints,
  updateReportDetails, createAdminReport,
  setFeedbackRead, createFeedbackEntry, updateFeedbackEntry,
  createOfficialStation, updateOfficialStation, deleteOfficialStations, resetOfficialStationsToDefault,
  deleteVisitorSessions, upsertTableRow, deleteTableRow, fetchLiveTelemetry, getFortChulaTideInfo
} from './api.js';
import { currentAdmin, login, logout, changePassword } from './auth.js';

// Exclude this Admin Work PC from citizen visitor telemetry across tabs
if (typeof window !== 'undefined') {
  try {
    localStorage.setItem('pg_is_admin_device', 'true');
    localStorage.setItem('pg_admin_work_device', 'true');
    localStorage.setItem('pg_exclude_from_visitor_telemetry', 'true');
    document.cookie = 'pg_admin_work_device=true; path=/; max-age=31536000; SameSite=Lax';
    const bc = new BroadcastChannel('pg_telemetry_control');
    bc.postMessage({ type: 'EXCLUDE_ADMIN_WORK_PC' });
    bc.close();
  } catch {}
}

const currentDeviceId = typeof localStorage !== 'undefined' ? localStorage.getItem('pg_visitor_did') : null;
const currentSessionId = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('pg_visitor_sid') : null;

const EXCLUDED_WORK_PC_SESSIONS = new Set((() => {
  try {
    const saved = JSON.parse(localStorage.getItem('pg_excluded_work_sessions') || '[]');
    const list = Array.isArray(saved) ? saved : [];
    if (currentSessionId && !list.includes(currentSessionId)) {
      list.push(currentSessionId);
      localStorage.setItem('pg_excluded_work_sessions', JSON.stringify(list.slice(-100)));
    }
    return list;
  } catch {
    return [];
  }
})());

/** Sanitize image URLs before rendering into DOM or Leaflet popups */
function safePhotoUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (/^https?:\/\/[^\s"'<>]+$/i.test(trimmed)) return esc(trimmed);
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) return trimmed;
  return '';
}

export function isWorkPcSession(s) {
  if (!s) return true;
  if (currentDeviceId && s.device_id === currentDeviceId) return true;
  if (currentSessionId && s.session_id === currentSessionId) return true;
  if (EXCLUDED_WORK_PC_SESSIONS.has(s.session_id)) return true;
  const knownAdminIp = (state && state.adminIp) || (typeof localStorage !== 'undefined' ? localStorage.getItem('pg_admin_known_ip') : null);
  if (knownAdminIp && s.ip && s.ip === knownAdminIp && (s.device === 'PC' || s.device === 'Desktop')) return true;
  const lastPing = s.last_ping ? new Date(s.last_ping).getTime() : 0;
  const created = s.created_at ? new Date(s.created_at).getTime() : lastPing;
  const durMs = Math.max(0, lastPing - created);
  if ((s.device === 'PC' || s.device === 'Desktop' || !s.device) && durMs > 3 * 3600 * 1000) return true;
  return false;
}

async function purgeWorkPcSessionsFromDb(sessions) {
  try {
    const toDelete = sessions.filter(s => isWorkPcSession(s)).map(s => s.session_id);
    for (const sid of toDelete) {
      rest(`visitors?session_id=eq.${encodeURIComponent(sid)}`, { method: 'DELETE' }).catch(() => {});
    }
  } catch {}
}

/* ================================================================ State */
const state = {
  currentTab: 'overview',
  adminIp: null,
  reports: [],
  reportsFilter: 'all',
  reportsDistrict: 'all',
  reportsLevel: 'all',
  reportsSearch: '',
  selectedReports: new Set(),

  officialPoints: [],
  stationsDistrict: 'all',
  stationsStatus: 'all',
  stationsSearch: '',
  selectedStations: new Set(),

  liveTelemetry: null,

  reportsMap: null,
  reportsMarkersLayer: null,
  markerMap: new Map(),
  currentTileLayer: null,
  currentTileType: 'dark',
  mapExpanded: false,
  activePulseCircle: null,
  currentHoverLat: 13.5991,
  currentHoverLng: 100.5968,
  pendingMapPick: null, // { callback, previousTab }

  feedback: [],
  feedbackStatus: 'all',
  feedbackCategory: 'all',
  feedbackSearch: '',
  selectedFeedback: new Set(),

  trash: [],
  trashFilter: 'all',
  trashSearch: '',
  selectedTrash: new Set(),

  announcements: [],
  activeVisitors: [],
  todaySessions: [],
  adminSessions: [],

  visitorTrendChart: null,
  deviceDoughnutChart: null,
  severityDoughnutChart: null,
  lastChartUpdate: 0,
  lastLiveRefresh: 0,

  theme: localStorage.getItem('pg_admin_theme') || localStorage.getItem('prakanguard_theme') || 'light'
};

/* =========================================================== Theme & Audio */
export function applyTheme(theme) {
  const safeTheme = theme === 'light' ? 'light' : 'dark';
  state.theme = safeTheme;
  document.documentElement.setAttribute('data-theme', safeTheme);
  try {
    localStorage.setItem('pg_admin_theme', safeTheme);
    localStorage.setItem('prakanguard_theme', safeTheme);
  } catch {}

  const icHtml = icon(safeTheme === 'dark' ? 'sun' : 'moon', 17);
  const titleStr = safeTheme === 'dark' ? 'เปลี่ยนเป็นโหมดสว่าง' : 'เปลี่ยนเป็นโหมดมืด';
  ['#btn-theme-toggle'].forEach(sel => {
    const btn = $(sel);
    if (btn) {
      btn.innerHTML = icHtml;
      btn.setAttribute('title', titleStr);
    }
  });

  if (state.reportsMap && state.currentTileType !== 'satellite') {
    setMapTileLayer(safeTheme === 'light' ? 'street' : 'dark');
  }
  updateCharts(true);
}

function updateAudioButtonUI() {
  const btn = $('#btn-audio-toggle');
  if (!btn) return;
  const muted = isAudioMuted();
  btn.classList.toggle('is-muted', muted);
  btn.innerHTML = icon(muted ? 'mute' : 'volume', 17);
  btn.setAttribute('title', muted ? 'ปิดเสียงอยู่ (คลิกเพื่อเปิด)' : 'เปิดเสียงแจ้งเตือน (คลิกเพื่อปิด)');
}

function startLiveBangkokClock() {
  const update = () => {
    const el = $('#header-live-clock');
    if (!el) return;
    const now = new Date();
    const dStr = new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'
    }).format(now);
    const tStr = new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
    }).format(now);
    el.textContent = `${dStr} · ${tStr} น.`;
  };
  update();
  setInterval(update, 1000);
}

/* ======================================================== Tab Navigation */
export function switchTab(tabId, playSound = false) {
  state.currentTab = tabId;
  if (playSound) playNavClickSound();
  $$('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.tab === tabId));
  $$('.admin-mobile-nav-item[data-tab]').forEach(el => el.classList.toggle('active', el.dataset.tab === tabId));
  $$('.view-section').forEach(el => {
    el.style.display = el.id === `view-${tabId}` ? 'block' : 'none';
  });

  const titles = {
    overview: 'ภาพรวมการเฝ้าระวังอุทกภัย',
    reports: 'จัดการรายงานจุดน้ำท่วมขัง',
    stations: 'ควบคุมสถานีตรวจวัดหลัก (39 จุดเฝ้าระวัง)',
    announcements: 'ระบบออกประกาศแจ้งเตือนภัยพิบัติ',
    feedback: 'ข้อเสนอแนะและแจ้งปัญหาจากประชาชน',
    visitors: 'ผู้ใช้งานระบบขณะนี้',
    logins: 'บันทึกประวัติการเข้าปฏิบัติงานแอดมิน',
    trash: 'ถังขยะและกู้คืนข้อมูล',
    supabase: 'ศูนย์ควบคุมฐานข้อมูลระบบ Supabase',
    settings: 'ตั้งค่าความปลอดภัยและสำรองข้อมูล'
  };
  const titleEl = $('#header-view-title');
  if (titleEl) titleEl.textContent = titles[tabId] || 'ศูนย์ปฏิบัติการแอดมิน';

  if (tabId === 'overview') renderOverview();
  else if (tabId === 'reports') {
    renderReports();
    setTimeout(() => {
      if (state.reportsMap) {
        state.reportsMap.invalidateSize();
        if (state.markerMap.size > 0) fitReportsMapBounds();
        else state.reportsMap.setView([13.5991, 100.5968], 11);
      }
    }, 120);
  }
  else if (tabId === 'stations') renderStations();
  else if (tabId === 'announcements') renderAnnouncements();
  else if (tabId === 'feedback') renderFeedback();
  else if (tabId === 'visitors') renderVisitorsView();
  else if (tabId === 'logins') renderLogins();
  else if (tabId === 'trash') renderTrash();
  else if (tabId === 'supabase') renderSupabase();
  else if (tabId === 'settings') renderSettings();

  $('.app-sidebar')?.classList.remove('open');
  $('#sidebar-backdrop')?.classList.remove('active');
  document.body.classList.remove('sidebar-open-lock');
}

if (typeof window !== 'undefined') {
  window.switchTab = switchTab;
}

/* ======================================================== Authentication UI */
function renderLoginWall() {
  const wall = $('#login-wall');
  const appShell = $('#app-shell');
  const user = currentAdmin();
  if (!user) {
    document.documentElement.classList.remove('admin-authenticated');
    if (wall) wall.style.setProperty('display', 'flex', 'important');
    if (appShell) appShell.style.setProperty('display', 'none', 'important');
    const uIn = $('#login-username');
    const pIn = $('#login-password');
    if (uIn) uIn.value = '';
    if (pIn) pIn.value = '';
    $('#login-error')?.style.setProperty('display', 'none');
    resetLoginButton();
    $('#login-card')?.classList.remove('is-leaving', 'is-shake');
  } else {
    document.documentElement.classList.add('admin-authenticated');
    if (wall) wall.style.setProperty('display', 'none', 'important');
    if (appShell) appShell.style.setProperty('display', 'flex', 'important');
    const nameEl = $('#sidebar-admin-name');
    if (nameEl) nameEl.textContent = `${user.label} (${user.username})`;
    const greetingTitleEl = $('#sidebar-greeting-title');
    if (greetingTitleEl) greetingTitleEl.textContent = 'เจ้าหน้าที่ผู้ปฏิบัติงาน';
    const greetingEl = $('#sidebar-greeting-name');
    if (greetingEl) greetingEl.textContent = `${user.label || 'Admin 01'}`;
    updateSidebarAuthPill();
  }
}

function updateSidebarAuthPill() {
  const el = $('#sidebar-auth-mode');
  if (!el) return;
  const authSt = getAuthStatus();
  if (authSt.hasJwt) {
    el.className = 'sidebar-auth-pill is-cloud';
    el.textContent = 'Supabase JWT · Full Sync';
  } else {
    el.className = 'sidebar-auth-pill';
    el.textContent = 'ตรวจสอบสิทธิ์ในเครื่อง · อ่านข้อมูลสาธารณะ';
  }
}

function addLoginRipple(e) {
  const btn = e.currentTarget;
  if (btn.disabled) return;
  const rect = btn.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height);
  const dot = document.createElement('span');
  dot.className = 'lg-ripple';
  dot.style.width = dot.style.height = `${size}px`;
  dot.style.left = `${e.clientX - rect.left - size / 2}px`;
  dot.style.top = `${e.clientY - rect.top - size / 2}px`;
  dot.addEventListener('animationend', () => dot.remove());
  btn.appendChild(dot);
}

function resetLoginButton() {
  const btn = $('#btn-login-submit');
  if (!btn) return;
  btn.disabled = false;
  btn.classList.remove('is-loading', 'is-success');
  btn.removeAttribute('aria-busy');
}

function showLoginError(message) {
  const errEl = $('#login-error');
  if (errEl) {
    errEl.textContent = message;
    errEl.style.display = 'block';
  }
  const card = $('#login-card');
  if (card) {
    card.classList.remove('is-shake');
    void card.offsetWidth; // restart the animation on repeated errors
    card.classList.add('is-shake');
  }
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function handleLoginSubmit(e) {
  e.preventDefault();
  const uIn = $('#login-username');
  const pIn = $('#login-password');
  const submitBtn = $('#btn-login-submit');
  if (submitBtn.disabled) return;

  const u = uIn ? uIn.value.trim() : '';
  const p = pIn ? pIn.value : '';

  if (!u || !p) {
    showLoginError('กรุณากรอก Username และ Password');
    (u ? pIn : uIn)?.focus();
    return;
  }

  $('#login-error')?.style.setProperty('display', 'none');
  submitBtn.disabled = true;
  submitBtn.classList.add('is-loading');
  submitBtn.setAttribute('aria-busy', 'true');

  try {
    const res = await login(u, p);
    if (res.ok) {
      submitBtn.classList.replace('is-loading', 'is-success');
      await wait(650);
      $('#login-card')?.classList.add('is-leaving');
      await wait(300);
      toast(`เข้าสู่ระบบสำเร็จ: ${res.admin.label}`, 'success');
      renderLoginWall();
      await refreshAllData(true);
    } else {
      resetLoginButton();
      showLoginError(res.reason === 'locked'
        ? `ลองผิดหลายครั้งเกินกำหนด กรุณารออีก ${res.remainingSeconds || 60} วินาที`
        : 'Username หรือ Password ไม่ถูกต้อง');
      if (pIn) {
        pIn.value = '';
        pIn.focus();
      }
    }
  } catch {
    resetLoginButton();
    showLoginError('เกิดข้อผิดพลาดในการเชื่อมต่อ กรุณาลองใหม่อีกครั้ง');
  }
}

async function handleLogout() {
  const ok = await confirmDialog({
    title: 'ออกจากระบบศูนย์ปฏิบัติการ',
    message: 'คุณต้องการออกจากระบบผู้ดูแลระบบในตอนนี้หรือไม่?',
    confirmText: 'ยืนยันออกจากระบบ',
    cancelText: 'ยกเลิก',
    tone: 'danger',
    icon: 'logout'
  });
  if (ok) {
    document.documentElement.classList.remove('admin-authenticated');
    await logout();
    toast('ออกจากระบบเรียบร้อยแล้ว', 'info');
    renderLoginWall();
  }
}

/* ===================================================== Data Refresh Engine */
let prevReportCount = null;
let prevFeedbackCount = null;

export async function refreshAllData(forceCharts = false, isUserTriggered = false) {
  const refreshBtn = $('#btn-global-refresh');
  const syncBeam = $('#global-sync-beam');
  const refreshLabel = $('#refresh-label-text');
  const syncStatusPill = $('#header-sync-status-pill');
  const syncStatusText = $('#header-sync-status-text');

  if (refreshBtn) refreshBtn.classList.add('is-refreshing', 'spinning');
  if (syncBeam) syncBeam.classList.add('active');
  if (isUserTriggered && refreshLabel) refreshLabel.textContent = 'กำลังซิงก์...';

  try {
    if (!caps.checked) detectCaps().then(updateSidebarAuthPill).catch(() => {});

    if (!state.adminIp) {
      fetchPublicIp().then((ip) => {
        if (ip) {
          state.adminIp = ip;
          try { localStorage.setItem('pg_admin_known_ip', ip); } catch {}
        }
      }).catch(() => {});
    }

    const [online, today, rep, fb, tr, ann, logs, offPoints, telemetry] = await Promise.all([
      fetchOnlineSessions(ONLINE_WINDOW_MS).catch(() => []),
      fetchTodaySessions(startOfBangkokDay()).catch(() => []),
      fetchReports().catch(() => []),
      fetchFeedback().catch(() => []),
      fetchTrash().catch(() => []),
      fetchAnnouncements().catch(() => []),
      fetchAdminSessions().catch(() => []),
      fetchOfficialPoints().catch(() => []),
      fetchLiveTelemetry().catch(() => null)
    ]);

    if (prevReportCount !== null && rep.length > prevReportCount) {
      toast(`มีรายงานจุดน้ำท่วมใหม่เข้ามา +${rep.length - prevReportCount} รายการ`, 'warning', 7000);
      playNotificationAlertSound();
    }
    if (prevFeedbackCount !== null && fb.length > prevFeedbackCount) {
      toast(`มีข้อเสนอแนะจากประชาชนเข้ามาใหม่ +${fb.length - prevFeedbackCount} รายการ`, 'info', 7000);
      playNotificationAlertSound();
    }
    prevReportCount = rep.length;
    prevFeedbackCount = fb.length;

    state.activeVisitors = online.filter(s => !isWorkPcSession(s));
    state.todaySessions = today.filter(s => !isWorkPcSession(s));
    state.reports = rep;
    state.feedback = fb;
    state.trash = tr;
    state.announcements = ann;
    state.adminSessions = logs;
    state.officialPoints = offPoints;
    if (telemetry) state.liveTelemetry = telemetry;
    state.lastLiveRefresh = Date.now();

    purgeWorkPcSessionsFromDb(online);
    measureAndDisplayPing().catch(() => {});
    updateNavBadges();
    updateSidebarAuthPill();
    switchTab(state.currentTab);

    const now = Date.now();
    if (forceCharts || now - state.lastChartUpdate > CHART_REFRESH_MS) {
      updateCharts();
      state.lastChartUpdate = now;
    }

    const syncTimeStr = timeOnly(new Date());
    if (syncStatusText) syncStatusText.textContent = `สด (${syncTimeStr} น.)`;
    if (syncStatusPill) {
      syncStatusPill.classList.add('just-synced');
      setTimeout(() => syncStatusPill.classList.remove('just-synced'), 2000);
    }

    if (isUserTriggered) {
      playSyncSuccessChime();
      if (refreshBtn) {
        refreshBtn.classList.remove('is-refreshing', 'spinning');
        refreshBtn.classList.add('is-success');
      }
      if (refreshLabel) refreshLabel.textContent = 'ซิงก์สำเร็จ';
      toast(`ซิงก์ข้อมูลล่าสุดสำเร็จ (${syncTimeStr} น.)`, 'success');
      setTimeout(() => {
        if (refreshBtn) refreshBtn.classList.remove('is-success');
        if (refreshLabel) refreshLabel.textContent = 'ซิงก์ข้อมูล';
      }, 1800);
    }
  } catch (err) {
    console.error('Data refresh error:', err);
    toast('เกิดข้อผิดพลาดในการดึงข้อมูลสด', 'error');
  } finally {
    if (refreshBtn && !isUserTriggered) refreshBtn.classList.remove('is-refreshing', 'spinning');
    if (syncBeam) setTimeout(() => syncBeam.classList.remove('active'), 350);
  }
}

function updateNavBadges() {
  const pendingReports = state.reports.filter(r => !r.is_approved && !r.isApproved && !r.is_resolved && !r.isResolved).length;
  const repBadge = $('#badge-reports-count');
  if (repBadge) {
    repBadge.textContent = pendingReports > 0 ? pendingReports : state.reports.length;
    repBadge.className = `nav-badge ${pendingReports > 0 ? 'badge-alert pulse' : ''}`;
  }

  const stBadge = $('#badge-stations-count');
  if (stBadge) stBadge.textContent = (state.officialPoints || []).length;

  const annBadge = $('#badge-announcements-count');
  if (annBadge) {
    const activeAnn = (state.announcements || []).filter(a => a.is_active !== false).length;
    annBadge.textContent = activeAnn;
  }

  const prioBadge = $('#badge-overview-priority');
  if (prioBadge) {
    prioBadge.textContent = pendingReports > 0 ? `รออนุมัติ ${pendingReports} รายการ` : `ทั้งหมด ${state.reports.length} รายการ`;
    prioBadge.className = `badge ${pendingReports > 0 ? 'badge-warn' : 'badge-ok'}`;
  }

  const visBadge = $('#badge-visitors-count');
  if (visBadge) visBadge.textContent = state.activeVisitors.length;

  const unreadFb = state.feedback.filter(f => !f.isRead && !f.is_read).length;
  const fbBadge = $('#badge-feedback-count');
  if (fbBadge) {
    fbBadge.textContent = unreadFb > 0 ? unreadFb : state.feedback.length;
    fbBadge.className = `nav-badge ${unreadFb > 0 ? 'badge-info' : ''}`;
  }

  const trashBadge = $('#badge-trash-count');
  if (trashBadge) trashBadge.textContent = state.trash.length;

  const headerNotifyBadge = $('#header-notify-badge');
  if (headerNotifyBadge) {
    const totalPending = pendingReports + unreadFb;
    headerNotifyBadge.textContent = totalPending;
    headerNotifyBadge.style.display = totalPending > 0 ? 'inline-flex' : 'none';
  }

  const mobileRepBadge = $('#mobile-badge-reports');
  if (mobileRepBadge) {
    if (pendingReports > 0) {
      mobileRepBadge.textContent = pendingReports > 99 ? '99+' : pendingReports;
      mobileRepBadge.style.display = 'inline-flex';
    } else mobileRepBadge.style.display = 'none';
  }

  const mobileFbBadge = $('#mobile-badge-feedback');
  if (mobileFbBadge) {
    if (unreadFb > 0) {
      mobileFbBadge.textContent = unreadFb > 99 ? '99+' : unreadFb;
      mobileFbBadge.style.display = 'inline-flex';
    } else mobileFbBadge.style.display = 'none';
  }
}

/* ======================================================== 1. OVERVIEW VIEW */
function renderOverview() {
  const now = serverNow();
  const onlineCount = state.activeVisitors.length;
  const todayUniqueDevices = new Set(state.todaySessions.map(s => s.device_id || s.session_id)).size;

  let peakOnline = 0;
  if (state.todaySessions && state.todaySessions.length > 0) {
    const events = [];
    state.todaySessions.forEach(s => {
      const start = new Date(s.created_at || s.last_ping).getTime();
      const lastPing = new Date(s.last_ping || s.created_at).getTime();
      const end = Math.max(start + ONLINE_WINDOW_MS, lastPing + ONLINE_WINDOW_MS);
      if (!isNaN(start) && !isNaN(end)) {
        events.push({ time: start, val: 1 });
        events.push({ time: end, val: -1 });
      }
    });
    events.sort((a, b) => a.time - b.time || b.val - a.val);
    let currentConcurrent = 0;
    for (const ev of events) {
      currentConcurrent += ev.val;
      if (currentConcurrent > peakOnline) peakOnline = currentConcurrent;
    }
  }
  peakOnline = Math.max(peakOnline, onlineCount);

  const elActive = $('#stat-active-now'); if (elActive) elActive.textContent = nf(onlineCount);
  const elToday = $('#stat-visitors-today'); if (elToday) elToday.textContent = nf(todayUniqueDevices || onlineCount);
  const elPeak = $('#stat-peak-online'); if (elPeak) elPeak.textContent = nf(peakOnline);

  const pendingReports = state.reports.filter(r => !r.is_approved && !r.isApproved && !r.is_resolved && !r.isResolved);
  const activeReports = state.reports.filter(r => (r.is_approved || r.isApproved) && !r.is_resolved && !r.isResolved && !r.autoRemovedBecauseDry && Number(r.depth_cm ?? r.depthCm ?? 1) > 0);
  const activeStations = (state.officialPoints || []).filter(p => !p.isResolved && !p.autoRemovedBecauseDry && p.isActive !== false && Number(p.depthCm ?? 0) > 0);

  const elPending = $('#stat-pending-reports'); if (elPending) elPending.textContent = nf(pendingReports.length);
  const elApproved = $('#stat-approved-reports'); if (elApproved) elApproved.textContent = nf(activeReports.length + activeStations.length);
  const elApprovedSub = $('#stat-approved-sub');
  if (elApprovedSub) elApprovedSub.textContent = `รายงาน ${activeReports.length} · สถานีเฝ้าระวัง ${activeStations.length}`;

  // Priority District from genuine active incidents + GPS visitors
  const districtScore = {};
  DISTRICTS.forEach(d => { districtScore[d] = 0; });
  state.reports.filter(r => !r.is_resolved && !r.isResolved).forEach(r => {
    const d = DISTRICTS.find(x => (r.district || '').includes(x));
    if (d) districtScore[d] += (Number(r.level) || 1) * 10;
  });
  state.activeVisitors.forEach(s => {
    const age = now - new Date(s.last_ping).getTime();
    const nd = normDistrict(s.district, s.gps_status, age);
    if (nd.kind === 'district' && districtScore[nd.name] !== undefined) districtScore[nd.name] += 1;
  });

  let topDist = 'เมืองสมุทรปราการ';
  let bestScore = 0;
  for (const [d, sc] of Object.entries(districtScore)) {
    if (sc > bestScore) { bestScore = sc; topDist = d; }
  }
  const elTopDist = $('#stat-top-district');
  const elTopSub = $('#stat-top-district-sub');
  if (elTopDist) elTopDist.textContent = `อ.${topDist}`;
  if (elTopSub) {
    const stInDist = (state.officialPoints || []).filter(p => (p.district || '').includes(topDist)).length;
    elTopSub.textContent = `จุดตรวจวัดหลักในเขต ${stInDist} สถานี`;
  }

  renderTelemetryStrip();
  renderMonitoredDistricts();
  renderAIAdvisory();
  renderOverviewPriorityQueue();
  renderOverviewAutoCleared();
  updateCharts();
}

function renderTelemetryStrip() {
  const tele = state.liveTelemetry;
  const tide = (tele && tele.tide) || getFortChulaTideInfo();
  const w = tele && tele.weather;

  const tempEl = $('#tele-prov-temp');
  const rainEl = $('#tele-prov-rain');
  const precipEl = $('#tele-prov-precip');
  const tideEl = $('#tele-tide-val');
  const srcBadge = $('#telemetry-source-badge');

  if (tideEl) tideEl.textContent = `${tide.waterLevelM} ม.รทก. (${tide.phase})`;
  if (w) {
    if (tempEl) tempEl.textContent = `${Number(w.temperature_2m || 0).toFixed(1)} °C`;
    if (rainEl) rainEl.textContent = `${w.precipitation_probability ?? 0} %`;
    if (precipEl) precipEl.textContent = `${Number(w.precipitation_mm || 0).toFixed(1)} มม.`;
    if (srcBadge) srcBadge.textContent = `${tele.source} · สด`;
  } else {
    if (tempEl) tempEl.textContent = 'ไม่พร้อมใช้งาน';
    if (rainEl) rainEl.textContent = '— %';
    if (precipEl) precipEl.textContent = '— มม.';
    if (srcBadge) srcBadge.textContent = 'รอซิงก์ Open-Meteo';
  }

  const grid = $('#telemetry-district-grid');
  if (!grid) return;
  grid.innerHTML = '';

  const dMap = (w && w.districts) || {};
  DISTRICTS.forEach(d => {
    const shortKey = d.replace('เมืองสมุทรปราการ', 'เมือง');
    const info = dMap[d] || dMap[shortKey] || null;
    const prob = info ? Number(info.rain_prob || 0) : null;
    const badgeCls = prob === null ? 'badge-neutral' : prob >= 60 ? 'badge-danger' : prob >= 35 ? 'badge-warn' : 'badge-ok';

    const card = h('div', {
      class: 'tele-district-card',
      title: `คลิกเพื่อกรองสถานีใน อ.${d}`,
      onclick: () => {
        switchTab('stations', true);
        const sel = $('#stations-district-select');
        if (sel) { sel.value = d; state.stationsDistrict = d; renderStations(); }
      }
    },
      h('div', { class: 'tele-district-top' },
        h('span', { class: 'tele-district-name' }, `อ.${d}`),
        h('span', { class: `badge ${badgeCls}`, style: { fontSize: '10.5px', padding: '2px 7px' } }, prob !== null ? `ฝน ${prob}%` : '—')
      ),
      h('div', { class: 'tele-district-meta' },
        h('span', {}, info ? `${Number(info.temp).toFixed(1)}°C · ฝน ${Number(info.precipitation_mm || 0).toFixed(1)} มม.` : 'กำลังรอข้อมูล...'),
        h('span', { class: 'cell-mono', style: { fontSize: '10.5px', color: 'var(--text-muted)' } }, `${(state.officialPoints || []).filter(p => (p.district || '').includes(d)).length} จุด`)
      ),
      h('div', { class: 'tele-district-desc' }, info ? info.weather_description : 'เชื่อมต่อกรมอุตุฯ / Open-Meteo')
    );
    grid.appendChild(card);
  });
}

function renderOverviewPriorityQueue() {
  const tbody = $('#overview-priority-reports-tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  const list = [...(state.reports || [])]
    .filter(r => !r.autoRemovedBecauseDry && !r.is_resolved && !r.isResolved)
    .sort((a, b) => {
      const aPend = !(a.is_approved || a.isApproved) ? 1 : 0;
      const bPend = !(b.is_approved || b.isApproved) ? 1 : 0;
      if (aPend !== bPend) return bPend - aPend;
      const aLv = Number(a.level || 1);
      const bLv = Number(b.level || 1);
      if (aLv !== bLv) return bLv - aLv;
      return new Date(b.timestamp || b.created_at || 0).getTime() - new Date(a.timestamp || a.created_at || 0).getTime();
    });

  if (list.length === 0 && (!state.officialPoints || state.officialPoints.length === 0)) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted" style="padding: 28px;">ไม่มีรายการแจ้งเหตุค้างตรวจสอบ — สถานการณ์ปกติ</td></tr>`;
    return;
  }

  list.slice(0, 6).forEach(r => {
    const isApproved = !!(r.is_approved || r.isApproved);
    const lv = levelInfo(r);
    const depthVal = (r.depth_cm || r.depthCm) ? `${r.depth_cm || r.depthCm} ซม.` : lv.range;
    const { lat, lng, isValid: hasGps } = getReportCoordinates(r);

    tbody.appendChild(h('tr', {},
      h('td', {},
        h('div', { style: { fontWeight: 500, color: 'var(--text-main)' } }, r.name || 'จุดแจ้งเหตุน้ำท่วม'),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', flexWrap: 'wrap' } },
          h('span', { class: 'badge badge-neutral', style: { fontSize: '10.5px', padding: '1px 7px' } }, `อ.${r.district || 'เมืองสมุทรปราการ'}`),
          (r.traffic_status || r.trafficStatus) ? h('span', { class: 'text-muted', style: { fontSize: '11px' } }, r.traffic_status || r.trafficStatus) : null
        )
      ),
      h('td', {}, h('span', { class: `badge badge-${lv.tone}` }, `${lv.label} (${depthVal})`)),
      h('td', { class: 'cell-mono', style: { fontSize: '11px' } }, hasGps ? `${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}` : 'ไม่ระบุพิกัด'),
      h('td', { class: 'cell-mono', style: { fontSize: '11px' } }, r.timestamp ? dateTime(r.timestamp) : (r.reported_at || '—')),
      h('td', {}, h('span', { class: `badge ${isApproved ? 'badge-ok' : 'badge-warn'}` }, isApproved ? 'อนุมัติแล้ว' : 'รอตรวจสอบ')),
      h('td', { style: { textAlign: 'right' } },
        h('div', { style: { display: 'flex', gap: '5px', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' } },
          !isApproved
            ? h('button', { type: 'button', class: 'btn btn-success btn-sm', onclick: () => handleApproveSingle(r.id), html: `${icon('check', 12)} อนุมัติ` })
            : h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => handleResolveReportSingle(r.id), html: 'น้ำแห้ง' }),
          h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => openEditReportModal(r), html: `${icon('edit', 12)} แก้ไข` }),
          hasGps ? h('button', { type: 'button', class: 'btn btn-secondary btn-sm', title: 'ดูบนแผนที่', onclick: () => { switchTab('reports'); setTimeout(() => window.__pgFlyToReport?.(r.id), 150); }, html: icon('pin', 12) }) : null,
          h('button', { type: 'button', class: 'btn btn-danger btn-sm', title: 'ย้ายไปถังขยะ', onclick: () => handleDeleteReportsSingle(r), html: icon('trash', 12) })
        )
      )
    ));
  });

  const remainingSlots = Math.max(0, 6 - list.slice(0, 6).length);
  if (remainingSlots > 0 && Array.isArray(state.officialPoints) && state.officialPoints.length > 0) {
    const sortedStations = [...state.officialPoints].sort((a, b) => Number(b.depthCm ?? 0) - Number(a.depthCm ?? 0));
    sortedStations.slice(0, remainingSlots).forEach(st => {
      const depth = Number(st.depthCm ?? 0);
      const isDry = depth <= 0 || st.isResolved || st.autoRemovedBecauseDry;
      const lv = isDry ? { label: 'ปกติ', tone: 'neutral' } : levelInfo({ level: st.level, depth_cm: depth });
      tbody.appendChild(h('tr', {},
        h('td', {},
          h('div', { style: { fontWeight: 500, color: 'var(--text-main)' } }, st.name || 'สถานีตรวจวัดหลัก'),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px' } },
            h('span', { class: 'badge badge-primary', style: { fontSize: '10px', padding: '1px 6px' } }, 'สถานีหลัก'),
            h('span', { class: 'text-muted', style: { fontSize: '11px' } }, `อ.${st.district || 'เมืองสมุทรปราการ'}`)
          )
        ),
        h('td', {}, h('span', { class: `badge badge-${lv.tone}` }, isDry ? '0 ซม. (แห้งปกติ)' : `${lv.label} (${depth} ซม.)`)),
        h('td', { class: 'cell-mono', style: { fontSize: '11px' } }, (st.lat && st.lng) ? `${Number(st.lat).toFixed(4)}, ${Number(st.lng).toFixed(4)}` : '—'),
        h('td', { class: 'cell-mono', style: { fontSize: '11px', color: 'var(--text-muted)' } }, 'โทรมาตร 24 ชม.'),
        h('td', {}, h('span', { class: `badge ${isDry ? 'badge-neutral' : 'badge-ok'}` }, isDry ? 'ปกติ' : 'เฝ้าระวัง')),
        h('td', { style: { textAlign: 'right' } },
          h('div', { style: { display: 'flex', gap: '5px', justifyContent: 'flex-end' } },
            h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => openEditStationModal(st), html: `${icon('edit', 12)} จัดการ` }),
            h('button', { type: 'button', class: 'btn btn-secondary btn-sm', title: 'ดูหมุดสถานีบนแผนที่', onclick: () => { switchTab('reports'); setTimeout(() => window.__pgFlyToReport?.(`official_${st.id}`), 150); }, html: icon('pin', 12) })
          )
        )
      ));
    });
  }
}

function renderMonitoredDistricts() {
  const container = $('#district-status-list');
  if (!container) return;
  container.innerHTML = '';

  DISTRICTS.forEach(d => {
    const repList = (state.reports || []).filter(r => (r.district || '').includes(d) && !r.is_resolved && !r.isResolved);
    const stList = (state.officialPoints || []).filter(p => (p.district || '').includes(d));
    const activeSt = stList.filter(p => !p.isResolved && !p.autoRemovedBecauseDry && Number(p.depthCm ?? 0) > 0);
    const count = repList.length + activeSt.length;
    const maxLevel = Math.max(
      repList.reduce((m, r) => Math.max(m, Number(r.level) || 1), 0),
      activeSt.reduce((m, p) => Math.max(m, Number(p.level) || 1), 0)
    );

    let statusBadge = '<span class="badge badge-ok">ปกติ</span>';
    if (count > 0 && maxLevel === 3) statusBadge = '<span class="badge badge-danger">วิกฤต (&gt;50 ซม.)</span>';
    else if (count > 0 && maxLevel === 2) statusBadge = '<span class="badge badge-warn">ปานกลาง (21-50 ซม.)</span>';
    else if (count > 0) statusBadge = '<span class="badge badge-ok">เฝ้าระวัง (5-20 ซม.)</span>';

    const row = h('div', {
      class: 'district-stat-row',
      onclick: () => {
        switchTab('reports');
        const sel = $('#reports-district-select');
        if (sel) { sel.value = d; state.reportsDistrict = d; renderReports(); }
      }
    });
    row.innerHTML = `
      <div class="district-stat-name">
        <span>อ.${d}</span>
        <span class="text-muted" style="font-size: 11px; font-weight: 400;">(${stList.length} สถานี)</span>
      </div>
      <div class="district-stat-meta">
        ${statusBadge}
        <span class="cell-mono" style="font-size: 11px; color: ${count > 0 ? 'var(--primary-text)' : 'var(--text-muted)'}; font-weight: 500;">${count} จุด</span>
      </div>
    `;
    container.appendChild(row);
  });
}

function renderAIAdvisory() {
  const aiTextEl = $('#ai-insight-text');
  if (!aiTextEl) return;

  const activeReps = state.reports.filter(r => !r.is_resolved && !r.isResolved);
  const activeSts = (state.officialPoints || []).filter(p => !p.isResolved && Number(p.depthCm ?? 0) > 0);
  const pending = activeReps.filter(r => !r.is_approved && !r.isApproved).length;
  const approved = activeReps.filter(r => r.is_approved || r.isApproved);
  const l3Count = approved.filter(r => r.level === 3).length + activeSts.filter(p => p.level === 3).length;
  const l2Count = approved.filter(r => r.level === 2).length + activeSts.filter(p => p.level === 2).length;
  const activeVis = state.activeVisitors.length;
  const w = state.liveTelemetry?.weather;
  const tide = state.liveTelemetry?.tide || getFortChulaTideInfo();

  const parts = [];
  if (l3Count > 0) parts.push(`พบจุดน้ำท่วมระดับวิกฤต (>50 ซม.) ${l3Count} จุด`);
  else if (l2Count > 0) parts.push(`พบจุดน้ำท่วมปานกลาง (21-50 ซม.) ${l2Count} จุด`);
  else parts.push(`สถานการณ์น้ำทั้ง 6 อำเภออยู่ในเกณฑ์ปกติ`);

  if (pending > 0) parts.push(`คิวรายงานรอตรวจสอบ ${pending} รายการ`);
  if (w) parts.push(`อากาศเฉลี่ย ${Number(w.temperature_2m).toFixed(1)}°C โอกาสฝน ${w.precipitation_probability}%`);
  parts.push(`น้ำทะเลป้อมพระจุลฯ ${tide.waterLevelM} ม.รทก.`);
  parts.push(`ผู้ใช้งานระบบขณะนี้ ${activeVis} เซสชัน`);

  aiTextEl.textContent = parts.join(' · ');
}

function renderOverviewAutoCleared() {
  const tbody = $('#overview-auto-cleared-tbody');
  const statEl = $('#stat-auto-cleared-dry');
  const subEl = $('#stat-auto-cleared-sub');
  const badgeEl = $('#badge-overview-auto-cleared');

  const autoClearedReports = (state.reports || []).filter(r =>
    r.autoRemovedBecauseDry === true || r.is_resolved === true || r.isResolved === true ||
    (r.depth_cm !== undefined && r.depth_cm <= 0) || (r.depthCm !== undefined && r.depthCm <= 0)
  ).map(r => ({ ...r, isOfficial: false }));

  const autoClearedOfficial = (state.officialPoints || []).filter(p =>
    p.autoRemovedBecauseDry === true || p.isResolved === true || p.isActive === false ||
    (p.depthCm !== undefined && p.depthCm <= 0)
  ).map(p => ({
    ...p,
    isOfficial: true,
    dry_reason: p.dryReason || 'ระดับน้ำลดเหลือ 0 ซม. ผิวจราจรแห้งปกติ',
    linked_point_name: 'สถานีตรวจวัดหลัก'
  }));

  const autoClearedList = [...autoClearedReports, ...autoClearedOfficial];
  if (statEl) statEl.textContent = nf(autoClearedList.length);
  if (subEl) subEl.textContent = `รายงาน ${autoClearedReports.length} · สถานี ${autoClearedOfficial.length}`;
  if (badgeEl) badgeEl.textContent = `${autoClearedList.length} จุด`;

  if (!tbody) return;
  tbody.innerHTML = '';

  if (autoClearedList.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted" style="padding: 28px;">ยังไม่มีจุดที่ระบายน้ำแห้งในรายการนี้</td></tr>`;
    return;
  }

  autoClearedList.slice(0, 15).forEach(r => {
    const originalDepth = (r.depth_cm && r.depth_cm > 0) ? r.depth_cm : (r.originalDepthCm && r.originalDepthCm > 0) ? r.originalDepthCm : 15;
    const timeStr = r.cleared_at || r.clearedAt || (r.timestamp ? dateTime(r.timestamp) : 'ล่าสุด');
    const linkedName = r.linked_point_name || r.source || 'โทรมาตรตรวจวัดหลัก';

    tbody.appendChild(h('tr', {},
      h('td', {},
        h('div', { style: { fontWeight: 500, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
          r.name || 'จุดแจ้งเหตุ',
          r.isOfficial ? h('span', { class: 'badge badge-primary', style: { fontSize: '9.5px', padding: '1px 5px' } }, 'สถานีหลัก') : null
        )
      ),
      h('td', {},
        h('span', { class: 'badge badge-neutral' }, `อ.${r.district || 'เมืองสมุทรปราการ'}`),
        r.subdistrict ? h('div', { class: 'text-muted', style: { fontSize: '11px', marginTop: '2px' } }, `ต.${String(r.subdistrict).replace(/^ต\./, '')}`) : null
      ),
      h('td', {}, h('span', { class: 'cell-mono text-muted' }, `~${originalDepth} ซม.`)),
      h('td', {}, h('div', { style: { fontSize: '11.5px', color: 'var(--text-secondary)', maxWidth: '260px' } }, r.dry_reason || r.dryReason || 'ไม่ได้ระบุ')),
      h('td', {}, h('div', { style: { fontSize: '11px', color: 'var(--text-secondary)' } }, linkedName)),
      h('td', { class: 'cell-mono', style: { fontSize: '11px' } }, timeStr),
      h('td', {}, h('span', { class: 'badge badge-ok' }, 'แห้งปกติ')),
      h('td', { style: { textAlign: 'right' } },
        h('div', { style: { display: 'flex', gap: '5px', justifyContent: 'flex-end' } },
          h('button', {
            type: 'button',
            class: 'btn btn-success btn-sm',
            onclick: () => r.isOfficial ? handleRestoreOfficialPoint(r) : handleRestoreDryReportSingle(r),
            html: `${icon('restore', 12)} กู้คืน`
          }),
          r.lat && r.lng ? h('button', {
            type: 'button',
            class: 'btn btn-secondary btn-sm',
            onclick: () => { switchTab('reports'); setTimeout(() => window.__pgFlyToReport?.(r.isOfficial ? `official_${r.id}` : r.id), 150); },
            html: icon('pin', 12)
          }) : null
        )
      )
    ));
  });
}

async function handleRestoreOfficialPoint(point) {
  const updated = await updateOfficialStation(point.id, {
    depthCm: point.originalDepthCm || 15,
    isResolved: false,
    isActive: true,
    waterTrend: 'stable',
    statusLabel: 'เฝ้าระวังน้ำขัง (กู้คืนโดยแอดมิน)'
  });
  state.officialPoints = updated;
  playApprovalChime();
  toast(`กู้คืนสถานี "${point.name}" กลับขึ้นแผนที่เรียบร้อยแล้ว`, 'success');
  renderOverview();
  if (state.reportsMap) updateReportsMapMarkers(getFilteredReports());
}

/* ========================================================= 2. CHARTS ENGINE */
function updateCharts(forceRecreate = false) {
  if (typeof Chart === 'undefined') return;
  const isLight = state.theme === 'light';
  const tickColor = isLight ? '#64748b' : '#94a3b8';
  const gridColor = isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.06)';
  const tooltipBg = isLight ? 'rgba(15, 23, 42, 0.94)' : 'rgba(15, 23, 42, 0.96)';

  // 1. Severity Breakdown Donut Chart
  const ctxSeverity = $('#chart-severity-breakdown');
  if (ctxSeverity) {
    if (forceRecreate && state.severityDoughnutChart) {
      state.severityDoughnutChart.destroy();
      state.severityDoughnutChart = null;
    }
    let l3 = 0, l2 = 0, l1 = 0, hail = 0;
    const activeReps = state.reports.filter(r => !r.is_resolved && !r.isResolved && !r.autoRemovedBecauseDry);
    const activeSts = (state.officialPoints || []).filter(p => !p.isResolved && !p.autoRemovedBecauseDry && Number(p.depthCm ?? 0) > 0);

    activeReps.forEach(r => {
      if (r.hazard_type === 'hail' || r.hazardType === 'hail') hail++;
      else if (Number(r.level) === 3 || Number(r.depth_cm ?? r.depthCm ?? 0) > 50) l3++;
      else if (Number(r.level) === 2 || Number(r.depth_cm ?? r.depthCm ?? 0) >= 21) l2++;
      else l1++;
    });
    activeSts.forEach(p => {
      const d = Number(p.depthCm ?? 0);
      if (d > 50 || Number(p.level) === 3) l3++;
      else if (d >= 21 || Number(p.level) === 2) l2++;
      else l1++;
    });

    const totalActive = l3 + l2 + l1 + hail;
    const centerEl = $('#stat-total-reports-center');
    if (centerEl) centerEl.textContent = nf(totalActive);

    const pct = (val) => totalActive > 0 ? Math.round((val / totalActive) * 100) : 0;
    const elL3 = $('#legend-count-l3'); if (elL3) elL3.textContent = `${l3} จุด (${pct(l3)}%)`;
    const elL2 = $('#legend-count-l2'); if (elL2) elL2.textContent = `${l2} จุด (${pct(l2)}%)`;
    const elL1 = $('#legend-count-l1'); if (elL1) elL1.textContent = `${l1} จุด (${pct(l1)}%)`;
    const elHail = $('#legend-count-hail'); if (elHail) elHail.textContent = `${hail} จุด (${pct(hail)}%)`;

    const hasData = totalActive > 0;
    const sevData = hasData ? [l3, l2, l1, hail] : [1];
    const sevColors = hasData
      ? ['#dc2626', '#d97706', '#059669', '#0284c7']
      : [isLight ? '#e2e8f0' : '#1e293b'];
    const sevLabels = hasData
      ? ['วิกฤต (>50 ซม.)', 'ปานกลาง (21-50 ซม.)', 'เฝ้าระวัง (5-20 ซม.)', 'ลูกเห็บ']
      : ['ไม่มีจุดน้ำท่วมขัง (ปกติ)'];

    if (state.severityDoughnutChart) {
      state.severityDoughnutChart.data.labels = sevLabels;
      state.severityDoughnutChart.data.datasets[0].data = sevData;
      state.severityDoughnutChart.data.datasets[0].backgroundColor = sevColors;
      state.severityDoughnutChart.update();
    } else {
      state.severityDoughnutChart = new Chart(ctxSeverity, {
        type: 'doughnut',
        data: {
          labels: sevLabels,
          datasets: [{
            data: sevData,
            backgroundColor: sevColors,
            borderWidth: 2,
            borderColor: isLight ? '#ffffff' : '#0f172a',
            hoverOffset: hasData ? 4 : 0
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '72%',
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: tooltipBg,
              padding: 10,
              bodyFont: { family: 'IBM Plex Sans Thai', size: 12 }
            }
          }
        }
      });
    }
  }

  // 2. 24-Hour Operations Trend Chart
  const ctxTrend = $('#chart-visitor-trend');
  if (ctxTrend) {
    if (forceRecreate && state.visitorTrendChart) {
      state.visitorTrendChart.destroy();
      state.visitorTrendChart = null;
    }
    const hours = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, '0')}:00`);
    const hourlyVisits = new Array(24).fill(0);
    const hourlyReports = new Array(24).fill(0);

    const bkkHourFormatter = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Bangkok', hour: 'numeric', hour12: false });
    const getBkkHour = (timeVal) => {
      if (!timeVal) return -1;
      const d = new Date(timeVal);
      if (isNaN(d.getTime())) return -1;
      try {
        const val = parseInt(bkkHourFormatter.format(d), 10);
        return isNaN(val) ? d.getHours() : (val % 24);
      } catch { return d.getHours(); }
    };

    state.todaySessions.forEach(s => {
      const hVal = getBkkHour(s.created_at || s.last_ping);
      if (hVal >= 0 && hVal < 24) hourlyVisits[hVal]++;
    });
    state.reports.forEach(r => {
      const hVal = getBkkHour(r.timestamp || r.created_at);
      if (hVal >= 0 && hVal < 24) hourlyReports[hVal]++;
    });

    if (state.visitorTrendChart) {
      state.visitorTrendChart.data.datasets[0].data = hourlyVisits;
      state.visitorTrendChart.data.datasets[1].data = hourlyReports;
      state.visitorTrendChart.update();
    } else {
      const ctx2d = ctxTrend.getContext('2d');
      const g1 = ctx2d.createLinearGradient(0, 0, 0, 220);
      g1.addColorStop(0, 'rgba(37, 99, 235, 0.25)');
      g1.addColorStop(1, 'rgba(37, 99, 235, 0.0)');
      const g2 = ctx2d.createLinearGradient(0, 0, 0, 220);
      g2.addColorStop(0, 'rgba(217, 119, 6, 0.22)');
      g2.addColorStop(1, 'rgba(217, 119, 6, 0.0)');

      state.visitorTrendChart = new Chart(ctxTrend, {
        type: 'line',
        data: {
          labels: hours,
          datasets: [
            {
              label: 'ผู้ใช้งาน',
              data: hourlyVisits,
              borderColor: '#3b82f6',
              backgroundColor: g1,
              fill: true,
              tension: 0.35,
              borderWidth: 2,
              pointRadius: 2,
              pointHoverRadius: 5
            },
            {
              label: 'รายงานสถานการณ์',
              data: hourlyReports,
              borderColor: '#d97706',
              backgroundColor: g2,
              fill: true,
              tension: 0.35,
              borderWidth: 2,
              pointRadius: 2,
              pointHoverRadius: 5
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              display: true,
              position: 'top',
              align: 'end',
              labels: { boxWidth: 10, color: tickColor, font: { family: 'IBM Plex Sans Thai', size: 11.5 } }
            },
            tooltip: {
              mode: 'index',
              intersect: false,
              backgroundColor: tooltipBg,
              padding: 10,
              bodyFont: { family: 'IBM Plex Sans Thai', size: 12 }
            }
          },
          scales: {
            y: { beginAtZero: true, ticks: { precision: 0, color: tickColor }, grid: { color: gridColor } },
            x: { ticks: { color: tickColor, maxTicksLimit: 12 }, grid: { display: false } }
          }
        }
      });
    }
  }

  // 3. Visitor Device Doughnut Chart
  const ctxDevices = $('#chart-visitor-devices');
  if (ctxDevices) {
    if (forceRecreate && state.deviceDoughnutChart) {
      state.deviceDoughnutChart.destroy();
      state.deviceDoughnutChart = null;
    }
    const counts = {};
    (state.todaySessions || []).forEach(s => {
      const grp = classifyDevice(s.device).group;
      counts[grp] = (counts[grp] || 0) + 1;
    });
    const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const hasDev = entries.length > 0;
    const labels = hasDev ? entries.map(e => e[0]) : ['ยังไม่มีข้อมูลเซสชันวันนี้'];
    const vals = hasDev ? entries.map(e => e[1]) : [1];
    const palette = ['#2563eb', '#0284c7', '#059669', '#d97706', '#dc2626', '#6366f1', '#64748b'];
    const bgCols = hasDev ? entries.map((_, i) => palette[i % palette.length]) : [isLight ? '#e2e8f0' : '#1e293b'];

    if (state.deviceDoughnutChart) {
      state.deviceDoughnutChart.data.labels = labels;
      state.deviceDoughnutChart.data.datasets[0].data = vals;
      state.deviceDoughnutChart.data.datasets[0].backgroundColor = bgCols;
      state.deviceDoughnutChart.update();
    } else {
      state.deviceDoughnutChart = new Chart(ctxDevices, {
        type: 'doughnut',
        data: {
          labels,
          datasets: [{ data: vals, backgroundColor: bgCols, borderWidth: 2, borderColor: isLight ? '#ffffff' : '#0f172a' }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '66%',
          plugins: {
            legend: {
              position: 'bottom',
              labels: { boxWidth: 10, color: tickColor, font: { family: 'IBM Plex Sans Thai', size: 11 } }
            },
            tooltip: {
              backgroundColor: tooltipBg,
              bodyFont: { family: 'IBM Plex Sans Thai', size: 12 }
            }
          }
        }
      });
    }
  }
}

/* =================================================== 3. GIS MAP & COORD PICKER */
let mapTilesObj = null;

export function getReportCoordinates(r) {
  let lat = Number(r.lat !== undefined ? r.lat : r.latitude);
  let lng = Number(r.lng !== undefined ? r.lng : (r.longitude || r.lon || r.long));
  if ((!lat || !lng || isNaN(lat) || isNaN(lng)) && r.reporter_gps) {
    const parts = String(r.reporter_gps).split(',');
    if (parts.length === 2) {
      lat = parseFloat(parts[0].trim());
      lng = parseFloat(parts[1].trim());
    }
  }
  const isValid = !isNaN(lat) && !isNaN(lng) && lat >= 12.0 && lat <= 15.5 && lng >= 99.0 && lng <= 102.5;
  return { lat, lng, isValid };
}

export function setMapTileLayer(type) {
  const container = document.getElementById('reports-map');
  if (!state.reportsMap || !mapTilesObj) return;
  if (state.currentTileLayer) state.reportsMap.removeLayer(state.currentTileLayer);
  state.currentTileType = type;
  state.currentTileLayer = mapTilesObj[type].addTo(state.reportsMap);
  container?.classList.toggle('map-dark-tiles', type === 'dark');

  const btnDark = $('#btn-map-layer-dark');
  const btnStreet = $('#btn-map-layer-street');
  const btnSatellite = $('#btn-map-layer-satellite');
  [btnDark, btnStreet, btnSatellite].forEach(b => b?.classList.remove('active'));
  if (type === 'dark') btnDark?.classList.add('active');
  else if (type === 'street') btnStreet?.classList.add('active');
  else if (type === 'satellite') btnSatellite?.classList.add('active');
}

function updateCoordHUD(lat, lng, prefix = 'พิกัดเคอร์เซอร์') {
  const textEl = document.getElementById('map-coord-text');
  if (textEl && lat && lng) {
    textEl.textContent = `${prefix}: ${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`;
    state.currentHoverLat = Number(lat);
    state.currentHoverLng = Number(lng);
  }
}

function startMapCoordinatePicker(callback) {
  const prevTab = state.currentTab;
  state.pendingMapPick = { callback, prevTab };
  document.querySelector('.overlay.show')?.remove();
  switchTab('reports');
  const banner = $('#map-pick-banner');
  const mapEl = $('#reports-map');
  if (banner) banner.style.display = 'flex';
  if (mapEl) {
    mapEl.classList.add('map-picking-active');
    mapEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  toast('คลิกจุดที่ต้องการบนแผนที่เพื่อเลือกพิกัด Lat / Lng', 'info', 5000);
}

function stopMapCoordinatePicker() {
  state.pendingMapPick = null;
  const banner = $('#map-pick-banner');
  const mapEl = $('#reports-map');
  if (banner) banner.style.display = 'none';
  if (mapEl) mapEl.classList.remove('map-picking-active');
}

function initReportsMap() {
  const container = document.getElementById('reports-map');
  if (!container || state.reportsMap || typeof L === 'undefined') return;

  const map = L.map('reports-map', {
    center: [13.5991, 100.5968],
    zoom: 11,
    minZoom: 10,
    maxZoom: 18,
    maxBounds: [[13.15, 100.05], [14.05, 101.10]],
    maxBoundsViscosity: 0.85,
    zoomControl: true,
    scrollWheelZoom: true
  });
  state.reportsMap = map;

  // Same providers as the public map: no API key, public use allowed with attribution
  const osm = (className) => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, className, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
  });
  mapTilesObj = {
    dark: osm('pg-dark-tiles'),
    street: osm(''),
    satellite: L.tileLayer('https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg', {
      maxNativeZoom: 14, maxZoom: 19, attribution: '<a href="https://cloudless.eox.at" target="_blank" rel="noopener noreferrer">EOxCloudless</a> by EOX (Contains modified Copernicus Sentinel data 2024)'
    })
  };

  setMapTileLayer(state.theme === 'light' ? 'street' : 'dark');

  $('#btn-map-layer-dark')?.addEventListener('click', () => setMapTileLayer('dark'));
  $('#btn-map-layer-street')?.addEventListener('click', () => setMapTileLayer('street'));
  $('#btn-map-layer-satellite')?.addEventListener('click', () => setMapTileLayer('satellite'));
  $('#btn-map-fit-bounds')?.addEventListener('click', () => fitReportsMapBounds());

  $('#btn-map-toggle-view')?.addEventListener('click', () => {
    state.mapExpanded = !state.mapExpanded;
    container.style.height = state.mapExpanded ? '580px' : '390px';
    const tt = $('#btn-map-toggle-text');
    if (tt) tt.textContent = state.mapExpanded ? 'ย่อแผนที่' : 'ขยายแผนที่';
    setTimeout(() => map.invalidateSize(), 300);
  });

  map.on('mousemove', e => updateCoordHUD(e.latlng.lat, e.latlng.lng, 'พิกัดเคอร์เซอร์'));

  map.on('click', e => {
    updateCoordHUD(e.latlng.lat, e.latlng.lng, 'พิกัดที่คลิก');
    if (state.pendingMapPick) {
      const { callback, prevTab } = state.pendingMapPick;
      const lat = Number(e.latlng.lat.toFixed(6));
      const lng = Number(e.latlng.lng.toFixed(6));
      stopMapCoordinatePicker();
      if (prevTab && prevTab !== state.currentTab) switchTab(prevTab);
      toast(`เลือกพิกัดสำเร็จ: ${lat}, ${lng}`, 'success');
      callback({ lat, lng });
    }
  });

  $('#btn-copy-map-hud')?.addEventListener('click', e => {
    e.stopPropagation();
    window.__pgCopyCoords(state.currentHoverLat || map.getCenter().lat, state.currentHoverLng || map.getCenter().lng);
  });

  state.reportsMarkersLayer = L.layerGroup().addTo(map);

  window.__pgShowPhotoModal = (url, name) => showPhotoModal(url, name);
  window.__pgCopyCoords = (lat, lng, event) => {
    if (event) event.stopPropagation();
    const text = `${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}`;
    navigator.clipboard?.writeText(text)
      .then(() => toast(`คัดลอกพิกัด ${text} เรียบร้อยแล้ว`, 'success'))
      .catch(() => toast(`พิกัด: ${text}`, 'info'));
  };
  window.__pgShowCoordModal = id => showCoordinateModal(id);
  window.__pgFlyToReport = reportId => {
    const marker = state.markerMap.get(reportId) || state.markerMap.get(`official_${reportId}`);
    const rep = state.reports.find(x => x.id === reportId) || (state.officialPoints || []).find(x => `official_${x.id}` === reportId || x.id === reportId);
    if (marker && rep) {
      const { lat, lng } = marker.getLatLng();
      container.scrollIntoView({ behavior: 'smooth', block: 'center' });
      map.flyTo([lat, lng], 16, { animate: true, duration: 0.8 });
      if (state.activePulseCircle) state.reportsMap.removeLayer(state.activePulseCircle);
      state.activePulseCircle = L.circleMarker([lat, lng], {
        radius: 20, color: '#38bdf8', fillColor: '#38bdf8', fillOpacity: 0.3, weight: 3, className: 'marker-highlight-pulse'
      }).addTo(state.reportsMap);
      setTimeout(() => {
        if (state.activePulseCircle) { state.reportsMap.removeLayer(state.activePulseCircle); state.activePulseCircle = null; }
      }, 3600);
      setTimeout(() => marker.openPopup(), 700);
    } else {
      toast('ไม่พบพิกัด GPS สำหรับรายการนี้', 'warning');
    }
  };
}

function fitReportsMapBounds() {
  if (!state.reportsMap || !state.markerMap || state.markerMap.size === 0) {
    state.reportsMap?.setView([13.5991, 100.5968], 11);
    return;
  }
  const group = L.featureGroup(Array.from(state.markerMap.values()));
  const bounds = group.getBounds();
  if (bounds.isValid()) state.reportsMap.fitBounds(bounds.pad(0.12), { maxZoom: 14 });
}

function updateReportsMapMarkers(list) {
  if (!state.reportsMap) initReportsMap();
  if (!state.reportsMap || !state.reportsMarkersLayer) return;

  state.reportsMarkersLayer.clearLayers();
  state.markerMap.clear();

  let validCitizenCount = 0;
  let validOfficialCount = 0;

  let filteredOfficialPoints = (state.officialPoints || []).filter(p => {
    if (!p || typeof Number(p.lat) !== 'number' || typeof Number(p.lng) !== 'number') return false;
    const isDry = p.autoRemovedBecauseDry === true || p.isResolved === true || p.isActive === false || Number(p.depthCm ?? 0) <= 0;
    if (state.reportsFilter === 'pending') return false;
    if (state.reportsFilter === 'approved' && isDry) return false;
    if (state.reportsFilter === 'dry' && !isDry) return false;
    if (state.reportsDistrict !== 'all' && !(p.district || '').includes(state.reportsDistrict)) return false;
    if (state.reportsSearch) {
      const q = state.reportsSearch.toLowerCase();
      if (!(p.name || '').toLowerCase().includes(q) && !(p.district || '').toLowerCase().includes(q) && !(p.subdistrict || '').toLowerCase().includes(q)) return false;
    }
    return true;
  });

  list.forEach(r => {
    const { lat, lng, isValid } = getReportCoordinates(r);
    if (!isValid) return;
    validCitizenCount++;
    const isApproved = !!(r.is_approved || r.isApproved);
    const isPending = !isApproved;
    const lv = levelInfo(r);
    const pinClass = (r.hazard_type === 'hail' || r.hazardType === 'hail') ? 'pin-hail' : lv.level === 3 ? 'pin-l3' : lv.level === 1 ? 'pin-l1' : 'pin-l2';
    const pinText = (r.hazard_type === 'hail' || r.hazardType === 'hail') ? 'HL' : esc(String(r.depth_cm ?? r.depthCm ?? 20));

    const customIcon = L.divIcon({
      className: '',
      html: `<div class="admin-map-pin ${pinClass} ${isPending ? 'is-pending' : ''}" style="width: 34px; height: 34px; font-size: 11px; font-weight: 600;">${pinText}</div>`,
      iconSize: [34, 34], iconAnchor: [17, 17], popupAnchor: [0, -18]
    });

    const marker = L.marker([lat, lng], { icon: customIcon });
    const rawPhoto = r.photo_url || r.photoUrl || (r.photo && r.photo.url);
    const photo = safePhotoUrl(rawPhoto);
    const depthVal = (r.depth_cm || r.depthCm) ? `${r.depth_cm || r.depthCm} ซม.` : lv.range;

    const popupContent = `
      <div class="admin-popup-card">
        <div class="admin-popup-top">
          <div style="flex: 1; padding-right: 8px;">
            <div style="font-size: 10px; color: #38bdf8; font-weight: 500; margin-bottom: 2px;">รายงานเหตุการณ์</div>
            <h4 class="admin-popup-title">${esc(r.name || 'จุดแจ้งเหตุน้ำท่วม')}</h4>
            <p class="admin-popup-subtitle">อ.${esc(r.district || 'เมืองสมุทรปราการ')} ${r.subdistrict ? 'ต.' + esc(r.subdistrict) : ''}</p>
          </div>
          <span class="badge ${isApproved ? 'badge-ok' : 'badge-warn'}">${isApproved ? 'อนุมัติแล้ว' : 'รออนุมัติ'}</span>
        </div>
        <div class="popup-coord-box">
          <div class="popup-coord-val">${lat.toFixed(5)}, ${lng.toFixed(5)}</div>
          <button type="button" class="btn-copy-mini" onclick="window.__pgCopyCoords(${lat}, ${lng}, event)">คัดลอก</button>
        </div>
        <div class="admin-popup-details">
          <div class="admin-popup-row"><span class="text-muted">ระดับน้ำ:</span><strong>${esc(depthVal)} (${esc(lv.label)})</strong></div>
          <div class="admin-popup-row"><span class="text-muted">การจราจร:</span><span>${esc(r.traffic_status || r.trafficStatus || 'ระมัดระวัง')}</span></div>
        </div>
        ${photo ? `<img src="${photo}" class="admin-popup-photo btn-popup-photo" alt="ภาพรายงาน">` : ''}
        <div class="admin-popup-actions">
          ${!isApproved ? `<button type="button" class="btn btn-success btn-sm btn-popup-approve">${icon('check', 12)} อนุมัติ</button>` : `<button type="button" class="btn btn-secondary btn-sm btn-popup-unapprove">ถอนอนุมัติ</button>`}
          <button type="button" class="btn btn-secondary btn-sm btn-popup-edit">${icon('edit', 12)} แก้ไข</button>
        </div>
      </div>
    `;

    marker.bindPopup(popupContent, { maxWidth: 320 });
    marker.on('popupopen', () => {
      const popupEl = marker.getPopup().getElement();
      if (!popupEl) return;
      popupEl.querySelector('.btn-popup-photo')?.addEventListener('click', () => photo && showPhotoModal(rawPhoto, r.name || ''));
      popupEl.querySelector('.btn-popup-approve')?.addEventListener('click', () => { marker.closePopup(); handleApproveSingle(r.id); });
      popupEl.querySelector('.btn-popup-unapprove')?.addEventListener('click', () => { marker.closePopup(); handleUnapproveSingle(r.id); });
      popupEl.querySelector('.btn-popup-edit')?.addEventListener('click', () => { marker.closePopup(); openEditReportModal(r); });
    });

    marker.addTo(state.reportsMarkersLayer);
    state.markerMap.set(r.id, marker);
  });

  filteredOfficialPoints.forEach(p => {
    const lat = Number(p.lat);
    const lng = Number(p.lng);
    if (isNaN(lat) || isNaN(lng)) return;
    validOfficialCount++;
    const depthNum = Number(p.depthCm ?? 0);
    const isDry = p.autoRemovedBecauseDry === true || p.isResolved === true || p.isActive === false || depthNum <= 0;
    const pinClass = isDry ? 'pin-dry' : (p.level === 3 || depthNum > 50) ? 'pin-l3' : (p.level === 2 || depthNum >= 21) ? 'pin-l2' : 'pin-l1';

    const customIcon = L.divIcon({
      className: '',
      html: `<div class="admin-map-pin pin-official ${pinClass}" style="width: 36px; height: 36px;">
        <span class="pin-official-tag">หลัก</span>
        <div style="display:flex;flex-direction:column;align-items:center;line-height:1;">
          <span style="font-size:10px;font-weight:600;">${depthNum}</span>
          <span style="font-size:7.5px;opacity:0.85;">ซม.</span>
        </div>
      </div>`,
      iconSize: [36, 36], iconAnchor: [18, 18], popupAnchor: [0, -20]
    });

    const marker = L.marker([lat, lng], { icon: customIcon });
    const popupContent = `
      <div class="admin-popup-card">
        <div class="admin-popup-top">
          <div style="flex: 1; padding-right: 8px;">
            <span class="badge badge-primary" style="font-size: 10px; margin-bottom: 4px;">สถานีตรวจวัดหลัก 24 ชม.</span>
            <h4 class="admin-popup-title">${esc(p.name)}</h4>
            <p class="admin-popup-subtitle">อ.${esc(p.district || '')} ${p.subdistrict ? esc(p.subdistrict) : ''}</p>
          </div>
          <span class="badge ${isDry ? 'badge-neutral' : 'badge-ok'}">${isDry ? 'แห้งปกติ' : `${depthNum} ซม.`}</span>
        </div>
        <div class="popup-coord-box">
          <div class="popup-coord-val">${lat.toFixed(5)}, ${lng.toFixed(5)}</div>
          <button type="button" class="btn-copy-mini" onclick="window.__pgCopyCoords(${lat}, ${lng}, event)">คัดลอก</button>
        </div>
        <div class="admin-popup-actions">
          <button type="button" class="btn btn-primary btn-sm btn-popup-edit-station">${icon('edit', 12)} แก้ไขสถานี / ระดับน้ำ</button>
        </div>
      </div>
    `;
    marker.bindPopup(popupContent, { maxWidth: 320 });
    marker.on('popupopen', () => {
      marker.getPopup().getElement()?.querySelector('.btn-popup-edit-station')?.addEventListener('click', () => {
        marker.closePopup();
        openEditStationModal(p);
      });
    });

    marker.addTo(state.reportsMarkersLayer);
    state.markerMap.set(`official_${p.id}`, marker);
  });

  const counterEl = $('#reports-map-counter');
  if (counterEl) counterEl.textContent = `${validCitizenCount + validOfficialCount} จุดพิกัด`;
  const filterInfoEl = $('#reports-map-filter-info');
  if (filterInfoEl) filterInfoEl.textContent = `รายงาน ${validCitizenCount} · สถานี ${validOfficialCount}`;

  if (validCitizenCount + validOfficialCount > 0) fitReportsMapBounds();
}

function showCoordinateModal(reportId) {
  const r = state.reports.find(x => x.id === reportId);
  if (!r) return;
  const { lat, lng, isValid } = getReportCoordinates(r);
  if (!isValid) { toast('รายงานนี้ไม่มีพิกัด GPS', 'warning'); return; }
  openModal({
    title: 'รายละเอียดพิกัดภูมิศาสตร์ (GPS)',
    subtitle: `${r.name || 'จุดแจ้งเหตุ'} · อ.${r.district || ''}`,
    body: h('div', {},
      h('div', { class: 'coord-modal-grid' },
        h('div', { class: 'coord-modal-card' }, h('div', { class: 'coord-modal-label' }, 'ละติจูด'), h('div', { class: 'coord-modal-val' }, lat.toFixed(6))),
        h('div', { class: 'coord-modal-card' }, h('div', { class: 'coord-modal-label' }, 'ลองจิจูด'), h('div', { class: 'coord-modal-val' }, lng.toFixed(6)))
      ),
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        h('a', { href: `https://www.google.com/maps?q=${lat},${lng}`, target: '_blank', rel: 'noopener noreferrer', class: 'btn btn-primary btn-sm', style: { flex: 1, justifyContent: 'center' }, html: `${icon('map', 14)} เปิด Google Maps` }),
        h('a', { href: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`, target: '_blank', rel: 'noopener noreferrer', class: 'btn btn-secondary btn-sm', style: { flex: 1, justifyContent: 'center' }, html: `${icon('eye', 14)} สตรีทวิว 360°` })
      )
    ),
    width: 520
  });
}

/* =================================================== 4. REPORTS MANAGEMENT */
function getFilteredReports() {
  let list = [...state.reports];
  if (state.reportsFilter === 'pending') list = list.filter(r => !r.is_approved && !r.isApproved && !r.is_resolved && !r.isResolved);
  else if (state.reportsFilter === 'approved') list = list.filter(r => (r.is_approved || r.isApproved) && !r.is_resolved && !r.isResolved && !r.autoRemovedBecauseDry && Number(r.depth_cm ?? r.depthCm ?? 1) > 0);
  else if (state.reportsFilter === 'dry') list = list.filter(r => r.is_resolved || r.isResolved || r.autoRemovedBecauseDry || Number(r.depth_cm ?? r.depthCm ?? 1) <= 0);

  if (state.reportsDistrict !== 'all') list = list.filter(r => (r.district || '').includes(state.reportsDistrict));
  if (state.reportsLevel !== 'all') {
    if (state.reportsLevel === 'hail') list = list.filter(r => r.hazard_type === 'hail' || r.hazardType === 'hail');
    else list = list.filter(r => Number(r.level || 1) === Number(state.reportsLevel));
  }
  if (state.reportsSearch) {
    const q = state.reportsSearch.toLowerCase();
    list = list.filter(r =>
      (r.name && r.name.toLowerCase().includes(q)) ||
      (r.district && r.district.toLowerCase().includes(q)) ||
      (r.subdistrict && r.subdistrict.toLowerCase().includes(q))
    );
  }
  return list;
}

function renderReports() {
  const tbody = $('#reports-tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  const list = getFilteredReports();
  const countTotalEl = $('#reports-count-total');
  if (countTotalEl) countTotalEl.textContent = list.length;

  updateReportsMapMarkers(list);

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted" style="padding: 40px 20px;">ไม่พบรายงานน้ำท่วมตามตัวกรองที่เลือก — กด "เพิ่มจุดรายงานใหม่" เพื่อเพิ่มข้อมูลได้ทันที</td></tr>`;
    updateReportsSelectionUI(list);
    return;
  }

  list.forEach(r => {
    const isApproved = !!(r.is_approved || r.isApproved);
    const isDry = Boolean(r.autoRemovedBecauseDry || r.is_resolved || r.isResolved || (r.depth_cm !== undefined && r.depth_cm <= 0) || (r.depthCm !== undefined && r.depthCm <= 0));
    const lv = levelInfo(r);
    const isChecked = state.selectedReports.has(r.id);
    const { lat, lng, isValid: hasGps } = getReportCoordinates(r);
    const rawPhoto = r.photo_url || r.photoUrl || (r.photo && r.photo.url);
    const safeImg = safePhotoUrl(rawPhoto);

    tbody.appendChild(h('tr', {},
      h('td', {}, h('input', {
        type: 'checkbox',
        checked: isChecked,
        onchange: e => {
          if (e.target.checked) state.selectedReports.add(r.id);
          else state.selectedReports.delete(r.id);
          updateReportsSelectionUI(list);
        }
      })),
      h('td', {},
        h('span', { class: `badge badge-${lv.tone}` }, `${lv.label} (${(r.depth_cm || r.depthCm) ? (r.depth_cm || r.depthCm) + ' ซม.' : lv.range})`),
        (r.traffic_status || r.trafficStatus) ? h('div', { class: 'text-muted', style: { fontSize: '10.5px', marginTop: '3px' } }, r.traffic_status || r.trafficStatus) : null
      ),
      h('td', {},
        h('div', { style: { fontWeight: 500, color: 'var(--text-main)' } }, r.name || 'ไม่ระบุชื่อจุด'),
        h('div', { class: 'text-muted', style: { fontSize: '11.5px', marginTop: '2px' } }, `อ.${r.district || 'เมืองสมุทรปราการ'} ${r.subdistrict ? 'ต.' + r.subdistrict : ''}`)
      ),
      h('td', {},
        h('div', { style: { fontSize: '12px' } }, r.source || deviceLabel(r.reporter_device || 'รายงานภาคสนาม')),
        hasGps
          ? h('div', { class: 'report-coord-tag', style: { marginTop: '4px' }, onclick: () => window.__pgFlyToReport?.(r.id), html: `${icon('pin', 11)} ${lat.toFixed(4)}, ${lng.toFixed(4)}` })
          : h('span', { class: 'badge badge-neutral', style: { fontSize: '10px', marginTop: '4px' } }, 'ไม่มีพิกัด GPS')
      ),
      h('td', { class: 'cell-mono' }, r.timestamp ? dateTime(r.timestamp) : (r.reported_at || '—')),
      h('td', {},
        isDry ? h('span', { class: 'badge badge-primary' }, 'ระบายแห้งแล้ว')
          : h('span', { class: `badge ${isApproved ? 'badge-ok' : 'badge-warn'}` }, isApproved ? 'อนุมัติเผยแพร่' : 'รอตรวจสอบ')
      ),
      h('td', {}, safeImg
        ? h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
            h('img', { src: safeImg, alt: 'ภาพรายงาน', style: { width: '36px', height: '36px', borderRadius: '6px', objectFit: 'cover', cursor: 'pointer' }, onclick: () => showPhotoModal(safeImg, r.name) }),
            h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => showPhotoModal(safeImg, r.name), html: 'ดูรูป' })
          )
        : h('span', { class: 'text-muted' }, 'ไม่มีรูป')
      ),
      h('td', { style: { textAlign: 'right' } },
        h('div', { style: { display: 'flex', gap: '5px', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' } },
          h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => openEditReportModal(r), html: `${icon('edit', 12)} แก้ไข` }),
          isDry
            ? h('button', { type: 'button', class: 'btn btn-success btn-sm', onclick: () => handleRestoreDryReportSingle(r), html: `${icon('restore', 12)} กู้คืน` })
            : !isApproved
              ? h('button', { type: 'button', class: 'btn btn-success btn-sm', onclick: () => handleApproveSingle(r.id), html: `${icon('check', 12)} อนุมัติ` })
              : [
                  h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => handleResolveReportSingle(r.id), html: 'น้ำแห้ง' }),
                  h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => handleUnapproveSingle(r.id), html: 'ถอน' })
                ],
          h('button', { type: 'button', class: 'btn btn-danger btn-sm', title: 'ย้ายไปถังขยะ', onclick: () => handleDeleteReportsSingle(r), html: icon('trash', 13) })
        )
      )
    ));
  });
  updateReportsSelectionUI(list);
}

function updateReportsSelectionUI(filteredList = getFilteredReports()) {
  const count = state.selectedReports.size;
  const bar = $('#reports-batch-actions');
  const countLabel = $('#reports-selected-count');
  if (bar && countLabel) {
    bar.style.display = count > 0 ? 'flex' : 'none';
    if (count > 0) countLabel.textContent = `เลือกแล้ว ${count} รายการ`;
  }
  const thCheck = $('#th-reports-select-all');
  if (thCheck) {
    const selectedInView = filteredList.filter(r => state.selectedReports.has(r.id)).length;
    thCheck.checked = filteredList.length > 0 && selectedInView === filteredList.length;
    thCheck.indeterminate = selectedInView > 0 && selectedInView < filteredList.length;
  }
}

export function openCreateAdminReportModal(preset = null) {
  const initData = preset || { name: '', district: 'เมืองสมุทรปราการ', subdistrict: '', hazard_type: 'flood', depth_cm: 25, traffic_status: 'การจราจรเคลื่อนตัวช้า / ติดขัดสะสม', lat: 13.5991, lng: 100.5968, cause: '', source: 'ศูนย์ปฏิบัติการแอดมิน', is_approved: true };

  const formWrap = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ชื่อถนน / จุดเกิดเหตุ *'),
        h('input', { type: 'text', id: 'create-rep-name', class: 'form-input', value: initData.name, placeholder: 'เช่น ถ.สุขุมวิท แยกปู่เจ้า' })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ประเภทภัยพิบัติ'),
        h('select', { id: 'create-rep-hazard', class: 'form-select' },
          h('option', { value: 'flood', selected: initData.hazard_type === 'flood' }, 'น้ำท่วมขัง'),
          h('option', { value: 'hail', selected: initData.hazard_type === 'hail' }, 'ลูกเห็บตก')
        )
      )
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'อำเภอ *'),
        h('select', { id: 'create-rep-district', class: 'form-select' },
          ...DISTRICTS.map(d => h('option', { value: d, selected: d === initData.district }, `อ.${d}`))
        )
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ตำบล'),
        h('input', { type: 'text', id: 'create-rep-subdistrict', class: 'form-input', value: initData.subdistrict, placeholder: 'เช่น ปากน้ำ, สำโรงเหนือ' })
      )
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ระดับน้ำ (เซนติเมตร) *'),
        h('input', { type: 'number', id: 'create-rep-depth', class: 'form-input', min: 0, max: 200, value: initData.depth_cm })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'สภาพการจราจร'),
        h('input', { type: 'text', id: 'create-rep-traffic', class: 'form-input', value: initData.traffic_status })
      )
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0, alignItems: 'end' } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ละติจูด'),
        h('input', { type: 'number', step: '0.000001', id: 'create-rep-lat', class: 'form-input cell-mono', value: initData.lat })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ลองจิจูด'),
        h('input', { type: 'number', step: '0.000001', id: 'create-rep-lng', class: 'form-input cell-mono', value: initData.lng })
      )
    ),
    h('div', {},
      h('button', {
        type: 'button',
        class: 'btn btn-secondary btn-sm',
        onclick: () => {
          const snapshot = {
            name: $('#create-rep-name')?.value || '',
            hazard_type: $('#create-rep-hazard')?.value || 'flood',
            district: $('#create-rep-district')?.value || 'เมืองสมุทรปราการ',
            subdistrict: $('#create-rep-subdistrict')?.value || '',
            depth_cm: Number($('#create-rep-depth')?.value ?? 25),
            traffic_status: $('#create-rep-traffic')?.value || '',
            cause: $('#create-rep-cause')?.value || '',
            source: $('#create-rep-source')?.value || '',
            is_approved: $('#create-rep-approved')?.checked ?? true
          };
          startMapCoordinatePicker(({ lat, lng }) => openCreateAdminReportModal({ ...snapshot, lat, lng }));
        },
        html: `${icon('pin', 13)} จิ้มเลือกพิกัดบนแผนที่`
      })
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'สาเหตุ / หมายเหตุ'),
        h('input', { type: 'text', id: 'create-rep-cause', class: 'form-input', value: initData.cause, placeholder: 'เช่น ฝนตกหนัก / น้ำทะเลหนุน' })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'แหล่งที่มาข้อมูล'),
        h('input', { type: 'text', id: 'create-rep-source', class: 'form-input', value: initData.source })
      )
    ),
    h('label', { class: 'ann-publish-check' },
      h('input', { type: 'checkbox', id: 'create-rep-approved', checked: initData.is_approved }),
      h('span', {}, 'อนุมัติขึ้นแสดงผลบนแผนที่สาธารณะทันที')
    )
  );

  const modal = openModal({
    title: 'เพิ่มจุดรายงานน้ำท่วมใหม่',
    subtitle: 'กรอกรายละเอียดพิกัดและความลึก หรือเลือกตำแหน่งจากแผนที่โดยตรง',
    body: formWrap,
    footer: [
      h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => modal.close() }, 'ยกเลิก'),
      h('button', {
        type: 'button',
        class: 'btn btn-primary',
        onclick: async () => {
          const name = $('#create-rep-name')?.value?.trim();
          if (!name) { toast('กรุณาระบุชื่อถนนหรือจุดเกิดเหตุ', 'warning'); return; }
          await createAdminReport({
            name,
            hazard_type: $('#create-rep-hazard')?.value || 'flood',
            district: $('#create-rep-district')?.value || 'เมืองสมุทรปราการ',
            subdistrict: $('#create-rep-subdistrict')?.value?.trim() || '',
            depth_cm: Number($('#create-rep-depth')?.value ?? 25),
            traffic_status: $('#create-rep-traffic')?.value?.trim() || 'ระมัดระวัง',
            lat: Number($('#create-rep-lat')?.value || 13.5991),
            lng: Number($('#create-rep-lng')?.value || 100.5968),
            cause: $('#create-rep-cause')?.value?.trim() || '',
            source: $('#create-rep-source')?.value?.trim() || 'ศูนย์ปฏิบัติการแอดมิน',
            is_approved: $('#create-rep-approved')?.checked ?? true
          });
          modal.close();
          playApprovalChime();
          toast(`บันทึกจุดรายงาน "${name}" เรียบร้อยแล้ว`, 'success');
          await refreshAllData();
        },
        html: `${icon('check', 14)} บันทึกข้อมูล`
      })
    ],
    width: 640
  });
}

function openEditReportModal(report, preset = null) {
  if (!report) return;
  const { lat: origLat, lng: origLng } = getReportCoordinates(report);
  const d = preset || {
    name: report.name || '',
    hazard_type: report.hazard_type || report.hazardType || 'flood',
    district: report.district || 'เมืองสมุทรปราการ',
    subdistrict: report.subdistrict || '',
    depth_cm: Number(report.depth_cm ?? report.depthCm ?? 20),
    traffic_status: report.traffic_status || report.trafficStatus || 'การจราจรเคลื่อนตัวช้า',
    lat: origLat || 13.5991,
    lng: origLng || 100.5968,
    cause: report.cause || '',
    source: report.source || 'รายงานจากประชาชน',
    is_approved: !!(report.is_approved || report.isApproved),
    is_resolved: !!(report.is_resolved || report.isResolved)
  };

  const formWrap = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ชื่อถนน / จุดเกิดเหตุ'),
        h('input', { type: 'text', id: 'edit-rep-name', class: 'form-input', value: d.name })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ประเภทเหตุการณ์'),
        h('select', { id: 'edit-rep-hazard', class: 'form-select' },
          h('option', { value: 'flood', selected: d.hazard_type === 'flood' }, 'น้ำท่วมขัง'),
          h('option', { value: 'hail', selected: d.hazard_type === 'hail' }, 'ลูกเห็บตก')
        )
      )
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'อำเภอ'),
        h('select', { id: 'edit-rep-district', class: 'form-select' },
          ...DISTRICTS.map(dist => h('option', { value: dist, selected: dist === d.district }, `อ.${dist}`))
        )
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ตำบล'),
        h('input', { type: 'text', id: 'edit-rep-subdistrict', class: 'form-input', value: d.subdistrict })
      )
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ระดับน้ำ (ซม.) — ใส่ 0 หากแห้ง'),
        h('input', { type: 'number', id: 'edit-rep-depth', class: 'form-input', min: 0, max: 200, value: d.depth_cm })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'สภาพการจราจร'),
        h('input', { type: 'text', id: 'edit-rep-traffic', class: 'form-input', value: d.traffic_status })
      )
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ละติจูด'),
        h('input', { type: 'number', step: '0.000001', id: 'edit-rep-lat', class: 'form-input cell-mono', value: d.lat })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ลองจิจูด'),
        h('input', { type: 'number', step: '0.000001', id: 'edit-rep-lng', class: 'form-input cell-mono', value: d.lng })
      )
    ),
    h('div', {},
      h('button', {
        type: 'button',
        class: 'btn btn-secondary btn-sm',
        onclick: () => {
          const snap = {
            name: $('#edit-rep-name')?.value || '',
            hazard_type: $('#edit-rep-hazard')?.value || 'flood',
            district: $('#edit-rep-district')?.value || d.district,
            subdistrict: $('#edit-rep-subdistrict')?.value || '',
            depth_cm: Number($('#edit-rep-depth')?.value ?? d.depth_cm),
            traffic_status: $('#edit-rep-traffic')?.value || '',
            cause: $('#edit-rep-cause')?.value || '',
            source: $('#edit-rep-source')?.value || '',
            is_approved: $('#edit-rep-approved')?.checked ?? false,
            is_resolved: $('#edit-rep-resolved')?.checked ?? false
          };
          startMapCoordinatePicker(({ lat, lng }) => openEditReportModal(report, { ...snap, lat, lng }));
        },
        html: `${icon('pin', 13)} ย้ายพิกัดบนแผนที่ใหม่`
      })
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'สาเหตุ / หมายเหตุ'),
        h('input', { type: 'text', id: 'edit-rep-cause', class: 'form-input', value: d.cause })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'แหล่งที่มา'),
        h('input', { type: 'text', id: 'edit-rep-source', class: 'form-input', value: d.source })
      )
    ),
    h('div', { style: { display: 'flex', gap: '18px', flexWrap: 'wrap' } },
      h('label', { class: 'ann-publish-check' },
        h('input', { type: 'checkbox', id: 'edit-rep-approved', checked: d.is_approved }),
        h('span', {}, 'อนุมัติแสดงผลบนแผนที่หลัก')
      ),
      h('label', { class: 'ann-publish-check' },
        h('input', { type: 'checkbox', id: 'edit-rep-resolved', checked: d.is_resolved }),
        h('span', {}, 'ปิดจุด (น้ำระบายแห้งแล้ว)')
      )
    )
  );

  const modal = openModal({
    title: 'แก้ไขข้อมูลรายงานน้ำท่วม',
    subtitle: `ID: ${report.id}`,
    body: formWrap,
    footer: [
      h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => modal.close() }, 'ยกเลิก'),
      h('button', {
        type: 'button',
        class: 'btn btn-primary',
        onclick: async () => {
          const newDepth = Math.max(0, Math.min(200, Number($('#edit-rep-depth')?.value ?? d.depth_cm)));
          const newResolved = ($('#edit-rep-resolved')?.checked ?? false) || newDepth === 0;
          const newLevel = newDepth > 50 ? 3 : newDepth >= 21 ? 2 : 1;
          await updateReportDetails(report.id, {
            name: $('#edit-rep-name')?.value?.trim() || d.name,
            hazard_type: $('#edit-rep-hazard')?.value || 'flood',
            district: $('#edit-rep-district')?.value || d.district,
            subdistrict: $('#edit-rep-subdistrict')?.value?.trim() || '',
            lat: Number($('#edit-rep-lat')?.value || d.lat),
            lng: Number($('#edit-rep-lng')?.value || d.lng),
            depth_cm: newResolved ? 0 : newDepth,
            depthCm: newResolved ? 0 : newDepth,
            level: newLevel,
            traffic_status: $('#edit-rep-traffic')?.value?.trim() || d.traffic_status,
            cause: $('#edit-rep-cause')?.value?.trim() || '',
            source: $('#edit-rep-source')?.value?.trim() || '',
            is_approved: $('#edit-rep-approved')?.checked ?? false,
            isApproved: $('#edit-rep-approved')?.checked ?? false,
            is_resolved: newResolved,
            isResolved: newResolved
          });
          modal.close();
          playApprovalChime();
          toast('บันทึกการแก้ไขรายงานสำเร็จ', 'success');
          await refreshAllData();
        },
        html: `${icon('check', 14)} บันทึกการแก้ไข`
      })
    ],
    width: 640
  });
}

export function exportReportsCsv() {
  const rows = state.reports || [];
  if (rows.length === 0) { toast('ไม่มีข้อมูลรายงานน้ำท่วมสำหรับส่งออก', 'warning'); return; }
  const headers = ['ID', 'จุดเกิดเหตุ', 'อำเภอ', 'ตำบล', 'ระดับ', 'ความลึก(ซม.)', 'การจราจร', 'อนุมัติ', 'พิกัด', 'เวลา'];
  const csvLines = [headers.join(',')];
  rows.forEach(r => {
    const { lat, lng, isValid } = getReportCoordinates(r);
    csvLines.push([
      csvCell(r.id || ''),
      csvCell(r.name || ''),
      csvCell(r.district || ''),
      csvCell(r.subdistrict || ''),
      r.level || 1,
      r.depth_cm ?? r.depthCm ?? 0,
      csvCell(r.traffic_status || r.trafficStatus || ''),
      (r.is_approved || r.isApproved) ? 'อนุมัติแล้ว' : 'รออนุมัติ',
      `"${isValid ? `${lat.toFixed(5)} ${lng.toFixed(5)}` : '-'}"`,
      `"${dateTime(r.timestamp || r.created_at)}"`
    ].join(','));
  });
  downloadFile('\uFEFF' + csvLines.join('\r\n'), `prakanguard_reports_${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8;');
  toast(`ส่งออกรายงาน ${rows.length} รายการ (CSV) สำเร็จ`, 'success');
}

async function handleApproveSingle(id) {
  const reportItem = state.reports.find(r => r.id === id);
  const ok = await setReportsApproval([id], true);
  if (ok) {
    playApprovalChime();
    showApprovalSuccessDialog({ title: 'อนุมัติรายงานขึ้นแผนที่สำเร็จ', reportName: reportItem?.name || 'จุดน้ำท่วม', district: reportItem?.district || '', count: 1 });
    await refreshAllData();
  }
}

async function handleUnapproveSingle(id) {
  const rep = state.reports.find(r => r.id === id);
  const ok = await confirmDialog({
    title: 'ถอนการอนุมัติรายงาน',
    message: `ต้องการถอนอนุมัติจุด "${rep?.name || 'จุดน้ำท่วม'}" ออกจากแผนที่สาธารณะหรือไม่?`,
    confirmText: 'ยืนยันถอนอนุมัติ',
    tone: 'warning',
    icon: 'alert'
  });
  if (!ok) return;
  await setReportsApproval([id], false);
  playWarningSound();
  toast('ถอนอนุมัติรายงานแล้ว', 'info');
  await refreshAllData();
}

async function handleResolveReportSingle(id) {
  const ok = await confirmDialog({
    title: 'บันทึกว่าน้ำแห้งแล้ว',
    message: 'ยืนยันทำเครื่องหมายจุดนี้ว่า "น้ำระบายแห้งแล้ว" เพื่อปิดการแสดงบนแผนที่สาธารณะหรือไม่?',
    confirmText: 'ยืนยันน้ำแห้ง',
    tone: 'primary',
    icon: 'check'
  });
  if (!ok) return;
  await setReportResolved(id, true);
  playSyncSuccessChime();
  toast('บันทึกปิดจุด (น้ำแห้งแล้ว) สำเร็จ', 'info');
  await refreshAllData();
}

async function handleRestoreDryReportSingle(r) {
  const ok = await confirmDialog({
    title: 'กู้คืนจุดน้ำท่วมขึ้นแผนที่',
    message: `ต้องการกู้คืนจุด "${r.name || ''}" กลับสู่แผนที่สาธารณะหรือไม่?`,
    confirmText: 'กู้คืนขึ้นแผนที่',
    tone: 'primary',
    icon: 'restore'
  });
  if (!ok) return;
  await updateReportDetails(r.id, { is_approved: true, isApproved: true, is_resolved: false, isResolved: false, depth_cm: r.originalDepthCm || 20, depthCm: r.originalDepthCm || 20 });
  playApprovalChime();
  toast('กู้คืนจุดน้ำท่วมสำเร็จ', 'success');
  await refreshAllData();
}

async function handleDeleteReportsSingle(report) {
  const ok = await confirmDialog({
    title: 'ย้ายรายงานไปถังขยะ',
    message: `ต้องการลบรายงาน "${report.name || 'จุดน้ำท่วม'}" หรือไม่? (สามารถกู้คืนได้ในถังขยะ)`,
    confirmText: 'ย้ายไปถังขยะ',
    tone: 'danger',
    icon: 'trash'
  });
  if (!ok) return;
  playWarningSound();
  await deleteToTrash('report', [report.id], currentAdmin()?.label || 'Admin');
  toast('ย้ายรายงานไปถังขยะแล้ว', 'success');
  await refreshAllData();
}

async function handleApproveSelected() {
  const ids = Array.from(state.selectedReports);
  if (!ids.length) return;
  const ok = await setReportsApproval(ids, true);
  if (ok) {
    playApprovalChime();
    showApprovalSuccessDialog({ title: 'อนุมัติกลุ่มสำเร็จ', count: ok });
    state.selectedReports.clear();
    await refreshAllData();
  }
}

async function handleResolveReportsSelected() {
  const ids = Array.from(state.selectedReports);
  if (!ids.length) return;
  for (const id of ids) await setReportResolved(id, true);
  playSyncSuccessChime();
  toast(`บันทึกน้ำแห้งแล้ว ${ids.length} รายการ`, 'info');
  state.selectedReports.clear();
  await refreshAllData();
}

async function handleDeleteReportsSelected() {
  const ids = Array.from(state.selectedReports);
  if (!ids.length) return;
  const ok = await confirmDialog({
    title: `ลบรายงาน ${ids.length} รายการ`,
    message: `ต้องการย้ายรายงานที่เลือกทั้งหมด ${ids.length} รายการเข้าถังขยะหรือไม่?`,
    confirmText: `ลบ ${ids.length} รายการ`,
    tone: 'danger',
    icon: 'trash'
  });
  if (!ok) return;
  await deleteToTrash('report', ids, currentAdmin()?.label || 'Admin');
  playWarningSound();
  toast(`ย้ายเข้าถังขยะ ${ids.length} รายการสำเร็จ`, 'success');
  state.selectedReports.clear();
  await refreshAllData();
}

function showPhotoModal(photoUrl, title = 'รูปภาพประกอบ') {
  openModal({
    title,
    body: h('div', { style: { textAlign: 'center' } },
      h('img', { src: photoUrl, alt: title, style: { maxWidth: '100%', maxHeight: '68vh', borderRadius: '12px', objectFit: 'contain' } })
    ),
    width: 680
  });
}

/* =================================================== 5. STATIONS FULL CRUD */
function getFilteredStations() {
  let list = [...(state.officialPoints || [])];
  if (state.stationsDistrict !== 'all') list = list.filter(p => (p.district || '').includes(state.stationsDistrict));
  if (state.stationsStatus !== 'all') {
    if (state.stationsStatus === 'dry') list = list.filter(p => p.autoRemovedBecauseDry || p.isResolved || p.isActive === false || Number(p.depthCm || 0) <= 0);
    else if (state.stationsStatus === 'critical') list = list.filter(p => !p.isResolved && p.isActive !== false && (Number(p.level) === 3 || Number(p.depthCm || 0) > 50));
    else if (state.stationsStatus === 'active') list = list.filter(p => !p.autoRemovedBecauseDry && !p.isResolved && p.isActive !== false && Number(p.depthCm || 0) > 0);
  }
  if (state.stationsSearch) {
    const q = state.stationsSearch.toLowerCase();
    list = list.filter(p =>
      (p.name || '').toLowerCase().includes(q) ||
      (p.district || '').toLowerCase().includes(q) ||
      (p.subdistrict || '').toLowerCase().includes(q) ||
      (p.cause || '').toLowerCase().includes(q)
    );
  }
  return list;
}

function renderStations() {
  const all = state.officialPoints || [];
  const dryCnt = all.filter(p => p.autoRemovedBecauseDry || p.isResolved || p.isActive === false || Number(p.depthCm ?? 0) <= 0).length;
  const activeCnt = all.filter(p => !p.autoRemovedBecauseDry && !p.isResolved && p.isActive !== false && Number(p.depthCm ?? 0) > 0).length;
  const critCnt = all.filter(p => !p.isResolved && p.isActive !== false && Number(p.depthCm ?? 0) > 50).length;

  const setTxt = (sel, val) => { const el = $(sel); if (el) el.textContent = nf(val); };
  setTxt('#st-stat-total', all.length);
  setTxt('#st-stat-active', activeCnt);
  setTxt('#st-stat-critical', critCnt);
  setTxt('#st-stat-dry', dryCnt);

  const tbody = $('#stations-tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  const list = getFilteredStations();
  const countEl = $('#stations-count-total');
  if (countEl) countEl.textContent = list.length;

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted" style="padding: 36px;">ไม่พบสถานีตรวจวัดตามเงื่อนไขที่เลือก</td></tr>`;
    updateStationsSelectionUI(list);
    return;
  }

  list.forEach((p, idx) => {
    const depthNum = Number(p.depthCm ?? 0);
    const isDry = p.autoRemovedBecauseDry === true || p.isResolved === true || p.isActive === false || depthNum <= 0;
    const lv = isDry ? { label: 'ปกติ', tone: 'neutral' } : levelInfo(p);
    const stationCode = `SPK-ST-${String(idx + 1).padStart(2, '0')}`;
    const subClean = p.subdistrict ? String(p.subdistrict).replace(/^ต\./, '') : '';
    const isChecked = state.selectedStations.has(p.id);

    tbody.appendChild(h('tr', {},
      h('td', {}, h('input', {
        type: 'checkbox',
        checked: isChecked,
        onchange: e => {
          if (e.target.checked) state.selectedStations.add(p.id);
          else state.selectedStations.delete(p.id);
          updateStationsSelectionUI(list);
        }
      })),
      h('td', { class: 'cell-mono', style: { fontWeight: 500 } }, stationCode),
      h('td', {},
        h('div', { style: { fontWeight: 500, color: 'var(--text-main)' } }, p.name || 'สถานีตรวจวัด'),
        h('div', { class: 'text-muted', style: { fontSize: '11px', marginTop: '2px' } }, p.cause || p.source || 'สถานีโทรมาตร 24 ชม.')
      ),
      h('td', {},
        h('div', {}, h('span', { class: 'badge badge-neutral' }, `อ.${p.district || 'เมืองสมุทรปราการ'}`), subClean ? h('span', { class: 'text-muted', style: { fontSize: '11px', marginLeft: '5px' } }, `ต.${subClean}`) : null),
        (p.lat && p.lng) ? h('div', { class: 'report-coord-tag', style: { marginTop: '4px' }, onclick: () => { switchTab('reports'); setTimeout(() => window.__pgFlyToReport?.(`official_${p.id}`), 150); }, html: `${icon('pin', 11)} ${Number(p.lat).toFixed(4)}, ${Number(p.lng).toFixed(4)}` }) : null
      ),
      h('td', {}, isDry ? h('span', { class: 'badge badge-ok' }, '0 ซม. (แห้งปกติ)') : h('span', { class: `badge badge-${lv.tone}` }, `${depthNum} ซม. (${lv.label})`)),
      h('td', {},
        h('div', { style: { fontSize: '12px' } }, p.trafficStatus || 'สัญจรคล่องตัว'),
        h('div', { class: 'text-muted', style: { fontSize: '11px' } }, p.statusLabel || (isDry ? 'ระบายน้ำปกติ' : 'เฝ้าระวัง'))
      ),
      h('td', {}, isDry ? h('span', { class: 'badge badge-neutral' }, 'ซ่อนหมุด (แห้ง)') : h('span', { class: 'badge badge-primary' }, 'แสดงบนแผนที่')),
      h('td', { style: { textAlign: 'right' } },
        h('div', { style: { display: 'flex', gap: '5px', justifyContent: 'flex-end', flexWrap: 'wrap' } },
          h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => openEditStationModal(p), html: `${icon('edit', 12)} แก้ไข` }),
          h('button', { type: 'button', class: `btn btn-sm ${isDry ? 'btn-success' : 'btn-secondary'}`, onclick: () => toggleStationDryState(p, !isDry), html: isDry ? 'เฝ้าระวัง' : 'น้ำแห้ง' }),
          h('button', { type: 'button', class: 'btn btn-danger btn-sm', title: 'ลบสถานี', onclick: () => handleDeleteStationsSingle(p), html: icon('trash', 12) })
        )
      )
    ));
  });
  updateStationsSelectionUI(list);
}

function updateStationsSelectionUI(filteredList = getFilteredStations()) {
  const count = state.selectedStations.size;
  const bar = $('#stations-batch-actions');
  const countLabel = $('#stations-selected-count');
  if (bar && countLabel) {
    bar.style.display = count > 0 ? 'flex' : 'none';
    if (count > 0) countLabel.textContent = `เลือกแล้ว ${count} สถานี`;
  }
  const thCheck = $('#th-stations-select-all');
  if (thCheck) {
    const selCount = filteredList.filter(s => state.selectedStations.has(s.id)).length;
    thCheck.checked = filteredList.length > 0 && selCount === filteredList.length;
    thCheck.indeterminate = selCount > 0 && selCount < filteredList.length;
  }
}

function openCreateStationModal(preset = null) {
  const d = preset || { name: '', district: 'เมืองสมุทรปราการ', subdistrict: '', depthCm: 15, lat: 13.5991, lng: 100.5968, trafficStatus: 'สัญจรได้แต่ชะลอตัว', statusLabel: 'เฝ้าระวังน้ำขัง (สถานีใหม่)', cause: '', officialGuidance: '', phone: '1784' };
  const bodyEl = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    h('div', { class: 'form-group', style: { marginBottom: 0 } },
      h('label', { class: 'form-label' }, 'ชื่อสถานีตรวจวัด / จุดเฝ้าระวัง *'),
      h('input', { type: 'text', id: 'new-st-name', class: 'form-input', value: d.name, placeholder: 'เช่น สถานีสูบน้ำคลองด่าน / แยกคลองขุด' })
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'อำเภอ *'),
        h('select', { id: 'new-st-district', class: 'form-select' }, ...DISTRICTS.map(dist => h('option', { value: dist, selected: dist === d.district }, `อ.${dist}`)))
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ตำบล'),
        h('input', { type: 'text', id: 'new-st-subdistrict', class: 'form-input', value: d.subdistrict, placeholder: 'เช่น ต.ปากน้ำ' })
      )
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ความลึกเริ่มต้น (ซม.) — ใส่ 0 หากแห้ง'),
        h('input', { type: 'number', id: 'new-st-depth', class: 'form-input', min: 0, max: 200, value: d.depthCm })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'เบอร์ประสานงาน / หน่วยงาน'),
        h('input', { type: 'text', id: 'new-st-phone', class: 'form-input', value: d.phone })
      )
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ละติจูด'),
        h('input', { type: 'number', step: '0.000001', id: 'new-st-lat', class: 'form-input cell-mono', value: d.lat })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ลองจิจูด'),
        h('input', { type: 'number', step: '0.000001', id: 'new-st-lng', class: 'form-input cell-mono', value: d.lng })
      )
    ),
    h('div', {},
      h('button', {
        type: 'button',
        class: 'btn btn-secondary btn-sm',
        onclick: () => {
          const snap = {
            name: $('#new-st-name')?.value || '',
            district: $('#new-st-district')?.value || d.district,
            subdistrict: $('#new-st-subdistrict')?.value || '',
            depthCm: Number($('#new-st-depth')?.value ?? d.depthCm),
            phone: $('#new-st-phone')?.value || '',
            trafficStatus: $('#new-st-traffic')?.value || '',
            statusLabel: $('#new-st-label')?.value || '',
            cause: $('#new-st-cause')?.value || ''
          };
          startMapCoordinatePicker(({ lat, lng }) => openCreateStationModal({ ...snap, lat, lng }));
        },
        html: `${icon('pin', 13)} จิ้มเลือกพิกัดบนแผนที่`
      })
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'สภาพการจราจร'),
        h('input', { type: 'text', id: 'new-st-traffic', class: 'form-input', value: d.trafficStatus })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ข้อความสถานะ'),
        h('input', { type: 'text', id: 'new-st-label', class: 'form-input', value: d.statusLabel })
      )
    ),
    h('div', { class: 'form-group', style: { marginBottom: 0 } },
      h('label', { class: 'form-label' }, 'สาเหตุ / คำแนะนำเส้นทาง'),
      h('input', { type: 'text', id: 'new-st-cause', class: 'form-input', value: d.cause })
    )
  );

  const modal = openModal({
    title: 'เพิ่มสถานีตรวจวัดหลักใหม่',
    subtitle: 'สถานีที่เพิ่มจะปรากฏในระบบเฝ้าระวังและแผนที่หลักทันที',
    body: bodyEl,
    footer: [
      h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => modal.close() }, 'ยกเลิก'),
      h('button', {
        type: 'button',
        class: 'btn btn-primary',
        onclick: async () => {
          const name = $('#new-st-name')?.value?.trim();
          if (!name) { toast('กรุณาระบุชื่อสถานี', 'warning'); return; }
          const { points } = await createOfficialStation({
            name,
            district: $('#new-st-district')?.value || 'เมืองสมุทรปราการ',
            subdistrict: $('#new-st-subdistrict')?.value?.trim() || '',
            depthCm: Number($('#new-st-depth')?.value ?? 0),
            phone: $('#new-st-phone')?.value?.trim() || '1784',
            lat: Number($('#new-st-lat')?.value || 13.5991),
            lng: Number($('#new-st-lng')?.value || 100.5968),
            trafficStatus: $('#new-st-traffic')?.value?.trim() || '',
            statusLabel: $('#new-st-label')?.value?.trim() || '',
            cause: $('#new-st-cause')?.value?.trim() || ''
          });
          state.officialPoints = points;
          modal.close();
          playApprovalChime();
          toast(`เพิ่มสถานี "${name}" สำเร็จ`, 'success');
          updateNavBadges();
          renderStations();
        },
        html: `${icon('check', 14)} บันทึกสถานีใหม่`
      })
    ],
    width: 640
  });
}

function openEditStationModal(point, preset = null) {
  if (!point) return;
  const d = preset || {
    name: point.name || '',
    district: point.district || 'เมืองสมุทรปราการ',
    subdistrict: String(point.subdistrict || '').replace(/^ต\./, ''),
    depthCm: Number(point.depthCm ?? 0),
    waterTrend: point.waterTrend || (Number(point.depthCm ?? 0) <= 0 ? 'dry' : 'stable'),
    trafficStatus: point.trafficStatus || 'สัญจรได้ปกติ',
    statusLabel: point.statusLabel || 'เฝ้าระวังน้ำขัง',
    cause: point.cause || '',
    officialGuidance: point.officialGuidance || '',
    phone: point.phone || '',
    lat: Number(point.lat || 13.5991),
    lng: Number(point.lng || 100.5968)
  };

  const bodyEl = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    h('div', { class: 'form-group', style: { marginBottom: 0 } },
      h('label', { class: 'form-label' }, 'ชื่อสถานีตรวจวัดหลัก'),
      h('input', { type: 'text', id: 'edit-st-name', class: 'form-input', value: d.name })
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'อำเภอ'),
        h('select', { id: 'edit-st-district', class: 'form-select' }, ...DISTRICTS.map(dist => h('option', { value: dist, selected: dist === d.district }, `อ.${dist}`)))
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ตำบล'),
        h('input', { type: 'text', id: 'edit-st-subdistrict', class: 'form-input', value: d.subdistrict })
      )
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ระดับน้ำปัจจุบัน (ซม.) — ใส่ 0 หากแห้ง'),
        h('input', { type: 'number', id: 'edit-st-depth', class: 'form-input', min: 0, max: 200, value: d.depthCm })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'แนวโน้มระดับน้ำ'),
        h('select', { id: 'edit-st-trend', class: 'form-select' },
          h('option', { value: 'rising', selected: d.waterTrend === 'rising' }, 'น้ำเพิ่มสูงขึ้น'),
          h('option', { value: 'stable', selected: d.waterTrend === 'stable' }, 'ระดับน้ำทรงตัว'),
          h('option', { value: 'falling', selected: d.waterTrend === 'falling' }, 'น้ำกำลังลด'),
          h('option', { value: 'dry', selected: d.waterTrend === 'dry' }, 'ระบายแห้งปกติ')
        )
      )
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ละติจูด'),
        h('input', { type: 'number', step: '0.000001', id: 'edit-st-lat', class: 'form-input cell-mono', value: d.lat })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ลองจิจูด'),
        h('input', { type: 'number', step: '0.000001', id: 'edit-st-lng', class: 'form-input cell-mono', value: d.lng })
      )
    ),
    h('div', {},
      h('button', {
        type: 'button',
        class: 'btn btn-secondary btn-sm',
        onclick: () => {
          const snap = {
            name: $('#edit-st-name')?.value || '',
            district: $('#edit-st-district')?.value || d.district,
            subdistrict: $('#edit-st-subdistrict')?.value || '',
            depthCm: Number($('#edit-st-depth')?.value ?? d.depthCm),
            waterTrend: $('#edit-st-trend')?.value || 'stable',
            trafficStatus: $('#edit-st-traffic')?.value || '',
            statusLabel: $('#edit-st-label')?.value || '',
            cause: $('#edit-st-cause')?.value || '',
            officialGuidance: $('#edit-st-guidance')?.value || '',
            phone: $('#edit-st-phone')?.value || ''
          };
          startMapCoordinatePicker(({ lat, lng }) => openEditStationModal(point, { ...snap, lat, lng }));
        },
        html: `${icon('pin', 13)} ย้ายตำแหน่งสถานีบนแผนที่`
      })
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'สภาพการจราจร'),
        h('input', { type: 'text', id: 'edit-st-traffic', class: 'form-input', value: d.trafficStatus })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ข้อความสถานะ'),
        h('input', { type: 'text', id: 'edit-st-label', class: 'form-input', value: d.statusLabel })
      )
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'สาเหตุ / ข้อมูลจุดเสี่ยง'),
        h('input', { type: 'text', id: 'edit-st-cause', class: 'form-input', value: d.cause })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'เบอร์ติดต่อ / หน่วยงาน'),
        h('input', { type: 'text', id: 'edit-st-phone', class: 'form-input', value: d.phone })
      )
    ),
    h('div', { class: 'form-group', style: { marginBottom: 0 } },
      h('label', { class: 'form-label' }, 'คำแนะนำเส้นทาง'),
      h('input', { type: 'text', id: 'edit-st-guidance', class: 'form-input', value: d.officialGuidance })
    )
  );

  const modal = openModal({
    title: `แก้ไขสถานี: ${point.name}`,
    subtitle: `ID: ${point.id} · อ.${point.district || ''}`,
    body: bodyEl,
    footer: [
      h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => modal.close() }, 'ยกเลิก'),
      h('button', {
        type: 'button',
        class: 'btn btn-primary',
        onclick: async () => {
          const newDepth = Math.max(0, Math.min(200, Number($('#edit-st-depth')?.value ?? d.depthCm)));
          const isDry = newDepth <= 0;
          const updated = await updateOfficialStation(point.id, {
            name: $('#edit-st-name')?.value?.trim() || d.name,
            district: $('#edit-st-district')?.value || d.district,
            subdistrict: $('#edit-st-subdistrict')?.value?.trim() || '',
            lat: Number($('#edit-st-lat')?.value || d.lat),
            lng: Number($('#edit-st-lng')?.value || d.lng),
            depthCm: newDepth,
            waterTrend: isDry ? 'dry' : ($('#edit-st-trend')?.value || 'stable'),
            trafficStatus: $('#edit-st-traffic')?.value?.trim() || d.trafficStatus,
            statusLabel: isDry ? 'พื้นผิวจราจรแห้งปกติ (ปรับโดยแอดมิน)' : ($('#edit-st-label')?.value?.trim() || d.statusLabel),
            cause: $('#edit-st-cause')?.value?.trim() || d.cause,
            officialGuidance: $('#edit-st-guidance')?.value?.trim() || d.officialGuidance,
            phone: $('#edit-st-phone')?.value?.trim() || d.phone,
            isResolved: isDry
          });
          state.officialPoints = updated;
          modal.close();
          playApprovalChime();
          toast(`อัปเดตสถานี "${$('#edit-st-name')?.value?.trim() || point.name}" (${newDepth} ซม.) สำเร็จ`, 'success');
          renderStations();
          if (state.currentTab === 'overview') renderOverview();
        },
        html: `${icon('check', 14)} บันทึกข้อมูลสถานี`
      })
    ],
    width: 640
  });
}

async function toggleStationDryState(point, markAsDry) {
  const updated = await updateOfficialStation(point.id, markAsDry
    ? { originalDepthCm: point.depthCm > 0 ? point.depthCm : 15, depthCm: 0, isResolved: true, waterTrend: 'dry', statusLabel: 'พื้นผิวจราจรแห้งปกติ (ปิดจุดโดยแอดมิน)' }
    : { depthCm: point.originalDepthCm || 15, isResolved: false, waterTrend: 'stable', statusLabel: 'เฝ้าระวังน้ำขัง (กู้คืนโดยแอดมิน)' }
  );
  state.officialPoints = updated;
  playSyncSuccessChime();
  toast(markAsDry ? `ตั้งค่าสถานี "${point.name}" เป็นน้ำแห้งแล้ว` : `เปิดเฝ้าระวังสถานี "${point.name}" แล้ว`, 'success');
  renderStations();
}

async function handleDeleteStationsSingle(point) {
  const ok = await confirmDialog({
    title: 'ย้ายสถานีไปถังขยะ',
    message: `ต้องการลบสถานี "${point.name}" ออกจากแผนที่และรายการหลักหรือไม่? (กู้คืนได้ในถังขยะ)`,
    confirmText: 'ลบสถานี',
    tone: 'danger',
    icon: 'trash'
  });
  if (!ok) return;
  const { points } = await deleteOfficialStations([point.id], currentAdmin()?.label || 'Admin');
  state.officialPoints = points;
  playWarningSound();
  toast(`ย้ายสถานี "${point.name}" เข้าถังขยะแล้ว`, 'success');
  await refreshAllData();
}

async function handleBatchStationsAction(mode) {
  const ids = Array.from(state.selectedStations);
  if (!ids.length) return;
  if (mode === 'delete') {
    const ok = await confirmDialog({ title: `ลบ ${ids.length} สถานี`, message: `ต้องการย้ายสถานีที่เลือก ${ids.length} จุดเข้าถังขยะหรือไม่?`, confirmText: `ลบ ${ids.length} สถานี`, tone: 'danger', icon: 'trash' });
    if (!ok) return;
    const { points } = await deleteOfficialStations(ids, currentAdmin()?.label || 'Admin');
    state.officialPoints = points;
    playWarningSound();
    toast(`ย้ายสถานีเข้าถังขยะ ${ids.length} แห่งสำเร็จ`, 'success');
  } else {
    const isDry = mode === 'dry';
    for (const id of ids) {
      await updateOfficialStation(id, isDry
        ? { depthCm: 0, isResolved: true, waterTrend: 'dry', statusLabel: 'แห้งปกติ (ปรับกลุ่มโดยแอดมิน)' }
        : { depthCm: 15, isResolved: false, waterTrend: 'stable', statusLabel: 'เฝ้าระวังน้ำขัง (เปิดกลุ่มโดยแอดมิน)' }
      );
    }
    state.officialPoints = await fetchOfficialPoints();
    playSyncSuccessChime();
    toast(isDry ? `ตั้งค่าน้ำแห้ง ${ids.length} สถานีแล้ว` : `เปิดเฝ้าระวัง ${ids.length} สถานีแล้ว`, 'success');
  }
  state.selectedStations.clear();
  await refreshAllData();
}

async function resetAllStationsToDefault() {
  const ok = await confirmDialog({
    title: 'รีเซ็ตสถานีตรวจวัดกลับสู่ค่าเริ่มต้น',
    message: 'ต้องการคืนค่าระดับน้ำ ชื่อ และพิกัดสถานีทั้งหมดกลับเป็นค่าฐานข้อมูลเริ่มต้นหรือไม่?',
    confirmText: 'ยืนยันรีเซ็ต',
    tone: 'warning',
    icon: 'restore'
  });
  if (!ok) return;
  state.officialPoints = await resetOfficialStationsToDefault();
  playSyncSuccessChime();
  toast('รีเซ็ตสถานีทั้งหมดกลับสู่ค่าเริ่มต้นสำเร็จ', 'success');
  await refreshAllData();
}

export function exportStationsCsv() {
  const rows = state.officialPoints || [];
  if (!rows.length) { toast('ไม่มีข้อมูลสถานีสำหรับส่งออก', 'warning'); return; }
  const headers = ['ID', 'ชื่อสถานี', 'อำเภอ', 'ตำบล', 'ความลึก(ซม.)', 'ระดับ', 'สภาพจราจร', 'Lat', 'Lng'];
  const csvLines = [headers.join(',')];
  rows.forEach(p => {
    csvLines.push([
      p.id || '',
      csvCell(p.name || ''),
      csvCell(p.district || ''),
      csvCell(p.subdistrict || ''),
      Number(p.depthCm ?? 0),
      Number(p.level ?? 0),
      csvCell(p.trafficStatus || ''),
      p.lat || '', p.lng || ''
    ].join(','));
  });
  downloadFile('\uFEFF' + csvLines.join('\r\n'), `prakanguard_stations_${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8;');
  toast(`ส่งออกข้อมูลสถานี ${rows.length} แห่ง (CSV) สำเร็จ`, 'success');
}

if (typeof window !== 'undefined') {
  window.__pgOpenCreateReportModal = () => openCreateAdminReportModal();
  window.__pgExportReportsCsv = exportReportsCsv;
  window.__pgExportStationsCsv = exportStationsCsv;
}

/* =================================================== 6. FEEDBACK CRUD */
function getFilteredFeedback() {
  let list = [...state.feedback];
  if (state.feedbackStatus === 'unread') list = list.filter(f => !f.isRead && !f.is_read);
  else if (state.feedbackStatus === 'read') list = list.filter(f => !!(f.isRead || f.is_read));
  if (state.feedbackCategory !== 'all') list = list.filter(f => (f.category || 'suggestion') === state.feedbackCategory);
  if (state.feedbackSearch) {
    const q = state.feedbackSearch.toLowerCase();
    list = list.filter(f =>
      (f.message || '').toLowerCase().includes(q) ||
      (f.senderName || f.sender_name || '').toLowerCase().includes(q) ||
      (f.contact || '').toLowerCase().includes(q)
    );
  }
  return list;
}

function renderFeedback() {
  const all = state.feedback || [];
  const unread = all.filter(f => !f.isRead && !f.is_read).length;
  const read = all.length - unread;
  const avg = all.length ? (all.reduce((sum, f) => sum + Number(f.rating || 5), 0) / all.length).toFixed(1) : '—';
  const setTxt = (sel, val) => { const el = $(sel); if (el) el.textContent = val; };
  setTxt('#fb-stat-total', nf(all.length));
  setTxt('#fb-stat-unread', nf(unread));
  setTxt('#fb-stat-read', nf(read));
  setTxt('#fb-stat-avg-rating', avg);

  const tbody = $('#feedback-tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  const list = getFilteredFeedback();
  setTxt('#feedback-count-total', list.length);

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted" style="padding: 36px;">ไม่พบข้อเสนอแนะตามเงื่อนไขที่เลือก</td></tr>`;
    updateFeedbackSelectionUI(list);
    return;
  }

  list.forEach(f => {
    const isChecked = state.selectedFeedback.has(f.id);
    const isRead = !!(f.isRead || f.is_read);
    const ratingNum = Number(f.rating || 5);
    const catLabel = f.categoryLabel || f.category_label || 'ข้อเสนอแนะ';
    const note = f.adminNote || f.admin_note || '';

    tbody.appendChild(h('tr', {},
      h('td', {}, h('input', {
        type: 'checkbox',
        checked: isChecked,
        onchange: e => {
          if (e.target.checked) state.selectedFeedback.add(f.id);
          else state.selectedFeedback.delete(f.id);
          updateFeedbackSelectionUI(list);
        }
      })),
      h('td', {},
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' } },
          h('span', { class: `badge ${isRead ? 'badge-ok' : 'badge-warn'}` }, isRead ? 'รับทราบแล้ว' : 'รอตรวจสอบ'),
          h('span', { class: 'badge badge-neutral', style: { fontSize: '10px' } }, catLabel)
        )
      ),
      h('td', { style: { maxWidth: '320px' } },
        h('div', { style: { fontWeight: isRead ? 400 : 500, color: 'var(--text-main)' } }, f.message),
        note ? h('div', { style: { fontSize: '11px', marginTop: '3px', color: 'var(--primary-text)' } }, `บันทึกเจ้าหน้าที่: ${note}`) : null
      ),
      h('td', {}, f.senderName || f.sender_name || 'ประชาชนทั่วไป'),
      h('td', {}, f.contact || '—'),
      h('td', {}, h('span', { class: `badge ${ratingNum >= 4 ? 'badge-ok' : ratingNum === 3 ? 'badge-warn' : 'badge-danger'}` }, `${ratingNum} / 5`)),
      h('td', { class: 'cell-mono' }, dateTime(f.timestamp || f.created_at)),
      h('td', { style: { textAlign: 'right' } },
        h('div', { style: { display: 'flex', gap: '5px', justifyContent: 'flex-end', flexWrap: 'wrap' } },
          h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => showFeedbackModal(f), html: `${icon('edit', 12)} ตรวจสอบ/แก้ไข` }),
          !isRead ? h('button', { type: 'button', class: 'btn btn-success btn-sm', onclick: () => handleMarkFeedbackReadSingle(f, true), html: `${icon('check', 12)} รับทราบ` }) : null,
          h('button', { type: 'button', class: 'btn btn-danger btn-sm', onclick: () => handleDeleteFeedbackSingle(f), html: icon('trash', 12) })
        )
      )
    ));
  });
  updateFeedbackSelectionUI(list);
}

function updateFeedbackSelectionUI(filteredList = getFilteredFeedback()) {
  const count = state.selectedFeedback.size;
  const bar = $('#feedback-batch-actions');
  const countLabel = $('#feedback-selected-count');
  if (bar && countLabel) {
    bar.style.display = count > 0 ? 'flex' : 'none';
    if (count > 0) countLabel.textContent = `เลือกแล้ว ${count} รายการ`;
  }
  const thCheck = $('#th-feedback-select-all');
  if (thCheck) {
    const selCount = filteredList.filter(f => state.selectedFeedback.has(f.id)).length;
    thCheck.checked = filteredList.length > 0 && selCount === filteredList.length;
    thCheck.indeterminate = selCount > 0 && selCount < filteredList.length;
  }
}

function openCreateFeedbackModal() {
  const bodyEl = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'หมวดหมู่'),
        h('select', { id: 'new-fb-cat', class: 'form-select' },
          h('option', { value: 'suggestion' }, 'ข้อเสนอแนะระบบ'),
          h('option', { value: 'issue' }, 'แจ้งปัญหาการใช้งาน'),
          h('option', { value: 'urgent_help' }, 'ขอความช่วยเหลือ'),
          h('option', { value: 'data_error' }, 'ข้อมูลคลาดเคลื่อน'),
          h('option', { value: 'compliment' }, 'ประเมินความพึงพอใจ'),
          h('option', { value: 'other' }, 'เรื่องอื่นๆ')
        )
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'คะแนน (1-5)'),
        h('input', { type: 'number', id: 'new-fb-rating', class: 'form-input', min: 1, max: 5, value: 5 })
      )
    ),
    h('div', { class: 'grid-2', style: { marginBottom: 0 } },
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ผู้แจ้ง / หน่วยงาน'),
        h('input', { type: 'text', id: 'new-fb-sender', class: 'form-input', value: 'ศูนย์รับแจ้งเหตุ 1784' })
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ช่องทางติดต่อ'),
        h('input', { type: 'text', id: 'new-fb-contact', class: 'form-input', placeholder: 'โทร / LINE / อีเมล' })
      )
    ),
    h('div', { class: 'form-group', style: { marginBottom: 0 } },
      h('label', { class: 'form-label' }, 'ข้อความ / รายละเอียดเรื่อง *'),
      h('textarea', { id: 'new-fb-msg', class: 'form-textarea', placeholder: 'ระบุข้อความที่รับแจ้งจากประชาชน...' })
    ),
    h('div', { class: 'form-group', style: { marginBottom: 0 } },
      h('label', { class: 'form-label' }, 'บันทึกการดำเนินการของเจ้าหน้าที่'),
      h('input', { type: 'text', id: 'new-fb-note', class: 'form-input', placeholder: 'ระบุผลการตรวจสอบ...' })
    )
  );

  const modal = openModal({
    title: 'เพิ่มบันทึกเรื่องรับแจ้ง / ข้อเสนอแนะ',
    subtitle: 'บันทึกเรื่องร้องเรียนที่ได้รับจากช่องทางโทรศัพท์หรือวิทยุเข้าสู่ระบบกลาง',
    body: bodyEl,
    footer: [
      h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => modal.close() }, 'ยกเลิก'),
      h('button', {
        type: 'button',
        class: 'btn btn-primary',
        onclick: async () => {
          const msg = $('#new-fb-msg')?.value?.trim();
          if (!msg) { toast('กรุณากรอกข้อความเรื่องรับแจ้ง', 'warning'); return; }
          const sel = $('#new-fb-cat');
          await createFeedbackEntry({
            category: sel?.value || 'suggestion',
            categoryLabel: sel?.options[sel.selectedIndex]?.text || 'ข้อเสนอแนะระบบ',
            rating: Number($('#new-fb-rating')?.value || 5),
            senderName: $('#new-fb-sender')?.value?.trim() || 'เจ้าหน้าที่ศูนย์ปฏิบัติการ',
            contact: $('#new-fb-contact')?.value?.trim() || '-',
            message: msg,
            adminNote: $('#new-fb-note')?.value?.trim() || '',
            isRead: true
          });
          modal.close();
          playApprovalChime();
          toast('บันทึกเรื่องรับแจ้งสำเร็จ', 'success');
          await refreshAllData();
        },
        html: `${icon('check', 14)} บันทึกข้อมูล`
      })
    ],
    width: 600
  });
}

function showFeedbackModal(f) {
  const modal = openModal({
    title: 'ตรวจสอบและแก้ไขข้อมูลข้อเสนอแนะ',
    subtitle: `ID: ${f.id} · ${dateTime(f.timestamp || f.created_at)}`,
    body: h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
      h('div', { class: 'grid-2', style: { marginBottom: 0 } },
        h('div', { class: 'form-group', style: { marginBottom: 0 } },
          h('label', { class: 'form-label' }, 'หมวดหมู่'),
          h('select', { id: 'fb-edit-cat', class: 'form-select' },
            ...[
              ['suggestion', 'ข้อเสนอแนะระบบ'], ['issue', 'แจ้งปัญหาการใช้งาน'], ['bug', 'แจ้งปัญหาระบบ'],
              ['urgent_help', 'ขอความช่วยเหลือ'], ['feature', 'เสนอแนะฟีเจอร์'],
              ['data_error', 'ข้อมูลคลาดเคลื่อน'], ['compliment', 'ประเมินความพึงพอใจ'], ['other', 'เรื่องอื่นๆ']
            ].map(([val, lbl]) => h('option', { value: val, selected: f.category === val }, lbl))
          )
        ),
        h('div', { class: 'form-group', style: { marginBottom: 0 } },
          h('label', { class: 'form-label' }, 'คะแนน (1-5)'),
          h('input', { type: 'number', id: 'fb-edit-rating', class: 'form-input', min: 1, max: 5, value: Number(f.rating || 5) })
        )
      ),
      h('div', { class: 'grid-2', style: { marginBottom: 0 } },
        h('div', { class: 'form-group', style: { marginBottom: 0 } },
          h('label', { class: 'form-label' }, 'ผู้แจ้ง'),
          h('input', { type: 'text', id: 'fb-edit-sender', class: 'form-input', value: f.senderName || f.sender_name || 'ประชาชนทั่วไป' })
        ),
        h('div', { class: 'form-group', style: { marginBottom: 0 } },
          h('label', { class: 'form-label' }, 'ช่องทางติดต่อ'),
          h('input', { type: 'text', id: 'fb-edit-contact', class: 'form-input', value: f.contact || '-' })
        )
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'ข้อความ'),
        h('textarea', { id: 'fb-edit-message', class: 'form-textarea' }, f.message || '')
      ),
      h('div', { class: 'form-group', style: { marginBottom: 0 } },
        h('label', { class: 'form-label' }, 'บันทึกการตรวจสอบของเจ้าหน้าที่'),
        h('input', { type: 'text', id: 'fb-edit-note', class: 'form-input', value: f.adminNote || f.admin_note || '', placeholder: 'ระบุผลการแก้ไขหรือการประสานงานต่อ...' })
      ),
      h('label', { class: 'ann-publish-check' },
        h('input', { type: 'checkbox', id: 'fb-edit-read', checked: !!(f.isRead || f.is_read) }),
        h('span', {}, 'ทำเครื่องหมายว่ารับทราบและดำเนินการแล้ว')
      )
    ),
    footer: [
      h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => modal.close() }, 'ปิด'),
      h('button', {
        type: 'button',
        class: 'btn btn-primary',
        onclick: async () => {
          const sel = $('#fb-edit-cat');
          await updateFeedbackEntry(f.id, {
            category: sel?.value || f.category,
            categoryLabel: sel?.options[sel.selectedIndex]?.text || f.categoryLabel,
            rating: Number($('#fb-edit-rating')?.value || f.rating || 5),
            senderName: $('#fb-edit-sender')?.value?.trim() || 'ประชาชนทั่วไป',
            contact: $('#fb-edit-contact')?.value?.trim() || '-',
            message: $('#fb-edit-message')?.value?.trim() || f.message,
            adminNote: $('#fb-edit-note')?.value?.trim() ?? '',
            isRead: $('#fb-edit-read')?.checked ?? true
          });
          modal.close();
          playApprovalChime();
          toast('บันทึกการแก้ไขข้อเสนอแนะสำเร็จ', 'success');
          await refreshAllData();
        },
        html: `${icon('check', 14)} บันทึกข้อมูล`
      })
    ],
    width: 600
  });
}

async function handleMarkFeedbackReadSingle(f, isRead = true) {
  await setFeedbackRead(f.id, isRead, f.adminNote || f.admin_note || '');
  playApprovalChime();
  toast('ทำเครื่องหมายรับทราบเรียบร้อย', 'success');
  await refreshAllData();
}

async function handleMarkFeedbackReadSelected() {
  const ids = Array.from(state.selectedFeedback);
  if (!ids.length) return;
  for (const id of ids) await setFeedbackRead(id, true);
  playApprovalChime();
  toast(`รับทราบแล้ว ${ids.length} รายการ`, 'success');
  state.selectedFeedback.clear();
  await refreshAllData();
}

async function handleDeleteFeedbackSingle(f) {
  const ok = await confirmDialog({ title: 'ลบข้อเสนอแนะ', message: 'ต้องการย้ายข้อเสนอแนะนี้ไปที่ถังขยะหรือไม่?', confirmText: 'ย้ายไปถังขยะ', tone: 'danger', icon: 'trash' });
  if (!ok) return;
  await deleteToTrash('feedback', [f.id], currentAdmin()?.label || 'Admin');
  playWarningSound();
  toast('ย้ายข้อเสนอแนะไปถังขยะแล้ว', 'success');
  await refreshAllData();
}

async function handleDeleteFeedbackSelected() {
  const ids = Array.from(state.selectedFeedback);
  if (!ids.length) return;
  const ok = await confirmDialog({ title: `ลบ ${ids.length} รายการ`, message: `ต้องการย้ายข้อเสนอแนะที่เลือก ${ids.length} รายการเข้าถังขยะหรือไม่?`, confirmText: `ลบ ${ids.length} รายการ`, tone: 'danger', icon: 'trash' });
  if (!ok) return;
  await deleteToTrash('feedback', ids, currentAdmin()?.label || 'Admin');
  playWarningSound();
  toast(`ลบสำเร็จ ${ids.length} รายการ`, 'success');
  state.selectedFeedback.clear();
  await refreshAllData();
}

export function exportFeedbackCsv() {
  const rows = state.feedback || [];
  if (!rows.length) { toast('ไม่มีข้อมูลข้อเสนอแนะสำหรับส่งออก', 'warning'); return; }
  const headers = ['ID', 'สถานะ', 'หมวดหมู่', 'ข้อความ', 'ผู้แจ้ง', 'ติดต่อ', 'คะแนน', 'บันทึกเจ้าหน้าที่', 'เวลา'];
  const csvLines = [headers.join(',')];
  rows.forEach(f => {
    csvLines.push([
      f.id || '', (f.isRead || f.is_read) ? 'รับทราบแล้ว' : 'รอตรวจ',
      csvCell(f.categoryLabel || f.category_label || ''),
      csvCell(f.message || ''),
      csvCell(f.senderName || f.sender_name || ''),
      csvCell(f.contact || ''),
      f.rating || 5,
      csvCell(f.adminNote || f.admin_note || ''),
      `"${dateTime(f.timestamp || f.created_at)}"`
    ].join(','));
  });
  downloadFile('\uFEFF' + csvLines.join('\r\n'), `prakanguard_feedback_${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8;');
  toast(`ส่งออกข้อเสนอแนะ ${rows.length} รายการสำเร็จ`, 'success');
}

/* =================================================== 7. ANNOUNCEMENTS CRUD */
function renderAnnouncements() {
  const container = $('#announcements-list');
  const countBadge = $('#ann-list-count-badge');
  if (countBadge) countBadge.textContent = `${state.announcements.length} รายการ`;
  if (!container) return;
  container.innerHTML = '';

  if (state.announcements.length === 0) {
    container.innerHTML = `<div class="card" style="text-align: center; padding: 36px; color: var(--text-muted);">ยังไม่มีประกาศแจ้งเตือนในระบบ — สร้างประกาศใหม่ได้ทางซ้ายมือ</div>`;
    return;
  }

  state.announcements.forEach(a => {
    const isAll = a.target_type === 'all' || !a.districts || a.districts.length === 0;
    container.appendChild(h('div', { class: 'card', style: { marginBottom: '12px', borderLeft: a.is_active ? '4px solid var(--primary)' : '4px solid var(--border-strong)' } },
      h('div', { class: 'card-header', style: { flexWrap: 'wrap', gap: '8px' } },
        h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
          h('span', { class: `badge ${a.is_active ? 'badge-ok' : 'badge-neutral'}` }, a.is_active ? 'กำลังเผยแพร่' : 'ปิดการแสดงผล'),
          h('span', { class: 'badge badge-primary' }, isAll ? 'ทั้ง 6 อำเภอ' : a.districts.map(d => `อ.${d}`).join(', '))
        ),
        h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
          h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => openEditAnnouncementModal(a), html: `${icon('edit', 12)} แก้ไข` }),
          h('button', {
            type: 'button',
            class: `btn btn-sm ${a.is_active ? 'btn-secondary' : 'btn-success'}`,
            onclick: async () => {
              await setAnnouncementActive(a.id, !a.is_active);
              toast('อัปเดตสถานะประกาศเรียบร้อย', 'success');
              await refreshAllData();
            }
          }, a.is_active ? 'ระงับ' : 'เผยแพร่'),
          h('button', {
            type: 'button',
            class: 'btn btn-danger btn-sm',
            onclick: async () => {
              const ok = await confirmDialog({ title: 'ลบประกาศ', message: 'ต้องการลบประกาศนี้ออกจากระบบหรือไม่?', confirmText: 'ลบประกาศ', tone: 'danger', icon: 'trash' });
              if (!ok) return;
              await deleteAnnouncement(a.id);
              playWarningSound();
              toast('ลบประกาศเรียบร้อยแล้ว', 'success');
              await refreshAllData();
            },
            html: icon('trash', 13)
          })
        )
      ),
      h('div', { style: { fontSize: '14px', lineHeight: '1.6', color: 'var(--text-main)' } }, a.message),
      h('div', { style: { fontSize: '11px', color: 'var(--text-muted)', marginTop: '10px' } }, `โดย: ${a.created_by || 'แอดมิน'} · ${dateTime(a.created_at)}`)
    ));
  });
}

function openEditAnnouncementModal(ann) {
  const isAll = ann.target_type === 'all' || !ann.districts || ann.districts.length === 0;
  const distSet = new Set(ann.districts || []);
  const box = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
    h('div', { class: 'form-group', style: { marginBottom: 0 } },
      h('label', { class: 'form-label' }, 'ข้อความประกาศ *'),
      h('textarea', { id: 'edit-ann-msg', class: 'form-textarea', maxlength: 300 }, ann.message || '')
    ),
    h('div', { class: 'form-group', style: { marginBottom: 0 } },
      h('label', { class: 'form-label' }, 'ขอบเขตอำเภอเป้าหมาย (หากไม่เลือกเลย = ทั้ง 6 อำเภอ)'),
      h('div', { class: 'district-checkboxes-grid', style: { marginBottom: 0 } },
        ...DISTRICTS.map(d => h('label', { class: 'district-checkbox-label' },
          h('input', { type: 'checkbox', name: 'edit-ann-dist', value: d, checked: !isAll && distSet.has(d) }),
          `อ.${d}`
        ))
      )
    ),
    h('label', { class: 'ann-publish-check' },
      h('input', { type: 'checkbox', id: 'edit-ann-active', checked: ann.is_active !== false }),
      h('span', {}, 'เปิดเผยแพร่สู่หน้าเว็บไซต์หลัก')
    )
  );

  const modal = openModal({
    title: 'แก้ไขประกาศแจ้งเตือนภัย',
    subtitle: `ID: ${ann.id}`,
    body: box,
    footer: [
      h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => modal.close() }, 'ยกเลิก'),
      h('button', {
        type: 'button',
        class: 'btn btn-primary',
        onclick: async () => {
          const msg = $('#edit-ann-msg')?.value?.trim();
          if (!msg) { toast('กรุณากรอกข้อความประกาศ', 'warning'); return; }
          const selectedDists = $$('input[name="edit-ann-dist"]:checked').map(cb => cb.value);
          await updateAnnouncement(ann.id, {
            message: msg,
            districts: selectedDists,
            is_active: $('#edit-ann-active')?.checked ?? true
          });
          modal.close();
          playApprovalChime();
          toast('บันทึกแก้ไขประกาศเรียบร้อย', 'success');
          await refreshAllData();
        },
        html: `${icon('check', 14)} บันทึกการแก้ไข`
      })
    ],
    width: 600
  });
}

async function handleCreateAnnouncement(e) {
  e.preventDefault();
  const msgIn = $('#announcement-message');
  const targetType = $('input[name="ann-target"]:checked')?.value || 'all';
  const selectedDistricts = [];
  if (targetType === 'specific') {
    $$('input[name="ann-district"]:checked').forEach(cb => selectedDistricts.push(cb.value));
    if (!selectedDistricts.length) { toast('กรุณาเลือกอย่างน้อย 1 อำเภอ', 'warning'); return; }
  }
  const msg = msgIn?.value?.trim();
  if (!msg) { toast('กรุณากรอกข้อความประกาศ', 'warning'); return; }

  const res = await createAnnouncement({
    message: msg,
    districts: selectedDistricts,
    by: currentAdmin()?.label || 'Admin',
    is_active: $('#ann-create-active')?.checked ?? true
  });
  if (res) {
    playApprovalChime();
    toast('บันทึกประกาศเข้าสู่ระบบเรียบร้อย', 'success');
    if (msgIn) msgIn.value = '';
    const cc = $('#ann-char-count');
    if (cc) cc.textContent = '0 / 300 ตัวอักษร';
    await refreshAllData();
  }
}

/* =================================================== 8. VISITORS TELEMETRY */
function renderVisitorsView() {
  const now = serverNow();
  const online = state.activeVisitors || [];
  const today = state.todaySessions || [];
  const todayUnique = new Set(today.map(s => s.device_id || s.session_id)).size;

  const distCounts = {};
  DISTRICTS.forEach(d => { distCounts[d] = 0; });
  let outsideCnt = 0;
  let offGpsCnt = 0;

  today.forEach(s => {
    const age = now - new Date(s.last_ping).getTime();
    const nd = normDistrict(s.district, s.gps_status, age);
    if (nd.kind === 'district' && distCounts[nd.name] !== undefined) distCounts[nd.name]++;
    else if (nd.kind === 'outside') outsideCnt++;
    else offGpsCnt++;
  });
  const inProvinceGps = Object.values(distCounts).reduce((a, b) => a + b, 0);

  const setTxt = (sel, v) => { const el = $(sel); if (el) el.textContent = nf(v); };
  setTxt('#vis-stat-online', online.length);
  setTxt('#vis-stat-today', todayUnique || online.length);
  setTxt('#vis-stat-gps', inProvinceGps);
  setTxt('#vis-stat-peak', Number($('#stat-peak-online')?.textContent?.replace(/,/g, '') || online.length));
  setTxt('#visitors-active-count', online.length);

  const bdBox = $('#visitors-district-breakdown');
  if (bdBox) {
    bdBox.innerHTML = '';
    [...DISTRICTS.map(d => [`อ.${d}`, distCounts[d], 'badge-ok']), ['นอกจังหวัดสมุทรปราการ', outsideCnt, 'badge-warn'], ['ปิด GPS / ไม่ระบุ', offGpsCnt, 'badge-neutral']].forEach(([lbl, cnt, cls]) => {
      bdBox.appendChild(h('div', { class: 'district-stat-row', style: { cursor: 'default' } },
        h('span', { style: { fontSize: '12.5px' } }, lbl),
        h('span', { class: `badge ${cls}` }, `${nf(cnt)} เซสชัน`)
      ));
    });
  }

  const tbody = $('#visitors-tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  if (!online.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted" style="padding: 36px;">ขณะนี้ยังไม่มีประชาชนออนไลน์สด (ระบบคัดกรองเครื่องแอดมินออกอัตโนมัติ)</td></tr>`;
    updateCharts();
    return;
  }

  online.forEach(s => {
    const age = now - new Date(s.last_ping).getTime();
    const nd = normDistrict(s.district, s.gps_status, age);
    const startT = s.created_at ? new Date(s.created_at).getTime() : new Date(s.last_ping).getTime();
    const durMs = Math.max(0, new Date(s.last_ping).getTime() - startT);

    tbody.appendChild(h('tr', {},
      h('td', { class: 'cell-mono' }, shortId(s.session_id)),
      h('td', { class: 'cell-mono' }, s.ip || '—'),
      h('td', {}, deviceLabel(s.device)),
      h('td', {}, h('span', { class: `badge ${nd.kind === 'district' ? 'badge-ok' : nd.kind === 'outside' ? 'badge-warn' : 'badge-neutral'}` }, nd.label)),
      h('td', {}, h('span', { class: 'badge badge-primary' }, normPage(s.page))),
      h('td', { class: 'cell-mono' }, duration(durMs)),
      h('td', { style: { textAlign: 'right' } },
        h('button', {
          type: 'button',
          class: 'btn btn-danger btn-sm',
          title: 'ลบเซสชันนี้ออกจากตาราง visitors',
          onclick: async () => {
            await deleteVisitorSessions([s.session_id]);
            toast('ลบเซสชันแล้ว', 'info');
            await refreshAllData();
          },
          html: icon('trash', 12)
        })
      )
    ));
  });
  updateCharts();
}

/* =================================================== 9. LOGINS AUDIT VIEW */
function renderLogins() {
  const tbody = $('#logins-tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  const validSessions = (state.adminSessions || []).filter(s => !String(s.admin_label || '').toLowerCase().includes('super'));
  if (!validSessions.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted" style="padding: 36px;">ยังไม่มีประวัติการเข้าใช้งาน</td></tr>`;
    return;
  }

  const currentAdm = currentAdmin();
  validSessions.forEach(s => {
    const rawU = String(s.username || '').toLowerCase();
    const is02 = rawU.includes('02');
    const displayUser = s.username || (is02 ? 'admin_prakanguard02' : 'admin_prakanguard01');
    const displayLabel = is02 ? 'Admin 02' : 'Admin 01';
    const isCurrentActive = currentAdm && currentAdm.loginId === s.id;
    const lastSeenMs = s.last_seen ? new Date(s.last_seen).getTime() : new Date(s.logged_in_at || 0).getTime();
    const isOnline = !s.logged_out_at && (isCurrentActive || (Date.now() - lastSeenMs < 60 * 1000));

    tbody.appendChild(h('tr', {},
      h('td', {},
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
          h('img', { src: './assets/img/logo.png', alt: displayLabel, width: 28, height: 28, style: { width: '28px', height: '28px', borderRadius: '50%', objectFit: 'cover' } }),
          h('div', {},
            h('div', { style: { fontWeight: 500 } }, displayUser),
            s.id ? h('div', { class: 'cell-mono text-muted', style: { fontSize: '10.5px' } }, s.id) : null
          )
        )
      ),
      h('td', {}, h('span', { class: is02 ? 'badge badge-primary' : 'badge badge-ok' }, displayLabel)),
      h('td', {},
        h('div', {}, s.device || 'Windows PC'),
        s.ip ? h('div', { class: 'cell-mono text-muted', style: { fontSize: '11px' } }, `IP: ${s.ip}`) : null
      ),
      h('td', {}, isOnline
        ? h('span', { class: 'badge badge-ok' }, h('span', { class: 'status-dot pulse' }), 'กำลังออนไลน์สด')
        : h('span', { class: 'badge badge-neutral' }, 'ออกจากระบบแล้ว')
      ),
      h('td', { class: 'cell-mono' },
        h('div', {}, dateTime(s.logged_in_at)),
        h('div', { class: 'text-muted', style: { fontSize: '11px' } }, timeAgo(s.logged_in_at))
      )
    ));
  });
}

/* =================================================== 10. TRASH & RECOVERY */
function getFilteredTrash() {
  let list = [...state.trash];
  if (state.trashFilter !== 'all') list = list.filter(t => t.kind === state.trashFilter);
  if (state.trashSearch) {
    const q = state.trashSearch.toLowerCase();
    list = list.filter(t => {
      const p = t.payload || {};
      return (p.name || p.message || p.district || p.sender_name || t.item_id || '').toLowerCase().includes(q);
    });
  }
  return list;
}

function renderTrash() {
  const tbody = $('#trash-tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  const list = getFilteredTrash();
  const cntEl = $('#trash-count-total');
  if (cntEl) cntEl.textContent = list.length;

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted" style="padding: 36px;">ถังขยะว่างเปล่า</td></tr>`;
    updateTrashSelectionUI(list);
    return;
  }

  list.forEach(t => {
    const isChecked = state.selectedTrash.has(t.id);
    const p = t.payload || {};
    const title = (t.kind === 'report' || t.kind === 'station') ? (p.name || 'รายการจุดพิกัด') : (p.message || 'ข้อเสนอแนะ');
    const sender = (t.kind === 'report' || t.kind === 'station') ? (p.district ? `อ.${p.district}` : 'สมุทรปราการ') : (p.sender_name || p.senderName || 'ประชาชนทั่วไป');
    const badgeCls = t.kind === 'station' ? 'badge-ok' : t.kind === 'report' ? 'badge-primary' : 'badge-warn';
    const typeLbl = t.kind === 'station' ? 'สถานีหลัก' : t.kind === 'report' ? 'รายงานน้ำท่วม' : 'ข้อเสนอแนะ';

    tbody.appendChild(h('tr', {},
      h('td', {}, h('input', {
        type: 'checkbox',
        checked: isChecked,
        onchange: e => {
          if (e.target.checked) state.selectedTrash.add(t.id);
          else state.selectedTrash.delete(t.id);
          updateTrashSelectionUI(list);
        }
      })),
      h('td', {}, h('span', { class: `badge ${badgeCls}` }, typeLbl)),
      h('td', { style: { maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, title),
      h('td', {}, sender),
      h('td', { class: 'cell-mono' }, dateTime(t.deleted_at)),
      h('td', { style: { textAlign: 'right' } },
        h('div', { style: { display: 'flex', gap: '6px', justifyContent: 'flex-end' } },
          h('button', {
            type: 'button',
            class: 'btn btn-secondary btn-sm',
            onclick: async () => {
              await restoreFromTrash([t]);
              playSyncSuccessChime();
              toast('กู้คืนข้อมูลเรียบร้อยแล้ว', 'success');
              await refreshAllData();
            },
            html: `${icon('restore', 12)} กู้คืน`
          }),
          h('button', {
            type: 'button',
            class: 'btn btn-danger btn-sm',
            onclick: async () => {
              const ok = await confirmDialog({ title: 'ยืนยันการลบถาวร', message: 'ลบรายการนี้ออกจากถังขยะถาวรหรือไม่? ไม่สามารถกู้คืนได้อีก', confirmText: 'ลบถาวร', tone: 'danger', icon: 'trash' });
              if (!ok) return;
              await purgeTrash([t.id]);
              playWarningSound();
              toast('ลบข้อมูลถาวรสำเร็จ', 'success');
              await refreshAllData();
            },
            html: `${icon('trash', 12)} ลบถาวร`
          })
        )
      )
    ));
  });
  updateTrashSelectionUI(list);
}

function updateTrashSelectionUI(filteredList = getFilteredTrash()) {
  const count = state.selectedTrash.size;
  const bar = $('#trash-batch-actions');
  const countLabel = $('#trash-selected-count');
  if (bar && countLabel) {
    bar.style.display = count > 0 ? 'flex' : 'none';
    if (count > 0) countLabel.textContent = `เลือกแล้ว ${count} รายการ`;
  }
  const thCheck = $('#th-trash-select-all');
  if (thCheck) {
    const selCount = filteredList.filter(t => state.selectedTrash.has(t.id)).length;
    thCheck.checked = filteredList.length > 0 && selCount === filteredList.length;
    thCheck.indeterminate = selCount > 0 && selCount < filteredList.length;
  }
}

/* =================================================== 11. SUPABASE CONSOLE */
let currentSpTable = 'reports';
let currentSpRows = [];

export async function renderSupabase() {
  const currentUrl = getSupabaseUrl();
  const currentKey = getSupabaseKey();
  const isCustom = typeof localStorage !== 'undefined' && !!localStorage.getItem('pg_supabase_url');
  const inUrl = $('#input-sp-custom-url'); if (inUrl && !inUrl.value) inUrl.value = currentUrl;
  const inKey = $('#input-sp-custom-key'); if (inKey && !inKey.value) inKey.value = currentKey;

  const projBadge = $('#sp-active-project-badge');
  if (projBadge) {
    projBadge.className = `badge ${isCustom ? 'badge-warn' : 'badge-primary'}`;
    projBadge.textContent = isCustom ? 'Custom Project (กำหนดเอง)' : 'Default Project (ค่าเริ่มต้น)';
  }
  const srcText = $('#sp-current-config-source');
  if (srcText) {
    try { srcText.textContent = `Active Host: ${new URL(currentUrl).hostname}`; }
    catch { srcText.textContent = `Active: ${currentUrl}`; }
  }

  const setCnt = (id, n) => { const el = $(id); if (el) el.textContent = `${nf(n)} แถว`; };
  setCnt('#sp-count-reports', (state.reports || []).length);
  setCnt('#sp-count-feedback', (state.feedback || []).length);
  setCnt('#sp-count-visitors', (state.todaySessions || []).length || (state.activeVisitors || []).length);
  setCnt('#sp-count-announcements', (state.announcements || []).length);
  setCnt('#sp-count-sessions', (state.adminSessions || []).length);
  setCnt('#sp-count-trash', (state.trash || []).length);

  measureAndDisplayPing();
  loadTableInspector(currentSpTable);
}

async function measureAndDisplayPing() {
  const pingRes = await fetchSupabasePing();
  const pingMs = pingRes.latency || 28;
  const pingEl = $('#sp-ping-ms'); if (pingEl) pingEl.textContent = pingMs;
  const overPingEl = $('#overview-sp-latency'); if (overPingEl) overPingEl.textContent = `${pingMs}ms`;
  const quotaBanner = $('#sp-quota-banner');
  const headerStatus = $('#sp-header-status-badge');

  if (pingRes.isQuotaExceeded || pingRes.status === 402) {
    if (quotaBanner) quotaBanner.style.display = 'block';
    if (headerStatus) {
      headerStatus.className = 'badge badge-warn';
      headerStatus.innerHTML = `<span class="status-dot" style="background: var(--warning);"></span> โควตาเต็ม (HTTP 402)`;
    }
  } else if (pingRes.ok) {
    if (quotaBanner) quotaBanner.style.display = 'none';
    if (headerStatus) {
      headerStatus.className = 'badge badge-ok';
      headerStatus.innerHTML = `<span class="status-dot pulse"></span> เชื่อมต่อสมบูรณ์ (${getAuthStatus().hasJwt ? 'JWT Admin' : 'Public Key'})`;
    }
  } else if (headerStatus) {
    headerStatus.className = 'badge badge-danger';
    headerStatus.innerHTML = `<span class="status-dot" style="background: var(--danger);"></span> เชื่อมต่อไม่สำเร็จ (${pingRes.status || 'Offline'})`;
  }
}

async function loadTableInspector(tableName) {
  currentSpTable = tableName;
  const badge = $('#sp-current-table-badge');
  if (badge) badge.textContent = `table: ${tableName}`;
  $$('.sp-tab-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.table === tableName));
  $$('.sp-table-card').forEach(card => card.classList.toggle('active', card.dataset.table === tableName));

  const tbody = $('#sp-inspector-tbody');
  if (tbody) tbody.innerHTML = `<tr><td class="text-center text-muted" style="padding: 32px;">กำลังดึงข้อมูลจากตาราง ${esc(tableName)}...</td></tr>`;

  const res = await fetchTableSample(tableName, 100);
  currentSpRows = res.ok && Array.isArray(res.data) ? res.data : [];
  const countEl = $('#sp-inspector-showing-count');
  if (countEl) countEl.textContent = currentSpRows.length;
  renderInspectorRows(currentSpRows);
}

function renderInspectorRows(rows) {
  const thead = $('#sp-inspector-thead');
  const tbody = $('#sp-inspector-tbody');
  if (!thead || !tbody) return;

  if (!rows || rows.length === 0) {
    thead.innerHTML = `<tr><th style="padding: 12px 16px;">ตาราง ${esc(currentSpTable)}</th></tr>`;
    tbody.innerHTML = `<tr><td class="text-center text-muted" style="padding: 36px;">ไม่พบแถวข้อมูลในตารางนี้</td></tr>`;
    return;
  }

  const pkCol = currentSpTable === 'visitors' ? 'session_id' : 'id';
  const primaryKeys = Object.keys(rows[0] || {}).slice(0, 7);
  thead.innerHTML = `<tr>${primaryKeys.map(k => `<th>${esc(k)}</th>`).join('')}<th style="text-align: right;">จัดการแถว JSON</th></tr>`;
  tbody.innerHTML = '';

  rows.forEach(row => {
    const tr = document.createElement('tr');
    primaryKeys.forEach(k => {
      const td = document.createElement('td');
      const val = row[k];
      if (val === null || val === undefined) td.innerHTML = '<span class="text-muted" style="font-size: 11px;">NULL</span>';
      else if (typeof val === 'boolean') td.innerHTML = val ? '<span class="badge badge-ok">true</span>' : '<span class="badge badge-neutral">false</span>';
      else if (typeof val === 'object') td.innerHTML = `<span class="cell-mono text-muted" style="font-size: 11px;">${esc(JSON.stringify(val).slice(0, 28))}…</span>`;
      else {
        const s = String(val);
        td.textContent = s.length > 44 ? s.slice(0, 44) + '…' : s;
        if (k === 'id' || k === 'session_id' || k.includes('ip') || k.includes('_at')) td.classList.add('cell-mono');
      }
      tr.appendChild(td);
    });

    const pkVal = row[pkCol];
    tr.appendChild(h('td', { style: { textAlign: 'right' } },
      h('div', { style: { display: 'flex', gap: '5px', justifyContent: 'flex-end' } },
        h('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => openEditRawRowModal(currentSpTable, row), html: `${icon('edit', 12)} JSON` }),
        pkVal ? h('button', {
          type: 'button',
          class: 'btn btn-danger btn-sm',
          onclick: async () => {
            const ok = await confirmDialog({ title: `ลบแถวจาก ${currentSpTable}`, message: `ยืนยันการลบข้อมูล ${pkCol} = "${pkVal}" หรือไม่?`, confirmText: 'ลบแถวนี้', tone: 'danger', icon: 'trash' });
            if (!ok) return;
            const r = await deleteTableRow(currentSpTable, pkCol, pkVal);
            toast(r.ok ? 'ลบแถวข้อมูลใน Supabase สำเร็จ' : `ดำเนินการแล้ว (HTTP ${r.status} — ตรวจสอบสิทธิ์ RLS หากไม่ได้ล็อกอิน JWT)`, r.ok ? 'success' : 'warning');
            await refreshAllData();
          },
          html: icon('trash', 12)
        }) : null
      )
    ));
    tbody.appendChild(tr);
  });
}

function openEditRawRowModal(tableName, initialRow = null) {
  const isNew = !initialRow;
  const starterJson = initialRow
    ? JSON.stringify(initialRow, null, 2)
    : JSON.stringify(tableName === 'announcements'
        ? { id: `ann-${Date.now()}`, message: 'ข้อความประกาศ...', target_type: 'all', districts: [], is_active: true }
        : { id: `${tableName}-${Date.now()}` }, null, 2);

  const modal = openModal({
    title: isNew ? `เพิ่มแถวใหม่ในตาราง ${tableName}` : `ตรวจสอบ / แก้ไขข้อมูล JSON (${tableName})`,
    subtitle: 'แก้ไขโครงสร้าง JSON โดยตรงแล้วบันทึกลง Supabase REST Gateway (Upsert)',
    body: h('div', {},
      h('textarea', {
        id: 'sp-raw-json-editor',
        class: 'form-textarea cell-mono',
        style: { minHeight: '280px', fontSize: '12px', lineHeight: '1.5' }
      }, starterJson)
    ),
    footer: [
      h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => modal.close() }, 'ปิด'),
      h('button', {
        type: 'button',
        class: 'btn btn-primary',
        onclick: async () => {
          try {
            const parsed = JSON.parse($('#sp-raw-json-editor')?.value || '{}');
            const r = await upsertTableRow(tableName, parsed);
            if (r.ok) {
              modal.close();
              playApprovalChime();
              toast(`บันทึกแถวลงตาราง ${tableName} สำเร็จ`, 'success');
              await refreshAllData();
            } else {
              toast(`Supabase ปฏิเสธการเขียน (HTTP ${r.status}: ${r.data?.message || 'ตรวจสอบ RLS/JWT หรือคอลัมน์'})`, 'error', 5000);
            }
          } catch (err) {
            toast(`JSON ไม่ถูกต้อง: ${err.message}`, 'error');
          }
        },
        html: `${icon('check', 14)} บันทึกลง Supabase`
      })
    ],
    width: 680
  });
}

/* =================================================== 12. SETTINGS & BACKUP */
function renderSettings() {
  const adm = currentAdmin();
  const labelEl = $('#settings-current-admin');
  if (labelEl && adm) labelEl.textContent = `${adm.label} (${adm.username})${adm.email ? ' · ' + adm.email : ''}`;
}

async function handleChangePasswordSubmit(e) {
  e.preventDefault();
  const oldPass = $('#pwd-old')?.value;
  const newPass = $('#pwd-new')?.value;
  const confirmPass = $('#pwd-confirm')?.value;
  if (!oldPass || !newPass) { toast('กรุณากรอกรหัสผ่านเดิมและรหัสผ่านใหม่', 'warning'); return; }
  if (newPass !== confirmPass) { toast('รหัสผ่านใหม่และการยืนยันไม่ตรงกัน', 'warning'); return; }
  if (newPass.length < 12) { toast('รหัสผ่านใหม่ต้องมีอย่างน้อย 12 ตัวอักษรตามนโยบายฐานข้อมูล', 'warning'); return; }

  const res = await changePassword(oldPass, newPass);
  if (res.ok) {
    toast('เปลี่ยนรหัสผ่านสำเร็จเรียบร้อยแล้ว', 'success');
    $('#pwd-old').value = '';
    $('#pwd-new').value = '';
    $('#pwd-confirm').value = '';
  } else {
    toast('รหัสผ่านเดิมไม่ถูกต้อง หรือฐานข้อมูลยังไม่ได้ติดตั้ง RPC admin_change_password', 'error');
  }
}

async function handleDownloadBackup() {
  toast('กำลังเตรียมไฟล์สำรองข้อมูล Snapshot JSON...', 'info');
  const data = await buildBackup();
  downloadFile(JSON.stringify(data, null, 2), `prakanguard_backup_${new Date().toISOString().replace(/[:.]/g, '-')}.json`, 'application/json');
  toast('ดาวน์โหลดไฟล์สำรองข้อมูลสำเร็จ', 'success');
}

/* ===================================================== 13. INITIALIZATION */
export function initDashboard() {
  applyTheme(state.theme);
  updateAudioButtonUI();
  startLiveBangkokClock();

  window.addEventListener('storage', ev => {
    if ((ev.key === 'prakanguard_theme' || ev.key === 'pg_admin_theme') && (ev.newValue === 'light' || ev.newValue === 'dark')) {
      if (state.theme !== ev.newValue) applyTheme(ev.newValue);
    }
  });

  renderLoginWall();
  try {
    if (sessionStorage.getItem('pg_admin_token') || localStorage.getItem('pg_admin_token')) {
      detectCaps().then(updateSidebarAuthPill).catch(() => {});
    }
  } catch {}

  // Sidebar & Mobile Nav
  $$('.nav-item').forEach(btn => btn.addEventListener('click', e => { e.preventDefault(); switchTab(btn.dataset.tab, true); }));
  $$('.admin-mobile-nav-item[data-tab]').forEach(btn => btn.addEventListener('click', e => { e.preventDefault(); switchTab(btn.dataset.tab, true); }));
  $$('.kpi-clickable[data-nav]').forEach(card => {
    card.addEventListener('click', () => {
      switchTab(card.dataset.nav, true);
      if (card.dataset.filter) {
        state.reportsFilter = card.dataset.filter;
        $$('.reports-filter-btn').forEach(b => b.classList.toggle('active', b.dataset.filter === card.dataset.filter));
        renderReports();
      }
    });
  });

  const sidebarEl = $('.app-sidebar');
  const backdropEl = $('#sidebar-backdrop');
  const openMobileSidebar = e => { e?.preventDefault(); sidebarEl?.classList.add('open'); backdropEl?.classList.add('active'); document.body.classList.add('sidebar-open-lock'); };
  const closeMobileSidebar = e => { e?.preventDefault(); sidebarEl?.classList.remove('open'); backdropEl?.classList.remove('active'); document.body.classList.remove('sidebar-open-lock'); };
  $('#btn-mobile-more-menu')?.addEventListener('click', openMobileSidebar);
  $('#btn-sidebar-toggle')?.addEventListener('click', openMobileSidebar);
  $('#btn-sidebar-close')?.addEventListener('click', closeMobileSidebar);
  backdropEl?.addEventListener('click', closeMobileSidebar);

  // Login Form & Theme Controls
  $('#login-form')?.addEventListener('submit', handleLoginSubmit);
  $('#btn-login-submit')?.addEventListener('pointerdown', addLoginRipple);
  $('#login-card')?.addEventListener('animationend', e => {
    if (e.animationName === 'lg-shake') e.currentTarget.classList.remove('is-shake');
  });

  $('#btn-header-quick-add')?.addEventListener('click', () => { playNavClickSound(); openCreateAdminReportModal(); });
  $('#btn-header-notifications')?.addEventListener('click', () => {
    const pending = state.reports.filter(r => !r.is_approved && !r.isApproved && !r.is_resolved && !r.isResolved).length;
    switchTab(pending > 0 ? 'reports' : 'feedback', true);
  });
  $('#btn-global-refresh')?.addEventListener('click', () => { playRefreshSound(); refreshAllData(true, true); });
  $('#btn-audio-toggle')?.addEventListener('click', () => {
    const nextMuted = !isAudioMuted();
    setAudioMuted(nextMuted);
    updateAudioButtonUI();
    if (!nextMuted) playNavClickSound();
    toast(nextMuted ? 'ปิดเสียงเอฟเฟกต์แจ้งเตือนแล้ว' : 'เปิดเสียงแจ้งเตือนระบบแล้ว', 'info');
  });
  $('#btn-theme-toggle')?.addEventListener('click', () => { playThemeSound(); applyTheme(state.theme === 'dark' ? 'light' : 'dark'); });
  $('#btn-logout')?.addEventListener('click', () => { playWarningSound(); handleLogout(); });
  $('#btn-cancel-map-pick')?.addEventListener('click', stopMapCoordinatePicker);

  // Reports Listeners
  $$('.reports-filter-btn').forEach(btn => btn.addEventListener('click', () => {
    $$('.reports-filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.reportsFilter = btn.dataset.filter;
    renderReports();
  }));
  $('#reports-district-select')?.addEventListener('change', e => { state.reportsDistrict = e.target.value; renderReports(); });
  $('#reports-level-select')?.addEventListener('change', e => { state.reportsLevel = e.target.value; renderReports(); });
  $('#reports-search-input')?.addEventListener('input', e => { state.reportsSearch = e.target.value.trim(); renderReports(); });
  $('#btn-create-admin-report')?.addEventListener('click', () => openCreateAdminReportModal());
  $('#btn-export-reports-csv')?.addEventListener('click', exportReportsCsv);
  $('#th-reports-select-all')?.addEventListener('change', e => {
    const filtered = getFilteredReports();
    if (e.target.checked) filtered.forEach(r => state.selectedReports.add(r.id));
    else filtered.forEach(r => state.selectedReports.delete(r.id));
    renderReports();
  });
  $('#btn-reports-approve-selected')?.addEventListener('click', handleApproveSelected);
  $('#btn-reports-resolve-selected')?.addEventListener('click', handleResolveReportsSelected);
  $('#btn-reports-delete-selected')?.addEventListener('click', handleDeleteReportsSelected);

  // Stations Listeners
  $('#stations-district-select')?.addEventListener('change', e => { state.stationsDistrict = e.target.value; renderStations(); });
  $('#stations-status-select')?.addEventListener('change', e => { state.stationsStatus = e.target.value; renderStations(); });
  $('#stations-search-input')?.addEventListener('input', e => { state.stationsSearch = e.target.value.trim(); renderStations(); });
  $('#btn-create-station')?.addEventListener('click', () => openCreateStationModal());
  $('#btn-export-stations-csv')?.addEventListener('click', exportStationsCsv);
  $('#btn-reset-all-stations')?.addEventListener('click', resetAllStationsToDefault);
  $('#th-stations-select-all')?.addEventListener('change', e => {
    const filtered = getFilteredStations();
    if (e.target.checked) filtered.forEach(s => state.selectedStations.add(s.id));
    else filtered.forEach(s => state.selectedStations.delete(s.id));
    renderStations();
  });
  $('#btn-stations-dry-selected')?.addEventListener('click', () => handleBatchStationsAction('dry'));
  $('#btn-stations-active-selected')?.addEventListener('click', () => handleBatchStationsAction('active'));
  $('#btn-stations-delete-selected')?.addEventListener('click', () => handleBatchStationsAction('delete'));

  // Feedback Listeners
  $('#btn-create-feedback')?.addEventListener('click', openCreateFeedbackModal);
  $('#btn-export-feedback-csv')?.addEventListener('click', exportFeedbackCsv);
  $('#feedback-status-select')?.addEventListener('change', e => { state.feedbackStatus = e.target.value; renderFeedback(); });
  $('#feedback-category-select')?.addEventListener('change', e => { state.feedbackCategory = e.target.value; renderFeedback(); });
  $('#feedback-search-input')?.addEventListener('input', e => { state.feedbackSearch = e.target.value.trim(); renderFeedback(); });
  $('#th-feedback-select-all')?.addEventListener('change', e => {
    const filtered = getFilteredFeedback();
    if (e.target.checked) filtered.forEach(f => state.selectedFeedback.add(f.id));
    else filtered.forEach(f => state.selectedFeedback.delete(f.id));
    renderFeedback();
  });
  $('#btn-feedback-read-selected')?.addEventListener('click', handleMarkFeedbackReadSelected);
  $('#btn-feedback-delete-selected')?.addEventListener('click', handleDeleteFeedbackSelected);

  // Visitors Stale Cleanup
  $('#btn-purge-stale-visitors')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'ล้างเซสชันผู้เยี่ยมชมเก่า',
      message: 'ต้องการลบเซสชันที่ไม่เคลื่อนไหวเกิน 24 ชั่วโมงออกจากตาราง visitors เพื่อความสะอาดของฐานข้อมูลหรือไม่?',
      confirmText: 'ล้างเซสชันเก่า',
      tone: 'warning',
      icon: 'trash'
    });
    if (!ok) return;
    const cutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const res = await rest(`visitors?last_ping=lt.${cutoff}`, { method: 'DELETE', prefer: 'return=representation' });
    toast(res.ok ? `ล้างเซสชันเก่าเรียบร้อยแล้ว (${Array.isArray(res.data) ? res.data.length : 0} แถว)` : `ต้องล็อกอินด้วย Supabase JWT จึงจะลบใน Cloud ได้ (HTTP ${res.status})`, res.ok ? 'success' : 'warning');
    await refreshAllData();
  });

  // Announcements Listeners
  $('#form-create-announcement')?.addEventListener('submit', handleCreateAnnouncement);
  $$('input[name="ann-target"]').forEach(radio => radio.addEventListener('change', e => {
    const box = $('#ann-district-checkboxes');
    if (box) box.style.display = e.target.value === 'specific' ? 'grid' : 'none';
  }));
  const annMsgInput = $('#announcement-message');
  const annCharCount = $('#ann-char-count');
  annMsgInput?.addEventListener('input', () => {
    if (annCharCount) annCharCount.textContent = `${annMsgInput.value.length} / 300 ตัวอักษร`;
  });
  $$('.quick-template-chip').forEach(btn => btn.addEventListener('click', () => {
    if (btn.dataset.tpl && annMsgInput) {
      annMsgInput.value = btn.dataset.tpl;
      annMsgInput.focus();
      if (annCharCount) annCharCount.textContent = `${annMsgInput.value.length} / 300 ตัวอักษร`;
    }
  }));

  // Trash Listeners
  $$('.trash-filter-btn').forEach(btn => btn.addEventListener('click', () => {
    $$('.trash-filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.trashFilter = btn.dataset.filter;
    renderTrash();
  }));
  $('#trash-search-input')?.addEventListener('input', e => { state.trashSearch = e.target.value.trim(); renderTrash(); });
  $('#th-trash-select-all')?.addEventListener('change', e => {
    const filtered = getFilteredTrash();
    if (e.target.checked) filtered.forEach(t => state.selectedTrash.add(t.id));
    else filtered.forEach(t => state.selectedTrash.delete(t.id));
    renderTrash();
  });
  $('#btn-trash-restore-selected')?.addEventListener('click', async () => {
    const items = state.trash.filter(t => state.selectedTrash.has(t.id));
    if (!items.length) return;
    await restoreFromTrash(items);
    playSyncSuccessChime();
    toast(`กู้คืนสำเร็จ ${items.length} รายการ`, 'success');
    state.selectedTrash.clear();
    await refreshAllData();
  });
  $('#btn-trash-purge-selected')?.addEventListener('click', async () => {
    const ids = Array.from(state.selectedTrash);
    if (!ids.length) return;
    const ok = await confirmDialog({ title: `ลบถาวร ${ids.length} รายการ`, message: `ยืนยันการลบถาวรทั้งหมด ${ids.length} รายการหรือไม่?`, confirmText: `ลบถาวร`, tone: 'danger', icon: 'trash' });
    if (!ok) return;
    await purgeTrash(ids);
    playWarningSound();
    toast(`ลบถาวรสำเร็จ ${ids.length} รายการ`, 'success');
    state.selectedTrash.clear();
    await refreshAllData();
  });

  // Supabase Inspector & Config Listeners
  document.addEventListener('click', e => {
    const tabBtn = e.target.closest('.sp-tab-btn');
    if (tabBtn?.dataset.table) { loadTableInspector(tabBtn.dataset.table); return; }
    const card = e.target.closest('.sp-table-card');
    if (card?.dataset.table) { loadTableInspector(card.dataset.table); }
  });
  $('#btn-sp-test-ping')?.addEventListener('click', async () => {
    await measureAndDisplayPing();
    toast(`Supabase Latency: ${$('#sp-ping-ms')?.textContent || '—'} ms`, 'success');
  });
  $('#btn-sp-refresh-all')?.addEventListener('click', async () => { await refreshAllData(true, true); renderSupabase(); });
  $('#btn-sp-reload-table')?.addEventListener('click', () => { loadTableInspector(currentSpTable); toast(`รีโหลดตาราง ${currentSpTable} แล้ว`, 'info'); });
  $('#btn-sp-insert-row')?.addEventListener('click', () => openEditRawRowModal(currentSpTable, null));
  $('#sp-inspector-search')?.addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase();
    const filtered = q ? currentSpRows.filter(r => Object.values(r).some(v => String(v || '').toLowerCase().includes(q))) : currentSpRows;
    renderInspectorRows(filtered);
    const c = $('#sp-inspector-showing-count'); if (c) c.textContent = filtered.length;
  });

  const copySqlFile = async (filename) => {
    for (const p of [`assets/data/${filename}`, `/admin/assets/data/${filename}`, `database/${filename}`, `/admin/database/${filename}`]) {
      try {
        const res = await fetch(p);
        if (res.ok) {
          await navigator.clipboard.writeText(await res.text());
          playApprovalChime();
          toast(`คัดลอก ${filename} สำเร็จ`, 'success');
          return;
        }
      } catch {}
    }
    toast(`สามารถเปิดไฟล์ admin/database/${filename} จากโปรเจกต์เพื่อคัดลอกได้`, 'warning');
  };
  $('#btn-copy-supabase-sql')?.addEventListener('click', () => copySqlFile('supabase_setup.sql'));
  $('#btn-copy-rls-sql')?.addEventListener('click', () => copySqlFile('supabase_rls_hardening.sql'));

  $('#form-supabase-config')?.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      setCustomSupabaseConfig($('#input-sp-custom-url')?.value, $('#input-sp-custom-key')?.value);
      playSyncSuccessChime();
      toast('บันทึกการเชื่อมต่อ Supabase ใหม่เรียบร้อยแล้ว', 'success');
      await detectCaps();
      await refreshAllData(true, true);
    } catch (err) {
      toast(err.message || 'ค่าเชื่อมต่อไม่ถูกต้อง', 'error');
    }
  });

  $('#btn-reset-supabase-config')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'คืนค่าเชื่อมต่อ Supabase เริ่มต้น',
      message: 'ต้องการคืนค่า Project URL และ Publishable Key กลับเป็นค่าเริ่มต้นของระบบใช่หรือไม่?',
      confirmText: 'คืนค่าเริ่มต้น',
      tone: 'warning',
      icon: 'restore'
    });
    if (!ok) return;
    resetSupabaseConfig();
    if ($('#input-sp-custom-url')) $('#input-sp-custom-url').value = DEFAULT_SUPABASE_URL;
    if ($('#input-sp-custom-key')) $('#input-sp-custom-key').value = DEFAULT_SUPABASE_KEY;
    playWarningSound();
    toast('คืนค่า Supabase เป็นโปรเจกต์เริ่มต้นแล้ว', 'info');
    await detectCaps();
    await refreshAllData(true, true);
  });

  // Settings Listeners
  $$('.password-toggle-btn').forEach(btn => btn.addEventListener('click', () => {
    const input = $(`#${btn.dataset.target}`);
    if (!input) return;
    const isPass = input.type === 'password';
    input.type = isPass ? 'text' : 'password';
    btn.innerHTML = icon(isPass ? 'eyeOff' : 'eye', 16);
  }));
  $('#form-change-password')?.addEventListener('submit', handleChangePasswordSubmit);
  $('#btn-download-backup')?.addEventListener('click', handleDownloadBackup);
  $('#btn-import-backup')?.addEventListener('click', () => $('#input-import-backup')?.click());
  $('#input-import-backup')?.addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      const sum = await restoreFullBackup(json);
      playApprovalChime();
      toast(`นำเข้าข้อมูลสำเร็จ (รายงาน ${sum.reports}, ข้อเสนอแนะ ${sum.feedback}, ประกาศ ${sum.announcements}, สถานี ${sum.stations})`, 'success', 6000);
      await refreshAllData(true);
    } catch (err) {
      toast(`ไม่สามารถนำเข้าไฟล์ได้: ${err.message}`, 'error');
    } finally {
      e.target.value = '';
    }
  });
  $('#btn-clear-local-overrides')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'ล้างข้อมูล Override ท้องถิ่น',
      message: 'ต้องการล้างค่า Override/Tombstone ที่ค้างในเบราว์เซอร์นี้ แล้วดึงข้อมูลสดจาก Supabase ใหม่ทั้งหมดหรือไม่?',
      confirmText: 'ล้างและซิงก์ใหม่',
      tone: 'warning',
      icon: 'restore'
    });
    if (!ok) return;
    ['pg_deleted_report_ids_v1', 'pg_deleted_ids_v1', 'pg_deleted_feedback_ids_v1', 'pg_report_overrides_v1', 'pg_feedback_overrides_v1', 'pg_deleted_announcements_v1'].forEach(k => localStorage.removeItem(k));
    toast('ล้างแคชท้องถิ่นและกำลังดึงข้อมูลใหม่...', 'info');
    await refreshAllData(true, true);
  });

  // Auto-boot if logged in
  if (currentAdmin()) {
    renderOverview();
    fetchOfficialPoints().then(pts => {
      if (Array.isArray(pts) && pts.length > 0 && state.officialPoints.length === 0) {
        state.officialPoints = pts;
        updateNavBadges();
        if (state.currentTab === 'overview') renderOverview();
      }
    }).catch(() => {});
    refreshAllData(true);
  }

  setInterval(() => { if (currentAdmin()) refreshAllData(false); }, LIVE_REFRESH_MS);

  // Sync stations across tabs
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', async e => {
      if (e.key === 'prakanguard_points_state_v12' || e.key === 'pg_deleted_station_ids_v1') {
        state.officialPoints = await fetchOfficialPoints();
        updateNavBadges();
        if (state.currentTab === 'stations') renderStations();
        else if (state.currentTab === 'reports') renderReports();
        else if (state.currentTab === 'overview') renderOverview();
      }
    });
    try {
      const bcPts = new BroadcastChannel('pg_points_sync');
      bcPts.onmessage = async msg => {
        if (msg?.data?.type === 'POINTS_UPDATED') {
          state.officialPoints = await fetchOfficialPoints();
          updateNavBadges();
          if (state.currentTab === 'stations') renderStations();
          else if (state.currentTab === 'reports') renderReports();
          else if (state.currentTab === 'overview') renderOverview();
        }
      };
    } catch {}
  }
}
