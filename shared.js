// Shared by every part of Intento: the background service worker (importScripts),
// the content script (manifest), and the extension pages (<script src>).
// One place for settings, the message API client, session status text, and stats.

// The product name, shown everywhere in the UI. Change it here.
var APP_NAME = 'Intento';

// ---------- AI configuration ----------
// Optional Cloudflare Worker address (see server/SETUP.md). Safe to share: the key stays on Cloudflare.
var PROXY_URL = '';
// Optional key from config.js (git-ignored). Anyone with the extension files can read it, so keep it out of shared builds.
var BUILTIN_KEY = typeof BUILT_IN_KEY !== 'undefined' ? BUILT_IN_KEY : '';

function effectiveKey(settings) {
  return settings.apiKey || BUILTIN_KEY;
}
function hasAI(settings) {
  return !!(effectiveKey(settings) || PROXY_URL);
}

// ---------- on/off ----------
// `disabledUntil`: 0 = on, -1 = off until turned back on, a timestamp = paused until then.
function isOnNow(disabledUntil, now = Date.now()) {
  return !disabledUntil || (disabledUntil > 0 && now >= disabledUntil);
}
function powerLabel(disabledUntil) {
  if (isOnNow(disabledUntil)) return `${APP_NAME} is on`;
  if (disabledUntil === -1) return `${APP_NAME} is off`;
  return `Paused until ${new Date(disabledUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

// ---------- settings ----------
var DEFAULT_SETTINGS = {
  apiKey: '',
  model: 'gemini-3.5-flash-lite',
  reminderMin: 7,            // first check-in after N minutes; adapts afterwards
  distractingSites: [
    'youtube.com', 'instagram.com', 'reddit.com', 'x.com', 'twitter.com',
    'facebook.com', 'tiktok.com', 'netflix.com', 'twitch.tv', 'spotify.com',
  ],
  showPill: true,            // intent reminder in the corner of every page
  reflectionTime: '21:00',   // daily reflection notification
  staleMin: 30,              // after this long away, ask "still working on it?"
};

// Sites added to the default list after the first release. Existing users get each one once, on update;
// if they remove it afterwards, it stays removed.
var ADDED_DEFAULT_SITES = ['spotify.com'];

var TIME_BOXES = [0, 25, 50, 90];   // quick picks on the new tab
var CUSTOM_MIN = 5;                 // custom time box limits
var CUSTOM_MAX = 240;

// 0 = no time box; otherwise any whole number of minutes from CUSTOM_MIN to CUSTOM_MAX.
function validTimeBox(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(CUSTOM_MAX, Math.max(CUSTOM_MIN, n));
}
var BREAK_MIN = 10;
var ALLOW_MIN = 15;

var INTENT_CHIPS = [
  'Complete my assignment',
  'Research a project',
  'Read an article',
  'Find internship opportunities',
];

var SITE_NAMES = {
  'youtube.com': 'YouTube', 'instagram.com': 'Instagram', 'reddit.com': 'Reddit', 'x.com': 'X',
  'twitter.com': 'X', 'facebook.com': 'Facebook', 'tiktok.com': 'TikTok', 'netflix.com': 'Netflix',
  'twitch.tv': 'Twitch', 'linkedin.com': 'LinkedIn', 'spotify.com': 'Spotify',
};

var DAY_MS = 24 * 60 * 60 * 1000;

function hostOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, '');
  } catch (_) {
    return null;
  }
}

function matchDomain(host, list) {
  if (!host) return null;
  return list.find((d) => host === d || host.endsWith('.' + d)) || null;
}

function siteName(domain) {
  return SITE_NAMES[domain] || domain;
}

function normalizeDomains(list) {
  return [...new Set((list || [])
    .map((d) => String(d).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^(www|m)\./, '').replace(/\/.*$/, ''))
    .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)))];
}

function clampInt(v, min, max, fallback) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

// Every read of settings goes through here, so bad or old values can't leak into the app.
function validateSettings(raw) {
  const s = { ...DEFAULT_SETTINGS, ...(raw || {}) };
  return {
    apiKey: String(s.apiKey || '').trim(),
    model: String(s.model || '').trim() || DEFAULT_SETTINGS.model,
    reminderMin: clampInt(s.reminderMin, 2, 60, DEFAULT_SETTINGS.reminderMin),
    distractingSites: normalizeDomains(s.distractingSites),
    showPill: s.showPill !== false,
    reflectionTime: /^\d{2}:\d{2}$/.test(s.reflectionTime) ? s.reflectionTime : DEFAULT_SETTINGS.reflectionTime,
    staleMin: clampInt(s.staleMin, 5, 240, DEFAULT_SETTINGS.staleMin),
  };
}

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return validateSettings(settings);
}

// ---------- message API client (pages and content script) ----------
// Every background handler answers { ok: true, ...data } or { ok: false, error }.
async function api(type, payload = {}) {
  let res;
  try {
    res = await chrome.runtime.sendMessage({ type, ...payload });
  } catch (e) {
    throw new Error(`${APP_NAME} was updated or restarted. Reload this page.`);
  }
  if (!res) throw new Error(`No answer from ${APP_NAME}. Try again.`);
  if (res.ok === false) throw new Error(res.error || 'Something went wrong.');
  return res;
}

// Calls back with (newSession, oldSession) whenever the session is saved.
function onSessionChange(cb) {
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === 'local' && ch.session) cb(ch.session.newValue || null, ch.session.oldValue || null);
  });
}

// ---------- session status (one source of truth for the pill, new tab and popup) ----------
function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

function describeSession(s, now = Date.now()) {
  const onBreak = (s.breakUntil || 0) > now;
  const breakLeftMin = onBreak ? Math.ceil((s.breakUntil - now) / 60000) : 0;
  const elapsedMin = Math.max(0, Math.floor((now - s.startedAt) / 60000));
  const hasTimer = !!s.endsAt;
  const leftMin = hasTimer ? Math.ceil((s.endsAt - now) / 60000) : null;
  const timeUp = hasTimer && leftMin <= 0;
  let short; // for the pill
  let long;  // for the new tab and popup
  if (onBreak) {
    short = `Break, ${breakLeftMin} min left`;
    long = `On a break, ${plural(breakLeftMin, 'minute', 'minutes')} left`;
  } else if (timeUp) {
    short = "Time's up";
    long = `Your ${s.plannedMin} minutes are up`;
  } else if (hasTimer) {
    short = `${leftMin} min left`;
    long = `${elapsedMin < 1 ? 'Just started' : `${fmtMinutes(elapsedMin)} in`}, ${leftMin} of ${s.plannedMin} min left`;
  } else {
    short = `${elapsedMin} min`;
    long = elapsedMin < 1 ? 'Just started' : `${fmtMinutes(elapsedMin)} in`;
  }
  return { onBreak, breakLeftMin, elapsedMin, hasTimer, leftMin, timeUp, short, long };
}

// ---------- stats for the daily reflection ----------
function startOfDay(ts = Date.now()) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// `sessions` = finished sessions + the active one (if any).
function summarizeRange(sessions, from, to, distractingSites) {
  const list = sessions.filter((s) => s.startedAt >= from && s.startedAt < to);
  let focusMin = 0, distractions = 0, returns = 0, checks = 0, onTrack = 0, offTrack = 0, ignored = 0, completed = 0, distractSec = 0, breaks = 0;
  let legacyAnswered = 0; // sessions saved before off-track answers were counted
  const sites = {};
  const distractByHour = Array(24).fill(0);
  for (const s of list) {
    breaks += s.breaks || 0;
    distractByHour[new Date(s.startedAt).getHours()] += s.distracted || 0;
    // Focus time is the session length minus breaks.
    focusMin += Math.max(0, ((s.endedAt || Date.now()) - s.startedAt) / 60000 - (s.breakSec || 0) / 60);
    distractions += s.distracted || 0;
    returns += s.returns || 0;
    checks += s.checks || 0;
    onTrack += s.onTrack || 0;
    ignored += s.ignored || 0;
    if (s.offTrack != null) offTrack += s.offTrack;
    else legacyAnswered += Math.max(0, (s.checks || 0) - (s.ignored || 0) - (s.onTrack || 0));
    if (s.status === 'completed') completed++;
    for (const [d, c] of Object.entries(s.distractionsBySite || {})) {
      (sites[d] ||= { count: 0, seconds: 0 }).count += c;
    }
    for (const [host, sec] of Object.entries(s.siteSeconds || {})) {
      const d = matchDomain(host, distractingSites);
      if (!d) continue;
      (sites[d] ||= { count: 0, seconds: 0 }).seconds += sec;
      distractSec += sec;
    }
  }
  const topSites = Object.entries(sites)
    .map(([domain, v]) => ({ domain, ...v }))
    .sort((a, b) => b.seconds - a.seconds || b.count - a.count);
  const answered = onTrack + offTrack + legacyAnswered; // only check-ins that got an answer
  return {
    sessions: list.length,
    completed,
    focusMin,
    distractMin: distractSec / 60,
    distractions,
    perHour: focusMin >= 5 ? distractions / (focusMin / 60) : null,
    returns,
    breaks,
    distractByHour,
    returnRate: distractions ? Math.min(1, returns / distractions) : null,
    checks,
    onTrack,
    ignored,
    onTrackRate: answered > 0 ? onTrack / answered : null,
    topSites,
    list: list.slice().sort((a, b) => b.startedAt - a.startedAt),
  };
}

// ---------- formatting ----------
function fmtMinutes(m) {
  m = Math.round(m);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function fmtPct(x) {
  return x == null ? '–' : `${Math.round(x * 100)}%`;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
