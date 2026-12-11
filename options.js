(async () => {
  const $ = (id) => document.getElementById(id);
  const s = await getSettings();

  $('reminderMin').value = s.reminderMin;
  $('reflectionTime').value = s.reflectionTime;
  $('showPill').checked = s.showPill;
  $('sites').value = s.distractingSites.join('\n');
  $('apiKey').value = s.apiKey;
  $('model').value = s.model;

  // config.js (an optional built-in key) is only loaded by the background, so ask it.
  const builtIn = await api('getState').then((r) => r.aiBuiltIn).catch(() => false);
  function aiStatus() {
    const own = $('apiKey').value.trim();
    $('aiStatus').innerHTML = own ? '<span style="color:var(--good)">AI is on, using your key.</span>'
      : builtIn ? '<span style="color:var(--good)">AI is on, built into this copy of ${APP_NAME}.</span>'
      : '<span class="muted">AI is off. Everything else works without it.</span>';
  }
  aiStatus();
  $('apiKey').addEventListener('input', aiStatus);

  const { lastError } = await chrome.storage.local.get('lastError');
  if (lastError && Date.now() - lastError.at < DAY_MS) {
    $('testOut').innerHTML = `<span style="color:var(--warn)">Last AI error at ${new Date(lastError.at).toLocaleTimeString()}: ${escapeHtml(lastError.message)}</span>`;
  }

  $('save').addEventListener('click', async () => {
    const settings = validateSettings({
      reminderMin: $('reminderMin').value,
      reflectionTime: $('reflectionTime').value,
      showPill: $('showPill').checked,
      distractingSites: $('sites').value.split(/[\s,]+/),
      apiKey: $('apiKey').value,
      model: $('model').value,
      staleMin: s.staleMin,
    });
    await chrome.storage.local.set({ settings });
    $('reminderMin').value = settings.reminderMin;
    $('sites').value = settings.distractingSites.join('\n');
    $('status').textContent = 'Saved.';
    setTimeout(() => { $('status').textContent = ''; }, 3000);
  });

  // On/off switch (same as the toolbar popup)
  async function renderPower() {
    const { disabledUntil = 0 } = await chrome.storage.local.get('disabledUntil');
    const on = isOnNow(disabledUntil);
    $('power').setAttribute('aria-checked', String(on));
    $('powerTitle').textContent = powerLabel(disabledUntil);
    $('powerSub').textContent = on
      ? 'Turn it off when you want a break from questions and check-ins. You can also right-click the toolbar icon.'
      : "While it's off, it won't ask, remind or track anything.";
  }
  renderPower();
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.disabledUntil) renderPower(); });
  $('power').addEventListener('click', async () => {
    const on = $('power').getAttribute('aria-checked') === 'true';
    try { await api('setEnabled', { enabled: !on }); } catch (e) { $('powerSub').textContent = e.message; }
  });

  $('test').addEventListener('click', async () => {
    $('testOut').textContent = 'Testing…';
    try {
      const r = await api('testAI', { apiKey: $('apiKey').value.trim(), model: $('model').value.trim() });
      $('testOut').innerHTML = `<span style="color:var(--good)">Working.</span> For the intent "ML assignment on decision trees", a YouTube video called "Decision Trees explained" got:<pre>${escapeHtml(JSON.stringify(r.sample, null, 2))}</pre>`;
    } catch (e) {
      $('testOut').innerHTML = `<span style="color:var(--bad)">Didn't work:</span> ${escapeHtml(e.message)}`;
    }
  });

  $('clear').addEventListener('click', async () => {
    if ($('clear').dataset.armed !== '1') {
      $('clear').dataset.armed = '1';
      $('clear').textContent = 'Click again to delete everything';
      return;
    }
    try {
      await api('clearData');
      $('clearOut').textContent = 'Deleted. Settings were kept.';
    } catch (e) {
      $('clearOut').textContent = e.message;
    }
    $('clear').dataset.armed = '';
    $('clear').textContent = `Delete all my ${APP_NAME} data`;
  });
})();
