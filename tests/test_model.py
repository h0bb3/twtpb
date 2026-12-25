"""Plays the whole game without drawing it: every level and boss, and the ending without violence.

    python tests/test_model.py
"""
import json
import sys
from concurrent.futures import ProcessPoolExecutor

from browser import page

PLAY = r'''
async ({ pacifist, mortal, difficulty, loops }) => {
	const { Model, State } = await import('/js/model/model.js');
	const { rng } = await import('/js/model/common.js');
	const levels = await (await fetch('/assets/levels.json')).json();
	rng.srand(1);
	const model = new Model(levels, { isHighScore: () => false, addScore() {} }, 9);
	const events = {};
	model.target = new Proxy({}, { get: (_, name) => () => { events[name] = (events[name] || 0) + 1; } });

	const STEP = 1 / 480;
	const report = [];
	model.startGame(0, difficulty);
	const damage = model.player.damage;
	model.player.damage = function (...args) {
		level.hits++;
		return mortal ? damage.apply(this, args) : true;
	};
	let level = null, frames = 0;
	const finish = () => { if (level) { level.seconds = Math.round(level.seconds); report.push(level); level = null; } };
	while (frames++ < 480 * 60 * 60 * loops) {
		const state = model.getState();
		if (state === State.GameCompleted) { finish(); return { end: 'completed', report, events, score: model.player.score }; }
		if (state === State.GameOver || state === State.Starting) { finish(); return { end: state, report, events }; }
		if (state === State.WaitingForNextLevel) { finish(); model.nextLevel(); }
		if (level && level.name !== `${model.loopCount}/${model.levelIx}`) finish();
		if (!level) {
			if (model.loopCount >= loops) return { end: 'looped', report, events, score: model.player.score };
			level = { name: `${model.loopCount}/${model.levelIx}`, seconds: 0, hits: 0, maxEnemies: 0, maxBullets: 0, bossSeconds: 0, bossDied: null, weapon: 0 };
		}
		const p = model.player;

		let dx = 0;
		if (!pacifist) {
			const alive = model.enemies.filter(e => e.isAlive() && e.pos.y > 0 && e.pos.y < p.pos.y && e.pos.x > 0 && e.pos.x < 800);
			const goal = alive.length ? alive.reduce((a, b) => a.pos.y > b.pos.y ? a : b).pos.x : 400;
			dx = Math.max(-4, Math.min(4, goal - p.pos.x));
		}
		model.playerInput(dx, 0, !pacifist, !pacifist, model.levelIx > 3 ? 4 : 1);
		model.update(STEP);

		level.seconds += STEP;
		level.weapon = p.weapon;
		let enemies = 0, bullets = 0;
		for (const e of model.enemies) if (e.isAlive()) {
			enemies++;
			if (!Number.isFinite(e.pos.x + e.pos.y + e.angle)) throw new Error(`enemy ${e.type} at ${e.pos.x},${e.pos.y},${e.angle} on level ${level.name}`);
		}
		for (const b of model.enemyBullets) if (b.isAlive()) {
			bullets++;
			if (!Number.isFinite(b.pos.x + b.pos.y)) throw new Error(`bullet at ${b.pos.x},${b.pos.y} on level ${level.name}`);
		}
		level.maxEnemies = Math.max(level.maxEnemies, enemies);
		level.maxBullets = Math.max(level.maxBullets, bullets);
		if (model.boss && model.bossTimer < 0) {
			if (level.bossSeconds === 0) level.boss = model.boss.constructor.name;
			level.bossSeconds = Math.round(-model.bossTimer);
			if (model.boss.getTimeLeft() > 0) level.bossDied = !model.boss.isAlive();
		}
	}
	finish();
	return { end: 'out of time', report, events };
}
'''


RUNS = (
    ({'pacifist': False, 'difficulty': 1, 'loops': 2}, 'looped'),
    ({'pacifist': False, 'difficulty': 1.5, 'loops': 1}, 'looped'),
    ({'pacifist': False, 'mortal': True, 'difficulty': 1, 'loops': 1}, 'GameOver'),
    ({'pacifist': True, 'difficulty': .5, 'loops': 2}, 'completed'),
)


def run(case):
    options, end = case
    with page('assets/levels.json') as (tab, problems):
        result = tab.evaluate(PLAY, options)
    lines = [f'{options} -> {result["end"]} {result.get("score")}', *map(json.dumps, result['report']),
             str(result['events']), *problems]
    failed = result['end'] != end or len(problems) > 0
    if failed:
        lines.append(f'FAILED: expected {end}')
    return failed, '\n   '.join(lines)


def main():
    with ProcessPoolExecutor() as pool:
        results = list(pool.map(run, RUNS))
    for _, text in results:
        print(text)
    sys.exit(any(failed for failed, _ in results))


if __name__ == '__main__':
    main()
