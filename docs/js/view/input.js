// Input.cpp and InputDevice.cpp: keyboard, mouse, gamepad and touch, read once a frame.
// Mouse buttons are keys too, as in the original: Mouse0 fires and Mouse2 uses the ability.
import { WIDTH, HEIGHT } from '../model/common.js';

const FIRST_REPEAT = 0.3, REPEAT = 0.1;
const TOUCH_SPEED = 1.4;		// the ship moves a little more than the finger
const STICK = 1000, DEADZONE = 200;
// the bits of PointerEvent.buttons, which are not in the order of PointerEvent.button
const MOUSE_BUTTONS = [[1, 'Mouse0'], [2, 'Mouse2'], [4, 'Mouse1'], [8, 'Mouse3'], [16, 'Mouse4'], [32, 'Mouse5']];

export const DEFAULTS = {
	mouse: { mouseSensitivity: 1 },
	keyboard: {
		kbdLeft: 'ArrowLeft', kbdRight: 'ArrowRight', kbdUp: 'ArrowUp', kbdDown: 'ArrowDown',
		kbdPrev: 'KeyA', kbdNext: 'KeyS', kbdFire: 'Space', kbdAbility: 'ControlLeft',
		kbdSetRapidFire: 'KeyZ', kbdSetRegeneration: 'KeyX', kbdSetTimeWarp: 'KeyC', kbdSetMissiles: 'KeyV',
		kbdSensitivity: 1,
	},
	pad: {
		// as in the original: the right stick (that is -1; the left one works too), X, Y, B and A
		padXAxis: -1, padYAxis: -1, padFire: 4, padAbility: 5,
		padSetRapidFire: 2, padSetRegeneration: 3, padSetTimeWarp: 1, padSetMissiles: 0, padSensitivity: 1,
	},
};

const KEY_NAMES = {
	ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Space: 'Space',
	ControlLeft: 'Ctrl', ControlRight: 'Right Ctrl', ShiftLeft: 'Shift', ShiftRight: 'Right Shift',
	AltLeft: 'Alt', AltRight: 'Right Alt', Mouse1: 'Middle Button', Mouse2: 'Right Button',
};
const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'Left Stick', 'Right Stick',
	'Up', 'Down', 'Left', 'Right', 'Home'];

export class Input {
	/** surface takes the pointer; canvas is the game's 800x600. */
	constructor(surface, canvas, settings) {
		this.surface = surface;
		this.canvas = canvas;
		this.settings = settings;
		this.keys = new Map();		// code -> {isHeld, wasTapped, isDown, count, timer, isPressed, isReleased}
		this.taken = new Set();		// keys that went to the game and are not let go, also when they are spent
		this.typed = '';
		this.mouse = { x: -1, y: -1 };
		this.mouseMoved = false;
		this.pointer = null;		// the mouse in the window, while it steers without being locked
		this.moved = { x: 0, y: 0 };	// since the last frame, in the game's pixels
		this.movement = { x: 0, y: 0 };
		this.wheelSteps = 0;
		this.wheel = 0;
		this.isPlaying = false;		// the pointer steers the ship, and is not an arrow
		this.mouseButtons = new Set();	// what the mouse holds; fingers use the same codes, see touches
		this.spent = new Set();		// mouse buttons held since before the game became a menu: they mean nothing until let go
		this.padSpent = new Set();	// the same for buttons of the gamepad that were held under the help box
		this.touches = new Map();
		this.usesTouch = false;
		this.taps = [];
		this.isBinding = () => false;	// the menu waits for a key to bind, and takes any
		this.isNaming = () => false;	// the name for the highscores is written with the keys
		this.isAway = () => false;		// the page has a button of its own to press, and the keys are the browser's
		this.isCovered = () => false;	// the help box is over the game: keys and gamepad are not the game's
		this.onHelp = null;			// ?
		this.isTapZone = () => false;	// places on the screen that are buttons also while playing
		this.stick = { up: false, down: false, left: false, right: false };
		this.stickPressed = {};
		this.padButton = -1;
		this.padButtonPressed = -1;
		this.unlockedAt = -Infinity;
		this.onPointerLost = () => {};
		this.onPadLost = () => {};
		this.padKey = null;			// the gamepad that was read last, also while the window is not in front
		this.padsHeld = new Map();	// what was held on each gamepad then
		this.hasLostPad = false;
		this.shipAt = () => this.mouse;
		this.isStartPressed = false;
		this.hadFocus = true;
		this.onFirstUse = () => {};
		this.onMute = () => {};
		this.onFullscreen = null;	// Alt+Enter, where the page can be shown that way
		this.listen();
	}

	listen() {
		const { surface } = this;
		addEventListener('keydown', e => {
			this.onFirstUse();
			if (this.isAway() || this.isCovered() || e.target.closest?.('form')) return;	// the name field and its buttons take their own keys
			if (this.onFullscreen && this.isFullscreenKey(e)) {
				e.preventDefault();
				if (!e.repeat) this.onFullscreen();
				return;		// it is not an Enter too: nothing in the menu is pressed
			}
			if (e.metaKey || /^F\d+$/.test(e.key) || this.isBrowsers(e)) {
				this.taken.delete(e.code);
				return;
			}
			e.preventDefault();
			this.taken.add(e.code);
			if (e.repeat) return;
			if (this.onHelp && this.isHelpKey(e)) {
				this.onHelp();
				return;
			}
			if (this.isMuteKey(e)) {
				this.onMute();
				return;		// it must not be a letter of the name too, if the last life is lost before the next frame
			}
			this.hold(e.code);
			if (e.key.length === 1 && !e.ctrlKey && !e.altKey) this.typed += e.key;
		});
		addEventListener('keyup', e => {
			this.taken.delete(e.code);
			this.release(e.code);
		});
		addEventListener('blur', () => this.loseFocus());
		// fullscreen by a second finger: the one that steers has not moved because the picture has
		addEventListener('resize', () => { for (const touch of this.touches.values()) touch.isMisplaced = true; });
		document.addEventListener('visibilitychange', () => { if (document.hidden) this.loseFocus(); });	// there may be no blur

		surface.addEventListener('contextmenu', e => e.preventDefault());
		surface.addEventListener('wheel', e => {
			e.preventDefault();
			this.wheelSteps -= Math.sign(e.deltaY);
		}, { passive: false });
		surface.addEventListener('pointerdown', e => this.pointerDown(e));
		addEventListener('pointermove', e => this.pointerMove(e));
		document.documentElement.addEventListener('pointerleave', e => {
			// now it is outside, on the side where it left
			if (e.pointerType === 'mouse' && this.pointer) this.pointer = { x: e.clientX, y: e.clientY };
		});
		addEventListener('pointerup', e => this.pointerUp(e));
		addEventListener('pointercancel', e => this.pointerUp(e));

		document.addEventListener('pointerlockchange', () => {
			if (document.pointerLockElement) {
				if (!this.isPlaying) document.exitPointerLock();
			} else if (this.isPlaying) {
				this.unlockedAt = performance.now();
				this.onPointerLost();
			}
		});
		document.addEventListener('pointerlockerror', () => {});
	}

	// ---- events ----

	/** A key of the keyboard or a button that a control is set to. */
	isBound(code) {
		return Object.entries(this.settings).some(([name, value]) => name.startsWith('kbd') && value === code);
	}

	/** M turns the sound off and on, unless it is a letter of a name, or a control is or will be set to it. */
	isMuteKey(e) {
		return e.code === 'KeyM' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing &&
			!this.isNaming() && !this.isBinding() && !this.isBound(e.code);
	}

	/** ? shows the help, unless it is a letter of a name, or its key is or will be a control. */
	isHelpKey(e) {
		return e.key === '?' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing &&
			!this.isNaming() && !this.isBinding() && !this.isBound(e.code);
	}

	/** Alt+Enter, as on a PC. */
	isFullscreenKey(e) {
		return e.key === 'Enter' && e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing;
	}

	/**
	 * A shortcut of the browser, such as Ctrl+R, and not a key of the game. Ctrl is the ability by default, so what is
	 * bound stays the game's while it is held.
	 */
	isBrowsers(e) {
		if (!e.ctrlKey && !e.altKey) return false;
		if (['Control', 'Alt', 'AltGraph', 'Escape'].includes(e.key) || this.isBinding()) return false;
		if (e.repeat && this.taken.has(e.code)) return false;	// the game had it before Ctrl or Alt was pressed
		if (!this.isPlaying) return true;
		const isHistory = e.altKey && !e.ctrlKey && (e.code === 'ArrowLeft' || e.code === 'ArrowRight');
		if (isHistory && !this.isBound('AltLeft') && !this.isBound('AltRight')) return true;
		return !this.isBound(e.code);
	}

	key(code) {
		let key = this.keys.get(code);
		if (!key) {
			key = { isHeld: false, wasTapped: false, isDown: false, count: 0, timer: 0, isPressed: false, isReleased: false };
			this.keys.set(code, key);
		}
		return key;
	}

	hold(code) {
		const key = this.key(code);
		key.isHeld = true;
		key.wasTapped = true;	// counts also when it is released before the next frame
	}

	release(code) {
		this.key(code).isHeld = false;
	}

	/** What is held now means nothing until it is pressed again: the last shot must not press a button in the menu. */
	spendAll() {
		for (const code of this.mouseButtons) this.spent.add(code);
		this.mouseButtons.clear();
		for (const key of this.keys.values()) {
			key.isHeld = key.wasTapped = key.isDown = key.isPressed = key.isReleased = false;
			key.count = 0;
		}
		for (const touch of this.touches.values()) touch.isSpent = true;
	}

	/** The mouse holds these (PointerEvent.buttons) over something that is not the game: nothing until they are let go. */
	spendButtons(buttons) {
		for (const [bit, code] of MOUSE_BUTTONS) {
			if (buttons & bit && !this.mouseButtons.has(code)) this.spent.add(code);
		}
	}

	/** The window is no longer in front, and may not hear when things are let go. */
	loseFocus() {
		this.spendAll();	// letting go of a button after coming back is not a click
		this.touches.clear();
		this.taken.clear();
		this.hadFocus = false;	// there may be no frame before it is back
	}

	/** A finger holds it, and has not done so since before a pause. */
	isTouched(code) {
		return [...this.touches.values()].some(touch => touch.code === code && !touch.isSpent);
	}

	toGame(e) {
		const r = this.canvas.getBoundingClientRect();
		return { x: (e.clientX - r.left) / r.width * WIDTH, y: (e.clientY - r.top) / r.height * HEIGHT };
	}

	pointerDown(e) {
		this.onFirstUse();
		if (e.pointerType === 'touch') {
			this.usesTouch = true;
			const at = this.toGame(e);
			if (this.isPlaying && this.isTapZone(at)) {
				this.taps.push(at);
				return;
			}
			// the finger that steers may be lifted and put back while another uses the ability
			const isSteered = [...this.touches.values()].some(touch => touch.steers);
			const code = isSteered ? 'Mouse2' : 'Mouse0';
			this.touches.set(e.pointerId, { ...at, code, steers: !isSteered });
			this.mouse = at;
			this.mouseMoved = true;
			this.hold(code);
			return;
		}
		this.usesTouch = false;
		if (!document.pointerLockElement) {
			this.mouse = this.toGame(e);
			this.mouseMoved = true;
			if (this.isPlaying) this.lockPointer();
		}
		// pressed now, whatever was missed outside the window
		this.spent.delete(`Mouse${e.button}`);
		this.mouseButtons.delete(`Mouse${e.button}`);
		this.syncButtons(e.buttons);
	}

	pointerMove(e) {
		if (e.pointerType === 'touch') {
			const touch = this.touches.get(e.pointerId);
			if (!touch) return;
			const at = this.toGame(e);
			if (touch.steers && !touch.isMisplaced) {
				this.moved.x += (at.x - touch.x) * TOUCH_SPEED;
				this.moved.y += (at.y - touch.y) * TOUCH_SPEED;
			}
			touch.x = at.x; touch.y = at.y;
			touch.isMisplaced = false;
			if (!this.isPlaying) this.mouse = at;
			return;
		}
		const r = this.canvas.getBoundingClientRect(), s = this.settings.mouseSensitivity;
		if (this.isPlaying && !document.pointerLockElement) {
			this.moveUnlocked(e, r, s);
		} else if (this.isPlaying) {
			for (const m of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
				this.moved.x += m.movementX / r.width * WIDTH * s;
				this.moved.y += m.movementY / r.height * HEIGHT * s;
			}
		}
		if (!document.pointerLockElement) {
			this.mouse = this.toGame(e);
			this.mouseMoved = true;
		}
		// a second button pressed while the first is held gives a move, not a down
		this.syncButtons(e.buttons);
	}

	/**
	 * Makes the mouse buttons those of PointerEvent.buttons. One that is spent stays so until it is let go, and what a
	 * finger holds is not the mouse's to let go.
	 */
	syncButtons(buttons) {
		for (const [bit, code] of MOUSE_BUTTONS) {
			if (buttons & bit) {
				if (this.spent.has(code) || this.mouseButtons.has(code)) continue;
				this.mouseButtons.add(code);
				this.hold(code);
			} else {
				this.spent.delete(code);
				if (this.mouseButtons.delete(code) && !this.isTouched(code)) this.release(code);
			}
		}
	}

	/**
	 * The browser keeps the mouse, which can stop at the edge of the window before the ship has reached the edge of the
	 * picture. The closer it is, the faster the ship then goes; the rest of the way it is pushed (see update).
	 */
	moveUnlocked(e, r, sensitivity) {
		const last = this.pointer;
		this.pointer = { x: e.clientX, y: e.clientY };
		if (!last) return;
		const ship = this.shipAt();
		const share = (now, before, room, scale, mine, size) => {
			const d = (now - before) * scale * sensitivity;
			if (d === 0) return 0;
			const mouseLeft = Math.max(d > 0 ? room - before : before, 1) * scale * sensitivity;
			const shipLeft = d > 0 ? size - mine : mine;
			return d * Math.min(Math.max(shipLeft / mouseLeft, 1), 3);
		};
		this.moved.x += share(e.clientX, last.x, innerWidth, WIDTH / r.width, ship.x + this.moved.x, WIDTH);
		this.moved.y += share(e.clientY, last.y, innerHeight, HEIGHT / r.height, ship.y + this.moved.y, HEIGHT);
	}

	pointerUp(e) {
		this.onFirstUse();	// a finger counts for the browser when it is lifted
		if (e.pointerType === 'touch') {
			const touch = this.touches.get(e.pointerId);
			if (!touch) return;
			this.touches.delete(e.pointerId);
			if (!this.isPlaying) this.mouse = this.toGame(e);	// a mouse may have moved since
			// another finger, or the mouse, may hold the same
			if (!this.isTouched(touch.code) && !this.mouseButtons.has(touch.code)) this.release(touch.code);
			return;
		}
		if (!document.pointerLockElement) this.mouse = this.toGame(e);
		this.syncButtons(e.type === 'pointercancel' ? 0 : e.buttons);
	}

	lockPointer() {
		if (this.usesTouch || this.isCovered() || document.pointerLockElement || !this.surface.requestPointerLock) return;
		try {
			// refused without a click, or just after Esc: the mouse then steers as long as it is over the page
			this.surface.requestPointerLock()?.catch?.(() => {});
		} catch { /* the same */ }
	}

	/** isPlaying: the pointer is hidden and steers. */
	setPlaying(isPlaying) {
		if (isPlaying === this.isPlaying) return;
		this.isPlaying = isPlaying;
		this.surface.style.cursor = isPlaying ? 'none' : '';
		this.moved.x = this.moved.y = 0;
		this.pointer = null;
		if (isPlaying) {
			this.lockPointer();
			return;
		}
		this.spendAll();
		this.mouse = { x: -1, y: -1 };	// it has not been seen since it became the ship
		if (document.pointerLockElement) document.exitPointerLock();
	}

	// ---- once a frame ----

	update(dt) {
		for (const key of this.keys.values()) {
			const wasDown = key.isDown;
			key.isDown = key.isHeld || key.wasTapped;
			key.wasTapped = false;
			key.isReleased = wasDown && !key.isDown;
			key.isPressed = false;
			if (!key.isDown) {
				key.count = 0;
				continue;
			}
			key.timer -= dt;
			if (key.count === 0 || key.timer < 0) {
				key.timer = key.count === 0 ? FIRST_REPEAT : REPEAT;
				key.count++;
				key.isPressed = true;
			}
		}
		if (this.isPlaying && this.pointer && !document.pointerLockElement) {
			const { x, y } = this.pointer;
			if (x <= 2) this.moved.x -= WIDTH * dt;
			if (x >= innerWidth - 3) this.moved.x += WIDTH * dt;
			if (y <= 2) this.moved.y -= WIDTH * dt;
			if (y >= innerHeight - 3) this.moved.y += WIDTH * dt;
		}
		this.movement = this.moved;
		this.moved = { x: 0, y: 0 };
		this.wheel = this.wheelSteps;
		this.wheelSteps = 0;
		this.text = this.typed;
		this.typed = '';
		this.hasMouseMoved = this.mouseMoved;
		this.mouseMoved = false;
		this.tapped = this.taps;
		this.taps = [];
		this.updatePad();
	}

	isDown(code) { return this.keys.get(code)?.isDown === true; }
	/** Just pressed, and again and again while held. */
	isPressed(code) { return this.keys.get(code)?.isPressed === true; }
	/** Just released. */
	isClicked(code) { return this.keys.get(code)?.isReleased === true; }
	/** Just pressed, without repeats. */
	isFirstPress(code) { return this.isPressed(code) && this.keys.get(code).count === 1; }
	firstPressed() {
		for (const [code, key] of this.keys) if (key.isPressed && key.count === 1) return code;
		return null;
	}

	static keyName(code) { return KEY_NAMES[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num '); }

	// ---- the gamepad ----

	updatePad() {
		const hasFocus = document.hasFocus(), isBack = hasFocus && !this.hadFocus;
		this.hadFocus = hasFocus;
		this.pad = null;
		let fresh = [];		// the buttons that are pressed now and were not at the last frame
		if (hasFocus) {		// it belongs to the window in front, as the keys do; without focus none is seen, and none is lost
			let pads = [];
			try {
				pads = [...navigator.getGamepads?.() ?? []].filter(pad => pad?.connected);
			} catch { /* not allowed in this frame */ }
			fresh = this.choosePad(pads, isBack);
		}
		// Under the help box the gamepad stays, so that its pages of the menu do, but nothing on it is pressed; what is
		// held when the box closes is spent until let go.
		const isCovered = this.isCovered();
		for (const ix of this.padSpent) if (this.pad?.buttons[ix]?.pressed !== true) this.padSpent.delete(ix);
		if (isCovered) {
			this.pad?.buttons.forEach((button, ix) => { if (button.pressed) this.padSpent.add(ix); });
			fresh = [];
		}

		// the stick as four keys, with some slack
		const { x, y } = this.padStick();
		for (const [name, value] of [['up', -y], ['down', y], ['left', -x], ['right', x]]) {
			const isOn = value > (this.stick[name] ? 200 : 500);
			this.stickPressed[name] = isOn && !this.stick[name] && !isCovered;
			this.stick[name] = isOn;
		}

		this.padButtonPressed = -1;
		if (isBack || isCovered) this.padButton = this.firstPadButton();		// held since before: not pressed now
		if (this.padButton >= 0 && !this.isPadDown(this.padButton)) this.padButton = -1;
		const isStandard = this.pad?.mapping === 'standard';
		const pressed = fresh.find(ix => !(isStandard && ix >= 12 && ix <= 15));	// the cross is a stick
		if (this.padButton < 0 && pressed !== undefined) {
			this.padButton = this.padButtonPressed = pressed;
			this.onFirstUse();
		}
		this.isStartPressed = isStandard && fresh.includes(9);	// also while another button is held
	}

	/**
	 * Reads the same gamepad as before while it is there; in the menu also another, when a button of it is pressed.
	 * Tells when the one that was read is gone. Returns the buttons of the chosen one that have just been pressed.
	 */
	choosePad(pads, isBack) {
		const key = pad => `${pad.index} ${pad.id}`;	// another gamepad may get the same place
		const before = this.padsHeld;
		this.padsHeld = new Map(pads.map(pad => [key(pad), pad.buttons.flatMap((b, ix) => b.pressed ? [ix] : [])]));
		const fresh = pad => {
			const held = this.padsHeld.get(key(pad)), last = before.get(key(pad));
			// one that comes back may have a button held, or pressed to wake it: that must not press Continue
			if (isBack || (!last && this.hasLostPad)) return [];
			return last ? held.filter(ix => !last.includes(ix)) : held;
		};

		let pad = pads.find(pad => key(pad) === this.padKey);
		if (!pad && this.padKey !== null) {
			this.hasLostPad = true;
			this.onPadLost();
		}
		if (!pad || (!this.isPlaying && !fresh(pad).length)) pad = pads.find(pad => fresh(pad).length) ?? pad ?? pads[0];
		this.pad = pad ?? null;
		this.padKey = pad ? key(pad) : null;
		return pad ? fresh(pad) : [];
	}

	/** Where the stick is, -1000..1000 each way. The other stick and the cross of a standard gamepad work as well. */
	padStick() {
		if (!this.pad) return { x: 0, y: 0 };
		const isStandard = this.pad.mapping === 'standard';
		const read = ix => (this.pad.axes[ix] ?? 0) * STICK;
		const axis = (name, less, more) => {
			const ix = this.axis(name);
			let value = read(ix);
			if (isStandard) {
				const other = read(ix ^ 2);
				if (Math.abs(other) > Math.abs(value)) value = other;
				value += (this.isPadDown(more) - this.isPadDown(less)) * STICK;
			}
			return Math.min(Math.max(value, -STICK), STICK);
		};
		return { x: axis('padXAxis', 14, 15), y: axis('padYAxis', 12, 13) };
	}

	/** The number of an axis; nobody has chosen one when it is negative. */
	axis(name) {
		const ix = this.settings[name], isY = name === 'padYAxis';
		return ix >= 0 ? ix : (this.pad.mapping === 'standard' ? 2 : 0) + (isY ? 1 : 0);
	}

	isPadDown(ix) { return this.pad?.buttons[ix]?.pressed === true && !this.padSpent.has(ix); }
	firstPadButton() { return this.pad ? this.pad.buttons.findIndex(b => b.pressed) : -1; }
	firstPadAxis() { return this.pad && !this.isCovered() ? this.pad.axes.findIndex(a => Math.abs(a) > 0.5) : -1; }
	padButtonName(ix) { return (this.pad?.mapping === 'standard' && PAD_NAMES[ix]) || `Button ${ix + 1}`; }
	/** For the help: without a gamepad to ask, the names of a standard one. */
	padHelpName(ix) { return this.pad ? this.padButtonName(ix) : PAD_NAMES[ix] ?? `Button ${ix + 1}`; }
	padAxisName(name) {
		const ix = this.axis(name);
		return (this.pad?.mapping === 'standard' && ['Left X', 'Left Y', 'Right X', 'Right Y'][ix]) || `Axis ${ix + 1}`;
	}

	// ---- what it means ----

	isUp() { return this.isPressed(this.settings.kbdUp) || this.isPressed('ArrowUp') || this.stickPressed.up; }
	isDownwards() { return this.isPressed(this.settings.kbdDown) || this.isPressed('ArrowDown') || this.stickPressed.down; }
	isLeft() { return this.isPressed(this.settings.kbdLeft) || this.isPressed('ArrowLeft') || this.stickPressed.left; }
	isRight() { return this.isPressed(this.settings.kbdRight) || this.isPressed('ArrowRight') || this.stickPressed.right; }

	isFiring() {
		return this.isDown('Mouse0') || this.isDown(this.settings.kbdFire) || this.isPadDown(this.settings.padFire);
	}
	/**
	 * The key to fire with, where it also chooses in menus and briefings. Alt does not: it is there for Alt+Enter, and is
	 * down before the Enter comes.
	 */
	confirmKey() {
		const fire = this.settings.kbdFire;
		return fire.startsWith('Alt') ? null : fire;
	}
	/** As isFiring, outside the fight. */
	isConfirming() {
		return this.isDown('Mouse0') || this.isDown(this.confirmKey()) || this.isPadDown(this.settings.padFire);
	}
	isUsingAbility() {
		return this.isDown('Mouse2') || this.isDown(this.settings.kbdAbility) || this.isPadDown(this.settings.padAbility);
	}
	/** The ability a key or button chooses now, 1..4, or 0. */
	chosenAbility() {
		const s = this.settings;
		const names = ['SetRapidFire', 'SetRegeneration', 'SetTimeWarp', 'SetMissiles'];
		let chosen = 0;
		names.forEach((name, i) => {
			if (this.isDown(s[`kbd${name}`]) || this.isPadDown(s[`pad${name}`])) chosen = i + 1;
		});
		return chosen;
	}

	/** How far keys and stick move the ship in dt seconds, in the game's pixels. */
	steer(dt) {
		const s = this.settings, speed = 0.4 * dt * s.kbdSensitivity;
		let x = (this.isDown(s.kbdRight) - this.isDown(s.kbdLeft)) * speed;
		let y = (this.isDown(s.kbdDown) - this.isDown(s.kbdUp)) * speed;
		const { x: px, y: py } = this.padStick(), length = Math.hypot(px, py);
		if (length > DEADZONE) {
			const f = (length - DEADZONE) / length * dt * 0.0005 * s.padSensitivity;
			x += px * f;
			y += py * f;
		}
		return { x: x * WIDTH, y: y * HEIGHT };
	}
}
