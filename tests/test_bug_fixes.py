import os, sys, tempfile, json
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
EXT = sys.argv[1]
ok = True
def check(n, c):
    global ok; ok &= bool(c); print(('PASS ' if c else 'FAIL ') + n)
def route(r):
    u = urlparse(r.request.url)
    title = 'Funny cats - YouTube' if 'youtube' in u.netloc else 'Decision Trees docs'
    r.fulfill(status=200, content_type='text/html', body=f'<!doctype html><meta charset="utf-8"><title>{title}</title><body style="font-family:sans-serif">{title}<video muted autoplay loop></video></body>')
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(prefix='intento-'), executable_path=CHROME, headless=True,
        args=[f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--headless=new'])
    ctx.route('https://www.youtube.com/**', route); ctx.route('https://docs.example.org/**', route)
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=15000)
    ext = sw.url.split('/')[2]
    sw.evaluate("""() => { currentFocus = async () => { const [tab] = await chrome.tabs.query({active: true, lastFocusedWindow: true}); return { tab, focused: true }; }; isIdle = async () => false; }""")
    S = lambda: sw.evaluate("async () => readSession()")
    setS = lambda js: sw.evaluate("async () => { await withState(async b => { const s = b.session; " + js + " }); }")
    H = lambda: sw.evaluate("async () => (await chrome.storage.local.get('history')).history || []")

    # tiny switched session is not saved
    sw.evaluate("async () => { await handlers.setIntent({intent: 'typo intnet'}); await handlers.setIntent({intent: 'Complete ML assignment'}); }")
    check('intent changed within a minute is not counted as a separate thing', len(H()) == 0)

    # same-tab drift: docs -> YouTube in the same tab -> "No, take me back" returns to docs
    pg = ctx.new_page(); pg.goto('https://docs.example.org/trees'); pg.bring_to_front(); pg.wait_for_timeout(1600)
    check('docs page recorded as the work page', S()['lastProductiveUrl'].startswith('https://docs.example.org/trees'))
    pg.goto('https://www.youtube.com/watch?v=cats'); pg.locator('#distracted').wait_for(timeout=8000)
    pg.click('#distracted'); pg.wait_for_timeout(1500)
    check('same tab: "No, take me back" goes back to the docs page', pg.url.startswith('https://docs.example.org/trees'))

    # no check-in while on the INTENT new tab page
    nt = ctx.new_page(); nt.goto(f'chrome-extension://{ext}/newtab.html'); nt.bring_to_front(); nt.wait_for_timeout(500)
    c0 = S()['checks']; setS("s.lastReminderAt = 0;"); sw.evaluate("async () => { await tick(); }")
    check('no check-in on the new tab page (intent is already shown there)', S()['checks'] == c0)

    # break-over "5 more minutes" extends the same break
    pg.bring_to_front(); pg.wait_for_timeout(300)
    sw.evaluate("async () => { await handlers.startBreak({minutes: 10}); }")
    setS("s.breakUntil = Date.now() - 1000;"); sw.evaluate("async () => { await tick(); }")
    pg.locator('.check #more').wait_for(timeout=6000); pg.click('.check #more'); pg.wait_for_timeout(400)
    s = S(); check('"5 more minutes" after a break is the same break (count stays 1)', s['breaks'] == 1 and s['breakUntil'] > 0)
    # pressing Break again during a break doesn't double-extend the time box
    sw.evaluate("async () => { await handlers.endBreak({}); await handlers.extendSession({minutes: 30}); }")
    e0 = S()['endsAt']
    sw.evaluate("async () => { await handlers.startBreak({minutes: 10}); await handlers.startBreak({minutes: 10}); }")
    check('a second Break press during a break adds no extra time-box minutes', abs(S()['endsAt'] - (e0 + 600000)) < 3000 and S()['breaks'] == 2)
    sw.evaluate("async () => { await handlers.endBreak({}); }")

    # settings change applies to the running session
    sw.evaluate("async () => { const { settings = {} } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, reminderMin: 12 } }); }")
    pg.wait_for_timeout(800)
    check('changing the check-in time applies to the running session', S()['intervalMin'] == 12)

    # on-track rate only counts answered check-ins
    sw.evaluate("async () => { await withState(async b => { b.session.checks = 4; b.session.onTrack = 1; b.session.offTrack = 1; b.session.ignored = 0; }); }")
    rate = sw.evaluate("async () => (await todaySummary()).onTrackRate")
    check('"on track" rate ignores check-ins that got no answer (1 of 2 answered = 50%)', abs(rate - 0.5) < 1e-9)

    # card buttons are scoped to their own card: distraction modal + time-up card at once
    sw.evaluate("async () => { await handlers.endSession(); await handlers.setIntent({intent: 'Write report', plannedMin: 25}); }")
    yt = ctx.new_page(); yt.goto('https://www.youtube.com/watch?v=x'); yt.bring_to_front(); yt.locator('#modal #task').wait_for(timeout=8000)
    setS("s.endsAt = Date.now() - 1000;"); sw.evaluate("async () => { await tick(); }")
    yt.locator('.check #tfin, .check #fin').first.wait_for(timeout=6000)
    yt.click('#modal #task'); yt.wait_for_timeout(300)
    check('answering the question leaves the time-up card working', yt.locator('.check #more').count() == 1 and yt.locator('#modal .modal').count() == 0)
    yt.click('.check #more'); yt.wait_for_timeout(300)
    check('time-up "15 more minutes" still works alongside', S()['endsAt'] > sw.evaluate('Date.now()'))
    ctx.close()
print('ALL PASSED' if ok else 'SOME FAILED')
