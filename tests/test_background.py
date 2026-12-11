import os, sys, tempfile, json
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
from playwright.sync_api import sync_playwright
EXT=sys.argv[1]
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(prefix='intento-'), executable_path=CHROME, headless=True,
        args=[f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--headless=new'])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=15000)
    # 1. migration from a v0.2 session
    r = sw.evaluate("""async () => {
      await chrome.storage.local.set({ session: { id: 'old', intent: 'Old task', startedAt: Date.now() - 600000, allowed: { 'youtube.com': true }, checks: 2 } });
      const s = await readSession();
      return { allowedFuture: s.allowed['youtube.com'] > Date.now(), breakUntil: s.breakUntil, checks: s.checks, intervalMin: s.intervalMin };
    }""")
    print('PASS' if r['allowedFuture'] and r['breakUntil'] == 0 and r['checks'] == 2 else 'FAIL', 'v0.2 session migrates:', r)
    # 2. time box ends while the browser is in the background -> system notification
    r = sw.evaluate("""async () => {
      const made = [];
      const orig = chrome.notifications.create;
      chrome.notifications.create = (id, opts) => { made.push({ id, title: opts.title }); };
      currentFocus = async () => ({ tab: null, focused: false });
      isIdle = async () => false;
      await handlers.setIntent({ intent: 'Write report', plannedMin: 25 });
      await withState(async b => { b.session.endsAt = Date.now() - 1000; });
      await tick();
      chrome.notifications.create = orig;
      return made;
    }""")
    print('PASS' if r and r[0]['id'].startswith('time-up') else 'FAIL', 'time-up notifies when browser is in background:', r)
    # 3. no check-in while in another app
    r = sw.evaluate("""async () => {
      await withState(async b => { b.session.lastReminderAt = 0; b.session.timeUpShown = true; });
      const before = (await readSession()).checks;
      await tick();
      return { before, after: (await readSession()).checks };
    }""")
    print('PASS' if r['before'] == r['after'] else 'FAIL', 'no check-in while browser is in background:', r)
    ctx.close()
