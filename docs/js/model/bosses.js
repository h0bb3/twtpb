// The ten bosses (BossBase.cpp and one .cpp per boss).
import { WIDTH, HEIGHT, PI, PI_HALF, PI_DOUBLE, rng, setLength } from './common.js';
import {
	Enemy, ENEMY_PARAMS, T, NullGun, DirGun, InvShockWaveGun, ShockWaveGun, CloudGun, TriShotDirGun,
	Rotating4WayGun, SlowRotating4WayGun, FunkyRotating4WayGun, Gun,
} from './enemy.js';

const cos = Math.cos, sin = Math.sin, atan2 = Math.atan2, abs = Math.abs;
const idiv = (a, b) => Math.trunc(a / b);

class Boss {
	constructor(timeToLive) {
		this.timeToLive = timeToLive;
		this.time = timeToLive;
		/** @type {(Enemy|null)[]} */
		this.enemies = [];
	}
	/** 1 when the fight starts, 0 when the boss gives up and leaves. */
	getTimeLeft() { return this.time > 0 ? this.time / this.timeToLive : 0; }
	initiate() {
		this.time = this.timeToLive;
		this.doInitiate();
	}
	update(dt, playerPos, isAgressive, difficulty) {
		this.time -= isAgressive ? dt : dt * 3;	// a boss leaves sooner if nobody has fired
		this.doUpdate(dt, playerPos, isAgressive, difficulty);
	}
	/** Takes over an enemy; returns false when the boss is complete. */
	addEnemy(enemy) { return false; }
	isAlive() { return this.enemies.some(e => e !== null && e.isAlive()); }
	getLifeLeft() { return 1; }
}

// ---- level 1 ----

const PX_TENTACLES = 5, PX_TENTACLE_ENEMIES = 5, PX_ENEMIES = 1 + PX_TENTACLES * PX_TENTACLE_ENEMIES;

export class ProjectXBoss extends Boss {
	constructor() { super(60 * 4); this.initiate(); }

	doInitiate() {
		this.added = 0;
		this.enemies = new Array(PX_ENEMIES).fill(null);
		this.t = 0;
		this.maxLife = 0;
	}

	addEnemy(e) {
		if (this.added >= PX_ENEMIES) return false;
		this.enemies[this.added] = e;
		e.setAlive(T.Shock, 0, 2, -1, 0, this.added % 3 === 0);
		if (this.added > 1) {
			e.life = 6;
			e.gun = new DirGun();
		} else {
			e.gun = new InvShockWaveGun();
		}
		this.maxLife += e.life;
		this.added++;
		return true;
	}

	getLifeLeft() {
		if (!this.isAlive()) return 0;
		return this.enemies.reduce((sum, e) => sum + e.life, 0) / this.maxLife;
	}

	doUpdate(dt, playerPos, isAgressive, difficulty) {
		this.t += dt;
		const body = this.enemies[0];
		if (body === null) return;
		body.update(dt, difficulty);

		const angle = cos(body.t * 0.5) * 10 + PI;
		const radius = cos(body.t * 40) * 100 + 400 - abs(sin(angle)) * 100;
		const baseScale = 1 + sin(body.t * 25) * sin(body.t * 10) * 0.5;
		const baseX = cos(angle) * radius + WIDTH / 2, baseY = sin(angle) * radius + HEIGHT / 2;
		body.scale = baseScale;
		body.oldPos.x = body.pos.x; body.oldPos.y = body.pos.y;
		body.pos.x = baseX; body.pos.y = baseY;

		let liveTentacle = false;
		for (let tIx = 0; tIx < PX_TENTACLES; tIx++) {
			for (let eIx = 0; eIx < PX_TENTACLE_ENEMIES; eIx++) {
				const e = this.enemies[1 + tIx * PX_TENTACLE_ENEMIES + eIx];
				if (e !== null && e.isAlive()) {
					liveTentacle = true;
					const a = tIx * PI_DOUBLE / PX_TENTACLES + this.t * 0.5 + sin(this.t * 1.5) * eIx * 0.25;
					e.pos.x = cos(a) * ((eIx + 1) * 10 + 25) * baseScale + baseX;
					e.pos.y = sin(a) * ((eIx + 1) * 10 + 25) * baseScale + baseY;
					e.scale = 0.2 + eIx * 0.05;
				}
			}
		}

		if (liveTentacle) {
			// only the outermost part of a tentacle shoots, and faster the shorter the tentacle is
			for (let tIx = 0; tIx < PX_TENTACLES; tIx++) {
				let prev = body, count = 0;
				for (let eIx = 0; eIx < PX_TENTACLE_ENEMIES; eIx++) {
					const e = this.enemies[1 + tIx * PX_TENTACLE_ENEMIES + eIx];
					if (e !== null && e.isAlive()) {
						e.angle = atan2(e.pos.x - prev.pos.x, e.pos.y - prev.pos.y);
						prev = e;
						count++;
					}
				}
				if (prev !== body) prev.update(dt * (PX_TENTACLE_ENEMIES - count), difficulty);
			}
			// the body cannot die while a tentacle lives
			const health = ENEMY_PARAMS[body.type].health;
			if (body.life < health) body.life = health;
		} else {
			body.update(dt, difficulty);
		}
	}
}

// ---- level 2 ----

const BALLS = 16;

export class BallsOfFury extends Boss {
	constructor() {
		super(60 * 3);
		this.phony = new Enemy();
		this.phony.life = 0;
		this.initiate();
	}

	doInitiate() {
		this.hasBeamed = false;
		this.isSwarm = false;
		this.stateTime = 0;
		this.t = 0;
		this.added = 0;
		this.enemies = new Array(BALLS).fill(this.phony);
		this.swarm = Array.from({ length: BALLS }, () => ({ x: 0, y: 0 }));
		this.maxLife = 0;
	}

	addEnemy(e) {
		const ix = this.added;
		this.enemies[ix] = e;
		e.setAlive(ix === 0 ? T.BallBoss : T.Ball, 0, 1, -1, ix, ix === 0 || ix % 4 === 0);
		// the original means to multiply the life here, but throws the result away ("m_life * 10;")
		this.maxLife += e.life;
		this.added++;
		return this.added !== BALLS;
	}

	isAlive() {
		for (let i = 0; i < BALLS; i++) {
			if (this.enemies[i].isAlive()) return true;
			this.enemies[i] = this.phony;
		}
		return false;
	}

	getLifeLeft() {
		if (!this.isAlive()) return 0;
		return this.enemies.reduce((sum, e) => sum + e.life, 0) / this.maxLife;
	}

	setCenterBall() {
		const p = this.enemies[0].pos;
		p.x = cos(this.t) * (WIDTH - 100) * 0.5 + WIDTH * 0.5;
		p.y = sin(this.t * PI_DOUBLE) * 100 + 150;
		this.enemies[0].angle = PI;
	}

	doBall() {
		const c = this.enemies[0].pos;
		for (let i = 1; i < BALLS; i++) {
			const e = this.enemies[i];
			if (e.isAlive()) {
				const angle = this.t + i * PI_DOUBLE / (BALLS - 1);
				e.pos.x = cos(angle) * 65 + c.x;
				e.pos.y = sin(angle) * 65 + c.y;
				e.angle = atan2(c.x - e.pos.x, c.y - e.pos.y);
			}
		}
	}

	/** Where ball i hovers while the balls swarm. */
	getSwarmPos(i) {
		const angle = this.t + i * PI_DOUBLE / (BALLS - 1);
		return { x: this.swarm[i].x + cos(angle * 8) * 40, y: this.swarm[i].y + sin(angle * 8) * 20 };
	}

	/** Moves the balls from the ring (0) to the swarm (1). */
	blendToSwarm(amount) {
		this.setCenterBall();
		this.doBall();
		for (let i = 0; i < BALLS; i++) {
			const e = this.enemies[i];
			if (e.isAlive()) {
				const goal = this.getSwarmPos(i);
				e.pos.x += (goal.x - e.pos.x) * amount;
				e.pos.y += (goal.y - e.pos.y) * amount;
			}
		}
	}

	doUpdate(dt, playerPos, isAgressive, difficulty) {
		this.stateTime += dt;
		this.t += dt;

		if (this.stateTime < 1) {
			this.setCenterBall();
			const p = this.enemies[0].pos;
			p.x += (400 - p.x) * (1 - this.stateTime);
			p.y -= (1 - this.stateTime) * 250;
			this.doBall();
		} else if (!this.isSwarm) {
			this.setCenterBall();
			this.doBall();
			if (this.stateTime > 3 && !this.hasBeamed) {
				this.hasBeamed = true;
				this.enemies[0].beam.setAlive(1.5, 20);
				this.enemies[0].beam.angle = -PI_HALF;
			}
			if (this.stateTime > 5) {
				this.isSwarm = true;
				for (const s of this.swarm) {
					s.x = rng.next() % (WIDTH - 100) + 50;
					s.y = rng.next() % (HEIGHT - 50) * 0.5 + 25;
				}
			}
		}

		if (this.isSwarm) {
			const swarmTime = this.stateTime - 5;
			if (swarmTime < 1) {
				this.blendToSwarm(swarmTime);
			} else if (swarmTime < 4) {
				for (let i = 0; i < BALLS; i++) {
					const e = this.enemies[i];
					if (e.isAlive()) {
						const goal = this.getSwarmPos(i);
						e.pos.x = goal.x;
						e.pos.y = goal.y;
						e.angle = atan2(playerPos.x - e.pos.x, playerPos.y - e.pos.y);
					}
				}
			} else {
				this.blendToSwarm(Math.max(1 - (swarmTime - 4), 0));
			}
			if (this.stateTime > 10) {
				this.isSwarm = false;
				this.hasBeamed = false;
				this.stateTime = 1;
			}
		}

		let hasDefences = false;
		for (let i = 1; i < BALLS; i++) {
			const e = this.enemies[i];
			e.update(dt, difficulty);
			e.scale = 1;
			if (e.isAlive()) {
				hasDefences = true;
				e.hasShield = !this.isSwarm;
			} else {
				this.enemies[i] = this.phony;
			}
		}

		const center = this.enemies[0];
		if (hasDefences) center.life = ENEMY_PARAMS[T.BallBoss].health;
		center.update(dt, difficulty);
		if (center.isAlive()) {
			center.scale = 1;
			center.hasShield = this.isSwarm;
		} else {
			this.enemies[0] = this.phony;
		}
	}
}

// ---- level 3 ----

const SW_ENEMIES = 21;

export class ShockWaveBoss extends Boss {
	constructor() {
		super(60 * 3);
		this.phony = new Enemy();
		this.phony.life = 0;
		this.initiate();
	}

	doInitiate() {
		this.added = 0;
		this.t = 0;
		this.enemies = new Array(SW_ENEMIES).fill(this.phony);
		this.maxLife = 0;
	}

	addEnemy(e) {
		const ix = this.added;
		this.enemies[ix] = e;
		e.setAlive(T.Shock, 0, 1, -1, ix, ix % 4 === 0);
		e.gun = new ShockWaveGun();
		e.scale = 0.75;
		e.pos.x = ix * (WIDTH / SW_ENEMIES);
		e.pos.y = -100;
		this.maxLife += e.life;
		this.added++;
		return this.added !== SW_ENEMIES;
	}

	getLifeLeft() {
		if (!this.isAlive()) return 0;
		return this.enemies.reduce((sum, e) => sum + e.life, 0) / this.maxLife;
	}

	doUpdate(dt, playerPos, isAgressive, difficulty) {
		const centerX = WIDTH / 2;
		const centerY = this.t > 1 ? HEIGHT / 2 : -250 + this.t * (250 + HEIGHT / 2);

		for (let i = 0; i < SW_ENEMIES; i++) {
			this.enemies[i].scale = 1;
			if (!this.enemies[i].isAlive()) this.enemies[i] = this.phony;
		}

		this.t += dt;
		for (let i = 0; i < SW_ENEMIES; i++) {
			const e = this.enemies[i];
			if (e.isAlive()) {
				const offset = i * PI_DOUBLE / SW_ENEMIES;
				const radius = 50 + sin(this.t * 0.75 + offset * 3) * 100 + 75;
				e.pos.x = cos(this.t * 0.7 + offset) * radius + centerX;
				e.pos.y = sin(this.t * 0.7 + offset) * radius + centerY;
				e.angle = sin(this.t) * 3.14 + offset;
				e.update(dt, difficulty);
			}
		}
	}
}

// ---- level 4 and 9: a body with springy tentacles ----

const TENTACLE_ENEMIES = 20;

/** The tentacles of YellyBoss and SquidBoss: chains of enemies that are drawn towards a target. */
class TentacleBoss extends Boss {
	constructor(timeToLive, bodyEnemies, tentacles) {
		super(timeToLive);
		this.bodyEnemies = bodyEnemies;
		this.tentacles = tentacles;
		this.count = bodyEnemies + tentacles * TENTACLE_ENEMIES;
		// function statics in the original: they are not reset with the boss
		this.deathTimer = 0;
		this.simulationTime = 0;
	}

	doInitiate() {
		this.enemies = new Array(this.count).fill(null);
		this.speeds = Array.from({ length: this.tentacles * TENTACLE_ENEMIES }, () => ({ x: 0, y: 0 }));
		this.t = 0;
		this.damage = this.getMaxDamage();
		this.added = 0;
	}

	isAlive() {
		if (this.added <= 0) return false;
		return this.damage > 0 || super.isAlive();
	}

	getTentacle(tIx, i) { return this.enemies[this.bodyEnemies + TENTACLE_ENEMIES * tIx + i]; }

	/** Lets the tip of every tentacle aim and shoot; returns true if a tentacle has at least two parts left. */
	updateTips(dt, difficulty) {
		let hasLiveTentacle = false;
		const lives = (tIx, i) => { const e = this.getTentacle(tIx, i); return e !== null && e.isAlive(); };
		for (let tIx = 0; tIx < this.tentacles; tIx++) {
			let lastIx = TENTACLE_ENEMIES - 1;
			while (lastIx >= 0 && !lives(tIx, lastIx)) lastIx--;
			if (lastIx <= 0) continue;
			let prevIx = lastIx - 1;
			while (prevIx >= 0 && !lives(tIx, prevIx)) prevIx--;
			if (prevIx < 0) continue;
			const last = this.getTentacle(tIx, lastIx), prev = this.getTentacle(tIx, prevIx);
			last.angle = atan2(last.pos.x - prev.pos.x, last.pos.y - prev.pos.y);
			last.update(dt * 4, difficulty);
			hasLiveTentacle = true;
		}
		return hasLiveTentacle;
	}

	/** The tentacles have a fixed step of their own already in the original. */
	simulate(dt, scale, playerPos) {
		const step = 0.005;
		this.simulationTime += dt;
		while (this.simulationTime >= step) {
			this.simulateTentacles(step, scale, playerPos);
			this.simulationTime -= step;
		}
	}

	simulateTentacles(dt, scale, playerPos) {
		const dir = { x: 0, y: 0 };
		for (let tIx = 0; tIx < this.tentacles; tIx++) {
			const first = this.getTentacle(tIx, 0);
			if (first === null) continue;
			this.placeRoot(tIx, first.pos);
			let baseX = first.pos.x, baseY = first.pos.y;

			for (let i = 0; i < TENTACLE_ENEMIES - 1;) {
				const e = this.getTentacle(tIx, i);
				if (e.isAlive()) {
					baseX = e.pos.x;
					baseY = e.pos.y;
				}
				let nextIx = i + 1;
				while (nextIx < TENTACLE_ENEMIES && !this.getTentacle(tIx, nextIx).isAlive()) nextIx++;
				if (nextIx === TENTACLE_ENEMIES) break;

				const next = this.getTentacle(tIx, nextIx);
				const dx = next.pos.x - baseX, dy = next.pos.y - baseY;
				const len = Math.sqrt(dx * dx + dy * dy);
				let forceX = 0, forceY = 0;
				if (len !== 0) {	// a spring to the part before
					const f = (len - 10) * (7000 + cos(this.t * 3 + tIx) * 2000);
					forceX -= dx / len * f;
					forceY -= dy / len * f;
				}
				this.getPull(tIx, next, playerPos, dir);
				const speed = this.speeds[nextIx + TENTACLE_ENEMIES * tIx];
				speed.x = (forceX + dir.x) * dt;
				speed.y = (forceY + dir.y) * dt;
				i = nextIx;
			}

			for (let i = 0; i < TENTACLE_ENEMIES; i++) {
				const e = this.getTentacle(tIx, i);
				if (!e.isAlive()) continue;
				const speed = this.speeds[i + TENTACLE_ENEMIES * tIx];
				e.oldPos.x = e.pos.x; e.oldPos.y = e.pos.y;
				speed.x -= speed.x * 0.1 * dt;
				speed.y -= speed.y * 0.1 * dt;
				if (speed.x * speed.x + speed.y * speed.y > 800 * 800) setLength(speed, 800);
				e.pos.x += speed.x * dt;
				e.pos.y += speed.y * dt + this.gravity * dt;
				e.scale = this.getTentacleScale(tIx, i) * scale;
			}
		}
	}
}

const YELLY_BODY = [
	{ x: 0, y: -8, scale: 1.4 },
	{ x: -25, y: 6.5, scale: 0.8 }, { x: 25, y: 6.5, scale: 0.8 },
	{ x: -40, y: 15, scale: 0.5 }, { x: 40, y: 15, scale: 0.5 },
	{ x: -50, y: 20, scale: 0.3 }, { x: 50, y: 20, scale: 0.3 },
	{ x: -54, y: 26, scale: 0.2 }, { x: 54, y: 26, scale: 0.2 },
];
const YELLY_OFFSETS = [-60, -30, 0, 30, 60];

export class YellyBoss extends TentacleBoss {
	constructor() { super(60 * 4, YELLY_BODY.length, 5); this.gravity = 20; this.initiate(); }

	doInitiate() {
		super.doInitiate();
		this.radius = 1;
		this.maxTentacleLife = 0;
	}

	getMaxDamage() { return this.bodyEnemies * 20; }

	getLifeLeft() {
		if (!this.isAlive()) return 0;
		let life = this.damage;
		for (let i = this.bodyEnemies; i < this.count; i++) {
			const e = this.enemies[i];
			if (e !== null && e.life > 0) life += e.life;
		}
		return life / (this.getMaxDamage() + this.maxTentacleLife);
	}

	addEnemy(e) {
		const ix = this.added;
		if (ix < this.count) {
			this.enemies[ix] = e;
			e.setAlive(T.Shock, 0, 1, -1, ix, false);
			e.life = 10;
			if (ix < this.bodyEnemies) {
				e.gun = ix === 0 ? new SlowRotating4WayGun() : new Rotating4WayGun();
				e.gun.reset();
			} else {
				e.gun = new DirGun();
				e.life = 2;
				e.doDropEnergy = ix % 4 === 0;
				this.maxTentacleLife += e.life;
			}
			this.added++;
			return true;
		}
		// give the tentacles good starting values
		const origin = { x: 0, y: 0 };
		this.doUpdate(0.1, origin, false, 1);
		for (let i = 0; i < 100; i++) this.simulateTentacles(0.2, 0, origin);
		return false;
	}

	placeRoot(tIx, pos) {
		const body = this.enemies[0].pos;
		pos.x = body.x + YELLY_OFFSETS[tIx] + cos(this.t * 3) * YELLY_OFFSETS[tIx] * 0.5;
		pos.y = body.y + 50;
	}

	getPull(tIx, e, playerPos, dir) {
		dir.x = playerPos.x - e.pos.x;
		dir.y = playerPos.y - e.pos.y;
		setLength(dir, 5000 + 9500 + sin(this.t * 3 + tIx) * 5000);
	}

	getTentacleScale(tIx, i) { return 0.2 + cos(this.t * 3 + tIx + (i + this.bodyEnemies) * 0.02) * 0.1; }

	doUpdate(dt, playerPos, isAgressive, difficulty) {
		const damage = this.damage, maxDamage = this.getMaxDamage();
		this.deathTimer -= dt;

		const maxScale = 0.9;
		const scale = Math.min(this.t * 0.3, 1) * maxScale;
		this.t += dt;

		if (damage <= 0) {	// dying: three parts of the body explode at a time
			if (this.deathTimer < 0) {
				this.deathTimer = 0.1;
				let killed = 0;
				for (let i = 0; i < this.bodyEnemies && killed < 3; i++) {
					if (this.enemies[i] !== null) {
						this.enemies[i].kill(true);
						this.enemies[i] = null;
						killed++;
					}
				}
			}
			return;
		}

		const yScale = abs(cos(this.t * 0.5) * 0.5) + 1.5;
		const xScale = abs(cos(this.t * 1.5) * 0.5) + 1.5;
		const y = HEIGHT * 0.5 * (1 - this.radius) +
			((cos(this.t * 0.1 + PI) * 150 + 250) + cos(this.t * 3) * 100) * this.radius;
		const x = WIDTH * 0.5 - (cos(this.t * 0.5) * (500 - y) * sin(this.t * 0.3)) * this.radius;

		for (let i = 0; i < this.bodyEnemies; i++) {
			const e = this.enemies[i];
			if (e !== null) {
				e.pos.x = x + YELLY_BODY[i].x * xScale * scale;
				e.pos.y = y + YELLY_BODY[i].y * yScale * scale;
				e.scale = YELLY_BODY[i].scale * yScale * scale;
			}
		}

		if (damage < idiv(maxDamage, 3)) {	// madder: goes to the middle and shoots with its sides
			this.radius -= dt;
			if (this.radius < 0) {
				this.radius = 0;
				if (scale >= maxScale) {
					for (const i of [this.bodyEnemies - 1, this.bodyEnemies - 2]) {
						if (this.enemies[i] !== null) this.enemies[i].update(dt, 1);
					}
				}
			}
		} else if (damage < idiv(maxDamage, 4) * 3) {	// mad
			if (scale >= maxScale && this.enemies[0] !== null) this.enemies[0].update(dt, 1);
		}

		const hasLiveTentacle = this.updateTips(dt, difficulty);
		this.simulate(dt, scale, playerPos);

		// the body can only be hurt when the tentacles are gone
		for (let i = 0; i < this.bodyEnemies; i++) {
			const e = this.enemies[i];
			if (e !== null && e.life < 10) {
				e.life = 10;
				if (!hasLiveTentacle) this.damage--;
			}
		}
	}
}

// ---- level 5 ----

const DM_BODY = 1, DM_GUNS = 7, DM_BULLETS = 64, DM_START = DM_BODY + DM_GUNS;
const DM_ENEMIES = DM_START + DM_BULLETS, DM_LIFE = 2000;
const Wave = { Sphere: 0, DoubleSphere: 1, LinesCCW: 2, Lines: 3, Count: 4 };

export class DanMakuBoss extends Boss {
	constructor() { super(60 * 7); this.initiate(); }

	doInitiate() {
		this.enemies = new Array(DM_ENEMIES).fill(null);
		this.added = 0;
		this.t = 0;
		this.gunPauseTime = 0;
		this.angle = 0;
		this.waveTime = 0;
		this.wave = Wave.Sphere;
	}

	addEnemy(e) {
		const ix = this.added;
		this.enemies[ix] = e;
		if (ix < DM_BODY) {
			e.setAlive(T.Shock, 0, 1.5, -1, 0, false);
			e.gun = new NullGun();
			e.life = DM_LIFE;
		} else if (ix < DM_START) {
			e.setAlive(T.Shock, 0, 0.25, -1, 0, false);
			e.gun = new DirGun();
		} else {
			e.setAlive(T.Shock, 0, 0.25, -1, 0, ix % 4 === 0);
			e.life = 0;
			e.gun = new NullGun();
		}
		this.added++;
		return this.added < DM_ENEMIES;
	}

	isAlive() {
		if (this.enemies[0] !== null && !this.enemies[0].isAlive()) {
			for (let i = 0; i < DM_ENEMIES; i++) {
				if (this.enemies[i] !== null) this.enemies[i].kill(i < DM_START);
				this.enemies[i] = null;
			}
			return false;
		}
		return this.enemies[0] !== null;
	}

	getLifeLeft() { return this.isAlive() ? this.enemies[0].life / DM_LIFE : 0; }

	doGuns(gunCount, dt, rotFactor, rotSpeed, pause, rateOfFire, difficulty) {
		const body = this.enemies[0];
		let i = DM_BODY;
		for (; i < DM_BODY + gunCount; i++) {
			const e = this.enemies[i];
			if (!e.isAlive()) e.life = 10;
			this.angle += dt * cos(rotFactor) * rotSpeed;
			const angle = this.angle + (i - DM_BODY) * PI_DOUBLE / gunCount;
			e.pos.x = cos(angle) * 10 + body.pos.x;
			e.pos.y = sin(angle) * 10 + body.pos.y;
			e.angle = -(angle + PI_HALF + PI);
			if (this.t - this.gunPauseTime > 1 && (cos(this.t) < -pause || cos(this.t) > pause)) {
				e.update(dt * rateOfFire, difficulty);
			}
		}
		for (; i < DM_START; i++) this.enemies[i].life = -1;
	}

	doUpdate(dt, playerPos, isAgressive, difficulty) {
		this.t += dt;
		const body = this.enemies[0];
		if (body !== null && body.isAlive()) {
			body.pos.x = WIDTH / 2;
			body.pos.y = 200;
			body.update(dt, difficulty);
		}

		// the original keeps using the timer from before a change of wave for the rest of the step
		const waveTimer = this.t - this.waveTime;
		if (waveTimer > 10) {
			for (let i = DM_START; i < DM_ENEMIES; i++) {
				if (!this.enemies[i].isAlive()) this.enemies[i].life = 5;
			}
			this.waveTime = this.t;
			this.wave = (this.wave + 1) % Wave.Count;
			if (this.wave === Wave.DoubleSphere || this.wave === Wave.Lines) this.gunPauseTime = this.t;
		}

		switch (this.wave) {
			case Wave.DoubleSphere:
			case Wave.LinesCCW:
				this.doGuns(3, dt, this.t * 0.5, 0.25, 0, 25, difficulty);
				break;
			case Wave.Lines:
				this.doGuns(4, dt, this.t * 0.5, 0.25, 0, 25, difficulty);
				break;
			default:
				this.doGuns(7, dt, this.t * 3, 0.25, 0.2, 8, difficulty);
		}

		const put = (e, angle, radius) => {
			e.pos.x = cos(angle) * radius + body.pos.x;
			e.pos.y = sin(angle) * radius + body.pos.y;
		};
		let i = DM_START;
		switch (this.wave) {
			case Wave.DoubleSphere:
				for (; i < DM_START + 16; i++) put(this.enemies[i], (i - DM_START) * PI_DOUBLE / 16, waveTimer * 70);
				if (waveTimer > 1) {
					for (; i < DM_START + 32; i++) {
						put(this.enemies[i], (i - DM_START) * PI_DOUBLE / 16, (waveTimer - 1) * 80);
					}
				}
				break;
			case Wave.LinesCCW:
			case Wave.Lines: {
				const ccw = this.wave === Wave.LinesCCW ? -1 : 1;
				for (; i < DM_ENEMIES; i++) {
					const line = idiv(i - DM_START, 8);
					const time = waveTimer - (i - DM_START) * 0.1;
					if (time > 0) {
						put(this.enemies[i], (line * PI_DOUBLE / 8 + time + this.waveTime) * ccw, time * 150);
					}
				}
				break;
			}
			default:
				for (; i < DM_START + 16; i++) put(this.enemies[i], (i - DM_START) * PI_DOUBLE / 16, waveTimer * 60);
		}
		// unused ones wait outside the screen
		for (; i < DM_ENEMIES; i++) this.enemies[i].pos.x = this.enemies[i].pos.y = -500;
	}
}

// ---- level 6 ----

const BB_CORNERS = 4, BB_SIDES = 8, BB_ENEMIES = BB_CORNERS + BB_SIDES + 1;
const BB_MAX_LIFE = 100 * BB_SIDES + 200 * BB_CORNERS + 30;
const BB_ANGLES = [0, 0, 0, 0, 0, 0, PI_HALF, PI_HALF, PI, PI, PI + PI_HALF, PI + PI_HALF, 0];
const BB_POSITIONS = [
	[-85, 85], [85, 85], [-85, -85], [85, -85],
	[-25, 75], [25, 75], [75, -25], [75, 25], [-25, -75], [25, -75], [-75, -25], [-75, 25],
	[0, 0],
];

export class BeamBoss extends Boss {
	constructor() { super(60 * 5); this.initiate(); }

	doInitiate() {
		this.enemies = new Array(BB_ENEMIES).fill(null);
		this.added = 0;
		this.angle = 0;
		this.beamTimer = 3;
	}

	addEnemy(e) {
		const ix = this.added;
		if (ix >= BB_ENEMIES) return false;
		if (ix < BB_CORNERS) {
			e.setAlive(T.Shock, 0, 1, -1, 0, true);
			e.life = 200;
			e.gun = new NullGun();
		} else if (ix < BB_CORNERS + BB_SIDES) {
			e.setAlive(T.Pill, 0, 1.5, -1, 0, true);
			e.life = 100;
		} else {
			e.setAlive(T.Shock, 0, 2, -1, 0, true);
			e.life = 200;
			e.gun = new CloudGun();
		}
		this.enemies[ix] = e;
		this.added++;
		return true;
	}

	getLifeLeft() { return this.enemies.reduce((sum, e) => sum + Math.max(e.life, 0), 0) / BB_MAX_LIFE; }

	doUpdate(dt, playerPos, isAgressive, difficulty) {
		this.angle += dt * 0.5;
		this.beamTimer -= dt;
		const c = cos(this.angle), s = sin(this.angle);
		const x = WIDTH * 0.5 + cos(-this.angle) * 100;
		const y = HEIGHT * 0.25 + sin(-this.angle) * 50 + 40;
		let didBeam = false;

		for (let i = 0; i < BB_ENEMIES; i++) {
			const e = this.enemies[i];
			const [px, py] = BB_POSITIONS[i];
			e.pos.x = c * px - s * py + x;
			e.pos.y = c * py + s * px + y;
			e.angle = BB_ANGLES[i] - this.angle + PI_HALF;
			if (i < BB_CORNERS) {
				e.beam.angle = atan2(y - e.pos.y, x - e.pos.x);
				if (!e.beam.isAlive() && this.beamTimer < 0) {
					e.beam.setAlive(3, 5);
					didBeam = true;
				}
			}
			e.update(dt, difficulty);
		}
		if (didBeam) this.beamTimer = 5;
	}
}

// ---- level 7 ----

const SNAKE_ENEMIES = 99;
/** The life of each part depends on how long its snake is. */
const snakeLife = segments => idiv(segments, 3) + 1;

export class SnakeBoss extends Boss {
	constructor() { super(60 * 8); this.initiate(); }

	doInitiate() {
		this.enemies = new Array(SNAKE_ENEMIES).fill(null);
		this.speeds = Array.from({ length: SNAKE_ENEMIES }, () => ({ x: 0, y: 0 }));
		this.added = 0;
	}

	addEnemy(e) {
		if (this.added < SNAKE_ENEMIES) {
			this.enemies[this.added] = e;
			e.setAlive(T.Shock2, 0, 0.5, -1, this.added, true);
			e.life = SNAKE_ENEMIES * 1000;	// is lowered in the update
			this.added++;
			return true;
		}
		const center = { x: WIDTH * 0.5, y: HEIGHT * 0.5 };
		for (let i = 0; i < 1000; i++) this.doUpdate(0.1, center);
		return false;
	}

	getLifeLeft() {
		let life = 0;
		for (const e of this.enemies) if (e !== null && e.isAlive()) life += e.life;
		return life / (SNAKE_ENEMIES * snakeLife(SNAKE_ENEMIES));
	}

	doUpdate(dt, playerPos) {
		// a shot snake splits: every part after a gap is a new head
		const parts = this.enemies.filter(e => e !== null);
		const heads = [];
		let doHead = true;
		for (const e of parts) {
			if (e.isAlive()) {
				if (doHead) heads.push(e);
				doHead = false;
			} else {
				doHead = true;
			}
		}

		doHead = true;
		let scale = 0.5, segments = 0;
		const force = { x: 0, y: 0 };
		for (let i = 0; i < parts.length; i++) {
			const e = parts[i];
			if (!e.isAlive()) {
				doHead = true;
				continue;
			}
			e.hasShield = false;
			if (doHead) {
				doHead = false;
				e.doDropEnergy = false;
				segments = 0;
				while (i + segments < parts.length && parts[i + segments].isAlive()) segments++;
				e.hasShield = segments > 1;
				scale = Math.max(segments * 0.01, 0.2);
				e.scale = scale;
				e.life = Math.min(e.life, snakeLife(segments));

				const speed = this.speeds[i];
				for (let n = 0; n < 10; n++) {
					force.x = playerPos.x - e.pos.x;
					force.y = playerPos.y - e.pos.y;
					setLength(force, 75);
					for (const h of heads) {	// the heads keep away from each other
						if (h === e) continue;
						const dx = e.pos.x - h.pos.x, dy = e.pos.y - h.pos.y;
						const len2 = dx * dx + dy * dy;
						if (len2 < 81 * 81 && len2 > 0) {
							force.x += dx / len2 * 81 * 32;
							force.y += dy / len2 * 81 * 32;
						}
					}
					speed.x += force.x / (7 * scale) * dt;
					speed.y += force.y / (7 * scale) * dt;
					if (speed.x * speed.x + speed.y * speed.y > 100 * 100) setLength(speed, 100);
					e.pos.x += speed.x * dt * 0.5;
					e.pos.y += speed.y * dt * 0.5;
				}
			} else {	// follows the part before
				const prev = parts[i - 1];
				const dir = setLength({ x: e.pos.x - prev.pos.x, y: e.pos.y - prev.pos.y }, 13);
				e.pos.x = prev.pos.x + dir.x;
				e.pos.y = prev.pos.y + dir.y;
				e.life = Math.min(e.life, snakeLife(segments));
				e.doDropEnergy = segments > 3;
				e.scale = Math.max(scale * e.life / snakeLife(segments), 0.1);
			}
		}
	}
}

// ---- level 8 ----

const TWIN_PARTS = 5, TWIN_LIFE = 800;
/** When each of the two bodies fires its four beams, for how long and how fast it turns. */
const TWIN_KEYS = [
	[
		{ time: 3, ttl: 6, speed: -1 }, { time: 16, ttl: 6, speed: 1 }, { time: 18, ttl: 2, speed: -1 },
		{ time: 20, ttl: 2, speed: 1 }, { time: 23, ttl: 5.5, speed: -0.5 },
	], [
		{ time: 9, ttl: 6, speed: 1 }, { time: 16, ttl: 6, speed: -1 }, { time: 18, ttl: 2, speed: 1 },
		{ time: 20, ttl: 2, speed: -1 }, { time: 23, ttl: 5.5, speed: -1 },
	],
];
const TWIN_CYCLE = Math.max(...TWIN_KEYS.flat().map(k => k.time + k.ttl)) + 1;

export class TwinBoss extends Boss {
	constructor() { super(60 * 3); this.initiate(); }

	doInitiate() {
		this.enemies = new Array(2 * TWIN_PARTS).fill(null);
		this.added = 0;
		this.keyTime = 0;
		this.restartKeys();
	}

	restartKeys() {
		this.triggered = TWIN_KEYS.map(keys => keys.map(() => false));
		this.beamSpeeds = TWIN_KEYS.map(keys => keys[0].speed);
	}

	addEnemy(e) {
		if (this.added >= 2 * TWIN_PARTS) return false;
		this.enemies[this.added] = e;
		this.added++;
		e.setAlive(T.Shock, 0, 1, -1, this.added, true);
		e.life = TWIN_LIFE / 2;
		e.angle = 0;
		e.gun = new NullGun();
		return true;
	}

	getLifeLeft() {
		let life = 0;
		for (const e of [this.enemies[0], this.enemies[TWIN_PARTS]]) if (e !== null && e.isAlive()) life += e.life;
		return life / TWIN_LIFE;
	}

	doUpdate(dt, playerPos, isAgressive, difficulty) {
		this.keyTime += dt;
		while (this.keyTime > TWIN_CYCLE) {
			this.keyTime -= TWIN_CYCLE;
			this.restartKeys();
			this.enemies[0].angle = this.enemies[TWIN_PARTS].angle = 0;
		}

		for (let b = 0; b < 2; b++) {
			const body = this.enemies[b * TWIN_PARTS];
			const keyIx = TWIN_KEYS[b].findIndex((k, i) => k.time < this.keyTime && !this.triggered[b][i]);
			if (keyIx >= 0) {
				this.triggered[b][keyIx] = true;
				this.beamSpeeds[b] = TWIN_KEYS[b][keyIx].speed;
			}

			if (body.isAlive()) {
				body.angle += dt * this.beamSpeeds[b];
				body.pos.x = b === 0 ? 200 : 600;
				body.pos.y = 300;
			}

			for (let i = 1; i < TWIN_PARTS; i++) {
				const e = this.enemies[i + b * TWIN_PARTS];
				if (!e.isAlive()) continue;
				const angle = (i - 1) / (TWIN_PARTS - 1) * PI_DOUBLE + body.angle;
				e.scale = 0.25;
				e.pos.x = cos(angle) * 15 + body.pos.x;
				e.pos.y = sin(angle) * 15 + body.pos.y;
				e.angle = angle;
				e.beam.angle = angle;
				if (keyIx >= 0 && !e.doBeam()) e.beam.setAlive(TWIN_KEYS[b][keyIx].ttl, 5);
				e.update(dt, difficulty);
				if (!body.isAlive()) e.kill(true);
			}
		}
	}
}

// ---- level 9 ----

/** One gun that changes between six others. */
class SquidGun extends Gun {
	constructor() {
		super();
		this.guns = {
			none: new NullGun(), slow4Way: new SlowRotating4WayGun(), funky4Way: new FunkyRotating4WayGun(),
			triShot: new TriShotDirGun(), cloud: new CloudGun(), center: new InvShockWaveGun(),
		};
		for (const gun of Object.values(this.guns)) gun.reset();
		this.guns.cloud.shootTimer = 0;
		this.current = this.guns.none;
	}
	setGun(name) { this.current = this.guns[name]; }
	reset() { this.current.reset(); }
	update(dt) { this.current.update(dt); }
	doFire(playerPos, bullet, enemy) { return this.current.doFire(playerPos, bullet, enemy); }
}

/** x, y to be at, the time to get there, the gun to use meanwhile and its speed. */
const SQUID_FRAMES = [
	[400, 250, 1, 'none', 1], [400, 250, 4, 'funky4Way', 1],
	[200, 100, 2, 'cloud', 3], [200, 100, 4, 'triShot', 7],
	[200, 500, 5, 'cloud', 3], [200, 500, 2, 'cloud', 3],
	[200, 100, 1, 'cloud', 3], [200, 100, 4, 'slow4Way', 4],
	[400, 500, 5, 'cloud', 3], [400, 100, 1, 'cloud', 3], [400, 100, 4, 'slow4Way', 4],
	[700, 500, 5, 'cloud', 3], [700, 100, 1, 'cloud', 3], [700, 100, 4, 'slow4Way', 4], [700, 100, 4, 'triShot', 7],
	[750, 50, 2, 'center', 2], [750, 550, 2, 'center', 2], [50, 550, 2, 'center', 2], [50, 50, 2, 'center', 2],
	[750, 50, 2, 'center', 4],
	[50, 50, 1, 'center', 8], [750, 50, 1, 'center', 8], [50, 50, 1, 'center', 8], [50, 550, 1, 'center', 8],
	[50, 50, 1, 'center', 8], [50, 550, 1, 'center', 8], [750, 550, 1, 'center', 8], [50, 550, 1, 'center', 8],
	[750, 550, 1, 'center', 8], [750, 50, 1, 'center', 8], [750, 550, 1, 'center', 8], [750, 50, 1, 'center', 8],
];
const SQUID_BODY = [{ y: -10, scale: 1.6 }, { y: -30, scale: 1.3 }, { y: -50, scale: 1 }, { y: -65, scale: 0.7 }, { y: -77, scale: 0.4 }];
const SQUID_OFFSETS = [
	[-43, -50], [-40, -37], [-35, -22], [-25, -15], [-15, -7], [43, -50], [40, -37], [35, -22], [25, -15], [15, -7],
];
const SQUID_TARGETS = [
	[-300, -150], [-350, 0], [-290, 140], [-215, 215], [-120, 270],
	[300, -150], [350, 0], [290, 140], [215, 215], [120, 270],
];

export class SquidBoss extends TentacleBoss {
	constructor() { super(60 * 10, SQUID_BODY.length, 10); this.gravity = -20; this.initiate(); }

	doInitiate() {
		super.doInitiate();
		this.frameTime = 0;
		this.frameIx = 0;
	}

	getMaxDamage() { return this.count; }
	getLifeLeft() { return this.isAlive() ? this.damage / this.getMaxDamage() : 0; }

	addEnemy(e) {
		const ix = this.added;
		if (ix < this.count) {
			this.enemies[ix] = e;
			e.setAlive(T.Shock, 0, 1, -1, ix, false);
			e.life = 10;
			if (ix === 0) {
				e.gun = this.gun = new SquidGun();
			} else {
				e.gun = new NullGun();
				e.gun.reset();
				e.doDropEnergy = ix % 8 === 0;
				if (ix >= this.bodyEnemies) e.hasShield = true;
			}
			this.added++;
			return true;
		}
		this.enemies[0].pos.x = SQUID_FRAMES[0][0];
		this.enemies[0].pos.y = SQUID_FRAMES[0][1];
		for (let i = 0; i < 100; i++) this.simulateTentacles(0.2, 0, null);
		return false;
	}

	placeRoot(tIx, pos) {
		const body = this.enemies[0].pos;
		pos.x = body.x + SQUID_OFFSETS[tIx][0];
		pos.y = body.y + 50 + SQUID_OFFSETS[tIx][1];
	}

	getPull(tIx, e, playerPos, dir) {
		const body = this.enemies[0].pos;
		dir.x = SQUID_TARGETS[tIx][0] + body.x - e.pos.x;
		dir.y = SQUID_TARGETS[tIx][1] + body.y - e.pos.y;
		setLength(dir, 10000 + 9500 + sin(this.t * 3 + tIx) * 5000);
	}

	getTentacleScale(tIx, i) { return 0.2 + cos(this.t * 3 + (TENTACLE_ENEMIES - i - 1) * 0.2) * 0.1; }

	/** The body explodes first, then the tentacles from the inside out. */
	doDeath() {
		if (this.deathTimer >= 0) return;
		this.deathTimer = 0.1;
		const kill = i => {
			if (i < this.count && this.enemies[i] !== null) {
				this.enemies[i].kill(true);
				this.enemies[i] = null;
			}
		};
		if (this.enemies[0] !== null) {
			for (let i = 0; i < this.bodyEnemies; i++) kill(i);
			return;
		}
		let offset = 0;
		while (offset < this.count - this.bodyEnemies && this.enemies[this.bodyEnemies + offset] === null) offset++;
		for (let tIx = 0; tIx < this.tentacles; tIx++) kill(this.bodyEnemies + tIx * TENTACLE_ENEMIES + offset);
	}

	doUpdate(dt, playerPos, isAgressive, difficulty) {
		this.deathTimer -= dt;
		this.t += dt;
		if (this.damage <= 0) {
			this.doDeath();
			return;
		}

		const wobble = cos(this.t * 3) * 0.2;
		this.frameTime += dt;
		while (this.frameTime >= SQUID_FRAMES[this.frameIx][2]) {
			this.frameTime -= SQUID_FRAMES[this.frameIx][2];
			this.frameIx = (this.frameIx + 1) % SQUID_FRAMES.length;
		}
		const from = SQUID_FRAMES[(this.frameIx + SQUID_FRAMES.length - 1) % SQUID_FRAMES.length];
		const [toX, toY, time, gun, shootSpeed] = SQUID_FRAMES[this.frameIx];
		const u = sin(this.frameTime / time * PI_HALF);
		const x = from[0] + (toX - from[0]) * u, y = from[1] + (toY - from[1]) * u;

		this.gun.setGun(gun);
		for (let i = 0; i < this.bodyEnemies; i++) {
			const e = this.enemies[i];
			if (e !== null) {
				e.pos.x = x + wobble;
				e.pos.y = y + SQUID_BODY[i].y + wobble;
				e.scale = SQUID_BODY[i].scale + wobble;
			}
		}
		this.enemies[0].update(dt * shootSpeed, difficulty);

		this.updateTips(dt, difficulty);
		this.simulate(dt, 1, playerPos);

		for (const e of this.enemies) {
			if (e !== null && e.life < 10) {
				e.life = 10;
				this.damage--;
			}
		}
	}
}

// ---- level 10 ----

/** One small alien that follows the player and does no harm. */
export class FinalBoss extends Boss {
	constructor() { super(30); this.initiate(); }
	doInitiate() { this.enemies = [null]; this.t = 0; }
	isAlive() { return this.enemies[0] !== null; }
	addEnemy(e) {
		if (this.enemies[0] !== null) return false;
		this.enemies[0] = e;
		e.setAlive(T.Shock, 0, 0.3, -1, 0, false);
		e.life = 100;
		return true;
	}
	doUpdate(dt, playerPos, isAgressive) {
		this.t += dt;
		const e = this.enemies[0];
		e.pos.x = playerPos.x;
		e.pos.y = playerPos.y - (50 + sin(this.t * 1.2) * 10);
		e.hasShield = isAgressive;
	}
}
