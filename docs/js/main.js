// T.W.T.P.B., They Want Their Planet Back. Loads everything, shows the splash and runs the game.
import { WIDTH, HEIGHT, rng } from './model/common.js';
import { Model } from './model/model.js';
import { Audio } from './view/audio.js';
import { Blend, Gfx, rgb } from './view/gfx.js';
import { GameController, STEP } from './view/gamecontroller.js';
import { GameView, normalizedPeriod } from './view/gameview.js';
import { DEFAULTS, Input } from './view/input.js';
import { TextLayer } from './view/text.js';
import { store } from './store.js';

const BASE = new URL('../assets/', import.meta.url).href;
const SHIPS = ['sumo', 'thesvurd', 'transmorpher', 'samurai'];
const TEXTURES = {
	sprites: 'sprites', hud: 'hud', background: 'merged_bg_tiles', briefing: 'brief_text_area', empire: 'empire_logo',
	explosion: 'explosion', shockwave: 'shockwave', shockwaveBlue: 'shockwave_blue', warning: 'warning',
	cloud1: 'rift_cloud1', cloud2: 'rift_cloud2', ramp: 'rift_ramp',
};
const WRAPPED = new Set(['background', 'cloud1', 'cloud2']);

const $ = id => document.getElementById(id);

async function getJson(name) {
	const response = await fetch(`${BASE}${name}.json`);
	if (!response.ok) throw new Error(`${name}.json: ${response.status}`);
	return response.json();
}

function getImage(name) {
	return new Promise((resolve, reject) => {
		const image = new Image();
		image.onload = () => resolve(image);
		image.onerror = () => reject(new Error(`${name}.png could not be loaded`));
		image.src = `${BASE}${name}.png`;
	});
}

async function loadAssets(gfx, audio, onProgress) {
	const textures = {}, icons = [], ships = [], files = {};
	const jobs = [
		...Object.entries(TEXTURES).map(async ([key, name]) => {
			textures[key] = gfx.texture(await getImage(`images/${name}`), { wrap: WRAPPED.has(key) });
		}),
		...[1, 2, 3, 4].map(async i => { icons[i - 1] = gfx.texture(await getImage(`images/ability_${i}`)); }),
		...SHIPS.map(async (name, i) => {
			const [ship, diffuse, specular] = await Promise.all([
				getJson(`ships/${name}`), getImage(`ships/${name}_diffuse`), getImage(`ships/${name}_specular`),
			]);
			ships[i] = { ...ship, mesh: gfx.mesh(ship.vertices), diffuse: gfx.texture(diffuse), specular: gfx.texture(specular) };
		}),
		...['levels', 'sprites', 'strings'].map(async name => { files[name] = await getJson(name); }),
		// a sound that cannot be read must not stop the game
		...audio.loads(BASE).map(job => job.catch(error => console.warn(error))),
	];
	let done = 0;
	await Promise.all(jobs.map(job => job.then(() => onProgress(++done / jobs.length))));
	return { textures, icons, ships, ...files };
}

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

/** Both canvases as large as the window allows, in the proportions of the original. */
function fit(stage, canvases) {
	const w = innerWidth, h = innerHeight, scale = Math.min(w / WIDTH, h / HEIGHT);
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
	const stage = $('stage'), canvas = $('game'), textCanvas = $('text'), status = $('status');
	const saved = store.load();
	const settings = {
		levelOfDetail: 2, musicVolume: 1, soundVolume: 1,
		...DEFAULTS.mouse, ...DEFAULTS.keyboard, ...DEFAULTS.pad, ...saved.settings,
	};

	let controller = null;
	const gfx = new Gfx(canvas);
	canvas.addEventListener('webglcontextlost', e => {
		e.preventDefault();		// so that it comes back
		controller?.pause();
	});
	canvas.addEventListener('webglcontextrestored', () => gfx.restore());
	const text = new TextLayer(textCanvas);
	const resize = () => {
		fit(stage, [canvas, textCanvas]);
		text.isDirty = true;
	};
	resize();
	addEventListener('resize', resize);

	const audio = new Audio(settings);
	const input = new Input($('surface'), canvas, settings);
	input.onFirstUse = () => audio.unlock();

	const assets = await loadAssets(gfx, audio, part => { status.textContent = `${Math.round(part * 100)} %`; });
	status.remove();
	audio.loadMusic(BASE);

	const gameView = new GameView(gfx, assets, settings, audio);
	const splash = new Splash(gameView);
	let isSplash = true;
	const scores = store.scores(saved.scores);
	rng.srand(Date.now());
	const model = new Model(assets.levels, scores, saved.unlockedLevels);
	const core = {
		gameView, text, input, audio, settings, scores, fullscreen, strings: assets.strings,
		nameField: new NameField($('name')),
		saveSettings: () => store.save({ settings }),
		quit() {
			splash.start();
			isSplash = true;
		},
	};
	controller = new GameController(core, model);

	addEventListener('blur', () => controller.loseFocus());
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) {
			controller.pause();
			audio.suspend();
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
		if (gfx.gl.isContextLost()) return;		// nothing can be seen: everything waits
		text.startFrame();
		if (isSplash) {
			const isSkipped = input.isFirstPress('Escape') || input.isClicked('Mouse0') || input.isClicked('Space') ||
				input.isClicked('Enter') || input.padButtonPressed >= 0;
			isSplash = splash.frame(dt) && !isSkipped;
			if (isSplash) audio.updateMusic({ isMenu: true });
			return;
		}
		controller.frame(dt);
		if (model.unlockedLevels !== unlocked) {
			unlocked = model.unlockedLevels;
			store.save({ unlockedLevels: unlocked });
		}
	};
	requestAnimationFrame(frame);
	globalThis.twtpb = { model, controller, gameView, input, audio };	// for the tests and the curious
}

main().catch(error => {
	console.error(error);
	$('status').textContent = error.message;
});
