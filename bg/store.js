// Session + history storage.
// The active session lives in chrome.storage.local under `session` so it survives
// service-worker restarts; finished sessions are appended to `history`.

const SCHEMA_VERSION = 3;
const MAX_HISTORY = 2000;
const KEEP_DAYS = 120;
const MAX_EVENTS = 300;

// All writes to the session go through this queue, so two events can never overwrite each other.
let queue = Promise.resolve();
function withState(fn) {
  const run = queue.then(async () => {
    const { session = null } = await chrome.storage.local.get('session');
    const box = { session: session ? normalizeSession(session) : null };
    const result = await fn(box);
    await chrome.storage.local.set({ session: box.session });
    return result;
  });
  queue = run.catch((e) => console.error('[Intento]', e));
  return run;
}

async function readSession() {
  const { session } = await chrome.storage.local.get('session');
  return session ? normalizeSession(session) : null;
}

function newSession(intent, plannedMin, reminderMin) {
  const now = Date.now();
  return normalizeSession({
    v: SCHEMA_VERSION,
    id: crypto.randomUUID(),
    intent,
    startedAt: now,
    plannedMin: plannedMin || 0,
    endsAt: plannedMin ? now + plannedMin * 60000 : 0,
    intervalMin: reminderMin,
  });
}

// Fills in anything missing, so sessions saved by older versions keep working after an update.
function normalizeSession(s) {
  const now = Date.now();
  const n = {
    v: SCHEMA_VERSION,
    id: s.id ?? crypto.randomUUID(),
    intent: String(s.intent ?? ''),
    status: 'active',
    startedAt: s.startedAt ?? now,
    plannedMin: s.plannedMin ?? 0,
    endsAt: s.endsAt ?? 0,
    timeUpShown: !!s.timeUpShown,
    lastActiveAt: s.lastActiveAt ?? s.startedAt ?? now,
    lastReminderAt: s.lastReminderAt ?? s.startedAt ?? now,
    intervalMin: s.intervalMin ?? DEFAULT_SETTINGS.reminderMin,
    checks: s.checks ?? 0, onTrack: s.onTrack ?? 0, ignored: s.ignored ?? 0,
    distracted: s.distracted ?? 0, returns: s.returns ?? 0,
    breaks: s.breaks ?? 0, breakUntil: s.breakUntil ?? 0, breakSec: s.breakSec ?? 0,
    allowed: {},
    allowedSec: s.allowedSec ?? 0,
    siteSeconds: s.siteSeconds ?? {},
    distractionsBySite: s.distractionsBySite ?? {},
    events: Array.isArray(s.events) ? s.events : [],
    lastProductiveTabId: s.lastProductiveTabId ?? null,
    lastProductiveUrl: s.lastProductiveUrl ?? '',
    offTrack: s.offTrack ?? 0,
    track: s.track ?? null,
  };
  // v0.2 stored `allowed[domain] = true`; now it's an expiry time.
  for (const [d, v] of Object.entries(s.allowed || {})) n.allowed[d] = v === true ? now + ALLOW_MIN * 60000 : Number(v) || 0;
  return n;
}

function logEvent(s, type, site = null, extra = {}) {
  s.events.push({ t: Date.now(), type, site, ...extra });
  if (s.events.length > MAX_EVENTS) s.events.shift();
}

async function finalize(s, status) {
  const { distractingSites } = await getSettings();
  accrue(s, distractingSites);
  // An intent replaced within a minute was a typo or a change of mind, not something set out to do.
  if (status === 'switched' && Date.now() - s.startedAt < 60000 && !s.checks && !s.distracted) return;
  const { history = [] } = await chrome.storage.local.get('history');
  history.push({
    id: s.id,
    intent: s.intent,
    status,                 // completed | ended | switched
    startedAt: s.startedAt,
    endedAt: Date.now(),
    plannedMin: s.plannedMin || 0,
    checks: s.checks, onTrack: s.onTrack, offTrack: s.offTrack, ignored: s.ignored,
    distracted: s.distracted, returns: s.returns,
    breaks: s.breaks, breakSec: Math.round(s.breakSec), allowedSec: Math.round(s.allowedSec),
    distractionsBySite: s.distractionsBySite,
    siteSeconds: Object.fromEntries(Object.entries(s.siteSeconds).map(([k, v]) => [k, Math.round(v)])),
    allowed: Object.keys(s.allowed),
  });
  await chrome.storage.local.set({ history: pruneHistory(history) });
}

function pruneHistory(history) {
  const cutoff = Date.now() - KEEP_DAYS * DAY_MS;
  const kept = history.filter((h) => h.startedAt >= cutoff);
  return kept.length > MAX_HISTORY ? kept.slice(-MAX_HISTORY) : kept;
}

async function recentIntents(limit = 3) {
  const { history = [] } = await chrome.storage.local.get('history');
  const seen = new Set();
  const out = [];
  for (let i = history.length - 1; i >= 0 && out.length < limit; i--) {
    const t = history[i].intent?.trim();
    if (t && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); out.push(t); }
  }
  return out;
}
