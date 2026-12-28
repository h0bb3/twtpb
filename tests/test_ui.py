"""Clicks and plays through the game as a person does, in Chrome.

    python tests/test_ui.py [folder for pictures]
"""
import json
import math
import sys
import time
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from browser import DOCS, Handler, page, wait_for_game

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None


# On Linux the graphics card too: without this Chrome draws with the processor, which makes the tests wait for each other
CHROME = ['--use-angle=d3d11'] if sys.platform == 'win32' else ['--ignore-gpu-blocklist', '--enable-gpu']

# The time of the game goes by its frames, 1/60 s for each at most, so that a slow machine makes it slow and not jumpy. And the
# splash (the menu has had no time) nearly stands still, but still sees what is pressed: it is over when the test wants it.
CLOCK = """{
    const real = requestAnimationFrame.bind(globalThis), times = new WeakMap();     // the loop is the callback that comes again
    globalThis.requestAnimationFrame = callback => real(now => {
        const last = times.get(callback), isSplash = globalThis.twtpb?.controller.menu.time === 0;
        const time = last ? last.time + Math.min(now - last.now, isSplash ? 3 : 1000 / 60) : performance.now();
        times.set(callback, { now, time });
        callback(time);
    });
    globalThis.waitFrames = count => new Promise(resolve => {
        const next = () => { if (count-- <= 0) resolve(); else real(next); };
        next();
    });
}"""


class Player:
    """What a person can do, and a look at how it went."""

    def __init__(self, tab, prefix, is_loaded=True):
        self.tab, self.prefix = tab, prefix
        if is_loaded:
            wait_for_game(tab)

    def wait(self, ms=150):
        """That long for the browser, and also for the game (CLOCK)."""
        self.tab.evaluate('([ms, count]) => Promise.all([new Promise(resolve => setTimeout(resolve, ms)), waitFrames(count)])',
                          [ms, math.ceil(ms * 0.06) + 1])

    def speed(self):
        """Of the ship to the right, in pixels a second of the game's own time, while something is held that steers it."""
        self.wait(60)
        return self.tab.evaluate("""async () => {
            const { model } = twtpb, x = model.player.pos.x = 400, start = model.levelTime;     // far from the edges
            await waitFrames(12);
            return (model.player.pos.x - x) / (model.levelTime - start); }""")

    def until(self, is_true, what):
        """For what the browser does in its own time."""
        end = time.monotonic() + 20
        while not is_true():
            assert time.monotonic() < end, f'{self.prefix}: {what}'
            self.tab.wait_for_timeout(50)

    def shot(self, name):
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            self.tab.screenshot(path=SHOTS / f'{self.prefix}_{name}.png')

    def at(self, x, y):
        r = self.tab.evaluate("(({x, y, width, height}) => [x, y, width, height])(document.getElementById('game').getBoundingClientRect())")
        return r[0] + x / 800 * r[2], r[1] + y / 600 * r[3]

    def click(self, x, y):
        p = self.at(x, y)
        self.tab.mouse.move(*p)
        self.wait(60)
        self.tab.mouse.down()
        self.wait(60)
        self.tab.mouse.up()
        self.wait()

    def tap(self, x, y):
        self.tab.touchscreen.tap(*self.at(x, y))
        self.wait()

    def press(self, key):
        self.tab.keyboard.press(key)    # at once: held for 0.3 s, which a busy machine can make of it, it repeats
        self.wait()

    def ask(self, script):
        return self.tab.evaluate(f'(({{model, controller, input, audio}}) => {script})(twtpb)')

    def state(self):
        return self.ask('model.getState() + (model.isPaused ? " paused" : "")')

    def expect(self, script, wanted):
        got = self.ask(script)
        assert got == wanted, f'{self.prefix}: {script} is {got!r}, not {wanted!r}'

    def is_state(self, wanted):
        got = self.state()
        assert got == wanted, f'{self.prefix}: the game is {got}, not {wanted}'

    def die(self):
        """Loses all lives, with some points."""
        self.ask('{ model.player.score = 12300; model.player.life = 0; delete model.player.damage; controller.briefingButton.reset(); }')
        for _ in range(40):
            self.ask('{ if (model.getState() === "Playing") { model.player.shield = 0; model.player.damage(1e9, model.levelTime); } }')
            self.wait(100)
            if self.state() != 'Playing':
                return


def lose(p, tap=False):
    """From the menu to the place where the name is asked for."""
    press = p.tap if tap else p.click
    for at in ((400, 162), (400, 432), (155, 282), (400, 300), (400, 300), (400, 300)):
        press(*at)
    p.is_state('Playing')
    p.die()
    p.is_state('WaitingForName')
    p.wait()


def is_cancelled(p):
    p.wait()
    p.is_state('Starting')
    p.expect('controller.menu.main', -1)
    assert p.tab.locator('#name').is_hidden(), 'the name field is still there'
    assert not p.tab.evaluate('JSON.parse(localStorage.twtpb ?? "{}").scores?.length'), 'a cancelled name was kept'


# Every text and logo of a whole turn of the epilogue, by the text layer's own measures, in steps of 1/10 s
EPILOGUE = '''() => {
	const { model, controller, gameView } = twtpb, { text } = controller.core, c = text.context;
	const real = { fill: c.fillText, logo: gameView.logo, draw: controller.draw };
	controller.draw = () => {};
	let texts = [], logo = 0;
	c.fillText = (s, x, y) => {
		const w = c.measureText(s).width, left = c.textAlign === 'center' ? x - w / 2 : x;
		if (s.trim()) texts.push({ s: s.trim(), left, right: left + w, y });
	};
	gameView.logo = (time, y) => { logo = y; };
	const half = Math.trunc(gameView.sprites.TWTPB.h);	// it is drawn twice as large
	const out = { left: 800, right: 0, gap: 1e9, lastEnd: null, words: '' };
	controller.epilogueY = 610;
	for (let i = 0; i < 2000; i++) {
		texts = [];
		const before = controller.epilogueY;
		controller.doEpilogue(0.1);
		const peace = texts.findLast(t => t.s === 'Peace Out!'), story = texts.filter(t => t.y <= peace.y + 2);	// and its shadow
		out.left = Math.min(out.left, ...story.map(t => t.left));
		out.right = Math.max(out.right, ...story.map(t => t.right));
		out.gap = Math.min(out.gap, logo - half - peace.y);
		if (i === 400) out.words = story.map(t => t.s).join(' ');
		if (controller.epilogueY > before) { out.lastEnd = Math.max(...texts.map(t => t.y)); break; }
	}
	const { EPILOGUE_HEADLINE: head, EPILOGUE_TEXT: body } = controller.core.strings, plain = s => s.split(/\\s+/).filter(Boolean).join(' ');
	out.isWhole = plain(out.words) === plain(`${head} ${head} ${body} ${body}`);	// a shadow and a text of each
	Object.assign(c, { fillText: real.fill });
	gameView.logo = real.logo;
	controller.draw = real.draw;
	return out;
}'''


def epilogue(p):
    p.press('Escape')
    p.ask('''{ model.startGame(0, 1); model.nextLevel(); model.loopCount = 1; model.isAgressive = false; model.player.score = 0; }''')
    p.is_state('GameCompleted')
    got = p.tab.evaluate(EPILOGUE)
    assert got['left'] >= 99 and got['right'] <= 701, f'the epilogue is too wide: {got}'
    assert got['gap'] > 20, f'the logo is on the text: {got}'
    assert got['lastEnd'] is not None and got['lastEnd'] < -3, f'the credits did not leave the picture: {got}'
    for name, y in (('text', 200), ('credits', -100)):
        p.ask(f'{{ controller.epilogueY = {y}; }}')
        p.wait()
        p.shot(name)
    assert got['isWhole'], f'not all of the epilogue: {got}'
    p.is_state('GameCompleted')
    p.press('Escape')
    p.is_state('Starting')
    p.expect('controller.epilogueY', 610)   # the next time it begins from the start
    p.ask('''{ model.startGame(0, 1); model.nextLevel(); model.loopCount = 1; model.isAgressive = false; model.player.score = 0; }''')
    p.wait()
    p.click(400, 300)
    p.is_state('Starting')


def cancel(p):
    """No name, on a phone: with the button, and with Esc in the field and on a button."""
    p.tap(400, 300)
    lose(p, tap=True)
    box = p.tab.evaluate('''[...document.querySelectorAll('#name > *')].map(e => e.getBoundingClientRect()).map(r => [r.left, r.right, r.bottom])''')
    size = p.tab.viewport_size
    assert all(l >= 12 and r <= size['width'] - 12 and b <= size['height'] for l, r, b in box), f'outside the screen: {box}'
    p.shot('name')
    p.tab.locator('#name input').fill('Nobody')
    p.tab.locator('#name button', has_text='Cancel').tap()
    is_cancelled(p)
    p.shot('cancelled')
    lose(p, tap=True)
    assert p.tab.evaluate('document.activeElement.tagName') == 'INPUT'
    p.press('Escape')
    is_cancelled(p)
    lose(p, tap=True)
    p.press('Tab'); p.press('Tab')
    p.press('Enter')    # on Cancel: it must not mean OK
    is_cancelled(p)
    lose(p, tap=True)
    p.press('Tab')
    p.press('Escape')   # on OK
    is_cancelled(p)
    # Esc and Enter before the same frame: the cancelled name must not be kept with the next score, made with a mouse
    lose(p, tap=True)
    p.tab.locator('#name input').fill('Discard')
    p.tab.evaluate('''() => { const form = document.getElementById('name');
        form.querySelector('input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
        form.requestSubmit(); }''')
    is_cancelled(p)
    lose(p)
    p.is_state('WaitingForName')
    p.press('Escape')
    is_cancelled(p)
    # the field that is seen is the one that counts, also after a click with a mouse beside it
    lose(p, tap=True)
    p.tab.locator('#name input').fill('First')
    p.click(400, 100)
    p.tab.locator('#name input').fill('Second')
    p.tab.locator('#name button', has_text='OK').click()
    p.wait()
    p.expect('controller.core.scores.list[0].name', 'Second')


def cancel_keys(p):
    p.press('Escape')
    lose(p)
    p.tab.keyboard.type('Nobody', delay=40)
    p.tab.mouse.move(*p.at(400, 162))
    p.tab.mouse.down()
    p.press('Escape')
    p.tab.mouse.up()    # over a button of the menu
    is_cancelled(p)


def mouse(p):
    p.press('Escape')
    p.shot('menu')
    p.click(400, 162)
    p.shot('difficulty')
    p.click(400, 432)
    p.shot('jumpgates')
    p.click(155, 282)
    p.is_state('WaitingForNextLevel')
    p.wait(1200)
    p.shot('ability')
    p.click(400, 300)
    p.click(400, 300)
    p.wait(300)
    p.shot('briefing')
    p.click(400, 300)
    p.is_state('Playing')
    before = p.ask('model.player.pos.x')
    x, y = p.at(300, 300)
    p.tab.mouse.move(x, y)
    p.wait()
    moved = p.ask('model.player.pos.x') - before
    assert moved < -50, f'the mouse moved the ship {moved}'
    p.tab.mouse.down()
    p.wait(700)
    p.shot('playing')
    assert p.ask('model.playerBullets.some(b => b.isAlive())'), 'no shots'
    p.tab.mouse.up()
    p.press('Escape')
    p.is_state('Playing paused')
    p.shot('paused')
    p.click(400, 162)
    p.is_state('Playing')
    p.die()
    p.is_state('WaitingForName')
    p.tab.keyboard.type('Some 1!', delay=40)
    p.wait()
    p.shot('name')
    p.press('Enter')
    p.is_state('Starting')
    p.shot('scores')
    kept = p.tab.evaluate('JSON.parse(localStorage.twtpb).scores')
    assert kept == [{'name': 'Some1', 'score': 12300}], kept
    # with a full list a low score is not remembered
    p.press('Escape')
    p.ask('{ const { list } = controller.core.scores; while (list.length < 100) list.push({ name: "x", score: 12301 - list.length }); list.forEach(s => s.score += 20000); }')
    p.click(400, 162); p.click(400, 432); p.click(155, 282)
    p.click(400, 300); p.click(400, 300); p.click(400, 300)
    p.is_state('Playing')
    p.die()
    p.is_state('GameOver')
    p.shot('gameover')
    p.click(300, 300)
    p.is_state('Starting')


def buttons(p):
    """One button of the mouse is pressed and let go while another is held."""
    held = '["Mouse0", "Mouse2"].filter(code => input.isDown(code)).join()'

    def event(kind, button, buttons):   # what a browser may send; Chrome gives a move when only one of two is let go
        p.tab.evaluate('''([kind, button, buttons]) => document.getElementById('surface').dispatchEvent(
            new PointerEvent(kind, { pointerType: 'mouse', pointerId: 1, button, buttons, bubbles: true }))''', [kind, button, buttons])
        p.wait()

    p.press('Escape')
    p.click(400, 162); p.click(400, 432); p.click(155, 282)
    p.click(400, 300); p.click(400, 300)    # now the whole message is there, and a click starts the level
    p.is_state('WaitingForNextLevel')
    p.tab.mouse.down()
    p.wait()
    p.tab.evaluate("dispatchEvent(new Event('blur'))")
    p.wait()
    p.is_state('WaitingForNextLevel')
    p.tab.mouse.up()
    p.wait()
    p.is_state('WaitingForNextLevel')
    p.click(400, 300)
    p.is_state('Playing')
    p.ask('{ model.player.damage = () => true; }')
    names = {'left': 'Mouse0', 'right': 'Mouse2'}
    for first, second in (('left', 'right'), ('right', 'left')):
        p.tab.mouse.down(button=first)
        p.wait()
        p.tab.mouse.down(button=second)
        p.wait()
        p.expect(held, 'Mouse0,Mouse2')
        p.tab.mouse.up(button=second)
        p.wait()
        p.expect(held, names[first])
        p.tab.mouse.up(button=first)
        p.wait()
        p.expect(held, '')
    for first, second, bit, code in ((0, 2, 1, 'Mouse0'), (2, 0, 2, 'Mouse2')):
        event('pointerdown', first, bit)
        event('pointerdown', second, 3)
        p.expect(held, 'Mouse0,Mouse2')
        event('pointerup', second, bit)
        p.expect(held, code)
        event('pointerup', first, 0)
        p.expect(held, '')
    for end in ('pointercancel', 'blur'):
        event('pointerdown', 0, 1)
        event('pointerdown', 2, 3)
        p.expect(held, 'Mouse0,Mouse2')
        if end == 'blur':
            p.tab.evaluate("dispatchEvent(new Event('blur'))")
            p.wait()
        else:
            event(end, -1, 0)
        p.expect(held, '')
    p.is_state('Playing paused')    # by the blur
    p.press('Escape')
    p.is_state('Playing')
    # a button held into the menu presses nothing there, also when the other one is let go
    event('pointerdown', 0, 1)
    event('pointerdown', 2, 3)
    p.press('Escape')
    p.is_state('Playing paused')
    x, y = p.at(400, 162)   # over Continue
    for button, left in ((2, 1), (0, 0)):
        p.tab.evaluate('''([button, buttons, clientX, clientY]) => document.getElementById('surface').dispatchEvent(new PointerEvent(
            'pointerup', { pointerType: 'mouse', pointerId: 1, button, buttons, clientX, clientY, bubbles: true }))''', [button, left, x, y])
        p.wait()
        p.expect(held, '')
        p.expect('input.spent.has("Mouse0")', left == 1)
        p.is_state('Playing paused')
    # the window loses the focus with a button down: letting go of it over Continue is no click, but the next click is
    p.press('Escape')
    p.is_state('Playing')
    p.tab.mouse.move(*p.at(400, 300))
    p.tab.mouse.down()
    p.wait()
    p.expect(held, 'Mouse0')
    p.tab.evaluate("dispatchEvent(new Event('blur'))")
    p.wait()
    p.is_state('Playing paused')
    p.expect(held, '')
    p.tab.mouse.move(*p.at(390, 162))   # back again, with the button still down
    p.tab.mouse.move(*p.at(400, 162))
    p.wait()
    p.expect(held, '')
    p.tab.evaluate('''([clientX, clientY]) => { for (const kind of ['pointerdown', 'pointerup']) document.getElementById('surface')
        .dispatchEvent(new PointerEvent(kind, { pointerType: 'touch', pointerId: 9, clientX, clientY, bubbles: true })); }''', p.at(100, 500))
    p.wait()
    p.tab.mouse.move(*p.at(395, 162))   # a finger in between does not make the old press a new one
    p.wait()
    p.expect(held, '')
    p.tab.mouse.up()
    p.wait()
    p.is_state('Playing paused')
    p.click(400, 162)
    p.is_state('Playing')
    p.expect(held, '')
    # the window did not hear that the button was let go: the next press counts, also after another button
    event('pointerdown', 0, 1)
    p.tab.evaluate("dispatchEvent(new Event('blur'))")
    p.wait()
    event('pointerdown', 2, 2)
    event('pointermove', 0, 3)
    p.expect(held, 'Mouse0,Mouse2')
    event('pointerup', 2, 0)
    p.expect(held, '')
    p.is_state('Playing paused')
    p.press('Escape')
    p.is_state('Playing')
    p.tab.mouse.down()
    p.wait()
    p.expect(held, 'Mouse0')
    p.tab.mouse.up()
    p.wait()
    p.expect(held, '')


def unlocked(p):
    """In a frame that may not lock the mouse."""
    p.tab.evaluate("() => { Element.prototype.requestPointerLock = () => Promise.reject(new Error('no')); }")
    p.press('Escape')
    p.click(400, 162); p.click(400, 432); p.click(155, 282)
    p.click(400, 300); p.click(400, 300); p.click(400, 300)
    p.is_state('Playing')
    p.ask('{ model.player.damage = () => true; }')
    x = lambda: p.ask('model.player.pos.x')
    for start, end in ((740, 799), (60, 1), (400, 799), (400, 1)):
        p.tab.mouse.move(start, 300)
        p.wait()
        p.ask('{ model.player.pos.x = 400; }')
        for i in range(1, 11):
            p.tab.mouse.move(start + (end - start) * i / 10, 300)
            p.wait(20)
        p.wait(700)
        assert (x() > 760) if end > 400 else (x() < 40), f'the mouse went from {start} to {end}, the ship from 400 to {x()}'
    p.tab.mouse.move(400, 300)
    p.wait()
    p.ask('{ model.player.pos.x = 400; }')
    p.press('Escape')
    p.is_state('Playing paused')
    p.press('Escape')
    p.is_state('Playing')
    p.tab.mouse.move(401, 300)
    p.wait()
    p.tab.mouse.move(402, 300)
    p.wait()
    assert abs(x() - 400) < 8, f'the ship jumped to {x()} after a pause'


def keyboard(p):
    p.press('Escape')
    for name, downs in [('scores', 1), ('options', 2), ('credits', 3)]:
        for _ in range(downs):
            p.press('ArrowDown')
        p.press('Enter')
        if name == 'credits':
            p.wait(3000)
        p.shot(name)
        p.press('Escape')
        for _ in range(downs):
            p.press('ArrowUp')
    # options, with the pages below
    p.press('ArrowDown'); p.press('ArrowDown'); p.press('Enter')
    p.press('Enter'); p.shot('graphics')
    p.press('Enter'); p.shot('lod')
    p.press('ArrowLeft'); p.press('Enter')
    p.expect('controller.core.settings.levelOfDetail', 1)
    p.press('Escape'); p.press('ArrowDown'); p.press('Enter'); p.shot('display')
    p.press('Escape'); p.press('Escape')
    p.press('ArrowDown'); p.press('Enter'); p.shot('sound')
    p.press('ArrowLeft')
    p.expect('Math.round(controller.core.settings.musicVolume * 100)', 99)
    p.press('Escape')
    p.press('ArrowDown'); p.press('Enter'); p.shot('controls')
    p.press('Enter'); p.shot('mouse')
    p.press('Escape'); p.press('ArrowDown'); p.press('Enter'); p.shot('keyboard')
    p.press('Enter'); p.press('j')
    p.expect('controller.core.settings.kbdLeft', 'KeyJ')
    p.shot('bound')
    for _ in range(4):
        p.press('Escape')
    p.is_state('Starting')
    # start with the keys only
    p.press('ArrowUp'); p.press('ArrowUp'); p.press('Enter'); p.press('ArrowRight'); p.press('Enter')
    p.shot('jumpgates')
    p.press('Enter')
    p.is_state('WaitingForNextLevel')
    p.press('Space'); p.press('Space'); p.press('Space')
    p.is_state('Playing')
    p.tab.keyboard.down('j')
    speed = p.speed()
    p.tab.keyboard.up('j')
    assert -340 < speed < -300, f'the key moved the ship {speed} a second'
    # the next level's briefing, with the new ability
    p.ask('{ model.player.score = 100; }')


def shortcuts(p):
    """Ctrl and Alt with another key are the browser's, unless the game uses that key."""
    # after the game's own listener: who got the key, and nothing really reloads or closes
    p.tab.evaluate("""() => {
        globalThis.taken = {};
        addEventListener('keydown', e => { taken[e.code] = e.defaultPrevented; e.preventDefault(); });
    }""")

    def chord(modifiers, code, is_games):
        for key in modifiers:
            p.tab.keyboard.down(key)
        p.tab.keyboard.down(code)
        name = '+'.join([*modifiers, code])
        assert p.tab.evaluate('c => taken[c]', code) is is_games, f'{name} went to the wrong one'
        assert p.ask(f'input.key("{code}").isHeld') is is_games, f'{name} is held or not, wrongly'
        for key in modifiers[:1]:    # Shift is only a key like the others
            assert p.tab.evaluate('c => taken[c]', key), f'the game did not get {key}'
        for key in [code, *reversed(modifiers)]:
            p.tab.keyboard.up(key)
        p.wait(60)

    ctrl, alt = ['ControlLeft'], ['AltLeft']
    browsers = [(ctrl, code) for code in ('KeyR', 'KeyW', 'KeyT', 'KeyL', 'Digit0', 'Equal', 'Minus')]
    browsers += [(['ControlLeft', 'ShiftLeft'], 'KeyI'), (alt, 'ArrowLeft'), (alt, 'ArrowRight')]

    p.press('Escape')
    for keys, code in [*browsers, (ctrl, 'KeyS'), (ctrl, 'ArrowDown')]:
        chord(keys, code, False)
    p.expect('controller.menu.hot', 1)      # the menu has not moved
    # a control that waits for its key takes any
    p.ask('{ Object.assign(controller.menu, { main: 3, options: 2, controls: 1, binding: 7, hot: 7 }); }')
    p.wait()
    p.expect('controller.menu.isBinding', True)
    p.press('ControlLeft')
    p.expect('controller.core.settings.kbdAbility', 'ControlLeft')
    p.expect('controller.menu.isBinding', False)
    p.tab.keyboard.down('ControlLeft')      # held since before: the next key is the one
    p.wait()
    p.ask('{ controller.menu.binding = 7; }')
    p.press('k')
    assert p.tab.evaluate('taken.KeyK'), 'the browser got a key that was to be bound'
    p.expect('controller.core.settings.kbdAbility', 'KeyK')
    p.tab.keyboard.up('ControlLeft')
    p.ask('{ controller.core.settings.kbdAbility = "ControlLeft"; }')
    for _ in range(3):
        p.press('Escape')

    p.ask('{ model.startGame(0, 1); model.nextLevel(); controller.briefingButton.reset(); }')
    for _ in range(4):
        if p.state() != 'Playing':
            p.press('Space')
    p.is_state('Playing')
    p.wait()        # the next frame tells the input
    p.expect('input.isPlaying', True)
    p.ask('{ model.player.damage = () => {}; }')
    for keys, code in browsers:
        chord(keys, code, False)
    for code in ('ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyA', 'KeyS', 'KeyZ', 'KeyX', 'KeyC', 'KeyV'):
        chord(ctrl, code, True)
    chord(alt, 'Space', True)
    # an arrow held since before Alt goes on steering
    p.tab.keyboard.down('ArrowLeft')
    p.tab.keyboard.down('AltLeft')
    p.tab.keyboard.down('ArrowLeft')        # a repeat
    assert p.tab.evaluate('taken.ArrowLeft'), 'Alt took an arrow that was held'
    p.ask('controller.pause()')             # nor when the game is paused meanwhile
    p.wait()
    p.is_state('Playing paused')
    p.tab.keyboard.down('ArrowLeft')
    assert p.tab.evaluate('taken.ArrowLeft'), 'Alt took an arrow that was held since before the pause'
    p.tab.keyboard.up('AltLeft')
    p.tab.keyboard.up('ArrowLeft')
    p.press('Escape')
    p.is_state('Playing')
    # Alt as a control of the game keeps its arrows
    p.ask('{ controller.core.settings.kbdAbility = "AltLeft"; }')
    chord(alt, 'ArrowLeft', True)
    p.ask('{ controller.core.settings.kbdAbility = "ControlLeft"; }')

    # the ability, the ship and the guns at the same time
    p.ask('{ model.player.pos.x = 600; }')
    p.wait()
    for key in ('ControlLeft', 'ArrowLeft', 'Space'):
        p.tab.keyboard.down(key)
    speed = p.speed()
    p.expect('input.isUsingAbility() && input.isFiring()', True)
    assert p.ask('model.playerBullets.some(b => b.isAlive())'), 'no shots'
    assert -340 < speed < -300, f'the keys moved the ship {speed} a second'
    p.press('Escape')       # pause works while the ability is held
    p.is_state('Playing paused')
    for key in ('Space', 'ArrowLeft', 'ControlLeft'):
        p.tab.keyboard.up(key)


def mute(p):
    """M turns the sound off and on, and is a key like the others where it is written or bound."""
    volumes = '[controller.core.settings.musicVolume, controller.core.settings.soundVolume].join()'

    def is_muted(wanted, kept='0.8,0.6'):
        p.wait()
        p.expect('audio.isMuted', wanted)
        level = p.ask('audio.input.gain.value')     # what is heard, and not only what is said
        assert abs(level - (0 if wanted else 0.55)) < 1e-3, f'the level is {level}, muted: {wanted}'
        p.expect(volumes, kept)

    def sound_page(hot):
        p.ask(f'{{ Object.assign(controller.menu, {{ main: 3, options: 1, hot: {hot} }}); }}')
        p.wait()

    p.press('Escape')
    p.ask('{ Object.assign(controller.core.settings, { musicVolume: 0.8, soundVolume: 0.6 }); controller.core.saveSettings(); }')
    p.tab.wait_for_function('twtpb.audio.context.state === "running" && twtpb.audio.tracks.Menu?.source', timeout=10000)
    is_muted(False)
    p.press('m')
    is_muted(True)
    p.expect('Boolean(audio.tracks.Menu.source)', True)     # it goes on, unheard
    p.press('m')
    is_muted(False)
    p.tab.keyboard.down('m')
    p.tab.keyboard.down('m')    # a repeat
    p.tab.keyboard.up('m')
    is_muted(True)
    for key in ('ctrlKey', 'altKey', 'metaKey'):
        p.tab.evaluate("""key => document.body.dispatchEvent(new KeyboardEvent('keydown',
            { code: 'KeyM', key: 'm', bubbles: true, cancelable: true, [key]: true }))""", key)
        is_muted(True)
    p.tab.evaluate("document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM', key: 'm', bubbles: true, isComposing: true }))")
    p.tab.evaluate("document.body.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyM', key: 'm', bubbles: true }))")
    is_muted(True)
    p.tab.evaluate("document.getElementById('retry').hidden = false")
    p.press('m')
    p.tab.evaluate("document.getElementById('retry').hidden = true")
    is_muted(True)

    # another tab and back: still off, also when it is pressed while the sound waits
    p.ask('audio.suspend()')
    p.tab.wait_for_function('twtpb.audio.context.state === "suspended"')
    p.ask('audio.unlock()')
    p.tab.wait_for_function('twtpb.audio.context.state === "running"')
    is_muted(True)
    p.ask('audio.suspend()')
    p.tab.wait_for_function('twtpb.audio.context.state === "suspended"')
    p.ask('{ audio.toggleMute(); audio.toggleMute(); audio.toggleMute(); }')
    p.ask('audio.unlock()')
    p.tab.wait_for_function('twtpb.audio.context.state === "running"')
    is_muted(False)
    p.press('m')

    # a lower volume keeps it off, a higher one is to be heard, also from the top
    sound_page(1)
    p.press('ArrowLeft')
    is_muted(True, '0.79,0.6')
    p.press('ArrowRight')
    is_muted(False, '0.8,0.6')
    p.press('m')
    p.click(400, 227)
    p.expect('audio.isMuted', True)     # lower
    p.click(500, 227)
    p.expect('audio.isMuted', False)
    p.ask('{ Object.assign(controller.core.settings, { musicVolume: 1, soundVolume: 0.6 }); }')
    p.press('m')
    sound_page(1)
    p.press('ArrowRight')
    is_muted(False, '1,0.6')
    p.ask('{ controller.core.settings.musicVolume = 0.8; controller.core.saveSettings(); }')

    # a control that waits for its key gets M, which then is only that
    p.ask('{ Object.assign(controller.menu, { options: 2, controls: 1, binding: 9, hot: 9 }); }')
    p.wait()
    p.press('m')
    p.expect('controller.core.settings.kbdSetRegeneration', 'KeyM')
    is_muted(False)
    p.press('m')
    is_muted(False)
    p.ask('{ controller.core.settings.kbdSetRegeneration = "KeyX"; controller.menu.reset(); }')

    way = ((400, 162), (400, 432), (155, 282), (400, 300), (400, 300), (400, 300))
    for at in way[:3]:
        p.click(*at)
    p.is_state('WaitingForNextLevel')
    p.press('m')
    is_muted(True)
    p.press('m')
    for at in way[3:]:
        p.click(*at)
    p.is_state('Playing')
    p.press('m')
    is_muted(True)
    p.is_state('Playing')
    # the last life may be lost before the next frame: it is not a letter too
    typed = p.tab.evaluate("""() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM', key: 'm', bubbles: true }));
        return twtpb.input.typed; }""")
    assert typed == '', f'{typed!r} is typed'
    is_muted(False)
    p.die()
    p.is_state('WaitingForName')
    p.wait()
    for name in ('M', 'Mm'):    # after each letter: two of them would have turned it off and on again
        p.press(name[-1])
        is_muted(False)
        p.expect('controller.playerName', name)
    p.ask('{ input.usesTouch = true; }')    # the field of a phone
    p.tab.locator('#name input').wait_for()
    p.press('m')
    is_muted(False)
    p.expect('controller.playerName', 'Mmm')
    p.press('Enter')
    p.is_state('Starting')
    p.press('m')    # the highscores
    is_muted(True)
    kept = p.tab.evaluate('JSON.parse(localStorage.twtpb).settings')
    assert (kept['musicVolume'], kept['soundVolume']) == (0.8, 0.6) and 'isMuted' not in kept, kept


def alt_enter(p):
    """Alt+Enter turns fullscreen on and off, and presses nothing."""
    is_full = 'Boolean(document.fullscreenElement)'

    def toggle(wanted, repeats=0):
        p.tab.keyboard.down('AltLeft')
        for _ in range(1 + repeats):
            p.tab.keyboard.down('Enter')
        p.wait(60)
        p.expect('input.isDown("Enter") || input.key("Enter").isHeld', False)
        p.tab.keyboard.up('Enter')
        p.tab.keyboard.up('AltLeft')
        p.until(lambda: p.ask(is_full) == wanted, f'fullscreen is not {wanted}')
        p.wait()

    toggle(True)                    # during the splash, which it does not skip
    p.expect('controller.menu.time', 0)     # the menu has not had a frame: the splash is still there
    toggle(False)
    p.press('Escape')
    p.expect('controller.menu.hot', 1)
    toggle(True, repeats=3)         # held: once
    p.expect('controller.menu.main', -1)
    toggle(False)
    # the page of the menu that says which it is
    p.ask('{ Object.assign(controller.menu, { main: 3, options: 0, graphics: 1, hot: -1 }); }')
    p.wait()
    before = p.ask('[controller.menu.main, controller.menu.options, controller.menu.graphics].join()')
    toggle(True)
    p.shot('full')
    p.expect('[controller.menu.main, controller.menu.options, controller.menu.graphics].join()', before)
    toggle(False)

    # the mark does not stay on the button that can no longer be pressed
    p.ask('{ controller.menu.graphics = 1; controller.menu.hot = 0; }')
    p.wait()
    toggle(True)
    p.expect('controller.menu.hot', 1)
    toggle(False)
    p.expect('controller.menu.hot', 0)

    # Alt as the fire button: letting go of it after Alt+Enter does not press Continue
    p.ask('{ controller.core.settings.kbdFire = "AltLeft"; controller.menu.reset(); }')
    p.ask('{ model.startGame(0, 1); model.nextLevel(); controller.briefingButton.reset(); }')
    p.wait()
    page = '[model.getState(), controller.showAbility].join()'
    before = p.ask(page)
    toggle(True)                    # nor does it turn the page of a briefing
    toggle(False)
    p.expect(page, before)
    for _ in range(4):
        if p.state() != 'Playing':
            p.press('Enter')
    p.is_state('Playing')
    p.wait()
    p.ask('{ model.player.damage = () => {}; controller.pause(); }')
    p.wait()
    toggle(True)
    p.is_state('Playing paused')
    toggle(False)
    p.is_state('Playing paused')
    p.ask('{ controller.core.settings.kbdFire = "Space"; }')

    # a field of a form keeps its keys
    p.tab.evaluate("""() => { const form = document.getElementById('name'); form.hidden = false;
        form.querySelector('input').focus(); }""")
    taken = p.tab.evaluate("""() => !document.querySelector('#name input').dispatchEvent(new KeyboardEvent('keydown',
        { code: 'Enter', key: 'Enter', altKey: true, bubbles: true, cancelable: true }))""")
    assert not taken, 'Alt+Enter was taken from the name field'
    p.wait(300)
    p.expect(is_full, False)


def is_help(p, wanted):
    p.wait()
    assert p.tab.locator('#help').is_visible() is wanted, f'{p.prefix}: the help is {"not " if wanted else ""}open in {p.state()}'


def help_box(p):
    """? with the mouse and the keys: it pauses a game, and nothing that is done in it or to close it reaches the game."""
    button = p.tab.locator('#help-button')

    def outside():
        a, b = button.bounding_box(), p.tab.locator('#stage').bounding_box()
        return a['x'] + a['width'] <= b['x'] or a['x'] >= b['x'] + b['width'] or a['y'] + a['height'] <= b['y']

    assert button.is_visible() and outside(), 'the ? is on the picture'
    p.shot('button')
    button.click()      # in the splash, which it does not skip
    is_help(p, True)
    p.tab.keyboard.press('Escape')
    is_help(p, False)
    p.expect('controller.menu.time', 0)
    p.press('Escape')
    p.expect('controller.menu.main', -1)
    for opener in ('button', '?'):
        for closer in ('Escape', 'Enter', 'Space', '?', 'Close', 'beside'):
            button.click() if opener == 'button' else p.press('?')
            is_help(p, True)
            p.press('ArrowDown')
            if closer == 'Close':
                p.tab.locator('#help form button').click()
            elif closer == 'beside':
                p.tab.mouse.click(5, 450)
            else:
                p.press(closer)
            is_help(p, False)
            p.expect('[controller.menu.main, controller.menu.hot].join()', '-1,1')
            p.expect('[...input.keys.values()].some(key => key.isDown)', False)
            assert p.tab.evaluate('document.activeElement === document.body'), 'the focus stayed on the button'
    # a click inside does not close it, nor one that begins there and ends beside it
    p.press('?')
    p.tab.locator('#help h2').click()
    is_help(p, True)
    p.tab.locator('#help h2').hover()
    p.tab.mouse.down()
    p.tab.mouse.move(5, 450)
    p.tab.mouse.up()
    is_help(p, True)
    assert p.tab.locator('#help dt', has_text='Alt+Enter').is_visible()
    assert p.tab.locator('#help dt', has_text='LB').count() == 1     # names also without a gamepad
    assert p.tab.locator('#help h3').first.inner_text() == 'Mouse'
    p.shot('menu')
    p.press('Escape')

    # the game: paused, and what was held is let go
    p.ask('{ model.startGame(0, 1); model.nextLevel(); controller.briefingButton.reset(); }')
    for _ in range(4):
        if p.state() != 'Playing':
            p.press('Space')
    p.is_state('Playing')
    p.wait()
    p.tab.keyboard.down('ArrowLeft')
    p.tab.keyboard.down('Space')
    p.wait()
    p.press('?')
    is_help(p, True)
    p.is_state('Playing paused')
    p.expect('[input.isFiring(), input.isDown("ArrowLeft")].join()', 'false,false')
    p.tab.keyboard.up('ArrowLeft')
    p.tab.keyboard.up('Space')
    p.shot('paused')
    p.press('m')
    p.expect('audio.isMuted', False)
    p.press('Escape')
    is_help(p, False)
    p.is_state('Playing paused')    # Esc closed the box, and did not go on
    p.press('Escape')
    p.is_state('Playing')

    # the gamepad is not read under it
    p.tab.evaluate("""() => { globalThis.pad = { connected: true, index: 0, id: 'Test pad', mapping: 'standard', axes: [0, 0, 0, 0],
            buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
        navigator.getGamepads = () => [pad]; }""")
    p.wait()
    p.press('?')
    p.tab.evaluate('pad.buttons[9].pressed = true')
    p.wait()
    p.is_state('Playing paused')
    p.press('Escape')
    p.wait()
    p.is_state('Playing paused')    # held since under the box
    p.tab.evaluate('pad.buttons[9].pressed = false')
    p.wait()
    # what is held when the box closes presses nothing, on the gamepad or with a mouse dragged out of it
    p.press('?')
    p.tab.evaluate('pad.buttons[4].pressed = pad.buttons[13].pressed = true')
    p.wait()
    p.press('Escape')
    p.wait()
    p.expect('[input.isFiring(), input.isConfirming(), controller.menu.hot, input.pad !== null].join()', 'false,false,1,true')
    p.tab.evaluate('pad.buttons[4].pressed = pad.buttons[13].pressed = false')
    p.wait()
    p.is_state('Playing paused')
    p.press('?')
    p.tab.locator('#help h2').hover()
    p.tab.mouse.down()
    p.tab.keyboard.press('Escape')
    p.wait()
    p.tab.mouse.move(*p.at(400, 162))
    p.wait()
    p.tab.mouse.up()
    p.wait()
    p.is_state('Playing paused')
    button.hover()
    p.tab.mouse.down()
    p.tab.mouse.move(*p.at(400, 162))
    p.wait()
    p.tab.mouse.up()
    p.wait()
    p.is_state('Playing paused')
    # ? held down does not close what it opened
    p.tab.keyboard.down('?')
    p.tab.keyboard.down('?')
    p.wait()
    p.tab.keyboard.up('?')
    is_help(p, True)
    p.press('Escape')

    # the controls as they are set; a control that is set to ? goes first
    p.ask('{ controller.core.settings.kbdFire = "KeyJ"; }')
    p.press('?')
    assert p.tab.locator('#help dt', has_text='J').count() == 1
    p.press('Escape')
    p.ask('{ Object.assign(controller.core.settings, { kbdFire: "Slash" }); }')
    p.press('?')
    is_help(p, False)
    p.is_state('Playing')   # it is the fire button there, which chooses Continue
    p.ask('{ controller.core.settings.kbdFire = "Space"; }')

    # in a name ? is not for the help
    p.die()
    p.is_state('WaitingForName')
    p.wait()
    p.press('?')
    is_help(p, False)
    p.ask('{ input.usesTouch = true; }')    # the field of a phone
    p.tab.locator('#name input').wait_for()
    p.tab.keyboard.type('a?b')
    is_help(p, False)
    assert p.tab.locator('#name input').input_value() == 'a?b'
    button.click()
    is_help(p, True)
    p.tab.keyboard.press('Escape')
    is_help(p, False)
    p.tab.keyboard.type('c')    # the field has the focus again
    assert p.tab.locator('#name input').input_value() == 'a?bc'


def help_touch(p):
    """? with a finger, on a screen upright: below the picture's row, and the box fits."""
    button, size = p.tab.locator('#help-button'), p.tab.viewport_size
    a, b = button.bounding_box(), p.tab.locator('#stage').bounding_box()
    assert a['y'] + a['height'] <= b['y'] or a['x'] >= b['x'] + b['width'], f'the ? is on the picture: {a} {b}'
    assert a['width'] >= 40 and a['height'] >= 40, a
    p.shot('button')
    p.tap(400, 300)
    p.tap(400, 162); p.tap(400, 432); p.tap(155, 282)
    p.tap(400, 300); p.tap(400, 300); p.tap(400, 300)
    p.is_state('Playing')
    p.wait()
    p.shot('playing')
    button.tap()
    is_help(p, True)
    p.is_state('Playing paused')
    box = p.tab.locator('#help').bounding_box()
    assert box['x'] >= 0 and box['y'] >= 0 and box['x'] + box['width'] <= size['width'] and box['y'] + box['height'] <= size['height'], box
    p.shot('open')
    assert p.tab.locator('#help h3').first.inner_text() == 'Touch'
    p.tab.locator('#help form button').scroll_into_view_if_needed()
    p.tab.locator('#help form button').tap()
    is_help(p, False)
    p.is_state('Playing paused')
    p.expect('input.touches.size', 0)
    button.tap()
    is_help(p, True)
    p.tab.touchscreen.tap(4, size['height'] - 4)    # beside it
    is_help(p, False)
    p.is_state('Playing paused')
    p.tap(400, 162)
    p.is_state('Playing')
    # a second finger on it while one steers, which gives no click; Chrome's protocol cannot lift one finger of two
    p.wait()
    box = button.bounding_box()
    p.tab.evaluate("""([clientX, clientY]) => document.getElementById('help-button').dispatchEvent(new PointerEvent(
        'pointerup', { pointerType: 'touch', pointerId: 7, isPrimary: false, clientX, clientY, bubbles: true }))""",
        [box['x'] + box['width'] / 2, box['y'] + box['height'] / 2])
    is_help(p, True)
    p.is_state('Playing paused')


def save_box(p):
    """Progress & scores in the help box: out as a file and a text, in again, and what is wrong changes nothing."""
    tab, size, is_touch = p.tab, p.tab.viewport_size, p.prefix != 'save'
    button, box, field = tab.locator('#help-button'), tab.locator('#save'), tab.locator('#save textarea')
    status = tab.locator('#save .save-status')
    press = (lambda at: at.tap()) if is_touch else (lambda at: at.click())
    kept = lambda: tab.evaluate('JSON.parse(localStorage.twtpb ?? "{}")')

    def open_box(by_key=False):
        p.press('?') if by_key else press(button)
        is_help(p, True)
        assert not field.is_visible(), 'it is not closed at first'
        press(box.locator('summary'))
        field.wait_for()

    def close():
        press(tab.locator('#help form button'))
        is_help(p, False)

    def load(text):
        field.fill(text if isinstance(text, str) else json.dumps(text))
        press(box.locator('.save-load'))
        p.wait()
        return status.inner_text()

    # in the splash already; a browser where nothing was saved gives the defaults
    p.wait()
    open_box()
    with tab.expect_download() as download:
        press(box.locator('.save-export'))
    assert download.value.suggested_filename == 'twtpb-save.json'
    first = json.loads(Path(download.value.path()).read_text('utf-8'))
    assert list(first) == ['version', 'unlockedLevels', 'settings', 'scores'], first
    assert (first['version'], first['unlockedLevels'], first['scores'], first['settings']['kbdFire']) == (1, 0, [], 'Space'), first
    for part in ('summary', 'textarea', '.save-load', '.save-import', '.save-export', '.save-copy'):
        at = box.locator(part)
        at.scroll_into_view_if_needed()
        a, b = at.bounding_box(), tab.locator('#help').bounding_box()
        assert a['x'] >= b['x'] and a['x'] + a['width'] <= b['x'] + b['width'], f'{part} is outside: {a} {b}'
        assert b['y'] >= 0 and b['y'] + b['height'] <= size['height'], b
    assert tab.evaluate("(({ scrollWidth, clientWidth }) => scrollWidth <= clientWidth)(document.querySelector('#help .box'))")
    p.shot('open')

    # from a file: seen in the game at once, kept, and only what the game knows
    save = {'version': 1, 'unlockedLevels': 5, 'extra': 1, 'scores': [{'name': 'Low', 'score': 100}, {'name': '<b>To p!</b>', 'score': 9000, 'x': 1}],
            'settings': {'musicVolume': 0.25, 'soundVolume': 7, 'kbdFire': 'KeyJ', 'kbdUp': 'Escape', 'kbdNext': 'F8', 'kbdPrev': 'Mouse9', 'kbdDown': 'Bogus', 'kbdAbility': 'Mouse2', 'padFire': 'x', 'levelOfDetail': 1.5, 'evil': 1}}
    box.locator('input[type=file]').set_input_files({'name': 'a.json', 'mimeType': 'application/json', 'buffer': json.dumps(save).encode()})
    p.until(lambda: status.inner_text() == 'Loaded: 6 levels unlocked, 2 scores.', 'the file was not read')
    p.shot('loaded')
    settings = {**first['settings'], 'musicVolume': 0.25, 'soundVolume': 1, 'kbdFire': 'KeyJ', 'kbdAbility': 'Mouse2'}
    scores = [{'name': 'bTopb', 'score': 9000}, {'name': 'Low', 'score': 100}]
    good = {'unlockedLevels': 5, 'settings': settings, 'scores': scores}
    assert kept() == good, kept()
    assert tab.locator('#help dt', has_text='J').count() == 1, 'the controls of the box are the old ones'
    p.expect('[model.unlockedLevels, audio.settings.musicVolume, input.settings.kbdFire, controller.core.scores.list[0].name].join()', '5,0.25,KeyJ,bTopb')

    # what is wrong is told, and changes nothing
    ok = {**good, 'version': 1}
    for text, why in (('{', 'not valid JSON'), ('', 'Paste a save'), ('null', 'not a T.W.T.P.B. save'), ([], 'not a T.W.T.P.B. save'), ({}, 'not a T.W.T.P.B. save'),
                      ({**ok, 'version': 2}, 'version'), ({**ok, 'unlockedLevels': '9'}, 'unlocked levels'), ({**ok, 'settings': []}, 'settings'),
                      ({**ok, 'scores': {}}, 'scores'), ({**ok, 'scores': [None]}, 'Score 1'), ({**ok, 'scores': [*scores, {'name': 'A', 'score': 1.5}]}, 'Score 3'),
                      ({**ok, 'scores': [{'name': '?', 'score': 5}]}, 'Score 1'), ({**ok, 'scores': [{'name': 'A', 'score': 0}]}, 'Score 1')):
        said = load(text)
        assert why in said and 'error' in status.get_attribute('class'), f'{text!r}: {said}'
        assert kept() == good, f'{text!r} changed what is kept'
    p.expect('model.unlockedLevels', 5)
    p.shot('error')

    # what is typed in the box is text, and nothing of it reaches the game
    field.fill('')
    field.focus()
    tab.keyboard.type('m? jz')
    p.press('Enter')
    p.press('ArrowDown')
    assert field.input_value() == 'm? jz\n', field.input_value()
    is_help(p, True)
    p.expect('[audio.isMuted, input.typed, [...input.keys.values()].some(key => key.isDown || key.isHeld)].join()', 'false,,false')
    p.expect('[controller.menu.main, controller.menu.hot].join()', '-1,1')

    # the keyboard of a phone: the box is above it
    if is_touch:
        see = lambda height: tab.evaluate("""height => { Object.defineProperty(visualViewport, 'height', { value: height, configurable: true });
            visualViewport.dispatchEvent(new Event('resize')); }""", height)
        see(round(size['height'] * 0.5))
        p.wait()
        b = tab.locator('#help').bounding_box()
        assert b['y'] >= 0 and b['y'] + b['height'] <= size['height'] * 0.5 + 1, f'behind the keyboard: {b}'
        a = field.bounding_box()
        assert a['y'] >= b['y'] and a['y'] + a['height'] <= b['y'] + b['height'], f'the text is not seen: {a} {b}'
        p.shot('keyboard')
        see(size['height'])
        p.wait()
    close()
    p.press('Escape')

    # the menus show it, also when the gate that was chosen is locked by what is loaded
    (p.tap if is_touch else p.click)(400, 207)
    p.shot('highscores')
    p.press('Escape')
    p.tap(400, 162) if is_touch else p.click(400, 162)
    p.tap(400, 432) if is_touch else p.click(400, 432)
    p.expect('controller.menu.main', 0)
    p.shot('gates')
    p.ask('{ controller.menu.hot = 5; }')
    open_box()
    assert load({**ok, 'unlockedLevels': 1, 'scores': []}) == 'Loaded: 2 levels unlocked, 0 scores.'
    close()
    p.expect('[model.unlockedLevels, controller.menu.hot].join()', '1,0')
    # more than there are: the last gate, and the best hundred
    open_box()
    assert load({**ok, 'unlockedLevels': 99, 'scores': [{'name': f'N{i}', 'score': i + 1} for i in range(130)]}) == 'Loaded: 10 levels unlocked, 100 scores.'
    p.expect('[model.unlockedLevels, controller.core.scores.list.length, controller.core.scores.list[0].score, controller.core.scores.list[99].score].join()', '9,100,130,31')

    # a file that is slow to read does not come after what was loaded since, nor when the box is closed
    slow = json.dumps({**ok, 'unlockedLevels': 2, 'scores': []}).encode()
    for after in ('load', 'large', 'close', 'just closed'):
        # it is being read until finishReading() is called, which tells when the game has got it
        tab.evaluate("""() => { const real = Blob.prototype.text;
            globalThis.isReading = false;
            Blob.prototype.text = async function () {
                Blob.prototype.text = real;
                const text = await real.call(this);
                return new Promise(resolve => {
                    globalThis.finishReading = async () => { resolve(text); await new Promise(done => setTimeout(done)); };
                    globalThis.isReading = true;
                });
            }; }""")
        box.locator('input[type=file]').set_input_files({'name': 'slow.json', 'mimeType': 'application/json', 'buffer': slow})
        tab.wait_for_function('isReading')
        if after == 'close':
            close()
            open_box()                      # and the old one does not come into it now
        elif after == 'just closed':        # the box is told of it only a little later
            tab.evaluate("() => { document.getElementById('help').close(); return finishReading(); }")
        elif after == 'large':
            box.locator('input[type=file]').set_input_files({'name': 'large.json', 'mimeType': 'application/json', 'buffer': b' ' * 1000001})
            p.until(lambda: 'too large' in status.inner_text(), 'nothing is said of the large file')
        else:
            assert load({**ok, 'unlockedLevels': 7}) == 'Loaded: 8 levels unlocked, 2 scores.'
        tab.evaluate('finishReading()')
        p.wait()
        p.expect('model.unlockedLevels', 7)
        if after == 'just closed':
            open_box()
    load({**ok, 'unlockedLevels': 9, 'scores': [{'name': f'N{i}', 'score': i + 1} for i in range(130)]})

    # every key that the menu can bind is one that a save can have
    keys = ['MediaPlayPause', 'AudioVolumeDown', 'NumpadParenLeft', 'IntlBackslash', 'LaunchApp1', 'Digit7', 'Mouse4']
    got = tab.evaluate("""async keys => { const { parseImport } = await import('./js/store.js');
        return keys.map(kbdFire => parseImport(JSON.stringify({ version: 1, unlockedLevels: 0, settings: { kbdFire }, scores: [] })).data.settings.kbdFire); }""", keys)
    assert got == keys, got

    # Copy gives the same as Load takes; without the clipboard the text is in the box
    if not is_touch:
        press(box.locator('.save-copy'))
        p.until(lambda: status.inner_text() == 'Copied.', 'nothing was copied')
        copied = tab.evaluate('navigator.clipboard.readText()')
        assert load(ok).startswith('Loaded') and kept() == good
        assert load(copied) == 'Loaded: 10 levels unlocked, 100 scores.' and kept()['scores'][0] == {'name': 'N129', 'score': 130}
    tab.evaluate("() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); }")
    press(box.locator('.save-copy'))
    p.wait()
    assert json.loads(field.input_value()) == {'version': 1, **kept()}
    close()

    # a new score comes after what was loaded, and all is there on the next visit
    open_box()
    load(ok)
    close()
    p.ask("{ controller.core.scores.addScore('Mid', 500); }")
    tab.reload()
    wait_for_game(tab)
    p.expect("[model.unlockedLevels, audio.settings.musicVolume, controller.core.scores.list.map(s => s.name).join('-')].join()", '5,0.25,bTopb-Mid-Low')

    # in a paused game it stays paused, and goes on
    p.press('Escape')
    p.ask('{ model.startGame(0, 1); model.nextLevel(); controller.briefingButton.reset(); }')
    for _ in range(4):
        if p.state() != 'Playing':
            p.press('KeyJ')
    p.is_state('Playing')
    open_box(by_key=True)    # the mouse is locked
    load({**ok, 'unlockedLevels': 3})
    close()
    p.is_state('Playing paused')
    p.expect('[model.unlockedLevels, model.levelIx].join()', '3,0')
    p.press('Escape')
    p.is_state('Playing')


def save_name(p):
    """What is loaded while the name is asked for may leave no place for the score: the box still has the mouse."""
    p.press('Escape')
    lose(p)
    p.tab.locator('#help-button').click()
    p.tab.locator('#save summary').click()
    p.tab.locator('#save textarea').fill(json.dumps({'version': 1, 'unlockedLevels': 0, 'settings': {}, 'scores': [{'name': 'A', 'score': 99999}] * 100}))
    p.tab.locator('#save .save-load').click()
    p.wait(300)
    p.is_state('GameOver')
    assert not p.tab.evaluate('Boolean(document.pointerLockElement)'), 'the game took the mouse from the box'
    p.tab.locator('#help form button').click()
    is_help(p, False)
    p.is_state('GameOver')
    p.click(400, 300)
    p.is_state('Starting')


def save_loading(p):
    """A save that is loaded before the game is there is in it when it comes."""
    p.tab.wait_for_function("document.getElementById('message').textContent.length > 3")
    p.tab.locator('#help-button').click()
    p.tab.locator('#save summary').click()
    p.tab.locator('#save textarea').fill(json.dumps({'version': 1, 'unlockedLevels': 4, 'settings': {'soundVolume': 0.5}, 'scores': [{'name': 'Early', 'score': 7}]}))
    p.tab.locator('#save .save-load').click()
    assert p.tab.locator('#save .save-status').inner_text() == 'Loaded: 5 levels unlocked, 1 score.'
    assert not p.tab.evaluate('Boolean(globalThis.twtpb)'), 'the game was there already'
    p.tab.keyboard.press('Escape')
    p.tab.held[0].continue_()
    wait_for_game(p.tab)
    p.expect('[model.unlockedLevels, audio.settings.soundVolume, controller.core.scores.list[0].name].join()', '4,0.5,Early')


def corner(p):
    """The buttons for sound and fullscreen beside the ?: they show how it is, and press nothing in the game."""
    is_touch = p.tab.evaluate("matchMedia('(pointer: coarse)').matches")
    names = ('help', 'mute', 'full')
    ids = {name: p.tab.locator(f'#{name}-button') for name in names}
    press = (lambda name: ids[name].tap()) if is_touch else (lambda name: ids[name].click())

    def is_clear():
        b = p.tab.locator('#stage').bounding_box()
        boxes = [ids[name].bounding_box() for name in names]
        for a in boxes:
            assert a['width'] == a['height'] == 40, a
            assert a['x'] + a['width'] <= b['x'] or a['x'] >= b['x'] + b['width'] or a['y'] + a['height'] <= b['y'], f'on the picture: {a} {b}'
        assert len({(a['x'], a['y']) for a in boxes}) == 3, boxes

    def shows(name, wanted):
        if name == 'full':
            p.until(lambda: p.ask('Boolean(document.fullscreenElement)') == wanted, f'fullscreen is not {wanted}')
        p.wait()
        assert ids[name].get_attribute('aria-pressed') == str(wanted).lower(), f'{name} is not shown as {wanted} in {p.state()}'
        assert ids[name].locator('.on').is_visible() is wanted and ids[name].locator('.off').is_visible() is not wanted
        if name == 'mute':
            p.expect('audio.isMuted', wanted)
            assert ids[name].get_attribute('title') == ('Unmute sound (M)' if wanted else 'Mute sound (M)')
        else:
            p.expect('Boolean(document.fullscreenElement)', wanted)

    def nothing_pressed():
        p.expect('[...input.keys.values()].some(key => key.isDown || key.isHeld) || input.touches.size > 0', False)
        assert p.tab.evaluate('document.activeElement === document.body'), 'the focus stayed on the button'

    def try_all():
        for name in ('mute', 'full'):
            for wanted in (True, False):
                press(name)
                shows(name, wanted)
                nothing_pressed()
                is_clear()

    p.tab.locator('#mute-button').wait_for()
    is_clear()
    try_all()                           # in the splash, which it does not skip
    p.expect('controller.menu.time', 0)
    p.tap(400, 300) if is_touch else p.press('Escape')      # without a finger the game would lock the mouse later
    p.shot('menu')
    before = p.ask('[controller.menu.main, controller.menu.hot].join()')
    try_all()
    p.expect('[controller.menu.main, controller.menu.hot].join()', before)
    p.press('m')
    shows('mute', True)
    p.shot('muted')
    press('mute')
    shows('mute', False)
    for wanted in (True, False):
        p.tab.keyboard.press('Alt+Enter')
        p.wait(400)
        shows('full', wanted)
    # Options turns it on again, and then the button says so
    press('mute')
    p.ask('audio.setMuted(false)')
    shows('mute', False)
    # a control that is set to M is not the sound's
    p.ask('{ controller.core.settings.kbdSetMissiles = "KeyM"; }')
    p.wait()
    assert ids['mute'].get_attribute('title') == 'Mute sound'
    p.ask('{ controller.core.settings.kbdSetMissiles = "KeyV"; }')

    p.ask('{ model.startGame(0, 1); model.nextLevel(); controller.briefingButton.reset(); }')
    for _ in range(4):
        if p.state() != 'Playing':
            p.tap(400, 300) if is_touch else p.press('Space')
    p.is_state('Playing')
    p.ask('{ model.player.damage = () => {}; globalThis.fired = 0; const isFiring = input.isFiring.bind(input); input.isFiring = () => { const is = isFiring(); fired += is; return is; }; }')
    p.wait()
    is_clear()
    p.shot('playing')
    p.tab.evaluate("fired = 0")
    if is_touch:
        try_all()
        p.is_state('Playing')
    else:
        # the mouse is locked while it plays; without that it can reach them
        p.tab.evaluate("document.getElementById('surface').requestPointerLock = undefined; document.exitPointerLock()")
        p.wait(300)
        if p.state() == 'Playing paused':
            p.press('Escape')
        p.is_state('Playing')
        p.tab.evaluate("fired = 0")
        press('mute')
        shows('mute', True)
        nothing_pressed()
        ids['mute'].hover()             # dragged out of it into the picture
        p.tab.mouse.down()
        p.tab.mouse.move(*p.at(400, 300))
        p.wait()
        p.tab.mouse.up()
        shows('mute', True)
        press('mute')
        p.is_state('Playing')
    p.expect('fired', 0)
    if not is_touch:                    # one of two held buttons is let go over it
        p.tab.mouse.move(*p.at(400, 300))
        p.tab.mouse.down()
        p.tab.mouse.down(button='right')
        ids['mute'].hover()
        p.wait()
        p.expect('[input.isDown("Mouse0"), input.isDown("Mouse2")].join()', 'true,true')
        p.tab.mouse.up()
        p.wait()
        p.expect('[input.isDown("Mouse0"), input.isDown("Mouse2")].join()', 'false,true')
        p.tab.mouse.move(*p.at(400, 300))
        p.tab.mouse.up(button='right')
        p.wait()
        nothing_pressed()
    p.press('Space')                    # which does not press the button again
    shows('mute', False)
    assert p.ask('fired') > 0
    if is_touch:
        # a second finger, which gives no click; if a browser gives one after all it is the same press
        box = ids['mute'].bounding_box()
        p.tab.evaluate("""([clientX, clientY]) => {
            const button = document.getElementById('mute-button');
            button.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', pointerId: 7, isPrimary: false, clientX, clientY, bubbles: true }));
            button.click(); }""", [box['x'] + 20, box['y'] + 20])
        shows('mute', True)
        p.tab.evaluate("""([clientX, clientY]) => {
            const button = document.getElementById('mute-button');
            button.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', pointerId: 7, isPrimary: false, clientX, clientY, bubbles: true }));
            button.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', pointerId: 8, isPrimary: true, clientX, clientY, bubbles: true }));
            button.click(); }""", [box['x'] + 20, box['y'] + 20])
        shows('mute', True)             # off and on again: a new press counts at once
        # the picture changes its size under the finger that steers: the ship stays, and then follows it again
        moved = p.tab.evaluate("""() => {
            const { input } = twtpb, surface = document.getElementById('surface'), stage = document.getElementById('stage');
            const send = (kind, clientX) => surface.dispatchEvent(new PointerEvent(kind,
                { pointerType: 'touch', pointerId: 9, isPrimary: true, clientX, clientY: 200, bubbles: true }));
            send('pointerdown', 200);
            const width = stage.style.width;
            dispatchEvent(new Event('resize'));
            stage.style.width = '200px';
            send('pointermove', 200);
            const first = input.moved.x;
            send('pointermove', 210);
            const then = input.moved.x;
            send('pointerup', 210);
            stage.style.width = width;
            return [first, then > 0]; }""")
        assert moved == [0, True], moved


def corner_covering(p):
    """No sound or fullscreen button on the picture, in the menu either, nor on the name field."""
    buttons = [p.tab.locator('#mute-button'), p.tab.locator('#full-button')]
    p.press('Escape')
    for button in buttons:
        assert button.is_hidden(), 'it is on the picture'
    p.tab.set_viewport_size({'width': 1000, 'height': 600})
    p.wait()
    for button in buttons:
        assert button.is_visible()
    p.ask('{ controller.core.nameField.hide = () => {}; }')     # which the menu calls in every frame
    p.tab.evaluate("Object.assign(document.getElementById('name').style, { top: '100px' }); document.getElementById('name').hidden = false")
    p.wait()
    assert buttons[0].is_hidden(), 'it is on the name field'


def corner_loading(p):
    """While loading there is only the ?; nor is there a button for a fullscreen that cannot be."""
    p.tab.wait_for_function("document.getElementById('message').textContent.length > 3")
    assert p.tab.locator('#mute-button').is_hidden() and p.tab.locator('#full-button').is_hidden()
    p.tab.held[0].continue_()
    wait_for_game(p.tab)
    assert p.tab.locator('#mute-button').is_visible() and p.tab.locator('#full-button').is_hidden()


def hold_levels_without_fullscreen(tab):
    tab.add_init_script("Object.defineProperty(Document.prototype, 'fullscreenEnabled', { value: false }); "
                        "Object.defineProperty(Document.prototype, 'webkitFullscreenEnabled', { value: false })")
    hold_levels(tab)


def help_covering(p):
    """Where the picture fills the window the ? lies on it, and is gone while playing."""
    button = p.tab.locator('#help-button')
    p.press('Escape')
    assert button.is_visible()
    p.click(400, 162); p.click(400, 432); p.click(155, 282)
    p.click(400, 300); p.click(400, 300); p.click(400, 300)
    p.is_state('Playing')
    p.wait()
    assert button.is_hidden(), 'the ? is on the game'
    p.press('Escape')
    p.wait()
    assert button.is_visible()


def touch(p):
    p.tap(400, 300)
    p.shot('menu')
    p.tap(400, 162)
    p.tap(400, 432)
    p.tap(155, 282)
    p.is_state('WaitingForNextLevel')
    p.wait(800)
    p.shot('briefing')
    p.tap(400, 300); p.tap(400, 300); p.tap(400, 300)
    p.is_state('Playing')
    p.ask('{ model.player.damage = () => true; }')      # a ship that was just lost takes no ability
    p.shot('playing')
    cdp = p.tab.context.new_cdp_session(p.tab)
    x, y = p.at(400, 580)	# also below the picture
    before = p.ask('model.player.pos.y')
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    for i in range(1, 6):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y - i * 15}]})
        p.wait(30)
    p.wait(300)
    assert p.ask('model.player.pos.y') < before - 50, 'the finger did not move the ship'
    assert p.ask('model.playerBullets.some(b => b.isAlive())'), 'no shots'
    # a second finger uses the ability, and the first can be lifted and put back
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})

    def finger(kind, ix, dx=0):     # Chrome's protocol cannot lift one finger of two
        p.tab.evaluate('''([kind, pointerId, clientX, clientY]) => document.getElementById('surface').dispatchEvent(
            new PointerEvent(kind, { pointerType: 'touch', pointerId, clientX, clientY, bubbles: true }))''', [f'pointer{kind}', ix, x + dx, y])
        p.wait()

    finger('down', 11)
    finger('down', 12, 60)
    p.expect('[input.isFiring(), input.isUsingAbility()].join()', 'true,true')
    finger('up', 11)
    p.expect('[input.isFiring(), input.isUsingAbility()].join()', 'false,true')
    finger('down', 13)
    before = p.ask('model.player.pos.x')
    finger('move', 13, 50)
    p.expect('[input.isFiring(), input.isUsingAbility()].join()', 'true,true')
    assert p.ask('model.player.pos.x') > before + 50, 'the finger that came back does not steer'
    # two fingers on the ability: it goes on until both are lifted
    finger('down', 14, 90)
    finger('up', 12)
    p.expect('[input.isFiring(), input.isUsingAbility()].join()', 'true,true')
    finger('up', 14)
    p.expect('[input.isFiring(), input.isUsingAbility()].join()', 'true,false')
    finger('up', 13)
    p.expect('[input.isFiring(), input.isUsingAbility()].join()', 'false,false')
    # a mouse that moves, or a button of it that is let go, does not take what the fingers hold
    finger('down', 21)
    finger('down', 22, 60)
    p.tab.mouse.move(100, 300)
    p.tab.mouse.move(120, 310)
    p.wait()
    p.expect('[input.isFiring(), input.isUsingAbility()].join()', 'true,true')
    for kind in ('up', 'cancel'):
        p.tab.evaluate('''kind => document.getElementById('surface').dispatchEvent(
            new PointerEvent(kind, { pointerType: 'mouse', pointerId: 1, button: 0, buttons: 0, bubbles: true }))''', f'pointer{kind}')
        p.wait()
        p.expect('[input.isFiring(), input.isUsingAbility()].join()', 'true,true')
    finger('up', 22)
    p.expect('[input.isFiring(), input.isUsingAbility()].join()', 'true,false')
    finger('up', 21)
    p.expect('[input.isFiring(), input.isUsingAbility()].join()', 'false,false')
    # nor the fingers what the mouse holds
    def mouse_event(kind, button, buttons):
        p.tab.evaluate('''([kind, button, buttons]) => document.getElementById('surface').dispatchEvent(
            new PointerEvent(kind, { pointerType: 'mouse', pointerId: 1, button, buttons, bubbles: true }))''', [kind, button, buttons])
        p.wait()

    mouse_event('pointerdown', 0, 1)
    finger('down', 23)
    finger('up', 23)
    p.expect('[input.isFiring(), input.isUsingAbility()].join()', 'true,false')
    mouse_event('pointerup', 0, 0)
    p.expect('[input.isFiring(), input.isUsingAbility()].join()', 'false,false')
    # a finger lifted beside the buttons of the menu presses none, wherever the mouse has gone
    p.press('Escape')
    p.is_state('Playing paused')
    finger('down', 24)
    p.tab.mouse.move(*p.at(400, 162))
    p.wait()
    finger('up', 24)
    p.is_state('Playing paused')
    p.press('Escape')
    p.is_state('Playing')
    # a finger that has been there since before a pause does not hold the ability for another
    finger('down', 15)
    finger('down', 16, 60)
    p.press('Escape')
    p.is_state('Playing paused')
    finger('up', 15)
    p.press('Escape')
    p.is_state('Playing')
    finger('down', 17)
    finger('down', 18, 90)
    p.expect('[input.isFiring(), input.isUsingAbility()].join()', 'true,true')
    finger('up', 18)
    p.expect('[input.isFiring(), input.isUsingAbility()].join()', 'true,false')
    finger('up', 16)
    finger('up', 17)
    p.shot('moved')
    p.ask('{ model.levelIx = 5; }')     # where all abilities can be used
    for ability in (3, 4, 1):
        x, y = p.ask(f'controller.constructor.iconPlace({ability})')
        p.tap(x, y)
        p.expect('model.player.ability', ability)
    p.ask('{ model.levelIx = 0; }')
    p.tap(766, 60)
    p.is_state('Playing paused')
    p.tap(400, 162)
    p.is_state('Playing')
    p.die()
    p.is_state('WaitingForName')
    p.wait()
    p.tab.locator('#name input').fill('Finger')
    p.shot('name')
    p.tab.locator('#name button', has_text='OK').tap()
    p.wait()
    p.is_state('Starting')
    assert p.tab.evaluate('JSON.parse(localStorage.twtpb).scores[0].name') == 'Finger'


def pad(p):
    p.tab.evaluate('''() => {
        globalThis.pad = { connected: true, index: 0, id: 'Test pad', mapping: 'standard', axes: [0, 0, 0, 0],
            buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
        navigator.getGamepads = () => [pad];
    }''')

    def push(ix, ms=60):    # a gamepad is only read once a frame, so count frames and not only time
        for is_down in ('true', 'false'):
            p.tab.evaluate('''async () => { pad.buttons[%d].pressed = %s;
                for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame); }''' % (ix, is_down))
            p.wait(ms)

    push(0)     # past the splash
    p.shot('menu')
    push(13); push(13); push(0)     # options
    push(13); push(13); push(0)     # controls
    push(13); push(13); push(0)     # gamepad
    p.shot('settings')
    push(13); push(0)               # fire
    p.shot('waiting')
    push(7)
    p.expect('controller.core.settings.padFire', 7)
    for _ in range(4):
        p.press('Escape')
    push(12); push(12)
    push(0); push(15); push(0); push(0)
    p.is_state('WaitingForNextLevel')
    push(7); push(7); push(7)
    p.is_state('Playing')
    p.tab.evaluate('pad.axes[0] = -1')
    speed = p.speed()
    p.tab.evaluate('pad.axes[0] = 0')
    assert -340 < speed < -300, f'the stick moved the ship {speed} a second'
    p.tab.evaluate('pad.buttons[7].pressed = true')     # pause works while firing
    p.wait(300)
    assert p.ask('model.playerBullets.some(b => b.isAlive())'), 'no shots'
    push(9)
    p.is_state('Playing paused')
    p.tab.evaluate('pad.buttons[7].pressed = false')
    p.wait()
    push(0)
    p.is_state('Playing')
    # a button that was held while another window was in front does not end the pause
    push(9)
    p.tab.evaluate('() => { document.hasFocus = () => false; pad.buttons[7].pressed = true; }')
    p.wait()
    p.tab.evaluate('() => { delete document.hasFocus; }')
    p.wait()
    p.is_state('Playing paused')
    p.tab.evaluate('pad.buttons[7].pressed = false')
    p.wait()
    push(0)
    p.is_state('Playing')
    # Start ends the pause too, whatever button of the menu is chosen, and one press does one thing
    push(9)
    p.is_state('Playing paused')
    push(13)
    push(9)
    p.is_state('Playing')
    p.expect('controller.menu.main', -1)
    # but not from a page further in
    push(9)
    push(13); push(13); push(13); push(0)       # credits
    p.expect('controller.menu.main', 4)
    push(9)
    p.is_state('Playing paused')
    p.wait(300)
    p.expect('controller.menu.main', -1)        # any button leaves the credits
    push(9)
    p.is_state('Playing')
    push(9)
    push(13); push(13); push(0)     # options
    p.expect('controller.menu.main', 3)
    push(9)
    p.is_state('Playing paused')
    while p.ask('controller.menu.main') != -1:
        p.press('Escape')
    push(9)
    p.is_state('Playing')
    # the gamepad goes away in the middle of a level, with a button held
    p.tab.evaluate('pad.buttons[7].pressed = true')
    p.wait()
    p.is_state('Playing')
    p.tab.evaluate('navigator.getGamepads = () => [null]')
    p.wait()
    p.is_state('Playing paused')
    p.expect('input.padButton', -1)
    p.shot('unplugged')
    # what is held when it comes back does not end the pause, nor does Start until it is pressed again
    p.tab.evaluate('() => { pad.buttons[9].pressed = true; navigator.getGamepads = () => [pad]; }')
    p.wait()
    p.is_state('Playing paused')
    p.tab.evaluate('pad.buttons[7].pressed = false')     # one at a time: the other is still not pressed anew
    p.wait()
    p.is_state('Playing paused')
    p.tab.evaluate('pad.buttons[9].pressed = false')
    p.wait()
    push(9)
    p.is_state('Playing')
    # another one is still there: the one that was used is gone all the same
    p.tab.evaluate('navigator.getGamepads = () => [null, { ...pad, index: 1 }]')
    p.wait()
    p.is_state('Playing paused')
    push(9)
    p.is_state('Playing')
    # the first comes back beside it, with a button held, and is used as soon as it is pressed
    push(9)
    p.tab.evaluate('''() => {
        globalThis.other = { ...pad, index: 1, buttons: pad.buttons.map(() => ({ pressed: false })) };
        navigator.getGamepads = () => [null, other];
    }''')
    p.wait()
    p.tab.evaluate('() => { pad.buttons[7].pressed = true; navigator.getGamepads = () => [pad, other]; }')
    p.wait()
    p.is_state('Playing paused')
    p.expect('input.pad.index', 1)
    p.tab.evaluate('pad.buttons[7].pressed = false')
    p.wait()
    push(9)
    p.is_state('Playing')
    p.expect('input.pad.index', 0)
    # while playing nobody else takes over, and the one that is used is the one that is missed
    p.tab.evaluate('other.buttons[9].pressed = true')
    p.wait()
    p.is_state('Playing')
    p.expect('input.pad.index', 0)
    p.tab.evaluate('() => { other.buttons[9].pressed = false; navigator.getGamepads = () => [null, other]; }')
    p.wait()
    p.is_state('Playing paused')
    p.tab.evaluate('navigator.getGamepads = () => [pad, other]')
    p.wait()
    p.tab.evaluate('other.buttons[9].pressed = true')
    p.wait()
    p.is_state('Playing')
    p.expect('input.pad.index', 1)
    p.tab.evaluate('() => { other.buttons[9].pressed = false; navigator.getGamepads = () => [pad]; }')
    p.wait()
    p.is_state('Playing paused')
    push(9)
    p.is_state('Playing')
    # another gamepad in the same place between two frames
    p.tab.evaluate('navigator.getGamepads = () => [{ ...pad, id: "Another pad" }]')
    p.wait()
    p.is_state('Playing paused')
    p.tab.evaluate('navigator.getGamepads = () => [pad]')
    p.wait()
    # gone at the very frame after Continue
    p.tab.evaluate('''() => {
        const go = twtpb.model.setPause;
        twtpb.model.setPause = function (isPaused) {
            go.call(this, isPaused);
            if (!isPaused) { navigator.getGamepads = () => []; delete twtpb.model.setPause; }
        };
    }''')
    push(0)
    p.is_state('Playing paused')
    p.tab.evaluate('navigator.getGamepads = () => [pad]')
    p.wait()
    # Start is held when the window comes back, and no frame was drawn while it was away
    p.tab.evaluate('() => { dispatchEvent(new Event("blur")); pad.buttons[9].pressed = true; }')
    p.wait()
    p.is_state('Playing paused')
    p.tab.evaluate('pad.buttons[9].pressed = false')
    p.wait()
    # Start pauses while firing, and is let go last: it must not press Continue then
    push(9)
    p.is_state('Playing')
    p.tab.evaluate('pad.buttons[7].pressed = true')
    p.wait()
    p.tab.evaluate('pad.buttons[9].pressed = true')
    p.wait()
    p.tab.evaluate('pad.buttons[7].pressed = false')
    p.wait()
    p.is_state('Playing paused')
    p.tab.evaluate('pad.buttons[9].pressed = false')
    p.wait()
    push(9)
    p.is_state('Playing')
    # without a gamepad the game can go on with the keyboard, and is not paused again
    p.tab.evaluate('navigator.getGamepads = () => [null, null]')
    p.wait()
    p.is_state('Playing paused')
    p.press('Enter')
    p.wait(300)
    p.is_state('Playing')
    p.tab.evaluate('navigator.getGamepads = () => [pad]')
    p.wait()
    p.is_state('Playing')
    # an unknown gamepad: its first two axes, also when only one of them has been chosen
    p.tab.evaluate('() => { pad.mapping = ""; pad.axes = [0.8, -0.8]; }')
    p.wait()
    p.expect('Object.values(input.padStick()).join()', '800,-800')
    p.ask('{ controller.core.settings.padXAxis = 0; }')
    p.expect('Object.values(input.padStick()).join()', '800,-800')
    p.tab.evaluate('() => { pad.mapping = "standard"; pad.axes = [0, 0, 0, 0]; }')
    # the browser takes the graphics and gives them back: the game goes on
    score = p.ask('model.player.score = 4200')
    p.tab.evaluate('(globalThis.loss = twtpb.gameView.gfx.gl.getExtension("WEBGL_lose_context")).loseContext()')
    p.tab.locator('#status', has_text='Restoring graphics…').wait_for()
    p.wait(300)
    p.is_state('Playing paused')
    p.shot('lost')
    p.tab.evaluate('loss.restoreContext()')
    p.tab.locator('#status').wait_for(state='hidden')
    p.wait(300)
    p.is_state('Playing paused')
    p.expect('model.player.score', score)
    p.shot('restored')
    push(0)
    p.wait(500)
    p.is_state('Playing')
    p.expect('controller.core.gameView.gfx.gl.getError()', 0)
    p.shot('restored_playing')


BROKEN = {'levels.json', 'sumo_diffuse.png', 'GuiClick.wav'}


def break_network(tab):
    """Some files do not come until tab.broken is empty, and one sound is late. tab.asked: how often each was asked for."""
    tab.broken, tab.asked, tab.held = set(BROKEN), Counter(), []

    def answer(route):
        name = route.request.url.rsplit('/', 1)[-1]
        tab.asked[name] += 1
        if name in tab.broken:
            route.abort()
        elif name == 'GuiHot.wav':
            tab.held.append(route)
        else:
            route.continue_()
    tab.route('**/assets/**', answer)


def break_server(tab):
    """The same files are not found, and the browser may remember that. (With tab.route it would remember nothing.)"""
    tab.broken, tab.asked, tab.held = Handler.missing, Handler.asked, []
    tab.broken.clear()
    tab.broken.update(BROKEN)
    tab.asked.clear()


def retry(p):
    """A file does not come: the player tries again, with a key or a finger, and gets the splash and the game."""
    tab, button = p.tab, p.tab.locator('#retry')
    button.wait_for()
    assert tab.locator('#message').inner_text() == 'The game could not be loaded.'
    p.wait(1000)    # what was on its way comes, and must not write over the message
    assert tab.locator('#message').inner_text() == 'The game could not be loaded.'
    p.shot('failed')
    is_touch = p.prefix.endswith('touch')
    if is_touch:
        box, size = button.bounding_box(), tab.viewport_size
        assert box['x'] >= 0 and box['x'] + box['width'] <= size['width'] and box['height'] >= 30, box
        button.tap()
    else:
        tab.mouse.click(5, 5)   # the button loses the focus, and Tab finds it again
        tab.keyboard.press('Tab')
        assert tab.evaluate('document.activeElement.id') == 'retry'
        tab.keyboard.press('Enter')
    p.wait(1000)
    button.wait_for()   # still broken
    assert tab.asked['levels.json'] == 2, tab.asked
    tab.broken.clear()
    if is_touch:
        button.tap()
    else:
        button.click()
    p.wait(500)
    for route in tab.held:
        route.continue_()
    tab.wait_for_function('globalThis.twtpb')
    tab.locator('#status').wait_for(state='hidden')
    p.wait(300)
    p.expect('controller.menu.time', 0)     # the click on the button did not skip the splash
    assert not tab.evaluate('Object.values(twtpb.audio.sounds).includes(undefined)') and p.ask('"GuiClick" in audio.sounds')
    again = {name for name, count in tab.asked.items() if count > 1 and not name.endswith(('.ogg', '.m4a', 'icon.png'))}
    assert again == BROKEN, f'read again: {again}'
    p.expect('controller.core.gameView.gfx.kept.length', 12 + 4 + 4 * 3)
    p.shot('splash')
    wait_for_game(tab)
    if is_touch:
        p.tap(400, 300)
        lose(p, tap=True)
    else:
        p.press('Escape')
        assert p.ask('controller.menu.time') > 0
        lose(p)


def break_script(name):
    """A script is not found, and the browser may remember that."""
    def before(tab):
        Handler.missing.clear()
        Handler.missing.add(name)
        Handler.asked.clear()
    return before


def script(p):
    """The game's own files do not come: the page itself lets the player try again."""
    tab, button = p.tab, p.tab.locator('#retry')
    button.wait_for()
    assert tab.locator('#message').inner_text() == 'The game could not be loaded.'
    assert tab.evaluate('document.activeElement.id') == 'retry' and not tab.evaluate('"twtpb" in globalThis')
    # what can be touched can be seen: the stage has its size before main.js gives it one
    assert tab.evaluate("""() => { const b = document.getElementById('retry'), r = b.getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b; }"""), 'the button is not seen'
    p.shot('failed')
    tab.evaluate('globalThis.isSamePage = true')
    missing, = Handler.missing
    is_touch = p.prefix.endswith('touch')
    before = Handler.asked[missing]
    button.tap() if is_touch else tab.keyboard.press('Enter')
    p.wait(1000)
    button.wait_for()   # still broken: the page stays, for without a network it could not come back
    assert tab.evaluate('globalThis.isSamePage') and Handler.asked[missing] == before + 1, Handler.asked
    Handler.missing.clear()
    Handler.asked.clear()
    with tab.expect_navigation():
        button.tap() if is_touch else tab.keyboard.press('Enter')
    wait_for_game(tab)
    # in the order they were first asked for: all scripts, and only then the page
    asked = list(Handler.asked)
    unread = {file.name for file in (DOCS / 'js').rglob('*.js')} - set(asked[:asked.index('index.html')])
    assert not unread, f'not read again: {unread}'
    assert button.is_hidden() and tab.locator('#status').is_hidden()
    if is_touch:
        p.tap(400, 300)
    else:
        p.press('Escape')
    lose(p, tap=is_touch)


def break_music(tab):
    """Only the music of the menu and the first track of the levels come. Keeps when every source is started."""
    Handler.missing.clear()
    Handler.missing.update(f'{name}.{kind}' for name in ('Briefing', 'LevelAB', 'Hiscore') for kind in ('ogg', 'm4a'))
    Handler.asked.clear()
    tab.add_init_script("""{ const real = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) { this.startedWith = args; return real.apply(this, args); }; }""")


def music(p):
    tab, asked = p.tab, Handler.asked

    def until(script):
        tab.wait_for_function(f'(({{ audio }}) => {script})(twtpb)', timeout=10000)

    for _ in range(100):    # the last one has failed
        if asked['Hiscore.m4a']:
            break
        p.wait(100)
    p.press('Escape')
    until('audio.tracks.Menu?.source')
    p.expect('Object.keys(audio.tracks).sort().join()', 'LevelAA,Menu')
    # the briefing wants its music: it is asked for past the memory of the browser, and comes
    Handler.missing -= {'Briefing.ogg', 'Briefing.m4a'}
    p.click(400, 162); p.click(400, 432); p.click(155, 282)
    p.is_state('WaitingForNextLevel')
    p.click(400, 300); p.click(400, 300)
    until('audio.tracks.Briefing')
    p.click(400, 300)
    p.is_state('Playing')
    p.ask('{ model.player.damage = () => true; }')
    until('audio.tracks.LevelAA.source')
    p.wait(1500)
    # the level wants its second track, which is still missing: asked for once more, and not in every frame
    assert asked['LevelAB.ogg'] == 2 and asked['Hiscore.ogg'] == 1, asked
    Handler.missing.clear()
    tab.context.set_offline(True)
    p.wait(300)
    tab.context.set_offline(False)
    until('audio.tracks.LevelAB?.source && audio.tracks.Hiscore')
    p.is_state('Playing')
    first, second = p.ask('[audio.tracks.LevelAA, audio.tracks.LevelAB].map(track => track.source.startedWith)')
    assert second[0] > first[0] + 1 and abs(second[1] - (second[0] - first[0])) < 1e-6, f'not in step: {first}, {second}'
    again = {name: count for name, count in asked.items() if count > 1 and name.endswith(('.ogg', '.m4a'))}
    assert again == {'Briefing.ogg': 2, 'LevelAB.ogg': 3, 'LevelAB.m4a': 2, 'Hiscore.ogg': 2}, again


def hold_music(tab):
    """The first time, the music of the menu fails late, that of the briefing at once, and that of the scores hangs."""
    tab.asked, tab.held = Counter(), {}

    def answer(route):
        name = route.request.url.rsplit('/', 1)[-1]
        tab.asked[name] += 1
        if tab.asked[name] == 1 and name in ('Menu.m4a', 'Hiscore.ogg'):
            tab.held[name] = route
        elif tab.asked[name] == 1 and name in ('Menu.ogg', 'Briefing.ogg', 'Briefing.m4a'):
            route.abort()
        else:
            route.continue_()
    tab.route('**/music/*', answer)


def music_held(p):
    tab = p.tab

    def until(is_true):
        for _ in range(100):
            if is_true():
                return
            p.wait(100)
        raise AssertionError(f'{tab.asked}, {p.ask("Object.keys(audio.tracks)")}')

    until(lambda: 'Menu.m4a' in tab.held)
    p.press('Escape')
    until(lambda: p.ask('audio.wanted.has("Menu")'))
    assert tab.asked['Menu.ogg'] == 1, tab.asked
    tab.held['Menu.m4a'].abort()    # the menu was waiting for it: once more
    until(lambda: p.ask('Boolean(audio.tracks.Menu?.source)'))
    until(lambda: 'Hiscore.ogg' in tab.held)
    p.expect('"Briefing" in audio.tracks', False)
    tab.evaluate('dispatchEvent(new Event("online"))')
    until(lambda: p.ask('"Briefing" in audio.tracks'))      # does not wait for the one that hangs
    p.expect('"Hiscore" in audio.tracks', False)
    tab.held['Hiscore.ogg'].continue_()
    until(lambda: p.ask('"Hiscore" in audio.tracks'))
    again = {name: count for name, count in tab.asked.items() if count > 1}
    assert again == {'Menu.ogg': 2, 'Briefing.ogg': 2}, again


def watch_screen(tab):
    """Counts what holds the screen awake. With isRefused nothing does, and with isSlow the answer waits for answer()."""
    tab.add_init_script("""{
        globalThis.wake = { held: 0, asked: 0, isRefused: false, isSlow: false, answer: null };
        const request = async kind => {
            wake.asked++;
            if (kind !== 'screen') throw new TypeError(kind);
            if (wake.isSlow) await new Promise(resolve => { wake.answer = resolve; });
            if (wake.isRefused || document.hidden) throw new DOMException('no', 'NotAllowedError');
            wake.held++;
            const lock = wake.lock = { released: false, release: async () => { if (!lock.released) wake.held--; lock.released = true; } };
            return lock;
        };
        Object.defineProperty(navigator, 'wakeLock', { value: { request } });
        globalThis.setHidden = isHidden => {    // as when another tab is chosen, without a blur
            Object.defineProperty(document, 'hidden', { value: isHidden, configurable: true });
            document.dispatchEvent(new Event('visibilitychange'));
        };
    }""")


def hidden(p):
    """The screen is kept awake in play only, and nothing that is held lives through another tab."""
    def is_held(wanted):
        p.wait()
        got = p.tab.evaluate('wake.held')
        assert got == wanted, f'{got} hold the screen awake in {p.state()}, not {wanted}'

    def leave(ms=150):
        p.tab.evaluate('setHidden(true)')
        p.wait(ms)
        p.tab.evaluate('setHidden(false)')
        p.wait()

    is_held(0)      # the splash
    p.press('Escape')
    is_held(0)      # the menu
    for at in ((400, 162), (400, 432), (155, 282)):
        p.click(*at)
    p.is_state('WaitingForNextLevel')
    is_held(0)
    # a press on a briefing is not finished by coming back
    p.expect('controller.showAbility', True)
    p.tab.keyboard.down('Space')
    p.wait()
    leave()
    p.tab.keyboard.up('Space')
    p.wait()
    p.expect('controller.showAbility', True)
    for _ in range(3):
        p.click(400, 300)
    p.is_state('Playing')
    is_held(1)
    p.press('Escape')
    p.is_state('Playing paused')
    is_held(0)
    p.press('Escape')
    p.is_state('Playing')
    is_held(1)

    # keys, a button and a finger that are held when the tab is hidden
    p.tab.keyboard.down('ArrowLeft')
    p.tab.keyboard.down('Space')
    p.tab.evaluate("""() => document.getElementById('surface').dispatchEvent(
        new PointerEvent('pointerdown', { pointerType: 'touch', pointerId: 5, clientX: 500, clientY: 300, bubbles: true }))""")
    p.wait()
    p.expect('[input.isFiring(), input.isDown("ArrowLeft"), input.isDown("Mouse0"), input.touches.size].join()', 'true,true,true,1')
    p.tab.evaluate('setHidden(true)')
    assert p.tab.evaluate('wake.held') == 0, 'the screen is held by a hidden page'     # at once: no frames come then
    p.is_state('Playing paused')
    p.expect('[...input.keys.values()].some(key => key.isHeld || key.isDown)', False)
    p.wait()
    p.tab.evaluate('setHidden(false)')
    is_held(0)      # still paused
    p.expect('input.touches.size', 0)
    p.press('Escape')
    p.is_state('Playing')
    is_held(1)
    p.expect('[input.isFiring(), input.isDown("ArrowLeft")].join()', 'false,false')
    p.tab.keyboard.up('ArrowLeft')
    p.tab.keyboard.up('Space')

    # an answer that comes when the game is paused again, and one that was for before the page was hidden
    p.press('Escape')
    p.tab.evaluate('wake.isSlow = true')
    p.press('Escape')
    p.press('Escape')
    p.is_state('Playing paused')
    p.tab.evaluate('wake.answer()')
    is_held(0)
    p.press('Escape')
    leave()
    p.press('Escape')
    p.is_state('Playing')
    p.tab.evaluate('{ wake.isRefused = true; wake.answer(); }')
    p.wait()
    p.tab.evaluate('{ wake.isRefused = wake.isSlow = false; wake.answer(); }')
    is_held(1)

    # refused: the game goes on, and does not ask all the time
    p.press('Escape')
    # (its 10 s stand still from here: on a busy machine they could pass)
    asked = p.tab.evaluate('{ globalThis.frozen = performance.now(); performance.now = () => frozen; wake.isRefused = true; wake.asked; }')
    p.press('Escape')
    p.is_state('Playing')
    is_held(0)
    p.wait(300)
    assert p.tab.evaluate('wake.asked') == asked + 1
    p.tab.evaluate('{ frozen += 9999; }')
    p.wait()
    assert p.tab.evaluate('wake.asked') == asked + 1, 'asked again too soon'
    p.press('Escape')
    p.tab.evaluate('wake.isRefused = false')
    p.press('Escape')
    is_held(1)
    # the browser lets go of it by itself: it is asked again, but not at once
    p.tab.evaluate('{ wake.lock.release(); }')
    is_held(0)
    p.tab.evaluate('{ frozen += 9999; }')
    is_held(0)
    p.tab.evaluate('{ frozen += 1; }')
    is_held(1)
    p.die()
    p.is_state('WaitingForName')
    is_held(0)


def watch_loading(tab):
    watch_screen(tab)
    hold_levels(tab)


def hidden_early(p):
    """A key that is held when the tab is hidden while the game is loading, and let go in the other tab."""
    p.tab.wait_for_function("document.getElementById('message').textContent.length > 3")
    p.tab.keyboard.down('ArrowLeft')
    p.tab.evaluate('setHidden(true)')
    p.tab.evaluate('setHidden(false)')
    p.tab.held[0].continue_()
    wait_for_game(p.tab)
    p.expect('input.isDown("ArrowLeft")', False)


def phone_keyboard(p):
    """The keyboard of a phone covers the page and only visualViewport tells: the name and its field are above it."""
    p.tap(400, 300)
    lose(p, tap=True)
    boxes = """() => ['game', 'name'].map(id => document.getElementById(id).getBoundingClientRect()).map(r => [r.left, r.top, r.right, r.bottom])"""
    size, before = p.tab.viewport_size, p.tab.evaluate(boxes)

    def see(height, top=0, scale=1, kind='resize'):
        p.tab.evaluate("""([height, offsetTop, scale, kind]) => {
            for (const [name, value] of Object.entries({ height, offsetTop, scale }))
                Object.defineProperty(visualViewport, name, { value, configurable: true });
            visualViewport.dispatchEvent(new Event(kind)); }""", [height, top, scale, kind])
        p.wait()
        return p.tab.evaluate(boxes)

    shares = (0.45, 0.4, 0.28) if size['height'] > size['width'] else (0.45,)
    for share, top, kind in [(share, *how) for share in shares for how in ((0, 'resize'), (60, 'scroll'))]:
        height = round(size['height'] * share)
        game, name = see(height, top, kind=kind)
        for left, up, right, down in (game, name):
            assert left >= 0 and right <= size['width'] and up >= top - 1 and down <= top + height + 1, f'behind the keyboard: {game} {name}'
        text_end = game[1] + (game[3] - game[1]) * 0.58
        assert text_end < name[1], f'the field covers the name: {game} {name}'
        p.shot(f'open_{share}_{top}')
    p.tab.locator('#name input').fill('Thumb')
    p.wait()
    p.expect('controller.playerName', 'Thumb')
    assert see(size['height']) == before, 'not as before when the keyboard is gone'
    assert see(size['height'] / 2, 40, 2) == before, 'zooming in changed the size'
    see(size['height'])
    p.tab.locator('#name button', has_text='OK').tap()
    p.wait()
    p.is_state('Starting')
    p.expect('controller.core.scores.list[0].name', 'Thumb')


def no_webgl(tab):
    tab.add_init_script("""{ const real = HTMLCanvasElement.prototype.getContext;
        globalThis.isWithout = true;
        HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
            return kind === 'webgl2' && isWithout ? null : real.call(this, kind, ...rest); }; }""")


def without_webgl(p):
    p.tab.locator('#retry').wait_for()
    assert p.tab.locator('#message').inner_text() == 'WebGL 2 is needed to play.'
    p.shot('failed')
    p.tab.evaluate('isWithout = false')
    p.tab.keyboard.press('Space')   # the button has the focus
    wait_for_game(p.tab)
    assert p.tab.locator('#status').is_hidden()


def hold_levels(tab):
    tab.held = []
    tab.route('**/levels.json', lambda route: tab.held.append(route))


def lost_early(p):
    """The graphics are lost while loading, and are still away when the game is there; and then once more in the splash."""
    p.tab.wait_for_function("document.getElementById('message').textContent.length > 3")
    # Chrome may have lost them by itself, and then there is no extension
    p.tab.wait_for_function("!document.getElementById('game').getContext('webgl2').isContextLost()")
    p.tab.evaluate("""() => { globalThis.loss = document.getElementById('game').getContext('webgl2').getExtension('WEBGL_lose_context');
        loss.loseContext(); }""")
    p.wait(300)
    assert '%' in p.tab.locator('#message').inner_text()
    p.tab.held[0].continue_()
    p.tab.wait_for_function('globalThis.twtpb')
    for _ in range(2):
        p.tab.locator('#status', has_text='Restoring graphics…').wait_for()
        p.wait(300)
        p.tab.evaluate('loss.restoreContext()')
        p.tab.locator('#status').wait_for(state='hidden')
        p.wait(200)
        p.expect('controller.core.gameView.gfx.gl.getError()', 0)
        p.shot('restored')
        p.tab.evaluate('loss.loseContext()')
    p.tab.evaluate('setTimeout(() => loss.restoreContext(), 300)')
    wait_for_game(p.tab)
    p.press('Escape')
    # in the menu: its texts must not stay behind the line
    p.tab.evaluate('loss.loseContext()')
    p.tab.locator('#status', has_text='Restoring graphics…').wait_for()
    p.wait()
    assert p.tab.evaluate("""() => { const c = document.getElementById('text');
        return !c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(v => v); }"""), 'texts of the menu are left'
    p.shot('menu')
    p.tab.evaluate('loss.restoreContext()')
    p.tab.locator('#status').wait_for(state='hidden')
    p.wait()
    p.shot('menu_restored')
    lose(p)


# those who come before the game is loaded, and what is wrong then
EARLY = {'retry': break_network, 'retry_touch': break_server, 'without_webgl': no_webgl, 'lost_early': hold_levels,
         'script': break_script('menu.js'), 'script_touch': break_script('main.js'), 'music': break_music, 'music_held': hold_music,
         'hidden': watch_screen, 'hidden_early': watch_loading, 'corner_loading': hold_levels_without_fullscreen,
         'save_loading': hold_levels}

PEOPLE = {
    'retry': (retry, {'viewport': {'width': 1000, 'height': 600}}),
    'retry_touch': (retry, {'viewport': {'width': 390, 'height': 780}, 'has_touch': True, 'is_mobile': True, 'device_scale_factor': 2}),
    'without_webgl': (without_webgl, {'viewport': {'width': 800, 'height': 600}}),
    'lost_early': (lost_early, {'viewport': {'width': 800, 'height': 600}}),
    'script': (script, {'viewport': {'width': 1000, 'height': 600}}),
    'script_touch': (script, {'viewport': {'width': 390, 'height': 780}, 'has_touch': True, 'is_mobile': True, 'device_scale_factor': 2}),
    'music': (music, {'viewport': {'width': 1000, 'height': 600}}),
    'music_held': (music_held, {'viewport': {'width': 1000, 'height': 600}}),
    'pad': (pad, {'viewport': {'width': 800, 'height': 600}}),
    'mouse': (mouse, {'viewport': {'width': 1000, 'height': 600}}),
    'buttons': (buttons, {'viewport': {'width': 1000, 'height': 600}}),
    'unlocked': (unlocked, {'viewport': {'width': 800, 'height': 600}}),
    'epilogue': (epilogue, {'viewport': {'width': 800, 'height': 600}}),
    'cancel_keys': (cancel_keys, {'viewport': {'width': 1000, 'height': 600}}),
    'cancel_upright': (cancel, {'viewport': {'width': 390, 'height': 844}, 'has_touch': True, 'is_mobile': True, 'device_scale_factor': 2}),
    'cancel_lying': (cancel, {'viewport': {'width': 844, 'height': 390}, 'has_touch': True, 'is_mobile': True, 'device_scale_factor': 2}),
    'hidden': (hidden, {'viewport': {'width': 1000, 'height': 600}}),
    'hidden_early': (hidden_early, {'viewport': {'width': 1000, 'height': 600}}),
    'phone_keyboard_upright': (phone_keyboard, {'viewport': {'width': 390, 'height': 844}, 'has_touch': True, 'is_mobile': True, 'device_scale_factor': 2}),
    'phone_keyboard_lying': (phone_keyboard, {'viewport': {'width': 844, 'height': 390}, 'has_touch': True, 'is_mobile': True, 'device_scale_factor': 2}),
    'keyboard': (keyboard, {'viewport': {'width': 800, 'height': 600}}),
    'shortcuts': (shortcuts, {'viewport': {'width': 800, 'height': 600}}),
    'mute': (mute, {'viewport': {'width': 1000, 'height': 600}}),
    'alt_enter': (alt_enter, {'viewport': {'width': 1000, 'height': 600}}),
    'help': (help_box, {'viewport': {'width': 1440, 'height': 900}}),
    'help_touch': (help_touch, {'viewport': {'width': 390, 'height': 844}, 'has_touch': True, 'is_mobile': True, 'device_scale_factor': 2}),
    'help_covering': (help_covering, {'viewport': {'width': 800, 'height': 600}}),
    'save': (save_box, {'viewport': {'width': 1440, 'height': 900}, 'permissions': ['clipboard-read', 'clipboard-write']}),
    'save_upright': (save_box, {'viewport': {'width': 390, 'height': 844}, 'has_touch': True, 'is_mobile': True, 'device_scale_factor': 2}),
    'save_lying': (save_box, {'viewport': {'width': 844, 'height': 390}, 'has_touch': True, 'is_mobile': True, 'device_scale_factor': 2}),
    'save_name': (save_name, {'viewport': {'width': 1440, 'height': 900}}),
    'save_loading': (save_loading, {'viewport': {'width': 1000, 'height': 600}}),
    'corner': (corner, {'viewport': {'width': 1440, 'height': 900}}),
    'corner_upright': (corner, {'viewport': {'width': 390, 'height': 844}, 'has_touch': True, 'is_mobile': True, 'device_scale_factor': 2}),
    'corner_lying': (corner, {'viewport': {'width': 844, 'height': 390}, 'has_touch': True, 'is_mobile': True, 'device_scale_factor': 2}),
    'corner_covering': (corner_covering, {'viewport': {'width': 800, 'height': 600}}),
    'corner_loading': (corner_loading, {'viewport': {'width': 1000, 'height': 600}}),
    'touch': (touch, {'viewport': {'width': 390, 'height': 780}, 'has_touch': True, 'is_mobile': True, 'device_scale_factor': 2}),
}


def run(name):
    play, options = PEOPLE[name]
    def before(tab):
        tab.add_init_script(CLOCK)
        EARLY.get(name, lambda tab: None)(tab)

    with page(args=CHROME, before=before, **options) as (tab, problems):
        try:
            play(Player(tab, name, is_loaded=name not in EARLY or name.startswith('music') or name == 'hidden'))
        except Exception as error:
            if SHOTS:
                tab.screenshot(path=SHOTS / f'{name}_failed.png')
            problems.append(f'{type(error).__name__}: {error}')
        # Chrome's own line about a file that did not come
        return name, [s for s in problems if not (name.startswith(('retry', 'script', 'music')) and s.startswith('Failed to load resource'))]


if __name__ == '__main__':
    failed = False
    with ProcessPoolExecutor(3) as pool:
        for name, problems in pool.map(run, PEOPLE):
            print(name, 'ok' if not problems else '\n  '.join(['FAILED', *problems]))
            failed |= bool(problems)
    sys.exit(failed)
