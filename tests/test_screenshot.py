"""Saving a clean 4:3 PNG screenshot of the game stage from the ? help box.

    python tests/test_screenshot.py [folder for saved PNGs]
"""
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from browser import page, wait_for_game
from shots import SETUP

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else None
CHROME = ['--use-angle=d3d11'] if sys.platform == 'win32' else ['--ignore-gpu-blocklist', '--enable-gpu']
NAME_RE = re.compile(r'^twtpb-\d{8}-\d{6}\.png$')

# Same deterministic frame clock as test_ui.py: splash nearly stands still until skipped,
# and a busy machine makes tests slower rather than flaky.
CLOCK = """{
    const real = requestAnimationFrame.bind(globalThis), times = new WeakMap();
    let splashMs = 0;
    globalThis.splashReady = false;
    globalThis.requestAnimationFrame = callback => real(now => {
        const last = times.get(callback), isSplash = globalThis.twtpb?.controller.menu.time === 0;
        let step = 1000 / 60;
        if (isSplash) {
            step = splashMs < 750 ? 1000 / 60 : 2.5;
            splashMs += step;
            if (splashMs >= 750) globalThis.splashReady = true;
        }
        const time = last ? last.time + Math.min(now - last.now, step) : performance.now();
        times.set(callback, { now, time });
        callback(time);
    });
    globalThis.waitFrames = count => new Promise(resolve => {
        const next = () => { if (count-- <= 0) resolve(); else real(next); };
        next();
    });
}"""


def wait_frames(tab, count=6):
    tab.evaluate('count => waitFrames(count)', count)


def with_clock(extra=None):
    def before(tab):
        tab.add_init_script(CLOCK)
        if extra:
            extra(tab)
    return before


def save_and_check(tab, label, *, tap=False, save_as=None, min_non_bg=0.03, min_std=8.0):
    """Triggers Save screenshot (PNG), checks the downloaded 4:3 PNG, and returns (Image, np.ndarray, filename)."""
    button = tab.locator('#help .shot-save')
    status = tab.locator('#help .shot-status')
    assert button.is_visible() and not button.is_disabled(), f'{label}: screenshot button is not ready'

    with tab.expect_download(timeout=15000) as dl:
        button.tap() if tap else button.click()
    download = dl.value
    filename = download.suggested_filename
    assert NAME_RE.match(filename), f'{label}: unexpected filename {filename!r}'

    path = Path(download.path())
    data = path.read_bytes()
    assert len(data) > 1000, f'{label}: PNG is unexpectedly small ({len(data)} bytes)'
    assert data[:8] == b'\x89PNG\r\n\x1a\n', f'{label}: invalid PNG signature'

    if OUT and save_as:
        OUT.mkdir(parents=True, exist_ok=True)
        (OUT / f'{save_as}.png').write_bytes(data)

    img = Image.open(path)
    assert img.format == 'PNG', f'{label}: format is {img.format}'
    w, h = img.size
    canvas_w, canvas_h = tab.evaluate("(() => { const c = document.getElementById('game'); return [c.width, c.height]; })()")
    assert (w, h) == (canvas_w, canvas_h), f'{label}: PNG size {(w, h)} != canvas {(canvas_w, canvas_h)}'
    assert w >= 300 and h >= 225, f'{label}: PNG too small {(w, h)}'
    assert abs(w / h - 4 / 3) < 0.01, f'{label}: PNG {(w, h)} is not 4:3'

    arr = np.asarray(img.convert('RGB'))
    bg = np.array([0, 4, 7], dtype=np.int16)
    non_bg = np.abs(arr.astype(np.int16) - bg).max(axis=2) > 15
    assert non_bg.mean() > min_non_bg, f'{label}: screenshot looks almost blank ({non_bg.mean():.4f} non-bg)'
    assert arr.std() > min_std, f'{label}: screenshot looks flat (std={arr.std():.2f})'

    tab.wait_for_function("name => document.querySelector('#help .shot-status').textContent === `Saved as ${name}.`",
                          arg=filename, timeout=5000)
    assert 'error' not in (status.get_attribute('class') or ''), f'{label}: status marked error'
    return img, arr, filename


def check_help_layout(tab, label):
    """Checks that #shot fits inside #help without overflow or overlap, and live region stays rendered."""
    metrics = tab.evaluate("""() => {
        const box = document.querySelector('#help .box');
        const dialog = document.getElementById('help').getBoundingClientRect();
        const shot = document.getElementById('shot').getBoundingClientRect();
        const btn = document.querySelector('#shot .shot-save').getBoundingClientRect();
        const statusEl = document.querySelector('#shot .shot-status');
        const statusDisplay = getComputedStyle(statusEl).display;
        const save = document.getElementById('save').getBoundingClientRect();
        const close = document.querySelector('#help form button').getBoundingClientRect();
        return {
            overflowX: box.scrollWidth > box.clientWidth,
            statusDisplay,
            dialog, shot, btn, save, close,
            vw: window.innerWidth, vh: window.innerHeight,
        };
    }""")
    assert not metrics['overflowX'], f'{label}: horizontal overflow inside #help: {metrics}'
    assert metrics['statusDisplay'] != 'none', f'{label}: live region must stay rendered when empty'
    d = metrics['dialog']
    assert d['left'] >= 0 and d['right'] <= metrics['vw'] + 1, f'{label}: dialog outside viewport: {d}'
    assert d['top'] >= 0 and d['bottom'] <= metrics['vh'] + 1, f'{label}: dialog outside viewport height: {d}'
    b = metrics['btn']
    assert b['left'] >= d['left'] and b['right'] <= d['right'] + 1, f'{label}: button outside dialog: {b} {d}'
    assert metrics['shot']['bottom'] <= metrics['save']['top'] + 1, f'{label}: #shot overlaps #save'
    assert metrics['save']['bottom'] <= metrics['close']['top'] + 1, f'{label}: #save overlaps Close'


def test_loading_state():
    """While loading, the screenshot button is disabled and enables automatically once loaded."""
    held = []

    def hold_asset(tab):
        tab.route('**/assets/images/warning.png', lambda route: held.append(route))

    with page(viewport={'width': 1280, 'height': 720}, args=CHROME, before=with_clock(hold_asset)) as (tab, problems):
        tab.wait_for_function('!document.getElementById("help-button").hidden', timeout=10000)
        tab.wait_for_function("document.getElementById('message').textContent.length > 0", timeout=10000)
        tab.locator('#help-button').click()
        tab.locator('#help').wait_for(state='visible')
        btn = tab.locator('#help .shot-save')
        status = tab.locator('#help .shot-status')
        assert btn.is_disabled(), 'screenshot button should be disabled while loading'
        assert 'loaded' in status.inner_text().lower(), f'expected loading hint, got {status.inner_text()!r}'
        assert tab.evaluate("document.activeElement === document.querySelector('#help form button')"), 'Close lost autofocus'

        assert held, 'expected held asset route'
        for r in held:
            r.continue_()
        wait_for_game(tab)
        tab.wait_for_function("!document.querySelector('#help .shot-save').disabled", timeout=10000)
        assert status.inner_text() == '', f'loading hint did not clear: {status.inner_text()!r}'
        # Wait until CLOCK has advanced the splash into its full-brightness plateau (t ~ 5.5)
        tab.wait_for_function('globalThis.splashReady', timeout=15000)
        save_and_check(tab, 'splash', save_as='splash', min_non_bg=0.01, min_std=4.0)
        tab.keyboard.press('Escape')
        assert not problems, problems


def test_without_webgl():
    """Without WebGL 2, the screenshot button is disabled with the WebGL message rather than 'still loading'."""
    def no_webgl(tab):
        tab.add_init_script("""{
            const real = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function(kind, ...rest) {
                if (kind === 'webgl2') return null;
                return real.call(this, kind, ...rest);
            };
        }""")

    with page(viewport={'width': 1280, 'height': 720}, args=CHROME, before=with_clock(no_webgl)) as (tab, problems):
        tab.wait_for_function("document.getElementById('message').textContent.includes('WebGL 2')", timeout=10000)
        tab.locator('#help-button').click()
        tab.locator('#help').wait_for(state='visible')
        assert tab.locator('#help .shot-save').is_disabled()
        assert 'webgl 2' in tab.locator('#help .shot-status').inner_text().lower()
        assert not problems, problems


def test_desktop():
    """Desktop: menu, highscores, briefing, paused gameplay with transient effects, sync restore, error & repeat guards."""
    with page(viewport={'width': 1280, 'height': 720}, args=CHROME, before=with_clock()) as (tab, problems):
        wait_for_game(tab)
        tab.keyboard.press('Escape')  # leave splash -> Main menu
        wait_frames(tab, 6)

        # 1. Main menu screenshot + autofocus + live-region check
        tab.keyboard.press('?')
        tab.locator('#help').wait_for(state='visible')
        assert tab.evaluate("document.activeElement === document.querySelector('#help form button')"), 'Close lost autofocus'
        check_help_layout(tab, 'desktop-menu-before')

        before_menu = tab.evaluate("({ main: twtpb.controller.menu.main, hot: twtpb.controller.menu.hot })")
        _, menu_arr, _ = save_and_check(tab, 'desktop-menu', save_as='menu')
        check_help_layout(tab, 'desktop-menu-after')
        if OUT:
            tab.screenshot(path=OUT / 'dialog_desktop.png')
        after_menu = tab.evaluate("({ main: twtpb.controller.menu.main, hot: twtpb.controller.menu.hot })")
        assert before_menu == after_menu, f'menu state changed: {before_menu} -> {after_menu}'
        h, w, _ = menu_arr.shape
        btn_crop = menu_arr[int(h * 150 / 600):int(h * 176 / 600), int(w * 330 / 800):int(w * 470 / 800)]
        white_pixels = ((btn_crop[:, :, 0] > 235) & (btn_crop[:, :, 1] > 235) & (btn_crop[:, :, 2] > 235)).sum()
        assert white_pixels > 50, f'menu button text missing from screenshot ({white_pixels} white pixels)'

        # Repeat Enter on .shot-save is prevented; double-click detail > 1 is ignored
        repeat_prevented = tab.evaluate("""() => {
            const btn = document.querySelector('#help .shot-save');
            btn.focus();
            const e = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', repeat: true, bubbles: true, cancelable: true });
            btn.dispatchEvent(e);
            return e.defaultPrevented;
        }""")
        assert repeat_prevented, 'repeated Enter on .shot-save was not prevented'

        # Closing resets status; reopening keeps Close autofocus so Enter/Space close immediately
        tab.keyboard.press('Escape')
        assert tab.locator('#help').is_hidden()
        for closer in ('Enter', 'Space'):
            tab.keyboard.press('?')
            tab.locator('#help').wait_for(state='visible')
            assert tab.locator('#help .shot-status').inner_text() == '', 'status was not reset on close'
            assert tab.evaluate("document.activeElement === document.querySelector('#help form button')"), 'Close lost autofocus'
            tab.keyboard.press(closer)
            assert tab.locator('#help').is_hidden(), f'{closer} did not close #help'

        # 2. Highscores screenshot (with entries)
        tab.evaluate("""() => {
            twtpb.controller.core.scores.addScore('ACE', 54321);
            twtpb.controller.menu.main = 2;
            twtpb.controller.menu.startScore = 0;
        }""")
        wait_frames(tab, 4)
        tab.keyboard.press('?')
        tab.locator('#help').wait_for(state='visible')
        _, scores_arr, _ = save_and_check(tab, 'desktop-highscores', save_as='highscores')
        assert tab.evaluate('twtpb.controller.menu.main === 2 && twtpb.controller.menu.startScore === 0')
        mid = scores_arr[int(h * 170 / 600):int(h * 300 / 600), int(w * 240 / 800):int(w * 650 / 800)]
        assert ((mid[:, :, 0] > 235) & (mid[:, :, 1] > 235) & (mid[:, :, 2] > 235)).sum() > 80, 'highscores text missing'
        tab.keyboard.press('Escape')

        # 3. Briefing screenshot
        tab.evaluate("""() => {
            twtpb.controller.menu.reset();
            twtpb.model.startGame(0, 1);
            twtpb.controller.time += 10;
            twtpb.controller.showAbility = true;
        }""")
        wait_frames(tab, 4)
        tab.keyboard.press('?')
        tab.locator('#help').wait_for(state='visible')
        save_and_check(tab, 'desktop-briefing', save_as='briefing')
        assert tab.evaluate("twtpb.model.getState() === 'WaitingForNextLevel' && twtpb.controller.showAbility === true")
        tab.keyboard.press('Escape')

        # 4. Active boss gameplay screenshot — preserves transient effects (e.g. explosion) present at pause,
        # captures clean gameplay HUD without pause overlay, and does not step simulation.
        tab.evaluate(SETUP, [0, True, 16, None])
        wait_frames(tab, 4)
        assert tab.evaluate("twtpb.model.getState() === 'Playing' && !twtpb.model.isPaused")

        # Trigger a bright player-death explosion + health-bar hit flash right before pausing
        # to verify pausedShot preserves transient effects even after 3s paused
        tab.evaluate("""() => {
            const { model, controller, gameView } = twtpb;
            model.player.pos.x = 400; model.player.pos.y = 300;
            gameView.playerPos.x = 400; gameView.playerPos.y = 300;
            controller.playerHitTime = controller.time - 0.2;
            model.player.lifeLostTime = model.levelTime - 0.1;
        }""")
        tab.keyboard.press('?')
        tab.locator('#help').wait_for(state='visible')
        assert tab.evaluate("twtpb.model.getState() === 'Playing' && twtpb.model.isPaused")

        # Advance controller.time by 3 seconds while paused (normally the explosion fades out at 0.75s / 2s)
        tab.evaluate("twtpb.controller.time += 3")
        wait_frames(tab, 4)

        snap_before = tab.evaluate("""() => ({
            state: twtpb.model.getState(),
            paused: twtpb.model.isPaused,
            levelTime: twtpb.model.levelTime,
            px: twtpb.model.player.pos.x,
            py: twtpb.model.player.pos.y,
            score: twtpb.model.player.score,
            bullets: twtpb.model.enemyBullets.filter(b => b.isAlive()).length,
        })""")
        _, play_arr, _ = save_and_check(tab, 'desktop-playing', save_as='playing')
        snap_after = tab.evaluate("""() => ({
            state: twtpb.model.getState(),
            paused: twtpb.model.isPaused,
            levelTime: twtpb.model.levelTime,
            px: twtpb.model.player.pos.x,
            py: twtpb.model.player.pos.y,
            score: twtpb.model.player.score,
            bullets: twtpb.model.enemyBullets.filter(b => b.isAlive()).length,
        })""")
        assert snap_before == snap_after, f'game stepped while saving screenshot: {snap_before} -> {snap_after}'

        # Center around (400, 300) should still show the bright explosion captured at pause time
        center = play_arr[int(h * 260 / 600):int(h * 340 / 600), int(w * 360 / 800):int(w * 440 / 800)]
        assert center.max() > 180 and center.mean() > 40, f'transient explosion lost from pausedShot (mean={center.mean():.1f}, max={center.max()})'

        # Verify HUD bars are visible in gameplay screenshot (proving pause menu overlay was NOT drawn over gameplay)
        # and health bar still shows the bright hit flash (hitAge=0.2, mixed toward white) despite controller.time += 3
        hb = play_arr[int(h * 11 / 600):int(h * 19 / 600), int(w * 200 / 800):int(w * 318 / 800)]
        assert hb[:, :, 0].mean() > 230 and hb[:, :, 1].mean() > 180, \
            f'health bar hit-flash missing in gameplay screenshot (RGB mean {hb.mean(axis=(0, 1))})'
        eb = play_arr[int(h * 11 / 600):int(h * 19 / 600), int(w * 485 / 800):int(w * 600 / 800)]
        assert eb[:, :, 1].mean() > 150 and eb[:, :, 1].mean() > eb[:, :, 0].mean() + 30, \
            f'energy bar missing in gameplay screenshot (RGB mean {eb.mean(axis=(0, 1))})'

        # 5. Drop pausedShot via resize while paused, then verify live capture synchronously restores #text pause menu
        tab.evaluate("dispatchEvent(new Event('resize'))")
        wait_frames(tab, 4)
        restored_sync = tab.evaluate("""() => {
            const c = document.getElementById('text'), ctx = c.getContext('2d');
            const before = new Uint8ClampedArray(ctx.getImageData(0, 0, c.width, c.height).data);
            let beforeNonZero = 0;
            for (let i = 3; i < before.length; i += 4) if (before[i] > 0) beforeNonZero++;
            document.querySelector('#help .shot-save').click();
            const after = ctx.getImageData(0, 0, c.width, c.height).data;
            let afterNonZero = 0, maxDiff = 0;
            for (let i = 3; i < after.length; i += 4) if (after[i] > 0) afterNonZero++;
            for (let i = 0; i < before.length; i++) {
                const d = Math.abs(before[i] - after[i]);
                if (d > maxDiff) maxDiff = d;
            }
            return { beforeNonZero, afterNonZero, maxDiff };
        }""")
        assert restored_sync['beforeNonZero'] > 500 and restored_sync['afterNonZero'] == restored_sync['beforeNonZero'] \
            and restored_sync['maxDiff'] <= 3, f'pause menu #text not restored synchronously: {restored_sync}'
        tab.wait_for_function("!document.querySelector('#help .shot-save').hasAttribute('aria-busy')", timeout=15000)

        # 6. Error during paused capture must show error status with no unhandled rejection
        tab.evaluate("""() => {
            globalThis._realDrawStill = twtpb.controller.drawStill;
            twtpb.controller.drawStill = () => { throw new Error('boom'); };
        }""")
        tab.locator('#help .shot-save').click()
        tab.wait_for_function("document.querySelector('#help .shot-status').classList.contains('error')", timeout=5000)
        assert 'could not be saved' in tab.locator('#help .shot-status').inner_text().lower()
        tab.evaluate("() => { delete twtpb.controller.drawStill; }")

        # Drag from Save screenshot button onto the game stage and release -> must not leak clicks to game
        btn_box = tab.locator('#help .shot-save').bounding_box()
        tab.mouse.move(btn_box['x'] + btn_box['width'] / 2, btn_box['y'] + btn_box['height'] / 2)
        tab.mouse.down()
        tab.mouse.move(10, 10)
        tab.mouse.up()
        wait_frames(tab, 4)
        assert tab.locator('#help').is_visible(), 'drag from button closed #help'
        assert tab.evaluate("twtpb.model.isPaused === true && !twtpb.input.isDown('Mouse0')")
        tab.keyboard.press('Escape')
        assert tab.evaluate("twtpb.model.isPaused === true")

        # 7. WebGL context lost disables button cleanly without crashing, and restoring re-enables it
        tab.evaluate("""() => {
            globalThis._loseExt = twtpb.gameView.gfx.gl.getExtension('WEBGL_lose_context');
            _loseExt.loseContext();
        }""")
        tab.wait_for_function("twtpb.gameView.gfx.gl.isContextLost()", timeout=5000)
        tab.keyboard.press('?')
        tab.locator('#help').wait_for(state='visible')
        assert tab.locator('#help .shot-save').is_disabled(), 'button should be disabled while WebGL context is lost'
        assert 'restoring' in tab.locator('#help .shot-status').inner_text().lower()
        tab.evaluate("_loseExt.restoreContext()")
        tab.wait_for_function("!twtpb.gameView.gfx.gl.isContextLost()", timeout=10000)
        tab.wait_for_function("!document.querySelector('#help .shot-save').disabled", timeout=10000)
        assert tab.locator('#help .shot-status').inner_text() == ''
        save_and_check(tab, 'desktop-after-restore')
        tab.keyboard.press('Escape')

        assert not problems, problems


def test_mobile():
    """Narrow portrait mobile viewport (360x780, touch): no layout clash or horizontal overflow, valid 4:3 PNG."""
    with page(viewport={'width': 360, 'height': 780}, has_touch=True, is_mobile=True, device_scale_factor=2,
              args=CHROME, before=with_clock()) as (tab, problems):
        wait_for_game(tab)
        tab.touchscreen.tap(180, 200)  # skip splash
        wait_frames(tab, 6)

        tab.locator('#help-button').tap()
        tab.locator('#help').wait_for(state='visible')
        check_help_layout(tab, 'mobile-menu-before')
        save_and_check(tab, 'mobile-menu', tap=True, save_as='mobile_menu')
        check_help_layout(tab, 'mobile-menu-after')
        if OUT:
            tab.screenshot(path=OUT / 'dialog_mobile.png')
        tab.locator('#help form button').scroll_into_view_if_needed()
        tab.locator('#help form button').tap()
        assert tab.locator('#help').is_hidden()

        # Playing on mobile, paused via ? button
        tab.evaluate(SETUP, [0, True, 16, None])
        wait_frames(tab, 4)
        tab.locator('#help-button').tap()
        tab.locator('#help').wait_for(state='visible')
        check_help_layout(tab, 'mobile-playing-before')
        save_and_check(tab, 'mobile-playing', tap=True, save_as='mobile_playing')
        check_help_layout(tab, 'mobile-playing-after')
        assert tab.evaluate("twtpb.model.getState() === 'Playing' && twtpb.model.isPaused")

        assert not problems, problems


def main():
    for fn in (test_loading_state, test_without_webgl, test_desktop, test_mobile):
        print(f'Running {fn.__name__}...')
        fn()
    print('ok')


if __name__ == '__main__':
    main()
