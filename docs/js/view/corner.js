// The round buttons in the corner of the page, beside the ? of help.js: sound and fullscreen. The original had none of this.

/** The mouse on the element is not the game's, also when it is then dragged out of it. */
export function keepFromGame(element, input) {
	for (const kind of ['pointerdown', 'pointermove']) {
		element.addEventListener(kind, e => {
			e.stopPropagation();
			if (e.pointerType === 'touch') return;
			input.spendButtons(e.buttons);
			input.syncButtons(e.buttons);	// one of two held may be let go here, which gives a move
		});
	}
}

/** Calls press() when the button is pressed, and lets nothing of that reach the game. */
export function listenToButton(button, input, press) {
	let pressedAt = -Infinity;
	const pressOnce = () => {
		button.blur();		// Space must not press it again
		press();
	};
	keepFromGame(button, input);
	button.addEventListener('pointerdown', () => { pressedAt = -Infinity; });	// a new press
	button.addEventListener('mousedown', e => e.preventDefault());	// the focus stays, as in the field of a name
	button.addEventListener('click', e => {
		if (e.timeStamp - pressedAt > 500) pressOnce();		// if a browser gives a click for a second finger after all
	});
	// a second finger, while one steers, gives no click
	button.addEventListener('pointerup', e => {
		if (e.pointerType !== 'touch' || e.isPrimary) return;
		if (!button.contains(document.elementFromPoint(e.clientX, e.clientY))) return;
		pressedAt = e.timeStamp;
		pressOnce();
	});
}

/** What is hidden has no size and lies on nothing. */
export function isOn(element, other) {
	const a = element.getBoundingClientRect(), b = other.getBoundingClientRect();
	return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function setAttribute(element, name, value) {
	if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

/**
 * Sound and fullscreen. They show how it is, whoever changed it: M, Alt+Enter, the menu, or the browser.
 * covered: the elements that they must not lie on. core: {input, audio, fullscreen}
 */
export class CornerButtons {
	constructor(mute, full, covered, core) {
		Object.assign(this, core, { mute, full, covered });
		listenToButton(mute, this.input, () => this.audio.toggleMute());
		listenToButton(full, this.input, () => this.fullscreen.set(!this.fullscreen.isOn()));
	}

	/** To be told every frame, from when the game is loaded: until then they are hidden. */
	update(isPlaying) {
		const { mute, full, audio, fullscreen } = this, hasKey = !this.input.isBound('KeyM');
		mute.hidden = false;
		full.hidden = !fullscreen.isPossible;
		setAttribute(mute, 'aria-pressed', String(audio.isMuted));
		setAttribute(mute, 'title', `${audio.isMuted ? 'Unmute' : 'Mute'} sound${hasKey ? ' (M)' : ''}`);
		setAttribute(mute, 'aria-keyshortcuts', hasKey ? 'M' : '');
		setAttribute(full, 'aria-pressed', String(fullscreen.isOn()));
		const isCovering = [mute, full].map(button => this.covered.some(element => isOn(button, element)));
		[mute, full].forEach((button, i) => {
			button.classList.toggle('playing', isPlaying);
			button.classList.toggle('covering', isCovering[i]);
		});
	}
}
