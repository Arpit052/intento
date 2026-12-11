import os, sys, tempfile
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
EXT = sys.argv[1]
ok = True
def check(n, c):
    global ok; ok &= bool(c); print(('PASS ' if c else 'FAIL ') + n)
def route(r):
    host = urlparse(r.request.url).netloc
    title = 'Spotify - Web Player' if 'spotify' in host else ('Docs' if 'docs' in host else 'YouTube')
    r.fulfill(status=200, content_type='text/html', body=f'<!doctype html><meta charset="utf-8"><title>{title}</title><body>{title}</body>')
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(prefix='intento-'), executable_path=CHROME, headless=True,
        args=[f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--headless=new'])
    for h in ('https://open.spotify.com/**', 'https://docs.example.org/**'): ctx.route(h, route)
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=15000)
    sw.evaluate("""() => { currentFocus = async () => { const [tab] = await chrome.tabs.query({active: true, lastFocusedWindow: true}); return { tab, focused: true }; }; isIdle = async () => false; }""")
    S = lambda: sw.evaluate("async () => readSession()")
    check('Spotify is on the default list', 'spotify.com' in sw.evaluate("async () => (await getSettings()).distractingSites"))

    # migration: a saved list from before gets Spotify once; removing it later sticks
    r = sw.evaluate("""async () => {
      await chrome.storage.local.set({ settings: { distractingSites: ['youtube.com', 'reddit.com'] }, addedDefaults: [] });
      await addNewDefaultSites();
      const after = (await chrome.storage.local.get('settings')).settings.distractingSites;
      await chrome.storage.local.set({ settings: { distractingSites: ['youtube.com', 'reddit.com'] } }); // user removes it
      await addNewDefaultSites();
      const again = (await chrome.storage.local.get('settings')).settings.distractingSites;
      return { after, again };
    }""")
    check('existing users get Spotify added once on update', 'spotify.com' in r['after'])
    check('if they remove it, it is not added back', 'spotify.com' not in r['again'])
    sw.evaluate("async () => { await chrome.storage.local.remove('settings'); }")

    # music while working: second yes = rest of the session
    sw.evaluate("async () => { await handlers.setIntent({intent: 'Write the report'}); }")
    sp = ctx.new_page(); sp.goto('https://open.spotify.com/'); sp.bring_to_front()
    sp.locator('#modal #task').wait_for(timeout=8000)
    check('Spotify asks "Is Spotify part of that?"', 'Is Spotify part of that?' in sp.locator('#modal').inner_text())
    sp.click('#modal #task'); sp.wait_for_timeout(300)
    left = S()['allowed']['spotify.com'] - sw.evaluate('Date.now()')
    check('first yes allows 15 minutes', 14 * 60000 < left <= 15 * 60000)
    sw.evaluate("async () => { await withState(async b => { b.session.allowed['spotify.com'] = Date.now() - 1000; }); recentPrompts.clear(); }")
    d = ctx.new_page(); d.goto('https://docs.example.org/'); d.bring_to_front(); d.wait_for_timeout(300); sp.bring_to_front()
    sp.locator('#modal #task').wait_for(timeout=8000)
    txt = sp.locator('#modal').inner_text()
    check('after 15 minutes: "Still using Spotify for that?" and says yes = rest of session', 'Still using Spotify' in txt and 'rest of this session' in txt)
    sp.click('#modal #task'); sp.wait_for_timeout(300)
    check('second yes allows it for the rest of the session', S()['allowed']['spotify.com'] > sw.evaluate('Date.now()') + 365 * 24 * 3600000)
    sw.evaluate("() => recentPrompts.clear()"); d.bring_to_front(); d.wait_for_timeout(300); sp.bring_to_front(); sp.wait_for_timeout(2000)
    check('no more questions on Spotify in this session', sp.locator('#modal .modal').count() == 0)
    sw.evaluate("async () => { await handlers.setIntent({intent: 'Something new'}); }")
    check('a new session starts with no allowed sites', S()['allowed'] == {})
    ctx.close()
print('ALL PASSED' if ok else 'SOME FAILED')
