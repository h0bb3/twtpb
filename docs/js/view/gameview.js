// GameView.cpp, GameParticles.cpp, Particle.cpp and the drawing in ViewCore.cpp: everything that is seen of the game.
import { WIDTH, HEIGHT, PI, PI_HALF, PI_DOUBLE, Rand } from '../model/common.js';
import { ENEMY_PARAMS, T } from '../model/enemy.js';
import { MAX_ENEMIES, MAX_ENEMY_BULLETS, MAX_MISSILES, MAX_PLAYER_BULLETS, BonusType } from '../model/model.js';
import { Ability, MAX_GUNS } from '../model/player.js';
import { Blend, WHITE, rgb, screenToShip, shipToScreen, SHIP_Z } from './gfx.js';

const RIFT = { x: 400, y: 100 };
const RIFT_COLOR = rgb(120, 50, 200, 0);
const FULL_UV = [0, 0, 1, 1];
const SHIP_SCALE = 0.18;
const SHIP_OFFSET_Y = 0.2;

const ENEMY_COLORS = [
	[10, 150, 200], [10, 200, 10], [255, 10, 10], [120, 50, 200], [10, 200, 200],
	[200, 10, 120], [30, 150, 75], [245, 98, 223], [208, 194, 40], [255, 255, 255],
];
const ENEMY_SPRITES = {
	[T.Head]: 'Enemy', [T.Ball]: 'BallOfFury', [T.BallBoss]: 'BallBoss', [T.Drone]: 'Drone', [T.Segment]: 'Segment',
	[T.Shock]: 'Shock', [T.Shock2]: 'Shock', [T.Spy]: 'Spy', [T.Pill]: 'Pill',
};
const BONUS_SPRITES = { [BonusType.Score]: 'BonusScore', [BonusType.Weapon]: 'BonusWeapon', [BonusType.Shield]: 'BonusShield' };

// the light of the ship; the HUD has no negative parts
const SHIP_COLORS = [[1, 1, 1], [-0.1, 0.2, 1], [1, -0.1, -0.1], [0.1, 0.9, 0.1], [0.4, 0.3, 1]];
const ABILITY_COLORS = [[1, 1, 1], [0, 0.2, 1], [1, 0, 0], [0.1, 0.9, 0.1], [0.4, 0.3, 1]];
const shade = ([r, g, b], f = 1, a = 1) => rgb(r * f * 255, g * f * 255, b * f * 255, a * 255);

const HUD = { LifeFull: 10, X: 11 };

const TILES = [
	{ count: 32, kinds: 2, size: 512, duv: 0.5, offset: 0.5 },		// nebulas
	{ count: 32, kinds: 4, size: 256, duv: 0.25, offset: 0.25 },	// details
	{ count: 4, kinds: 4, size: 0, duv: 0.25, offset: 0 },			// planets
];
/** A few things were measured in pixels of the window, which was 1024 wide unless you chose another. */
const PIXEL = WIDTH / 1024;
const TILE_COUNT = TILES.reduce((sum, t) => sum + t.count, 0);
const TILE_COLORS = [rgb(100, 175, 125), rgb(125, 175, 200), rgb(200, 200, 200), rgb(250, 225, 225)];

const mix = (a, b, f) => a.map((v, i) => Math.trunc(v + (b[i] - v) * f));

/** 0..1 within the period, and 0 outside it. */
export function normalizedPeriod(time, lo, hi) {
	return time > lo && time < hi ? (time - lo) / (hi - lo) : 0;
}

/** math::Perlin::PerlinNoise_1D */
function noise(x, persistence, octaves) {
	const random = n => {
		n = (n << 13) ^ n;
		const m = (Math.imul(n, (Math.imul(Math.imul(n, n), 15731) + 789221) | 0) + 1376312589) & 0x7fffffff;
		return 1 - m / 1073741824;
	};
	const smooth = n => random(n) / 2 + random(n + 1) / 4 + random(n - 1) / 4;
	let total = 0;
	for (let i = 0; i < octaves; i++) {
		const at = x * persistence ** i, whole = Math.trunc(at), f = at - whole;
		total += (smooth(whole) * (1 - f) + smooth(whole + 1) * f) * 2 ** i;
	}
	return total;
}

/** A fixed number of particles; a new one takes the place of a dead one, or is lost. */
class Pool {
	constructor(count) {
		this.items = Array.from({ length: count }, () => ({ born: Infinity, ttl: 0 }));
		this.next = 0;
	}
	add(time, particle) {
		for (let n = 0; n < this.items.length; n++) {
			const ix = this.next;
			this.next = (ix + 1) % this.items.length;
			const old = this.items[ix];
			if (!(time < old.born + old.ttl && time >= old.born)) {
				this.items[ix] = particle;
				return true;
			}
		}
		return false;
	}
	*alive(time) {
		for (const p of this.items) if (time < p.born + p.ttl && time >= p.born) yield p;
	}
}

export class GameView {
	/**
	 * @param {import('./gfx.js').Gfx} gfx
	 * @param {object} assets textures, sprites (uvs) and ships
	 * @param {object} settings levelOfDetail 0..2
	 */
	constructor(gfx, assets, settings, audio) {
		this.gfx = gfx;
		this.assets = assets;
		this.settings = settings;
		this.audio = audio;
		this.rand = new Rand(1);
		this.sprites = {};
		for (const [name, uv] of Object.entries(assets.sprites)) {
			this.sprites[name] = { uv, w: (uv[2] - uv[0]) * 256, h: (uv[3] - uv[1]) * 256 };
		}
		this.isRiftExploding = false;
		this.initTiles();

		this.engineParticles = new Pool(512);
		this.beamParticles = new Pool(2048);
		this.muzzleParticles = new Pool(32);
		this.engineTimer = 0;
		this.missileTimer = 0;
		this.missileOldPos = Array.from({ length: MAX_MISSILES }, () => ({ x: 0, y: 0 }));

		this.bank = { x: 0, y: 0 };
		this.rotation = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
		this.shipAt = { x: 0, y: 0 };
		this.shipVisible = false;

		// where things were one step ago: the picture is drawn between two steps
		this.oldX = new Float32Array(MAX_ENEMIES).fill(NaN);
		this.oldY = new Float32Array(MAX_ENEMIES).fill(NaN);
		this.oldPlayer = { x: NaN, y: NaN };
		this.behind = 1;		// how far behind the last step the picture is, 0..1 of a step
		this.behindTime = 0;	// the same in seconds of the game
		this.playerPos = { x: 0, y: 0 };
		this.at = { x: 0, y: 0 };

		// waiting to be drawn, eight numbers each
		this.enemyQueue = [];
		this.waves = [];
	}

	// ---- between the steps ----

	/** Before each step. */
	remember(model) {
		for (let i = 0; i < MAX_ENEMIES; i++) {
			const enemy = model.enemies[i];
			if (enemy.isAlive()) {
				this.oldX[i] = enemy.pos.x;
				this.oldY[i] = enemy.pos.y;
			} else {
				this.oldX[i] = NaN;
			}
		}
		this.oldPlayer.x = model.player.pos.x;
		this.oldPlayer.y = model.player.pos.y;
	}

	setBetween(model, behind, step) {
		this.behind = behind;
		this.behindTime = behind * (model.slowmoTimer > 0 ? step * 0.25 : step);
		const p = model.player.pos, old = this.oldPlayer;
		const isNear = Math.abs(p.x - old.x) < 100 && Math.abs(p.y - old.y) < 100;
		this.playerPos.x = isNear ? p.x + (old.x - p.x) * behind : p.x;
		this.playerPos.y = isNear ? p.y + (old.y - p.y) * behind : p.y;
	}

	/** Where to draw an enemy; on its way out of the rift with the boss when bossScale < 1. */
	enemyPos(model, ix, bossScale) {
		const pos = model.enemies[ix].pos, at = this.at;
		at.x = pos.x; at.y = pos.y;
		const dx = this.oldX[ix] - pos.x, dy = this.oldY[ix] - pos.y;
		if (Math.abs(dx) < 30 && Math.abs(dy) < 30) {
			at.x += dx * this.behind;
			at.y += dy * this.behind;
		}
		if (bossScale !== 1) {
			const s = bossScale * bossScale * bossScale;
			at.x = RIFT.x + (at.x - RIFT.x) * s;
			at.y = RIFT.y + (at.y - RIFT.y) * s;
		}
		return at;
	}

	bulletPos(bullet) {
		const at = this.at, back = Math.min(this.behindTime, bullet.age);
		at.x = bullet.pos.x - bullet.speed.x * back;
		at.y = bullet.pos.y - bullet.speed.y * back;
		return at;
	}

	// ---- sprites ----

	/** From sprites.tga, around its centre. */
	sprite(name, x, y, color, angle = 0, scale = 1) {
		const s = this.sprites[name];
		this.gfx.sprite(x, y, Math.trunc(s.w) * scale, Math.trunc(s.h) * scale, angle, s.uv, color);
	}

	picture(texture, x, y, w, h, blend, color = WHITE) {
		this.gfx.use(this.gfx.programs.sprite, texture, blend);
		this.gfx.rect(x, y, w, h, FULL_UV, color);
	}

	useSprites() { this.gfx.use(this.gfx.programs.sprite, this.assets.textures.sprites, Blend.Add); }

	logo(time, y) {
		const c = Math.cos(time) * 25 + 230;
		this.useSprites();
		this.sprite('TWTPB', WIDTH / 2, y, rgb(c, c, c), 0, 2);
	}

	// ---- backgrounds ----

	initTiles() {
		const r = this.rand;
		r.srand(Date.now());
		this.tiles = [];
		for (const kind of TILES) {
			for (let i = 0; i < kind.count; i++) {
				const maxH = Math.round(HEIGHT + 600 * PIXEL);
				const x = r.next() % WIDTH, y = (r.next() % maxH) * 2 - maxH;
				this.tiles.push({ kind, x, y, ...this.randomTile(kind) });
			}
		}
	}

	randomTile(kind) {
		const r = this.rand;
		return { tileIx: r.next() % kind.kinds, angle: r.float() * PI_DOUBLE, rotSpeed: (r.float() - 0.5) * 0.25 };
	}

	/** bossScale: 1 stands still. */
	background(dt, bossScale) {
		if (this.settings.levelOfDetail === 0) return;
		const { gfx, rand } = this;
		gfx.use(gfx.programs.sprite, this.assets.textures.background, Blend.Alpha);
		rand.srand(rand.next() ^ Date.now());
		for (let i = 0; i < TILE_COUNT; i++) {
			const ix = (16 + i) % TILE_COUNT;	// some nebulas come on top of the planets
			const tile = this.tiles[ix], kind = tile.kind, layer = ix % 4;
			tile.y += (1 - bossScale) * dt * (15 + layer * 50.5) * PIXEL;
			tile.angle += dt * (tile.rotSpeed + layer * 0.009);
			if (tile.y <= -300) continue;
			if (tile.y > HEIGHT + 300) {
				tile.x = rand.next() % WIDTH;
				tile.y = -(rand.next() % (HEIGHT * 2) + 600 * PIXEL);
				Object.assign(tile, this.randomTile(kind));
				continue;
			}
			const size = kind.size || 64 + 64 * layer;
			const u = kind.offset + kind.duv * tile.tileIx, v = kind.offset;
			gfx.sprite(tile.x, tile.y, size, size, tile.angle, [u, v, u + kind.duv, v + kind.duv], TILE_COLORS[layer]);
		}
	}

	/** Behind the menus. */
	staticBackground(time) {
		const texture = this.assets.textures.briefing;
		this.picture(texture, noise(time + 10, 20, 2), noise(time, 20, 2), WIDTH, HEIGHT, Blend.Alpha);
		this.picture(texture, noise(time + 15, 20, 2), noise(time + 5, 40, 2), WIDTH, HEIGHT, Blend.Alpha);
	}

	briefingBackground(time) {
		this.staticBackground(time);
		this.picture(this.assets.textures.empire, WIDTH / 2 - 128, 16, 256, 128, Blend.Alpha);
	}

	// ---- the rift ----

	rift(time, bossKilledTime, model) {
		const boss = model.boss, bossTimer = model.bossTimer, sinceKill = time - bossKilledTime;
		const { textures } = this.assets;
		const draw = (scale, squeeze) =>
			this.gfx.rift(textures, RIFT.x, RIFT.y, 800 * scale, 400 * scale, RIFT_COLOR, time, squeeze);

		if (sinceKill < 6) {
			const nt = normalizedPeriod(sinceKill, 0, 4);
			if (nt > 0) draw(1 - nt * nt, 1.8 + nt * nt * 150);
			if (boss.isAlive()) return;

			const explosion = normalizedPeriod(sinceKill, 1, 1.75);
			if (explosion > 0 && model.isAgressive) {
				if (!this.isRiftExploding) {
					this.audio.play('PlayerExplode');
					this.isRiftExploding = true;
				}
				this.explosion(RIFT, explosion);
			}
			const wave = normalizedPeriod(sinceKill, 1.5, 5);
			if (wave > 0) this.blueWave(RIFT, wave, 800, 17);
			const wave2 = normalizedPeriod(sinceKill, 1, 3);
			if (wave2 > 0) this.blueWave(RIFT, wave2, 400, 517);
		} else if (bossTimer > 0 && bossTimer < 3) {
			const scale = 1 - bossTimer / 3;
			draw(scale, 1.8 + (1 - scale) * (1 - scale) * 170);
			this.isRiftExploding = false;
		} else if (boss.isAlive()) {
			// the original kept the squeeze of the last drawing, which was next to 1.8
			draw(1, 1.8);
		}
	}

	// ---- explosions ----

	/** Two turning rings that grow and fade; dt is 0..1. */
	addWave(pos, dt, size, offset) {
		const c = rgb(255 * (1 - dt), 255 * (1 - dt), 255 * (1 - dt), 255 * (1 - dt));
		const left = 1 - dt, cube = left * left * left;
		const s = (25 + size * (1 - cube)) * Math.cos(dt);
		this.gfx.sprite(pos.x, pos.y, s, s, offset + cube, FULL_UV, c);
		this.gfx.sprite(pos.x, pos.y, s, s, PI_HALF - (offset + cube), FULL_UV, c);
	}

	blueWave(pos, dt, size, offset) {
		this.gfx.use(this.gfx.programs.sprite, this.assets.textures.shockwaveBlue, Blend.Add);
		this.addWave(pos, dt, size, offset);
	}

	explosion(pos, dt) {
		if (dt <= 0 || dt > 1) return;
		const frame = Math.trunc(dt * 16), u = (frame % 4) / 4, v = Math.trunc(frame / 4) / 4;
		this.gfx.use(this.gfx.programs.sprite, this.assets.textures.explosion, Blend.Add);
		this.gfx.sprite(pos.x, pos.y, 128, 128, 0, [u, v, u + 0.25, v + 0.25], WHITE);
	}

	playerDeath(time, hitTime) {
		const dt = time - hitTime;
		if (dt > 2) return;
		if (dt < 0.75) this.explosion(this.playerPos, dt / 0.75);
		this.blueWave(this.playerPos, dt / 2, 500, 0);
	}

	// ---- the glowing world ----

	glowLayer(model, time, timers) {
		const bossScale = model.getBossScale();
		this.enemyQueue.length = 0;
		this.waves.length = 0;

		this.useSprites();
		this.beams(model, bossScale);
		this.playerBullets(model.playerBullets);
		for (const bonus of model.bonuses) {
			if (bonus.isAlive) this.sprite(BONUS_SPRITES[bonus.type], bonus.pos.x, bonus.pos.y, WHITE);
		}
		for (let i = 0; i < MAX_ENEMY_BULLETS; i++) {
			const bullet = model.enemyBullets[i];
			if (!bullet.isAlive()) continue;
			const at = this.bulletPos(bullet);
			this.sprite('Bullet', at.x, at.y, WHITE, 0, 0.5);
		}

		this.enemies(model, bossScale, time, timers.enemyHit);
		for (let i = 0; i < MAX_PLAYER_BULLETS; i++) {
			const dt = (time - timers.bulletHit[i]) * 10;
			if (dt <= 1) this.debris(model.playerBullets[i].pos, dt, 8, i, model.levelIx);
		}
		this.drawEnemyQueue();

		this.gfx.use(this.gfx.programs.sprite, this.assets.textures.shockwave, Blend.Add);
		if (this.settings.levelOfDetail > 1) this.bulletTrails(model.enemyBullets, time);
		for (const w of this.waves) this.addWave(w.pos, w.dt, w.size, w.offset);
	}

	beams(model, bossScale) {
		const { uv } = this.sprites.Beam;
		for (let i = 0; i < MAX_ENEMIES; i++) {
			const enemy = model.enemies[i];
			if (!enemy.doBeam()) continue;
			const beam = enemy.beam, power = beam.getNormalizedPowerupTimer();
			const lethal = beam.isLethal();
			const c = lethal ? 255 : 55 + 200 * power;
			const width = (lethal ? beam.width : beam.width * power) * PIXEL;
			const at = this.enemyPos(model, i, 1);
			// a strip from the enemy and 2000 pixels on, turned by the angle
			const a = beam.angle + PI_HALF, cos = Math.cos(a), sin = Math.sin(a);
			const wx = cos * width, wy = sin * width, lx = -sin * 2000, ly = cos * 2000;
			const x = at.x + sin, y = at.y - cos;
			this.gfx.corners(x - wx, y - wy, x + wx, y + wy, x - wx + lx, y - wy + ly, x + wx + lx, y + wy + ly,
				uv, rgb(c, c, c));
		}
	}

	playerBullets(bullets) {
		const count = [1, 5, 10][this.settings.levelOfDetail], t = 0.002;
		for (let b = 0; b < MAX_PLAYER_BULLETS; b++) {
			const bullet = bullets[b];
			if (!bullet.isAlive()) continue;
			const { x, y } = this.bulletPos(bullet);
			for (let i = 0; i < count; i++) {
				if (bullet.age - i * t <= 0) break;
				const c = 255 * (count - i) / count;
				this.sprite('PlayerBullet', x - bullet.speed.x * t * i, y - bullet.speed.y * t * i, rgb(c, c, c), 0, 0.5);
			}
		}
	}

	bulletTrails(bullets, time) {
		const count = 8, t = 0.01;
		for (let b = 0; b < MAX_ENEMY_BULLETS; b++) {
			const bullet = bullets[b];
			if (!bullet.isAlive()) continue;
			const { x, y } = this.bulletPos(bullet);
			const speed = Math.hypot(bullet.speed.x, bullet.speed.y) || 1;
			const dx = bullet.speed.x / speed * 200 * t, dy = bullet.speed.y / speed * 200 * t;
			const pulse = 1 + Math.abs(Math.sin(bullet.age * 1.3));
			for (let i = 1; i < count; i++) {
				if (bullet.age - i * t <= 0) break;
				const delta = (count - i) / count, c = 255 * delta, size = 2 + 5 * delta;
				const angle = (i % 2 === 0 ? -1.5 : 2) * time * PI_DOUBLE + b + i;
				this.gfx.sprite(x - dx * i, y - dy * i, size * pulse, size, angle, FULL_UV, rgb(c, c, c));
			}
		}
	}

	enemies(model, bossScale, time, hitTimes) {
		const isMenu = model.getState() === 'Starting';
		const level = model.levelIx;
		for (let i = 0; i < MAX_ENEMIES; i++) {
			const enemy = model.enemies[i], dt = time - hitTimes[i];
			if (enemy.isAlive()) {
				const at = this.enemyPos(model, i, bossScale), s = this.sprites[ENEMY_SPRITES[enemy.type]];
				const color = ENEMY_COLORS[(level < 0 ? ENEMY_COLORS.length - 1 : level) % ENEMY_COLORS.length];
				const f = dt <= 0.1 ? dt * 10 : 1;	// it goes dark when hit
				const packed = dt > 0.1 && enemy.hasShield ? rgb(200, 170, 25)
					: rgb(color[0] * f, color[1] * f, color[2] * f);
				this.queueEnemy(at.x, at.y, s, enemy.scale * bossScale, enemy.angle, packed);
				if (dt <= 1) this.debris(enemy.pos, dt, ENEMY_PARAMS[enemy.type].w * enemy.scale * 4, i, level);
			} else if (!isMenu && dt <= 1) {
				const width = ENEMY_PARAMS[enemy.type].w * enemy.scale;
				const size = enemy.waveIx < 0 ? width * 10 + 100 : width * 4 + 75;	// a piece of a boss is more
				this.debris(enemy.pos, dt, size, i, level);
				this.waves.push({ pos: enemy.pos, dt, size, offset: i });
			}
		}
	}

	/** Sixteen pieces that spin away; the same number always gives the same pieces. */
	debris(pos, dt, size, offset, level) {
		const color = ENEMY_COLORS[(level < 0 ? ENEMY_COLORS.length - 1 : level) % ENEMY_COLORS.length];
		const f = 1 - dt, packed = rgb(color[0] * f, color[1] * f, color[2] * f, 255 * f);
		const r = this.rand;
		r.srand(offset);
		const sign = offset % 2 ? -1 : 1, near = Math.cos(dt) ** 3;
		for (let i = 0; i < 16; i++) {
			const angle = sign * dt * 2 + i / 16 * PI_DOUBLE;
			const x = Math.cos(angle) * dt * size * (r.next() % 25) * 0.1;
			const y = Math.sin(angle) * dt * size * (r.next() % 25) * 0.1 + 50 * dt * dt;
			const s = r.next() % 2 ? this.sprites.Debris2 : this.sprites.Debris1;
			this.queueEnemy(pos.x + x * near, pos.y + y * near, s, 1, r.next() % 100 + dt * (r.next() % 5), packed);
		}
	}

	queueEnemy(x, y, sprite, scale, angle, color) {
		// the turn of enemy.fx: x' = s x + c y, y' = c x - s y, a quarter behind the angle
		const c = Math.cos(angle - PI / 2), s = Math.sin(angle - PI / 2);
		const w = sprite.w / 2 * scale, h = sprite.h / 2 * scale;
		this.enemyQueue.push(x, y, s * w, c * w, c * h, -s * h, sprite.uv, color);
	}

	/** First a wide dim glow under all of them, then the lines. */
	drawEnemyQueue() {
		const { gfx } = this, q = this.enemyQueue, texture = this.assets.textures.sprites;
		gfx.use(gfx.programs.sprite, texture, Blend.Glow);
		for (let i = 0; i < q.length; i += 8) {
			const color = q[i + 7];
			const dim = rgb((color & 255) * 0.15, (color >> 8 & 255) * 0.15, (color >> 16 & 255) * 0.15);
			this.enemyQuad(q, i, 3, dim);
		}
		gfx.use(gfx.programs.enemy, texture, Blend.Add);
		for (let i = 0; i < q.length; i += 8) this.enemyQuad(q, i, 1, q[i + 7]);
	}

	enemyQuad(q, i, scale, color) {
		const x = q[i], y = q[i + 1];
		const wx = q[i + 2] * scale, wy = q[i + 3] * scale, hx = q[i + 4] * scale, hy = q[i + 5] * scale;
		this.gfx.corners(x - wx - hx, y - wy - hy, x + wx - hx, y + wy - hy,
			x - wx + hx, y - wy + hy, x + wx + hx, y + wy + hy, q[i + 6], color);
	}

	// ---- the ship ----

	/** Once for each step: leans the ship and tells where its guns are. */
	stepShip(player, dt, shipType, setGun) {
		const bank = this.bank, clamp = (v, m) => Math.min(Math.max(v, -m), m);
		bank.x = clamp(bank.x - player.movement.y * 0.002, PI / 16);
		bank.y = clamp(bank.y - player.movement.x * 0.01, PI / 4);
		this.setRotation(bank);
		bank.y -= bank.y * dt * 2;
		bank.x -= bank.x * dt;

		const mounts = this.assets.ships[shipType].gunMounts;
		for (let i = 0; i < MAX_GUNS; i++) {
			const p = this.turn(mounts[i]);
			const at = shipToScreen(p.x * SHIP_SCALE, p.y * SHIP_SCALE + SHIP_OFFSET_Y);
			setGun(i, at.x, at.y);
		}
	}

	/** First around y, then around x. */
	setRotation({ x, y }) {
		const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y);
		this.rotation.set([
			cy, sx * sy, -cx * sy,
			0, cx, sx,
			sy, -sx * cy, cx * cy,
		]);
	}

	turn([x, y, z]) {
		const m = this.rotation;
		return {
			x: m[0] * x + m[3] * y + m[6] * z,
			y: m[1] * x + m[4] * y + m[7] * z,
			z: m[2] * x + m[5] * y + m[8] * z,
		};
	}

	shipToWorld(local) {
		const p = this.turn(local);
		return {
			x: p.x * SHIP_SCALE + this.shipAt.x, y: p.y * SHIP_SCALE + this.shipAt.y, z: p.z * SHIP_SCALE + SHIP_Z,
		};
	}

	ship(player, gunTimers, time, dt, shipType) {
		const ship = this.assets.ships[shipType];
		const at = screenToShip(this.playerPos.x, this.playerPos.y);
		this.shipAt.x = at.x;
		this.shipAt.y = at.y + SHIP_OFFSET_Y;
		this.shipVisible = true;

		const interval = 0.0035;
		this.engineTimer -= dt;
		for (let i = 1; this.engineTimer < 0; i++) {
			const { startSize, endSize, speed } = ship.engineParticle;
			for (const engine of ship.engines) {
				this.engineParticles.add(time, {
					born: time - interval * i, ttl: 0.075, pos: this.shipToWorld(engine), startSize, endSize, speed,
				});
			}
			this.engineTimer += interval;
		}

		const f = (Math.cos(time * 5) + 1) * 0.5;
		this.gfx.ship(ship.mesh, ship.diffuse, ship.specular, this.rotation,
			[this.shipAt.x, this.shipAt.y, SHIP_Z], SHIP_SCALE, SHIP_COLORS[player.ability].map(v => v * f));

		for (let i = 0; i < MAX_GUNS; i++) {
			if (gunTimers[i] <= 0) continue;
			const dir = player.guns[i].dir, mount = ship.gunMounts[i];
			const angle = Math.atan2(dir.x, dir.y);
			this.muzzleParticles.add(time, {
				born: time, ttl: 0.35, angle,
				pos: { x: mount[0] + Math.sin(angle) * 0.5, y: mount[1] - Math.cos(angle) * 0.5, z: mount[2] },
				startSize: [0.5, 1], endSize: [1, 2.3], speed: [0, 0, 0],
			});
			gunTimers[i] = -1;
		}
	}

	missileFired(ix, pos) {
		this.missileOldPos[ix].x = pos.x;
		this.missileOldPos[ix].y = pos.y;
	}

	missileTrails(missiles, time, dt) {
		this.missileTimer -= dt;
		if (this.missileTimer >= 0) return;
		let added = false;
		for (let i = 0; i < MAX_MISSILES; i++) {
			if (!missiles[i].isAlive()) continue;
			const old = this.missileOldPos[i], { x, y } = missiles[i].pos;
			const start = screenToShip(x, y), end = screenToShip(old.x, old.y);
			added = this.beamParticles.add(time, {
				born: time, ttl: 0.5, pos: { ...start, z: SHIP_Z }, end: { x: end.x - start.x, y: end.y - start.y },
			}) || added;
			old.x = x; old.y = y;
		}
		if (added) this.missileTimer = [0.03, 0.02, 0.01][this.settings.levelOfDetail];
	}

	particles(time) {
		const { gfx } = this, engine = this.sprites.EngineParticle.uv, muzzle = this.sprites.Muzzle.uv;
		gfx.use(gfx.programs.particle, this.assets.textures.sprites, Blend.Add, true);

		for (const p of this.engineParticles.alive(time)) {
			const t = (time - p.born) / p.ttl, c = 255 - 255 * t;
			const w = p.startSize[0] + (p.endSize[0] - p.startSize[0]) * t;
			const h = p.startSize[1] + (p.endSize[1] - p.startSize[1]) * t;
			const x = p.pos.x + p.speed[0] * t, y = p.pos.y + p.speed[1] * t, z = p.pos.z + p.speed[2] * t;
			this.quad3d(x - w, y + h, z, x + w, y + h, z, x - w, y - h, z, x + w, y - h, z, engine, rgb(c, c, c, c));
		}

		for (const p of this.beamParticles.alive(time)) {
			const c = 255 - 255 * (time - p.born) / p.ttl, z = SHIP_Z;
			const length = Math.hypot(p.end.x, p.end.y);
			if (length === 0) continue;
			const rx = -p.end.x / length, ry = -p.end.y / length;	// along the trail, forwards
			const ex = rx * 0.3, ey = ry * 0.3, ux = -ry * 0.05, uy = rx * 0.05;
			const x = p.pos.x, y = p.pos.y, x1 = x + p.end.x, y1 = y + p.end.y;
			this.quad3d(x + ex + ux, y + ey + uy, z, x1 - ex + ux, y1 - ey + uy, z,
				x + ex - ux, y + ey - uy, z, x1 - ex - ux, y1 - ey - uy, z, engine, rgb(c, c, c, c));
		}

		// muzzle flashes follow the ship
		if (!this.shipVisible) return;
		for (const p of this.muzzleParticles.alive(time)) {
			const t = (time - p.born) / p.ttl, c = 255 - 255 * t;
			const w = p.startSize[0] + (p.endSize[0] - p.startSize[0]) * t;
			const h = p.startSize[1] + (p.endSize[1] - p.startSize[1]) * t;
			const cos = Math.cos(p.angle), sin = Math.sin(p.angle);
			const corner = (cx, cy, sign) => this.shipToWorld([
				p.pos.x + sign * (cy * sin - cx * cos), p.pos.y + sign * (cx * sin - cy * cos), p.pos.z,
			]);
			const a = corner(w, -h, -1), b = corner(w, h, 1), d = corner(w, h, -1), e = corner(w, -h, 1);
			this.quad3d(a.x, a.y, a.z, b.x, b.y, b.z, d.x, d.y, d.z, e.x, e.y, e.z, muzzle, rgb(c, c, c, c));
		}
	}

	quad3d(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, uv, color) {
		const { gfx } = this;
		gfx.reserve();
		gfx.vertex3d(x0, y0, z0, uv[0], uv[1], color);
		gfx.vertex3d(x1, y1, z1, uv[2], uv[1], color);
		gfx.vertex3d(x2, y2, z2, uv[0], uv[3], color);
		gfx.vertex3d(x3, y3, z3, uv[2], uv[3], color);
	}

	// ---- the HUD ----

	hudCell(ix, x, y, size) {
		const u = (ix % 4) / 4, v = Math.trunc(ix / 4) / 4;
		this.gfx.rect(x, y, size, size, [u, v, u + 0.25, v + 0.25], WHITE);
	}

	number(value, x, y, size) {
		for (const digit of String(value)) {
			this.hudCell(Number(digit), x, y, size);
			x += size;
		}
	}

	score(value, x, y, size) {
		this.gfx.use(this.gfx.programs.sprite, this.assets.textures.hud, Blend.Alpha);
		this.number(value, x - String(value).length * size / 2, y, size);
	}

	hud(player) {
		const size = 16, right = WIDTH - 8, bottom = HEIGHT - 8;
		this.gfx.use(this.gfx.programs.sprite, this.assets.textures.hud, Blend.Alpha);
		const multiplier = String(Math.trunc(player.multiplier));
		const x = right - (1 + multiplier.length) * size;
		this.hudCell(HUD.X, x, bottom - 4 * size, size);
		this.number(multiplier, x + size, bottom - 4 * size, size);
		this.number(player.score, right - String(player.score).length * size, bottom - size, size);
		for (let i = 0; i < player.life - 1; i++) {
			this.hudCell(HUD.LifeFull, right - (i + 1) * size, bottom - 2.5 * size, size);
		}
	}

	/** Where the icon of an ability is at the top of the screen. */
	static abilityIconPos(ability) { return { x: 330 + (ability - 1) * 38, y: 4, size: 24 }; }

	abilityIcons(player, time, changedTime, level) {
		const { icons } = this.assets;
		for (let a = 1; a < Ability.Count; a++) {
			const { x, y, size } = GameView.abilityIconPos(a);
			const canUse = player.canUseAbility(a, level);
			this.picture(icons[a - 1], x, y, size, size, Blend.AlphaAdd, shade([1, 1, 1], canUse ? 0.5 : 0.15));
			if (canUse && a === player.ability) {
				this.picture(icons[a - 1], x, y, size, size, Blend.AlphaAdd, shade(ABILITY_COLORS[a]));
			}
		}

		// all of them near the ship for a second after a change
		const dt = time - changedTime;
		if (dt >= 1) return;
		const f = Math.cos(dt * PI_HALF), size = 32, pos = this.playerPos;
		const y = pos.y - 96 < 20 ? pos.y + 96 : pos.y - 96;
		let x = Math.min(Math.max(pos.x - size * 2, 0), WIDTH - size * 4);
		for (let a = 1; a < Ability.Count; a++) {
			this.picture(icons[a - 1], x, y, size, size, Blend.AlphaAdd, shade([1, 1, 1], 0.5 * f, f));
			if (a === player.ability) {
				this.picture(icons[a - 1], x, y, size, size, Blend.AlphaAdd, shade(ABILITY_COLORS[a], f, f));
			}
			x += size;
		}
	}

	briefingAbilityIcon(ability) {
		this.picture(this.assets.icons[ability - 1], WIDTH / 2 - 64, 300, 128, 128, Blend.Add, shade(ABILITY_COLORS[ability]));
	}

	bossWarning(bossTimer, time) {
		const scaleIn = normalizedPeriod(bossTimer, 4.75, 10), scale = scaleIn > 0 ? scaleIn * 128 : 1;
		const { warning } = this.assets.textures, h = 200 * scale;
		let w = 400 * scale;
		this.picture(warning, WIDTH / 2 - w / 2, HEIGHT / 2 - h / 2 - 50, w, h, Blend.Alpha);
		w += Math.sin(time * 3) * 10;
		this.picture(warning, WIDTH / 2 - w / 2, HEIGHT / 2 - h / 2 - 50, w, h, Blend.AlphaAdd);
	}

	leftRightBar(x0, y0, x1, y1, left, right) {
		const l = rgb(...left), r = rgb(...right);
		this.gfx.bar(x0, y0, x1, y1, l, r, l, r);
	}

	topBottomBar(x0, y0, x1, y1, top, bottom) {
		const t = rgb(...top), b = rgb(...bottom);
		this.gfx.bar(x0, y0, x1, y1, t, t, b, b);
	}

	/** Fills from the right; width is what is shown now, 0..300. */
	healthBar(width, hitAge) {
		const x = 20, y = 10, w = 300, h = 10, white = [255, 255, 255];
		let left = [255, 204, 197], right = [255, 50, 25];
		this.leftRightBar(x - 1, y - 1, x + w + 1, y + h + 1, right, left);
		if (hitAge <= 1) {
			right = mix(right, white, 1 - hitAge);
			left = mix(left, white, 1 - hitAge);
		}
		this.leftRightBar(x, y, x + w - width, y + h, [75, 75, 75], [75, 75, 75]);
		this.leftRightBar(x + w - width, y, x + w, y + h, mix(right, left, width / w), right);
	}

	energyBar(width, pickupAge) {
		const x = 480, y = 10, w = 300, h = 10, white = [255, 255, 255];
		let left = [80, 185, 52], right = [211, 237, 204];
		this.leftRightBar(x - 1, y - 1, x + w + 1, y + h + 1, right, left);
		if (pickupAge <= 1) {
			right = mix(right, white, 1 - pickupAge);
			left = mix(left, white, 1 - pickupAge);
		}
		this.leftRightBar(x + width, y, x + w, y + h, [75, 75, 75], [75, 75, 75]);
		this.leftRightBar(x, y, x + width, y + h, left, mix(left, right, width / w));
	}

	bossBars(lifeLeft, timeLeft) {
		const grey = [75, 75, 75], red = [255, 50, 25], blue = [100, 150, 255], y = 35, w = 300;
		this.leftRightBar(20, y, 20 + w, y + 4, grey, grey);
		this.leftRightBar(20 + w * (1 - lifeLeft), y, 20 + w, y + 4, red, red);
		this.leftRightBar(480, y, 480 + w, y + 4, grey, grey);
		this.leftRightBar(480, y, 480 + w * timeLeft, y + 4, blue, blue);
	}
}
