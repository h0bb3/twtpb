"""Pictures of the game in Chrome, for the eye.

    python tests/shots.py <folder> [name ...]
"""
import sys
from pathlib import Path

from browser import page

# name: (script that sets it up, seconds of play before the picture)
SETUP = '''async ([level, boss, seconds, keys]) => {
	const { model, controller, gameView } = twtpb;
	controller.core.quit = () => {};
	model.unlockedLevels = 9;
	model.startGame(level, 1);
	controller.time += 10;
	model.nextLevel();
	model.player.damage = () => true;
	controller.ability = model.player.ability;
	if (boss) for (const w of model.waves) if (w.levelIx === level) w.hasTriggered = true;
	const realDraw = controller.draw;
	controller.draw = dt => {};
	for (let t = 0; t < seconds; t += 1 / 60) {
		twtpb.input.update(0);
		controller.simulate(1 / 60);
		gameView.gfx.startFrame();
		controller.time += 1 / 60;
	}
	controller.draw = realDraw;
	await new Promise(r => setTimeout(r, 400));
}'''
SHOTS = {f'level{i + 1}': (i, False, 22) for i in range(9)} | {f'boss{i + 1}': (i, True, 16) for i in range(10)}


def main():
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    names = sys.argv[2:] or [*SHOTS]
    with page(viewport={'width': 800, 'height': 600}, args=['--use-angle=d3d11']) as (tab, problems):
        tab.wait_for_function('globalThis.twtpb', timeout=30000)
        tab.wait_for_timeout(1000)
        tab.screenshot(path=folder / 'splash.png')
        tab.keyboard.press('Escape')
        tab.wait_for_timeout(500)
        tab.screenshot(path=folder / 'menu.png')
        tab.keyboard.down('Space')
        for name in names:
            level, boss, seconds = SHOTS[name]
            tab.evaluate(SETUP, [level, boss, seconds, None])
            tab.screenshot(path=folder / f'{name}.png')
        print('\n'.join(problems) or 'no errors')
        sys.exit(bool(problems))


if __name__ == '__main__':
    main()
