// The help box of the web version: the ? in the corner of the page. The original had none of this.
import { isOn, keepFromGame, listenToButton } from './corner.js';
import { Input } from './input.js';

const ABILITIES = ['Rapid Fire', 'Regeneration', 'Time Warp', 'Missiles'];
const SETS = ['SetRapidFire', 'SetRegeneration', 'SetTimeWarp', 'SetMissiles'];

function screenshotName(date = new Date()) {
	const pad = n => String(n).padStart(2, '0');
	const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
	const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
	return `twtpb-${day}-${time}.png`;
}

/** [heading, [what to press, what it does][]], with the controls as they are set now; on a touch screen that first. */
function sections(input, settings, canFullscreen) {
	const key = name => Input.keyName(settings[`kbd${name}`]), pad = name => input.padHelpName(settings[`pad${name}`]);
	const flyKeys = ['Left', 'Right', 'Up', 'Down'].map(key);
	const web = [], isStandard = !input.pad || input.pad.mapping === 'standard';	// only that has Start and a cross
	if (!input.isBound('KeyM')) web.push(['M', 'Sound off and on']);
	if (canFullscreen) web.push(['Alt+Enter', 'Fullscreen on and off']);
	// the keys that write ? on an American and on a Swedish keyboard: a control there goes before the help
	web.push([input.isBound('Slash') || input.isBound('Minus') ? '? button' : '?', 'This help']);
	const all = [
		['Mouse', [
			['Move', 'Fly'], ['Left button', 'Fire'], ['Right button', 'Use ability'], ['Wheel', 'Switch ability'],
		]],
		['Keyboard', [
			[flyKeys.join() === 'Left,Right,Up,Down' ? 'Arrows' : flyKeys.join(' '), 'Fly'],
			[key('Fire'), 'Fire'], [key('Ability'), 'Use ability'],
			[`${key('Prev')} / ${key('Next')}`, 'Previous / next ability'],
			...SETS.map((name, i) => [key(name), ABILITIES[i]]),
			['Esc', 'Pause, or one menu back'],
		]],
		['Gamepad', [
			[isStandard ? 'Stick or cross' : 'Stick', 'Fly'], [pad('Fire'), 'Fire'], [pad('Ability'), 'Use ability'],
			...SETS.map((name, i) => [pad(name), ABILITIES[i]]),
			...isStandard ? [['Start', 'Pause and go on']] : [],
		]],
		['Touch', [
			['Drag', 'Fly and fire'], ['Second finger', 'Use ability'], ['Tap an ability', 'Switch to it'],
			['Tap ❚❚', 'Pause'],
		]],
		['In the browser', web],
	];
	if (input.usesTouch || matchMedia('(pointer: coarse)').matches) all.unshift(...all.splice(3, 1));
	return all;
}

function fill(list, parts) {
	const make = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
	list.replaceChildren(...parts.map(([heading, rows]) => {
		const section = make('section', ''), dl = make('dl', '');
		for (const [what, does] of rows) dl.append(make('dt', what), make('dd', does));
		section.append(make('h3', heading), dl);
		return section;
	}));
}

/**
 * The button and the box. Nothing that is pressed while the box is open reaches the game (input.isCovered).
 * core: {input, settings, canFullscreen, saveBox, screenshot, open()}; open() is told before the box is shown, and pauses the game.
 */
export class Help {
	constructor(button, dialog, stage, core) {
		Object.assign(this, core, { button, dialog, stage });
		this.isPlaying = false;
		this.isSaving = false;
		this.saving = null;
		this.shotButton = dialog.querySelector('.shot-save');
		this.shotStatus = dialog.querySelector('.shot-status');
		button.hidden = false;
		listenToButton(button, this.input, () => this.show());
		keepFromGame(dialog, this.input);
		this.shotButton.addEventListener('keydown', e => { if (e.repeat) e.preventDefault(); });
		this.shotButton.addEventListener('click', e => { if (e.detail <= 1) this.saveScreenshot(); });
		dialog.addEventListener('close', () => {
			this.saveBox.reset();
			this.saving = null;
			this.sayShot('');
		});
		// a click beside the box closes it; one that began inside it, as when a text is marked, does not
		let isBeside = false;
		dialog.addEventListener('pointerdown', e => { isBeside = e.target === dialog; });
		dialog.addEventListener('click', e => { if (isBeside && e.target === dialog) dialog.close(); });
		dialog.addEventListener('keydown', e => {
			if (e.key !== '?' || e.target.closest('textarea')) return;
			e.preventDefault();
			e.stopPropagation();	// or the game would open it again
			if (!e.repeat) dialog.close();	// held since it opened
		});
	}

	get isOpen() { return this.dialog.open; }

	show() {
		if (this.isOpen) return;
		this.open();
		this.refresh();
		this.dialog.showModal();
		this.dialog.querySelector('.box').scrollTop = 0;
	}

	/** The controls as they are set now, and whether a screenshot can be taken. */
	refresh() {
		fill(this.dialog.querySelector('.controls'), sections(this.input, this.settings, this.canFullscreen));
		this.refreshShot();
	}

	sayShot(text, kind = '') {
		this.shotStatus.textContent = text;
		this.shotStatus.classList.toggle('error', kind === 'error');
		this.shotStatus.classList.toggle('muted', kind === 'muted');
	}

	refreshShot() {
		const reason = this.screenshot?.reason() ?? null;
		this.shotButton.disabled = Boolean(reason);
		if (this.isSaving) return;
		if (reason) this.sayShot(reason, 'muted');
		else if (this.shotStatus.classList.contains('muted')) this.sayShot('');
	}

	async saveScreenshot() {
		if (this.isSaving) return;
		if (this.screenshot?.reason()) {
			this.refreshShot();
			return;
		}
		this.isSaving = true;
		this.shotButton.setAttribute('aria-busy', 'true');
		const saving = this.saving = {};
		let blob = null;
		try {
			blob = await this.screenshot.capture();
		} catch {
			blob = null;
		} finally {
			this.isSaving = false;
			this.shotButton.removeAttribute('aria-busy');
			this.refreshShot();
		}
		if (!blob) {
			if (saving === this.saving && this.isOpen && !this.screenshot?.reason()) {
				this.sayShot('The screenshot could not be saved.', 'error');
			}
			return;
		}
		const name = screenshotName();
		const url = URL.createObjectURL(blob);
		Object.assign(document.createElement('a'), { href: url, download: name }).click();
		setTimeout(() => URL.revokeObjectURL(url), 60000);	// some browsers ask first, and read it then
		if (saving === this.saving && this.isOpen) this.sayShot(`Saved as ${name}.`);
	}

	/** To be told every frame: the button is faint while playing, and gone if it would be on the picture then. */
	update(isPlaying) {
		if (!isPlaying && !this.isPlaying) return;
		this.isPlaying = isPlaying;
		this.button.classList.toggle('playing', isPlaying);
		this.button.classList.toggle('covering', isPlaying && isOn(this.button, this.stage));
	}
}
