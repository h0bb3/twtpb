// The help box of the web version: the ? in the corner of the page. The original had none of this.
import { Input } from './input.js';

const ABILITIES = ['Rapid Fire', 'Regeneration', 'Time Warp', 'Missiles'];
const SETS = ['SetRapidFire', 'SetRegeneration', 'SetTimeWarp', 'SetMissiles'];

/** [heading, [what to press, what it does][]], with the controls as they are set now; on a touch screen that first. */
function sections(input, settings, canFullscreen) {
	const key = name => Input.keyName(settings[`kbd${name}`]), pad = name => input.padHelpName(settings[`pad${name}`]);
	const flyKeys = ['Left', 'Right', 'Up', 'Down'].map(key);
	const web = [];
	if (!input.isBound('KeyM')) web.push(['M', 'Sound off and on']);
	if (canFullscreen) web.push(['Alt+Enter', 'Fullscreen on and off']);
	web.push(['?', 'This help']);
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
			['Stick or cross', 'Fly'], [pad('Fire'), 'Fire'], [pad('Ability'), 'Use ability'],
			...SETS.map((name, i) => [pad(name), ABILITIES[i]]),
			['Start', 'Pause and go on'],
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
 * core: {input, settings, canFullscreen, open()}; open() is told before the box is shown, and pauses the game.
 */
export class Help {
	constructor(button, dialog, stage, core) {
		Object.assign(this, core, { button, dialog, stage });
		this.isPlaying = false;
		button.hidden = false;
		button.addEventListener('click', () => this.show());
		// the mouse on the button and in the box is not the game's
		for (const element of [button, dialog]) {
			for (const kind of ['pointerdown', 'pointermove']) element.addEventListener(kind, e => e.stopPropagation());
		}
		// a click beside the box closes it; one that began inside it, as when a text is marked, does not
		let isBeside = false;
		dialog.addEventListener('pointerdown', e => { isBeside = e.target === dialog; });
		dialog.addEventListener('click', e => { if (isBeside && e.target === dialog) dialog.close(); });
		dialog.addEventListener('keydown', e => {
			if (e.key !== '?') return;
			e.preventDefault();
			e.stopPropagation();	// or the game would open it again
			dialog.close();
		});
		// the browser gives the focus back to the button, where Space would open the box again
		dialog.addEventListener('close', () => document.activeElement?.blur?.());
	}

	get isOpen() { return this.dialog.open; }

	show() {
		this.button.blur();
		if (this.isOpen) return;
		this.open();
		fill(this.dialog.querySelector('.controls'), sections(this.input, this.settings, this.canFullscreen));
		this.dialog.showModal();
		this.dialog.querySelector('.box').scrollTop = 0;
	}

	/** To be told every frame: the button is faint while playing, and gone if it would be on the picture then. */
	update(isPlaying) {
		if (!isPlaying && !this.isPlaying) return;
		this.isPlaying = isPlaying;
		const a = this.button.getBoundingClientRect(), b = this.stage.getBoundingClientRect();
		const isOnPicture = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
		this.button.classList.toggle('playing', isPlaying);
		this.button.classList.toggle('covering', isPlaying && isOnPicture);
	}
}
