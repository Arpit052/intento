// Intento new tab page: feature 1 (intent capture) and the current session at a glance.
const note = document.getElementById('note');
let state = {};
let plannedMin = 0;
let refreshTimer = null;

function clock() {
  const d = new Date();
  document.getElementById('date').textContent = d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  document.getElementById('time').textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
clock();
setInterval(clock, 15000);

document.getElementById('searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = document.getElementById('q').value.trim();
  if (text) chrome.search.query({ text, disposition: 'CURRENT_TAB' });
});

// Runs an API call from a button; shows the error under the card instead of failing silently.
async function act(type, payload) {
  const err = document.getElementById('err');
  if (err) err.textContent = '';
  try {
    await api(type, payload);
    await render();
  } catch (e) {
    if (err) err.textContent = e.message;
  }
}

const errLine = '<div class="hint err" id="err" role="status"></div>';

// ---------- time box picker: quick picks, a custom length, and a help panel ----------
let customMode = false;
let lastCustomMin = 40;
chrome.storage.local.get('lastCustomMin').then((r) => { if (r.lastCustomMin) lastCustomMin = r.lastCustomMin; });

const TIME_BOX_TIPS = [
  { min: 25, name: 'Pomodoro', text: 'Short, sharp sprint, then a 5-minute break. Good for getting started on something you keep putting off.' },
  { min: 50, name: 'Deep work', text: 'Enough time to get into the task without burning out. A good default for assignments, coding and writing. Take about 10 minutes off after.' },
  { min: 90, name: 'Long block', text: 'For big tasks once you are already in the flow. Take a proper break afterwards.' },
];

function timeBoxHtml() {
  const isQuick = !customMode;
  return `
    <div class="box">
      <span class="box-label" id="tbLabel">Time box</span>
      <div class="segs" role="radiogroup" aria-labelledby="tbLabel">
        ${TIME_BOXES.map((m) => {
          const on = isQuick && m === plannedMin;
          return `<button type="button" role="radio" aria-checked="${on}" class="seg ${on ? 'on' : ''}" data-m="${m}">${m ? `${m} min` : 'None'}</button>`;
        }).join('')}
        <button type="button" role="radio" aria-checked="${customMode}" class="seg ${customMode ? 'on' : ''}" data-m="custom">Custom</button>
      </div>
      <span class="custom" id="customWrap" ${customMode ? '' : 'hidden'}>
        <input type="number" id="customMin" min="${CUSTOM_MIN}" max="${CUSTOM_MAX}" step="5" value="${lastCustomMin}" aria-label="Custom time box in minutes" /> min
      </span>
      <span class="helpwrap">
        <button type="button" class="help" id="tbHelp" aria-expanded="false" aria-controls="tbPanel" title="Which time box should I pick?">?</button>
        <div class="panel" id="tbPanel" role="dialog" aria-label="Choosing a time box" hidden>
          <div class="panel-title">Which time box should I pick?</div>
          <p class="panel-sub">A time box is a promise to yourself: work on this one thing until the timer ends. When it does, ${APP_NAME} asks if you finished. You can always add 15 more minutes.</p>
          ${TIME_BOX_TIPS.map((t) => `
            <div class="tip">
              <div><b>${t.min} min</b> <span class="muted">${t.name}</span><div class="tip-text">${t.text}</div></div>
              <button type="button" class="use" data-use="${t.min}">Use ${t.min} min</button>
            </div>`).join('')}
          <p class="panel-foot">Not sure? Start with 25. Breaks you take from the pill don't count against the timer. Custom lets you pick anything from ${CUSTOM_MIN} to ${CUSTOM_MAX} minutes.</p>
        </div>
      </span>
    </div>`;
}

function selectTimeBox(value) {
  customMode = value === 'custom';
  if (!customMode) plannedMin = Number(value);
  note.querySelectorAll('.seg').forEach((x) => {
    const on = customMode ? x.dataset.m === 'custom' : x.dataset.m === String(plannedMin);
    x.classList.toggle('on', on);
    x.setAttribute('aria-checked', String(on));
  });
  document.getElementById('customWrap').hidden = !customMode;
  if (customMode) document.getElementById('customMin').focus();
}

function wireTimeBox() {
  const clearErr = () => { const e = document.getElementById('err'); if (e) e.textContent = ''; };
  note.querySelectorAll('.seg').forEach((b) => b.addEventListener('click', () => { clearErr(); selectTimeBox(b.dataset.m); }));
  document.getElementById('customMin').addEventListener('input', clearErr);
  const help = document.getElementById('tbHelp');
  const panel = document.getElementById('tbPanel');
  const setOpen = (open) => { panel.hidden = !open; help.setAttribute('aria-expanded', String(open)); };
  help.addEventListener('click', (e) => { e.stopPropagation(); setOpen(panel.hidden); });
  panel.addEventListener('click', (e) => e.stopPropagation());
  panel.querySelectorAll('.use').forEach((b) => b.addEventListener('click', () => { selectTimeBox(b.dataset.use); setOpen(false); help.focus(); }));
}

// Close the help panel on outside click or Escape (registered once; the panel is re-rendered often).
function closeHelp(refocus) {
  const panel = document.getElementById('tbPanel');
  const help = document.getElementById('tbHelp');
  if (!panel || panel.hidden) return;
  panel.hidden = true;
  help.setAttribute('aria-expanded', 'false');
  if (refocus) help.focus();
}
document.addEventListener('click', () => closeHelp(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeHelp(true); });

function askView(prefill = '') {
  const chips = [...new Set([...(state.recent || []), ...INTENT_CHIPS])].slice(0, 4);
  note.innerHTML = `
    <p class="ask">What did you come here to do?</p>
    <input type="text" class="write" id="intent" maxlength="160" autocomplete="off" placeholder="Complete ML assignment" aria-label="What did you come here to do?" value="${escapeHtml(prefill)}" />
    <div class="hint" id="hint">I'll check in every few minutes and help you find your way back if you drift.</div>
    <div class="chips" aria-label="Suggestions">${chips.map((c) => `<button type="button" class="chip">${escapeHtml(c)}</button>`).join('')}</div>
    ${timeBoxHtml()}
    ${errLine}
    <div class="foot">
      <button class="quiet" id="browse">Just browsing</button>
      <button class="primary" id="start">Start focus session</button>
    </div>`;
  const input = document.getElementById('intent');
  input.focus();
  note.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => { input.value = c.textContent; input.focus(); }));
  wireTimeBox();
  const start = () => {
    if (input.value.trim().length < 2) {
      document.getElementById('err').textContent = 'Write a few words about what you came to do.';
      input.focus();
      return;
    }
    if (customMode) {
      const v = Number(document.getElementById('customMin').value);
      if (!Number.isFinite(v) || v < CUSTOM_MIN || v > CUSTOM_MAX) {
        document.getElementById('err').textContent = `Pick a custom time between ${CUSTOM_MIN} and ${CUSTOM_MAX} minutes.`;
        document.getElementById('customMin').focus();
        return;
      }
      plannedMin = validTimeBox(v);
      chrome.storage.local.set({ lastCustomMin: plannedMin });
    }
    act('setIntent', { intent: input.value, plannedMin });
  };
  document.getElementById('start').addEventListener('click', start);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') start(); });
  document.getElementById('browse').addEventListener('click', () => act('justBrowsing', { minutes: 30 }));
}

function browsingView() {
  const left = Math.max(1, Math.ceil((state.browsingUntil - Date.now()) / 60000));
  note.innerHTML = `
    <div class="label">Just browsing. I won't ask for ${plural(left, 'more minute', 'more minutes')}.</div>
    <div class="actions" style="margin-top:14px"><button class="primary" id="set">Set an intent</button></div>`;
  document.getElementById('set').addEventListener('click', () => askView());
}

function tallyLine(s) {
  const parts = [plural(s.checks, 'check-in', 'check-ins')];
  if (s.distracted) parts.push(`${plural(s.distracted, 'distraction', 'distractions')}, came back ${plural(s.returns, 'time', 'times')}`);
  else parts.push('no distractions yet');
  return parts.join(', ');
}

function activeView(s) {
  const d = describeSession(s);
  let actions;
  if (d.timeUp) {
    actions = `
      <button class="primary" id="done">Yes, I finished it</button>
      <button id="more">15 more minutes</button>
      <button class="quiet" id="notimer">Keep going without a timer</button>`;
  } else {
    actions = `
      <button class="primary" id="done">I finished it</button>
      ${d.onBreak ? '<button id="endbrk">End break</button>' : `<button id="brk">Take a ${BREAK_MIN}-minute break</button>`}
      <button id="change">Change intent</button>
      <button class="quiet" id="end">End without finishing</button>`;
  }
  note.innerHTML = `
    <div class="label">${d.timeUp ? `${escapeHtml(d.long)}. Did you finish?` : 'You came here to'}</div>
    <h1 class="intent">${escapeHtml(s.intent)}</h1>
    <p class="tally">${d.timeUp ? '' : `${escapeHtml(d.long)}<span class="muted">, ${tallyLine(s)}.</span>`}</p>
    <div class="actions">${actions}</div>
    ${errLine}`;
  const on = (id, fn) => document.getElementById(id)?.addEventListener('click', fn);
  on('done', () => act('completeSession'));
  on('end', () => act('endSession'));
  on('change', () => askView());
  on('brk', () => act('startBreak', { minutes: BREAK_MIN }));
  on('endbrk', () => act('endBreak'));
  on('more', () => act('extendSession', { minutes: 15 }));
  on('notimer', () => act('extendSession', { minutes: 0 }));
}

function welcomeBackView(s) {
  note.innerHTML = `
    <div class="label">Welcome back. Still working on this?</div>
    <h1 class="intent">${escapeHtml(s.intent)}</h1>
    <div class="actions">
      <button class="primary" id="cont">Yes, continue</button>
      <button id="new">Start something new</button>
      <button class="quiet" id="done">I finished it</button>
    </div>
    ${errLine}`;
  document.getElementById('cont').addEventListener('click', () => act('continueSession'));
  document.getElementById('new').addEventListener('click', () => askView());
  document.getElementById('done').addEventListener('click', () => act('completeSession'));
}

function offView() {
  const paused = state.disabledUntil > 0;
  note.classList.add('off');
  note.innerHTML = `
    <div class="label">${escapeHtml(powerLabel(state.disabledUntil))}</div>
    <h1 class="intent" style="color:var(--muted)">${paused ? 'Taking a pause.' : 'Switched off.'}</h1>
    <p class="tally muted">It won't ask, remind or track anything${paused ? ' until then' : ' until you turn it back on'}.${state.session ? ' Your focus session is kept.' : ''}</p>
    <div class="actions"><button class="primary" id="on">Turn it back on</button></div>
    ${errLine}`;
  document.getElementById('on').addEventListener('click', () => act('setEnabled', { enabled: true }));
}

function renderToday(t) {
  document.getElementById('today').innerHTML = t?.sessions
    ? `Today you finished <b>${t.completed} of ${t.sessions}</b>, got distracted ${plural(t.distractions, 'time', 'times')} and came back ${plural(t.returns, 'time', 'times')}.`
    : '';
}

function renderIntro() {
  const el = document.getElementById('intro');
  el.hidden = !!state.seenIntro;
  document.getElementById('gotIt').onclick = async () => { el.hidden = true; await api('dismissIntro').catch(() => {}); };
}

async function render() {
  clearInterval(refreshTimer);
  try {
    state = await api('getState');
  } catch (e) {
    note.innerHTML = `<div class="label">${escapeHtml(e.message)}</div>`;
    return;
  }
  const s = state.session;
  note.classList.toggle('off', !state.enabled);
  if (!state.enabled) {
    offView();
    document.getElementById('today').innerHTML = '';
    document.getElementById('intro').hidden = true;
    return;
  }
  if (!s) {
    if (state.browsingUntil > Date.now()) browsingView();
    else askView();
  } else if (Date.now() - s.lastActiveAt > state.staleMin * 60000) {
    welcomeBackView(s);
  } else {
    activeView(s);
    refreshTimer = setInterval(() => { if (document.activeElement?.tagName !== 'INPUT') render(); }, 30000);
  }
  renderToday(state.today);
  renderIntro();
}

render();
onSessionChange((next, prev) => {
  if (document.activeElement?.id === 'intent') return; // don't wipe a half-typed intent
  const keys = ['id', 'intent', 'checks', 'distracted', 'returns', 'breakUntil', 'endsAt'];
  if (!next !== !prev || keys.some((k) => next?.[k] !== prev?.[k])) render();
});
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch.browsingUntil || ch.disabledUntil)) render(); });
