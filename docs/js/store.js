// What is kept between visits, in this browser only: settings, unlocked levels and highscores (HighScores.cpp).
// It can be taken to another browser as a text of JSON: exportData and parseImport.
import { MAX_LEVELS } from './model/model.js';
import { DEFAULTS } from './view/input.js';

const KEY = 'twtpb';
const VERSION = 1;		// of the exported text
const MAX_SCORES = 100;
const MAX_NAME = 32;

export const DEFAULT_SETTINGS = {
	levelOfDetail: 2, musicVolume: 1, soundVolume: 1, ...DEFAULTS.mouse, ...DEFAULTS.keyboard, ...DEFAULTS.pad,
};

let data = {};

export const store = {
	load() {
		try { data = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { data = {}; }
		return { settings: data.settings ?? {}, unlockedLevels: data.unlockedLevels ?? 0, scores: data.scores ?? [] };
	},

	/** False when it lasts only until the page closes. */
	save(part) {
		Object.assign(data, part);
		try {
			localStorage.setItem(KEY, JSON.stringify(data));
			return true;
		} catch { /* not allowed here */
			return false;
		}
	},

	scores(list) {
		return {
			list,
			isHighScore: score => score > 0 && (list.length < MAX_SCORES || score > list[list.length - 1].score),
			/** Where a score would come, or -1. */
			getPlace(score) {
				const ix = list.findIndex(other => score > other.score);
				return ix >= 0 ? ix : list.length < MAX_SCORES ? list.length : -1;
			},
			addScore(name, score) {
				const place = this.getPlace(score);
				if (place < 0) return;
				list.splice(place, 0, { name, score });
				list.length = Math.min(list.length, MAX_SCORES);
				store.save({ scores: list });
			},
		};
	},
};

/** What is saved, to be written as JSON. Settings that were never changed are the defaults. */
export function exportData() {
	const { unlockedLevels = 0, settings = {}, scores = [] } = data;
	return { version: VERSION, unlockedLevels, settings: cleanSettings(settings), scores: scores.map(({ name, score }) => ({ name, score })) };
}

// what the menu can bind: a KeyboardEvent.code, or a button of the mouse. F1-F12 and the Windows key are the browser's.
const KEYS = new RegExp(`^(${[
	'Key[A-Z]', 'Digit\\d', 'Numpad[A-Z0-9][A-Za-z]*', 'NumLock',
	'Arrow(Left|Right|Up|Down)', '(Control|Shift|Alt)(Left|Right)', 'Space', 'Tab', 'Backspace', 'CapsLock', 'ContextMenu',
	'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'PrintScreen', 'ScrollLock', 'Pause',
	'Backquote', 'Minus', 'Equal', 'Bracket(Left|Right)', 'Backslash', 'Semicolon', 'Quote', 'Comma', 'Period', 'Slash',
	'Intl(Backslash|Ro|Yen)', 'Lang[1-5]', 'Convert', 'NonConvert', 'KanaMode', 'Mouse[1-5]',
	'(Audio|Browser|Launch|Media)[A-Z][A-Za-z0-9]*', 'Eject', 'Help', 'Undo', 'Again', 'Cut', 'Copy', 'Paste', 'Find', 'Open', 'Props', 'Select',
].join('|')})$`);

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/** One setting as the menu could have made it, or undefined. */
function cleanSetting(name, value) {
	if (name.startsWith('kbd') && name !== 'kbdSensitivity') return typeof value === 'string' && KEYS.test(value) ? value : undefined;
	if (!Number.isFinite(value)) return undefined;
	if (name.endsWith('Volume')) return clamp(value, 0, 1);
	if (name.endsWith('Sensitivity')) return clamp(value, 0.1, 4);
	if (!Number.isInteger(value)) return undefined;
	if (name === 'levelOfDetail') return clamp(value, 0, 2);
	const isAxis = name.endsWith('Axis');	// -1: nobody has chosen one
	return value >= (isAxis ? -1 : 0) && value < 256 ? value : undefined;
}

/** All settings: what is unknown is left out, and what is missing or makes no sense is the default. */
function cleanSettings(settings) {
	return Object.fromEntries(Object.entries(DEFAULT_SETTINGS).map(([name, value]) => [name, cleanSetting(name, settings[name]) ?? value]));
}

/**
 * Reads an exported text and touches nothing. Returns {data: {unlockedLevels, settings, scores}}, all of it such as the
 * game could have saved, or {error} with a line for the player.
 */
export function parseImport(text) {
	let read;
	try {
		read = JSON.parse(text);
	} catch {
		return { error: 'This is not valid JSON.' };
	}
	if (!isObject(read) || !('version' in read)) return { error: 'This is not a T.W.T.P.B. save.' };
	if (read.version !== VERSION) return { error: 'This save is of a version that the game does not know.' };
	if (!Number.isInteger(read.unlockedLevels)) return { error: 'The unlocked levels are missing or not a number.' };
	if (!isObject(read.settings)) return { error: 'The settings are missing.' };
	if (!Array.isArray(read.scores)) return { error: 'The scores are missing.' };

	const scores = [];
	for (const [i, entry] of read.scores.entries()) {
		// the letters that the game takes in a name
		const name = typeof entry?.name === 'string' ? entry.name.replace(/[^A-Za-z0-9]/g, '').slice(0, MAX_NAME) : '';
		if (!name || !Number.isSafeInteger(entry.score) || entry.score <= 0) return { error: `Score ${i + 1} is not valid.` };
		scores.push({ name, score: entry.score });
	}
	scores.sort((a, b) => b.score - a.score);
	return {
		data: {
			unlockedLevels: clamp(read.unlockedLevels, 0, MAX_LEVELS - 1),	// the number of the last gate, from 0
			settings: cleanSettings(read.settings),
			scores: scores.slice(0, MAX_SCORES),
		},
	};
}
