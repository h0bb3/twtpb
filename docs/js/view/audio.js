// SoundBox.cpp and MusicBox.cpp, with Web Audio.
import { Files } from './files.js';

// file, volume from mixer.xml, and how many can sound at the same time
const SOUNDS = {
	PlayerShoot: [100, 1], EnemyExplode: [90, 10], EnemyDamage: [90, 1], PlayerExplode: [90, 1],
	EnergyPickup: [69, 1], WeaponPickup: [70, 1], PlayerHit: [95, 1], MissileFire: [81, 1],
	MissileHit: [90, 10], GuiClick: [86, 1], GuiHot: [90, 1],
};
const FADE = 0.01;	// seconds, against clicks

/** DXSound::SetVolume: the volume in steps of loudness. */
function gain(volume) {
	const v = Math.min(Math.max(volume, 0.1), 1);
	return v ** 5;
}

export class Audio {
	constructor(settings) {
		this.settings = settings;	// musicVolume and soundVolume, 0..1
		const Context = window.AudioContext || window.webkitAudioContext;
		this.context = Context ? new Context({ latencyHint: 'interactive' }) : null;
		this.files = new Files();
		this.sounds = {};
		this.playing = {};
		this.tracks = {};
		if (!this.context) return;
		this.output = this.context.createDynamicsCompressor();	// ten explosions at once must not clip
		this.output.threshold.value = -6;
		this.output.ratio.value = 12;
		this.output.attack.value = 0.002;
		this.output.connect(this.context.destination);
		this.input = this.context.createGain();
		this.input.gain.value = 0.55;	// the compressor adds half as much again, and explosions need some room
		this.input.connect(this.output);
	}

	/** Browsers keep silent until the first click or key. */
	unlock() {
		if (this.context && this.context.state !== 'running') this.context.resume().catch(() => {});
	}

	get isLocked() { return this.context !== null && this.context.state !== 'running'; }

	/** The sound stops when the page is hidden. */
	suspend() { if (this.context) this.context.suspend().catch(() => {}); }

	async load(url, cache = 'default') {
		const response = await fetch(url, { cache });
		if (!response.ok) throw new Error(`${url}: ${response.status}`);
		return this.context.decodeAudioData(await response.arrayBuffer());
	}

	/** One promise for each sound. */
	loads(base) {
		if (!this.context) return [];
		return Object.keys(SOUNDS).map(name => this.files.read(name, async (_, cache) => {
			this.sounds[name] = await this.load(`${base}sounds/${name}.wav`, cache);
		}));
	}

	/** The music comes when it comes: the game does not wait for it. */
	async loadMusic(base) {
		if (!this.context) return;
		for (const names of [['Menu'], ['Briefing'], ['LevelAA', 'LevelAB'], ['Hiscore']]) {
			// Ogg Vorbis loops without a gap; older Safari only reads AAC
			const buffers = await Promise.all(names.map(name =>
				this.load(`${base}music/${name}.ogg`).catch(() => this.load(`${base}music/${name}.m4a`)).catch(error => console.warn(error))));
			// those that play in step are there at the same moment
			names.forEach((name, i) => { if (buffers[i]) this.tracks[name] = { buffer: buffers[i], source: null, gain: null }; });
		}
	}

	play(name) {
		const buffer = this.sounds[name];
		if (!buffer || this.context.state !== 'running' || this.settings.soundVolume <= 0) return;
		const [volume, copies] = SOUNDS[name];
		const playing = this.playing[name] ??= [];
		while (playing.length >= copies) this.fadeOut(playing.shift());

		const voice = { source: this.context.createBufferSource(), gain: this.context.createGain() };
		voice.source.buffer = buffer;
		voice.gain.gain.value = gain(volume * 0.01 * this.settings.soundVolume);
		voice.source.connect(voice.gain).connect(this.input);
		voice.source.onended = () => {
			const ix = playing.indexOf(voice);
			if (ix >= 0) playing.splice(ix, 1);
		};
		voice.source.start();
		playing.push(voice);
	}

	fadeOut({ source, gain: node }) {
		const now = this.context.currentTime;
		node.gain.setValueAtTime(node.gain.value, now);
		node.gain.linearRampToValueAtTime(0, now + FADE);
		source.stop(now + FADE);
	}

	/** state: isPlaying, isBoss, isHiscore, isBriefing, isMenu. */
	updateMusic(state) {
		if (!this.context || this.context.state !== 'running') return;
		// the two level tracks always play in step: the second one is silent until the boss comes
		const at = this.context.currentTime + 0.02;
		this.enable('LevelAA', state.isPlaying, 1, at);
		this.enable('LevelAB', state.isPlaying, state.isBoss ? 1 : 0, at);
		this.enable('Hiscore', state.isHiscore, 1, at);
		this.enable('Briefing', state.isBriefing, 1, at);
		this.enable('Menu', state.isMenu, 1, at);
	}

	enable(name, isOn, level, at) {
		const track = this.tracks[name];
		if (!track) return;
		if (!isOn || this.settings.musicVolume <= 0.02) {
			if (track.source) {
				this.fadeOut(track);
				track.source = null;
			}
			return;
		}
		const volume = level * gain(this.settings.musicVolume);
		if (!track.source) {
			track.source = this.context.createBufferSource();
			track.source.buffer = track.buffer;
			track.source.loop = true;
			track.gain = this.context.createGain();
			track.gain.gain.value = volume;
			track.volume = volume;
			track.source.connect(track.gain).connect(this.input);
			track.source.start(at);
		} else if (track.volume !== volume) {
			track.volume = volume;
			track.gain.gain.setTargetAtTime(volume, this.context.currentTime, FADE);
		}
	}
}
