// Toolbar popup (also Alt+Shift+I): the current intent and today's numbers.
async function act(type, payload) {
  const err = document.getElementById('err');
  err.textContent = '';
  try { await api(type, payload); await render(); } catch (e) { err.textContent = e.message; }
}

document.getElementById('name').textContent = APP_NAME;

function renderPower(state) {
  const sw = document.getElementById('power');
  sw.setAttribute('aria-checked', String(state.enabled));
  sw.title = state.enabled ? `Turn ${APP_NAME} off` : `Turn ${APP_NAME} on`;
  document.getElementById('state').textContent = state.enabled ? 'On' : state.disabledUntil === -1 ? 'Off' : 'Paused';
  document.getElementById('pause').hidden = !state.enabled;
}

function offView(state) {
  const now = document.getElementById('now');
  now.classList.add('off');
  const paused = state.disabledUntil > 0;
  now.innerHTML = `
    <div class="big">${escapeHtml(powerLabel(state.disabledUntil))}</div>
    <div class="small muted">It won't ask, remind or track anything${paused ? ' until then' : ' until you turn it back on'}.${state.session ? ' Your focus session is kept.' : ''}</div>
    <div class="row"><button class="primary" id="on">Turn on now</button></div>`;
  document.getElementById('on').onclick = () => act('setEnabled', { enabled: true });
  document.getElementById('today').innerHTML = '';
}

async function render() {
  let state;
  try { state = await api('getState'); } catch (e) { document.getElementById('err').textContent = e.message; return; }
  renderPower(state);
  if (!state.enabled) return offView(state);
  const s = state.session;
  const now = document.getElementById('now');
  now.classList.remove('off');
  if (s) {
    const d = describeSession(s);
    now.innerHTML = `
      <div class="label">You came here to</div>
      <div class="intent">${escapeHtml(s.intent)}</div>
      <div class="small muted">${escapeHtml(d.long)}</div>
      <div class="row">
        <button class="primary" id="done">I finished it</button>
        ${d.onBreak ? '<button id="endbrk">End break</button>' : '<button id="brk">Break</button>'}
        <button id="change">Change</button>
        <button class="quiet" id="end">End</button>
      </div>`;
    document.getElementById('done').onclick = () => act('completeSession');
    document.getElementById('end').onclick = () => act('endSession');
    document.getElementById('change').onclick = () => askForm(state.recent);
    const brk = document.getElementById('brk'); if (brk) brk.onclick = () => act('startBreak', { minutes: BREAK_MIN });
    const endbrk = document.getElementById('endbrk'); if (endbrk) endbrk.onclick = () => act('endBreak');
  } else {
    askForm(state.recent);
  }
  const t = state.today;
  document.getElementById('today').innerHTML = t.sessions
    ? `Today: finished <b>${t.completed} of ${t.sessions}</b>, ${fmtMinutes(t.focusMin)} focused, distracted ${plural(t.distractions, 'time', 'times')}, came back ${plural(t.returns, 'time', 'times')}.`
    : '<span class="muted">No focus sessions yet today.</span>';
}

function askForm(recent = []) {
  const now = document.getElementById('now');
  const chips = [...new Set([...recent, ...INTENT_CHIPS])].slice(0, 3);
  now.innerHTML = `
    <div class="label">What did you come here to do?</div>
    <input type="text" class="write" id="intent" maxlength="160" placeholder="Complete ML assignment" aria-label="What did you come here to do?" />
    <div class="chips" style="margin-bottom:12px">${chips.map((c) => `<button type="button" class="chip">${escapeHtml(c)}</button>`).join('')}</div>
    <button class="primary" id="start">Start focus session</button>`;
  const input = document.getElementById('intent');
  input.focus();
  now.querySelectorAll('.chip').forEach((c) => { c.onclick = () => { input.value = c.textContent; input.focus(); }; });
  const start = () => {
    if (input.value.trim().length < 2) { document.getElementById('err').textContent = 'Write a few words about what you came to do.'; input.focus(); return; }
    act('setIntent', { intent: input.value });
  };
  document.getElementById('start').onclick = start;
  input.onkeydown = (e) => { if (e.key === 'Enter') start(); };
}

document.getElementById('opts').addEventListener('click', (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });
document.getElementById('power').addEventListener('click', () => {
  const on = document.getElementById('power').getAttribute('aria-checked') === 'true';
  act('setEnabled', { enabled: !on });
});
document.getElementById('pause').addEventListener('click', () => act('setEnabled', { enabled: false, minutes: 60 }));
render();
