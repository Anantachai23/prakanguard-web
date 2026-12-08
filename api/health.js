/**
 * PrakanGuard System Health & Telemetry Probe API
 * Endpoint: /api/health
 * 
 * Used for automated monitoring, uptime bots, and service health verification.
 */

function getCorsOrigin(req) {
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
  const startTime = Date.now();
  const uptime = process.uptime ? Math.round(process.uptime()) : 0;
  const safeOrigin = getCorsOrigin(req);

  const healthData = {
    status: 'healthy',
    service: 'PrakanGuard Autonomous Flood Intelligence Platform',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    uptimeSeconds: uptime,
    environment: process.env.NODE_ENV || 'production',
    runtime: 'Node.js Serverless',
    security: {
      hardenedHeaders: true,
      xssSanitization: 'active',
      rateLimiter: 'active',
      geoFencing: 'Samut Prakan (6 Districts)'
    },
    services: {
      weatherTelemetry: 'Open-Meteo ECMWF 6-District Telemetry & TMD Radar',
      floodComplaints: 'Supabase Real-Time Approved Reports (Samut Prakan 6 Districts)',
      astronomicalTide: 'Fort Chula Naval Hydrographic Astronomical Advisory',
      cloudSync: 'Supabase REST & Real-Time Bridge'
    },
    latencyMs: Date.now() - startTime
  };

  const headers = {
    'Access-Control-Allow-Origin': safeOrigin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin'
  };

  if (req.method === 'OPTIONS') {
    if (res && typeof res.writeHead === 'function') {
      res.writeHead(204, headers);
      res.end();
      return;
    }
    return new Response(null, { status: 204, headers });
  }

  if (res && typeof res.setHeader === 'function') {
    Object.entries(headers).forEach(([k, v]) => res.setHeader(k, v));
    return res.status(200).json(healthData);
  }

  return new Response(JSON.stringify(healthData), {
    status: 200,
    headers
  });
}
