// Intento – content script (every http/https page). Loaded after shared.js.
// Draws the intent pill and the cards (distraction question, check-ins, time box, breaks)
// inside a shadow root so the site's CSS can't touch them. All state comes from the background via api().
(() => {
  if (window.top !== window) return;

  // If Intento is updated while this page is open, a new copy of this script is injected.
  // Each copy has a token; an older copy notices it's been replaced and cleans up after itself.
  const TOKEN = Math.random().toString(36).slice(2);
  window.__intentExtToken = TOKEN;
  document.querySelectorAll('#intent-ext-root').forEach((el) => el.remove());
  const alive = () => window.__intentExtToken === TOKEN && !!chrome.runtime?.id;

  let recent = [];
  const chipList = () => [...new Set([...recent, ...INTENT_CHIPS])].slice(0, 4);

  // Fonts ship with the extension. They're registered the first time something is drawn, so pages
  // where Intento shows nothing don't load them. FontFace avoids injecting <style> into the page.
  let fontsReady = false;
  function ensureFonts() {
    if (fontsReady) return;
    fontsReady = true;
    try {
      const src = (file) => `url(${chrome.runtime.getURL(`fonts/${file}`)}) format('woff2')`;
      [['IntentSerif', '400', 'newsreader-latin-400-normal.woff2'], ['IntentSerif', '500', 'newsreader-latin-500-normal.woff2'],
       ['IntentSans', '400', 'instrument-sans-latin-400-normal.woff2'], ['IntentSans', '500', 'instrument-sans-latin-500-normal.woff2'],
       ['IntentSans', '600', 'instrument-sans-latin-600-normal.woff2']]
        .forEach(([family, weight, file]) => {
          const face = new FontFace(family, src(file), { weight });
          document.fonts.add(face);
          face.load().catch(() => {}); // falls back to Georgia / system-ui if the site blocks it
        });
    } catch (_) { /* fonts are optional */ }
  }

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; margin: 0; }
    .card, .pill { font: 400 14.5px/1.45 'IntentSans', ui-sans-serif, system-ui, sans-serif; color: #1B2233; -webkit-font-smoothing: antialiased; }
    .card { background: #FCFDFE; border-radius: 6px; border-top: 3px solid #E5484D;
      box-shadow: 0 1px 0 rgba(27,34,51,.05), 0 18px 44px -14px rgba(10,16,32,.45); }
    .mark { font: 500 14px/1 'IntentSerif', Georgia, serif; color: #E5484D; margin-bottom: 10px; }
    .ask { font: 400 17px/1.3 'IntentSerif', Georgia, serif; color: #667085; margin-bottom: 4px; }
    .intent { font: 500 25px/1.2 'IntentSerif', Georgia, serif; color: #2340C8; letter-spacing: -0.01em; overflow-wrap: anywhere; }
    .q { font: 500 16px/1.35 'IntentSans', sans-serif; color: #1B2233; margin-top: 10px; }
    .ai { font-size: 13px; color: #8A4B0B; background: #FDF3E7; border-radius: 6px; padding: 6px 9px; margin-top: 10px; }
    .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 16px; }
    button { font: 500 14px/1.2 'IntentSans', sans-serif; border-radius: 8px; padding: 9px 13px; cursor: pointer;
      border: 1px solid #E1E6EF; background: #fff; color: #1B2233; }
    button:hover { border-color: #C7CFDD; background: #F7F9FC; }
    button.primary { background: #2340C8; border-color: #2340C8; color: #fff; }
    button.primary:hover { background: #1B33A6; }
    button.quiet { background: none; border-color: transparent; color: #667085; padding: 9px 4px; }
    button.quiet:hover { color: #1B2233; }
    button:focus-visible, .chip:focus-visible { outline: 2px solid #2340C8; outline-offset: 2px; }
    input:focus-visible { outline: none; }
    input { width: 100%; border: none; border-bottom: 1px solid #D5DEEC; padding: 6px 0 8px; background: transparent;
      font: 500 25px/1.25 'IntentSerif', Georgia, serif; color: #2340C8; outline: none; }
    input::placeholder { color: #B7C1D3; }
    input:focus { border-bottom-color: #2340C8; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; }
    .chip { font: 13.5px/1 'IntentSans', sans-serif; padding: 7px 10px; border-radius: 999px; background: #E7ECFB; color: #2340C8; border: 1px solid transparent; cursor: pointer; }
    .chip:hover { border-color: #2340C8; background: #E7ECFB; }

    .backdrop { position: fixed; inset: 0; background: rgba(14,20,36,.42); backdrop-filter: blur(3px);
      display: flex; align-items: center; justify-content: center; animation: fade .18s ease-out; }
    .modal { width: min(480px, calc(100vw - 32px)); padding: 24px 26px 20px; animation: settle .22s ease-out; }
    .check { position: fixed; top: 16px; right: 16px; width: min(360px, calc(100vw - 32px)); padding: 16px 18px; animation: slide .25s ease-out; }
    .check .intent { font-size: 21px; }
    .check .row { margin-top: 14px; }

    .pill { position: fixed; right: 16px; bottom: 16px; display: flex; align-items: center; gap: 10px;
      max-width: min(480px, calc(100vw - 32px)); background: #FCFDFE; border-radius: 8px; border-left: 3px solid #E5484D;
      padding: 6px 6px 6px 12px; box-shadow: 0 10px 28px -10px rgba(10,16,32,.45); font-size: 13px; animation: fade .2s ease-out; }
    .pill .txt { font: 500 15px/1.2 'IntentSerif', Georgia, serif; color: #2340C8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .pill .time { color: #667085; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .pill button { padding: 5px 10px; font-size: 13px; border-radius: 6px; }
    .pill .fold { border: none; background: none; padding: 4px 6px; color: #98A2B3; font-size: 15px; line-height: 1; }
    .pill.min { padding: 0; border-left: none; background: transparent; box-shadow: none; }
    .pill.min > * { display: none; }
    .pill .tab { display: none; width: 36px; height: 36px; border-radius: 9px; background: transparent; border: none; overflow: hidden;
      box-shadow: 0 8px 22px -8px rgba(10,16,32,.55); cursor: pointer; padding: 0; }
    .pill .tab:hover { background: transparent; border: none; filter: brightness(1.08); }
    .pill.min .tab { display: flex; align-items: center; justify-content: center; }
    .tab svg { display: block; }

    .pill .brk { color: #1F8A4C; font-weight: 500; white-space: nowrap; }
    .pill .late { color: #B42318; }
    .nudge { position: fixed; right: 16px; bottom: 64px; width: min(380px, calc(100vw - 32px)); padding: 16px 18px; animation: slide .25s ease-out; }
    .nudge input { font-size: 21px; }
    .sub { font-size: 13px; color: #667085; margin-top: 10px; }
    .err { font-size: 13px; color: #B42318; margin-top: 8px; }

    @keyframes fade { from { opacity: 0 } to { opacity: 1 } }
    @keyframes settle { from { opacity: 0; transform: translateY(6px) } to { opacity: 1; transform: none } }
    @keyframes slide { from { opacity: 0; transform: translateY(-8px) } to { opacity: 1; transform: none } }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
  `;

  const host = document.createElement('div');
  host.id = 'intent-ext-root';
  host.style.cssText = 'all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  const LAYERS = '<div id="modal"></div><div id="check"></div><div id="nudge"></div><div id="pill"></div>';
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
    root.innerHTML = LAYERS;
  } catch (_) {
    root.innerHTML = `<style>${CSS}</style>${LAYERS}`;
  }
  for (const t of ['keydown', 'keyup', 'keypress']) host.addEventListener(t, (e) => e.stopPropagation());
  const observer = new MutationObserver(() => {
    if (!alive()) { observer.disconnect(); host.remove(); return; }
    if (!host.isConnected) document.documentElement.appendChild(host);
  });
  document.documentElement.appendChild(host);
  observer.observe(document.documentElement, { childList: true });

  // The Intento mark, small: a faint outer ring, a solid inner ring and the red point.
  const LOGO_SVG = '<svg viewBox="0 0 24 24" width="36" height="36" aria-hidden="true"><defs><linearGradient id="itg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3D4250"/><stop offset="1" stop-color="#14151B"/></linearGradient><linearGradient id="its" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/></linearGradient><radialGradient id="itp" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#FF9A57"/><stop offset="1" stop-color="#E8501F"/></radialGradient></defs><rect width="24" height="24" rx="5.6" fill="url(#itg)"/><rect width="24" height="24" rx="5.6" fill="url(#its)"/><rect x=".4" y=".4" width="23.2" height="23.2" rx="5.3" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width=".8"/><circle cx="12" cy="11.04" r="8.16" fill="#FFE7B8" fill-opacity=".22"/><circle cx="12" cy="12.96" r="6.24" fill="#FFE7B8" fill-opacity=".42"/><circle cx="12" cy="14.88" r="4.32" fill="#FFF3DC"/><circle cx="12" cy="16.56" r="1.8" fill="url(#itp)"/></svg>';
  const $ = (sel) => root.querySelector(sel);
  const esc = escapeHtml;
  // Fire-and-forget calls: failures are shown on the card that made them.
  const call = async (type, payload, errorIn) => {
    try { return await api(type, payload); } catch (e) {
      const el = errorIn && $(errorIn);
      if (el) el.textContent = e.message;
      else showCheckCard(`<div class="mark">${APP_NAME}</div><div class="err" style="margin-top:0">${esc(e.message)}</div>`, 5000);
      return null;
    }
  };

  let session = null;
  let enabled = true;         // the on/off switch in the toolbar popup
  let showPillSetting = true;
  let pillMin = false;
  let pillTimer = null;
  let pauseTimer = null;
  let checkTimeout = null;

  function holdVideos(on) {
    clearInterval(pauseTimer);
    if (!on) return;
    const pause = () => document.querySelectorAll('video').forEach((v) => { if (!v.paused) v.pause(); });
    pause();
    pauseTimer = setInterval(pause, 400);
  }
  const modalOpen = () => !!$('#modal').innerHTML;

  // ---------- pill: the intent, always one glance away ----------
  function renderPill() {
    clearInterval(pillTimer);
    if (!session || !showPillSetting || !enabled) { $('#pill').innerHTML = ''; return; }
    ensureFonts();
    const d = describeSession(session);
    $('#pill').innerHTML = `
      <div class="pill ${pillMin ? 'min' : ''}">
        <button class="tab" id="expand" title="Show my intent: ${esc(session.intent)}" aria-label="Show my intent">${LOGO_SVG}</button>
        <span class="txt" title="${esc(session.intent)}">${esc(session.intent)}</span>
        <span id="pstatus" class="${d.onBreak ? 'brk' : d.timeUp ? 'time late' : 'time'}">${esc(d.short)}</span>
        ${d.onBreak ? '<button id="pendbrk" title="End the break now">Back to it</button>'
                    : `<button id="pbreak" title="Take a ${BREAK_MIN}-minute break. Distracting sites won't ask during it.">Break</button>`}
        <button id="pdone" title="Mark what you came for as done">Done</button>
        <button class="fold" id="fold" title="Hide to a small tab" aria-label="Hide">–</button>
      </div>`;
    pillTimer = setInterval(() => {
      if (!alive()) return clearInterval(pillTimer);
      const el = $('#pstatus');
      if (el && session) { const dd = describeSession(session); el.textContent = dd.short; el.className = dd.onBreak ? 'brk' : dd.timeUp ? 'time late' : 'time'; }
    }, 20000);
    const setMin = (v) => { pillMin = v; chrome.storage.local.set({ pillMin }); renderPill(); };
    $('#fold').addEventListener('click', () => setMin(true));
    $('#expand').addEventListener('click', () => setMin(false));
    $('#pdone').addEventListener('click', completeFlow);
    $('#pbreak')?.addEventListener('click', () => call('startBreak', { minutes: BREAK_MIN }));
    $('#pendbrk')?.addEventListener('click', () => call('endBreak'));
  }

  async function completeFlow() {
    const intent = session?.intent;
    if (!(await call('completeSession'))) return;
    showCheckCard(`
      <div class="mark">${APP_NAME}</div>
      <div class="ask">Done</div>
      <div class="intent" style="text-decoration: line-through; text-decoration-color: #E5484D; text-decoration-thickness: 2px;">${esc(intent)}</div>
      <div class="q">What's next?</div>
      <div class="row"><button class="primary" id="next">Set a new intent</button><button class="quiet" id="close">Nothing for now</button></div>`, 0);
    $('#check #next').addEventListener('click', () => { hideCheck(); showIntentModal(); });
    $('#check #close').addEventListener('click', hideCheck);
  }

  // ---------- intent form (modal on any page, or the small no-intent card) ----------
  function intentFormHtml(placeholder = 'Complete ML assignment') {
    return `
      <input id="intentIn" maxlength="160" autocomplete="off" placeholder="${esc(placeholder)}" aria-label="What did you come here to do?" />
      <div class="chips">${chipList().map((c) => `<button type="button" class="chip">${esc(c)}</button>`).join('')}</div>`;
  }
  function wireIntentForm(layer, onDone) {
    const q = (sel) => $(`#${layer} ${sel}`);
    const input = q('#intentIn');
    setTimeout(() => input.focus(), 30);
    root.querySelectorAll(`#${layer} .chip`).forEach((c) => c.addEventListener('click', () => { input.value = c.textContent; input.focus(); }));
    const start = async () => {
      if (input.value.trim().length < 2) { q('#ierr').textContent = 'Write a few words about what you came to do.'; input.focus(); return; }
      if (await call('setIntent', { intent: input.value }, `#${layer} #ierr`)) onDone();
    };
    q('#start').addEventListener('click', start);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') start(); if (e.key === 'Escape') onDone(); });
  }

  function showIntentModal({ title = 'What did you come here to do?' } = {}) {
    ensureFonts();
    holdVideos(false);
    $('#nudge').innerHTML = '';
    $('#modal').innerHTML = `
      <div class="backdrop"><div class="card modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="mark">${APP_NAME}</div>
        <div class="ask">${esc(title)}</div>
        ${intentFormHtml()}
        <div class="err" id="ierr" role="status"></div>
        <div class="row" style="justify-content:flex-end"><button class="quiet" id="cancel">Cancel</button><button class="primary" id="start">Start focus session</button></div>
      </div></div>`;
    const close = () => { $('#modal').innerHTML = ''; };
    $('#modal #cancel').addEventListener('click', close);
    wireIntentForm('modal', close);
  }

  // Opened a distracting site with no intent set: a small corner card that never blocks the page.
  function showNoIntent(p) {
    if (modalOpen() || session) return;
    ensureFonts();
    $('#nudge').innerHTML = `
      <div class="card nudge" role="dialog" aria-label="Set an intent">
        <div class="mark">${APP_NAME}</div>
        <div class="ask">You opened ${esc(p.siteName)}. What for?</div>
        ${intentFormHtml(p.siteName === 'YouTube' ? 'Watch one lecture, then leave' : 'Check one thing, then leave')}
        <div class="err" id="ierr" role="status"></div>
        <div class="row"><button class="primary" id="start">Start focus session</button><button class="quiet" id="browse">Just browsing</button></div>
        <div class="sub">Just browsing turns these questions off for 30 minutes.</div>
      </div>`;
    const close = () => { $('#nudge').innerHTML = ''; };
    $('#nudge #browse').addEventListener('click', async () => { await call('justBrowsing', { minutes: 30 }); close(); });
    wireIntentForm('nudge', close);
  }

  // ---------- feature 3: "is this part of your task?" ----------
  function showDistraction(p) {
    if (modalOpen()) return;
    ensureFonts();
    hideCheck();
    holdVideos(true);
    $('#modal').innerHTML = `
      <div class="backdrop"><div class="card modal" role="dialog" aria-modal="true" aria-label="Is ${esc(p.siteName)} part of your plan?">
        <div class="mark">${APP_NAME}</div>
        <div class="ask">You came here to</div>
        <div class="intent">${esc(p.intent)}</div>
        <div class="q">${p.again ? `Still using ${esc(p.siteName)} for that?` : `Is ${esc(p.siteName)} part of that?`}</div>
        ${p.aiReason ? `<div class="ai">${esc(p.aiReason)}</div>` : ''}
        <div class="row">
          <button class="primary" id="task">Yes, it's for my task</button>
          <button id="distracted">No, take me back</button>
          <button class="quiet" id="brk">I'm taking a break</button>
        </div>
        <div class="err" id="derr" role="status"></div>
        <div class="sub">${p.again
          ? `Yes lets ${esc(p.siteName)} be for the rest of this session.`
          : `Yes lets ${esc(p.siteName)} be for ${ALLOW_MIN} minutes.`} A break lasts ${BREAK_MIN} minutes and isn't counted as a distraction.</div>
      </div></div>`;
    const close = () => { $('#modal').innerHTML = ''; holdVideos(false); };
    const answer = async (a) => { if (await call('distractionAnswer', { domain: p.domain, answer: a }, '#derr')) close(); };
    $('#modal #task').addEventListener('click', () => answer('task'));
    $('#modal #brk').addEventListener('click', () => answer('break'));
    $('#modal #distracted').addEventListener('click', () => answer('distracted'));
    setTimeout(() => $('#modal #task')?.focus(), 30);
  }

  // ---------- feature 2: check-ins ----------
  function showCheckCard(html, autoHideMs, onAutoHide) {
    ensureFonts();
    clearTimeout(checkTimeout);
    $('#check').innerHTML = `<div class="card check" role="alert">${html}</div>`;
    if (autoHideMs) checkTimeout = setTimeout(() => { hideCheck(); if (alive()) onAutoHide?.(); }, autoHideMs);
  }
  function hideCheck() {
    clearTimeout(checkTimeout);
    $('#check').innerHTML = '';
  }

  function showGetBack(intent) {
    showCheckCard(`
      <div class="mark">${APP_NAME}</div>
      <div class="ask">That happens. Back to</div>
      <div class="intent">${esc(intent)}</div>
      <div class="row">
        <button class="primary" id="back">Take me back</button>
        <button id="brk">Take a ${BREAK_MIN}-minute break</button>
        <button class="quiet" id="change">Change intent</button>
      </div>`, 0);
    $('#check #back').addEventListener('click', async () => { hideCheck(); await call('backToTask'); });
    $('#check #brk').addEventListener('click', async () => { hideCheck(); await call('startBreak', { minutes: BREAK_MIN }); });
    $('#check #change').addEventListener('click', () => { hideCheck(); showIntentModal({ title: 'What do you want to do now?' }); });
  }

  function showFocusCheck(m) {
    if (modalOpen()) { call('checkAnswer', { answer: 'ignored' }); return; }
    showCheckCard(`
      <div class="mark">${APP_NAME}</div>
      <div class="ask">Quick check. You came here to</div>
      <div class="intent">${esc(m.intent)}</div>
      <div class="q">Is that still what you're doing?</div>
      ${m.aiLine ? `<div class="ai">${esc(m.aiLine)}</div>` : ''}
      <div class="row"><button class="primary" id="yes">Yes, I'm on track</button><button id="no">I got distracted</button></div>`,
    40000, () => call('checkAnswer', { answer: 'ignored' }));

    $('#check #yes').addEventListener('click', () => {
      call('checkAnswer', { answer: 'on_track' });
      showCheckCard(`<div class="mark">${APP_NAME}</div><div class="q" style="margin-top:0">Good. I'll check in a little less often.</div>`, 2600);
    });
    $('#check #no').addEventListener('click', () => {
      call('checkAnswer', { answer: 'distracted' });
      showGetBack(m.intent);
    });
  }

  // ---------- time box ran out ----------
  function showTimeUp(m) {
    showCheckCard(`
      <div class="mark">${APP_NAME}</div>
      <div class="ask">Your ${m.plannedMin} minutes are up. Did you finish?</div>
      <div class="intent">${esc(m.intent)}</div>
      <div class="row">
        <button class="primary" id="fin">Yes, I finished it</button>
        <button id="more">15 more minutes</button>
        <button class="quiet" id="notimer">Keep going without a timer</button>
      </div>`, 0);
    $('#check #fin').addEventListener('click', completeFlow);
    $('#check #more').addEventListener('click', async () => { hideCheck(); await call('extendSession', { minutes: 15 }); });
    $('#check #notimer').addEventListener('click', async () => { hideCheck(); await call('extendSession', { minutes: 0 }); });
  }

  // ---------- break ended ----------
  function showBreakOver(m) {
    showCheckCard(`
      <div class="mark">${APP_NAME}</div>
      <div class="ask">Break's over. Back to</div>
      <div class="intent">${esc(m.intent)}</div>
      <div class="row">
        <button class="primary" id="back">Take me back</button>
        <button class="quiet" id="more">5 more minutes</button>
      </div>`, 0);
    $('#check #back').addEventListener('click', async () => { hideCheck(); await call('backToTask', { fromBreak: true }); });
    $('#check #more').addEventListener('click', async () => { hideCheck(); await call('startBreak', { minutes: 5, extend: true }); });
  }

  const cardHandlers = { distractionPrompt: showDistraction, focusCheck: showFocusCheck, noIntentPrompt: showNoIntent, timeUp: showTimeUp, breakOver: showBreakOver };
  chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
    if (!alive() || !enabled) return;
    const h = cardHandlers[msg?.type];
    if (!h) return;
    // In fullscreen (a lecture video, say) a card on the page can't be seen: say so, and the
    // background shows a system notification instead of counting the check-in as ignored.
    if (document.fullscreenElement && msg.type !== 'distractionPrompt') { respond({ shown: false }); return; }
    h(msg);
    respond({ shown: true });
  });

  // The pill follows the session; it's saved every minute for time tracking, so redraw only on visible changes.
  const visibleKey = (s) => s && [s.id, s.intent, s.breakUntil, s.endsAt].join('|');
  onSessionChange((next, prev) => {
    if (!alive()) return;
    session = next;
    if (session) $('#nudge').innerHTML = '';
    if (visibleKey(prev) !== visibleKey(next)) renderPill();
  });
  chrome.storage.onChanged.addListener((ch, area) => {
    if (!alive() || area !== 'local') return;
    if (ch.disabledUntil) {
      enabled = isOnNow(ch.disabledUntil.newValue || 0);
      if (!enabled) { // switched off: take everything off the page right away
        holdVideos(false);
        hideCheck();
        $('#modal').innerHTML = '';
        $('#nudge').innerHTML = '';
      }
      renderPill();
    }
    if (ch.settings) { showPillSetting = ch.settings.newValue?.showPill !== false; renderPill(); }
    if (ch.pillMin) { pillMin = !!ch.pillMin.newValue; renderPill(); }
  });

  // Give single-page sites (YouTube etc.) a moment to set the real page title.
  setTimeout(async () => {
    if (!alive()) return;
    const [r, store] = await Promise.all([call('hello'), chrome.storage.local.get('pillMin').catch(() => ({}))]);
    if (!r || !alive()) return;
    session = r.session;
    enabled = r.enabled !== false;
    recent = r.recent || [];
    showPillSetting = r.showPill !== false;
    pillMin = !!store.pillMin;
    renderPill();
    if (r.prompt) cardHandlers[r.prompt.type]?.(r.prompt);
  }, 1200);
})();
