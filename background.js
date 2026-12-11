// Intento – background service worker: loads the modules and wires browser events to them.
//
//   shared.js        settings, API client, session status text, stats (shared with every page)
//   bg/store.js      session + history storage, schema migration
//   bg/power.js      the on/off switch and timed pauses
//   bg/tracker.js    which site you're on, for how long, idle/focus
//   bg/ai.js         optional Gemini calls
//   bg/tabs.js       messaging pages, injecting into already-open tabs, notifications
//   bg/features.js   check-ins, distraction detection, time box, breaks, reflection
//   bg/router.js     the message API used by pages and the content script

try { importScripts('config.js'); } catch (_) { /* config.js is optional */ }
importScripts('shared.js', 'bg/store.js', 'bg/power.js', 'bg/tracker.js', 'bg/ai.js', 'bg/tabs.js', 'bg/features.js', 'bg/router.js');

// ---------- toolbar badge + right-click menu reflect the state ----------
async function refreshUi() {
  const session = await readSession();
  const { disabledUntil, on } = await readPower();
  chrome.contextMenus.update('toggle', { title: on ? `Turn ${APP_NAME} off` : `Turn ${APP_NAME} on` }, () => void chrome.runtime.lastError);
  chrome.contextMenus.update('pause', { visible: on }, () => void chrome.runtime.lastError);
  if (!on) {
    chrome.action.setBadgeBackgroundColor({ color: '#98A2B3' }).catch(() => {});
    chrome.action.setBadgeText({ text: 'OFF' }).catch(() => {});
    chrome.action.setTitle({ title: `${powerLabel(disabledUntil)}. Click to turn it back on.` }).catch(() => {});
    return;
  }
  updateBadge(session);
}

function updateBadge(session) {
  const brk = session && onBreak(session);
  chrome.action.setBadgeBackgroundColor({ color: brk ? '#1F8A4C' : '#E5484D' }).catch(() => {});
  chrome.action.setBadgeText({ text: !session ? '?' : brk ? 'II' : '' }).catch(() => {});
  chrome.action.setTitle({ title: !session ? `${APP_NAME}: no intent set. Click to set one.` : brk ? `${APP_NAME}: on a break from "${session.intent}"` : `${APP_NAME}: ${session.intent}` }).catch(() => {});
}

chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local') return;
  if (ch.session || ch.disabledUntil) refreshUi();
  if (ch.settings) {
    getSettings().then((settings) => {
      scheduleReflection(settings);
      // A new check-in interval applies to the running session straight away.
      if ((ch.settings.oldValue?.reminderMin) !== settings.reminderMin) {
        withState(async (b) => { if (b.session) b.session.intervalMin = settings.reminderMin; });
      }
    });
  }
});

// ---------- alarms ----------
function ensureAlarms() {
  chrome.alarms.get('tick', (a) => { if (!a) chrome.alarms.create('tick', { periodInMinutes: 1 }); });
  chrome.alarms.get('reflection', async (a) => { if (!a) scheduleReflection(await getSettings()); });
}
ensureAlarms();
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'tick') tick();
  if (a.name === 'reflection') sendReflectionNotification();
});

// ---------- install, update, startup ----------
function createMenus() {
  // Right-click on the toolbar icon. Menus persist, so they're created once per install/update.
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'toggle', title: `Turn ${APP_NAME} off`, contexts: ['action'] });
    chrome.contextMenus.create({ id: 'pause', title: 'Pause for 1 hour', contexts: ['action'] });
    chrome.contextMenus.create({ id: 'reflection', title: 'Daily reflection', contexts: ['action'] });
    refreshUi();
  });
}
chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId === 'toggle') {
    if (await isActive()) await turnOff(0); else await turnOn();
  } else if (info.menuItemId === 'pause') {
    await turnOff(60);
  } else if (info.menuItemId === 'reflection') {
    chrome.tabs.create({ url: chrome.runtime.getURL('reflection.html') });
  }
});

async function addNewDefaultSites() {
  const { settings, addedDefaults = [] } = await chrome.storage.local.get(['settings', 'addedDefaults']);
  const fresh = ADDED_DEFAULT_SITES.filter((d) => !addedDefaults.includes(d));
  if (!fresh.length) return;
  if (settings?.distractingSites) { // only people with a saved list need this; defaults already include them
    const list = normalizeDomains([...settings.distractingSites, ...fresh]);
    await chrome.storage.local.set({ settings: { ...settings, distractingSites: list } });
  }
  await chrome.storage.local.set({ addedDefaults: [...addedDefaults, ...fresh] });
}

chrome.runtime.onInstalled.addListener(async (details) => {
  ensureAlarms();
  await addNewDefaultSites();
  scheduleReflection(await getSettings());
  createMenus();
  if (details.reason === 'install' || details.reason === 'update') await injectIntoOpenTabs(); // open tabs get a live content script
  if (details.reason === 'install') chrome.tabs.create({});
});

chrome.runtime.onStartup.addListener(async () => {
  ensureAlarms();
  // A fresh browser start is a fresh browser session: close the old one and ask again.
  await withState(async (b) => {
    if (b.session) { await finalize(b.session, 'ended'); b.session = null; }
  });
  await chrome.storage.local.remove('browsingUntil');
  refreshUi();
});

// ---------- browsing events ----------
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  await onFocusEvent();
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const prompt = await distractionCheck(tab);
  if (!prompt) return;
  // Gemini may take a moment; don't open the question on a tab they've already left.
  const still = await chrome.tabs.get(tabId).catch(() => null);
  if (still?.active) sendToTab(tabId, prompt);
  else recentPrompts.delete(`${tabId}|${prompt.domain}`);
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (!tab.active) return;
  if (info.url) onFocusEvent();
  if (info.url || info.title) recheckAllowed(tab); // navigation inside YouTube & co.
});

chrome.windows.onFocusChanged.addListener(() => onFocusEvent());

chrome.idle.setDetectionInterval(180);
chrome.idle.onStateChanged.addListener((state) => onFocusEvent({ idle: state !== 'active' }));

chrome.tabs.onRemoved.addListener((tabId) => {
  for (const k of recentPrompts.keys()) if (k.startsWith(`${tabId}|`)) recentPrompts.delete(k);
  recheckAt.delete(tabId);
});

// ---------- notifications ----------
chrome.notifications.onButtonClicked.addListener(async (id, idx) => {
  if (!id.startsWith('focus-check-')) return;
  chrome.notifications.clear(id);
  const { tab } = await currentFocus();
  if (idx === 0) await recordCheckAnswer('on_track', tab);
  else { await recordCheckAnswer('distracted', tab); await backToTask(tab); }
});

chrome.notifications.onClicked.addListener((id) => {
  if (id.startsWith('reflection-')) chrome.tabs.create({ url: chrome.runtime.getURL('reflection.html') });
  else chrome.tabs.create({}); // time-up, break-over, focus-check: the new tab shows what to do next
  chrome.notifications.clear(id);
});

// ---------- message API ----------
chrome.runtime.onMessage.addListener(dispatch);
