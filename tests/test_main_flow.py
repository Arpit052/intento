import os, sys, tempfile, json
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
EXT, OUT = sys.argv[1], sys.argv[2]
ok_all = True
def check(name, cond):
    global ok_all
    ok_all &= bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name)

def html(title, dark):
    bg, fg = ('#0f0f0f', '#ddd') if dark else ('#f4f5f7', '#222')
    return f"""<!doctype html><html><head><meta charset="utf-8"><title>{title}</title></head><body style="margin:0;background:{bg};color:{fg};font-family:sans-serif">
<div style="padding:22px;font-size:26px">{title}</div><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:16px;padding:20px">
{''.join('<div style="height:150px;background:rgba(127,127,127,.15);border-radius:12px"></div>' for _ in range(12))}</div><video muted autoplay loop></video></body></html>"""
def route(r):
    u = urlparse(r.request.url)
    if 'youtube' in u.netloc: body = html('Funny cat compilation - YouTube' if u.path.startswith('/watch') else 'YouTube', True)
    else: body = html('Decision Trees — scikit-learn docs', False)
    r.fulfill(status=200, content_type='text/html', body=body)

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(prefix='intento-'), executable_path=CHROME, headless=True,
        viewport={'width': 1280, 'height': 760}, args=[f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--headless=new'])
    ctx.route('https://www.youtube.com/**', route); ctx.route('https://docs.example.org/**', route)
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=15000)
    ext = sw.url.split('/')[2]
    sw.evaluate("""() => { currentFocus = async () => { const [tab] = await chrome.tabs.query({active: true, lastFocusedWindow: true}); return { tab, focused: true }; }; isIdle = async () => false; }""")
    S = lambda: sw.evaluate("async () => (await chrome.storage.local.get('session')).session")
    setS = lambda js: sw.evaluate("async () => { await withState(async b => { const s = b.session; " + js + " }); }")
    tick = lambda: sw.evaluate("async () => { await tick(); }")
    active = lambda: sw.evaluate("async () => (await chrome.tabs.query({active:true, lastFocusedWindow:true}))[0]?.url")

    nt = ctx.new_page(); nt.goto(f'chrome-extension://{ext}/newtab.html'); nt.wait_for_timeout(600)
    check('intro shown on first run', nt.locator('#intro').is_visible())
    nt.screenshot(path=f'{OUT}/1-newtab.png', full_page=True)
    nt.fill('#intent', 'Complete ML assignment'); nt.click('.seg[data-m="25"]'); nt.click('#start'); nt.wait_for_timeout(500)
    s = S(); check('time box 25 min saved', s['plannedMin'] == 25 and s['endsAt'] > 0)
    nt.screenshot(path=f'{OUT}/2-newtab-active.png')

    docs = ctx.new_page(); docs.goto('https://docs.example.org/ml'); docs.locator('.pill').wait_for(timeout=6000)
    check('pill shows minutes left', 'min left' in docs.locator('.pill').inner_text())
    yt = ctx.new_page(); yt.goto('https://www.youtube.com/watch?v=cats'); yt.bring_to_front()
    yt.locator('#distracted').wait_for(timeout=8000)
    yt.screenshot(path=f'{OUT}/3-distraction.png')
    yt.click('#distracted'); yt.wait_for_timeout(800)
    check('"No, take me back" switches to docs', 'docs.example.org' in (active() or ''))
    yt.bring_to_front(); yt.wait_for_timeout(1500)
    check('going straight back to YouTube asks again', yt.locator('#task').count() == 1)
    yt.click('#task'); yt.wait_for_timeout(300)
    check('allowed for ~15 min', 14 * 60000 < S()['allowed']['youtube.com'] - sw.evaluate('Date.now()') <= 15 * 60000)
    setS("s.allowed['youtube.com'] = Date.now() - 1000;"); sw.evaluate("() => recentPrompts.clear()")
    docs.bring_to_front(); docs.wait_for_timeout(300); yt.bring_to_front(); yt.wait_for_timeout(1500)
    check('after 15 min it asks "Still using YouTube"', 'Still using YouTube' in yt.locator('.modal').inner_text())
    yt.click('#brk'); yt.wait_for_timeout(300)
    s = S(); check('break started, 10 min, counted', s['breaks'] == 1 and s['breakUntil'] > 0)
    check('pill shows break', 'Break,' in yt.locator('.pill').inner_text())
    sw.evaluate("() => recentPrompts.clear()"); docs.bring_to_front(); docs.wait_for_timeout(300); yt.bring_to_front(); yt.wait_for_timeout(1500)
    check('no question during a break', yt.locator('#task').count() == 0)
    setS("s.breakUntil = Date.now() - 1000;"); tick()
    yt.locator('.check').wait_for(timeout=5000)
    check("break-over card shows", "Break's over" in yt.locator('.check').inner_text())
    yt.screenshot(path=f'{OUT}/4-break-over.png')
    yt.click('.check #back'); yt.wait_for_timeout(600)
    check('break-over "Take me back" switches to docs', 'docs.example.org' in (active() or ''))

    docs.bring_to_front(); setS("s.lastReminderAt = 0;"); tick()
    try:
        docs.locator('.check #yes').wait_for(timeout=6000)
    except Exception:
        print('DBG active', active(), '| docs checks', docs.locator('.check').count(), '| yt checks', yt.locator('.check').count(), '| yt modal', yt.locator('.modal').count())
        print('DBG session', json.dumps({k: S()[k] for k in ('lastReminderAt','intervalMin','breakUntil','endsAt','timeUpShown','checks')}), sw.evaluate('Date.now()'))
        print('DBG docs text', docs.locator('#intent-ext-root').count(), docs.evaluate("document.querySelectorAll('#intent-ext-root').length"))
        raise
    docs.screenshot(path=f'{OUT}/5-focus-check.png')
    docs.click('.check #yes'); docs.wait_for_timeout(300)
    check('on track -> next check-in later (7 -> 10 min)', S()['intervalMin'] == 10)
    setS("s.lastReminderAt = 0;"); tick(); docs.locator('.check #no').wait_for(timeout=6000)
    docs.click('.check #no'); docs.locator('.check #brk').wait_for(timeout=3000)
    check('distracted -> next check-in sooner (5 min)', S()['intervalMin'] == 5)
    docs.screenshot(path=f'{OUT}/6-get-back.png')
    docs.click('.check #back'); docs.wait_for_timeout(300)

    setS("s.endsAt = Date.now() - 1000;"); tick()
    docs.locator('.check #more').wait_for(timeout=6000)
    docs.screenshot(path=f'{OUT}/7-time-up.png')
    docs.click('.check #more'); docs.wait_for_timeout(300)
    s = S(); check('15 more minutes extends the time box', s['endsAt'] > sw.evaluate('Date.now()') and s['plannedMin'] == 40)

    ig_before = S()['ignored']
    sw.evaluate("() => recentPrompts.clear()"); setS("s.allowed = {};")
    yt.bring_to_front(); yt.locator('#task').wait_for(timeout=6000)
    setS("s.lastReminderAt = 0;"); tick(); yt.wait_for_timeout(500)
    check('check-in during an open question is counted as ignored (not lost)', S()['ignored'] == ig_before + 1)
    yt.click('#task'); docs.bring_to_front()

    docs.locator('#pdone').click(); docs.locator('#next').wait_for(timeout=3000); docs.click('#close')
    h = sw.evaluate("async () => (await chrome.storage.local.get('history')).history")[-1]
    check('history saved with plan, breaks, and returns never exceed distractions', h['status'] == 'completed' and h['plannedMin'] == 40 and h['breaks'] == 1 and h['returns'] == 2 and h['returns'] <= h['distracted'])
    print('   history:', json.dumps({k: h[k] for k in ('intent','status','plannedMin','checks','onTrack','ignored','distracted','returns','breaks','distractionsBySite')}))

    yt2 = ctx.new_page(); yt2.goto('https://www.youtube.com/'); yt2.bring_to_front()
    yt2.locator('.nudge').wait_for(timeout=8000)
    check('no intent + YouTube -> gentle corner nudge', yt2.locator('.nudge #browse').count() == 1)
    yt2.screenshot(path=f'{OUT}/8-no-intent-nudge.png')
    yt2.click('.nudge #browse'); yt2.wait_for_timeout(300)
    nt.bring_to_front(); nt.reload(); nt.wait_for_timeout(600)
    check('new tab remembers "just browsing"', "won't ask" in nt.locator('#note').inner_text())
    nt.click('#set'); nt.wait_for_timeout(200)
    check('recent intent offered as first chip', nt.locator('.chip').first.inner_text() == 'Complete ML assignment')


    # --- Shorts takes back a "for my task" permission ---
    nt.bring_to_front(); nt.click('#intent') if nt.locator('#intent').count() else None
    sw.evaluate("async () => { await handlers.setIntent({intent: 'Learn React hooks', plannedMin: 0}); }")
    yt3 = ctx.new_page(); yt3.goto('https://www.youtube.com/watch?v=lecture'); yt3.bring_to_front()
    yt3.locator('#task').wait_for(timeout=8000); yt3.click('#task'); yt3.wait_for_timeout(300)
    yt3.goto('https://www.youtube.com/shorts/abc'); yt3.locator('.modal').wait_for(timeout=8000)
    txt = yt3.locator('.modal').inner_text()
    check('opening Shorts after "for my task" asks again, with the reason', 'Still using YouTube' in txt and 'Shorts' in txt)
    yt3.screenshot(path=f'{OUT}/11-shorts.png')
    yt3.click('#distracted'); yt3.wait_for_timeout(500)

    # --- re-injection into an already-open tab (what happens after an update) leaves exactly one live copy ---
    docs.bring_to_front(); docs.wait_for_timeout(300)
    tid = sw.evaluate("async () => (await chrome.tabs.query({active:true, lastFocusedWindow:true}))[0].id")
    sw.evaluate(f"async () => {{ await injectInto({tid}); }}"); docs.wait_for_timeout(1800)
    hosts = docs.evaluate("document.querySelectorAll('#intent-ext-root').length")
    check('after re-injection there is exactly one INTENT overlay on the page', hosts == 1)
    check('pill still shows after re-injection', docs.locator('.pill').count() == 1)
    before = S()['ignored']
    setS("s.lastReminderAt = 0;"); tick(); docs.locator('.check #yes').wait_for(timeout=6000)
    check('only one check-in card after re-injection', docs.locator('.check').count() == 1)
    docs.click('.check #yes'); docs.wait_for_timeout(300)
    check('answer recorded once (not twice by a stale copy)', S()['onTrack'] == 1 and S()['ignored'] == before)

    # --- ending a break early gives back the unused time to the time box ---
    sw.evaluate("async () => { await handlers.extendSession({minutes: 30}); }")
    ends0 = S()['endsAt']
    sw.evaluate("async () => { await handlers.startBreak({minutes: 10}); }")
    sw.evaluate("async () => { await handlers.endBreak({}); }")
    check('ending a break early returns unused time to the time box', abs(S()['endsAt'] - ends0) < 5000)

    # --- API errors are reported, not swallowed ---
    r = sw.evaluate("() => new Promise(res => dispatch({type: 'setIntent', intent: ' '}, {}, res))")
    check('API returns a clear error for an empty intent', r.get('ok') is False and 'few words' in r.get('error', ''))
    r = sw.evaluate("() => new Promise(res => dispatch({type: 'nope'}, {}, res))")
    check('API rejects unknown messages', r.get('ok') is False)
    sw.evaluate("async () => { await handlers.completeSession(); }")
    rep = ctx.new_page(); rep.goto(f'chrome-extension://{ext}/reflection.html'); rep.wait_for_timeout(700)
    check('reflection page has no export button', rep.locator('text=Export').count() == 0)
    check('reflection story reads correctly', 'You set out to do' in rep.locator('#story').inner_text())
    rep.screenshot(path=f'{OUT}/9-reflection.png', full_page=True)
    op = ctx.new_page(); op.goto(f'chrome-extension://{ext}/options.html'); op.wait_for_timeout(500)
    op.screenshot(path=f'{OUT}/12-settings.png', full_page=True)
    check('settings has delete-data button', op.locator('#clear').count() == 1)
    pop = ctx.new_page(); pop.set_viewport_size({'width': 372, 'height': 420}); pop.goto(f'chrome-extension://{ext}/popup.html'); pop.wait_for_timeout(500)
    pop.screenshot(path=f'{OUT}/10-popup.png')
    errs = sw.evaluate("async () => (await chrome.storage.local.get('lastError')).lastError || null")
    print('lastError:', errs)
    ctx.close()
print('ALL PASSED' if ok_all else 'SOME FAILED')
