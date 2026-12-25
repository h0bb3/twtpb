// Model.cpp: the rules of the game. No drawing, no sound, no input: what happens is told to a target.
import { WIDTH, HEIGHT, PLAYER_WIDTH, PLAYER_HEIGHT, BULLET_SIZE, PI, intersects, lineBox } from './common.js';
import { Bullet, Enemy } from './enemy.js';
import { Player, Missile, Ability, ABILITIES } from './player.js';
import { FormationController } from './formation.js';
import {
	ProjectXBoss, BallsOfFury, ShockWaveBoss, YellyBoss, DanMakuBoss,
	BeamBoss, SnakeBoss, TwinBoss, SquidBoss, FinalBoss,
} from './bosses.js';

export const MAX_ENEMIES = 512;
export const MAX_ENEMY_BULLETS = 1024;
export const MAX_PLAYER_BULLETS = 256;
export const MAX_BONUSES = 16;
export const MAX_CONTROLLERS = 32;
export const MAX_LEVELS = 10;
export const MAX_MISSILES = 64;

const PLAYER_BULLET_SPEED = 1000;	// johno's opinion :)
const BOSS_KILLED_BONUS = 250000;
const BOSS_WAIT_TIME = 5;
const LIVES = 5;

export const State = {
	Starting: 'Starting', Playing: 'Playing', WaitingForNextLevel: 'WaitingForNextLevel',
	GameOver: 'GameOver', WaitingForName: 'WaitingForName', GameCompleted: 'GameCompleted',
};

export const BonusType = { Score: 0, Shield: 1, Weapon: 2 };

const make = (count, create) => Array.from({ length: count }, create);

export class Model {
	/**
	 * @param {{waves: object[], formations: object[][]}} levels from assets/levels.json
	 * @param {object} scores isHighScore(score), addScore(name, score)
	 * @param {number} unlockedLevels
	 */
	constructor(levels, scores, unlockedLevels = 0) {
		this.target = null;		// set by the view
		this.scores = scores;
		this.formations = levels.formations;
		this.waves = levels.waves.map(w => ({ ...w, hasTriggered: false }));
		this.enemies = make(MAX_ENEMIES, () => new Enemy());
		this.enemyBullets = make(MAX_ENEMY_BULLETS, () => new Bullet());
		this.playerBullets = make(MAX_PLAYER_BULLETS, () => new Bullet());
		this.bonuses = make(MAX_BONUSES, () => ({ type: BonusType.Score, pos: { x: 0, y: 0 }, isAlive: false }));
		this.controllers = make(MAX_CONTROLLERS, () => new FormationController());
		this.missiles = make(MAX_MISSILES, () => new Missile());
		this.player = new Player();
		this.bosses = [
			new ProjectXBoss(), new BallsOfFury(), new ShockWaveBoss(), new YellyBoss(), new DanMakuBoss(),
			new BeamBoss(), new SnakeBoss(), new TwinBoss(), new SquidBoss(), new FinalBoss(),
		];
		this.boss = null;		// the current boss
		this.bossTimer = 0;		// counts down to the boss, and is then negative
		this.waveIx = 0;
		this.isPaused = false;
		this.levelTime = 0;		// restarts with each level and life
		this.gameTime = 0;
		this.levelIx = -1;
		this.loopCount = 0;		// how many times all levels have been played through
		this.slowmoTimer = 0;
		this.unlockedLevels = unlockedLevels;
		this.isAgressive = false;	// the player has hurt someone
		this.difficulty = 1;
		this.nextEnemyIx = 0;
		this.nextPlayerBulletIx = 0;

		this.box = { x: 0, y: 0, w: 0, h: 0 };
		this.playerBox = { x: 0, y: 0, w: 0, h: 0 };
		this.newBullet = new Bullet();
	}

	getLoopedLevelIx() { return this.levelIx + MAX_LEVELS * this.loopCount; }

	/** Advances the game by one fixed step. */
	update(dt) {
		if (this.isPaused) return;
		const player = this.player;
		const state = this.getState();

		this.slowmoTimer -= dt;
		if (this.slowmoTimer <= 0 && player.isUsingAbility(Ability.SlowMotion, this.getLoopedLevelIx())) {
			this.slowmoTimer = 0.25;
			player.energy -= ABILITIES[player.ability].cost;
		}
		if (this.slowmoTimer > 0) dt *= 0.25;

		this.levelTime += dt;
		this.gameTime += dt;
		this.bossTimer -= dt;
		player.update(dt);

		if (this.levelTime - player.lifeLostTime > 3) this.restartAfterDeath();
		if (player.doFire(this.getLoopedLevelIx())) this.firePlayerGuns();
		this.fireMissiles();

		player.pos.x = Math.min(Math.max(player.pos.x, PLAYER_WIDTH), WIDTH - PLAYER_WIDTH);
		player.pos.y = Math.min(Math.max(player.pos.y, PLAYER_HEIGHT), HEIGHT - PLAYER_HEIGHT);

		const bossAlive = this.boss !== null && this.boss.isAlive() && this.boss.getTimeLeft() > 0;

		this.updateBullets(dt);
		this.updateMissiles(dt);
		this.updateBonuses(dt);

		if (!this.updateEnemies(dt * (this.loopCount + 1))) {
			if (this.isLooping()) {
				this.waveIx = 0;
				this.levelTime = 0;
				this.resetWaves();
			} else {
				this.initiateWave();
			}
		}

		// the boss died in battle or left
		if (bossAlive && (!this.boss.isAlive() || this.boss.getTimeLeft() <= 0)) {
			if (this.boss.getTimeLeft() > 0) {
				this.addScore(BOSS_KILLED_BONUS * (this.levelIx + 1));
				this.addScore(BOSS_KILLED_BONUS * (MAX_LEVELS * this.loopCount));
			}
			this.target.bossKilled();
		}

		if (state === State.Playing && this.isNextLevel()) {
			this.target.startGame((this.levelIx + 1) % MAX_LEVELS);
			// no briefings once the game has looped
			if (this.loopCount > 0 || this.levelIx + 1 >= MAX_LEVELS) this.nextLevel();
		}

		for (let i = 0; i < MAX_ENEMIES; i++) {
			if (this.enemies[i].doNotifyTarget) {
				this.target.hitEnemy(i);
				this.enemies[i].doNotifyTarget = false;
			}
		}

		for (const controller of this.controllers) {
			if (controller.enemyEscaped) {
				controller.enemyEscaped = false;
				player.multiplier = 1;
			}
		}
	}

	addScore(points) {
		this.player.score = Math.trunc(this.player.score + points * this.player.multiplier * this.difficulty);
	}

	resetWaves() { for (const wave of this.waves) wave.hasTriggered = false; }
	killEnemies() { for (const enemy of this.enemies) enemy.kill(false); }

	clearShots() {
		for (const bullet of this.enemyBullets) bullet.kill();
		for (const bullet of this.playerBullets) bullet.kill();
		for (const bonus of this.bonuses) bonus.isAlive = false;
	}

	restartAfterDeath() {
		this.levelTime = 0;
		this.player.restartLevel();
		if (this.boss !== null) {
			// the player and the boss can die together: a dead boss stays dead
			if (this.boss.isAlive()) {
				this.killEnemies();
				this.boss.initiate();
				this.bossTimer = BOSS_WAIT_TIME;
			}
		} else {
			this.resetWaves();
			this.killEnemies();
		}
		this.clearShots();
	}

	firePlayerGuns() {
		// weapon 0: two guns, then one ahead, two at an angle, one backwards and two to the sides
		const gunCounts = [2, 1, 2, 1, 2];
		let gunIx = 0;
		for (let level = 0; level < gunCounts.length && level <= this.player.weapon; level++) {
			for (let i = 0; i < gunCounts[level]; i++) {
				const bIx = this.getNextFreePlayerBullet();
				if (bIx < 0) continue;
				const gun = this.player.guns[gunIx], bullet = this.playerBullets[bIx];
				bullet.speed.x = gun.dir.x * PLAYER_BULLET_SPEED;
				bullet.speed.y = gun.dir.y * PLAYER_BULLET_SPEED;
				bullet.spawn(this.player.pos.x + gun.pos.x, this.player.pos.y + gun.pos.y);
				this.target.playerFireBullet(gunIx, bIx);
				gunIx++;
			}
		}
	}

	fireMissiles() {
		let count = this.player.doFireMissiles(this.getLoopedLevelIx());
		for (let i = 0; i < MAX_MISSILES && count > 0; i++) {
			if (!this.missiles[i].isAlive()) {
				this.missiles[i].fire(this.player.pos);
				this.target.playerFireMissile(i);
				count--;
			}
		}
	}

	/** Goes to the briefing before level (0..9). */
	startGame(level, difficulty) {
		if (level > this.unlockedLevels) return;
		this.killEnemies();
		this.clearShots();
		this.resetWaves();

		this.levelIx = level - 1;
		this.levelTime = 0;
		this.gameTime = 0;
		this.player.init(level, LIVES);
		this.waveIx = 0;
		this.isPaused = false;
		this.loopCount = 0;
		this.slowmoTimer = 0;
		this.bossTimer = -100;
		this.isAgressive = false;
		this.difficulty = difficulty;

		// a boss that is already dead: the state becomes WaitingForNextLevel
		this.boss = this.bosses[0];
		this.boss.initiate();
		this.target.startGame(this.levelIx);
	}

	playerInput(dx, dy, doFire, useEnergy, ability) {
		const player = this.player;
		switch (this.getState()) {
			case State.Playing:
				if (player.isActive(this.levelTime)) {
					player.dPos.x = dx;
					player.dPos.y = dy;
					player.ability = ability;
					if (doFire) player.wantFire = true;
					player.useEnergy = useEnergy;
				}
				break;
			case State.GameOver:
				if (doFire) {
					this.isPaused = false;
					player.score = 0;
				}
				break;
		}
	}

	enterName(name) {
		if (this.getState() !== State.WaitingForName) return;
		if (name.length > 0) this.scores.addScore(name, this.player.score);
		this.player.score = 0;
	}

	nextLevel() {
		if (this.getState() !== State.WaitingForNextLevel) return;
		this.boss = null;
		this.killEnemies();
		this.levelTime = 0;
		this.levelIx++;
		if (this.unlockedLevels < this.levelIx) {
			this.unlockedLevels = Math.min(this.levelIx, MAX_LEVELS - 1);
		}
		this.player.nextLevel();

		if (this.levelIx >= MAX_LEVELS) {	// start over, faster and with stronger enemies
			this.loopCount++;
			this.levelIx = 0;
			this.resetWaves();
		}
	}

	endGame() {
		this.player.life = 0;
		this.player.score = 0;
		this.player.multiplier = 1;
		this.isPaused = false;
	}

	setPause(doPause) {
		if (!doPause) {
			this.isPaused = false;
			return;
		}
		const state = this.getState();
		if (state === State.Playing) {
			this.isPaused = true;
		} else if (state === State.GameCompleted) {
			this.endGame();
		}
	}

	getState() {
		const player = this.player;
		if (player.life > 0) {
			// the other ending: the whole game without hurting anyone
			if (player.score <= 0 && this.loopCount > 0 && !this.isAgressive) return State.GameCompleted;
			return this.isNextLevel() ? State.WaitingForNextLevel : State.Playing;
		}
		if (player.score <= 0) return State.Starting;
		return this.scores.isHighScore(player.score) ? State.WaitingForName : State.GameOver;
	}

	/** The boss is gone and so are its bullets and the bonuses. */
	isNextLevel() {
		return this.boss !== null && this.bossTimer < 0 &&
			(!this.boss.isAlive() || this.boss.getTimeLeft() <= 0) &&
			!this.enemyBullets.some(b => b.isAlive()) && !this.bonuses.some(b => b.isAlive);
	}

	/** Nobody plays: the last level goes on behind the menu. */
	isLooping() { return this.player.life === 0 && this.player.score === 0 && this.waveIx > 17; }

	/** 0..1 while the boss comes out of the rift, and back to 0 when its time is out. */
	getBossScale() {
		if (this.boss !== null && this.bossTimer > -1) return Math.max(-this.bossTimer, 0);
		if (this.boss !== null && this.boss.getTimeLeft() < 0.01) return this.boss.getTimeLeft() * 100;
		return 1;
	}

	isTimeForBoss() {
		if (this.boss !== null) return this.bossTimer >= 0;
		if (this.player.shield <= 0) return false;
		if (this.waves.some(w => w.levelIx === this.levelIx && !w.hasTriggered)) return false;
		if (this.controllers.some(c => c.enemies.length > 0)) return false;
		if (this.enemyBullets.some(b => b.isAlive())) return false;

		// before the first game levelIx is -1 and there is no boss to call
		if (this.levelIx < 0) return false;
		this.boss = this.bosses[this.levelIx % this.bosses.length];
		this.boss.initiate();
		this.bossTimer = BOSS_WAIT_TIME;
		return true;
	}

	initiateWave() {
		const state = this.getState();
		if (state === State.WaitingForNextLevel || state === State.GameCompleted) return;

		if (this.isTimeForBoss() && this.bossTimer < 1 && !this.boss.isAlive()) {
			this.boss.initiate();
			let eIx;
			do {
				eIx = this.getNextFreeEnemy();
				if (eIx < 0) break;
				this.target.resetEnemy(eIx);
			} while (this.boss.addEnemy(this.enemies[eIx]));
			this.boss.update(0, this.player.pos, this.isAgressive, this.difficulty);
			return;
		}

		for (let wIx = 0; wIx < this.waves.length; wIx++) {
			const wave = this.waves[wIx];
			if (this.levelIx < 0 || wave.levelIx !== this.levelIx || wave.hasTriggered ||
				wave.triggerTime > this.levelTime) continue;
			wave.hasTriggered = true;
			this.waveIx++;

			const controller = this.controllers.find(c => c.enemies.length === 0);
			if (controller === undefined) continue;
			controller.enemyEscaped = false;
			controller.speedMultiplier = wave.speedMultiplier;
			controller.formation = wave.controller;
			controller.offset.x = wave.offset.x;
			controller.offset.y = wave.offset.y;

			const formation = this.formations[wave.formationIx];
			for (let i = 0; i < formation.length; i++) {
				const eIx = this.getNextFreeEnemy();
				if (eIx < 0) break;
				const enemy = this.enemies[eIx], f = formation[i];
				enemy.setAlive(f.type, f.time, f.scale, wIx, i, false);
				enemy.offset.x = f.x;
				enemy.offset.y = f.y;
				enemy.hasShield = f.shield;
				enemy.life *= this.loopCount + 1;
				this.target.resetEnemy(eIx);
				controller.addEnemy(enemy);
			}
			controller.update(this.levelTime - wave.triggerTime, this.difficulty);
		}
	}

	getNextFreeEnemy() {
		for (let n = 0; n < MAX_ENEMIES; n++) {
			const ix = this.nextEnemyIx;
			this.nextEnemyIx = (ix + 1) % MAX_ENEMIES;
			if (!this.enemies[ix].isAlive()) return ix;
		}
		return -1;
	}

	getNextFreePlayerBullet() {
		for (let n = 0; n < MAX_PLAYER_BULLETS; n++) {
			const ix = this.nextPlayerBulletIx;
			this.nextPlayerBulletIx = (ix + 1) % MAX_PLAYER_BULLETS;
			if (!this.playerBullets[ix].isAlive()) return ix;
		}
		return -1;
	}

	/** Returns true while there are enemies: the next waves can start when it is false. */
	updateEnemies(dt) {
		const player = this.player, playerBox = this.playerBox, box = this.box;
		player.getBox(playerBox);

		if (this.isAgressive && this.getBossScale() >= 1) {
			for (let eIx = 0; eIx < MAX_ENEMIES; eIx++) {
				const enemy = this.enemies[eIx];
				if (!enemy.isAlive()) continue;
				enemy.oldPos.x = enemy.pos.x;
				enemy.oldPos.y = enemy.pos.y;
				while (enemy.doFire(player.pos, this.newBullet)) {
					const free = this.enemyBullets.find(b => !b.isAlive());
					if (free === undefined) break;
					free.copyFrom(this.newBullet);
				}
				if (player.isActive(this.levelTime)) {
					enemy.getBox(box);
					if (intersects(playerBox, box)) {
						this.hitEnemy(eIx, 1);
						this.hitPlayer();
						this.target.hitEnemy(eIx);
						this.target.hitPlayer();
					}
				}
			}
		}

		// all formations must be gone before the boss
		const all = !(this.isTimeForBoss() || this.isLooping());
		let aliveEnemy = all;
		for (const controller of this.controllers) {
			const isAlive = controller.update(dt, this.difficulty);
			aliveEnemy = all ? aliveEnemy && isAlive : aliveEnemy || isAlive;
		}

		if (this.boss !== null && this.boss.isAlive() && this.boss.getTimeLeft() > 0) {
			this.boss.update(dt, player.pos, this.isAgressive, this.difficulty);
			aliveEnemy = true;
		}
		return aliveEnemy;
	}

	/** Moves a bullet; returns false when it has left the screen. */
	updateBullet(bullet, dt) {
		bullet.update(dt);
		const p = bullet.pos;
		if (p.x < -BULLET_SIZE || p.x > WIDTH + BULLET_SIZE || p.y < -BULLET_SIZE || p.y > HEIGHT + BULLET_SIZE) {
			bullet.kill();
		}
		return bullet.isAlive();
	}

	updateBullets(dt) {
		const player = this.player, playerBox = this.playerBox, box = this.box;
		player.getBox(playerBox);

		if (this.getBossScale() < 1) {	// nothing can be hurt while the boss comes or goes
			for (const b of this.playerBullets) if (b.isAlive()) this.updateBullet(b, dt);
			for (const b of this.enemyBullets) if (b.isAlive()) this.updateBullet(b, dt);
			return;
		}

		if (player.isActive(this.levelTime) && this.isAgressive) {
			for (const enemy of this.enemies) {
				if (!enemy.doBeam() || !enemy.beam.isLethal()) continue;
				const width = enemy.beam.width;
				playerBox.w += width; playerBox.h += width;
				const u = lineBox(playerBox, enemy.pos.x, enemy.pos.y,
					enemy.pos.x + Math.cos(enemy.beam.angle + PI) * 1000,
					enemy.pos.y + Math.sin(enemy.beam.angle + PI) * 1000);
				playerBox.w -= width; playerBox.h -= width;
				if (u !== null && u > 0 && u < 1) {
					this.hitPlayer();
					this.target.hitPlayer();
				}
			}
		}

		const enemyBox = { x: 0, y: 0, w: 0, h: 0 };
		for (let bIx = 0; bIx < MAX_PLAYER_BULLETS; bIx++) {
			const bullet = this.playerBullets[bIx];
			if (!bullet.isAlive() || !this.updateBullet(bullet, dt)) continue;
			bullet.getBox(box);
			for (let eIx = 0; eIx < MAX_ENEMIES; eIx++) {
				const enemy = this.enemies[eIx];
				if (!enemy.isAlive()) continue;
				enemy.getBox(enemyBox);
				if (intersects(enemyBox, box)) {
					this.hitEnemy(eIx, 1);
					this.target.hitEnemy(eIx);
					if (!enemy.hasShield) this.target.playerBulletHit(bIx);
					bullet.kill();
					break;
				}
			}
		}

		if (this.isAgressive) {
			for (const bullet of this.enemyBullets) {
				if (!bullet.isAlive() || !this.updateBullet(bullet, dt) || !player.isActive(this.levelTime)) continue;
				bullet.getBox(box);
				if (intersects(playerBox, box)) {
					bullet.kill();
					this.hitPlayer();
					this.target.hitPlayer();
				}
			}
		}
	}

	updateMissiles(dt) {
		const box = { x: 0, y: 0, w: 0, h: 0 };
		for (let mIx = 0; mIx < MAX_MISSILES; mIx++) {
			const missile = this.missiles[mIx];
			if (!missile.isAlive()) continue;
			missile.update(dt, this.enemies, this.player.pos);
			missile.getBox(box);
			for (let eIx = 0; eIx < MAX_ENEMIES; eIx++) {
				if (!this.enemies[eIx].isAlive()) continue;
				this.enemies[eIx].getBox(this.box);
				if (intersects(this.box, box)) {
					this.hitEnemy(eIx, 10);
					this.target.hitEnemy(eIx);
					this.target.missileHitEnemy(eIx, mIx);
					missile.kill();
					break;
				}
			}
		}
	}

	updateBonuses(dt) {
		const player = this.player, box = this.box;
		player.getBox(this.playerBox);
		for (const bonus of this.bonuses) {
			if (!bonus.isAlive) continue;
			const p = bonus.pos;
			p.y += dt * 200;
			if (player.isActive(this.levelTime)) {
				box.x = p.x; box.y = p.y; box.w = box.h = 10;
				if (intersects(box, this.playerBox)) {
					bonus.isAlive = false;
					if (bonus.type === BonusType.Score) {
						this.addScore(1250 * (this.levelIx + 1 + this.loopCount));
						player.energy = Math.min(player.energy + 20, player.maxEnergy);
						this.target.energyPickup();
					} else if (bonus.type === BonusType.Shield) {
						player.life++;
						this.target.lifePickup();
					} else {
						player.weapon++;
						this.target.weaponPickup();
					}
				} else {	// drawn towards the player
					const dx = player.pos.x - p.x, dy = player.pos.y - p.y;
					const length2 = dx * dx + dy * dy;
					if (length2 < 10000 && length2 > 0) {
						p.x += dx * 100 / length2 * 250 * dt;
						p.y += dy * 100 / length2 * 250 * dt;
					}
				}
			}
			if (p.y > HEIGHT + 32) {
				bonus.isAlive = false;
				player.multiplier = 1;
			}
		}
	}

	hitPlayer() { this.player.damage(27, this.levelTime); }

	hitEnemy(eIx, damage) {
		const enemy = this.enemies[eIx], player = this.player;
		enemy.damage(damage);
		this.isAgressive = true;
		if (enemy.isAlive()) return;

		if (player.isActive(this.levelTime)) this.addScore(350 * (this.levelIx + this.loopCount + 1));

		// the last enemy of a wave drops a bonus and raises the multiplier
		let doDropBonus = enemy.doDropEnergy;
		for (const controller of this.controllers) {
			if (controller.enemies.length > 0) {
				controller.removeDeadEnemies();
				if (controller.enemies.length === 0) {
					doDropBonus = true;
					player.multiplier++;
					break;
				}
			}
		}
		if (!doDropBonus) return;
		const bonus = this.bonuses.find(b => !b.isAlive);
		if (bonus === undefined) return;
		bonus.isAlive = true;
		bonus.type = enemy.waveIx >= 0 && this.waves[enemy.waveIx].dropWeapon > 0 ? BonusType.Weapon : BonusType.Score;
		bonus.pos.x = enemy.pos.x;
		bonus.pos.y = enemy.pos.y;
	}
}
