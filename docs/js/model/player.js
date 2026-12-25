// Player.cpp and Missile.cpp.
import { WIDTH, HEIGHT, PLAYER_WIDTH, PLAYER_HEIGHT, PI_DOUBLE, rng, setLength } from './common.js';

export const Ability = { None: 0, RapidFire: 1, Regeneration: 2, SlowMotion: 3, Missiles: 4, Count: 5 };

/** Energy cost and the level (index) from which each ability can be used. */
export const ABILITIES = [
	{ cost: 0, level: 0 }, { cost: 3, level: 0 }, { cost: 2, level: 1 }, { cost: 2, level: 2 }, { cost: 2, level: 3 },
];

export const MAX_GUNS = 8;
const DEFAULT_ENERGY = 100;
const DEFAULT_SHIELD = 100;
const NEVER = 60 * 60 * 24;	// "24h game :P"

function makeGun(x, y, dx, dy) {
	return { pos: { x, y }, dir: setLength({ x: dx, y: dy }, 1) };
}

export class Player {
	constructor() {
		this.pos = { x: 0, y: 0 };
		this.dPos = { x: 0, y: 0 };		// cached input
		this.movement = { x: 0, y: 0 };
		this.wantFire = false;			// cached input
		this.useEnergy = false;			// cached input
		this.ability = Ability.RapidFire;
		this.score = 0;
		this.multiplier = 1;
		this.life = 0;
		this.shield = this.maxShield = DEFAULT_SHIELD;
		this.energy = this.maxEnergy = DEFAULT_ENERGY;
		this.weapon = 0;
		this.regenerationTimer = 0;
		this.lifeLostTime = NEVER;
		this.fireTime = 0.2;
		this.fireTimer = 0;
		this.guns = [
			makeGun(-6, -18, 0, -1), makeGun(6, -18, 0, -1),
			makeGun(0, -20, 0, -1),
			makeGun(-11, 0, -175, -900), makeGun(11, 0, 175, -900),
			makeGun(0, 19, 0, 1),
			makeGun(-20, 0, -1, 0), makeGun(20, 0, 1, 0),
		];
	}

	damage(amount, gameTime) {
		this.shield -= amount;
		this.multiplier = 1;
		if (this.shield < 0) {
			this.lifeLostTime = gameTime;
			this.useEnergy = false;
			this.wantFire = false;
			this.life--;
			return false;
		}
		return true;
	}

	toStart() {
		this.pos.x = WIDTH * 0.5;
		this.pos.y = HEIGHT - PLAYER_HEIGHT * 2;
	}

	nextLevel() {
		this.shield = this.maxShield;
		this.energy = this.maxEnergy;
		this.toStart();
		this.multiplier = 1;
	}

	restartLevel() {
		this.shield = this.maxShield;
		this.energy = this.maxEnergy;
		this.lifeLostTime = NEVER;
		this.toStart();
	}

	isActive(gameTime) { return this.life > 0 && gameTime - this.lifeLostTime < 0; }

	init(startingWeapon, lives) {
		this.toStart();
		this.dPos.x = this.dPos.y = 0;
		this.wantFire = false;
		this.life = lives;
		this.energy = this.maxEnergy = DEFAULT_ENERGY;
		this.shield = DEFAULT_SHIELD;
		this.weapon = startingWeapon;
		this.ability = Ability.RapidFire;
		this.lifeLostTime = NEVER;
		this.regenerationTimer = 0;
		this.multiplier = 1;
	}

	update(dt) {
		this.fireTimer -= dt;
		this.pos.x += this.dPos.x;
		this.pos.y += this.dPos.y;
		this.movement.x = this.dPos.x;
		this.movement.y = this.dPos.y;
		this.dPos.x = this.dPos.y = 0;

		if (this.useEnergy && this.ability === Ability.Regeneration) {
			this.regenerationTimer -= dt;
			if (this.regenerationTimer < 0) {
				const cost = ABILITIES[Ability.Regeneration].cost;
				if (this.energy > cost && this.shield < this.maxShield) {
					this.energy -= cost;
					this.shield++;
				}
				this.regenerationTimer = 0.1;
			}
		}
	}

	doFire(level) {
		if (!this.wantFire) return false;
		this.wantFire = false;
		if (this.fireTimer >= 0) return false;
		if (this.isUsingAbility(Ability.RapidFire, level)) {
			this.energy = Math.max(this.energy - ABILITIES[Ability.Regeneration].cost, 0);
			this.fireTimer = this.fireTime * 0.25;
			this.useEnergy = false;
		} else {
			this.fireTimer = this.fireTime;
		}
		return true;
	}

	canUseAbility(ability, level) { return level >= ABILITIES[ability].level; }

	isUsingAbility(ability, level) {
		return this.useEnergy && ability === this.ability && this.energy > 0 && this.canUseAbility(ability, level);
	}

	/** The number of missiles to fire: all energy is spent, and a full bar gives far more than a half. */
	doFireMissiles(level) {
		if (!this.isUsingAbility(Ability.Missiles, level)) return 0;
		const cost = ABILITIES[Ability.Regeneration].cost;
		const maxCount = DEFAULT_ENERGY / cost;
		let count = Math.trunc(this.energy / cost) / maxCount;
		count = count * count * maxCount;
		if (count > 0) this.energy = 0;
		return Math.trunc(count) + 1;
	}

	getBox(box) { box.x = this.pos.x; box.y = this.pos.y; box.w = PLAYER_WIDTH; box.h = PLAYER_WIDTH; }
}

export class Missile {
	constructor() {
		this.pos = { x: 0, y: 0 };
		this.oldPos = { x: 0, y: 0 };
		this.speed = { x: 0, y: 0 };
		this.enemy = null;
		this.time = -1;
	}

	fire(pos) {
		this.pos.x = pos.x; this.pos.y = pos.y;
		this.enemy = null;
		this.time = 2;
		const angle = (rng.next() % 1000) / 999 * PI_DOUBLE;
		this.speed.x = Math.cos(angle) * 200;
		this.speed.y = Math.sin(angle) * 200;
	}

	isAlive() { return this.time > 0; }
	kill() { this.time = -1; }

	update(dt, enemies, playerPos) {
		if (!this.isAlive()) return;
		this.time -= dt;

		if (this.enemy === null || !this.enemy.isAlive()) {
			const selectable = enemies.filter(e => e.isAlive() &&
				e.pos.x > -50 && e.pos.x < WIDTH + 50 && e.pos.y > -50 && e.pos.y < HEIGHT + 50);
			this.enemy = selectable.length > 0 ? selectable[rng.next() % selectable.length] : null;
		}

		this.oldPos.x = this.pos.x; this.oldPos.y = this.pos.y;
		const goalX = this.enemy ? this.enemy.pos.x : playerPos.x;
		const goalY = this.enemy ? this.enemy.pos.y : playerPos.y;
		const force = { x: 0, y: 0 };
		for (let i = 0; i < 11; i++) {
			force.x = goalX - this.pos.x;
			force.y = goalY - this.pos.y;
			setLength(force, 150);
			this.speed.x += force.x * dt;
			this.speed.y += force.y * dt;
			if (this.speed.x * this.speed.x + this.speed.y * this.speed.y > 100 * 100) setLength(this.speed, 100);
			this.pos.x += this.speed.x * dt;
			this.pos.y += this.speed.y * dt;
		}
	}

	getBox(box) { box.x = this.pos.x; box.y = this.pos.y; box.w = 5; box.h = 6; }
}
