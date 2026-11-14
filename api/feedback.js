/**
 * PrakanGuard Citizen Feedback Serverless API Endpoint
 * Endpoint: /api/feedback
 * 
 * Supports both Vercel Serverless Function and Node.js environments.
 * Bridges citizen suggestions to Cloud Topics (ntfy) & In-Memory Cache.
 */

const FEEDBACK_TOPIC = 'https://ntfy.sh/prakanguard_spk_feedback_v5';

const INITIAL_AUTHENTIC_FEEDBACK = [
  {
    "id": "fb-1791303261575",
    "category": "suggestion",
    "categoryLabel": "💡 ข้อเสนอแนะฟีเจอร์ใหม่",
    "rating": 5,
    "message": "ทดสอบระบบข้อเสนอ By Poo",
    "senderName": "ประชาชนทั่วไป (ไม่ประสงค์ออกนาม)",
    "contact": "-",
    "adminNote": "",
    "isRead": false,
    "submittedAt": "6 ต.ค. 2569 23:14 น.",
    "timestamp": 1791303261575
  },
  {
    "id": "fb-1791135758152",
    "category": "compliment",
    "categoryLabel": "💖 ติชม / ให้กำลังใจทีมงาน",
    "rating": 5,
    "message": "สุดยอดมากค่ะ เข้าใจง่าย ระบบลื่นไหล",
    "senderName": "Natsr",
    "contact": "-",
    "adminNote": "",
    "isRead": false,
    "submittedAt": "5 ต.ค. 2569 00:42 น.",
    "timestamp": 1791135758152
  },
  {
    "id": "fb-1791150847929",
    "category": "suggestion",
    "categoryLabel": "💡 ข้อเสนอแนะฟีเจอร์ใหม่",
    "rating": 5,
    "message": "อยากให้แสดงผลระดับน้ำทะเลหนุนเส้นทางถนน\nที่ติดแม่น้ำเจ้าพระยา รวมถึงกล้องcctvตามเส้นทางต่างๆ เหตุการสำคัญ เช่น(ไฟใหม้)",
    "senderName": "เก่ง",
    "contact": "0817133459",
    "adminNote": "",
    "isRead": false,
    "submittedAt": "5 ต.ค. 2569 04:54 น.",
    "timestamp": 1791150847929
  },
  {
    "id": "fb-1791158874796",
    "category": "issue",
    "categoryLabel": "⚠️ แจ้งปัญหาการใช้งาน / ระบบ",
    "rating": 5,
    "message": "ต้องการติดต่อน้องธีร์รบกวนติดต่อกลับ 0810101000 เขามีชาวบ้านอีกหลายหมู่บ้านไม่สามารถปักหมุดเพิ่มในเว็บนี้ได้ ระดับน้ำยังสูงเท่าหน้าอกอยู่ สีแดง น้ำเน่าเหม็นต้องการความช่วยเหลือ",
    "senderName": "เปา",
    "contact": "0810101000",
    "adminNote": "",
    "isRead": false,
    "submittedAt": "5 ต.ค. 2569 07:07 น.",
    "timestamp": 1791158874796
  },
  {
    "id": "fb-1791210534843",
    "category": "compliment",
    "categoryLabel": "💖 ติชม / ให้กำลังใจทีมงาน",
    "rating": 5,
    "message": "ชอบมากเลยค่ะ ขอบคุณมากนะคะที่มีเว็บดีๆให้เราได้ดู ป้านี่แก่แล้วดูฟังไม่ค่อยเข้าใจกับภาษารัฐบาลหรอกค่ะ ฟังแบบนี้ดูเข้าใจง่ายกว่าค่ะ ขอบคุณมากนะคะ",
    "senderName": "ปิ๋ม",
    "contact": "098-581-3925",
    "adminNote": "",
    "isRead": false,
    "submittedAt": "5 ต.ค. 2569 21:28 น.",
    "timestamp": 1791210534843
  },
  {
    "id": "fb-1791051792192",
    "category": "compliment",
    "categoryLabel": "💖 ติชม / ให้กำลังใจทีมงาน",
    "rating": 5,
    "message": "รำคาญ",
    "senderName": "คุณณหมา",
    "contact": "-",
    "adminNote": "",
    "isRead": false,
    "submittedAt": "4 ต.ค. 2569 01:23 น.",
    "timestamp": 1791051792192
  },
  {
    "id": "fb-1791038778435",
    "category": "other",
    "categoryLabel": "📝 อื่นๆ",
    "rating": 5,
    "message": "ปรับปรุงดีขึ้นชื่นชมครับ",
    "senderName": "อนันตชัย",
    "contact": "0933713683",
    "adminNote": "",
    "isRead": true,
    "submittedAt": "3 ต.ค. 2569 21:46 น.",
    "timestamp": 1791038778435
  },
  {
    "id": "fb-1791026438736",
    "category": "compliment",
    "categoryLabel": "💖 ติชม / ให้กำลังใจทีมงาน",
    "rating": 3,
    "message": "หน้าระบบยัดเนื้อหาเยออะเกินไป ทำให้ดูรก ใช้งานยาก\nแต่ละจุดที่แสดงในแผนที่กับหัวเรื่องไม่ตรงกัน",
    "senderName": "ประชาชนทั่วไป (ไม่ประสงค์ออกนาม)",
    "contact": "-",
    "adminNote": "",
    "isRead": true,
    "submittedAt": "3 ต.ค. 2569 18:20 น.",
    "timestamp": 1791026438736
  },
  {
    "id": "fb-1790998838266",
    "category": "other",
    "categoryLabel": "📝 อื่นๆ",
    "rating": 5,
    "message": "ไม่พบวัดจรเข้ใหญ่จุดนรี้น้ำท่วมเหนือเข่าค่ะ",
    "senderName": "จุลลดา",
    "contact": "0979516464",
    "adminNote": "",
    "isRead": true,
    "submittedAt": "3 ต.ค. 2569 10:40 น.",
    "timestamp": 1790998838266
  },
  {
    "id": "fb-1790966022630",
    "category": "other",
    "categoryLabel": "📝 อื่นๆ",
    "rating": 5,
    "message": "ตั้งใจนะสู้ๆเก่งมาก",
    "senderName": "พูริ",
    "contact": "99999999",
    "adminNote": "",
    "isRead": true,
    "submittedAt": "3 ต.ค. 2569 01:33 น.",
    "timestamp": 1790966022630
  },
  {
    "id": "fb-1790966043648",
    "category": "suggestion",
    "categoryLabel": "💡 ข้อเสนอแนะฟีเจอร์ใหม่",
    "rating": 5,
    "message": "กนนกนก",
    "senderName": "กนน",
    "contact": "ปนกน",
    "adminNote": "",
    "isRead": true,
    "submittedAt": "3 ต.ค. 2569 01:34 น.",
    "timestamp": 1790966043648
  },
  {
    "id": "fb-1790965894168",
    "category": "other",
    "categoryLabel": "📝 อื่นๆ",
    "rating": 5,
    "message": "รก",
    "senderName": "ซูกัส",
    "contact": "0948465968",
    "adminNote": "",
    "isRead": true,
    "submittedAt": "3 ต.ค. 2569 01:31 น.",
    "timestamp": 1790965894168
  },
  {
    "id": "fb-1790965248696",
    "category": "suggestion",
    "categoryLabel": "💡 ข้อเสนอแนะฟีเจอร์ใหม่",
    "rating": 5,
    "message": "มันดีมากเลยค่ะ สุดยอด กราบบบบบบ",
    "senderName": "ตัํก",
    "contact": "auciferian@gmail.com",
    "adminNote": "",
    "isRead": true,
    "submittedAt": "3 ต.ค. 2569 01:20 น.",
    "timestamp": 1790965248696
  },
  {
    "id": "fb-1790960660141",
    "category": "compliment",
    "categoryLabel": "💖 ติชม / ให้กำลังใจทีมงาน",
    "rating": 5,
    "message": "เวปดีมากจ้าป้าใช้ทุกวัน",
    "senderName": "ประชาชนทั่วไป (ไม่ประสงค์ออกนาม)",
    "contact": "-",
    "adminNote": "",
    "isRead": true,
    "submittedAt": "3 ต.ค. 2569 00:04 น.",
    "timestamp": 1790960660141
  },
  {
    "id": "fb-1790960363716",
    "category": "suggestion",
    "categoryLabel": "💡 ข้อเสนอแนะฟีเจอร์ใหม่",
    "rating": 5,
    "message": "เทสๆๆๆ",
    "senderName": "น้องถั่วพู",
    "contact": "-",
    "adminNote": "",
    "isRead": true,
    "submittedAt": "2 ต.ค. 2569 23:59 น.",
    "timestamp": 1790960363716
  },
  {
    "id": "fb-1790956982132",
    "category": "suggestion",
    "categoryLabel": "💡 ข้อเสนอแนะฟีเจอร์ใหม่",
    "rating": 5,
    "message": "Helloooo",
    "senderName": "ประชาชนทั่วไป (ไม่ประสงค์ออกนาม)",
    "contact": "-",
    "adminNote": "",
    "submittedAt": "2 ต.ค. 2569 23:03 น.",
    "timestamp": 1790956982132,
    "isRead": true
  },
  {
    "id": "fb-1790955007903",
    "category": "suggestion",
    "categoryLabel": "💡 ข้อเสนอแนะฟีเจอร์ใหม่",
    "rating": 5,
    "message": "testtttt",
    "senderName": "ประชาชนทั่วไป (ไม่ประสงค์ออกนาม)",
    "contact": "-",
    "adminNote": "",
    "submittedAt": "2 ต.ค. 2569 22:30 น.",
    "timestamp": 1790955007903,
    "isRead": true
  },
  {
    "id": "fb-1790957250753",
    "category": "compliment",
    "categoryLabel": "💖 ติชม / ให้กำลังใจทีมงาน",
    "rating": 5,
    "message": "ชื่นชมนะคะ",
    "senderName": "ประชาชนทั่วไป (ไม่ประสงค์ออกนาม)",
    "contact": "-",
    "adminNote": "",
    "isRead": true,
    "submittedAt": "2 ต.ค. 2569 23:07 น.",
    "timestamp": 1790957250753
  }
];

const inMemoryFeedback = [...INITIAL_AUTHENTIC_FEEDBACK];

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
    // If memory cache is empty, attempt to poll from Ntfy cloud topic
    if (inMemoryFeedback.length === 0) {
      try {
        const topicRes = await fetch(`${FEEDBACK_TOPIC}/json?poll=1&since=all`, { cache: 'no-cache' }).catch(() => null);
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
                  inMemoryFeedback.unshift(parsed);
                }
              }
            } catch (_) {}
          }
        }
      } catch (_) {}
    }

    if (res && typeof res.setHeader === 'function') {
      Object.entries(headers).forEach(([k, v]) => res.setHeader(k, v));
      return res.status(200).json(inMemoryFeedback);
    }
    return new Response(JSON.stringify(inMemoryFeedback), { status: 200, headers });
  }

  if (method === 'POST') {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch (_) {}
    }

    if (!body || typeof body !== 'object' || !body.message) {
      const errRes = { error: 'Invalid feedback payload: message is required' };
      if (res && typeof res.status === 'function') {
        return res.status(400).json(errRes);
      }
      return new Response(JSON.stringify(errRes), { status: 400, headers });
    }

    const newFeedback = {
      id: body.id || `fb-${Date.now()}`,
      category: body.category || 'suggestion',
      categoryLabel: body.categoryLabel || 'ทั่วไป',
      rating: body.rating ? parseInt(body.rating, 10) : 5,
      message: String(body.message).substring(0, 1000),
      senderName: body.senderName ? String(body.senderName).substring(0, 80) : 'ประชาชนทั่วไป',
      contact: body.contact ? String(body.contact).substring(0, 80) : '-',
      adminNote: '',
      isRead: false,
      submittedAt: body.submittedAt || new Date().toISOString(),
      timestamp: body.timestamp || Date.now()
    };

    inMemoryFeedback.unshift(newFeedback);
    if (inMemoryFeedback.length > 200) inMemoryFeedback.pop();

    // Broadcast to Cloud Ntfy Topic so all Admin instances are notified
    try {
      fetch(FEEDBACK_TOPIC, {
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

    const successRes = { success: true, feedback: newFeedback };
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
