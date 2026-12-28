"""The game can be installed, and is played without a network after the first visit (docs/sw.js).

    python tests/test_pwa.py [folder for pictures]
"""
import io
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from browser import DOCS, Handler, page, wait_for_game

sys.path.insert(0, str(DOCS.parent / 'tools'))
from update_sw import updated  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
SW = (DOCS / 'sw.js').read_bytes()
MUSIC = ['Briefing', 'Hiscore', 'LevelAA', 'LevelAB', 'Menu']


def visit(tab):
    """The first visit: until everything is kept."""
    wait_for_game(tab)
    tab.wait_for_function("navigator.serviceWorker.controller?.state === 'activated'", timeout=60000)


def kept(tab):
    """What is in the caches: {cache: [file]}."""
    return tab.evaluate("""async () => Object.fromEntries(await Promise.all((await caches.keys()).map(async name =>
        [name, (await (await caches.open(name)).keys()).map(request => request.url.replace(/^.*?:\\d+\\//, ''))])))""")


def go_offline(tab):
    tab.context.set_offline(True)
    Handler.asked.clear()


def ask(tab, script):
    return tab.evaluate(f'(({{ model, controller, audio }}) => {script})(twtpb)')


def play(tab, name):
    """From the splash into the first level, with a picture of the game and all the sound."""
    wait_for_game(tab)
    tab.wait_for_function(f'Object.keys(twtpb.audio.tracks).length === {len(MUSIC)}', timeout=20000)
    assert ask(tab, 'Object.values(audio.sounds).filter(Boolean).length') == 11
    tab.keyboard.press('Escape')
    tab.wait_for_timeout(300)
    for at in ((400, 162), (400, 432), (155, 282), (400, 300), (400, 300), (400, 300)):     # as in test_ui.py
        tab.mouse.move(*at)
        tab.wait_for_timeout(100)
        tab.mouse.down()
        tab.wait_for_timeout(100)
        tab.mouse.up()
        tab.wait_for_timeout(200)
    assert ask(tab, 'model.getState()') == 'Playing', ask(tab, 'model.getState()')
    before = ask(tab, 'model.levelTime')
    tab.wait_for_timeout(1000)
    assert ask(tab, 'model.levelTime') != before, 'the game stands still'
    picture = tab.screenshot()
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        (SHOTS / f'pwa_{name}.png').write_bytes(picture)
    pixels = np.asarray(Image.open(io.BytesIO(picture)).convert('L'))
    assert pixels.std() > 8, f'nothing is drawn: {pixels.std()}'


def files(tab, _):
    """sw.js knows all files as they are now."""
    assert SW == updated().encode(), 'docs/ has changed: run python tools/update_sw.py'


def manifest(tab, base):
    data = json.loads((DOCS / 'manifest.webmanifest').read_text(encoding='utf-8'))
    assert (data['start_url'], data['scope'], data['display']) == ('./', './', 'standalone')
    assert data['short_name'] == 'T.W.T.P.B.' and data['background_color'] == data['theme_color'] == '#000407'
    sizes = set()
    for icon in data['icons']:
        image = Image.open(DOCS / icon['src'])
        assert f'{image.width}x{image.height}' == icon['sizes'] and image.format == 'PNG', icon
        sizes.add((icon['sizes'], icon['purpose']))
    assert {('192x192', 'any'), ('512x512', 'any'), ('512x512', 'maskable')} <= sizes
    assert (DOCS / tab.get_attribute('link[rel=apple-touch-icon]', 'href')).is_file()
    visit(tab)
    chrome = tab.context.new_cdp_session(tab)
    read = chrome.send('Page.getAppManifest')
    assert read['url'] == f'{base}manifest.webmanifest' and not read['errors'], read['errors']
    errors = [e['errorId'] for e in chrome.send('Page.getInstallabilityErrors')['installabilityErrors']]
    assert set(errors) <= {'in-incognito'}, errors      # as all pages of Playwright are


def offline(tab, base):
    visit(tab)
    caches = kept(tab)
    everything = {f.relative_to(DOCS).as_posix() for f in DOCS.rglob('*') if f.is_file()} - {'sw.js', '.nojekyll'}
    assert sorted(re.sub(r'-\w+$', '', name) for name in caches) == ['twtpb-assets', 'twtpb-music', 'twtpb-shell'], caches.keys()
    assert {name for names in caches.values() for name in names} == {f for f in everything if not f.endswith('.m4a')}
    go_offline(tab)
    tab.reload()
    play(tab, 'offline')
    for path in ('index.html', '?from=home'):
        tab.goto(base + path)
        wait_for_game(tab)
    del Handler.asked['sw.js']      # Chrome looks for a new one by itself, which set_offline does not stop
    assert not Handler.asked, f'not offline: {Handler.asked}'


def release(tab, base):
    """A new release is seen at the next visit, and only its files are kept; those of other pages here are left alone."""
    visit(tab)
    tab.evaluate("caches.open('another-game')")
    old = kept(tab)
    script = (DOCS / 'js' / 'store.js').read_bytes()
    Handler.replaced['store.js'] = script + b'\nglobalThis.isNew = 1;\n'
    tab.reload()
    wait_for_game(tab)
    assert tab.evaluate('globalThis.isNew') == 1, 'the network does not go first'
    # the new script is not kept by itself, among old ones
    go_offline(tab)
    tab.reload()
    wait_for_game(tab)
    assert tab.evaluate('globalThis.isNew') is None
    tab.context.set_offline(False)

    # sw.js of that release
    real = DOCS / 'js' / 'store.js'
    import update_sw
    read = update_sw.Path.read_bytes
    update_sw.Path.read_bytes = lambda file: Handler.replaced['store.js'] if file == real else read(file)
    try:
        Handler.replaced['sw.js'] = updated().encode()
    finally:
        update_sw.Path.read_bytes = read
    Handler.asked.clear()
    tab.reload()
    wait_for_game(tab)
    tab.wait_for_function(f"async () => !(await caches.has({next(n for n in old if 'shell' in n)!r}))", timeout=30000)
    new = kept(tab)
    assert set(new) - set(old) and len(new) == 4 and 'another-game' in new, new.keys()
    assert Handler.asked['levels.json'] == Handler.asked['Menu.ogg'] == 0, 'read again without need'
    go_offline(tab)
    tab.reload()
    wait_for_game(tab)
    assert tab.evaluate('globalThis.isNew') == 1


def mixed(tab, base):
    """In the middle of a release: a file that is not of this sw.js. No script is kept, and the game is played as before."""
    wait_for_game(tab)
    tab.wait_for_function('navigator.serviceWorker.getRegistration().then(found => !found)', timeout=30000)
    assert not any('shell' in name for name in kept(tab)), 'a mixture is kept'
    play(tab, 'mixed')


def without_music(tab, base):
    """Tracks that do not come do not stop the rest, and are kept when they come later."""
    visit(tab)
    assert sorted(name for names in kept(tab).values() for name in names if 'music' in name) == \
        [f'assets/music/{name}.ogg' for name in MUSIC if name not in ('Menu', 'Hiscore')]
    Handler.missing.clear()
    tab.context.new_cdp_session(tab).send('Network.clearBrowserCache')      # it remembers "not found"
    tab.reload()
    play(tab, 'music')
    tab.wait_for_timeout(500)
    go_offline(tab)
    tab.reload()
    play(tab, 'music_offline')


def try_again(tab, base):
    """The button goes past what is kept, also when sw.js has the page."""
    visit(tab)
    tab.evaluate("""async () => { for (const name of await caches.keys()) await (await caches.open(name)).delete(
        new URL('assets/levels.json', document.baseURI)); }""")
    Handler.missing.add('levels.json')
    tab.reload()
    button = tab.locator('#retry')
    button.wait_for()
    Handler.missing.clear()
    Handler.asked.clear()
    button.click()
    wait_for_game(tab)
    assert Handler.asked['levels.json'] == 1, Handler.asked
    # a script that is kept: the network goes first, and then what is kept
    Handler.missing.add('model.js')
    tab.reload()
    wait_for_game(tab)
    # one that is not
    tab.evaluate("""async () => { for (const name of await caches.keys()) await (await caches.open(name)).delete(
        new URL('js/model/model.js', document.baseURI)); }""")
    tab.reload()
    button.wait_for()
    Handler.missing.clear()
    Handler.asked.clear()
    button.click()
    wait_for_game(tab)
    assert Handler.asked['model.js'] == Handler.asked['enemy.js'] == 2, Handler.asked     # past the caches, and by the page


def slow(tab, base):
    """A network that does not answer: the game comes anyway, all of it from what is kept."""
    visit(tab)
    Handler.replaced['store.js'] = b'export const nothing = 0;'     # of another release: would not go with the rest
    Handler.silent.add('')
    Handler.silent.add('index.html')
    try:
        tab.goto(base, timeout=15000)
        play(tab, 'slow')
    finally:
        Handler.silent.clear()


def refused(tab, base):
    """A browser that does not want it."""
    play(tab, 'refused')
    assert not tab.evaluate('navigator.serviceWorker.controller')


def refuse(tab):
    tab.add_init_script("navigator.serviceWorker.register = () => Promise.reject(new DOMException('no', 'SecurityError'))")


BEFORE = {
    'mixed': lambda tab: Handler.replaced.update({'icon-192.png': b'something else'}),
    'without_music': lambda tab: Handler.missing.update({'Menu.ogg', 'Menu.m4a', 'Hiscore.ogg', 'Hiscore.m4a'}),
    'refused': refuse,
}
TESTS = [files, manifest, offline, release, mixed, without_music, try_again, slow, refused]

if __name__ == '__main__':
    failed = False
    for test in TESTS:
        name = test.__name__
        Handler.missing.clear()
        Handler.replaced.clear()
        Handler.asked.clear()
        with page(path='', viewport={'width': 800, 'height': 600}, service_workers='allow', before=BEFORE.get(name)) as (tab, problems):
            try:
                test(tab, tab.url)
            except Exception as error:
                problems.append(f'{type(error).__name__}: {error}')
        if name in ('mixed', 'without_music', 'try_again'):     # Chrome's own line about a file that did not come
            problems = [s for s in problems if not s.startswith('Failed to load resource')]
        print(name, 'ok' if not problems else '\n  '.join(['FAILED', *problems]), flush=True)
        failed |= bool(problems)
    sys.exit(failed)
