/**
 * PrakanGuard Citizen Feedback Serverless API Endpoint
 * Endpoint: /api/feedback
 *
 * Strictly privacy-safe: strips PII from public GET responses, validates inputs,
 * and bridges citizen suggestions with ntfy cloud topic & in-memory cache.
 */

// SECURITY: ntfy.sh topics are public (anyone can read and write). They must not carry personal
// data such as the contact field, and must not be trusted as a source of feedback. Keep disabled.
const FEEDBACK_TOPIC = 'https://ntfy.sh/prakanguard_spk_feedback_v5';
const PUBSUB_ENABLED = false;

const INITIAL_CURATED_FEEDBACK = [
  {
    id: 'fb-1791210534843',
    category: 'compliment',
    categoryLabel: 'ติชม / ให้กำลังใจทีมงาน',
    rating: 5,
    message: 'ชอบมากเลยค่ะ ขอบคุณที่มีเว็บให้ดู เข้าใจง่ายกว่าภาษาราชการมากค่ะ',
    senderName: 'ประชาชน จ.สมุทรปราการ',
    contact: '-',
    adminNote: '',
    isRead: true,
    submittedAt: '5 ต.ค. 2569 21:28 น.',
    timestamp: 1791210534843
  },
  {
    id: 'fb-1791150847929',
    category: 'suggestion',
    categoryLabel: 'ข้อเสนอแนะฟีเจอร์ใหม่',
    rating: 5,
    message: 'อยากให้แสดงผลระดับน้ำทะเลหนุนเส้นทางถนนที่ติดแม่น้ำเจ้าพระยา รวมถึงกล้อง CCTV ตามเส้นทางต่างๆ',
    senderName: 'ผู้ใช้งานพื้นที่ปากน้ำ',
    contact: '-',
    adminNote: 'ดำเนินการเพิ่มส่วนติดตามระดับน้ำหนุนและจุดเฝ้าระวังริมแม่น้ำแล้ว',
    isRead: true,
    submittedAt: '5 ต.ค. 2569 04:54 น.',
    timestamp: 1791150847929
  },
  {
    id: 'fb-1791026438736',
    category: 'issue',
    categoryLabel: 'แจ้งปัญหาการใช้งาน / UX',
    rating: 3,
    message: 'หน้าระบบมีข้อมูลซ้อนกันเยอะ ทำให้ดูรก ใช้งานยาก และแต่ละจุดที่แสดงในแผนที่กับหัวเรื่องอยากให้ตรงกัน',
    senderName: 'ประชาชนทั่วไป (ไม่ประสงค์ออกนาม)',
    contact: '-',
    adminNote: 'กำลังปรับปรุงดีไซน์ใหม่ให้เรียบหรู ดูง่าย และตรงกับข้อมูลจริง',
    isRead: true,
    submittedAt: '3 ต.ค. 2569 18:20 น.',
    timestamp: 1791026438736
  }
];

const inMemoryFeedback = [...INITIAL_CURATED_FEEDBACK];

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

function sanitizeText(input, maxLen = 1000) {
  return String(input || '')
    .replace(/<[^>]*>/g, '')
    .replace(/javascript:/gi, '')
    .trim()
    .slice(0, maxLen);
}

function toPublicFeedback(item) {
  return {
    id: item.id,
    category: item.category || 'suggestion',
    categoryLabel: item.categoryLabel || 'ทั่วไป',
    rating: Math.min(5, Math.max(1, Number(item.rating) || 5)),
    message: sanitizeText(item.message, 1000),
    senderName: sanitizeText(item.senderName || 'ประชาชนทั่วไป', 80),
    contact: '-',
    adminNote: sanitizeText(item.adminNote || '', 500),
    isRead: Boolean(item.isRead),
    submittedAt: item.submittedAt || '',
    timestamp: Number(item.timestamp) || Date.now()
  };
}

export default async function handler(req, res) {
  const method = req.method || 'GET';
  const safeOrigin = getCorsOrigin(req);

  const headers = {
    'Access-Control-Allow-Origin': safeOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN'
  };

  if (method === 'OPTIONS') {
    if (res && typeof res.writeHead === 'function') {
      res.writeHead(204, headers);
      res.end();
      return;
    }
    return new Response(null, { status: 204, headers });
  }

  if (method === 'GET') {
    try {
      const topicRes = !PUBSUB_ENABLED ? null : await fetch(`${FEEDBACK_TOPIC}/json?poll=1&since=all`, {
        cache: 'no-cache',
        signal: AbortSignal.timeout(4000)
      }).catch(() => null);
      if (topicRes && topicRes.ok) {
        const text = await topicRes.text();
        const lines = text.trim().split('\n');
        for (const line of lines) {
          if (!line) continue;
          try {
            const entry = JSON.parse(line);
            if (entry.event === 'message' && entry.message) {
              const parsed = JSON.parse(entry.message);
              if (parsed && parsed.id && !inMemoryFeedback.some(f => f.id === parsed.id)) {
                inMemoryFeedback.unshift(toPublicFeedback(parsed));
              }
            }
          } catch (_) {}
        }
      }
    } catch (_) {}

    const publicList = inMemoryFeedback.map(toPublicFeedback);
    if (res && typeof res.setHeader === 'function') {
      Object.entries(headers).forEach(([k, v]) => res.setHeader(k, v));
      return res.status(200).json(publicList);
    }
    return new Response(JSON.stringify(publicList), { status: 200, headers });
  }

  if (method === 'POST') {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch (_) {}
    }

    const msgClean = sanitizeText(body?.message, 1000);
    if (!body || typeof body !== 'object' || !msgClean) {
      const errRes = { error: 'Invalid feedback payload: message is required' };
      if (res && typeof res.status === 'function') {
        return res.status(400).json(errRes);
      }
      return new Response(JSON.stringify(errRes), { status: 400, headers });
    }

    const parsedRating = Math.min(5, Math.max(1, parseInt(body.rating, 10) || 5));
    const newFeedback = {
      id: sanitizeText(body.id, 64) || `fb-${Date.now()}`,
      category: sanitizeText(body.category, 32) || 'suggestion',
      categoryLabel: sanitizeText(body.categoryLabel, 64) || 'ทั่วไป',
      rating: parsedRating,
      message: msgClean,
      senderName: sanitizeText(body.senderName, 80) || 'ประชาชนทั่วไป',
      contact: sanitizeText(body.contact, 80) || '-',
      adminNote: '',
      isRead: false,
      submittedAt: body.submittedAt || new Date().toISOString(),
      timestamp: Number(body.timestamp) || Date.now()
    };

    inMemoryFeedback.unshift(toPublicFeedback(newFeedback));
    if (inMemoryFeedback.length > 200) inMemoryFeedback.pop();

    try {
      if (PUBSUB_ENABLED) fetch(FEEDBACK_TOPIC, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Title': 'PrakanGuard Citizen Feedback',
          'Priority': 'default',
          'Tags': 'speech_balloon,star'
        },
        body: JSON.stringify(newFeedback)
      }).catch(() => {});
    } catch (_) {}

    const successRes = { success: true, feedback: toPublicFeedback(newFeedback) };
    if (res && typeof res.status === 'function') {
      Object.entries(headers).forEach(([k, v]) => res.setHeader(k, v));
      return res.status(201).json(successRes);
    }
    return new Response(JSON.stringify(successRes), { status: 201, headers });
  }

  const notAllowed = { error: 'Method not allowed' };
  if (res && typeof res.status === 'function') {
    return res.status(405).json(notAllowed);
  }
  return new Response(JSON.stringify(notAllowed), { status: 405, headers });
}
