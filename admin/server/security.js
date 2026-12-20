/**
 * PrakanGuard Admin Command Center - Request security helpers
 *
 * - Host header allowlist (blocks DNS rebinding against the loopback server)
 * - Optional bearer token (ADMIN_API_TOKEN), compared in constant time
 * - Input sanitizers for data that arrives from untrusted channels
 */
const crypto = require('crypto');

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function hostnameOf(hostHeader) {
  const h = String(hostHeader || '').toLowerCase().trim();
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1);
  return h.split(':')[0];
}

/** Extra hostnames can be allowed with ADMIN_ALLOWED_HOSTS=host1,host2 */
function buildAllowedHosts() {
  const extra = String(process.env.ADMIN_ALLOWED_HOSTS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...LOOPBACK_HOSTS, ...extra]);
}

const ALLOWED_HOSTS = buildAllowedHosts();

function isHostAllowed(req) {
  return ALLOWED_HOSTS.has(hostnameOf(req.headers.host));
}

function isLoopbackBind(host) {
  return LOOPBACK_HOSTS.has(String(host || '').toLowerCase());
}

function tokenConfigured() {
  return Boolean(process.env.ADMIN_API_TOKEN && process.env.ADMIN_API_TOKEN.length >= 24);
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function isTokenValid(req) {
  if (!tokenConfigured()) return false;
  const header = String(req.headers.authorization || '');
  const m = header.match(/^Bearer\s+(.+)$/i);
  return Boolean(m) && safeEqual(m[1].trim(), process.env.ADMIN_API_TOKEN);
}

/** Mutating requests must be JSON, which forces a CORS preflight from browsers. */
function isJsonRequest(req) {
  return /^application\/json\b/i.test(String(req.headers['content-type'] || ''));
}

/* ------------------------------------------------------------------ sanitizers */

const ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;

function str(v, max) {
  return String(v == null ? '' : v)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .slice(0, max);
}

function num(v, min, max, fallback = null) {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

function safePhotoUrl(v) {
  const s = String(v || '').trim();
  if (/^https:\/\/[^\s"'<>]{1,500}$/i.test(s)) return s;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]{1,2000000}$/i.test(s)) return s;
  return '';
}

/** Returns a clean report object or null. Unapproved and unresolved by default. */
function sanitizeIncomingReport(r) {
  if (!r || typeof r !== 'object' || !ID_RE.test(String(r.id || ''))) return null;
  const lat = num(r.lat, -90, 90);
  const lng = num(r.lng, -180, 180);
  if (lat === null || lng === null) return null;
  return {
    id: String(r.id),
    hazardType: r.hazardType === 'hail' ? 'hail' : 'flood',
    name: str(r.name, 120),
    subdistrict: str(r.subdistrict, 80),
    district: str(r.district, 80),
    lat,
    lng,
    bodyLevel: str(r.bodyLevel, 40),
    bodyLevelLabel: str(r.bodyLevelLabel, 80),
    depthCm: num(r.depthCm, 0, 500, null),
    depthRange: str(r.depthRange, 40),
    level: num(r.level, 1, 3, 2),
    trafficStatus: str(r.trafficStatus, 160),
    cause: str(r.cause, 200),
    reporterName: str(r.reporterName, 80),
    photoUrl: safePhotoUrl(r.photoUrl || r.photo_url),
    isApproved: false,
    isResolved: false,
    timestamp: num(r.timestamp, 0, 8.64e15, Date.now()),
    reportedAt: str(r.reportedAt, 40)
  };
}

function sanitizeIncomingFeedback(f) {
  if (!f || typeof f !== 'object' || !ID_RE.test(String(f.id || ''))) return null;
  const message = str(f.message, 1000).trim();
  if (!message) return null;
  return {
    id: String(f.id),
    category: str(f.category, 32) || 'suggestion',
    categoryLabel: str(f.categoryLabel, 64) || 'ทั่วไป',
    rating: Math.min(5, Math.max(1, parseInt(f.rating, 10) || 5)),
    message,
    senderName: str(f.senderName, 80) || 'ประชาชนทั่วไป',
    contact: str(f.contact, 80) || '-',
    adminNote: '',
    isRead: false,
    submittedAt: str(f.submittedAt, 60),
    timestamp: num(f.timestamp, 0, 8.64e15, Date.now())
  };
}

module.exports = {
  isHostAllowed,
  isLoopbackBind,
  tokenConfigured,
  isTokenValid,
  isJsonRequest,
  sanitizeIncomingReport,
  sanitizeIncomingFeedback
};
