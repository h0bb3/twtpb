// T.W.T.P.B., They Want Their Planet Back. Loads everything, shows the splash and runs the game.
import { WIDTH, HEIGHT, rng } from './model/common.js';
import { Model, State } from './model/model.js';
import { Audio } from './view/audio.js';
import { Files } from './view/files.js';
import { CornerButtons } from './view/corner.js';
import { Blend, Gfx, rgb } from './view/gfx.js';
import { GameController, STEP } from './view/gamecontroller.js';
import { GameView, normalizedPeriod } from './view/gameview.js';
import { Help } from './view/help.js';
import { Input } from './view/input.js';
import { Main } from './view/menu.js';
import { SaveBox } from './view/savebox.js';
import { TextLayer } from './view/text.js';
import { keepMusic, keepOffline } from './offline.js';
import { DEFAULT_SETTINGS, store } from './store.js';

const BASE = new URL('../assets/', import.meta.url).href;
const SHIPS = ['sumo', 'thesvurd', 'transmorpher', 'samurai'];
const TEXTURES = {
	sprites: 'sprites', hud: 'hud', background: 'merged_bg_tiles', briefing: 'brief_text_area', empire: 'empire_logo',
	explosion: 'explosion', shockwave: 'shockwave', shockwaveBlue: 'shockwave_blue', warning: 'warning',
	cloud1: 'rift_cloud1', cloud2: 'rift_cloud2', ramp: 'rift_ramp',
};
const WRAPPED = new Set(['background', 'cloud1', 'cloud2']);

const $ = id => document.getElementById(id);

async function get(file, cache) {
	const response = await fetch(BASE + file, { cache });
	if (!response.ok) throw new Error(`${file}: ${response.status}`);
	return response;
}

const getJson = async (name, cache) => (await get(`${name}.json`, cache)).json();

async function getImage(name, cache) {
	const url = URL.createObjectURL(await (await get(`${name}.png`, cache)).blob());
	try {
		return await new Promise((resolve, reject) => {
			const image = new Image();
			image.onload = () => resolve(image);
			image.onerror = () => reject(new Error(`${name}.png could not be read`));
			image.src = url;
		});
	} finally {
		URL.revokeObjectURL(url);
	}
}

const ICONS = [1, 2, 3, 4].map(i => `images/ability_${i}`);
const JSONS = ['levels', 'sprites', 'strings', ...SHIPS.map(name => `ships/${name}`)];
const IMAGES = [
	...Object.values(TEXTURES).map(name => `images/${name}`), ...ICONS,
	...SHIPS.flatMap(name => [`ships/${name}_diffuse`, `ships/${name}_specular`]),
];

/** After a failure, call it again with the same files (and audio). */
async function loadAssets(gfx, audio, files, onProgress) {
	const contents = [...JSONS.map(name => files.read(name, getJson)), ...IMAGES.map(name => files.read(name, getImage))];
	const jobs = [
		...contents,
		// a sound that cannot be read must not stop the game
		...audio.loads(BASE).map(job => job.catch(error => console.warn(error))),
	];
	let done = 0, isOver = false;
	try {
		await Promise.all(jobs.map(job => job.then(() => { if (!isOver) onProgress(++done / jobs.length); })));
	} finally {
		isOver = true;		// the others still come after one has failed
	}

	// only now, so that nothing is made twice on the graphics card
	const read = await Promise.all(contents), file = Object.fromEntries([...JSONS, ...IMAGES].map((name, i) => [name, read[i]]));
	return {
		textures: Object.fromEntries(Object.entries(TEXTURES).map(([key, name]) =>
			[key, gfx.texture(file[`images/${name}`], { wrap: WRAPPED.has(key) })])),
		icons: ICONS.map(name => gfx.texture(file[name])),
		ships: SHIPS.map(name => {
			const ship = file[`ships/${name}`];
			return {
				...ship, mesh: gfx.mesh(ship.vertices),
				diffuse: gfx.texture(file[`ships/${name}_diffuse`]), specular: gfx.texture(file[`ships/${name}_specular`]),
			};
		}),
		levels: file.levels, sprites: file.sprites, strings: file.strings,
	};
}

/** The line in the middle of the picture while there is no game to see. */
const status = {
	show(text) {
		$('message').textContent = text;
		$('status').hidden = false;
	},
	hide() { $('status').hidden = true; },
	/** Shows what went wrong, and waits until the player wants to try again. */
	async askRetry(text) {
		const button = $('retry');
		this.show(text);
		button.hidden = false;
		button.focus();
		await new Promise(resolve => button.addEventListener('click', resolve, { once: true }));
		button.hidden = true;
	},
};

/** Splash.cpp: Spell of Play, and then the name of the game. */
class Splash {
	constructor(gameView) {
		this.gameView = gameView;
		this.start();
	}
	start() { this.time = 7; }
	/** False when it is over. */
	frame(dt) {
		const { gameView: view } = this;
		this.time -= dt * 2;	// the original took the time twice
		const t = this.time, extra = (1 - normalizedPeriod(t, 0, 7)) * 0.3;
		let sop = 1, twtpb = 0;
		if (t > 6) sop = 7 - t;
		if (t > 4 && t < 5) { sop = t - 4; twtpb = 5 - t; }
		if (t <= 4) { sop = 0; twtpb = 1; }
		if (t < 1) twtpb = Math.max(t, 0);
		const grey = c => rgb(c * 255, c * 255, c * 255);
		view.gfx.startFrame();
		view.gfx.use(view.gfx.programs.sprite, view.assets.textures.sprites, Blend.Add);
		view.sprite('Logo', WIDTH / 2, HEIGHT / 2, grey(sop), 0, 1.5 + extra);
		view.sprite('TWTPB', WIDTH / 2, HEIGHT / 2, grey(twtpb), 0, 2 + extra);
		view.gfx.endFrame();
		return t > 0;
	}
}

/** The keyboard of a phone needs a real field to write in. */
class NameField {
	constructor(form) {
		this.form = form;
		this.field = form.querySelector('input');
		this.isSubmitted = this.isCancelled = false;
		form.addEventListener('submit', e => {
			e.preventDefault();
			this.isSubmitted = true;
		});
		form.querySelector('[type=button]').addEventListener('click', () => { this.isCancelled = true; });
		form.addEventListener('keydown', e => {
			if (e.key !== 'Escape' || e.isComposing) return;	// it may also close the suggestions of a keyboard
			e.preventDefault();
			this.isCancelled = true;
		});
	}
	get isShown() { return !this.form.hidden; }
	get value() { return this.field.value.replace(/[^A-Za-z0-9]/g, ''); }
	show(value) {
		if (!this.form.hidden) return;
		this.form.hidden = false;
		this.field.value = value;
		this.field.focus();
	}
	hide() {
		this.isSubmitted = this.isCancelled = false;	// both can come before the same frame
		if (this.form.hidden) return;
		this.form.hidden = true;
		this.field.blur();
	}
	takeSubmit() {
		const was = this.isSubmitted;
		this.isSubmitted = false;
		return was;
	}
	takeCancel() {
		const was = this.isCancelled;
		this.isCancelled = false;
		return was;
	}
}

const fullscreen = {
	isPossible: Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled),
	isOn: () => Boolean(document.fullscreenElement || document.webkitFullscreenElement),
	set(isOn) {
		const root = document.documentElement;
		const done = isOn ? (root.requestFullscreen ?? root.webkitRequestFullscreen)?.call(root, { navigationUI: 'hide' })
			: (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document);
		done?.catch?.(() => {});
	},
};

/** Keeps the screen on while it is wanted: nobody touches it who plays with a gamepad. */
class ScreenLock {
	constructor() {
		this.isWanted = this.isAsking = false;
		this.lock = null;
		this.askAt = 0;
	}
	/** To be told every frame: a browser that refuses, or lets go to spare the battery, is asked again after a while. */
	want(isWanted) {
		this.isWanted = isWanted;
		if (!isWanted) this.letGo();
		else if (!this.isAsking && (this.lock?.released ?? true) && performance.now() >= this.askAt) this.ask();
	}
	async ask() {
		if (!('wakeLock' in navigator)) return;
		this.isAsking = true;
		this.askAt = performance.now() + 10000;
		try {
			this.lock = await navigator.wakeLock.request('screen');
		} catch { /* the screen goes dark as it would have */ }
		this.isAsking = false;
		if (!this.isWanted) this.letGo();	// it came too late
	}
	letGo() {
		this.lock?.release().catch(() => {});
		this.lock = null;
		this.askAt = 0;
	}
}

/**
 * Both canvases as large as the window allows, in the proportions of the original. The keyboard of a phone covers the
 * window without making it smaller; only visualViewport tells what is left, and where. Zooming in changes that too, but
 * must not make the picture smaller.
 */
function fit(stage, canvases) {
	const seen = window.visualViewport, isUsed = Boolean(seen) && seen.scale < 1.01, root = document.documentElement.style;
	if (isUsed) {
		root.setProperty('--top', `${seen.offsetTop}px`);
		root.setProperty('--height', `${seen.height}px`);
	} else {
		root.removeProperty('--top');
		root.removeProperty('--height');
	}
	const above = parseFloat(getComputedStyle(stage.parentElement).paddingTop);
	const w = innerWidth, h = Math.max((isUsed ? seen.height : innerHeight) - above, 0), scale = Math.min(w / WIDTH, h / HEIGHT);
	const width = Math.floor(WIDTH * scale), height = Math.floor(HEIGHT * scale);
	stage.style.width = `${width}px`;
	stage.style.height = `${height}px`;
	const pixels = Math.min(devicePixelRatio || 1, 2560 / width);
	for (const canvas of canvases) {
		const cw = Math.max(Math.round(width * pixels), 1), ch = Math.max(Math.round(height * pixels), 1);
		if (canvas.width !== cw || canvas.height !== ch) {
			canvas.width = cw;
			canvas.height = ch;
		}
	}
}

async function main() {
	globalThis.isStarted = true;	// index.html shows Try again if this never comes
	const stage = $('stage'), canvas = $('game'), textCanvas = $('text');
	const saved = store.load();
	const settings = { ...DEFAULT_SETTINGS, ...saved.settings }, scores = store.scores(saved.scores);

	let controller = null, gfx = null, splash = null, isSplash = false, hasWebGL = true, pausedShot = null;
	const dropPausedShot = () => { pausedShot = null; };
	const showRestoring = () => status.show('Restoring graphics…');
	canvas.addEventListener('webglcontextlost', e => {
		e.preventDefault();		// so that it comes back
		dropPausedShot();
		help.refreshShot();
		if (!controller) return;	// still loading, and that is what the status says
		controller.pause();
		showRestoring();
	});
	canvas.addEventListener('webglcontextrestored', () => {
		gfx?.restore();
		help.refreshShot();
		if (controller) status.hide();
	});
	const text = new TextLayer(textCanvas);
	const resize = () => {
		fit(stage, [canvas, textCanvas]);
		dropPausedShot();
		text.isDirty = true;
	};
	resize();
	addEventListener('resize', resize);
	window.visualViewport?.addEventListener('resize', resize);
	window.visualViewport?.addEventListener('scroll', resize);	// iOS moves the page up behind its keyboard

	const audio = new Audio(settings);
	const input = new Input($('surface'), canvas, settings);
	input.onFirstUse = () => audio.unlock();
	input.onMute = () => audio.toggleMute();
	if (fullscreen.isPossible) input.onFullscreen = () => fullscreen.set(!fullscreen.isOn());

	input.isAway = () => !$('retry').hidden;

	/** What was read replaces what there is, also while the game is loading. */
	const applySave = ({ unlockedLevels, settings: read, scores: list }) => {
		saved.unlockedLevels = unlockedLevels;
		Object.assign(settings, read);
		scores.list.splice(0, Infinity, ...list);
		if (controller) {
			const { model, menu } = controller;
			model.unlockedLevels = unlockedLevels;
			if (menu.main === Main.Start) menu.hot = Main.None;		// the gate may be locked now
		}
		help.refresh();
		return store.save({ unlockedLevels, settings, scores: scores.list });
	};
	const snapCanvas = (hidePauseMenu = true) => {
		const isGamePaused = !isSplash && controller.model.isPaused &&
			controller.model.getState() === State.Playing && controller.menu.main === Main.None;
		const out = document.createElement('canvas');
		out.width = canvas.width;
		out.height = canvas.height;
		const ctx = out.getContext('2d');
		if (!ctx) return null;
		try {
			text.startFrame();
			if (isSplash) splash.frame(0);
			else controller.drawStill(hidePauseMenu);
			if (gfx.gl.isContextLost()) return null;
			ctx.drawImage(canvas, 0, 0);
			ctx.drawImage(textCanvas, 0, 0);
			return out;
		} catch {
			return null;
		} finally {
			if (hidePauseMenu && isGamePaused && !gfx.gl.isContextLost()) {
				try {
					text.startFrame();
					controller.drawStill(false);
				} catch { /* keep any outer result clean */ }
			}
		}
	};
	const screenshot = {
		reason() {
			if (!hasWebGL) return 'WebGL 2 is needed to play.';
			if (!controller) return 'Wait until the game has loaded.';
			if (!gfx || gfx.gl.isContextLost()) return 'Restoring graphics…';
			return null;
		},
		capture() {
			if (this.reason()) return Promise.resolve(null);
			const isGamePaused = !isSplash && controller.model.isPaused &&
				controller.model.getState() === State.Playing && controller.menu.main === Main.None;
			const out = isGamePaused && pausedShot && pausedShot.width === canvas.width && pausedShot.height === canvas.height
				? pausedShot
				: snapCanvas(true);
			if (!out) return Promise.resolve(null);
			return new Promise(resolve => {
				try {
					out.toBlob(blob => resolve(blob), 'image/png');
				} catch {
					resolve(null);
				}
			});
		},
	};
	const help = new Help($('help-button'), $('help'), stage, {
		saveBox: new SaveBox($('save'), applySave), screenshot, input, settings, canFullscreen: fullscreen.isPossible,
		open() {
			controller?.loseFocus();	// pauses a game, and lets go of what is held without a click
			input.loseFocus();
			if (document.pointerLockElement) document.exitPointerLock();
		},
	});
	input.onHelp = () => help.show();
	input.isCovered = () => help.isOpen;
	const corner = new CornerButtons($('mute-button'), $('full-button'), [stage, $('name')], { input, audio, fullscreen });

	let assets = null;
	for (const files = new Files(); !assets;) {
		try {
			gfx ??= new Gfx(canvas);
			assets = await loadAssets(gfx, audio, files, part => status.show(`${Math.round(part * 100)} %`));
		} catch (error) {
			console.warn(error);
			if (!gfx) { hasWebGL = false; help.refreshShot(); }
			await status.askRetry(gfx ? 'The game could not be loaded.' : 'WebGL 2 is needed to play.');
			if (!gfx) { hasWebGL = true; help.refreshShot(); }
			input.spendAll();		// the click was for the button, and must not skip the splash
			status.show('0 %');
		}
	}
	audio.onTrack = keepMusic;
	audio.loadMusic(BASE);
	addEventListener('online', () => audio.retryMusic());

	const gameView = new GameView(gfx, assets, settings, audio);
	splash = new Splash(gameView);
	isSplash = true;
	rng.srand(Date.now());
	const model = new Model(assets.levels, scores, saved.unlockedLevels);
	const core = {
		gameView, text, input, audio, settings, scores, fullscreen, strings: assets.strings,
		nameField: new NameField($('name')),
		saveSettings: () => store.save({ settings }),
		onPauseChange(isPaused) {
			if (isPaused && !isSplash && controller && gfx && !gfx.gl.isContextLost()) {
				pausedShot = snapCanvas(true);
			} else {
				dropPausedShot();
			}
		},
		quit() {
			dropPausedShot();
			splash.start();
			isSplash = true;
		},
	};
	controller = new GameController(core, model);
	help.refreshShot();
	if (gfx.gl.isContextLost()) showRestoring();	// lost while loading
	else status.hide();

	const screenLock = new ScreenLock();
	const updateScreenLock = () =>
		screenLock.want(!document.hidden && !model.isPaused && model.getState() === State.Playing);
	addEventListener('blur', () => controller.loseFocus());
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) {
			controller.loseFocus();	// there may be no blur; Input listens by itself
			audio.suspend();
			updateScreenLock();		// no frames come now
		} else {
			audio.unlock();
		}
	});

	let last = performance.now(), unlocked = model.unlockedLevels;
	const frame = now => {
		requestAnimationFrame(frame);
		if (now - last < STEP * 1000) return;	// what is pressed must meet at least one step of the rules
		const dt = Math.min(Math.max((now - last) / 1000, 0), 0.25);
		last = now;
		input.update(dt);
		updateScreenLock();
		help.update(input.isPlaying);
		corner.update(input.isPlaying);
		text.startFrame();
		if (gfx.gl.isContextLost()) return;		// nothing can be seen: everything waits
		if (isSplash) {
			const isSkipped = input.isFirstPress('Escape') || input.isClicked('Mouse0') || input.isClicked('Space') ||
				input.isClicked('Enter') || input.padButtonPressed >= 0;
			isSplash = splash.frame(dt) && !isSkipped;
			if (isSplash) audio.updateMusic({ isMenu: true });
			return;
		}
		controller.frame(dt);
		if (pausedShot && (!model.isPaused || model.getState() !== State.Playing)) dropPausedShot();
		if (model.unlockedLevels !== unlocked) {
			unlocked = model.unlockedLevels;
			store.save({ unlockedLevels: unlocked });
		}
	};
	requestAnimationFrame(frame);
	keepOffline();		// not before the game is there: a release that does not start must not replace what is kept
	globalThis.twtpb = { model, controller, gameView, input, audio };	// for the tests and the curious
}

main().catch(error => {
	console.error(error);
	status.show(error.message);
});
