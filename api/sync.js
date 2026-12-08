/**
 * PrakanGuard Real-Time Sync API Alias (/api/sync)
 * Reuses /api/official-flood unified telemetry handler with dynamic CORS protection.
 */

import officialFloodHandler from './official-flood.js';

export function getCorsOrigin(req) {
  const origin = (req?.headers && (req.headers.origin || req.headers.Origin)) || '';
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
  return officialFloodHandler(req, res);
}
