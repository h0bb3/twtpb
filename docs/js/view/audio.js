// SoundBox.cpp and MusicBox.cpp, with Web Audio.
import { Files } from './files.js';

// file, volume from mixer.xml, and how many can sound at the same time
const SOUNDS = {
	PlayerShoot: [100, 1], EnemyExplode: [90, 10], EnemyDamage: [90, 1], PlayerExplode: [90, 1],
	EnergyPickup: [69, 1], WeaponPickup: [70, 1], PlayerHit: [95, 1], MissileFire: [81, 1],
	MissileHit: [90, 10], GuiClick: [86, 1], GuiHot: [90, 1],
};
// in the order they are read
const MUSIC = [['Menu'], ['Briefing'], ['LevelAA', 'LevelAB'], ['Hiscore']];
const FADE = 0.01;	// seconds, against clicks
const LEVEL = 0.55;	// the compressor adds half as much again, and explosions need some room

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
		this.wanted = new Set();	// the tracks that should be heard now
		this.onTrack = () => {};	// told the file of each track that was read
		this.isMuted = false;		// until the page is closed; the volumes of the settings stay as they are
		if (!this.context) return;
		this.output = this.context.createDynamicsCompressor();	// ten explosions at once must not clip
		this.output.threshold.value = -6;
		this.output.ratio.value = 12;
		this.output.attack.value = 0.002;
		this.output.connect(this.context.destination);
		this.input = this.context.createGain();
		this.input.gain.value = LEVEL;
		this.input.connect(this.output);
	}

	/** Browsers keep silent until the first click or key. */
	unlock() {
		if (this.context && this.context.state !== 'running') this.context.resume().catch(() => {});
	}

	get isLocked() { return this.context !== null && this.context.state !== 'running'; }

	/** The sound stops when the page is hidden. */
	suspend() { if (this.context) this.context.suspend().catch(() => {}); }

	toggleMute() { this.setMuted(!this.isMuted); }

	/** Everything goes on without being heard, so that the music is where it would have been. */
	setMuted(isMuted) {
		if (isMuted === this.isMuted) return;
		this.isMuted = isMuted;
		// goes on from where it is, also in the middle of the last fade; nearly all of the way in FADE
		this.input?.gain.setTargetAtTime(isMuted ? 0 : LEVEL, this.context.currentTime, FADE / 4);
	}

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

	/** The music comes when it comes: the game does not wait for it. After a failure it reads only what is missing. */
	async loadMusic(base) {
		if (!this.context) return;
		this.base = base;
		for (const names of MUSIC) await Promise.all(names.map(name => this.readTrack(name)));
	}

	/** The network is back. */
	retryMusic() {
		if (!this.context) return;
		for (const name of MUSIC.flat()) this.retryTrack(name, () => true);
	}

	/** What is on its way may still go down with the old network, and is then read again, if it is still needed. */
	async retryTrack(name, isNeeded) {
		await this.files.jobs.get(name)?.catch(() => {});
		if (!this.tracks[name] && isNeeded()) await this.readTrack(name);
	}

	/** Never fails: a track that did not come is read again when the network is back, or when it is to be heard. */
	readTrack(name) {
		return this.files.read(name, async (_, cache) => {
			// Ogg Vorbis loops without a gap; older Safari only reads AAC
			const url = `${this.base}music/${name}`;
			let kind = 'ogg';
			const buffer = await this.load(`${url}.ogg`, cache).catch(() => this.load(`${url}.${kind = 'm4a'}`, cache));
			this.tracks[name] = { buffer, source: null, gain: null };
			this.onTrack(`${name}.${kind}`);
		}).catch(error => console.warn(error));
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
		// (one that came late starts where it would have been)
		const { LevelAA, LevelAB } = this.tracks, since = [LevelAA, LevelAB].find(track => track?.source)?.since ?? at;
		this.enable('LevelAA', state.isPlaying, 1, at, since);
		this.enable('LevelAB', state.isPlaying, state.isBoss ? 1 : 0, at, since);
		this.enable('Hiscore', state.isHiscore, 1, at);
		this.enable('Briefing', state.isBriefing, 1, at);
		this.enable('Menu', state.isMenu, 1, at);
	}

	enable(name, isOn, level, at, since = at) {
		const track = this.tracks[name], isWanted = isOn && this.settings.musicVolume > 0.02;
		if (!isWanted) this.wanted.delete(name);
		else if (!this.wanted.has(name)) {
			this.wanted.add(name);
			if (!track) this.retryTrack(name, () => this.wanted.has(name));	// once, and not in every frame
		}
		if (!track) return;
		if (!isWanted) {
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
			track.since = since;
			track.source.start(at, (at - since) % track.buffer.duration);
		} else if (track.volume !== volume) {
			track.volume = volume;
			track.gain.gain.setTargetAtTime(volume, this.context.currentTime, FADE);
		}
	}
}
