// The four features, as background logic.
//  1. Intent capture        -> router: setIntent (new tab, popup, pill, nudge all call it)
//  2. Periodic check-ins    -> tick(), recordCheckAnswer()
//  3. Distraction detection -> distractionCheck(), recheckAllowed(), backToTask()
//  4. Daily reflection      -> scheduleReflection(), sendReflectionNotification()

const NO_INTENT_GAP_MIN = 30;     // nudge on a distracting site with no intent at most this often
const recentPrompts = new Map();  // `${tabId}|${domain}` -> last time we asked on that tab
const noIntentNudged = new Map(); // domain -> last nudge time
const recheckAt = new Map();      // tabId -> last AI recheck
const revokeReason = new Map();   // domain -> { reason, at } when an allowed site was taken back

// ---------- 3. distraction detection ----------
// Never auto-classifies a site as a distraction. On a listed site it ASKS, unless the person said
// in the last 15 minutes that the site is part of the task, is on a break, or Gemini is confident it's related.
async function distractionCheck(tab) {
  if (!tab?.url || !tab.active || !(await isActive())) return null;
  const settings = await getSettings();
  const domain = matchDomain(hostOf(tab.url), settings.distractingSites);
  if (!domain) return null;
  const session = await readSession();
  const { browsingUntil = 0 } = await chrome.storage.local.get('browsingUntil');
  const now = Date.now();

  if (!session) {
    // Opened a distracting site without saying why: a small corner card, never blocking.
    if (browsingUntil > now || now - (noIntentNudged.get(domain) || 0) < NO_INTENT_GAP_MIN * 60000) return null;
    noIntentNudged.set(domain, now);
    return { type: 'noIntentPrompt', domain, siteName: siteName(domain) };
  }
  if (onBreak(session, now) || isAllowed(session, domain, now)) return null;
  const key = `${tab.id}|${domain}`;
  if (now - (recentPrompts.get(key) || 0) < 60000) return null;
  recentPrompts.set(key, now);

  const ai = await aiRelated(settings, session.intent, tab);
  if (ai?.related && ai.confidence >= 0.75) {
    await withState(async (b) => { if (b.session) logEvent(b.session, 'ai_related', domain, { title: tab.title }); });
    return null;
  }
  await withState(async (b) => { if (b.session) logEvent(b.session, 'prompt', domain); });
  return {
    type: 'distractionPrompt',
    intent: session.intent,
    domain,
    siteName: siteName(domain),
    again: domain in session.allowed, // allowed earlier; the 15 minutes ran out
    aiReason: recentRevokeReason(domain) || (ai && !ai.related ? ai.reason : ''),
  };
}

function recentRevokeReason(domain) {
  const r = revokeReason.get(domain);
  return r && Date.now() - r.at < 60000 ? r.reason : '';
}

// The person said a site was for the task, then navigated inside it (YouTube is one page app).
// Shorts/Reels, or (with AI) a clearly unrelated page, takes the permission back and asks again.
async function recheckAllowed(tab) {
  if (!tab?.active || !tab.url || !(await isActive())) return;
  const settings = await getSettings();
  const domain = matchDomain(hostOf(tab.url), settings.distractingSites);
  if (!domain) return;
  const s = await readSession();
  if (!s || onBreak(s) || !isAllowed(s, domain)) return;

  let reason = '';
  const path = (() => { try { return new URL(tab.url).pathname; } catch (_) { return ''; } })();
  if (/\/(shorts|reels?)\//i.test(path) && !/short|reel/i.test(s.intent)) {
    reason = 'Shorts and Reels are rarely part of a task.';
  } else if (hasAI(settings)) {
    if (Date.now() - (recheckAt.get(tab.id) || 0) < 20000) return;
    recheckAt.set(tab.id, Date.now());
    const ai = await aiRelated(settings, s.intent, tab);
    if (ai && !ai.related && ai.confidence >= 0.7) reason = ai.reason;
  }
  if (!reason) return;
  await withState(async (b) => {
    if (b.session) { b.session.allowed[domain] = Date.now() - 1; logEvent(b.session, 'allow_revoked', domain, { reason }); }
  });
  revokeReason.set(domain, { reason, at: Date.now() });
  // Single-page navigation (same document): ask right here. After a full page load the new page's
  // hello asks instead (the card won't open twice: it ignores a second prompt while one is showing).
  chrome.tabs.sendMessage(tab.id, { type: 'distractionPrompt', intent: s.intent, domain, siteName: siteName(domain), again: true, aiReason: reason }).catch(() => {});
}

// countReturn=false when coming back from a break (that's not a return from a distraction).
async function backToTask(fromTab, countReturn = true) {
  const target = await withState(async (b) => {
    if (!b.session) return null;
    if (countReturn) b.session.returns++;
    logEvent(b.session, countReturn ? 'return' : 'back_from_break', hostOf(fromTab?.url));
    return { tabId: b.session.lastProductiveTabId, url: b.session.lastProductiveUrl };
  });
  if (!target) return { switched: false };
  if (target.tabId != null && target.tabId !== fromTab?.id) {
    try {
      const t = await chrome.tabs.update(target.tabId, { active: true });
      await chrome.windows.update(t.windowId, { focused: true });
      return { switched: true };
    } catch (_) { /* that tab was closed */ }
  }
  const { distractingSites } = await getSettings();
  const onDistraction = fromTab && matchDomain(hostOf(fromTab.url), distractingSites);
  if (target.tabId != null && target.tabId === fromTab?.id && !onDistraction) return { switched: false }; // already on the task
  // Same tab drifted from the work page to YouTube & co.: go back to the work page in this tab.
  if (onDistraction && target.url) {
    await chrome.tabs.update(fromTab.id, { url: target.url }).catch(() => chrome.tabs.create({ url: target.url }));
    return { switched: true };
  }
  await chrome.tabs.create({}); // the new tab page shows the intent front and centre
  return { switched: true };
}

// ---------- 2. check-ins, time box, breaks ----------
async function tick() {
  if (!(await isActive())) return; // also turns Intento back on when a timed pause ends
  const settings = await getSettings();
  const idle = await isIdle();
  const { tab, focused } = await currentFocus();
  const plan = await withState(async (box) => {
    const s = box.session;
    if (!s) return null;
    await retarget(s, tab, focused, idle);
    const now = Date.now();

    // Time-critical moments are delivered even when the browser isn't in front (as a notification).
    if (s.breakUntil && now >= s.breakUntil) {
      s.breakUntil = 0;
      s.lastReminderAt = now;
      logEvent(s, 'break_end');
      return { kind: 'breakOver', intent: s.intent };
    }
    if (onBreak(s, now)) return null;
    if (s.endsAt && now >= s.endsAt && !s.timeUpShown) {
      s.timeUpShown = true;
      s.lastReminderAt = now;
      logEvent(s, 'time_up');
      return { kind: 'timeUp', intent: s.intent, plannedMin: s.plannedMin };
    }

    // Regular check-ins only while they're on a web page (the new tab already shows the intent).
    if (!focused || idle || !hostOf(tab?.url)) return null;
    if (now - s.lastReminderAt < (s.intervalMin || settings.reminderMin) * 60000) return null;
    s.lastReminderAt = now;
    s.checks++;
    logEvent(s, 'check', hostOf(tab?.url));
    return { kind: 'focusCheck', intent: s.intent };
  });
  if (!plan) return;

  if (plan.kind === 'breakOver') {
    return showOrNotify(tab, focused && !idle, { type: 'breakOver', intent: plan.intent },
      { id: 'break-over', title: "Break's over", message: `Back to: ${plan.intent}` });
  }
  if (plan.kind === 'timeUp') {
    return showOrNotify(tab, focused && !idle, { type: 'timeUp', intent: plan.intent, plannedMin: plan.plannedMin },
      { id: 'time-up', title: `Your ${plan.plannedMin} minutes are up`, message: `Did you finish "${plan.intent}"? Click to mark it done or keep going.` });
  }

  let aiLine = '';
  if (hostOf(tab?.url)) {
    const ai = await aiRelated(settings, plan.intent, tab);
    if (ai && !ai.related) aiLine = ai.reason;
  }
  await showOrNotify(tab, true, { type: 'focusCheck', intent: plan.intent, aiLine }, {
    id: 'focus-check',
    title: 'Quick check',
    message: `You came here to: ${plan.intent}. Is that still what you're doing?`,
    buttons: ["Yes, I'm on track", 'I got distracted'],
  });
}

async function recordCheckAnswer(answer, tab) {
  const settings = await getSettings();
  await withState(async (b) => {
    const s = b.session;
    if (!s) return;
    const base = settings.reminderMin;
    if (answer === 'on_track') {
      s.onTrack++;
      s.intervalMin = Math.min(base * 2, (s.intervalMin || base) + 3); // trust grows: check less often
    } else if (answer === 'ignored') {
      s.ignored++;
    } else if (answer === 'distracted') {
      s.distracted++;
      s.offTrack++;
      s.intervalMin = Math.max(3, Math.round(base * 0.7));             // check a bit sooner next time
      // Only blame a site on the distracting list, not the docs page they were working in.
      const d = matchDomain(hostOf(tab?.url), settings.distractingSites);
      if (d) s.distractionsBySite[d] = (s.distractionsBySite[d] || 0) + 1;
    }
    logEvent(s, `check_${answer}`, hostOf(tab?.url));
  });
}

// ---------- 4. daily reflection ----------
function scheduleReflection(settings) {
  const [h, m] = String(settings.reflectionTime).split(':').map(Number);
  const next = new Date();
  next.setHours(h || 0, m || 0, 0, 0);
  if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
  chrome.alarms.create('reflection', { when: next.getTime(), periodInMinutes: 1440 });
}

async function todaySummary() {
  const settings = await getSettings();
  const { history = [] } = await chrome.storage.local.get('history');
  const session = await readSession();
  return summarizeRange(session ? [...history, session] : history, startOfDay(), startOfDay() + DAY_MS, settings.distractingSites);
}

async function sendReflectionNotification() {
  if ((await readPower()).disabledUntil === -1) return; // switched off: stay quiet
  const sum = await todaySummary();
  if (!sum.sessions) return;
  const top = sum.topSites[0] ? ` ${siteName(sum.topSites[0].domain)} pulled you away most.` : '';
  notify('reflection', 'Your daily reflection is ready',
    `You finished ${sum.completed} of ${sum.sessions}, got distracted ${plural(sum.distractions, 'time', 'times')} and came back ${plural(sum.returns, 'time', 'times')}.${top}`);
}

function basicReflection(sum) {
  const lines = [`- You finished ${sum.completed} of ${sum.sessions} things you set out to do, with ${fmtMinutes(sum.focusMin)} of focus.`];
  if (sum.topSites[0]) lines.push(`- ${siteName(sum.topSites[0].domain)} pulled you away most (${plural(sum.topSites[0].count, 'time', 'times')}, ${fmtMinutes(sum.topSites[0].seconds / 60)}).`);
  if (sum.distractions) lines.push(`- You came back to your intent ${sum.returns} of ${sum.distractions} times you got distracted.`);
  const peak = sum.distractByHour.indexOf(Math.max(...sum.distractByHour));
  if (sum.distractByHour[peak] > 0) lines.push(`- Most distractions came in sessions started around ${peak}:00.`);
  lines.push(sum.completed < sum.sessions
    ? '- Tomorrow: give your first intent a 25-minute time box.'
    : '- Tomorrow: write your first intent before opening any other tab.');
  return lines.join('\n');
}
