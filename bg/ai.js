// Optional Gemini integration. Intento works fully without it; with it,
// pages that are clearly part of the task don't trigger the question, and the reflection is written for you.

async function callGemini(settings, prompt, { json = true } = {}) {
  let res;
  const key = effectiveKey(settings);
  const generationConfig = { temperature: 0.2, ...(json ? { responseMimeType: 'application/json' } : {}) };
  if (key) {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig }),
    });
  } else if (PROXY_URL) {
    res = await fetch(PROXY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, json, model: settings.model }),
    });
  } else {
    throw new Error('AI is not set up');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
  if (!text) throw new Error('Empty response from Gemini');
  if (!json) return text;
  return JSON.parse(text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
}

function relatedPrompt(intent, tab) {
  let path = '';
  try { const u = new URL(tab.url); path = u.pathname + u.search; } catch (_) {}
  return `A person started a focus session in their browser with this intent:
"${intent}"

They are now on this page:
- site: ${hostOf(tab.url)}
- title: "${tab.title || ''}"
- path: ${path.slice(0, 200)}

Is this page plausibly part of working on that intent?
Learning videos, documentation, research, or tools for the task count as related.
Home feeds, Shorts/Reels, entertainment, and news unrelated to the task are not related.
A generic title like "YouTube" or "Instagram" on a home page is not related.

Reply with JSON only:
{"related": true or false, "confidence": number from 0 to 1, "reason": "<one friendly sentence, max 15 words, to the person as 'you'>"}`;
}

async function aiRelated(settings, intent, tab) {
  if (!hasAI(settings) || !tab?.url) return null;
  try {
    const r = await callGemini(settings, relatedPrompt(intent, tab));
    if (typeof r.related !== 'boolean') throw new Error('Unexpected response shape');
    return { related: r.related, confidence: Number(r.confidence) || 0, reason: String(r.reason || '').slice(0, 160) };
  } catch (e) {
    await chrome.storage.local.set({ lastError: { at: Date.now(), message: String(e.message || e) } });
    return null;
  }
}

function reflectionPrompt(compact) {
  return `You are a kind, plain-spoken focus coach. Here is data from a browser extension that asks people what they came to do, checks in every few minutes, and notices distractions:
${JSON.stringify(compact)}

Write a short reflection: 3 specific observations drawn from these numbers (which intents went well, where and when distraction happened, how often they came back), then ONE small, concrete suggestion for tomorrow. Plain text, a dash before each line, under 110 words. No generic advice, no emoji.`;
}
