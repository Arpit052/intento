// The on/off switch.
// storage.local `disabledUntil`: 0 = on, -1 = off until turned back on, a timestamp = paused until then.
// While off, Intento asks nothing, reminds nothing and tracks nothing. The session (if any) is kept,
// and its timers are moved forward by the time it was off, so a paused hour doesn't eat a time box.

async function readPower() {
  const { disabledUntil = 0, disabledAt = 0 } = await chrome.storage.local.get(['disabledUntil', 'disabledAt']);
  return { disabledUntil, disabledAt, on: isOnNow(disabledUntil) };
}

// Use this everywhere in the background instead of reading the flag directly:
// it also turns Intento back on when a timed pause has run out.
async function isActive() {
  const p = await readPower();
  if (p.disabledUntil > 0 && Date.now() >= p.disabledUntil) { await turnOn(); return true; }
  return p.on;
}

async function turnOff(minutes) {
  const now = Date.now();
  const wasOn = (await readPower()).on;
  const { distractingSites } = await getSettings();
  await withState(async (b) => {
    const s = b.session;
    if (!s) return;
    accrue(s, distractingSites, now); // count time up to now, then stop timing
    s.track = null;
    logEvent(s, 'off', null, { minutes: minutes || null });
  });
  await chrome.storage.local.set({
    disabledUntil: minutes ? now + minutes * 60000 : -1,
    ...(wasOn ? { disabledAt: now } : {}),
  });
}

async function turnOn() {
  const { disabledAt } = await readPower();
  const now = Date.now();
  const gap = disabledAt ? Math.max(0, now - disabledAt) : 0;
  await withState(async (b) => {
    const s = b.session;
    if (!s) return;
    if (s.endsAt) s.endsAt += gap;
    if (s.breakUntil && s.breakUntil > disabledAt) s.breakUntil += gap;
    s.lastReminderAt = now;  // no check-in the moment it comes back
    s.lastActiveAt = now;    // and no "welcome back" for time it was switched off
    logEvent(s, 'on');
  });
  await chrome.storage.local.set({ disabledUntil: 0, disabledAt: 0 });
}
