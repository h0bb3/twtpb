// Menu.cpp: the menus, drawn and handled in one go for each frame.
import { WIDTH, HEIGHT, PI } from '../model/common.js';
import { MAX_LEVELS } from '../model/model.js';
import { DEFAULTS, Input } from './input.js';

const CENTER = { align: 'center' };
const MIDDLE = { align: 'center', valign: 'middle' };

const NONE = -1, BACK = -2;
export const Main = { None: -1, Start: 0, Difficulty: 1, Highscores: 2, Options: 3, Credits: 4, Quit: 6, Count: 7 };
const Options = { None: -1, Graphics: 0, Sound: 1, Input: 2, Count: 3 };
const Graphics = { None: -1, LevelOfDetail: 0, Display: 1, Count: 2 };
const Controls = { None: -1, Mouse: 0, Keyboard: 1, Pad: 2, Count: 3 };

const KEYBOARD = [
	['MOVE_LEFT', 'kbdLeft'], ['MOVE_RIGHT', 'kbdRight'], ['MOVE_UP', 'kbdUp'], ['MOVE_DOWN', 'kbdDown'],
	['PREV_ABILITY', 'kbdPrev'], ['NEXT_ABILITY', 'kbdNext'], ['FIRE', 'kbdFire'], ['USE_ABILITY', 'kbdAbility'],
	['SET_RAPIDFIRE', 'kbdSetRapidFire'], ['SET_REGENERATION', 'kbdSetRegeneration'],
	['SET_TIMEWARP', 'kbdSetTimeWarp'], ['SET_MISSILES', 'kbdSetMissiles'],
];
const PAD = [
	['MOVE_LEFT_RIGHT', 'padXAxis'], ['MOVE_UP_DOWN', 'padYAxis'], ['FIRE', 'padFire'], ['USE_ABILITY', 'padAbility'],
	['SET_RAPIDFIRE', 'padSetRapidFire'], ['SET_REGENERATION', 'padSetRegeneration'],
	['SET_TIMEWARP', 'padSetTimeWarp'], ['SET_MISSILES', 'padSetMissiles'],
];

const CREDITS = [
	['GAME DESIGN and CONCEPT', "Tobias 'hObbE' Olsson"],
	['PROGRAMMING', "Tobias 'hObbE' Olsson\nJohannes 'johno' Norneby\nDaniel 'dntoll' Toll"],
	['GRAPHICS', "Mikael 'spjelk' Spejelkavik\nTobias 'hObbE' Olsson\nJohannes 'johno' Norneby"],
	['MUSIC and AUDIO', "Mats 'samplerinfo' Persson\nJohannes 'johno' Norneby\nTobias 'hObbE' Olsson"],
	['SPECIAL THANKS', 'Martin Blomberg, freelancer, miniyou\ntann, Solidbenny, TDJ, malice\nand all the other people at the Spell of Play Community.\nYou guys rock!'],
	['LINKS', 'www.spellofplay.com\nwww.johno.se'],
];

const PAGE = 29;	// scores that fit above the buttons

export class UpDownUp {
	constructor() { this.state = 0; }
	/** True when the button has been up, down and up again. */
	update(isPressed) {
		if (isPressed) {
			if (this.state === 1) this.state = 2;
		} else {
			if (this.state === 2) {
				this.state = 0;
				return true;
			}
			this.state = 1;
		}
		return false;
	}
	reset() { this.state = 0; }
}

export class Menu {
	/** core: {gameView, text, input, audio, settings, strings, saveSettings(), scores, fullscreen} */
	constructor(core) {
		Object.assign(this, core);
		this.time = 0;
		this.startScore = 0;
		this.level = 0;
		this.difficulty = 1;
		this.credits = new UpDownUp();
		this.reset();
	}

	reset() {
		this.hot = Main.Difficulty;
		this.main = Main.None;
		this.options = Options.None;
		this.graphics = Graphics.None;
		this.controls = Controls.None;
		this.binding = NONE;	// the control that waits for a key or a button
	}

	/** A control of the keyboard waits for its key. */
	get isBinding() { return this.controls === Controls.Keyboard && this.binding !== NONE; }
	get isShowingCredits() { return this.main === Main.Credits; }
	get isShowingScores() { return this.main === Main.Highscores; }

	/** Goes one menu back; false when there is none to leave. */
	back() {
		if (this.graphics !== Graphics.None) {
			this.hot = this.graphics;
			this.graphics = Graphics.None;
		} else if (this.binding !== NONE) this.binding = NONE;
		else if (this.controls !== Controls.None) {
			this.hot = this.controls;
			this.controls = Controls.None;
		}
		else if (this.options !== Options.None) {
			this.hot = this.options;
			this.options = Options.None;
		} else if (this.main === Main.Start) {
			this.hot = NONE;
			this.main = Main.Difficulty;
		}
		else if (this.main !== Main.None) {
			this.hot = this.main;
			this.main = Main.None;
		} else return false;
		return true;
	}

	/** Returns 'start', 'continue', 'surrender', 'quit' or null. */
	update(dt, model, isStill = false) {
		this.time += dt;
		if (this.main === Main.Credits) {
			this.scrollCredits(dt, isStill);
			return null;
		}
		this.gameView.staticBackground(this.time);
		this.gameView.logo(this.time, 100);

		switch (this.main) {
			case Main.None: return this.doMain(model);
			case Main.Start: return this.doJumpgates(model);
			case Main.Difficulty: this.doDifficulty(); break;
			case Main.Highscores: this.doHighscores(); break;
			case Main.Options: this.doOptions(); break;
		}
		return null;
	}

	// ---- the pages ----

	doMain(model) {
		const s = this.strings, x = WIDTH / 2 - 70;
		this.text.label(`\n\n${s.STATUS_REGISTERED}${s.STATUS_COPYRIGHT}`, 0, 450, WIDTH, HEIGHT - 460, { align: 'center', valign: 'bottom' });

		if (this.input.pad && this.audio.isLocked) {
			this.text.label('Click or press a key once: the browser keeps the sound off until then.', 0, 440, WIDTH, 0, CENTER);
		}

		const order = [Main.Difficulty, Main.Highscores, Main.Options, Main.Credits, Main.Quit];
		const at = order.indexOf(this.hot);
		if (this.input.isUp() && at > 0) this.setHot(order[at - 1]);
		if (this.input.isDownwards() && at < order.length - 1) this.setHot(order[at + 1]);

		if (this.button(x, 150, 140, 25, model.isPaused ? s.CONTINUE : s.START_GAME, Main.Difficulty)) {
			if (model.isPaused) {
				this.reset();
				return 'continue';
			}
			this.main = Main.Difficulty;
			this.hot = NONE;
		}
		if (this.button(x, 195, 140, 25, s.SHOW_HIGHSCORES, Main.Highscores)) {
			this.main = Main.Highscores;
			this.hot = NONE;
		}
		if (this.button(x, 240, 140, 25, s.SHOW_OPTIONS, Main.Options)) {
			this.main = Main.Options;
			this.hot = NONE;
			this.options = Options.None;
			this.controls = Controls.None;
			this.graphics = Graphics.None;
		}
		if (this.button(x, 285, 140, 25, s.SHOW_CREDITS, Main.Credits)) {
			this.main = Main.Credits;
			this.creditsY = 610;
			this.credits.reset();
		}
		if (this.button(x, 390, 140, 25, model.isPaused ? s.QUIT_CURRENT_GAME : s.EXIT_GAME, Main.Quit)) {
			return model.isPaused ? 'surrender' : 'quit';
		}
		return null;
	}

	doDifficulty() {
		const s = this.strings;
		if (this.hot === NONE) this.hot = 0;
		this.leftRight(2);
		this.headline(180, s.LEGIO_HEADLINE);
		this.text.label(s.LEGIO_HELPTEXT, WIDTH / 2 - 200, 230, 400, 60, CENTER);

		[['EASY', 0.5], ['MEDIUM', 1], ['HARD', 1.5]].forEach(([name, difficulty], i) => {
			const x = WIDTH / 2 + (i - 1) * 230;
			this.text.headline(s[`LEGIO_${name}_HEADLINE`], x - 95, 270, 190, 30);
			this.text.label(s[`LEGIO_${name}`], x - 95, 300, 190, 100, { wrap: true });
			if (this.button(x - 75, 420, 150, 25, s[`LEGIO_${name}_JOIN`], i)) {
				this.main = Main.Start;
				this.hot = NONE;
				this.difficulty = difficulty;
			}
		});

		if (this.backButton(500)) {
			this.hot = this.main;
			this.main = Main.None;
		}
	}

	doJumpgates(model) {
		const s = this.strings, w = 55;
		if (this.hot === NONE) this.hot = 0;
		this.leftRight(model.unlockedLevels);
		this.headline(180, s.JUMPGATES_HEADLINE);
		this.text.label(s.JUMPGATES_HELPTEXT1, WIDTH / 2 - 200, 230, 400, 60, CENTER);
		this.text.label(s.JUMPGATES_HELPTEXT2, 0, 320, WIDTH, 60, CENTER);

		for (let i = 0; i < MAX_LEVELS; i++) {
			const x = WIDTH / 2 - w * MAX_LEVELS / 2 + w * i, name = s.JUMPGATES_GATE.replace('%i', i + 1);
			if (i > model.unlockedLevels) {
				this.inactiveButton(x, 270, w - 5, 25, name);
			} else if (this.button(x, 270, w - 5, 25, name, i)) {
				this.reset();
				this.level = i;
				return 'start';
			}
		}
		if (this.backButton(450)) {
			this.main = Main.Difficulty;
			this.hot = NONE;
		}
		return null;
	}

	doHighscores() {
		const s = this.strings, { list } = this.scores;
		this.headline(140, s.HIGSCORE_HEADLINE);
		if (this.hot === NONE) this.hot = 0;
		if (this.input.isLeft() && this.hot === 0) this.setHot(1);
		if (this.input.isRight() && this.hot === 1) this.setHot(0);
		if (this.input.isDownwards() && this.hot >= 0) this.setHot(BACK);
		else if (this.input.isUp() && this.hot === BACK) this.setHot(0);

		this.startScore -= this.input.wheel;
		if (this.button(WIDTH / 2 - 145, HEIGHT - 90, 140, 25, s.HIGSCORE_PREV, 1)) this.startScore -= PAGE;
		if (this.button(WIDTH / 2 + 5, HEIGHT - 90, 140, 25, s.HIGSCORE_NEXT, 0)) this.startScore += PAGE;
		this.startScore = Math.max(Math.min(this.startScore, list.length - PAGE), 0);

		const page = list.slice(this.startScore, this.startScore + PAGE);
		const column = value => page.map(value).join('\n');
		this.text.label(column((_, i) => this.startScore + i + 1), 250, 170, 50, 0, { align: 'right' });
		this.text.label(column(score => score.name), 300, 170, 200, 0, CENTER);
		this.text.label(column(score => score.score), 500, 170, 200, 0);

		if (this.backButton(HEIGHT - 50)) {
			this.hot = Main.Highscores;
			this.main = Main.None;
		}
	}

	doOptions() {
		switch (this.options) {
			case Options.None: this.doOptionList(); break;
			case Options.Sound: this.doSound(); break;
			case Options.Graphics:
				if (this.graphics === Graphics.None) this.doGraphicsList();
				else if (this.graphics === Graphics.LevelOfDetail) this.doLevelOfDetail();
				else this.doDisplay();
				break;
			case Options.Input:
				if (this.controls === Controls.Mouse) this.doMouse();
				else if (this.controls === Controls.Keyboard) this.doKeyboard();
				else if (this.controls === Controls.Pad) this.doPad();
				else this.doControlList();
				break;
		}
	}

	/** A column of buttons and Back; returns the number of the one that was clicked. */
	list(texts) {
		if (this.hot === NONE) this.hot = 0;
		const last = texts.length - 1;
		if (this.input.isUp()) {
			if (this.hot === BACK) this.setHot(last);
			else if (this.hot > 0) this.setHot(this.hot - 1);
		} else if (this.input.isDownwards() && this.hot !== BACK) {
			this.setHot(this.hot < last ? this.hot + 1 : BACK);
		}
		let clicked = NONE;
		texts.forEach((text, i) => {
			if (this.button(WIDTH / 2 - 70, 180 + i * 40, 140, 25, text, i)) clicked = i;
		});
		if (clicked !== NONE) this.hot = NONE;
		return clicked;
	}

	doOptionList() {
		const s = this.strings;
		this.headline(140, s.OPTIONS_HEADLINE);
		this.options = this.list([s.OPTIONS_SHOW_GRAPHICS, s.OPTIONS_SHOW_AUDIO, s.OPTIONS_SHOW_CONTROLS]);
		if (this.backButton(340)) {
			this.main = Main.None;
			this.hot = Main.Options;
		}
	}

	doControlList() {
		const s = this.strings, texts = [s.CONTROLS_SHOW_MOUSE, s.CONTROLS_SHOW_KEYBOARD];
		if (this.input.pad) texts.push(s.CONTROLS_SHOW_GAMEPAD);
		this.headline(140, s.CONTROLS_HEADLINE);
		this.binding = NONE;
		this.controls = this.list(texts);
		if (this.backButton(340)) {
			this.options = Options.None;
			this.hot = Options.Input;
		}
	}

	doGraphicsList() {
		this.headline(140, 'Graphic Options');
		this.graphics = this.list(['Level of Detail', 'Select Window Mode']);
		if (this.backButton(340)) {
			this.options = Options.None;
			this.hot = Options.Graphics;
		}
	}

	doLevelOfDetail() {
		this.headline(140, 'Level of Detail');
		if (this.hot === NONE) this.hot = this.settings.levelOfDetail;
		this.leftRight(2);
		['Low', 'Medium', 'Awesome'].forEach((text, i) => {
			if (this.button(WIDTH / 2 - 215 + i * 145, 180, 140, 25, text, i, this.settings.levelOfDetail === i)) {
				this.settings.levelOfDetail = i;
				this.saveSettings();
			}
		});
		if (this.backButton(260)) {
			this.hot = this.graphics;
			this.graphics = Graphics.None;
		}
	}

	/** The browser decides the resolution; what is left is fullscreen or not. */
	doDisplay() {
		const s = this.strings, { fullscreen } = this, isOn = fullscreen.isOn();
		this.headline(140, s.MODE_HEADLINE);
		if (this.hot === (isOn ? 0 : 1)) this.hot = NONE;		// Alt+Enter or Esc made it the one that cannot be pressed
		if (this.hot === NONE) this.hot = !isOn && fullscreen.isPossible ? 0 : isOn ? 1 : BACK;
		if (this.input.isUp() && this.hot === BACK && fullscreen.isPossible) this.setHot(isOn ? 1 : 0);
		else if (this.input.isDownwards()) this.setHot(BACK);

		if (!isOn && fullscreen.isPossible) {
			if (this.button(250, 180, 140, 25, s.MODE_FULLSCREEN, 0)) {
				fullscreen.set(true);
				this.hot = BACK;
			}
		} else {
			this.inactiveButton(250, 180, 140, 25, s.MODE_FULLSCREEN);
		}
		if (isOn) {
			if (this.button(410, 180, 140, 25, s.MODE_WINDOWED, 1)) {
				fullscreen.set(false);
				this.hot = BACK;
			}
		} else {
			this.inactiveButton(410, 180, 140, 25, s.MODE_WINDOWED);
		}
		if (this.backButton(260)) {
			this.hot = this.graphics;
			this.graphics = Graphics.None;
		}
	}

	doSound() {
		const s = this.strings;
		this.headline(140, s.AUDIO_HEADLINE);
		this.column(1, 2);
		const areRaised = [
			this.amount(WIDTH / 2 - 145, 180, 290, 25, s.AUDIO_MUSIC_VOLUME, 'musicVolume', 0, 1, 1, 100),
			this.amount(WIDTH / 2 - 145, 215, 290, 25, s.AUDIO_SOUND_VOULME, 'soundVolume', 0, 1, 2, 100),
		];
		if (areRaised.includes(true)) this.audio.setMuted(false);	// who wants it louder wants to hear it
		if (this.backButton(260)) {
			this.hot = this.options;
			this.options = Options.None;
		}
	}

	doMouse() {
		const s = this.strings;
		this.headline(140, s.MOUSE_HEADLINE);
		this.column(1, 2);
		this.amount(WIDTH / 2 - 145, 180, 290, 20, s.MOUSE_SENSITIVITY, 'mouseSensitivity', 0.1, 4, 1);
		if (this.button(WIDTH / 2 - 70, 220, 140, 25, s.MOUSE_RESET, 2)) this.toDefaults(DEFAULTS.mouse);
		if (this.backButton(300)) {
			this.controls = Controls.None;
			this.hot = Controls.Mouse;
		}
	}

	doKeyboard() {
		const { input } = this;
		this.headline(140, this.strings.KEYBOARD_HEADLINE);
		this.bindings(KEYBOARD, 'KEYBOARD_', 'kbdSensitivity', DEFAULTS.keyboard, Controls.Keyboard,
			name => Input.keyName(this.settings[name]),
			name => {
				const code = input.firstPressed();
				if (code === null || code === 'Mouse0' || code === 'Enter' || code === 'Escape') return false;
				this.settings[name] = code;
				return true;
			});
	}

	doPad() {
		const { input } = this;
		if (!input.pad) {
			this.controls = Controls.None;
			return;
		}
		this.headline(140, this.strings.CONTROLLER_HEADLINE);
		this.text.label(input.pad.id, 0, 157, WIDTH, 25, MIDDLE);
		const isAxis = name => name.endsWith('Axis');
		this.bindings(PAD, 'CONTROLLER_', 'padSensitivity', DEFAULTS.pad, Controls.Pad,
			name => isAxis(name) ? input.padAxisName(name) : input.padButtonName(this.settings[name]),
			name => {
				const ix = isAxis(name) ? input.firstPadAxis() : input.padButtonPressed;
				if (ix < 0) return false;
				this.settings[name] = ix;
				return true;
			});
	}

	/** Two columns of controls, the sensitivity, Reset and Back. read(name) sets a control that waits. */
	bindings(list, prefix, sensitivity, defaults, controls, valueName, read) {
		const { input } = this, s = this.strings, count = list.length;
		if (this.hot === NONE) this.hot = 0;
		const isWaiting = this.binding !== NONE;
		if (!isWaiting) {
			const { hot } = this;
			if (input.isLeft() && hot > 0 && hot < count) this.setHot(hot - 1);
			else if (input.isRight() && hot >= 0 && hot < count - 1) this.setHot(hot + 1);
			else if (input.isUp()) {
				if (hot === BACK) this.setHot(count + 1);
				else if (hot >= count) this.setHot(hot - 1);
				else if (hot > 1) this.setHot(hot - 2);
			} else if (input.isDownwards() && hot !== BACK) {
				this.setHot(hot > count ? BACK : hot >= count - 2 ? Math.max(hot + 1, count) : hot + 2);
			}
		} else {
			this.hot = this.binding;
			if (read(list[this.binding][1])) {
				this.binding = NONE;
				this.saveSettings();
			}
		}

		let y = 180;
		list.forEach(([text, name], i) => {
			const title = s[prefix + text] + (this.binding === i ? '' : valueName(name));
			if (this.button(i % 2 ? WIDTH / 2 + 5 : WIDTH / 2 - 145, y, 140, 20, title, i, false, isWaiting)) {
				this.binding = this.binding === i ? NONE : i;
			}
			if (i % 2) y += 40;
		});
		this.amount(WIDTH / 2 - 145, y, 290, 20, s[`${prefix}SENSITIVITY`], sensitivity, 0.1, 4, count);
		if (this.button(WIDTH / 2 - 70, y + 40, 140, 25, s[`${prefix}RESET`], count + 1)) this.toDefaults(defaults);
		if (this.backButton(y + 120)) {
			this.binding = NONE;
			this.controls = Controls.None;
			this.hot = controls;
		}
	}

	toDefaults(defaults) {
		Object.assign(this.settings, defaults);
		this.saveSettings();
	}

	// ---- credits ----

	scrollCredits(dt, isStill = false) {
		this.drawCredits(this.creditsY, this.time);
		if (isStill) return;
		this.creditsY -= dt * 20;
		if (this.creditsY < -600) this.creditsY = 610;
		const isPressed = this.input.isDown('Mouse0') || this.input.isDown('Enter') || this.input.isDown('Space') || this.input.padButton >= 0;
		if (this.credits.update(isPressed)) {
			this.main = Main.None;
			this.hot = Main.Credits;
		}
	}

	/** y is the middle of the logo. Returns where the credits end. */
	drawCredits(y, time) {
		this.gameView.logo(time, y);
		y += 40;
		for (const [headline, body] of CREDITS) {
			const height = this.text.height(headline, 2) + 5;
			this.text.headline(headline, WIDTH / 2 - 100, y, 300, 0);
			this.text.label(body, WIDTH / 2 - 100, y + height, 300, 0);
			y += height + this.text.height(body) + 13;
		}
		return y;
	}

	// ---- widgets ----

	headline(y, text) { this.text.headline(text, 0, y, WIDTH, 40, CENTER); }

	setHot(id) {
		if (this.hot === id) return;
		this.hot = id;
		this.audio.play('GuiHot');
	}

	/** Left and right along a row 0..max, down to Back and up again. */
	leftRight(max) {
		if (this.hot !== BACK) {
			if (this.input.isRight() && this.hot < max) this.setHot(this.hot + 1);
			if (this.input.isLeft() && this.hot > 0) this.setHot(this.hot - 1);
			if (this.input.isDownwards()) this.setHot(BACK);
		} else if (this.input.isUp()) {
			this.setHot(0);
		}
	}

	/** Up and down from first to last and then Back. */
	column(first, last) {
		if (this.hot === NONE) this.hot = first;
		if (this.input.isUp()) {
			if (this.hot === BACK) this.setHot(last);
			else if (this.hot > first) this.setHot(this.hot - 1);
		} else if (this.input.isDownwards() && this.hot !== BACK) {
			this.setHot(this.hot < last ? this.hot + 1 : BACK);
		}
	}

	backButton(y) { return this.button(WIDTH / 2 - 70, y, 140, 25, this.strings.MENU_BACK, BACK); }

	/** Where the mouse is with a widget; hot only when it moves, so that keys can choose another. */
	mouseState(x, y, w, h) {
		const { input } = this, m = input.mouse;
		const isInside = m.x >= x + 1 && m.x < x + w - 1 && m.y >= y + 1 && m.y < y + h - 1;
		return {
			isHot: isInside && input.hasMouseMoved,
			isClicked: isInside && input.isClicked('Mouse0'),
			isSuperHot: isInside && (input.isDown('Mouse0') || input.isClicked('Mouse0')),
		};
	}

	isChosenByKey() {
		const { input } = this;
		return input.isPressed(input.confirmKey()) || input.isPressed('Enter') || input.padButtonPressed >= 0;
	}

	/** True when it is clicked. */
	button(x, y, w, h, text, id, isOn = false, ignoreKeys = false) {
		const { gameView: v } = this, isSelected = this.hot === id;
		const { isHot, isClicked, isSuperHot } = this.mouseState(x, y, w, h);
		const t = Math.abs(Math.cos(this.time * 2)), black = [0, 0, 0];
		const isLit = isSelected || isSuperHot;

		v.topBottomBar(x, y, x + w, y + h, black, isLit || isOn ? [123 + 123 * t, 94 + 94 * t, 8 + 8 * t] : [79, 111, 157]);
		if (isOn) {
			v.topBottomBar(x + 1, y + 1, x + w - 1, y + h - 1, [146, 88, 0], [246, 188, 15]);
			v.topBottomBar(x + 2, y + 2, x + w - 2, y + h - 2, [79, 111, 157], [26, 28, 30]);
		} else if (isLit) {
			const b = Math.abs(Math.cos(this.time * 2 + PI)) * 20;
			v.topBottomBar(x + 1, y + 1, x + w - 1, y + h - 1, [59 + b, 91 + b, 137 + b], [26, 28, 30]);
		} else {
			v.topBottomBar(x + 1, y + 1, x + w - 1, y + h - 1, [59, 91, 137], [6, 8, 10]);
		}
		const shift = isSuperHot ? 1 : 0;
		this.text.label(text, x + shift, y + shift, w, h, MIDDLE);

		if (isHot || isSuperHot) this.setHot(id);
		if (isClicked || (isSelected && !ignoreKeys && this.isChosenByKey())) {
			this.audio.play('GuiClick');
			return true;
		}
		return false;
	}

	inactiveButton(x, y, w, h, text) {
		this.gameView.topBottomBar(x, y, x + w, y + h, [0x33, 0x33, 0x33], [0x33, 0x33, 0x33]);
		this.gameView.topBottomBar(x + 1, y + 1, x + w - 1, y + h - 1, [0, 0, 0], [0, 0, 0]);
		this.text.label(text, x, y, w, h, { ...MIDDLE, color: '#777' });
	}

	/** A setting between min and max; shown times factor. True when the player raises it, also when it is at max already. */
	amount(x, y, w, h, text, name, min, max, id, factor = 1) {
		const { gameView: v, settings } = this, isSelected = this.hot === id;
		const { isHot, isClicked, isSuperHot } = this.mouseState(x, y, w, h);
		const t = Math.abs(Math.cos(this.time * 2));
		v.topBottomBar(x, y, x + w, y + h, [0, 0, 0], isSelected ? [123 + 123 * t, 94 + 94 * t, 8 + 8 * t] : [79, 111, 157]);
		v.topBottomBar(x + 1, y + 1, x + w - 1, y + h - 1, [29, 61, 107], [0, 0, 0]);

		let value = settings[name];
		if (isSelected) {
			if (this.input.isLeft()) value -= (max - min) / 100;
			if (this.input.isRight()) value += (max - min) / 100;
		}
		if (isSuperHot) value = (this.input.mouse.x - x) / (w - 2) * (max - min) + min;
		const isRaised = value > settings[name];
		value = Math.min(Math.max(value, min), max);

		const width = (w - 4) * (value - min) / (max - min);
		if (isSelected || isSuperHot) v.topBottomBar(x + 2, y + 2, x + 2 + width, y + h - 2, [109, 141, 187], [56, 58, 60]);
		else v.topBottomBar(x + 2, y + 2, x + 2 + width, y + h - 2, [79, 111, 157], [26, 28, 30]);
		this.text.label(text.replace(/%\.(\d)f/, (_, digits) => (value * factor).toFixed(digits)), x, y, w, h, MIDDLE);

		if (isHot || isSuperHot) this.setHot(id);
		if (value !== settings[name]) {
			settings[name] = value;
			if (!isSuperHot) this.audio.play('GuiClick');
			this.saveSettings();
		}
		if (isClicked) this.audio.play('GuiClick');
		return isRaised;
	}
}
