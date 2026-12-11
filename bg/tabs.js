// Talking to pages. If a tab was open before Intento was installed or updated, it has no
// (or a dead) content script, so we inject one and try again.

const CONTENT_FILES = ['shared.js', 'content.js'];

async function injectInto(tabId) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_FILES });
    return true;
  } catch (_) {
    return false; // chrome:// pages, the Web Store, PDFs etc. can't be scripted
  }
}

async function sendToTab(tabId, msg) {
  if (tabId == null) return null;
  try {
    return await chrome.tabs.sendMessage(tabId, msg);
  } catch (_) {
    if (!(await injectInto(tabId))) return null;
    await new Promise((r) => setTimeout(r, 150));
    return chrome.tabs.sendMessage(tabId, msg).catch(() => null);
  }
}

// After install or update, give every open web page a live content script.
async function injectIntoOpenTabs() {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).catch(() => []);
  await Promise.all(tabs.map((t) => injectInto(t.id)));
}

function notify(id, title, message, buttons) {
  chrome.notifications.create(`${id}-${Date.now()}`, {
    type: 'basic', iconUrl: 'icons/icon128.png', priority: 0, title, message,
    ...(buttons ? { buttons: buttons.map((b) => ({ title: b })) } : {}),
  });
}

// Show a card on the page the person is looking at; fall back to a system notification
// when they're in another app or on a page we can't draw on.
async function showOrNotify(tab, focused, msg, fallback) {
  if (focused && tab?.id != null && hostOf(tab.url)) {
    const r = await sendToTab(tab.id, msg);
    if (r?.shown) return true;
  }
  notify(fallback.id, fallback.title, fallback.message, fallback.buttons);
  return false;
}
