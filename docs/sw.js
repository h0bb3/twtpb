// Keeps the whole game in the browser, so that it can be installed and played without a network.
// The lists and versions are written by tools/update_sw.py: run it after every change in docs/.
// <files>
const SHELL = { version: '6192ec269e87', files: [
	'icon-192.png',
	'icon-512.png',
	'icon.png',
	'index.html',
	'js/main.js',
	'js/model/bosses.js',
	'js/model/common.js',
	'js/model/enemy.js',
	'js/model/formation.js',
	'js/model/model.js',
	'js/model/player.js',
	'js/store.js',
	'js/view/audio.js',
	'js/view/corner.js',
	'js/view/files.js',
	'js/view/gamecontroller.js',
	'js/view/gameview.js',
	'js/view/gfx.js',
	'js/view/help.js',
	'js/view/input.js',
	'js/view/menu.js',
	'js/view/savebox.js',
	'js/view/text.js',
	'manifest.webmanifest',
] };
const ASSETS = { version: '33d3c6df3e4e', files: [
	'assets/images/ability_1.png',
	'assets/images/ability_2.png',
	'assets/images/ability_3.png',
	'assets/images/ability_4.png',
	'assets/images/brief_text_area.png',
	'assets/images/empire_logo.png',
	'assets/images/explosion.png',
	'assets/images/hud.png',
	'assets/images/merged_bg_tiles.png',
	'assets/images/rift_cloud1.png',
	'assets/images/rift_cloud2.png',
	'assets/images/rift_ramp.png',
	'assets/images/shockwave.png',
	'assets/images/shockwave_blue.png',
	'assets/images/sprites.png',
	'assets/images/warning.png',
	'assets/levels.json',
	'assets/ships/samurai.json',
	'assets/ships/samurai_diffuse.png',
	'assets/ships/samurai_specular.png',
	'assets/ships/sumo.json',
	'assets/ships/sumo_diffuse.png',
	'assets/ships/sumo_specular.png',
	'assets/ships/thesvurd.json',
	'assets/ships/thesvurd_diffuse.png',
	'assets/ships/thesvurd_specular.png',
	'assets/ships/transmorpher.json',
	'assets/ships/transmorpher_diffuse.png',
	'assets/ships/transmorpher_specular.png',
	'assets/sounds/EnemyDamage.wav',
	'assets/sounds/EnemyExplode.wav',
	'assets/sounds/EnergyPickup.wav',
	'assets/sounds/GuiClick.wav',
	'assets/sounds/GuiHot.wav',
	'assets/sounds/MissileFire.wav',
	'assets/sounds/MissileHit.wav',
	'assets/sounds/PlayerExplode.wav',
	'assets/sounds/PlayerHit.wav',
	'assets/sounds/PlayerShoot.wav',
	'assets/sounds/WeaponPickup.wav',
	'assets/sprites.json',
	'assets/strings.json',
] };
const MUSIC = { version: '99142d8f5f93', files: [
	'assets/music/Briefing.m4a',
	'assets/music/Briefing.ogg',
	'assets/music/Hiscore.m4a',
	'assets/music/Hiscore.ogg',
	'assets/music/LevelAA.m4a',
	'assets/music/LevelAA.ogg',
	'assets/music/LevelAB.m4a',
	'assets/music/LevelAB.ogg',
	'assets/music/Menu.m4a',
	'assets/music/Menu.ogg',
] };
// </files>

const PREFIX = 'twtpb-';	// h0bb3.github.io has other pages with caches of their own
const PATIENCE = 4000;		// ms for a network that does not answer, when the page is kept here
const GROUPS = { shell: SHELL, assets: ASSETS, music: MUSIC };
const cacheName = group => `${PREFIX}${group}-${GROUPS[group].version}`;
const urlOf = name => new URL(name, registration.scope).href;
const find = (group, name) => caches.match(urlOf(name), { cacheName: cacheName(group), ignoreVary: true });

async function read(name, options) {
	// asks the server also about what the browser remembers, which may be from before a release
	const response = await fetch(urlOf(name), { cache: 'no-cache', ...options });
	if (!response.ok) throw new Error(`${name}: ${response.status}`);
	return response;
}

const hash = async data => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), byte => byte.toString(16).padStart(2, '0')).join('');

/** All or nothing, and only if it is exactly the release that this file belongs to: a mixture would stay until the next one. */
async function keep(group) {
	const { version, files } = GROUPS[group];
	if ((await Promise.all(files.map(name => find(group, name)))).every(Boolean)) return;
	// each is read to its end at once: Chrome lets no more requests out while there are answers that nobody reads
	const kept = await Promise.all(files.map(async name => {
		const response = await read(name);
		return { line: `${name} ${await hash(await response.clone().arrayBuffer())}\n`, response };
	}));
	const got = await hash(new TextEncoder().encode(kept.map(({ line }) => line).join('')));
	if (!got.startsWith(version)) throw new Error(`${group}: not the files of ${version}`);
	const cache = await caches.open(cacheName(group));
	await Promise.all(files.map((name, i) => cache.put(urlOf(name), kept[i].response)));
}

/** The game does without a track that does not come, and so does this. It is kept when it is next heard. */
async function keepMusic() {
	const cache = await caches.open(cacheName('music'));
	await Promise.allSettled(MUSIC.files.filter(name => name.endsWith('.ogg')).map(async name => {
		if (await find('music', name)) return;
		await cache.put(urlOf(name), await read(name, { signal: AbortSignal.timeout(60000) }));
	}));
}

addEventListener('install', event => {
	skipWaiting();
	event.waitUntil(Promise.all([keep('shell'), keep('assets')]).then(keepMusic));
});

addEventListener('activate', event => {
	const wanted = Object.keys(GROUPS).map(cacheName);
	event.waitUntil((async () => {
		const old = (await caches.keys()).filter(name => name.startsWith(PREFIX) && !wanted.includes(name));
		await Promise.all(old.map(name => caches.delete(name)));
		await clients.claim();
	})());
});

const fromCache = new Set();	// the pages that were opened from the cache: their scripts must be of the same release

/** The page: from the network, so that a release is seen at once. */
async function openPage({ request, resultingClientId }) {
	const network = fetch(request), kept = await find('shell', 'index.html');
	if (!kept) return network;
	const response = await Promise.race([network.catch(() => null), new Promise(resolve => setTimeout(resolve, PATIENCE))]);
	if (response && (response.ok || response.type === 'opaqueredirect')) return response;
	fromCache.add(resultingClientId);
	return kept;
}

async function networkFirst({ request, clientId }, name) {
	const kept = await find('shell', name);
	if (!kept) return fetch(request);
	if (fromCache.has(clientId)) return kept;
	const response = await fetch(request).catch(() => null);
	return response?.ok ? response : kept;
}

async function cacheFirst(event, group, name) {
	const kept = await find(group, name);
	if (kept) return kept;
	const response = await fetch(event.request);
	if (group === 'music' && response.status === 200) {
		const copy = response.clone();
		event.waitUntil(caches.open(cacheName(group)).then(cache => cache.put(urlOf(name), copy)).catch(() => {}));
	}
	return response;
}

addEventListener('fetch', event => {
	const { request } = event, url = request.url.replace(/[?#].*/, ''), isPage = request.mode === 'navigate';
	if (request.method !== 'GET' || !url.startsWith(registration.scope)) return;
	if (request.cache === 'reload' && !isPage) return;		// Try again wants the network and nothing else
	const name = url.slice(registration.scope.length) || 'index.html';
	if (isPage) {
		if (name === 'index.html') event.respondWith(openPage(event));
		return;
	}
	const group = Object.keys(GROUPS).find(key => GROUPS[key].files.includes(name));
	if (group === 'shell') event.respondWith(networkFirst(event, name));
	else if (group) event.respondWith(cacheFirst(event, group, name));
});
