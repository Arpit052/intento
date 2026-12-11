import os, sys, tempfile
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
from playwright.sync_api import sync_playwright
EXT = sys.argv[1]
ok = True
def check(n, c):
    global ok; ok &= bool(c); print(('PASS ' if c else 'FAIL ') + n)
def route(r):
    r.fulfill(status=200, content_type='text/html', body='<!doctype html><meta charset="utf-8"><title>Lecture</title><body><button id="fs" onclick="document.documentElement.requestFullscreen()">fullscreen</button></body>')
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(prefix='intento-'), executable_path=CHROME, headless=True,
        args=[f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--headless=new'])
    ctx.route('https://docs.example.org/**', route)
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=15000)
    sw.evaluate("""() => { currentFocus = async () => { const [tab] = await chrome.tabs.query({active: true, lastFocusedWindow: true}); return { tab, focused: true }; }; isIdle = async () => false; }""")
    fonts = lambda pg: pg.evaluate("[...document.fonts].some(f => f.family.includes('Intent'))")
    pg = ctx.new_page(); pg.goto('https://docs.example.org/a'); pg.bring_to_front(); pg.wait_for_timeout(2000)
    check('no session: Intento loads no fonts on the page', not fonts(pg))
    sw.evaluate("async () => { await handlers.setIntent({intent: 'Watch the lecture'}); }")
    pg.locator('.pill').wait_for(timeout=5000)
    check('fonts load once something is shown', fonts(pg))
    pg.click('#fs'); pg.wait_for_timeout(500)
    check('page is fullscreen', pg.evaluate("!!document.fullscreenElement"))
    made = sw.evaluate("""async () => {
      const made = []; const orig = chrome.notifications.create;
      chrome.notifications.create = (id, o) => made.push(id);
      await withState(async b => { b.session.lastReminderAt = 0; });
      await tick(); chrome.notifications.create = orig; return made; }""")
    check('check-in in fullscreen becomes a system notification', any(m.startswith('focus-check') for m in made))
    check('no invisible card left on the page', pg.locator('.check').count() == 0)
    ctx.close()
print('ALL PASSED' if ok else 'SOME FAILED')
