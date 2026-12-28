// "Progress & scores" in the help box: what is saved as a file or a text, and back again. The original had none of this.
import { exportData, parseImport } from '../store.js';

const FILE = 'twtpb-save.json';
const MAX_SIZE = 1e6;	// a full one is some 10 kB

const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;

export class SaveBox {
	/** apply(data) puts what was read into the game and saves it; false when the browser does not keep it. */
	constructor(details, apply) {
		const $ = name => details.querySelector(`.${name}`);
		Object.assign(this, { details, apply, field: $('save-text'), status: $('save-status') });
		const file = $('save-file');
		$('save-export').addEventListener('click', () => this.download());
		$('save-copy').addEventListener('click', () => this.copy());
		$('save-import').addEventListener('click', () => file.click());
		$('save-load').addEventListener('click', () => this.load(this.field.value));
		file.addEventListener('change', async () => {
			const [chosen] = file.files;
			if (!chosen) return;
			file.value = '';	// the same one can be chosen again
			const reading = this.reading = {};		// and not one that was chosen before
			if (chosen.size > MAX_SIZE) {
				this.say('This file is too large to be a save.', true);
				return;
			}
			const text = await chosen.text().catch(() => null);
			// something else was loaded meanwhile, or the box was closed (reset() comes a little after that)
			if (reading !== this.reading || !details.closest('dialog').open) return;
			if (text === null) this.say('The file could not be read.', true);
			else this.load(text);
		});
		details.addEventListener('toggle', () => { if (details.open) details.scrollIntoView({ block: 'start' }); });
		// the keyboard of a phone makes the box lower (after fit() in main.js has been told)
		window.visualViewport?.addEventListener('resize', () => {
			if (document.activeElement === this.field) this.field.scrollIntoView({ block: 'nearest' });
		});
	}

	/** Closed and empty, as when the page came. */
	reset() {
		this.reading = null;
		this.details.open = false;
		this.field.value = '';
		this.say('');
	}

	say(text, isError = false) {
		this.status.textContent = text;
		this.status.classList.toggle('error', isError);
		if (text) this.status.scrollIntoView({ block: 'nearest' });
	}

	json() { return JSON.stringify(exportData(), null, '\t'); }

	download() {
		const url = URL.createObjectURL(new Blob([this.json()], { type: 'application/json' }));
		Object.assign(document.createElement('a'), { href: url, download: FILE }).click();
		setTimeout(() => URL.revokeObjectURL(url), 60000);	// some browsers ask first, and read it then
		this.say(`Exported as ${FILE}.`);
	}

	async copy() {
		const text = this.json();
		try {
			await navigator.clipboard.writeText(text);
			this.say('Copied.');
		} catch {	// not allowed here: by hand, then
			this.field.value = text;
			this.field.focus();
			this.field.select();
			this.say('The browser did not allow it. Copy the text in the box.', true);
		}
	}

	load(text) {
		this.reading = null;
		if (!text.trim()) {
			this.say('Paste a save in the box first.', true);
			return;
		}
		const { data, error } = parseImport(text);
		if (error) {
			this.say(`${error} Nothing was changed.`, true);
			return;
		}
		const isKept = this.apply(data);
		this.field.value = '';
		this.say(`Loaded: ${count(data.unlockedLevels + 1, 'level')} unlocked, ${count(data.scores.length, 'score')}.` +
			(isKept ? '' : ' The browser does not keep it: it lasts until the page is closed.'));
	}
}
