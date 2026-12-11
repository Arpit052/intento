// The message API. Every page and the content script talk to the background only through these.
// Each handler returns plain data; the dispatcher wraps it as { ok: true, ...data } or { ok: false, error }.

const handlers = {
  // ----- reading state -----
  async hello(_msg, tab) { // content script loaded on a page
    const settings = await getSettings();
    const enabled = await isActive();
    if (enabled && tab?.active) await onFocusEvent();
    const prompt = enabled ? await distractionCheck(tab) : null;
    return { enabled, session: await readSession(), showPill: settings.showPill, prompt, recent: await recentIntents() };
  },

  async getState() {
    const settings = await getSettings();
    const { browsingUntil = 0, seenIntro = false } = await chrome.storage.local.get(['browsingUntil', 'seenIntro']);
    const enabled = await isActive();
    const { disabledUntil } = await readPower();
    return { enabled, disabledUntil, aiBuiltIn: !!(BUILTIN_KEY || PROXY_URL), session: await readSession(), staleMin: settings.staleMin, browsingUntil, seenIntro, recent: await recentIntents(), today: await todaySummary() };
  },

  // ----- on/off -----
  async setEnabled(msg) {
    if (msg.enabled) await turnOn();
    else await turnOff(clampInt(msg.minutes, 0, 24 * 60, 0)); // 0 = until turned back on
    return { enabled: !!msg.enabled, ...(await readPower()) };
  },

  // ----- 1. intent capture -----
  async setIntent(msg) {
    if (!(await isActive())) throw new Error(`${APP_NAME} is off. Turn it on first.`);
    const intent = String(msg.intent || '').trim().replace(/\s+/g, ' ').slice(0, 160);
    if (intent.length < 2) throw new Error('Write a few words about what you came to do.');
    const plannedMin = validTimeBox(msg.plannedMin);
    const settings = await getSettings();
    const { tab, focused } = await currentFocus();
    await chrome.storage.local.remove('browsingUntil');
    return withState(async (b) => {
      if (b.session) await finalize(b.session, 'switched');
      b.session = newSession(intent, plannedMin, settings.reminderMin);
      await retarget(b.session, tab, focused, false);
      return { session: b.session };
    });
  },

  async justBrowsing(msg) {
    const minutes = clampInt(msg.minutes, 5, 120, 30);
    await chrome.storage.local.set({ browsingUntil: Date.now() + minutes * 60000 });
    return { minutes };
  },

  async continueSession() {
    return withState(async (b) => {
      if (!b.session) throw new Error('There is no focus session to continue.');
      b.session.lastActiveAt = Date.now();
      b.session.lastReminderAt = Date.now();
      return { session: b.session };
    });
  },

  async completeSession() { return endWith('completed'); },
  async endSession() { return endWith('ended'); },

  // ----- time box and breaks -----
  async extendSession(msg) {
    return withState(async (b) => {
      const s = b.session;
      if (!s) throw new Error('There is no focus session.');
      const add = clampInt(msg.minutes, 0, 120, 0);
      if (add > 0) { s.endsAt = Date.now() + add * 60000; s.plannedMin += add; } else s.endsAt = 0;
      s.timeUpShown = false;
      logEvent(s, 'extend', null, { minutes: add });
      return { session: s };
    });
  },

  async startBreak(msg) {
    return withState(async (b) => {
      const s = b.session;
      if (!s) throw new Error('Start a focus session first.');
      const min = clampInt(msg.minutes, 1, 30, BREAK_MIN);
      const now = Date.now();
      // "5 more minutes" after a break, or a second Break press, extends the same break.
      if (!onBreak(s, now) && !msg.extend) s.breaks++;
      const from = onBreak(s, now) ? s.breakUntil : now;
      const until = Math.max(s.breakUntil || 0, now + min * 60000);
      if (s.endsAt) s.endsAt += Math.max(0, until - from); // breaks don't eat into the time box
      s.breakUntil = until;
      logEvent(s, 'break', null, { minutes: min, extend: !!msg.extend });
      return { session: s };
    });
  },

  async endBreak() {
    return withState(async (b) => {
      const s = b.session;
      if (!s) throw new Error('There is no focus session.');
      if (s.endsAt && onBreak(s)) s.endsAt -= s.breakUntil - Date.now(); // give back unused break time
      s.breakUntil = 0;
      s.lastReminderAt = Date.now();
      logEvent(s, 'break_end');
      return { session: s };
    });
  },

  // ----- 2 + 3. answers from the cards -----
  async distractionAnswer(msg, tab) {
    const { domain, answer } = msg; // answer: task | distracted | break
    if (!domain) throw new Error('Missing site.');
    if (answer === 'break') return handlers.startBreak({ minutes: BREAK_MIN });
    await withState(async (b) => {
      const s = b.session;
      if (!s) return;
      if (answer === 'task') {
        // First yes: 15 minutes. A second yes (after "Still using it?") means it really is part of the task,
        // e.g. music while working, so it's allowed for the rest of this session. Shorts/Reels still ask.
        const again = domain in s.allowed;
        s.allowed[domain] = again ? Number.MAX_SAFE_INTEGER : Date.now() + ALLOW_MIN * 60000;
        logEvent(s, again ? 'allowed_session' : 'allowed', domain);
        return;
      }
      s.distracted++;
      s.distractionsBySite[domain] = (s.distractionsBySite[domain] || 0) + 1;
      logEvent(s, 'distracted', domain);
    });
    // Answered, so the "don't ask twice in a minute" guard no longer applies: coming straight back
    // after "take me back", or opening Shorts right after "it's for my task", asks again.
    if (tab?.id != null) recentPrompts.delete(`${tab.id}|${domain}`);
    if (answer === 'distracted') return backToTask(tab);
    return {};
  },

  async checkAnswer(msg, tab) {
    if (!['on_track', 'distracted', 'ignored'].includes(msg.answer)) throw new Error('Unknown answer.');
    await recordCheckAnswer(msg.answer, tab);
    return {};
  },

  async backToTask(msg, tab) { return backToTask(tab, !msg.fromBreak); },

  // ----- settings, AI and data -----
  async testAI(msg) {
    const settings = { ...(await getSettings()), ...(msg.apiKey ? { apiKey: msg.apiKey } : {}), ...(msg.model ? { model: msg.model } : {}) };
    if (!hasAI(settings)) throw new Error('No key entered.');
    const sample = await callGemini(settings, relatedPrompt('Complete my ML assignment on decision trees', {
      url: 'https://www.youtube.com/watch?v=abc', title: 'Decision Trees explained in 10 minutes - YouTube',
    }));
    return { sample };
  },

  async aiReflection(msg) {
    const settings = await getSettings();
    const { history = [] } = await chrome.storage.local.get('history');
    const session = await readSession();
    const sum = summarizeRange(session ? [...history, session] : history, msg.from, msg.to, settings.distractingSites);
    if (!sum.sessions) return { text: 'No focus sessions in this period yet.', source: 'none' };
    if (!hasAI(settings)) return { text: basicReflection(sum), source: 'basic' };
    const compact = {
      focusSessions: sum.sessions, completed: sum.completed, focusMinutes: Math.round(sum.focusMin),
      minutesOnDistractingSites: Math.round(sum.distractMin), distractions: sum.distractions,
      returnedToIntent: sum.returns, breaks: sum.breaks, focusChecks: sum.checks, saidOnTrack: sum.onTrack, ignoredChecks: sum.ignored,
      topDistractions: sum.topSites.slice(0, 5).map((t) => ({ site: t.domain, times: t.count, minutes: Math.round(t.seconds / 60) })),
      sessions: sum.list.slice(0, 15).map((s) => ({
        intent: s.intent, status: s.status, minutes: Math.round(((s.endedAt || Date.now()) - s.startedAt) / 60000),
        plannedMinutes: s.plannedMin || null, distractions: s.distracted, returns: s.returns, hour: new Date(s.startedAt).getHours(),
      })),
    };
    try {
      return { text: await callGemini(settings, reflectionPrompt(compact), { json: false }), source: 'ai' };
    } catch (e) {
      return { text: basicReflection(sum), source: 'basic', note: `AI reflection failed: ${e.message || e}` };
    }
  },

  async clearData() {
    await withState(async (b) => { b.session = null; });
    await chrome.storage.local.remove(['history', 'lastError', 'browsingUntil']);
    return {};
  },

  async dismissIntro() {
    await chrome.storage.local.set({ seenIntro: true });
    return {};
  },
};

async function endWith(status) {
  return withState(async (b) => {
    if (b.session) await finalize(b.session, status);
    b.session = null;
    return {};
  });
}

function dispatch(msg, sender, sendResponse) {
  const fn = handlers[msg?.type];
  if (!fn) { sendResponse({ ok: false, error: `Unknown message: ${msg?.type}` }); return false; }
  Promise.resolve()
    .then(() => fn(msg, sender.tab))
    .then((data) => sendResponse({ ok: true, ...(data || {}) }))
    .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
  return true; // async response
}
