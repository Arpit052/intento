// Intento AI server — paste this whole file into a Cloudflare Worker.
// Your Gemini key lives in the Worker's secret GEMINI_API_KEY, never in the extension.

const ALLOWED_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'];
const MAX_PROMPT_CHARS = 6000;
const LIMIT_PER_HOUR = 60;   // per IP address (best effort)
const hits = new Map();

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function reply(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

function tooMany(ip) {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now > h.reset) { hits.set(ip, { count: 1, reset: now + 3600000 }); return false; }
  h.count++;
  return h.count > LIMIT_PER_HOUR;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (request.method !== 'POST') return reply({ error: { message: 'Intento AI server is running. POST only.' } }, 405);
    if (!env.GEMINI_API_KEY) return reply({ error: { message: 'Server has no GEMINI_API_KEY secret yet.' } }, 500);

    // Only browser extensions may call this server.
    const origin = request.headers.get('Origin') || '';
    if (!origin.startsWith('chrome-extension://')) return reply({ error: { message: 'Forbidden' } }, 403);

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (tooMany(ip)) return reply({ error: { message: 'Too many requests, try again later.' } }, 429);

    let body;
    try { body = await request.json(); } catch (_) { return reply({ error: { message: 'Bad JSON' } }, 400); }
    const prompt = String(body?.prompt || '');
    if (!prompt || prompt.length > MAX_PROMPT_CHARS) return reply({ error: { message: 'Prompt missing or too long' } }, 400);
    const model = ALLOWED_MODELS.includes(body.model) ? body.model : ALLOWED_MODELS[0];

    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 1024,
          ...(body.json ? { responseMimeType: 'application/json' } : {}),
        },
      }),
    });
    return new Response(await res.text(), { status: res.status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  },
};
