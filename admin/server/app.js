/**
 * PrakanGuard Admin Command Center - Main Server Application
 * 
 * 100% Native Node.js - Zero external npm dependencies
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const {
  ADMIN_DIR,
  PORT,
  MIME_TYPES
} = require('./config');

const storage = require('./storage');
const { sseClients, broadcastSSE, addClient, removeClient } = require('./sse');
const { activeSessions, cleanAndCountActiveVisitors } = require('./presence');
const { syncFromCloud } = require('./sync/cloud-bridge');
const security = require('./security');

const { handleReportsRoute } = require('./routes/reports');
const { handleFeedbackRoute } = require('./routes/feedback');
const { handleTrashRoute } = require('./routes/trash');
const { handleVisitorsRoute } = require('./routes/visitors');
const { handleStatsRoute } = require('./routes/stats');

const ALLOWED_ORIGINS = new Set([
  'http://localhost:3000',
  'http://localhost:4000',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:4000',
  'https://prakanguard-web.vercel.app'
]);

/**
 * Helper to parse JSON request body
 * @param {http.IncomingMessage} req 
 * @returns {Promise<any>}
 */
function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk.toString('utf-8');
      if (body.length > 5 * 1024 * 1024) { // 5MB limit
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        const parsed = body ? JSON.parse(body) : {};
        // Routes read properties from the body, so anything but an object is treated as empty
        resolve(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {});
      } catch (e) {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

/**
 * Serve static files with SPA fallback & strict sensitive directory blocking
 * @param {http.IncomingMessage} req 
 * @param {http.ServerResponse} res 
 * @param {string} pathname 
 */
function serveStatic(req, res, pathname) {
  const normPath = String(pathname || '/').replace(/\\/g, '/');

  // Block direct HTTP access to backend code, local JSON databases, SQL scripts, and batch files
  // Compare in lower case: Windows and macOS file systems ignore case
  const lower = normPath.toLowerCase();
  if (
    lower.startsWith('/data/') ||
    lower === '/data' ||
    lower.startsWith('/server/') ||
    lower === '/server' ||
    lower.startsWith('/database/') ||
    lower === '/database' ||
    lower === '/server.js' ||
    lower === '/package.json' ||
    lower.endsWith('.sql') ||
    lower.endsWith('.bat') ||
    lower.endsWith('.md') ||
    lower.split('/').some((seg) => seg.startsWith('.') && seg.length > 1)
  ) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Access Denied');
    return;
  }

  let filePath = path.join(ADMIN_DIR, normPath === '/' ? 'index.html' : normPath);

  // Security check: prevent directory traversal
  const adminRoot = path.resolve(ADMIN_DIR);
  filePath = path.resolve(filePath);
  if (filePath !== adminRoot && !filePath.startsWith(adminRoot + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Access Denied');
    return;
  }

  // Handle compatibility alias for visitor-tracker.js moved to scripts/
  if (normPath === '/visitor-tracker.js' && !fs.existsSync(filePath)) {
    const scriptsPath = path.join(ADMIN_DIR, 'scripts', 'visitor-tracker.js');
    if (fs.existsSync(scriptsPath)) {
      filePath = scriptsPath;
    }
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      // Fallback to index.html for SPA routing
      filePath = path.join(ADMIN_DIR, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    fs.readFile(filePath, (readErr, content) => {
      if (readErr) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
        return;
      }
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    });
  });
}

// In-memory sliding-window IP rate limiter
const ipRateLimitMap = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 120; // 120 requests per minute per IP

function checkRateLimit(ip) {
  const now = Date.now();
  let record = ipRateLimitMap.get(ip);
  if (!record || now - record.startTime > RATE_LIMIT_WINDOW_MS) {
    record = { startTime: now, count: 1 };
    ipRateLimitMap.set(ip, record);
    return true;
  }
  record.count += 1;
  return record.count <= RATE_LIMIT_MAX_REQUESTS;
}

// Clean up stale rate limit records every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [ip, record] of ipRateLimitMap.entries()) {
    if (now - record.startTime > RATE_LIMIT_WINDOW_MS * 2) {
      ipRateLimitMap.delete(ip);
    }
  }
}, 5 * 60 * 1000);

/**
 * Create and configure HTTP Server
 */
function createServer() {
  const server = http.createServer(async (req, res) => {
    const parsedUrl = url.parse(req.url, true);
    const pathname = parsedUrl.pathname;

    // Hardened Security Headers
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');

    // Restricted CORS & Private Network Access (PNA) Headers
    const reqOrigin = req.headers.origin;
    const originAllowed = Boolean(reqOrigin && ALLOWED_ORIGINS.has(reqOrigin));
    const allowedOrigin = originAllowed ? reqOrigin : '';
    if (originAllowed) res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    if (originAllowed) res.setHeader('Access-Control-Allow-Private-Network', 'true');

    // Block DNS rebinding: only loopback (or explicitly allowed) Host headers are served.
    if (!security.isHostAllowed(req)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden host');
      return;
    }

    const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
    // Cross-site requests from an origin that is not allowed never reach a state-changing route.
    if (isMutating && reqOrigin && !originAllowed) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Forbidden', message: 'Origin not allowed' }));
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // Rate Limiting Protection for API routes
    // x-forwarded-for is client-controlled, so it is trusted only behind a proxy that the operator declares.
    const clientIp = (process.env.TRUST_PROXY === '1' && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim())
      || req.socket.remoteAddress || '127.0.0.1';
    if (pathname.startsWith('/api/') && pathname !== '/api/events' && !checkRateLimit(clientIp)) {
      res.writeHead(429, { 
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': '60'
      });
      res.end(JSON.stringify({ error: 'Too Many Requests', message: 'Rate limit exceeded. Please wait 60 seconds.' }));
      return;
    }

    // --- API ACCESS CONTROL ---
    if (pathname.startsWith('/api/')) {
      const isPublicTelemetry = pathname === '/api/health'
        || pathname === '/api/events'
        || (pathname === '/api/heartbeat' && req.method === 'POST');
      if (security.tokenConfigured() && !isPublicTelemetry && !security.isTokenValid(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'WWW-Authenticate': 'Bearer' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }
      if (['POST', 'PUT', 'PATCH'].includes(req.method) && !security.isJsonRequest(req)) {
        res.writeHead(415, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Unsupported Media Type', message: 'Content-Type must be application/json' }));
        return;
      }
    }

    // --- API ROUTES ---

    // System Health & Telemetry Status
    if (pathname === '/api/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        status: 'healthy',
        service: 'PrakanGuard Admin Command Center',
        timestamp: new Date().toISOString()
      }));
      return;
    }

    // Server-Sent Events (SSE) Live Feed
    if (pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        ...(originAllowed ? { 'Access-Control-Allow-Origin': allowedOrigin } : {})
      });
      res.write('retry: 5000\n\n');
      res.write(`event: connected\ndata: {"message": "Admin SSE stream established", "timestamp": ${Date.now()}}\n\n`);

      addClient(res);

      req.on('close', () => {
        removeClient(res);
      });
      return;
    }

    try {
      // 1. Stats and Status Routes
      if (await handleStatsRoute(req, res, parsedUrl)) return;

      // 2. Reports Routes
      if (await handleReportsRoute(req, res, parsedUrl, parseBody)) return;

      // 3. Feedback Routes
      if (await handleFeedbackRoute(req, res, parsedUrl, parseBody)) return;

      // 4. Trash Routes
      if (await handleTrashRoute(req, res, parsedUrl, parseBody)) return;

      // 5. Visitors & Heartbeat Routes
      if (await handleVisitorsRoute(req, res, parsedUrl, parseBody)) return;
    } catch (routeErr) {
      console.error('[Admin Server] Route error:', routeErr);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Internal Server Error', message: 'An unexpected error occurred' }));
      return;
    }

    // --- STATIC FILE SERVING ---
    serveStatic(req, res, pathname);
  });

  return server;
}

/**
 * Start Server and Background Synchronization Tasks
 */
function startServer() {
  // 1. Initialize Cache
  storage.loadData(activeSessions);

  // 2. Start Cloud Poller (every 60 seconds - safe against rate limits)
  setInterval(syncFromCloud, 60000);
  syncFromCloud(); // initial poll

  // 3. Start Visitor Cleanup Tracker (every 15 seconds)
  setInterval(() => {
    const count = cleanAndCountActiveVisitors();
    broadcastSSE('visitor_update', {
      activeNow: count,
      summary: storage.visitorsCache.summary,
      recentSessions: storage.visitorsCache.recentSessions
    });
  }, 15000);

  // 4. Create and Listen HTTP Server (Bound to loopback 127.0.0.1 by default for LAN security)
  const server = createServer();
  const bindHost = process.env.HOST || '127.0.0.1';

  // Fail closed: a server reachable from the network must require a token.
  if (!security.isLoopbackBind(bindHost) && !security.tokenConfigured()) {
    console.error('[Admin Server] Refusing to listen on a non-loopback address without ADMIN_API_TOKEN (min 24 characters).');
    process.exit(1);
  }

  server.listen(PORT, bindHost, () => {
    console.log('========================================================');
    console.log('  🛡️ PRAKANGUARD ADMIN COMMAND CENTER SERVER');
    console.log('  ระบบบริหารจัดการแอดมิน ศูนย์ข้อมูลอุทกภัยสมุทรปราการ');
    console.log('========================================================');
    console.log(`  🌐 Server running at: http://localhost:${PORT} (${bindHost})`);
    console.log(`  📡 Cloud Sync Bridge: Active (Supabase & ntfy.sh)`);
    console.log(`  📁 Storage: Persistent JSON in ./data/ (Protected)`);
    console.log('========================================================');
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      const nextPort = PORT + 1;
      console.warn(`[Admin Server] Port ${PORT} is in use, trying port ${nextPort}...`);
      server.listen(nextPort, bindHost);
    } else {
      console.error('[Admin Server] Server error:', err);
    }
  });

  return server;
}

module.exports = {
  createServer,
  startServer
};
