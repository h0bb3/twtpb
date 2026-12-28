"""The game can be installed, and is played without a network after the first visit (docs/sw.js).

    python tests/test_pwa.py [folder for pictures [name of a test ...]]
"""
import io
import json
import re
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

from browser import DOCS, Handler, page, update_sw, wait_for_game

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
MUSIC = ['Briefing', 'Hiscore', 'LevelAA', 'LevelAB', 'Menu']


def visit(tab, tracks=len(MUSIC)):
    """The first visit: until everything is kept."""
    wait_for_game(tab)
    until(tab, lambda: tab.evaluate("navigator.serviceWorker.getRegistration().then(r => r?.active?.state === 'activated')"))
    until(tab, lambda: len(music(tab)) == tracks)


def until(tab, is_true):
    end = time.monotonic() + 30
    while not is_true():
        assert time.monotonic() < end, f'{is_true.__code__.co_consts}: {kept(tab)}'
        tab.wait_for_timeout(100)


def kept(tab):
    """What is in the caches: {cache: [file]}. Not the empty ones: open() makes one again that was just taken away."""
    found = tab.evaluate("""async () => Object.fromEntries(await Promise.all((await caches.keys()).map(async name =>
        [name, (await (await caches.open(name)).keys()).map(request => request.url.replace(/^.*?:\\d+\\//, ''))])))""")
    return {name: files for name, files in found.items() if files}


def music(tab):
    return sorted(name.rsplit('/', 1)[-1] for names in kept(tab).values() for name in names if 'music' in name)


def forget(tab, name):
    """Takes a file out of what is kept, and all out of what the browser itself remembers."""
    tab.evaluate("""async name => { for (const key of await caches.keys()) await (await caches.open(key)).delete(
        new URL(name, document.baseURI)); }""", name)
    tab.context.new_cdp_session(tab).send('Network.clearBrowserCache')


def publish(changed):
    """A release with other files: publish({'js/store.js': b'...'})."""
    new = {DOCS / name: data for name, data in changed.items()}
    Handler.replaced.update({file.name: data for file, data in new.items()})
    read = Path.read_bytes
    Path.read_bytes = lambda file: new[file] if file in new else read(file)
    try:
        Handler.replaced['sw.js'] = update_sw.updated().encode()
    finally:
        Path.read_bytes = read


def new_store(number):
    return (DOCS / 'js' / 'store.js').read_bytes() + b'\nglobalThis.release = %d;\n' % number


def is_release(tab, number):
    wait_for_game(tab)
    got = tab.evaluate('globalThis.release')
    assert got == number, f'release {got}, not {number}'


def taken_over(tab, old):
    """The worker of a new release is there, and what the old one kept is gone."""
    until(tab, lambda: not set(old) & {name for name in kept(tab) if 'shell' in name})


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
    tracked = subprocess.run(['git', 'ls-files', '.'], cwd=DOCS, capture_output=True, text=True, check=True).stdout.split()
    listed = [name for group in re.findall(r'files: {(.*?)}', (DOCS / 'sw.js').read_text(), re.S) for name in re.findall(r"'(.*?)':", group)]
    assert set(listed) == set(tracked) - {'sw.js', '.nojekyll'}, f'not in git, or not in sw.js: {set(listed) ^ set(tracked)}'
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
    """A new release is seen at the next visit, also when the browser remembers the old, and only its files are kept."""
    visit(tab)
    tab.evaluate("caches.open('another-game').then(cache => cache.put('/its-file', new Response('')))")
    old = kept(tab)
    Handler.replaced['store.js'] = new_store(1)     # and update_sw.py was forgotten
    tab.reload()
    is_release(tab, 1)
    go_offline(tab)
    tab.reload()
    is_release(tab, None)       # the new script is not kept among old ones
    tab.context.set_offline(False)

    publish({'js/store.js': new_store(2)})
    Handler.asked.clear()
    tab.goto(base)
    is_release(tab, 2)
    taken_over(tab, old)
    new = kept(tab)
    assert len(new) == 4 and 'another-game' in new, new.keys()
    assert Handler.asked['levels.json'] == Handler.asked['Menu.ogg'] == 0, 'read again without need'
    go_offline(tab)
    tab.goto(base)
    is_release(tab, 2)


def broken_release(tab, base):
    """A new release of which a file does not come, or that does not start: never mixed with the old, which stays for offline."""
    visit(tab)
    old = kept(tab)
    publish({'js/store.js': new_store(3)})
    Handler.missing.add('store.js')
    tab.reload()
    button = tab.locator('#retry')
    button.wait_for()
    tab.wait_for_timeout(1000)
    assert 'twtpb' not in tab.evaluate('Object.keys(globalThis)'), 'two releases at once'
    publish({'js/store.js': b'export const nothing = 0;'})
    Handler.missing.clear()
    tab.reload()
    button.wait_for()
    tab.wait_for_timeout(3000)
    assert kept(tab).keys() >= old.keys(), 'the old one is gone'
    go_offline(tab)
    tab.reload()
    is_release(tab, None)
    # the worker of the old release is still told of in sw.js, but one script is new and the next does not come
    old_sw = (DOCS / 'sw.js').read_bytes()
    tab.context.set_offline(False)
    Handler.replaced.clear()
    Handler.replaced.update({'main.js': (DOCS / 'js/main.js').read_bytes() + b'// new', 'sw.js': old_sw})
    Handler.missing.add('store.js')
    tab.reload()
    button.wait_for()
    Handler.missing.clear()
    Handler.replaced.clear()
    # mended
    tab.context.set_offline(False)
    publish({'js/store.js': new_store(4)})
    tab.reload()
    is_release(tab, 4)
    taken_over(tab, old)


def new_assets(tab, base):
    """Assets and music that are other are seen at once, also when a script does not come, and the new music is kept."""
    visit(tab)
    old = kept(tab)
    strings = json.loads((DOCS / 'assets/strings.json').read_bytes())
    publish({'assets/strings.json': json.dumps({**strings, 'isNew': True}).encode(), 'assets/music/Menu.ogg': (DOCS / 'assets/music/LevelAA.ogg').read_bytes()})
    Handler.missing.add('store.js')
    tab.reload()
    wait_for_game(tab)
    assert ask(tab, 'controller.core.strings.isNew'), 'the old assets'
    seconds = 'audio.tracks.Menu.buffer.duration - audio.tracks.LevelAA.buffer.duration'
    tab.wait_for_function('twtpb.audio.tracks.LevelAA')
    assert abs(ask(tab, seconds)) < 0.01, 'the old music'
    Handler.missing.clear()     # now the new release can be kept
    tab.reload()
    wait_for_game(tab)
    until(tab, lambda: not {name for name in old if 'shell' not in name} & set(kept(tab)) and len(music(tab)) == len(MUSIC))
    go_offline(tab)
    tab.reload()
    play(tab, 'new_assets')
    assert abs(ask(tab, seconds)) < 0.01


def new_with_all(tab, base):
    """New scripts, one of them with a new name, and assets that go with them, while sw.js itself does not come."""
    visit(tab)
    strings = json.loads((DOCS / 'assets/strings.json').read_bytes())
    Handler.replaced.update({'store.js': b"import {} from './more.js';\n" + new_store(6), 'more.js': b'globalThis.more = 1;',
                             'strings.json': json.dumps({**strings, 'isNew': True}).encode()})
    Handler.missing.add('sw.js')
    tab.reload()
    is_release(tab, 6)
    assert tab.evaluate('globalThis.more') == 1 and ask(tab, 'controller.core.strings.isNew'), 'the old assets'
    # the new one stalls: Try again comes, and comes again
    Handler.halted.add('more.js')
    try:
        tab.goto(base, wait_until='commit')
        button = tab.locator('#retry')
        button.wait_for(timeout=45000)
        button.click()
        button.wait_for(state='hidden')
        button.wait_for(timeout=45000)
    finally:
        Handler.halted.clear()
    button.click()
    is_release(tab, 6)


def two_tabs(tab, base):
    """A new worker does not take over while there is another page."""
    visit(tab)
    old = kept(tab)
    other = tab.context.new_page()
    other.goto(base)
    wait_for_game(other)
    publish({'js/store.js': new_store(5), 'assets/music/Menu.ogg': (DOCS / 'assets/music/LevelAA.ogg').read_bytes()})
    tab.reload()
    is_release(tab, 5)
    until(tab, lambda: tab.evaluate('navigator.serviceWorker.getRegistration().then(r => Boolean(r.waiting))'))
    tab.wait_for_timeout(11000)     # the page asks after 5 s, and again
    assert kept(tab).keys() >= old.keys(), 'taken over'
    until(tab, lambda: len(music(tab)) == 2 * len(MUSIC))   # that of the release that waits is kept as well
    # all are closed: now it takes over by itself, with its music
    context = tab.context
    tab.close()
    other.close()
    last = context.new_page()
    last.wait_for_timeout(1000)
    go_offline(last)
    last.goto(base)
    is_release(last, 5)
    taken_over(last, old)
    assert len(music(last)) == len(MUSIC), music(last)


def mixed(tab, base):
    """In the middle of a release: a file that is not of this sw.js. Nothing is kept, and the game is played as before."""
    wait_for_game(tab)
    tab.wait_for_function('navigator.serviceWorker.getRegistration().then(found => !found)', timeout=30000)
    assert not kept(tab), kept(tab).keys()
    play(tab, 'mixed')


def without_music(tab, base):
    """Tracks that do not come do not stop the rest. They are kept when they come, but only as they should be."""
    visit(tab, tracks=2)
    assert music(tab) == ['Briefing.ogg', 'LevelAA.ogg'], music(tab)
    Handler.missing.clear()
    Handler.replaced.clear()
    go_offline(tab)
    tab.wait_for_timeout(300)
    tab.context.set_offline(False)      # the game reads again what it has not got
    until(tab, lambda: len(music(tab)) == 4)
    tab.context.new_cdp_session(tab).send('Network.clearBrowserCache')
    tab.reload()                        # and now the one that was another
    visit(tab)
    go_offline(tab)
    tab.reload()
    play(tab, 'music_offline')


def aac(tab, base):
    """A browser that cannot play Ogg."""
    visit(tab)
    assert music(tab) == [f'{name}.m4a' for name in MUSIC], music(tab)
    go_offline(tab)
    tab.reload()
    play(tab, 'aac')


def no_ogg(tab):
    tab.add_init_script("""{ const real = BaseAudioContext.prototype.decodeAudioData;
        BaseAudioContext.prototype.decodeAudioData = function (data, ...args) {
            return new Uint8Array(data)[0] === 0x4f ? Promise.reject(new DOMException('no', 'EncodingError')) : real.call(this, data, ...args); }; }""")


def try_again(tab, base):
    """The button goes past what is kept, and what was missing there is kept again."""
    visit(tab)
    tab.reload()        # now sw.js has the page
    wait_for_game(tab)
    Handler.asked.clear()
    read = "([name, cache]) => fetch(name, { cache }).then(response => response.text()).then(text => text.length)"
    for name in ('assets/levels.json', 'js/store.js'):
        assert tab.evaluate(read, [name, 'reload']) > 100
        assert Handler.asked[Path(name).name] == 1, f'{name} did not come from the network'
    Handler.missing.add('store.js')
    assert tab.evaluate("fetch('js/store.js', { cache: 'reload' }).then(response => response.status)") == 404, 'what is kept'
    assert tab.evaluate(read, ['js/store.js', 'default']) > 100, 'not what is kept'
    Handler.missing.clear()
    assert tab.evaluate(read, ['assets/levels.json', 'default']) > 100 and Handler.asked['levels.json'] == 1, 'not kept'

    button = tab.locator('#retry')
    for path in ('assets/levels.json', 'js/model/model.js'):
        name = Path(path).name
        forget(tab, path)
        Handler.missing.add(name)
        tab.reload()
        button.wait_for()
        Handler.missing.clear()
        button.click()
        wait_for_game(tab)
        until(tab, lambda: any(path in names for names in kept(tab).values()))
    Handler.missing.add('model.js')     # one that is kept: no button
    tab.reload()
    wait_for_game(tab)


def slow(tab, base):
    """A network that stops answering, anywhere: the game comes anyway, from what is kept."""
    visit(tab)
    try:
        for names, how in (({'', 'index.html'}, Handler.silent), ({'', 'index.html'}, Handler.halted), ({'sw.js'}, Handler.silent),
                           ({'main.js'}, Handler.halted), ({'model.js', 'store.js'}, Handler.silent)):
            how.update(names)
            start = time.monotonic()
            tab.goto(base, timeout=20000)
            wait_for_game(tab)
            assert time.monotonic() - start < 20, f'{names}: too slow'
            how.clear()
        play(tab, 'slow')
    finally:
        Handler.silent.clear()
        Handler.halted.clear()


def refused(tab, base):
    """A browser that does not want it."""
    play(tab, 'refused')
    assert not tab.evaluate('navigator.serviceWorker.controller')


def refuse(tab):
    tab.add_init_script("navigator.serviceWorker.register = () => Promise.reject(new DOMException('no', 'SecurityError'))")


BEFORE = {
    'mixed': lambda tab: Handler.replaced.update({'icon-192.png': b'something else'}),
    'without_music': lambda tab: (Handler.missing.update({'Menu.ogg', 'Menu.m4a', 'Hiscore.ogg', 'Hiscore.m4a'}),
                                  Handler.replaced.update({'LevelAB.ogg': (DOCS / 'assets/music/LevelAA.ogg').read_bytes()})),
    'release': lambda tab: setattr(Handler, 'age', 600),
    'aac': no_ogg,
    'refused': refuse,
}
TESTS = [manifest, offline, release, broken_release, new_assets, new_with_all, two_tabs, mixed, without_music, aac, try_again, slow, refused]

if __name__ == '__main__':
    failed = False
    chosen = set(sys.argv[2:])
    for test in [test for test in TESTS if not chosen or test.__name__ in chosen]:
        name = test.__name__
        Handler.missing.clear()
        Handler.replaced.clear()
        Handler.asked.clear()
        Handler.age = 0
        with page(path='', viewport={'width': 800, 'height': 600}, service_workers='allow', before=BEFORE.get(name)) as (tab, problems):
            try:
                test(tab, tab.url)
            except Exception as error:
                problems.append(f'{type(error).__name__}, line {error.__traceback__.tb_next.tb_lineno}: {error}')
        if name in ('broken_release', 'new_assets', 'new_with_all', 'mixed', 'without_music', 'aac', 'try_again'):     # Chrome's own line about a file that did not come
            problems = [s for s in problems if not s.startswith('Failed to load resource')]
        if name == 'broken_release':
            problems = [s for s in problems if 'does not provide an export' not in s]
        print(name, 'ok' if not problems else '\n  '.join(['FAILED', *problems]), flush=True)
        failed |= bool(problems)
    sys.exit(failed)
