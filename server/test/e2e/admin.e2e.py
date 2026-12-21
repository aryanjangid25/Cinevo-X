"""Browser end-to-end test of Phase 8, the admin dashboard (needs: playwright for Python + Chromium, ffmpeg, MongoDB).

Start the harness and the frontend first (see README "Browser end-to-end tests"), then:   python3 server/test/e2e/admin.e2e.py
Drives a real Chromium as an admin, a viewer and a signed-out visitor, on desktop and phone-sized screens.
Run it BEFORE playback.e2e.py on a fresh harness: it expects the harness's starting data (2 users, 2 movies, 0 plays).
"""
import json, os, re, sys, time, urllib.request
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get('E2E_BASE', 'http://127.0.0.1:5173')
INFO = json.load(urllib.request.urlopen('http://127.0.0.1:4020'))
LIVE, DRAFT = INFO['live'], INFO['draft']
SHOTS = os.environ.get('E2E_SHOTS', '/tmp/e2e-shots'); os.makedirs(SHOTS, exist_ok=True)
ADMIN_PW = 'Admin12345'
results = []
page_errors = []
expect.set_options(timeout=8000)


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


def watch_errors(page):
    page.on('pageerror', lambda e: page_errors.append(str(e)))
    # failed image loads (TMDB images are unreachable in the sandbox) are not application errors
    page.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and page_errors.append(m.text))


def nav(page, label):
    page.get_by_role('navigation', name='Admin sections').get_by_role('link', name=label).click()


def h1(page, name):
    expect(page.get_by_role('heading', name=name, level=1)).to_be_visible()


def row(page, text):
    return page.locator('main li', has_text=text).first


def api_get(page, path):
    return page.evaluate(f"fetch('/api{path}', {{credentials:'include', cache:'no-store'}}).then(async r => ({{status: r.status, body: r.status === 204 ? null : await r.json()}}))")


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    admin_ctx = browser.new_context(viewport={'width': 1280, 'height': 900})
    admin = admin_ctx.new_page(); watch_errors(admin)
    print('Admin dashboard (desktop)')

    @step('admin signs in and the overview shows real numbers')
    def _():
        login(admin, 'admin@e2e.test', ADMIN_PW)
        admin.goto(f'{BASE}/admin')
        h1(admin, 'Admin dashboard')
        expect(admin.get_by_role('link', name=re.compile(r'Total users\s*2'))).to_be_visible()
        expect(admin.get_by_role('link', name=re.compile(r'Total movies\s*2'))).to_be_visible()
        expect(admin.get_by_role('link', name=re.compile(r'Available movies\s*1'))).to_be_visible()
        expect(admin.get_by_role('link', name=re.compile(r'Total plays\s*0'))).to_be_visible()
        expect(admin.get_by_role('link', name=re.compile(r'Total video storage'))).to_be_visible()
        admin.screenshot(path=f'{SHOTS}/p8-overview-desktop.png')

    @step('"Needs attention" flags the video that is waiting to be verified')
    def _():
        expect(admin.get_by_text(re.compile(r'1 uploaded video is waiting to be verified'))).to_be_visible()
        expect(admin.get_by_role('heading', name='Recent uploads')).to_be_visible()
        expect(admin.locator('main li', has_text='E2E Draft Feature').first).to_be_visible()

    @step('every admin section opens from the menu')
    def _():
        for label, heading in [('Movies', 'Movies'), ('Videos', 'Videos'), ('Users', 'Users'), ('Storage', 'Storage'), ('Analytics', 'Analytics'), ('Overview', 'Admin dashboard')]:
            nav(admin, label); h1(admin, heading)

    @step('the old /admin/uploads address redirects to Videos')
    def _():
        admin.goto(f'{BASE}/admin/uploads')
        admin.wait_for_url(re.compile(r'/admin/videos$')); h1(admin, 'Videos')
        expect(admin.get_by_role('heading', name='Stored videos')).to_be_visible()

    print('Movie management')

    @step('movie list shows both movies with their availability and video counts')
    def _():
        admin.goto(f'{BASE}/admin/movies'); h1(admin, 'Movies')
        live, draft = row(admin, 'E2E Live Feature'), row(admin, 'E2E Draft Feature')
        expect(live).to_contain_text('Available'); expect(live).to_contain_text('1 video')
        expect(draft).to_contain_text('Unavailable')
        expect(draft.get_by_role('button', name='Make available')).to_be_disabled()  # no verified video yet
        admin.screenshot(path=f'{SHOTS}/p8-movies-desktop.png')

    @step('search and filters narrow the list')
    def _():
        admin.get_by_label('Search your catalogue').fill('Draft')
        expect(row(admin, 'E2E Draft Feature')).to_be_visible(); expect(admin.locator('main li', has_text='E2E Live Feature')).to_have_count(0)
        admin.get_by_label('Search your catalogue').fill('zzzz-nothing')
        expect(admin.get_by_text('No movies match these filters.')).to_be_visible()
        admin.get_by_label('Search your catalogue').fill('')
        admin.get_by_label('Filter by availability').select_option('available')
        expect(admin.locator('main li', has_text='E2E Draft Feature')).to_have_count(0)
        admin.get_by_label('Filter by availability').select_option('')
        expect(row(admin, 'E2E Draft Feature')).to_be_visible()

    @step('featuring a movie puts it in the home page banner; unfeaturing restores the trending banner')
    def _():
        row(admin, 'E2E Live Feature').get_by_role('button', name='Feature', exact=True).click()
        expect(admin.get_by_text('E2E Live Feature is now featured on the home page.')).to_be_visible()
        admin.goto(f'{BASE}/')
        hero = admin.locator('section[aria-label="Featured movies"]')
        expect(hero).to_contain_text('E2E Live Feature'); expect(hero).to_contain_text('Featured')
        expect(hero).not_to_contain_text('Trending this week')
        admin.screenshot(path=f'{SHOTS}/p8-home-featured.png')
        admin.goto(f'{BASE}/admin/movies')
        row(admin, 'E2E Live Feature').get_by_role('button', name='Unfeature').click()
        expect(admin.get_by_text('removed from the featured list')).to_be_visible()
        admin.goto(f'{BASE}/')
        expect(admin.locator('section[aria-label="Featured movies"]')).to_contain_text('Trending this week')

    @step('adding a movie from TMDB search works, and adding it twice does not overwrite it')
    def _():
        admin.goto(f'{BASE}/admin/movies')
        admin.get_by_role('button', name='Add movie').first.click()
        dlg = admin.get_by_role('dialog', name='Add a movie')
        dlg.get_by_label('Search TMDB by title, or type a TMDB id').fill('Mock Movie 12')
        expect(dlg.get_by_text('Mock Movie 12', exact=True)).to_be_visible()
        dlg.get_by_role('button', name='Add Mock Movie 12').click()
        expect(admin.get_by_text('Added Mock Movie 12.')).to_be_visible()
        dlg.get_by_role('button', name='Add Mock Movie 12').click()
        expect(admin.get_by_text('Mock Movie 12 is already in your catalogue.')).to_be_visible()
        admin.keyboard.press('Escape')
        expect(row(admin, 'Mock Movie 12')).to_be_visible()

    @step('adding by TMDB id works')
    def _():
        admin.get_by_role('button', name='Add movie').first.click()
        dlg = admin.get_by_role('dialog', name='Add a movie')
        dlg.get_by_label('Search TMDB by title, or type a TMDB id').fill('1013')
        dlg.get_by_role('button', name='Add', exact=True).click()
        expect(admin.get_by_text('Added Mock Movie 13.')).to_be_visible()
        admin.keyboard.press('Escape')
        expect(row(admin, 'Mock Movie 13')).to_be_visible()

    @step('editing title, genres and poster saves, and invalid input is refused')
    def _():
        row(admin, 'Mock Movie 12').get_by_role('button', name='Edit Mock Movie 12').click()
        dlg = admin.get_by_role('dialog', name='Edit movie')
        expect(dlg.get_by_role('button', name='Use this poster').first).to_be_visible()  # TMDB's own poster list loaded
        dlg.get_by_label('Title', exact=True).fill('')
        dlg.get_by_role('button', name='Save changes').click()
        expect(dlg.get_by_text('Title is required.')).to_be_visible()
        dlg.get_by_label('Title', exact=True).fill('Edited Title 12')
        comedy = dlg.get_by_role('button', name='Comedy', exact=True)
        before = comedy.get_attribute('aria-pressed'); comedy.click()
        expect(comedy).to_have_attribute('aria-pressed', 'true' if before == 'false' else 'false')
        dlg.get_by_role('button', name='Use this poster').first.click()
        admin.screenshot(path=f'{SHOTS}/p8-editor-desktop.png')
        dlg.get_by_role('button', name='Save changes').click()
        expect(admin.get_by_text('Saved Edited Title 12.')).to_be_visible()
        expect(row(admin, 'Edited Title 12')).to_be_visible()
        saved = api_get(admin, '/catalog/movies/tmdb/1012')['body']
        assert saved['title'] == 'Edited Title 12', saved['title']
        assert re.match(r'^/poster1012x\d\.jpg$', saved['posterPath']), saved['posterPath']
        assert any(g['name'] == 'Comedy' for g in saved['genres']) == (before == 'false'), saved['genres']

    @step('a movie without videos can be deleted; one with a video cannot')
    def _():
        row(admin, 'Edited Title 12').get_by_role('button', name='Delete Edited Title 12').click()
        dlg = admin.get_by_role('dialog', name='Delete this movie?')
        dlg.get_by_role('button', name='Delete movie').click()
        expect(admin.get_by_text('Deleted Edited Title 12.')).to_be_visible()
        expect(admin.locator('main li', has_text='Edited Title 12')).to_have_count(0)
        row(admin, 'E2E Live Feature').get_by_role('button', name='Delete E2E Live Feature').click()
        dlg = admin.get_by_role('dialog', name='Delete this movie?')
        expect(dlg).to_contain_text('still has 1 video')
        expect(dlg.get_by_role('button', name='Delete movie')).to_have_count(0)
        admin.keyboard.press('Escape')
        assert api_get(admin, '/catalog/movies/tmdb/1006')['status'] == 200

    @step('making a movie unavailable hides it from viewers immediately; making it available again restores it')
    def _():
        live = row(admin, 'E2E Live Feature')
        live.get_by_role('button', name='Make unavailable').click()
        expect(admin.get_by_text('E2E Live Feature is no longer shown as available.')).to_be_visible()
        expect(row(admin, 'E2E Live Feature')).to_contain_text('Unavailable')
        assert LIVE not in api_get(admin, '/available/ids')['body']['ids']
        row(admin, 'E2E Live Feature').get_by_role('button', name='Make available').click()
        expect(admin.get_by_text('E2E Live Feature is now available to watch.')).to_be_visible()
        assert LIVE in api_get(admin, '/available/ids')['body']['ids']

    print('User management')

    @step('users list, search and filters work')
    def _():
        admin.goto(f'{BASE}/admin/users'); h1(admin, 'Users')
        expect(row(admin, 'E2E Viewer')).to_be_visible(); expect(row(admin, 'E2E Admin')).to_be_visible()
        admin.get_by_label('Filter by role').select_option('admin')
        expect(admin.locator('main li', has_text='E2E Viewer')).to_have_count(0)
        admin.get_by_label('Filter by role').select_option('')
        admin.get_by_label('Search by name or email').fill('viewer@')
        expect(admin.locator('main li', has_text='E2E Admin')).to_have_count(0)
        expect(row(admin, 'E2E Viewer')).to_be_visible()
        admin.screenshot(path=f'{SHOTS}/p8-users-desktop.png')

    @step('an admin cannot change their own account')
    def _():
        admin.get_by_label('Search by name or email').fill('admin@')
        admin.get_by_role('button', name=re.compile('Open E2E Admin')).click()
        dlg = admin.get_by_role('dialog', name='Account')
        expect(dlg).to_contain_text('This is your own account')
        expect(dlg.get_by_role('button', name='Suspend account')).to_have_count(0)
        admin.keyboard.press('Escape'); admin.get_by_label('Search by name or email').fill('viewer@')

    @step('suspending a user blocks their sign-in; reactivating restores it')
    def _():
        admin.get_by_role('button', name=re.compile('Open E2E Viewer')).click()
        dlg = admin.get_by_role('dialog', name='Account')
        expect(dlg).to_contain_text('E2E Viewer')
        dlg.get_by_role('button', name='Suspend account').click()
        dlg.get_by_role('button', name='Suspend account').click()  # the confirmation step
        expect(admin.get_by_text('E2E Viewer is suspended and signed out everywhere.')).to_be_visible()
        expect(dlg.get_by_role('button', name='Reactivate account')).to_be_visible()
        other = browser.new_context(); p = other.new_page()
        p.goto(f'{BASE}/login'); p.get_by_label('Email').fill('viewer@e2e.test'); p.get_by_label('Password', exact=True).fill('Viewer12345')
        p.get_by_role('button', name='Log in').click()
        expect(p.get_by_text(re.compile('suspended', re.I))).to_be_visible(); assert '/login' in p.url
        dlg.get_by_role('button', name='Reactivate account').click()
        expect(admin.get_by_text('E2E Viewer can sign in again.')).to_be_visible()
        p.get_by_role('button', name='Log in').click()
        p.wait_for_url(lambda u: '/login' not in u, timeout=10000)
        other.close()

    @step('changing a role needs the admin’s own password; promote then demote')
    def _():
        dlg = admin.get_by_role('dialog', name='Account')
        dlg.get_by_role('button', name='Make admin').click()
        dlg.get_by_label('Your password', exact=True).fill('Wrong12345'); dlg.get_by_role('button', name='Make admin').click()
        expect(dlg.get_by_text('Enter your own password to change a role.')).to_be_visible()
        dlg.get_by_label('Your password', exact=True).fill(ADMIN_PW); dlg.get_by_role('button', name='Make admin').click()
        expect(admin.get_by_text('E2E Viewer is now an admin.')).to_be_visible()
        expect(dlg.get_by_role('button', name='Remove admin access')).to_be_visible()
        assert api_get(admin, '/users?role=admin')['body']['total'] == 2
        dlg.get_by_role('button', name='Remove admin access').click()
        dlg.get_by_label('Your password', exact=True).fill(ADMIN_PW); dlg.get_by_role('button', name='Make regular user').click()
        expect(admin.get_by_text('E2E Viewer is now a regular user.')).to_be_visible()
        assert api_get(admin, '/users?role=admin')['body']['total'] == 1
        admin.keyboard.press('Escape')

    print('Storage and analytics')

    @step('storage page shows accounts, totals and upload history with a working failed filter')
    def _():
        admin.goto(f'{BASE}/admin/storage'); h1(admin, 'Storage')
        expect(admin.get_by_text('Total consumption')).to_be_visible(); expect(admin.get_by_text('Uploaded files')).to_be_visible()
        expect(admin.get_by_role('heading', name='AWS accounts')).to_be_visible()
        hist = admin.locator('section[aria-labelledby="hist-h"]')
        expect(hist.locator('li').first).to_be_visible()
        hist.get_by_role('button', name='Failed').click()
        expect(admin.get_by_text('No uploads with this result.')).to_be_visible()
        hist.get_by_role('button', name='Succeeded').click()
        expect(hist.locator('li', has_text='Upload').first).to_be_visible()
        admin.screenshot(path=f'{SHOTS}/p8-storage-desktop.png')

    @step('analytics start empty, then show a play and the viewer’s activity')
    def _():
        admin.goto(f'{BASE}/admin/analytics'); h1(admin, 'Analytics')
        expect(admin.get_by_text('No plays yet.')).to_be_visible()
        viewer_ctx = browser.new_context(viewport={'width': 1280, 'height': 900}); viewer = viewer_ctx.new_page()
        login(viewer, 'viewer@e2e.test', 'Viewer12345')
        assert viewer.evaluate("fetch('/api/playback/%d/play', {method:'POST', credentials:'include'}).then(r => r.status)" % LIVE) == 204
        viewer_ctx.close()
        admin.reload(); h1(admin, 'Analytics')
        top = admin.locator('section[aria-labelledby="top-h"]')
        expect(top).to_contain_text('E2E Live Feature'); expect(top.locator('li').first).to_contain_text(re.compile(r'1\s*play'))
        expect(admin.get_by_role('heading', name='Recent activity')).to_be_visible()
        expect(admin.locator('section[aria-labelledby="act-h"]')).to_contain_text('E2E Viewer')
        admin.screenshot(path=f'{SHOTS}/p8-analytics-desktop.png')
        nav(admin, 'Overview'); h1(admin, 'Admin dashboard')
        expect(admin.get_by_role('link', name=re.compile(r'Total plays\s*1'))).to_be_visible()

    print('Access control')

    @step('a regular viewer is turned away from the dashboard; a signed-out visitor is sent to log in')
    def _():
        v_ctx = browser.new_context(); v = v_ctx.new_page()
        login(v, 'viewer@e2e.test', 'Viewer12345')
        for path in ['/admin', '/admin/users', '/admin/movies']:
            v.goto(f'{BASE}{path}'); expect(v.get_by_text('You do not have access to this page')).to_be_visible()
            expect(v.get_by_role('navigation', name='Admin sections')).to_have_count(0)
        assert v.evaluate("fetch('/api/admin/overview', {credentials:'include'}).then(r => r.status)") == 403
        v_ctx.close()
        a_ctx = browser.new_context(); a = a_ctx.new_page()
        a.goto(f'{BASE}/admin/users'); a.wait_for_url(re.compile('/login'))
        assert a.evaluate("fetch('/api/admin/overview', {credentials:'include'}).then(r => r.status)") == 401
        a_ctx.close()

    print('Phone-sized screens (390 x 844)')
    m_ctx = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    mob = m_ctx.new_page(); watch_errors(mob)
    login(mob, 'admin@e2e.test', ADMIN_PW)

    @step('no admin page scrolls sideways on a phone, and the section menu scrolls by itself')
    def _():
        bad = []
        for path in ['/admin', '/admin/movies', '/admin/videos', '/admin/users', '/admin/storage', '/admin/analytics']:
            mob.goto(f'{BASE}{path}')
            mob.wait_for_selector('main h1', timeout=8000); mob.wait_for_timeout(700)
            width = mob.evaluate('document.documentElement.scrollWidth - window.innerWidth')
            if width > 1: bad.append(f'{path} overflows by {width}px')
            mob.screenshot(path=f'{SHOTS}/p8-mobile{path.replace("/", "-")}.png')
        assert not bad, '; '.join(bad)
        menu = mob.get_by_role('navigation', name='Admin sections')
        assert menu.evaluate('n => n.scrollWidth > n.clientWidth'), 'menu should scroll horizontally on a phone'

    @step('movie editor and user panel fit a phone screen')
    def _():
        mob.goto(f'{BASE}/admin/movies'); mob.wait_for_selector('main li')
        mob.get_by_role('button', name='Edit E2E Draft Feature').click()
        dlg = mob.get_by_role('dialog', name='Edit movie'); expect(dlg).to_be_visible()
        box = dlg.bounding_box(); assert box['x'] >= 0 and box['x'] + box['width'] <= 391, box
        mob.screenshot(path=f'{SHOTS}/p8-mobile-editor.png')
        mob.keyboard.press('Escape')
        mob.goto(f'{BASE}/admin/users'); mob.get_by_role('button', name=re.compile('Open E2E Viewer')).click()
        dlg = mob.get_by_role('dialog', name='Account'); expect(dlg).to_contain_text('Saved to My List')
        box = dlg.bounding_box(); assert box['x'] >= 0 and box['x'] + box['width'] <= 391, box
        mob.screenshot(path=f'{SHOTS}/p8-mobile-user.png')

    @step('no uncaught errors in any admin page during the whole run')
    def _():
        assert not page_errors, page_errors[:5]

    browser.close()

failed = [r for r in results if not r[1]]
print(f'\n{len(results) - len(failed)}/{len(results)} checks passed')
sys.exit(1 if failed else 0)
