// Bullet, Beam, the guns and Enemy (Bullet.cpp, Beam.cpp, Gun.cpp, Enemy.cpp).
import { WIDTH, HEIGHT, BULLET_SIZE, PI, PI_HALF, PI_QUARTER, PI_DOUBLE, rng, setLength } from './common.js';

export class Bullet {
	constructor() {
		this.pos = { x: 0, y: 0 };
		this.speed = { x: 0, y: 0 };
		this.age = -1;	// >= 0 is alive
	}
	isAlive() { return this.age >= 0; }
	kill() { this.age = -1; }
	spawn(x, y) { this.pos.x = x; this.pos.y = y; this.age = 0; }
	update(dt) {
		this.age += dt;
		this.pos.x += this.speed.x * dt;
		this.pos.y += this.speed.y * dt;
	}
	getBox(box) { box.x = this.pos.x; box.y = this.pos.y; box.w = BULLET_SIZE; box.h = BULLET_SIZE; }
	copyFrom(b) {
		this.pos.x = b.pos.x; this.pos.y = b.pos.y;
		this.speed.x = b.speed.x; this.speed.y = b.speed.y;
		this.age = b.age;
	}
}

const POWER_UP_TIME = 0.5;

export class Beam {
	constructor() { this.timer = -1; this.time = -1; this.angle = 0; this.width = 0; }
	update(dt) { this.timer -= dt; }
	isAlive() { return this.timer > 0; }
	isLethal() { return this.isAlive() && (this.time - this.timer) > POWER_UP_TIME; }
	setAlive(timeToLive, width) {
		this.timer = this.time = timeToLive + POWER_UP_TIME;
		this.width = width;
	}
	kill() { this.timer = -1; this.time = -1; }
	getNormalizedPowerupTimer() { return Math.min((this.time - this.timer) / POWER_UP_TIME, 1); }
}

function fireAt(bullet, enemy, playerPos, speed) {
	bullet.spawn(enemy.pos.x, enemy.pos.y);
	bullet.speed.x = playerPos.x - enemy.pos.x;
	bullet.speed.y = playerPos.y - enemy.pos.y;
	setLength(bullet.speed, speed);
}

export class Gun {
	constructor() { this.shootTimer = 0; }
	update(dt) { this.shootTimer -= dt; }
	reset() { this.shootTimer = rng.float() + 0.5; }
	/** Fills bullet and returns true when a bullet was fired; called until it returns false. */
	doFire() { return false; }
}

export class NullGun extends Gun {}

export class StandardGun extends Gun {
	doFire(playerPos, bullet, enemy) {
		if (this.shootTimer < 0) {
			this.shootTimer = rng.float() * 3 + 0.3;
			fireAt(bullet, enemy, playerPos, 150);
			return true;
		}
		return false;
	}
}

export class OneShotBombGun extends Gun {
	reset() {
		super.reset();
		this.time = 0.1 + rng.float() * 0.4;
	}
	doFire(playerPos, bullet, enemy) {
		if (enemy.t > this.time) {
			if (this.time < 0.5) {
				this.time += 0.1 + rng.float() * 0.3;
			} else {
				this.time = 2;
			}
			bullet.spawn(enemy.pos.x, enemy.pos.y);
			bullet.speed.x = 0;
			bullet.speed.y = 250;
			return true;
		}
		return false;
	}
}

/** The three guns that shoot four bullets in a rotating cross. */
class CrossGun extends Gun {
	constructor(pause, speed) {
		super();
		this.pause = pause;
		this.speed = speed;
		this.shootCounter = 0;
	}
	reset() {
		super.reset();
		this.shootCounter = 0;
		this.shootTimer = 0;
	}
	getAngle(enemy) { return 0; }
	doFire(playerPos, bullet, enemy) {
		if (this.shootTimer < 0) {
			if (this.shootCounter >= 4) {
				this.shootTimer = this.pause;
				this.shootCounter = 0;
				return false;
			}
			const angle = this.getAngle(enemy) + this.shootCounter * PI_HALF;
			bullet.spawn(enemy.pos.x, enemy.pos.y);
			bullet.speed.x = Math.cos(angle) * this.speed + enemy.pos.x - enemy.oldPos.x;
			bullet.speed.y = Math.sin(angle) * this.speed + enemy.pos.y - enemy.oldPos.y;
			this.shootCounter++;
			return true;
		}
		return false;
	}
}

export class Rotating4WayGun extends CrossGun {
	constructor() { super(0.2, 250); }
	getAngle(enemy) { return enemy.t * PI_DOUBLE * 2; }
}

export class SlowRotating4WayGun extends CrossGun {
	constructor() { super(0.1, 100); }
	getAngle(enemy) { return enemy.t * PI_DOUBLE; }
}

export class FunkyRotating4WayGun extends CrossGun {
	constructor() { super(0.05, 150); }
	reset() {
		super.reset();
		this.dirTime = 1;
		this.dir = 0.3;
		this.time = 0;
	}
	update(dt) {
		super.update(dt);
		this.dirTime -= dt;
		if (this.dirTime < 0) {
			this.dir *= -1;
			this.dirTime = 1;
		}
		this.time += dt * this.dir;
	}
	getAngle() { return this.time * PI_DOUBLE; }
}

/** Shoots away from the middle of the screen. */
export class ShockWaveGun extends Gun {
	constructor(sign = 1) { super(); this.sign = sign; this.shootTimer = 1; }
	reset() { this.shootTimer = 1; }
	doFire(playerPos, bullet, enemy) {
		if (this.shootTimer < 0) {
			this.shootTimer = 0.2;
			bullet.spawn(enemy.pos.x, enemy.pos.y);
			bullet.speed.x = (enemy.pos.x - WIDTH / 2) * this.sign;
			bullet.speed.y = (enemy.pos.y - HEIGHT / 2) * this.sign;
			setLength(bullet.speed, 300);
			return true;
		}
		return false;
	}
}

/** Shoots towards the middle of the screen. */
export class InvShockWaveGun extends ShockWaveGun {
	constructor() { super(-1); }
}

export class DirGun extends Gun {
	constructor() { super(); this.shootTimer = 1; }
	reset() { this.shootTimer = 1; }
	doFire(playerPos, bullet, enemy) {
		if (this.shootTimer < 0) {
			const angle = enemy.angle + PI_HALF;
			bullet.spawn(enemy.pos.x, enemy.pos.y);
			bullet.speed.x = Math.cos(angle + PI) * 300;
			bullet.speed.y = Math.sin(angle) * 300;
			this.shootTimer = 0.75;
			return true;
		}
		return false;
	}
}

export class TriShotDirGun extends Gun {
	reset() { this.shootTimer = 1; this.shootCounter = 0; }
	doFire(playerPos, bullet, enemy) {
		if (this.shootTimer < 0) {
			if (this.shootCounter < 2) {
				this.shootTimer = 0.2;
				this.shootCounter++;
			} else {
				this.shootTimer = 1;
				this.shootCounter = 0;
			}
			fireAt(bullet, enemy, playerPos, 350);
			return true;
		}
		return false;
	}
}

export class AimOffsetGun extends Gun {
	reset() { this.shootTimer = -10; }
	doFire(playerPos, bullet, enemy) {
		if (this.shootTimer <= -10) {	// first time after a reset
			this.shootTimer = 0.5 + enemy.startTime * 10;
			return false;
		}
		if (this.shootTimer < 0) {
			this.shootTimer = 2.5;
			fireAt(bullet, enemy, playerPos, 350);
			return true;
		}
		return false;
	}
}

const SPREAD_ANGLES = [-0.5, -0.4, 0.4, 0.5];

export class SpreadGun extends Gun {
	reset() { this.shootTimer = 1; this.firedBullets = 0; this.side = 0; }
	doFire(playerPos, bullet, enemy) {
		if (this.shootTimer < 0) {
			const angle = Math.atan2(playerPos.y - enemy.pos.y, playerPos.x - enemy.pos.x);
			const side = (this.side % 24) < 12 ? 0 : 2;
			// the third call reads one step further and its bullet is thrown away, as in the original
			const offset = SPREAD_ANGLES[Math.min(this.firedBullets + side, 3)];

			bullet.spawn(enemy.pos.x, enemy.pos.y);
			bullet.speed.x = Math.cos(angle + offset) * 800;
			bullet.speed.y = Math.sin(angle + offset) * 800;

			if (this.firedBullets < 2) {
				this.firedBullets++;
				return true;
			}
			this.side++;
			this.shootTimer = 0.15;
			this.firedBullets = 0;
		}
		return false;
	}
}

export class CloudGun extends Gun {
	constructor() { super(); this.reset(); }
	reset() { this.shootTimer = 7; this.firedBullets = 0; }
	doFire(playerPos, bullet, enemy) {
		if (this.shootTimer < 0) {
			const angle = Math.atan2(playerPos.y - enemy.pos.y, playerPos.x - enemy.pos.x);
			const speed = 100 + rng.next() % 50;
			const angleOffset = (rng.float() - 0.5) * PI_QUARTER;

			bullet.spawn(enemy.pos.x, enemy.pos.y);
			bullet.speed.x = Math.cos(angle + angleOffset) * speed;
			bullet.speed.y = Math.sin(angle + angleOffset) * speed;

			if (this.firedBullets < 37) {
				this.firedBullets++;
				this.shootTimer = rng.float() * 0.2;
			} else {
				this.reset();
			}
			return true;
		}
		return false;
	}
}

export const T = { Head: 0, Ball: 1, BallBoss: 2, Drone: 3, Segment: 4, Shock: 5, Spy: 6, Shock2: 7, Pill: 8, Count: 9 };

/** Half width, half height, health and gun of each enemy type. */
export const ENEMY_PARAMS = [
	{ w: 14.5, h: 14.5, health: 4, gun: Rotating4WayGun },
	{ w: 17.5, h: 12.5, health: 6, gun: DirGun },
	{ w: 27.5, h: 17.5, health: 12, gun: StandardGun },
	{ w: 10.0, h: 10.0, health: 1, gun: OneShotBombGun },
	{ w: 8.0, h: 11.0, health: 2, gun: StandardGun },
	{ w: 14.5, h: 14.5, health: 9, gun: InvShockWaveGun },
	{ w: 10.5, h: 10.5, health: 4, gun: TriShotDirGun },
	{ w: 14.5, h: 14.5, health: 9, gun: AimOffsetGun },
	{ w: 27.5, h: 17.5, health: 24, gun: SpreadGun },
];

export class Enemy {
	constructor() {
		this.life = 0;
		this.angle = 0;
		this.type = rng.next() % T.Count;
		this.gun = new ENEMY_PARAMS[this.type].gun();
		this.gun.reset();
		this.pos = { x: 0, y: 0 };
		this.oldPos = { x: 0, y: 0 };
		this.lastOffset = { x: 0, y: 0 };
		this.offset = { x: 0, y: 0 };
		this.scale = 1;
		this.waveIx = -1;		// the wave that spawned this enemy, -1 for a boss
		this.orderIx = 0;
		this.startTime = 0;
		this.t = 0;
		this.beam = new Beam();
		this.hasShield = false;
		this.doNotifyTarget = false;
		this.doDropEnergy = false;
	}

	isAlive() { return this.life > 0; }

	setAlive(type, time, scale, waveIx, orderIx, dropEnergy) {
		this.beam.kill();
		this.waveIx = waveIx;
		this.orderIx = orderIx;
		this.startTime = Math.abs(time);

		// the gun is only changed with the type: a gun a boss gave the enemy can live on, as in the original
		if (this.type !== type) {
			this.type = type;
			this.gun = new ENEMY_PARAMS[type].gun();
		}

		this.hasShield = false;
		this.scale = scale;
		this.life = ENEMY_PARAMS[type].health;
		this.t = time;
		this.gun.reset();
		this.doNotifyTarget = false;
		this.doDropEnergy = dropEnergy;
		this.offset.x = this.offset.y = 0;
	}

	kill(doNotifyTarget) {
		this.life = -1;
		this.doNotifyTarget = doNotifyTarget;
	}

	damage(amount) {
		if (!this.hasShield) this.life -= amount;
	}

	update(dt, difficulty) {
		this.t += dt * 0.1;
		if (!this.hasShield && this.t >= 0) this.gun.update(dt * difficulty);
		this.beam.update(dt);
	}

	doFire(playerPos, bullet) {
		return !this.hasShield && this.gun.doFire(playerPos, bullet, this);
	}

	doBeam() { return this.isAlive() && this.beam.isAlive() && !this.hasShield; }

	getBox(box) {
		const p = ENEMY_PARAMS[this.type];
		box.x = this.pos.x; box.y = this.pos.y;
		box.w = p.w * this.scale; box.h = p.h * this.scale;
	}
}
