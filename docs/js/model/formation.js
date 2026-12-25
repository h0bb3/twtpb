// FormationController.cpp: moves the enemies of one wave along a path.
import { WIDTH, HEIGHT, PI, PI_DOUBLE } from './common.js';

export const F = {
	VerticalSine: 0, HorizontalSineLR: 1, EllipticLR: 2, HorizontalSineRL: 3, EllipticRL: 4,
	VerticalSineLeft: 5, VerticalSineRight: 6, VerticalSineOffset: 7, CircleLRBottom: 8, CircleRLBottom: 9,
	SquareCW1: 10, SquareCW2: 11, SlashBack: 12, SlashFront: 13, Pause: 14, FunkLeft: 15, FunkRight: 16,
	FunkMiddleLeft: 17, FunkMiddleRight: 18, VerticalCatterpillar: 19, HorizontalCatterpillarLR: 20,
	VerticalFlower: 21, HorizontalCatterpillarRL: 22,
};

const cos = Math.cos, sin = Math.sin;

/** Eases in the time so that the enemies slow down in the middle of the path. */
function computeArea(t) {
	const power = 24, limit = power + 10;
	const lower = -cos(PI) * power + PI * limit;
	const upper = -cos(PI_DOUBLE) * power + PI_DOUBLE * limit;
	const angle = t * PI + PI;
	return (angle * limit - cos(angle) * power - lower) / (upper - lower);
}

/** Sets p to where enemy e is on the path. */
function place(formation, e, p, enemyCount) {
	const s = computeArea(e.t);
	switch (formation) {
		case F.VerticalSine:
			p.x = cos(s * PI_DOUBLE * 3) * 75 + WIDTH * 0.5;
			p.y = s * 700 - 50;
			break;
		case F.HorizontalSineLR:
			p.x = s * 900 - 50;
			p.y = cos(s * PI_DOUBLE * 3) * 50 + 150;
			break;
		case F.EllipticLR: {
			const radius = cos(e.t * 27) * 25;
			p.x = cos(-s * PI - PI) * (325 + radius) + WIDTH * 0.5;
			p.y = sin(-s * PI - PI) * (225 + radius) - 50;
			break;
		}
		case F.HorizontalSineRL:
			p.x = (1 - s) * 900 - 50;
			p.y = cos((1 - s) * PI_DOUBLE * 3 + PI) * 50 + 150;
			break;
		case F.EllipticRL: {
			const radius = cos(e.t * 27) * 25;
			p.x = cos(-(1 - s) * PI + PI) * (325 + radius) + WIDTH * 0.5;
			p.y = sin(-(1 - s) * PI + PI) * (220 + radius) - 50;
			break;
		}
		case F.VerticalSineLeft:
			p.x = cos(s * PI_DOUBLE * 3) * 85 + WIDTH * 0.5 - 200;
			p.y = s * 700 - 50;
			break;
		case F.VerticalSineRight:
			p.x = cos(s * PI_DOUBLE * 3 + PI) * 85 + WIDTH * 0.5 + 200;
			p.y = s * 700 - 50;
			break;
		case F.VerticalSineOffset:
			p.x = cos(s * PI_DOUBLE * 3 + PI) * 75 + WIDTH * 0.5;
			p.y = s * 700 - 50;
			break;
		case F.CircleLRBottom:
			p.x = cos(s * PI - PI) * 350 + WIDTH * 0.5;
			p.y = sin(s * PI - PI) * 500 + HEIGHT + 50;
			break;
		case F.CircleRLBottom:
			p.x = cos((1 - s) * PI - PI) * 350 + WIDTH * 0.5;
			p.y = sin(s * PI - PI) * 500 + HEIGHT + 50;
			break;
		case F.SquareCW1:
			if (e.t < 0.25) {
				p.x = 50;
				p.y = (HEIGHT + 50) - HEIGHT * e.t / 0.25;
			} else if (e.t < 0.75) {
				p.x = 50 + (WIDTH - 100) * (e.t - 0.25) / 0.5;
				p.y = 50;
			} else {
				p.x = WIDTH - 50;
				p.y = 50 + HEIGHT * (e.t - 0.75) / 0.25;
			}
			break;
		case F.SquareCW2:
			if (e.t < 0.25) {
				p.x = 100;
				p.y = (HEIGHT + 50) - (HEIGHT - 50) * e.t / 0.25;
			} else if (e.t < 0.75) {
				p.x = 100 + (WIDTH - 200) * (e.t - 0.25) / 0.5;
				p.y = 100;
			} else {
				p.x = WIDTH - 100;
				p.y = 100 + (HEIGHT - 50) * (e.t - 0.75) / 0.25;
			}
			break;
		case F.SlashBack:
			p.x = WIDTH * 0.5 - e.startTime * 850;
			p.y = -110 + (HEIGHT + 160) * e.t + cos(e.t * 20) * 60;
			break;
		case F.SlashFront:
			p.x = WIDTH * 0.5 + e.startTime * 850;
			p.y = -110 + (HEIGHT + 160) * e.t + cos(e.t * 20) * 60;
			break;
		case F.Pause:
			p.x = p.y = 0;
			break;
		case F.FunkLeft: {
			const t = e.t * 1.14 - 0.07;
			p.y = (t * 700 - 50) + cos(t * 17) * 100;
			p.x = 120 + cos(t * 9 + PI) * (75 + p.y * 0.1) * sin(t * 17 + PI);
			break;
		}
		case F.FunkRight: {
			const t = e.t * 1.14 - 0.07;
			p.y = (t * 700 - 50) + cos(t * 17) * 100;
			p.x = WIDTH - 120 - cos(t * 9) * (75 + p.y * 0.1) * sin(t * 17);
			break;
		}
		case F.FunkMiddleLeft: {
			const t = e.t * 1.14 - 0.07;
			p.y = (t * 700 - 50) + cos(t * 17) * 100;
			p.x = WIDTH * 0.5 + cos(t * 9 + PI) * (125 + p.y * 0.1) * sin(t * 23 + PI);
			break;
		}
		case F.FunkMiddleRight: {
			const t = e.t * 1.14 - 0.07;
			p.y = (t * 700 - 50) + cos(t * 17) * 100;
			p.x = WIDTH * 0.5 - cos(t * 9 + PI) * (125 + p.y * 0.1) * sin(t * 23 + PI);
			break;
		}
		case F.VerticalCatterpillar:
			p.x = WIDTH * 0.5;
			p.y = s * 700 - 50;
			break;
		case F.HorizontalCatterpillarLR:
			p.x = s * 900 - 50;
			p.y = HEIGHT * 0.5;
			break;
		case F.HorizontalCatterpillarRL:
			p.x = 850 - s * 900;
			p.y = HEIGHT * 0.5;
			break;
		case F.VerticalFlower: {
			e.doDropEnergy = true;
			e.hasShield = e.t < 0.25;
			const t = e.t < 0.25 ? computeArea(e.t / 0.25) : 1;
			p.x = WIDTH * 0.5;
			p.y = t * 200 - 50;
			if (e.t > 0.25) {
				const nt = computeArea((e.t - 0.25) / 0.75);
				const angle = e.orderIx / enemyCount * PI_DOUBLE;
				p.x += cos(angle) * nt * 800;
				p.y += sin(angle) * nt * 600;
			}
			break;
		}
	}
}

export class FormationController {
	constructor() {
		this.enemies = [];
		this.originalEnemiesSize = 0;
		this.speedMultiplier = 1;
		this.offset = { x: 0, y: 0 };
		this.formation = F.VerticalSine;
		this.enemyEscaped = false;	// an enemy has slipped past the player
	}

	addEnemy(enemy) {
		this.enemies.push(enemy);
		this.originalEnemiesSize = this.enemies.length;
	}

	/** Returns true while there are enemies left. */
	update(dt, difficulty) {
		const enemies = this.enemies;
		for (let i = 0; i < enemies.length;) {
			const e = enemies[i];
			if (e.isAlive() && e.t >= 0 && e.t <= 1) {
				e.update(dt * this.speedMultiplier, difficulty);
				if (e.t > 1) {
					e.kill(false);
					enemies.splice(i, 1);
					this.enemyEscaped = true;
					break;	// the rest wait for the next step, as in the original
				}
				const p = e.pos;
				const oldX = p.x - e.lastOffset.x, oldY = p.y - e.lastOffset.y;
				place(this.formation, e, p, this.originalEnemiesSize);
				p.x += this.offset.x;
				p.y += this.offset.y;

				e.angle = Math.atan2(p.x - oldX, p.y - oldY);
				const c = cos(e.angle), s = sin(e.angle);
				e.lastOffset.y = c * e.offset.x - s * e.offset.y;
				e.lastOffset.x = s * e.offset.x + c * e.offset.y;
				p.x += e.lastOffset.x;
				p.y += e.lastOffset.y;
				i++;
			} else if (!e.isAlive()) {
				enemies.splice(i, 1);
			} else {	// waits for its turn outside the screen
				e.update(dt * this.speedMultiplier, difficulty);
				e.pos.x = e.pos.y = -1000;
				i++;
			}
		}
		return enemies.length > 0;
	}

	removeDeadEnemies() {
		this.enemies = this.enemies.filter(e => e.isAlive());
	}
}
