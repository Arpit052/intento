// Time tracking: which site the person is looking at, for how long, and whether they're here at all.

const onBreak = (s, now = Date.now()) => (s.breakUntil || 0) > now;
const isAllowed = (s, domain, now = Date.now()) => !!domain && (s.allowed[domain] || 0) > now;

// Overridable in tests.
async function currentFocus() {
  const win = await chrome.windows.getLastFocused({ populate: true }).catch(() => null);
  return { tab: win?.tabs?.find((t) => t.active) || null, focused: !!win?.focused };
}
async function isIdle() {
  const st = await chrome.idle.queryState(180).catch(() => 'active');
  return st !== 'active';
}

// Adds the time since the last call to the site being tracked.
// Breaks and "it's for my task" time are kept apart so they never count as distraction.
function accrue(s, distractingSites, now = Date.now()) {
  if (!s.track?.host) return;
  const sec = Math.min(90, Math.max(0, (now - s.track.since) / 1000)); // cap gaps (sleep, SW restarts)
  const d = matchDomain(s.track.host, distractingSites);
  if (onBreak(s, now)) s.breakSec += sec;
  else if (d && isAllowed(s, d, now)) s.allowedSec += sec;
  else s.siteSeconds[s.track.host] = (s.siteSeconds[s.track.host] || 0) + sec;
  s.track.since = now;
  s.lastActiveAt = now;
}

async function retarget(s, tab, focused, idle) {
  const now = Date.now();
  const { distractingSites } = await getSettings();
  accrue(s, distractingSites, now);
  const host = focused && !idle && tab ? hostOf(tab.url) : null;
  s.track = host ? { host, since: now } : null;
  if (host) {
    s.lastActiveAt = now;
    if (!matchDomain(host, distractingSites)) { // where "Take me back" goes
      s.lastProductiveTabId = tab.id;
      s.lastProductiveUrl = tab.url;
    }
  }
}

async function onFocusEvent({ idle = false } = {}) {
  if (!(await isActive())) return;
  const { tab, focused } = await currentFocus();
  await withState(async (box) => {
    if (box.session) await retarget(box.session, tab, focused, idle);
  });
}
