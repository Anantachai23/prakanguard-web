/**
 * PrakanGuard Admin — core helpers (DOM, icons, toast, dialogs, formatters, normalizers)
 */
import { DISTRICTS } from './config.js';

/* ------------------------------------------------------------------ DOM */
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.entries(v).forEach(([dk, dv]) => (node.dataset[dk] = dv));
    else node.setAttribute(k, v === true ? '' : v);
  }
  const append = (c) => {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) c.forEach(append);
    else node.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  children.forEach(append);
  return node;
}

/** CSV cell: quotes the value and neutralises spreadsheet formulas (CSV injection). */
export function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------------------------------------------------------------- Icons (Unified Flaticon UIcons) */
const FLATICON_MAP = {
  dashboard: 'fi-rr-dashboard',
  flood: 'fi-rr-house-flood',
  message: 'fi-rr-comment-dots',
  users: 'fi-rr-users-alt',
  megaphone: 'fi-sr-megaphone',
  trash: 'fi-rr-trash',
  shield: 'fi-rr-shield-check',
  settings: 'fi-rr-settings',
  refresh: 'fi-rr-rotate-right',
  logout: 'fi-rr-sign-out-alt',
  sun: 'fi-sr-sun',
  moon: 'fi-sr-moon',
  search: 'fi-rr-search',
  x: 'fi-rr-cross-small',
  check: 'fi-rr-check',
  checkCircle: 'fi-sr-check-circle',
  eye: 'fi-rr-eye',
  eyeOff: 'fi-rr-eye-crossed',
  clock: 'fi-rr-clock',
  pin: 'fi-sr-marker',
  phone: 'fi-rr-mobile-notch',
  monitor: 'fi-rr-computer',
  activity: 'fi-rr-pulse',
  lock: 'fi-rr-lock',
  user: 'fi-rr-user',
  download: 'fi-rr-download',
  upload: 'fi-rr-upload',
  restore: 'fi-rr-undo',
  alert: 'fi-rr-triangle-warning',
  info: 'fi-rr-info',
  image: 'fi-rr-picture',
  star: 'fi-sr-star',
  send: 'fi-rr-paper-plane',
  database: 'fi-rr-database',
  menu: 'fi-rr-menu-burger',
  wifi: 'fi-rr-wifi',
  globe: 'fi-rr-globe',
  map: 'fi-rr-map',
  copy: 'fi-rr-copy',
  compass: 'fi-rr-compass-alt',
  plus: 'fi-rr-plus',
  edit: 'fi-rr-edit',
  rain: 'fi-rr-cloud-rain',
  temp: 'fi-rr-temperature-high',
  bell: 'fi-rr-bell',
  volume: 'fi-rr-volume',
  mute: 'fi-rr-volume-mute',
  external: 'fi-rr-arrow-up-right-from-square',
  arrowRight: 'fi-rr-arrow-right',
  sliders: 'fi-rr-sliders-h'
};

export function icon(name, size = 18, cls = '') {
  const fiClass = FLATICON_MAP[name] || 'fi-rr-apps';
  return `<i class="fi ${fiClass} ico pg-uicon ${cls}" style="font-size:${size}px;width:${size}px;height:${size}px;display:inline-flex;align-items:center;justify-content:center;line-height:1;" aria-hidden="true"></i>`;
}

/* ---------------------------------------------------------------- Toast */
let toastHost;
export function toast(message, type = 'info', ms = 3600) {
  if (!toastHost) {
    toastHost = h('div', { class: 'toast-host', 'aria-live': 'polite' });
    document.body.appendChild(toastHost);
  }
  const ic = { success: 'checkCircle', error: 'alert', warning: 'alert', info: 'info' }[type] || 'info';
  const node = h('div', { class: `toast toast-${type}` },
    h('span', { class: 'toast-ic', html: icon(ic, 18) }),
    h('span', { class: 'toast-msg' }, message)
  );
  toastHost.appendChild(node);
  requestAnimationFrame(() => node.classList.add('show'));
  setTimeout(() => {
    node.classList.remove('show');
    setTimeout(() => node.remove(), 300);
  }, ms);
}

/* -------------------------------------------------------------- Dialogs */
/** กล่องยืนยันแบบทางการและสวยงามระดับศูนย์บัญชาการภาครัฐ */
export function confirmDialog({ 
  title, 
  message, 
  confirmText = 'ยืนยัน', 
  cancelText = 'ยกเลิก', 
  tone = 'danger', 
  icon: ic = 'trash', 
  details = null,
  badge = null 
}) {
  return new Promise((resolve) => {
    try {
      if (tone === 'danger' || tone === 'warning') playWarningSound();
      else playNavClickSound();
    } catch (e) {}

    const overlay = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true' });
    const done = (val) => {
      document.removeEventListener('keydown', onKey);
      overlay.classList.remove('show');
      setTimeout(() => overlay.remove(), 240);
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') done(false);
    };

    const okBtn = h('button', { 
      class: `dialog-btn btn-confirm tone-${tone}`, 
      onclick: () => done(true) 
    }, 
      h('span', { class: 'dialog-btn-icon', html: icon(tone === 'danger' ? 'alert' : 'check', 16) }),
      h('span', {}, confirmText)
    );

    const cancelBtn = h('button', { 
      class: 'dialog-btn btn-cancel', 
      onclick: () => done(false) 
    }, 
      h('span', { class: 'dialog-btn-icon', html: icon('x', 16) }),
      h('span', {}, cancelText)
    );

    // Official Tone Labels & Badges
    const toneBadgeText = badge || (
      tone === 'danger' ? 'ยืนยันการดำเนินการสำคัญ' :
      tone === 'warning' ? 'แจ้งเตือนความปลอดภัย' :
      tone === 'success' ? 'บันทึกการเปลี่ยนแปลง' : 'คำสั่งควบคุมระบบ'
    );

    // Format message: If message contains quotes e.g. "หน้าสถานีตำรวจภูธรบางเสาธง"
    // format it with a styled callout quote tag for extreme clarity and elegance
    const messageNode = h('div', { class: 'dialog-msg' });
    if (typeof message === 'string' && message.includes('"')) {
      const parts = message.split('"');
      parts.forEach((part, idx) => {
        if (idx % 2 === 1) {
          messageNode.appendChild(h('span', { class: 'dialog-highlight' }, `"${part}"`));
        } else if (part) {
          messageNode.appendChild(document.createTextNode(part));
        }
      });
    } else {
      messageNode.textContent = message;
    }

    const card = h('div', { class: `dialog tone-${tone}` },
      // Locked Top Status Pill & Close X
      h('div', { class: 'dialog-header-bar' },
        h('div', { class: `dialog-pill tone-${tone}` },
          h('span', { class: 'dialog-pill-dot' }),
          h('span', {}, toneBadgeText)
        ),
        h('button', {
          class: 'dialog-close-btn',
          'aria-label': 'ปิด',
          onclick: () => done(false),
          html: icon('x', 15)
        })
      ),

      // Scrollable Middle Content
      h('div', { class: 'dialog-scroll-body' },
        h('div', { class: `dialog-icon-emblem tone-${tone}` },
          h('div', { class: 'dialog-icon-inner', html: icon(ic, 28) })
        ),
        h('h3', { class: 'dialog-title' }, title),
        messageNode,
        details ? h('div', { class: 'dialog-details' }, details) : null
      ),

      // Locked Action Buttons Bar
      h('div', { class: 'dialog-actions' },
        cancelBtn,
        okBtn
      )
    );

    overlay.appendChild(card);
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) done(false); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
    requestAnimationFrame(() => { overlay.classList.add('show'); okBtn.focus(); });
  });
}

/** หน้าต่างรายละเอียดทั่วไป (โมดอลทางการ) */
export function openModal({ title, subtitle = '', body, footer = null, width = 760, onClose = null }) {
  const overlay = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true' });
  const close = () => {
    document.removeEventListener('keydown', onKey);
    overlay.classList.remove('show');
    setTimeout(() => overlay.remove(), 240);
    if (onClose) onClose();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const card = h('div', { class: 'modal', style: { maxWidth: width + 'px' } },
    h('div', { class: 'modal-head' },
      h('div', {},
        h('div', { class: 'modal-badge' }, 
          h('span', { class: 'status-dot pulse' }),
          'ศูนย์บัญชาการสถานการณ์น้ำสมุทรปราการ'
        ),
        h('h3', { class: 'modal-title' }, title),
        subtitle ? h('div', { class: 'modal-sub' }, subtitle) : null
      ),
      h('button', { class: 'modal-close-btn', 'aria-label': 'ปิด', onclick: close, html: icon('x', 18) })
    ),
    h('div', { class: 'modal-body' }, body),
    footer ? h('div', { class: 'modal-foot' }, footer) : null
  );
  overlay.appendChild(card);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('show'));
  return { close, card };
}

const LS_AUDIO_MUTED = 'pg_admin_audio_muted';
export function isAudioMuted() {
  try { return localStorage.getItem(LS_AUDIO_MUTED) === 'true'; } catch { return false; }
}
export function setAudioMuted(muted) {
  try { localStorage.setItem(LS_AUDIO_MUTED, muted ? 'true' : 'false'); } catch {}
}

/** เสียงเอฟเฟกต์กระดิ่งเมื่อกดอนุมัติรายงานสำเร็จ (Web Audio API 100% Offline ไม่ต้องพึ่งไฟล์ภายนอก) */
export function playApprovalChime() {
  if (isAudioMuted()) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;

    // Note 1: 587.33 Hz (D5)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now);
    gain1.gain.setValueAtTime(0, now);
    gain1.gain.linearRampToValueAtTime(0.25, now + 0.02);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.35);

    // Note 2: 880.00 Hz (A5)
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880.00, now + 0.08);
    gain2.gain.setValueAtTime(0, now + 0.08);
    gain2.gain.linearRampToValueAtTime(0.3, now + 0.11);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.08);
    osc2.stop(now + 0.45);

    // Note 3: 1174.66 Hz (D6) - Joyful high chime!
    const osc3 = ctx.createOscillator();
    const gain3 = ctx.createGain();
    osc3.type = 'triangle';
    osc3.frequency.setValueAtTime(1174.66, now + 0.16);
    gain3.gain.setValueAtTime(0, now + 0.16);
    gain3.gain.linearRampToValueAtTime(0.35, now + 0.20);
    gain3.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);
    osc3.connect(gain3);
    gain3.connect(ctx.destination);
    osc3.start(now + 0.16);
    osc3.stop(now + 0.85);
  } catch (e) {
    console.warn('Audio playback error', e);
  }
}

/** เสียงคลิกปุ่ม / สลับแท็บ / ฟิลเตอร์ (Soft UI Pop) */
export function playNavClickSound() {
  if (isAudioMuted()) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(750, now);
    osc.frequency.exponentialRampToValueAtTime(380, now + 0.05);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  } catch (_) {}
}

/** เสียงรีเฟรชข้อมูล (Futuristic Cyber Sweep & Radar Pulse) */
export function playRefreshSound() {
  if (isAudioMuted()) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;

    // Tone 1: Cyber frequency rise
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(260, now);
    osc1.frequency.exponentialRampToValueAtTime(1020, now + 0.18);
    gain1.gain.setValueAtTime(0.18, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.20);

    // Tone 2: Harmonic digital shimmer
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(520, now);
    osc2.frequency.exponentialRampToValueAtTime(1480, now + 0.16);
    gain2.gain.setValueAtTime(0.09, now);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now);
    osc2.stop(now + 0.18);
  } catch (_) {}
}

/** เสียงเมื่อซิงค์ข้อมูลสดสำเร็จ (Positive Digital Sync Harmonic) */
export function playSyncSuccessChime() {
  if (isAudioMuted()) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;
    [659.25, 880, 1318.51].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.04);
      gain.gain.setValueAtTime(0.12, now + idx * 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.04 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.04);
      osc.stop(now + idx * 0.04 + 0.24);
    });
  } catch (_) {}
}

/** เสียงเปลี่ยนธีม (Mechanical Click) */
export function playThemeSound() {
  if (isAudioMuted()) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(540, now);
    osc.frequency.linearRampToValueAtTime(720, now + 0.06);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  } catch (_) {}
}

/** เสียงแจ้งเตือน/ลบ/ถอนอนุมัติ (Alert Tone) */
export function playWarningSound() {
  if (isAudioMuted()) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.linearRampToValueAtTime(260, now + 0.14);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  } catch (_) {}
}

/** เสียงแจ้งเตือนข้อความ/รายงานใหม่เข้ามา (Melodic Notification Chime) */
export function playNotificationAlertSound() {
  if (isAudioMuted()) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;

    // Bell chime 1: G5 (783.99 Hz)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(783.99, now);
    gain1.gain.setValueAtTime(0, now);
    gain1.gain.linearRampToValueAtTime(0.28, now + 0.02);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.38);

    // Bell chime 2: C6 (1046.50 Hz)
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(1046.50, now + 0.1);
    gain2.gain.setValueAtTime(0, now + 0.1);
    gain2.gain.linearRampToValueAtTime(0.32, now + 0.12);
    gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.1);
    osc2.stop(now + 0.65);
  } catch (_) {}
}

/** ป็อบอัพเด้งสวยงามเมื่อกดอนุมัติจุดน้ำท่วม */
export function showApprovalSuccessDialog({ title = 'อนุมัติรายงานขึ้นแผนที่สำเร็จ!', reportName = '', district = '', count = 1 }) {
  const overlay = h('div', { 
    class: 'overlay', 
    role: 'dialog', 
    'aria-modal': 'true',
    style: {
      backdropFilter: 'blur(8px)',
      backgroundColor: 'rgba(15, 23, 42, 0.72)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 100000
    }
  });

  const closeDialog = () => {
    overlay.classList.remove('show');
    overlay.style.opacity = '0';
    overlay.style.transition = 'opacity 0.25s ease-out';
    setTimeout(() => overlay.remove(), 260);
  };

  const card = h('div', { 
    class: 'approval-popup-card',
    style: {
      background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 100%)',
      border: '1.5px solid rgba(34, 197, 94, 0.45)',
      borderRadius: '24px',
      padding: '28px 24px',
      maxWidth: '430px',
      width: '90%',
      textAlign: 'center',
      boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.65), 0 0 35px rgba(34, 197, 94, 0.22)',
      color: '#f8fafc',
      animation: 'pgApprovalBounceIn 0.42s cubic-bezier(0.16, 1, 0.3, 1) forwards'
    }
  },
    // Mascot logo & Animated Check Halo
    h('div', { 
      style: {
        position: 'relative',
        width: '82px',
        height: '82px',
        margin: '0 auto 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center'
      } 
    },
      h('img', {
        src: './assets/img/logo.png',
        alt: 'PrakanGuard Logo',
        style: {
          width: '78px',
          height: '78px',
          borderRadius: '50%',
          objectFit: 'cover',
          border: '2.5px solid #22c55e',
          boxShadow: '0 0 26px rgba(34, 197, 94, 0.45)'
        }
      }),
      h('div', {
        style: {
          position: 'absolute',
          bottom: '-2px',
          right: '-2px',
          width: '30px',
          height: '30px',
          borderRadius: '50%',
          background: 'linear-gradient(135deg, #22c55e 0%, #16a34a 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#ffffff',
          fontSize: '16px',
          fontWeight: '600',
          boxShadow: '0 4px 12px rgba(22, 163, 74, 0.6)',
          border: '2px solid #0f172a'
        }
      }, '✓')
    ),
    // Title
    h('h3', { 
      style: {
        fontSize: '20px',
        fontWeight: '600',
        color: '#ffffff',
        margin: '0 0 6px',
        letterSpacing: '-0.01em'
      } 
    }, title),
    // Subtitle
    h('p', { 
      style: {
        fontSize: '13px',
        color: '#94a3b8',
        margin: '0 0 16px',
        lineHeight: '1.5'
      } 
    }, count > 1 ? `อนุมัติข้อมูลจำนวน ${count} รายการขึ้นบนแผนที่ประชาชนเรียบร้อยแล้ว` : 'ข้อมูลได้รับการยืนยันและอัปเดตขึ้นบนแผนที่สาธารณะทันทีเรียบร้อย'),
    // Report Detail Card
    reportName ? h('div', {
      style: {
        background: 'rgba(16, 185, 129, 0.08)',
        border: '1px solid rgba(16, 185, 129, 0.25)',
        borderRadius: '12px',
        padding: '12px 14px',
        marginBottom: '18px',
        textAlign: 'left'
      }
    },
      h('div', { style: { fontSize: '11px', color: '#34d399', fontWeight: '500', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '5px' }, html: `${icon('pin', 12)} <span>จุดที่อนุมัติขึ้นแผนที่สาธารณะ</span>` }),
      h('div', { style: { fontSize: '14px', fontWeight: '500', color: '#f1f5f9' } }, reportName),
      district ? h('div', { style: { fontSize: '12px', color: '#94a3b8', marginTop: '2px' } }, `อ.${district}`) : null
    ) : null,
    // Action Button
    h('button', {
      class: 'btn btn-success',
      style: {
        width: '100%',
        padding: '12px',
        fontSize: '14px',
        fontWeight: '500',
        borderRadius: '14px',
        cursor: 'pointer',
        background: 'linear-gradient(135deg, #22c55e 0%, #15803d 100%)',
        border: 'none',
        color: '#ffffff',
        boxShadow: '0 8px 20px -4px rgba(34, 197, 94, 0.5)'
      },
      onclick: closeDialog
    }, 'ตกลง')
  );

  overlay.appendChild(card);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeDialog();
  });
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('show'));

  // Auto close after 4.5s
  setTimeout(closeDialog, 4500);
}

/* ------------------------------------------------------------ Formatters */
const TZ = 'Asia/Bangkok';
const fmtDT = new Intl.DateTimeFormat('th-TH', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const fmtTime = new Intl.DateTimeFormat('th-TH', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const fmtDate = new Intl.DateTimeFormat('th-TH', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });
const fmtHM = new Intl.DateTimeFormat('th-TH', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });

export const dateTime = (v) => {
  if (!v) return '—';
  try {
    if (typeof v === 'string' && (v.includes('เวลา') || v.includes('น.'))) return v;
    let d;
    if (typeof v === 'number') {
      d = new Date(v < 1e11 ? v * 1000 : v);
    } else {
      d = new Date(v);
    }
    if (!isNaN(d.getTime())) return fmtDT.format(d) + ' น.';
  } catch (_) {}
  return String(v);
};
export const timeOnly = (v) => (v ? fmtTime.format(new Date(v)) : '—');
export const longDate = (v) => fmtDate.format(new Date(v));
export const hm = (v) => fmtHM.format(new Date(v));
export const nf = (n) => Number(n || 0).toLocaleString('th-TH');

export function duration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} วินาที`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} นาที ${String(s % 60).padStart(2, '0')} วินาที`;
  const hr = Math.floor(m / 60);
  return `${hr} ชม. ${m % 60} นาที`;
}

export function timeAgo(v, now = Date.now()) {
  const d = Math.max(0, now - new Date(v).getTime());
  if (d < 45e3) return 'เมื่อสักครู่';
  if (d < 3600e3) return `${Math.round(d / 60e3)} นาทีที่แล้ว`;
  if (d < 86400e3) return `${Math.round(d / 3600e3)} ชั่วโมงที่แล้ว`;
  return `${Math.round(d / 86400e3)} วันที่แล้ว`;
}

/** เริ่มต้นวันตามเวลาไทย (UTC+7) */
export function startOfBangkokDay(now = new Date()) {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return new Date(`${ymd}T00:00:00+07:00`);
}

export function downloadFile(content, fileName, mime) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ------------------------------------------------------------ Normalizers */
export const PAGE_MAIN = 'PrakanGuard | ระบบสารสนเทศและเฝ้าระวังอุทกภัย จ.สมุทรปราการ';
export const PAGES = [PAGE_MAIN, 'ข้อเสนอแนะ', 'รายงานน้ำท่วม', 'AI CHATBOT'];

/** แปลงชื่อหน้าที่เก็บมาให้เหลือเพียง 4 หน้าตามที่กำหนด */
export function normPage(raw) {
  const s = String(raw || '');
  if (/ข้อเสนอแนะ/.test(s)) return 'ข้อเสนอแนะ';
  if (/รายงานน้ำท่วม|แจ้งจุดท่วม|รายงาน/.test(s)) return 'รายงานน้ำท่วม';
  if (/chat/i.test(s)) return 'AI CHATBOT';
  return PAGE_MAIN;
}

/**
 * อำเภอของผู้ใช้จาก GPS
 * return { kind: 'district' | 'off' | 'outside' | 'pending', name, label }
 */
export function normDistrict(raw, gpsStatus = null, ageMs = 0) {
  const s = String(raw || '');
  const gs = String(gpsStatus || '').toLowerCase();
  const off = { kind: 'off', name: 'ปิด GPS', label: 'ปิด GPS' };
  const outside = { kind: 'outside', name: 'นอกจังหวัด', label: 'ผู้ใช้อยู่นอกขอบเขตจังหวัด' };
  const pending = () => (ageMs > 90 * 1000 ? off : { kind: 'pending', name: 'กำลังระบุตำแหน่ง', label: 'กำลังระบุตำแหน่ง…' });

  if (gs === 'denied') return off;
  if (gs === 'outside') return outside;
  if (gs === 'pending') return pending();

  if (/GPS|ไม่ได้เปิด/.test(s)) return off;
  if (/กำลังระบุ/.test(s)) return pending();
  if (/ไม่ได้อยู่|นอก/.test(s)) return outside;

  const clean = s.replace(/^อ\./, '').replace(/^อำเภอ/, '').trim();
  if (clean === 'เมือง') return { kind: 'district', name: 'เมืองสมุทรปราการ', label: 'อ.เมืองสมุทรปราการ' };
  const hit = DISTRICTS.find((d) => d === clean || d.includes(clean) || clean.includes(d));
  if (hit && clean) return { kind: 'district', name: hit, label: 'อ.' + hit };
  return off; // ไม่มีข้อมูลตำแหน่งที่ยืนยันได้ → ถือว่าไม่มี GPS
}

/** เกณฑ์ระดับน้ำ 3 ระดับ ตรงกับปุ่มรายงานบนเว็บหลัก */
export const LEVELS = {
  0: { level: 0, label: 'แห้งปกติ', range: '0 ซม.', tone: 'neutral' },
  1: { level: 1, label: 'เฝ้าระวัง', range: '5 - 20 ซม.', tone: 'ok' },
  2: { level: 2, label: 'ปานกลาง', range: '21 - 50 ซม.', tone: 'warn' },
  3: { level: 3, label: 'วิกฤต', range: 'มากกว่า 50 ซม.', tone: 'danger' }
};
export function levelInfo(r) {
  const d = Number(r.depth_cm ?? r.depthCm);
  if (isFinite(d) && d === 0 && (r.is_resolved || r.isResolved || r.autoRemovedBecauseDry || r.waterTrend === 'dry')) {
    return LEVELS[0];
  }
  let lv = isFinite(d) && d > 0 ? (d > 50 ? 3 : d >= 21 ? 2 : 1) : Number(r.level);
  if (![1, 2, 3].includes(lv)) {
    lv = 1;
  }
  return LEVELS[lv];
}

/** จัดกลุ่มอุปกรณ์สำหรับแผนภาพวงกลม */
export function classifyDevice(raw) {
  const s = String(raw || '').trim();
  const l = s.toLowerCase();
  if (/ipad|แท็บเล็ต|tablet/.test(l)) return { group: 'แท็บเล็ต', kind: 'tablet' };
  if (/iphone/.test(l)) return { group: 'iPhone', kind: 'mobile' };
  if (/samsung|galaxy|^sm-/.test(l)) return { group: 'Samsung', kind: 'mobile' };
  if (/oppo|cph\d/.test(l)) return { group: 'OPPO', kind: 'mobile' };
  if (/vivo/.test(l)) return { group: 'Vivo', kind: 'mobile' };
  if (/xiaomi|redmi|poco/.test(l)) return { group: 'Xiaomi / Redmi', kind: 'mobile' };
  if (/huawei|honor/.test(l)) return { group: 'Huawei / Honor', kind: 'mobile' };
  if (/realme|rmx/.test(l)) return { group: 'Realme', kind: 'mobile' };
  if (/^pc$|desktop|windows|macintosh|linux|^mac/.test(l)) return { group: 'PC', kind: 'desktop' };
  return { group: 'สมาร์ตโฟนอื่นๆ', kind: 'mobile' };
}

export function deviceLabel(raw) {
  const s = String(raw || '').trim();
  if (!s) return 'ไม่ระบุ';
  if (/^mobile$/i.test(s)) return 'สมาร์ตโฟน (ไม่ระบุรุ่น)';
  if (/^desktop$/i.test(s)) return 'PC';
  return s;
}

export function parseDeviceAndIp(rawDevice, rawIp) {
  let ip = rawIp || null;
  let dev = String(rawDevice || '').trim();
  const match = dev.match(/\[IP:\s*([^\]]+)\]/i) || dev.match(/\(([\d\.:a-fA-F]+)\)/);
  if (match) {
    if (!ip) ip = match[1].trim();
    dev = dev.replace(match[0], '').trim();
  }
  return { device: dev || 'PC', ip: ip || '—' };
}

export const shortId = (id) => String(id || '').replace(/^v-/, '').slice(0, 12).toUpperCase();
