/**
 * PrakanGuard Automated Official Flood & Weather Sync Engine — Backend Proxy & Cache
 * Endpoint: /api/official-flood
 *
 * Replaces expired Traffy Fondue v1 complaint endpoint (HTTP 404) with:
 * 1. Live Supabase approved & unresolved Samut Prakan flood reports (with Geo-boundary guard)
 * 2. Open-Meteo Multi-Coordinate live telemetry for all 6 Districts
 * 3. 180s In-Memory Cache & SHA-256 Change Detection stamp
 */

import crypto from 'crypto';
import { isPointInSamutPrakan, detectDistrictForCoordinates } from '../src/data/samutPrakanBoundary.js';

const CACHE_TTL_MS = 180 * 1000;
let cacheStore = {
  timestamp: 0,
  data: null
};

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://uyszfmcumloxwuojmndy.supabase.co').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_Y73zrfwvP8NnXyjJ5q6bSA_xYqU0jF7';

const BLOCKED_TEST_IDS = new Set([
  'test-check-insert',
  'test-inspect-1792700165089',
  'zz-sec-probe-1792736969'
]);

const DISTRICTS_CONFIG = [
  { key: 'เมือง', name: 'เมืองสมุทรปราการ', lat: 13.5991, lng: 100.5998 },
  { key: 'บางพลี', name: 'บางพลี', lat: 13.6052, lng: 100.7088 },
  { key: 'บางบ่อ', name: 'บางบ่อ', lat: 13.5843, lng: 100.8492 },
  { key: 'บางเสาธง', name: 'บางเสาธง', lat: 13.6046, lng: 100.8187 },
  { key: 'พระประแดง', name: 'พระประแดง', lat: 13.6586, lng: 100.5332 },
  { key: 'พระสมุทรเจดีย์', name: 'พระสมุทรเจดีย์', lat: 13.5516, lng: 100.5845 }
];

function decodeWeatherCode(code) {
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

function isBlockedTestReport(item) {
  if (!item || typeof item !== 'object') return true;
  const idLower = String(item.id || '').trim().toLowerCase();
  const nameLower = String(item.name || '').trim().toLowerCase();
  if (BLOCKED_TEST_IDS.has(idLower)) return true;
  if (idLower.startsWith('test-') || idLower.startsWith('zz-sec-probe')) return true;
  if (nameLower.includes('security-probe') || nameLower.includes('ทดสอบระบบ') || nameLower.includes('ทดสอบเช็ค')) return true;
  if (nameLower.includes('????') || String(item.district || '').includes('????')) return true;
  return false;
}

/**
 * Fetch authentic active/approved flood incidents from Supabase Database
 */
async function fetchOfficialFloodPoints() {
  const floodPoints = [];
  try {
    const query = 'reports?is_approved=eq.true&is_resolved=eq.false&select=id,hazard_type,name,subdistrict,district,lat,lng,depth_cm,level,traffic_status,reported_at,timestamp&order=timestamp.desc.nullslast&limit=100';
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${query}`, {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(4500)
    });
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows)) {
        rows.forEach((row) => {
          if (isBlockedTestReport(row)) return;
          const lat = Number(row.lat);
          const lng = Number(row.lng);
          if (!Number.isFinite(lat) || !Number.isFinite(lng) || !isPointInSamutPrakan(lat, lng)) return;
          const detectedDistrict = detectDistrictForCoordinates(lat, lng) || row.district || 'สมุทรปราการ';
          floodPoints.push({
            id: String(row.id),
            ticket_id: String(row.id),
            hazardType: row.hazard_type || 'flood',
            name: row.name || 'จุดรายงานน้ำท่วม',
            description: row.traffic_status || row.name || 'จุดรายงานสถานการณ์น้ำ',
            district: detectedDistrict,
            subdistrict: row.subdistrict || '',
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            depthCm: Number(row.depth_cm) || 0,
            level: Number(row.level) || 1,
            state: 'active',
            timestamp: row.reported_at || row.timestamp || new Date().toISOString(),
            source: 'Supabase Citizen Telemetry'
          });
        });
      }
    }
  } catch (_) {}

  return floodPoints;
}

/**
 * Fetch Live Weather for 6 Districts from Open-Meteo API
 */
async function fetchOfficialWeather() {
  const lats = DISTRICTS_CONFIG.map(d => d.lat).join(',');
  const lngs = DISTRICTS_CONFIG.map(d => d.lng).join(',');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lngs}&current=temperature_2m,precipitation,weather_code&hourly=precipitation_probability&forecast_days=1&timezone=Asia%2FBangkok`;

  const districtsResult = {};
  let totalTemp = 0;
  let maxRainProb = 0;
  let maxPrecipMm = 0;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const data = await res.json();
      const list = Array.isArray(data) ? data : [data];

      list.forEach((item, index) => {
        const cfg = DISTRICTS_CONFIG[index];
        if (!cfg) return;

        const temp = item.current ? Math.round(item.current.temperature_2m * 10) / 10 : 30.0;
        const precipMm = item.current ? Number(item.current.precipitation || 0) : 0;
        const weatherCode = item.current ? item.current.weather_code : 2;

        let rainProb = 20;
        if (item.hourly && Array.isArray(item.hourly.precipitation_probability)) {
          const probs = item.hourly.precipitation_probability.slice(0, 24).filter(v => v !== null && !isNaN(v));
          if (probs.length > 0) {
            rainProb = Math.max(...probs);
          }
        }

        totalTemp += temp;
        if (rainProb > maxRainProb) maxRainProb = rainProb;
        if (precipMm > maxPrecipMm) maxPrecipMm = precipMm;

        const info = {
          key: cfg.key,
          name: cfg.name,
          lat: cfg.lat,
          lng: cfg.lng,
          temp,
          tempFormatted: `${temp.toFixed(1)}°C`,
          precipitation_mm: precipMm,
          rain_prob: rainProb,
          rain_prob_formatted: `${rainProb}%`,
          weather_code: weatherCode,
          weather_description: decodeWeatherCode(weatherCode)
        };

        districtsResult[cfg.key] = info;
        districtsResult[cfg.name] = info;
      });
    } else {
      throw new Error(`Open-Meteo HTTP ${res.status}`);
    }
  } catch (_) {
    DISTRICTS_CONFIG.forEach(cfg => {
      const info = {
        key: cfg.key,
        name: cfg.name,
        lat: cfg.lat,
        lng: cfg.lng,
        temp: 30.0,
        tempFormatted: '30.0°C',
        precipitation_mm: 0,
        rain_prob: 20,
        rain_prob_formatted: '20%',
        weather_code: 2,
        weather_description: 'ท้องฟ้าโปร่ง มีเมฆบางส่วน'
      };
      districtsResult[cfg.key] = info;
      districtsResult[cfg.name] = info;
    });
    totalTemp = 30.0 * DISTRICTS_CONFIG.length;
    maxRainProb = 20;
  }

  const avgTemp = DISTRICTS_CONFIG.length > 0 ? (totalTemp / DISTRICTS_CONFIG.length).toFixed(1) : '30.0';

  return {
    province: 'สมุทรปราการ',
    temperature_2m: parseFloat(avgTemp),
    precipitation_mm: maxPrecipMm,
    precipitation_probability: maxRainProb,
    weather_code: maxPrecipMm >= 2 ? 61 : (maxRainProb >= 60 ? 80 : 2),
    weather_description: decodeWeatherCode(maxPrecipMm >= 2 ? 61 : (maxRainProb >= 60 ? 80 : 2)),
    districts: districtsResult
  };
}

function computeVersionStamp(floodPoints, weather) {
  const sortedPoints = [...floodPoints].sort((a, b) => String(a.ticket_id).localeCompare(String(b.ticket_id)));
  const pointsDigest = sortedPoints.map(p => `${p.ticket_id}:${p.lat}:${p.lng}:${p.depthCm || 0}:${p.state || ''}`).join('|');

  const weatherDistricts = weather?.districts || {};
  const weatherDigest = DISTRICTS_CONFIG.map(cfg => {
    const d = weatherDistricts[cfg.key] || {};
    return `${cfg.key}:${d.temp || 0}:${d.rain_prob || 0}:${d.precipitation_mm || 0}`;
  }).join(';');

  return crypto.createHash('sha256').update(`${pointsDigest}###${weatherDigest}`).digest('hex').substring(0, 16);
}

export function getCorsOrigin(req) {
  const origin = (req.headers && (req.headers.origin || req.headers.Origin)) || '';
  const allowed = [
    'https://prakanguard-web.vercel.app',
    'https://prakanguard.vercel.app',
    'http://localhost:5173',
    'http://localhost:3000',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:3000'
  ];
  if (allowed.includes(origin) || /^https:\/\/prakanguard[a-z0-9-]*\.vercel\.app$/i.test(origin)) {
    return origin;
  }
  return 'https://prakanguard-web.vercel.app';
}

export default async function handler(req, res) {
  const safeOrigin = getCorsOrigin(req);
  const headers = {
    'Access-Control-Allow-Origin': safeOrigin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
    'Content-Type': 'application/json; charset=utf-8'
  };

  if (req.method === 'OPTIONS') {
    if (res && res.writeHead) {
      res.writeHead(204, headers);
      res.end();
      return;
    }
    return new Response(null, { status: 204, headers });
  }

  const now = Date.now();
  const cacheAgeMs = now - cacheStore.timestamp;

  if (cacheStore.data && cacheAgeMs < CACHE_TTL_MS) {
    const payload = {
      ...cacheStore.data,
      fromCache: true,
      cacheAgeSeconds: Math.floor(cacheAgeMs / 1000),
      cacheTtlSeconds: Math.floor((CACHE_TTL_MS - cacheAgeMs) / 1000)
    };

    if (res && res.setHeader) {
      Object.entries(headers).forEach(([k, v]) => res.setHeader(k, v));
      res.setHeader('X-Cache', 'HIT');
      res.setHeader('Cache-Control', 'public, s-maxage=180, stale-while-revalidate=60');
      return res.status(200).json(payload);
    }
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { ...headers, 'X-Cache': 'HIT', 'Cache-Control': 'public, s-maxage=180, stale-while-revalidate=60' }
    });
  }

  try {
    const [floodPoints, weather] = await Promise.all([
      fetchOfficialFloodPoints(),
      fetchOfficialWeather()
    ]);

    const version = computeVersionStamp(floodPoints, weather);
    const payload = {
      status: 'success',
      version,
      timestamp: now,
      fromCache: false,
      cacheTtlSeconds: 180,
      totalFloodPoints: floodPoints.length,
      floodPointsCount: floodPoints.length,
      floodPoints,
      weather
    };

    cacheStore = { timestamp: now, data: payload };

    if (res && res.setHeader) {
      Object.entries(headers).forEach(([k, v]) => res.setHeader(k, v));
      res.setHeader('X-Cache', 'MISS');
      res.setHeader('Cache-Control', 'public, s-maxage=180, stale-while-revalidate=60');
      return res.status(200).json(payload);
    }

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { ...headers, 'X-Cache': 'MISS', 'Cache-Control': 'public, s-maxage=180, stale-while-revalidate=60' }
    });
  } catch (_) {
    const fallbackPayload = cacheStore.data || {
      status: 'degraded',
      version: 'fallback-0000',
      message: 'ข้อมูลโทรมาตรระดับน้ำทางการไม่พร้อมใช้งานชั่วคราว',
      totalFloodPoints: 0,
      floodPointsCount: 0,
      floodPoints: [],
      weather: { districts: {} }
    };

    if (res && res.setHeader) {
      Object.entries(headers).forEach(([k, v]) => res.setHeader(k, v));
      return res.status(200).json(fallbackPayload);
    }
    return new Response(JSON.stringify(fallbackPayload), { status: 200, headers });
  }
}
