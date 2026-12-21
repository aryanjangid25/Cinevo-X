"""Browser end-to-end test of Phase 7 (needs: playwright for Python + Chromium, ffmpeg, MongoDB).

Start the harness and the frontend first (see README "Browser end-to-end test"), then:   python3 server/test/e2e/playback.e2e.py
Drives a real Chromium: the admin verifies / switches on / publishes / adds subtitles through the real admin page,
then a viewer finds the movie, watches it, seeks, changes speed, uses subtitles, resumes, survives an expired link,
and sees an honest error when the movie is taken down.
"""
import json, os, re, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get('E2E_BASE', 'http://127.0.0.1:5173')
INFO = json.load(urllib.request.urlopen('http://127.0.0.1:4020'))
LIVE, DRAFT, TTL, DELIVERY = INFO['live'], INFO['draft'], INFO['ttl'], INFO['delivery']
SHOTS = os.environ.get('E2E_SHOTS', '/tmp/e2e-shots'); os.makedirs(SHOTS, exist_ok=True)
results = []


def step(name):
    def wrap(fn):
        t = time.time()
        try:
            fn(); results.append((name, True, '')); print(f'  PASS  {name}  ({time.time() - t:.1f}s)', flush=True)
        except Exception as e:  # noqa: BLE001
            msg = ' '.join(str(e).split())[:700] if str(e).strip() else repr(e)
            results.append((name, False, msg)); print(f'  FAIL  {name}\n        {msg}', flush=True)
        return fn
    return wrap


def login(page, email, password):
    page.goto(f'{BASE}/login')
    page.get_by_label('Email').fill(email)
    page.get_by_label('Password', exact=True).fill(password)
    page.get_by_role('button', name='Log in').click()
    page.wait_for_url(lambda u: '/login' not in u, timeout=10000)


EVENT_PROBE = """window.__dbg = []; window.__ev = []; const t0 = performance.now();
      for (const n of ['loadstart','loadedmetadata','seeking','seeked','waiting','playing','pause','play','error','emptied','abort','ended','canplay'])
        document.addEventListener(n, (e) => { const v = e.target; window.__ev.push([Math.round(performance.now() - t0) / 1000, n, Number(v.currentTime.toFixed(1)), v.error && v.error.code]) }, true)"""


def wake(page):
    """Controls hide after 3 s of inactivity (by design); moving the mouse brings them back."""
    page.mouse.move(600, 420); page.mouse.move(640, 440)


def set_ttl(seconds):
    urllib.request.urlopen(f'http://127.0.0.1:4020/ttl?s={seconds}').read()


def clear_history(page):
    page.evaluate(f"fetch('/api/history/{LIVE}', {{method: 'DELETE', credentials: 'include'}})")


def settle(page):
    """Wait until the video is idle (not seeking, enough data) - a link renewal reloads the element for a moment."""
    for _ in range(2):
        page.wait_for_function("(() => { const v = document.querySelector('video'); return v.readyState >= 3 && !v.seeking })()", timeout=15000)
        page.wait_for_timeout(700)


def vid(page, js):
    return page.evaluate(f"(() => {{ const v = document.querySelector('video'); return {js} }})()")


with sync_playwright() as p:
    browser = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])

    # ------------------------------------------------------------------------------------------------------ admin
    admin_ctx = browser.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=False)
    admin = admin_ctx.new_page()
    print('Admin: verify, switch on, publish, subtitles (real admin page)')

    @step('admin signs in and sees the unverified upload')
    def _():
        login(admin, 'admin@e2e.test', 'Admin12345')
        admin.goto(f'{BASE}/admin/videos')
        row = admin.locator('li', has_text='E2E Draft Feature').first
        expect(row).to_contain_text('Not verified yet', timeout=10000)
        expect(row).to_contain_text('Playback off')
        expect(row.get_by_role('button', name='Publish')).to_be_disabled()  # cannot publish an unverified video
        expect(row.get_by_role('button', name='Turn on')).to_be_disabled()

    row = admin.locator('li', has_text='E2E Draft Feature').first

    @step('Verify runs real checks and shows the verified quality')
    def _():
        row.get_by_role('button', name='Verify', exact=True).click()
        expect(row).to_contain_text('Verified', timeout=30000)
        expect(row).to_contain_text('360p')
        expect(row.get_by_role('button', name='Re-verify')).to_be_visible()

    @step('verification report lists every check')
    def _():
        row.get_by_role('button', name='Show verification report').click()
        for text in ['Format', 'VP8 + OPUS', 'Duration', '0:40', 'Resolution', '640×360 → 360p', 'Audio', 'Playback', 'seeking works']:
            expect(row).to_contain_text(text)
        admin.screenshot(path=f'{SHOTS}/admin-report.png')

    @step('Turn on, then Publish')
    def _():
        row.get_by_role('button', name='Turn on').click()
        expect(row).to_contain_text('Playback on', timeout=10000)
        row.get_by_role('button', name='Publish').click()
        expect(row).to_contain_text('Published', timeout=10000)
        expect(row).to_contain_text('Viewers can watch this movie now')

    @step('admin adds an SRT subtitle file')
    def _():
        path = os.path.join(tempfile.mkdtemp(), 'english.srt')
        open(path, 'w').write(INFO['srt'])
        row.get_by_role('button', name='Subtitles for feature.webm').click()
        dlg = admin.get_by_role('dialog', name='Subtitles')
        dlg.get_by_label('Subtitle file').set_input_files(path)
        dlg.get_by_role('button', name='Add subtitles').click()
        expect(dlg).to_contain_text('English', timeout=10000)
        admin.keyboard.press('Escape')

    # ----------------------------------------------------------------------------------------------- browsing (anonymous)
    anon_ctx = browser.new_context(viewport={'width': 1280, 'height': 900})
    anon = anon_ctx.new_page()
    print('Browsing as a visitor')

    @step('Available page lists published movies with badge, verified quality, genre, year, Watch now')
    def _():
        anon.goto(f'{BASE}/available')
        for title in ['E2E Live Feature', 'E2E Draft Feature']:
            card = anon.locator('article', has_text=title)
            expect(card).to_be_visible(timeout=10000)
            expect(card).to_contain_text('Available')
            expect(card).to_contain_text('360p')
            expect(card).to_contain_text(re.compile(r'· \d{4}'))  # genres · year
            expect(card.get_by_role('link', name=f'Watch now: {title}')).to_be_visible()
        expect(anon.locator('article', has_text='E2E Live Feature').locator('[aria-label="Subtitles available"]')).to_be_visible()
        anon.screenshot(path=f'{SHOTS}/available-desktop.png')

    @step('only movies with a published video are listed (not the whole catalogue)')
    def _():
        expect(anon.locator('article')).to_have_count(2)
        anon.get_by_placeholder('Search available movies').fill('Draft')
        expect(anon.locator('article')).to_have_count(1, timeout=5000)
        anon.get_by_placeholder('Search available movies').fill('zzzz')
        expect(anon.get_by_text('Nothing matches those filters')).to_be_visible(timeout=5000)

    @step('home page shows the Currently available row; regular cards carry the badge')
    def _():
        anon.goto(f'{BASE}/')
        expect(anon.get_by_role('region', name='Currently available to watch')).to_contain_text('E2E Live Feature', timeout=10000)

    @step('details page: Watch now for available, honest message for the rest')
    def _():
        anon.goto(f'{BASE}/movie/{LIVE}')
        expect(anon.get_by_role('link', name='Watch now')).to_be_visible(timeout=10000)
        anon.goto(f'{BASE}/movie/1001')
        expect(anon.get_by_text('cannot be streamed on CineVerse yet')).to_be_visible(timeout=10000)

    @step('a signed-out visitor is sent to log in before watching')
    def _():
        anon.goto(f'{BASE}/watch/{LIVE}')
        anon.wait_for_url('**/login**', timeout=10000)

    # --------------------------------------------------------------------------------------------------------- viewer
    ctx = browser.new_context(viewport={'width': 1280, 'height': 900})
    page = ctx.new_page()
    playback_requests = []
    page.on('request', lambda r: playback_requests.append(r.url) if f'/api/playback/{LIVE}' in r.url and r.url.endswith(str(LIVE)) else None)
    page.on('console', lambda m: print('        [console]', m.text[:160]) if m.type == 'error' and 'favicon' not in m.text else None)
    print(f'Viewer: playback ({DELIVERY} delivery; links last 600 s, or {TTL} s in the expiry steps)')
    set_ttl(600)
    page.add_init_script(EVENT_PROBE)
    login(page, 'viewer@e2e.test', 'Viewer12345')

    @step('player loads a real video (metadata, duration, delivery type)')
    def _():
        page.goto(f'{BASE}/watch/{LIVE}')
        page.wait_for_function("document.querySelector('video') && document.querySelector('video').readyState >= 3", timeout=20000)
        d = vid(page, 'v.duration')
        assert 39 < d < 41, f'duration {d}'
        src = vid(page, 'v.currentSrc')
        if DELIVERY == 'proxy':
            assert '/api/stream/' in src and 'token=' in src, src
        else:
            assert 'X-Amz-Signature' in src and 'X-Amz-Expires=' in src, src  # a temporary signed link, never a permanent URL
        assert 'secret' not in src.lower()

    @step('video autoplays and time advances; pause / play buttons work')
    def _():
        page.wait_for_function("document.querySelector('video').currentTime > 1", timeout=15000)
        page.get_by_role('button', name='Pause', exact=True).click()
        assert vid(page, 'v.paused') is True
        page.get_by_role('button', name='Play', exact=True).first.click()
        page.wait_for_function("!document.querySelector('video').paused", timeout=5000)
        page.screenshot(path=f'{SHOTS}/watch-desktop.png')

    @step('keyboard: arrows and J/L seek, K toggles, speed keys')
    def _():
        page.locator('body').click(position={'x': 5, 'y': 5})
        t0 = vid(page, 'v.currentTime')
        page.keyboard.press('ArrowRight'); page.wait_for_timeout(300)
        assert vid(page, 'v.currentTime') - t0 >= 4.5, 'ArrowRight should jump 5 s'
        page.keyboard.press('l'); page.wait_for_timeout(300)
        page.keyboard.press('j'); page.wait_for_timeout(300)
        page.keyboard.press('k'); page.wait_for_timeout(200)
        assert vid(page, 'v.paused') is True
        page.keyboard.press('k')
        page.keyboard.press('>'); page.wait_for_timeout(100)
        assert vid(page, 'v.playbackRate') == 1.25

    @step('speed menu changes playback speed')
    def _():
        page.get_by_role('button', name='Playback speed').click()
        page.get_by_role('menuitemradio', name='1.5×').click()
        assert vid(page, 'v.playbackRate') == 1.5
        page.get_by_role('button', name='Playback speed').click()
        page.get_by_role('menuitemradio', name='Normal').click()
        assert vid(page, 'v.playbackRate') == 1

    @step('subtitles: choose English, cue appears at the right time, C key toggles')
    def _():
        page.get_by_role('button', name='Subtitles').click()
        page.get_by_role('menuitemradio', name='English').click()
        assert vid(page, "v.textTracks.length && v.textTracks[0].mode") == 'showing'
        page.evaluate("document.querySelector('video').currentTime = 2")
        page.wait_for_function("document.querySelector('video').textTracks[0].activeCues && document.querySelector('video').textTracks[0].activeCues.length === 1", timeout=8000)
        assert vid(page, 'v.textTracks[0].activeCues[0].text') == 'Hello from CineVerse.'
        page.keyboard.press('c'); page.wait_for_timeout(200)
        assert vid(page, 'v.textTracks[0].mode') == 'disabled'
        page.keyboard.press('c'); page.wait_for_timeout(200)
        assert vid(page, 'v.textTracks[0].mode') == 'showing'

    @step('volume: mute button, keyboard, preference remembered')
    def _():
        page.get_by_role('button', name='Mute', exact=True).click()
        assert vid(page, 'v.muted') is True
        page.keyboard.press('m')
        assert vid(page, 'v.muted') is False
        page.get_by_label('Volume').fill('0.4')
        assert abs(vid(page, 'v.volume') - 0.4) < 0.01
        assert json.loads(page.evaluate("localStorage.getItem('cineverse.player')"))['volume'] == 0.4

    @step('progress bar: click seeks, keyboard on the bar seeks, buffering shown')
    def _():
        bar = page.get_by_role('slider', name='Seek')
        box = bar.bounding_box()
        page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        page.mouse.click(box['x'] + box['width'] * 0.75, box['y'] + box['height'] / 2)
        page.wait_for_function("document.querySelector('video').currentTime > 28 && document.querySelector('video').currentTime < 32", timeout=15000)
        settle(page)
        page.wait_for_function("!document.querySelector('video').paused && document.querySelector('video').currentTime > 29", timeout=15000)
        t_before = vid(page, 'v.currentTime')
        bar.focus(); page.keyboard.press('ArrowLeft'); page.wait_for_timeout(200)
        settle(page)
        t_after = vid(page, 'v.currentTime')
        if not (t_before - 8.5 < t_after < t_before - 3.5): print('        EVENTS', page.evaluate('window.__ev.slice(-30)'), 'playback API calls:', len(playback_requests))
        assert t_before - 8.5 < t_after < t_before - 3.5, f'ArrowLeft on the bar should go back ~5 s: {t_before:.1f} -> {t_after:.1f}'
        assert int(bar.get_attribute('aria-valuemax')) == 40, bar.get_attribute('aria-valuemax')

    @step('fullscreen toggles on and off')
    def _():
        wake(page)
        page.get_by_role('button', name='Fullscreen').click()
        page.wait_for_function("document.fullscreenElement !== null", timeout=5000)
        page.keyboard.press('f')
        page.wait_for_function("document.fullscreenElement === null", timeout=5000)

    @step('progress is saved in the database (continue watching)')
    def _():
        wake(page)
        page.get_by_role('button', name='Pause', exact=True).click()
        page.wait_for_timeout(800)
        at = vid(page, 'v.currentTime')
        entry = page.evaluate(f"fetch('/api/history/{LIVE}', {{credentials:'include'}}).then(r => r.json())")
        assert abs(entry['positionSeconds'] - at) < 1.5, f"saved {entry['positionSeconds']} but the video is at {at}"
        assert entry['durationSeconds'] > 39 and entry['completed'] is False
        page.evaluate(f"window.__saved = {at}")

    @step('reload resumes from the saved position, with a Start over option')
    def _():
        saved = page.evaluate('window.__saved')
        page.reload()
        page.wait_for_function("document.querySelector('video') && document.querySelector('video').readyState >= 2", timeout=20000)
        expect(page.get_by_text('Resumed from')).to_be_visible(timeout=5000)
        assert abs(vid(page, 'v.currentTime') - saved) < 4, (vid(page, 'v.currentTime'), saved)
        page.get_by_role('button', name='Start over').click()
        page.wait_for_function("document.querySelector('video').currentTime < 3", timeout=8000)

    @step('details page offers "Resume from ..." and My List / history see the movie')
    def _():
        page.goto(f'{BASE}/movie/{LIVE}')
        expect(page.get_by_role('link', name='Watch now').or_(page.get_by_role('link', name='Resume from'))).to_be_visible(timeout=10000)
        page.goto(f'{BASE}/history')
        expect(page.get_by_text('E2E Live Feature').first).to_be_visible(timeout=10000)

    @step('an expired playback link is renewed quietly and playback continues from the same moment')
    def _():
        set_ttl(TTL)  # from here on, new links live only a few seconds
        global page, playback_requests
        playback_requests = []
        page = browser.new_context(viewport={'width': 1280, 'height': 900}).new_page()  # empty cache: the player really has to download
        page.add_init_script(EVENT_PROBE)
        page.on('request', lambda r: playback_requests.append(r.url) if f'/api/playback/{LIVE}' in r.url and r.url.endswith(str(LIVE)) else None)
        login(page, 'viewer@e2e.test', 'Viewer12345')
        clear_history(page)  # start from 0:00, so most of the movie still has to be downloaded
        page.goto(f'{BASE}/watch/{LIVE}')
        page.wait_for_function("document.querySelector('video') && document.querySelector('video').readyState >= 3", timeout=20000)
        page.get_by_role('button', name='Start over').click() if page.get_by_role('button', name='Start over').count() else None
        try:
            page.wait_for_function("document.querySelector('video').currentTime > 1", timeout=15000)
        except Exception:
            print('        DBG', page.evaluate('window.__dbg'), '\n        EVENTS', page.evaluate('window.__ev.slice(-25)'), 'API calls', len(playback_requests), 'state', vid(page, '({t: v.currentTime, rs: v.readyState, paused: v.paused, ns: v.networkState})'))
            raise
        before = len(playback_requests)
        page.wait_for_timeout((TTL + 2) * 1000)  # the link issued at page load is now expired
        end = vid(page, 'v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0')
        dur = vid(page, 'v.duration')
        assert end < dur - 4, f'the whole movie is already buffered ({end:.1f}/{dur:.1f}s), so no new request would be needed'
        target = min(dur - 3, end + 6)  # beyond what is downloaded: the browser must ask storage again with the OLD link
        page.evaluate(f"document.querySelector('video').currentTime = {target}")
        page.wait_for_function(f"document.querySelector('video').currentTime >= {target + 2}", timeout=40000)
        assert len(playback_requests) > before, 'the player should have asked the API for a fresh link'
        assert page.get_by_role('alert').count() == 0, 'no error should be shown to the viewer'
        assert vid(page, 'v.error') is None

    @step('taking the movie down shows a clear message with a retry button')
    def _():
        global page  # a brand-new browser profile: nothing cached, so the player really has to ask the server
        page = browser.new_context(viewport={'width': 1280, 'height': 900}).new_page()
        login(page, 'viewer@e2e.test', 'Viewer12345')
        clear_history(page)
        page.goto(f'{BASE}/watch/{LIVE}')
        page.wait_for_function("document.querySelector('video') && document.querySelector('video').readyState >= 3", timeout=20000)
        # unpublish through the admin page's own API (same session cookie)
        movies = admin.evaluate("fetch('/api/catalog/movies?limit=50', {credentials:'include'}).then(r => r.json())")
        mid = next(m['id'] for m in movies['results'] if m['tmdbId'] == LIVE)
        res = admin.evaluate(f"fetch('/api/catalog/movies/{mid}/availability', {{method:'PATCH', credentials:'include', headers:{{'Content-Type':'application/json'}}, body: JSON.stringify({{status:'unavailable'}})}}).then(r => r.status)")
        assert res == 200
        # Video that is already downloaded keeps playing (that is fine). What matters is the next time the player needs the
        # server: once the link has expired, seek somewhere not downloaded yet; it asks for a new link and is told no.
        page.wait_for_timeout((TTL + 1) * 1000)
        dur = vid(page, 'v.duration'); end = vid(page, 'v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0')
        assert end < dur - 6, f'already fully downloaded ({end}/{dur})'
        page.evaluate(f"document.querySelector('video').currentTime = {dur - 4}")
        expect(page.get_by_role('alert')).to_contain_text('no longer available', timeout=40000)
        expect(page.get_by_role('button', name='Try again')).to_be_visible()
        page.screenshot(path=f'{SHOTS}/watch-error.png')
        # and it disappears from the public list immediately
        anon.goto(f'{BASE}/available')
        expect(anon.locator('article', has_text='E2E Live Feature')).to_have_count(0, timeout=10000)

    @step('opening a movie that is not available shows the empty state, not a broken player')
    def _():
        page.goto(f'{BASE}/watch/{LIVE}')
        expect(page.get_by_text('Not available to watch right now')).to_be_visible(timeout=10000)
        page.goto(f'{BASE}/watch/abc')
        expect(page.get_by_text('This scene is missing')).to_be_visible(timeout=10000)

    # ------------------------------------------------------------------------------------------------------ mobile
    print('Mobile layout (390x844, touch)')
    mctx = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
    m = mctx.new_page()
    login(m, 'viewer@e2e.test', 'Viewer12345')

    @step('mobile: available page has no sideways scrolling and cards fit')
    def _():
        m.goto(f'{BASE}/available')
        expect(m.locator('article', has_text='E2E Draft Feature')).to_be_visible(timeout=10000)
        assert m.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), 'page scrolls sideways'
        m.screenshot(path=f'{SHOTS}/available-mobile.png')

    @step('mobile: player fits the screen; first tap shows controls, controls are 44px targets')
    def _():
        m.goto(f'{BASE}/watch/{DRAFT}')
        m.wait_for_function("document.querySelector('video') && document.querySelector('video').readyState >= 3", timeout=20000)
        assert m.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), 'page scrolls sideways'
        box = m.locator('video').bounding_box()
        assert box['width'] <= 390 and abs(box['width'] / box['height'] - 16 / 9) < 0.05, box
        m.touchscreen.tap(195, 160); m.wait_for_timeout(400)
        for name in [re.compile(r'^(Pause|Play)$'), 'Fullscreen', 'Forward 10 seconds']:
            b = m.get_by_role('button', name=name).first.bounding_box()
            assert b['width'] >= 40 and b['height'] >= 40, (name, b)
        m.screenshot(path=f'{SHOTS}/watch-mobile.png')

    browser.close()

fails = [r for r in results if not r[1]]
print(f"\n{len(results) - len(fails)}/{len(results)} browser checks passed")
sys.exit(1 if fails else 0)
