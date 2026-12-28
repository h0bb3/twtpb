// GameController.cpp and ViewManager.cpp: what is shown when, the sounds of the game, and the player's hands.
import { WIDTH, HEIGHT } from '../model/common.js';
import { MAX_ENEMIES, MAX_LEVELS, MAX_PLAYER_BULLETS, State } from '../model/model.js';
import { Ability, MAX_GUNS } from '../model/player.js';
import { GameView } from './gameview.js';
import { Input } from './input.js';
import { Menu, Main, UpDownUp } from './menu.js';

/**
 * The original ran as fast as it could, at hundreds of frames a second, and guns only fire on a whole step.
 * Longer steps than this make the fastest guns slower. The rules always take steps of this length.
 */
export const STEP = 1 / 480;
const MAX_FRAME = 0.1;

const ABILITY_NAMES = ['RAPID_FIRE', 'REGENERATION', 'TIME_WARP', 'MISSILES'];
const SHIP_KEYS = ['KeyY', 'KeyU', 'KeyI', 'KeyO'];
const PAUSE_BUTTON = { x: 752, y: 46, w: 28, h: 28 };	// for touch
const TOUCH_HELP = 'Touch screen: drag anywhere with one finger to fly and fire.\n' +
	'Hold a second finger down to use the ability. Tap an ability at the top to switch to it.';
const EPILOGUE_GAP = 80;	// from the text to the middle of the logo, which is 64 high
const CENTER = { align: 'center' };
const MIDDLE = { align: 'center', valign: 'middle' };

export class GameController {
	/** core: {gameView, text, input, audio, settings, strings, saveSettings(), scores, nameField, quit()} */
	constructor(core, model) {
		this.core = core;
		this.model = model;
		this.menu = new Menu(core);
		this.time = 60;		// so that nothing seems to have happened just now
		this.rest = 0;		// time that is too short for a step
		this.pending = { x: 0, y: 0 };
		this.shipType = 0;
		this.timers = {
			enemyHit: new Float64Array(MAX_ENEMIES), bulletHit: new Float64Array(MAX_PLAYER_BULLETS),
			gun: new Float64Array(MAX_GUNS),
		};
		this.playerHitTime = 0;
		this.energyPickupTime = 0;
		this.abilityChangedTime = 0;
		this.bossKilledTime = -Infinity;
		this.startLevelTime = this.time;
		this.health = 0;	// what the bars show
		this.energy = 0;
		this.showAbility = true;
		this.playerName = '';
		this.briefingButton = new UpDownUp();
		this.gameOverButton = new UpDownUp();
		this.epilogueButton = new UpDownUp();
		this.epilogueY = 610;

		model.target = this.makeTarget();
		core.input.onPointerLost = () => this.pause();
		core.input.onPadLost = () => this.pause();
		core.input.shipAt = () => model.player.pos;
		core.input.isBinding = () => this.menu.isBinding;
		core.input.isNaming = () => model.getState() === State.WaitingForName;
		core.input.isTapZone = at => this.tapTarget(at) !== null;
	}

	/** What the rules tell. */
	makeTarget() {
		const { audio, gameView } = this.core, { timers, model } = this;
		return {
			playerFireBullet: gunIx => {
				timers.gun[gunIx] = this.time;
				if (gunIx === 0) audio.play('PlayerShoot');
			},
			playerFireMissile: ix => {
				gameView.missileFired(ix, model.missiles[ix].pos);
				audio.play('MissileFire');
			},
			missileHitEnemy: () => audio.play('MissileHit'),
			hitEnemy: ix => {
				const enemy = model.enemies[ix];
				if (!enemy.isAlive()) {
					timers.enemyHit[ix] = this.time;
					audio.play(enemy.waveIx < 0 ? 'PlayerExplode' : 'EnemyExplode');
				} else if (!enemy.hasShield) {
					audio.play('EnemyDamage');
				}
			},
			resetEnemy: ix => { timers.enemyHit[ix] = 0; },
			playerBulletHit: ix => { timers.bulletHit[ix] = this.time; },
			hitPlayer: () => {
				this.playerHitTime = this.time;
				audio.play(model.player.isActive(model.levelTime) ? 'PlayerHit' : 'PlayerExplode');
			},
			energyPickup: () => {
				this.energyPickupTime = this.time;
				audio.play('EnergyPickup');
			},
			lifePickup: () => {},
			weaponPickup: () => audio.play('WeaponPickup'),
			bossKilled: () => { this.bossKilledTime = this.time; },
			startGame: level => {
				this.playerHitTime = 0;
				if (level === 0) {
					this.energyPickupTime = 0;
					this.health = this.energy = 0;
					for (const list of Object.values(timers)) list.fill(0);
				}
				this.startLevelTime = this.time;
			},
		};
	}

	setPaused(isPaused) {
		const wasPaused = this.model.isPaused;
		this.model.setPause(isPaused);
		if (this.model.isPaused !== wasPaused) this.core.onPauseChange?.(this.model.isPaused);
	}

	pause() {
		if (this.model.getState() === State.Playing) this.setPaused(true);
	}

	/** What was held is let go without a click, also where any press goes on. */
	loseFocus() {
		this.pause();
		for (const button of [this.briefingButton, this.gameOverButton, this.epilogueButton, this.menu.credits]) button.reset();
	}

	isShowingBriefing() {
		return !this.model.isPaused && this.model.getState() === State.WaitingForNextLevel &&
			this.time - this.bossKilledTime > (this.core.gameView.isRiftExploding ? 5.5 : 2.5);
	}

	onEscape() {
		const { model } = this, state = model.getState();
		if (state === State.WaitingForName) this.cancelName();
		else if (state === State.WaitingForNextLevel) model.nextLevel();
		else if (!this.menu.back()) this.setPaused(!model.isPaused);
	}

	cancelName() {
		this.model.endGame();
		this.menu.reset();
		this.core.input.spendAll();		// a button that is held must not press one in the menu
	}

	/** The middle of an ability's icon at the top. */
	static iconPlace(ability) {
		const { x, y, size } = GameView.abilityIconPos(ability);
		return [x + size / 2, y + size / 2];
	}

	/** Buttons on the glass while playing: 'pause', an ability, or null. */
	tapTarget({ x, y }) {
		const p = PAUSE_BUTTON;
		if (x > p.x - 12 && x < p.x + p.w + 20 && y > p.y - 14 && y < p.y + p.h + 14) return 'pause';
		if (y < 44) {
			for (let a = 1; a < Ability.Count; a++) {
				if (Math.abs(x - GameController.iconPlace(a)[0]) < 19) return a;
			}
		}
		return null;
	}

	frame(dt) {
		const { input, gameView, audio } = this.core, { model } = this;
		dt = Math.min(dt, MAX_FRAME);

		// Esc also lets go of the mouse, which has paused the game already
		if (input.isFirstPress('Escape') && performance.now() - input.unlockedAt > 300) this.onEscape();
		if (input.isStartPressed && model.getState() === State.Playing && (!model.isPaused || this.menu.main === Main.None)) {
			if (model.isPaused) {
				this.menu.reset();		// as Continue does
				this.setPaused(false);
			} else {
				this.pause();
			}
			input.padButtonPressed = -1;	// it must not press a button of the menu too
		}

		this.simulate(dt);
		const state = model.getState(), isBriefing = this.isShowingBriefing();
		const isLevel = !model.isPaused && (state === State.Playing || (state === State.WaitingForNextLevel && !isBriefing));
		input.setPlaying(isLevel || (state === State.GameOver && !model.isPaused));
		this.draw(dt);
		this.time += dt;

		const { isShowingCredits, isShowingScores } = this.menu;
		audio.updateMusic({
			isPlaying: isLevel,
			isBoss: model.boss !== null,
			isHiscore: isShowingCredits || isShowingScores || state === State.WaitingForName || state === State.GameCompleted,
			isBriefing,
			isMenu: !isShowingCredits && !isShowingScores && !isBriefing && (state === State.Starting || model.isPaused),
		});
		gameView.gfx.endFrame();
	}

	// ---- the rules ----

	simulate(dt) {
		const { input, gameView } = this.core, { model, pending } = this, { player } = model;
		if (model.isPaused) return;
		const isPlaying = model.getState() === State.Playing;
		if (isPlaying) {
			this.chooseAbility();
			pending.x += input.movement.x;
			pending.y += input.movement.y;
		} else {
			pending.x = pending.y = 0;
		}

		this.rest += dt;
		while (this.rest >= STEP) {
			this.rest -= STEP;
			gameView.remember(model);
			if (model.getState() === State.Playing) {
				const keys = input.steer(STEP);
				model.playerInput(pending.x + keys.x, pending.y + keys.y, input.isFiring(), input.isUsingAbility(), this.ability);
				pending.x = pending.y = 0;
			}
			model.update(STEP);
			if (player.isActive(model.levelTime)) {
				gameView.stepShip(player, STEP, this.shipType, (i, x, y) => {
					player.guns[i].pos.x = x;
					player.guns[i].pos.y = y;
				});
			}
		}
		gameView.setBetween(model, 1 - this.rest / STEP, STEP);
	}

	chooseAbility() {
		const { input, settings } = this.core, { player } = this.model, level = this.model.getLoopedLevelIx();
		let ability = player.ability;
		const next = step => {
			for (let a = ability + step; a > 0 && a < Ability.Count; a += step) {
				if (player.canUseAbility(a, level)) return a;
			}
			return ability;
		};
		if (input.isPressed(settings.kbdPrev)) ability = next(-1);
		if (input.isPressed(settings.kbdNext)) ability = next(1);
		const chosen = input.chosenAbility();
		if (chosen > 0 && player.canUseAbility(chosen, level)) ability = chosen;
		if (input.wheel > 0) ability = next(1);
		else if (input.wheel < 0) ability = next(-1);

		for (const at of input.tapped) {
			const target = this.tapTarget(at);
			if (target === 'pause') this.pause();
			else if (target !== null && player.canUseAbility(target, level)) ability = target;
		}

		ability = Math.min(Math.max(ability, 1), Ability.Count - 1);
		if (ability !== player.ability) this.abilityChangedTime = this.time;
		this.ability = ability;

		SHIP_KEYS.forEach((key, i) => { if (input.isDown(key) && !input.isBound(key)) this.shipType = i; });
	}

	// ---- the picture ----

	/**
	 * Redraws the current picture without advancing time or reading input, for saving a screenshot.
	 * When paused at the root pause menu of a game, hidePauseMenu draws the gameplay HUD instead of the pause overlay.
	 */
	drawStill(hidePauseMenu = true) {
		const { input } = this.core;
		const quiet = Object.assign(Object.create(input), {
			hasMouseMoved: false, wheel: 0, text: '', padButton: -1, padButtonPressed: -1,
			isUp: () => false, isDownwards: () => false, isLeft: () => false, isRight: () => false,
			isDown: () => false, isPressed: () => false, isClicked: () => false,
			firstPressed: () => null, firstPadAxis: () => -1, isConfirming: () => false, confirmKey: () => null,
		});
		const oldMenuInput = this.menu.input;
		this.core.input = this.menu.input = quiet;
		try {
			this.draw(0, { isStill: true, hidePauseMenu });
			this.core.gameView.gfx.endFrame();
		} finally {
			this.core.input = input;
			this.menu.input = oldMenuInput;
		}
	}

	draw(dt, { isStill = false, hidePauseMenu = false } = {}) {
		const { gameView: view, gfx } = { ...this.core, gfx: this.core.gameView.gfx }, { model, time } = this, { player, boss } = model;
		const state = model.getState();
		gfx.startFrame();
		this.core.text.startFrame();

		let still = 0;
		if (model.isPaused || (boss !== null && boss.getTimeLeft() <= 0.5)) still = 1;
		else if (boss !== null) still = model.getBossScale();
		view.background(dt, still);
		if (boss !== null) view.rift(time, this.bossKilledTime, model);
		view.glowLayer(model, time, this.timers);

		view.shipVisible = false;
		if (!player.isActive(model.levelTime)) {
			view.playerDeath(time, this.playerHitTime);
		} else if (state === State.Playing) {
			view.ship(player, this.timers.gun, time, dt, this.shipType);
		}
		view.missileTrails(model.missiles, time, dt);
		view.particles(time);

		const isGameStill = isStill && hidePauseMenu && model.isPaused && state === State.Playing && this.menu.main === Main.None;
		if (!isGameStill && (model.isPaused || state === State.Starting)) this.doMenu(dt, isStill);
		else if (state === State.Playing) this.drawPlaying(dt, isStill);
		else if (state === State.WaitingForNextLevel) this.doBriefing(isStill);
		else if (state === State.WaitingForName) this.doName(isStill);
		else if (state === State.GameOver) this.doGameOver(isStill);
		else if (state === State.GameCompleted) this.doEpilogue(dt, isStill);
		if (!isStill) {
			if (state !== State.WaitingForName) this.core.nameField.hide();
			if (state !== State.GameCompleted) {
				this.epilogueY = 610;
				this.epilogueButton.reset();
			}
		}
	}

	doMenu(dt, isStill = false) {
		const { menu, model } = this;
		const action = menu.update(dt, model, isStill);
		if (isStill) return;
		switch (action) {
			case 'start':
				model.startGame(menu.level, menu.difficulty);
				this.ability = model.player.ability;
				this.briefingButton.reset();
				break;
			case 'surrender': model.endGame(); menu.reset(); this.core.onPauseChange?.(false); break;
			case 'continue': this.setPaused(false); break;
			case 'quit': this.core.quit(); break;
		}
	}

	drawPlaying(dt, isStill = false) {
		const { gameView: view, input } = this.core, { model, time } = this, { player, boss, bossTimer } = model;
		const isActive = player.isActive(model.levelTime), max = 300;
		const follow = (now, goal) => now + (Math.trunc(goal * max) - now) * Math.min(dt * 10, 1);
		this.health = Math.min(Math.max(this.health, 0), max);
		if (this.health > max - 0.5) this.health = max;
		this.health = follow(this.health, isActive ? Math.max(player.shield, 0) / player.maxShield : 0);
		view.healthBar(this.health, time - this.playerHitTime);
		this.energy = follow(Math.min(Math.max(this.energy, 0), max), isActive ? player.energy / player.maxEnergy : 0);
		view.energyBar(this.energy, time - this.energyPickupTime);

		if (boss !== null) {
			if (bossTimer < 0 && boss.isAlive() && boss.getTimeLeft() > 0) view.bossBars(boss.getLifeLeft(), boss.getTimeLeft());
			if (bossTimer < 5 && bossTimer > 1) view.bossWarning(bossTimer, time);
		}
		view.hud(player);
		view.abilityIcons(player, time, this.abilityChangedTime, model.getLoopedLevelIx());
		if (input.usesTouch && !isStill) {
			const { x, y, w, h } = PAUSE_BUTTON, grey = [90, 110, 130];
			for (const left of [x + 5, x + w - 12]) view.leftRightBar(left, y + 4, left + 7, y + h - 4, grey, grey);
		}
	}

	doBriefing(isStill = false) {
		if (!this.isShowingBriefing()) return;
		const { gameView: view, text, strings, input } = this.core, { model, time } = this;
		view.briefingBackground(time);
		const isPressed = !isStill && (input.isConfirming() || input.isDown('Enter'));

		if (model.levelIx < 3 && model.loopCount === 0 && this.showAbility) {
			const name = ABILITY_NAMES[model.levelIx + 1];
			if (!isStill && this.briefingButton.update(isPressed)) {
				this.showAbility = false;
				this.startLevelTime = time;
			}
			text.headline(strings[`ABILITY_${name}_HEADLINE`], 0, 150, WIDTH, 0, CENTER);
			text.label(this.withKeyNames(strings[`ABILITY_${name}`]), 20, 200, WIDTH - 40, 0, { ...CENTER, wrap: true });
			view.briefingAbilityIcon(model.levelIx + 2);
			if (input.usesTouch) text.label(TOUCH_HELP, 20, 510, WIDTH - 40, 0, { ...CENTER, wrap: true });
			return;
		}

		const message = strings[`LEVEL_${(model.levelIx + 1) % MAX_LEVELS}`];
		const count = Math.trunc((time - this.startLevelTime) / 0.025);
		text.headline(strings.MESSAGE_HEADLINE, 0, 150, WIDTH, 0, CENTER);
		text.label(message.slice(0, count), 20, 0, WIDTH - 40, HEIGHT, { ...MIDDLE, wrap: true });
		if (!isStill && this.briefingButton.update(isPressed)) {
			if (count < message.length) {
				this.startLevelTime = -Infinity;	// all of it at once
			} else {
				model.nextLevel();
				this.showAbility = true;
			}
		}
	}

	withKeyNames(text) {
		const { settings: s, input } = this.core;
		const names = { f: 'Fire', e: 'Ability', 1: 'SetRapidFire', 2: 'SetRegeneration', 3: 'SetTimeWarp', 4: 'SetMissiles' };
		return text.replace(/%([kp])([fe1-4])/g, (_, device, what) => {
			if (device === 'k') return Input.keyName(s[`kbd${names[what]}`]);
			return input.pad ? ` or ${input.padButtonName(s[`pad${names[what]}`])}` : '';
		});
	}

	doName(isStill = false) {
		const { gameView: view, text, strings, input, scores, nameField } = this.core, { model, menu } = this;
		view.staticBackground(this.time);
		if (!isStill) {
			if (input.usesTouch || nameField.isShown) {		// also when a mouse has been used since
				nameField.show(this.playerName);
				this.playerName = nameField.value;
			} else {
				this.playerName += input.text.replace(/[^A-Za-z0-9]/g, '');
				if (input.isPressed('Backspace')) this.playerName = this.playerName.slice(0, -1);
			}
			this.playerName = this.playerName.slice(0, 32);
		}
		view.score(model.player.score, WIDTH / 2, 300 - 64, 32);
		text.label(strings.HIGHSCORE.replace('%s', this.playerName), 10, 10, WIDTH - 10, HEIGHT - 10, MIDDLE);
		if (isStill) return;

		if (nameField.takeCancel()) {
			this.cancelName();
			return;
		}
		if (input.isClicked('Enter') || input.isClicked('NumpadEnter') || nameField.takeSubmit()) {
			const place = this.playerName ? scores.getPlace(model.player.score) : -1;
			model.enterName(this.playerName);
			menu.reset();
			if (place >= 0) {
				menu.startScore = place;
				menu.main = Main.Highscores;
			}
		}
	}

	doGameOver(isStill = false) {
		const { text, strings, input } = this.core, { model } = this;
		text.label(strings.GAME_OVER.replace('%i', model.player.score), 0, 0, WIDTH, HEIGHT, MIDDLE);
		if (isStill) return;
		const isClicked = this.gameOverButton.update(input.isConfirming());
		model.playerInput(0, 0, isClicked, false, this.ability);
	}

	doEpilogue(dt, isStill = false) {
		const { text, strings, input } = this.core, y = this.epilogueY;
		text.headline(strings.EPILOGUE_HEADLINE, 100, y, WIDTH - 200, 0, CENTER);
		const height = text.label(strings.EPILOGUE_TEXT, 100, y + 30, WIDTH - 200, 0, { ...CENTER, wrap: true });
		const end = this.menu.drawCredits(y + 30 + height + EPILOGUE_GAP, this.time);
		if (isStill) return;
		this.epilogueY -= dt * 20;
		if (end < 0) this.epilogueY = 610;
		if (this.epilogueButton.update(input.isConfirming())) this.model.endGame();
	}
}
