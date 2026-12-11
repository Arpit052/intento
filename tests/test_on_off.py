import os, sys, tempfile, json
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
EXT, OUT = sys.argv[1], sys.argv[2]
ok = True
def check(n, c):
    global ok; ok &= bool(c); print(('PASS ' if c else 'FAIL ') + n)
def route(r):
    u = urlparse(r.request.url)
    title = 'Funny cats - YouTube' if 'youtube' in u.netloc else 'Decision Trees docs'
    r.fulfill(status=200, content_type='text/html', body=f'<!doctype html><meta charset="utf-8"><title>{title}</title><body style="font-family:sans-serif;background:#f4f5f7">{title}</body>')
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(prefix='intento-'), executable_path=CHROME, headless=True,
        viewport={'width': 1280, 'height': 760}, args=[f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--headless=new'])
    ctx.route('https://www.youtube.com/**', route); ctx.route('https://docs.example.org/**', route)
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=15000)
    ext = sw.url.split('/')[2]
    sw.evaluate("""() => { currentFocus = async () => { const [tab] = await chrome.tabs.query({active: true, lastFocusedWindow: true}); return { tab, focused: true }; }; isIdle = async () => false; }""")
    S = lambda: sw.evaluate("async () => readSession()")
    badge = lambda: sw.evaluate("async () => await chrome.action.getBadgeText({})")
    sw.evaluate("async () => { await handlers.setIntent({intent: 'Complete ML assignment', plannedMin: 25}); }")
    docs = ctx.new_page(); docs.goto('https://docs.example.org/x'); docs.bring_to_front(); docs.locator('.pill').wait_for(timeout=6000)

    pop = ctx.new_page(); pop.set_viewport_size({'width': 368, 'height': 430}); pop.goto(f'chrome-extension://{ext}/popup.html'); pop.bring_to_front(); pop.wait_for_timeout(500)
    check('popup header shows name and a switch that is on', pop.locator('#name').inner_text() == 'Intento' and pop.get_attribute('#power', 'aria-checked') == 'true')
    pop.screenshot(path=f'{OUT}/p1-popup-on.png')
    pop.click('#power'); pop.wait_for_timeout(600)
    check('switching off stores "off until turned on"', sw.evaluate("async () => (await chrome.storage.local.get('disabledUntil')).disabledUntil") == -1)
    check('popup shows the off state', 'Intento is off' in pop.locator('#now').inner_text() and pop.get_attribute('#power', 'aria-checked') == 'false')
    pop.screenshot(path=f'{OUT}/p2-popup-off.png')
    check('toolbar badge says OFF', badge() == 'OFF')
    docs.wait_for_timeout(400)
    check('pill disappears from open pages', docs.locator('.pill').count() == 0)

    yt = ctx.new_page(); yt.goto('https://www.youtube.com/watch?v=c'); yt.bring_to_front(); yt.wait_for_timeout(2500)
    check('no question on YouTube while off', yt.locator('.modal').count() == 0)
    c0 = S()['checks']
    sw.evaluate("async () => { await withState(async b => { b.session.lastReminderAt = 0; }); await tick(); }")
    check('no check-ins while off', S()['checks'] == c0)
    r = sw.evaluate("() => new Promise(res => dispatch({type: 'setIntent', intent: 'Something else'}, {}, res))")
    check('cannot start a session while off (clear error)', r['ok'] is False and 'is off' in r['error'])
    nt = ctx.new_page(); nt.goto(f'chrome-extension://{ext}/newtab.html'); nt.bring_to_front(); nt.wait_for_timeout(600)
    check('new tab shows the off state with a turn-on button', 'Switched off' in nt.locator('#note').inner_text() and nt.locator('#on').count() == 1)
    nt.screenshot(path=f'{OUT}/p3-newtab-off.png')

    # back on: timers move forward by the time it was off
    ends = S()['endsAt']
    sw.evaluate("async () => { await chrome.storage.local.set({ disabledAt: Date.now() - 20 * 60000 }); }")
    nt.click('#on'); nt.wait_for_timeout(600)
    s = S()
    check('turning on from the new tab works', sw.evaluate("async () => (await chrome.storage.local.get('disabledUntil')).disabledUntil") == 0)
    check('time box moved forward by the 20 minutes it was off', abs(s['endsAt'] - ends - 20 * 60000) < 3000)
    check('badge no longer says OFF', badge() != 'OFF')
    docs.bring_to_front(); docs.wait_for_timeout(600)
    check('pill comes back on open pages', docs.locator('.pill').count() == 1)

    # pause for 1 hour, then it turns itself back on
    pop.bring_to_front(); pop.reload(); pop.wait_for_timeout(400); pop.click('#pause'); pop.wait_for_timeout(500)
    until = sw.evaluate("async () => (await chrome.storage.local.get('disabledUntil')).disabledUntil")
    now = sw.evaluate('Date.now()')
    check('"Pause for 1 hour" pauses for an hour', 59 * 60000 < until - now <= 60 * 60000)
    check('popup says paused until a time', 'Paused until' in pop.locator('#now').inner_text())
    sw.evaluate("async () => { await chrome.storage.local.set({ disabledUntil: Date.now() - 1000 }); }")
    docs.bring_to_front(); sw.evaluate("async () => { await tick(); }")
    check('a timed pause ends by itself', sw.evaluate("async () => (await chrome.storage.local.get('disabledUntil')).disabledUntil") == 0)

    # settings page switch
    op = ctx.new_page(); op.goto(f'chrome-extension://{ext}/options.html'); op.bring_to_front(); op.wait_for_timeout(500)
    check('settings shows "Intento is on" with a switch', op.locator('#powerTitle').inner_text() == 'Intento is on')
    op.click('#power'); op.wait_for_timeout(500)
    check('settings switch turns it off', op.locator('#powerTitle').inner_text() == 'Intento is off')
    op.click('#power'); op.wait_for_timeout(500)
    check('and back on', op.locator('#powerTitle').inner_text() == 'Intento is on')
    ctx.close()
print('ALL PASSED' if ok else 'SOME FAILED')
