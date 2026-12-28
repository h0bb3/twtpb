// Keeps the whole game in the browser, so that it can be installed and played without a network.
// The lists are written by tools/update_sw.py: run it after every change in docs/.
// <files>
const SHELL = { version: 'a5948babafbddace', files: {
	'icon-192.png': '7d2bfbeb3b6bc58b',
	'icon-512.png': '3d7da0f841fb0bcc',
	'icon.png': '6b6178dd5a65db75',
	'index.html': '85756dbe404ae188',
	'js/main.js': '5ea3c2b1b0b3464d',
	'js/model/bosses.js': 'f4a3ea7fb7583e42',
	'js/model/common.js': '74d9451fd2e9864c',
	'js/model/enemy.js': '242230c00f8d334f',
	'js/model/formation.js': '8e738fb112db1949',
	'js/model/model.js': '9b1419e52421a6ef',
	'js/model/player.js': 'ae032a538885f689',
	'js/offline.js': '06c8abb520365d92',
	'js/store.js': 'c9d7ee83941b4b25',
	'js/view/audio.js': '93539c9885293486',
	'js/view/corner.js': 'e29f30c9bc4b2413',
	'js/view/files.js': '5c6488b345dfd5ca',
	'js/view/gamecontroller.js': 'e611a0b2c728fe5e',
	'js/view/gameview.js': '405b3fcb082988f2',
	'js/view/gfx.js': '825d94fa2fc5ba03',
	'js/view/help.js': '89d0d3bd047c6283',
	'js/view/input.js': 'b9605ef059b04713',
	'js/view/menu.js': '5708b0c4fab9c656',
	'js/view/savebox.js': '98c0d77c9d80bf04',
	'js/view/text.js': '957a819db4003931',
	'manifest.webmanifest': '40772548323c9ce4',
} };
const ASSETS = { version: '3d01a39c483c2335', files: {
	'assets/images/ability_1.png': 'd5ec5f5306726bae',
	'assets/images/ability_2.png': 'b573034d73ce6d03',
	'assets/images/ability_3.png': '678ce7a9d2a43d98',
	'assets/images/ability_4.png': '884655248391d58a',
	'assets/images/brief_text_area.png': 'dac605f84cb8d657',
	'assets/images/empire_logo.png': 'cf4a5000f087fcf4',
	'assets/images/explosion.png': '897c2c46134bf037',
	'assets/images/hud.png': 'ae23c4b944f57c72',
	'assets/images/merged_bg_tiles.png': '708fb2589296ae50',
	'assets/images/rift_cloud1.png': '823684fb76c8aae9',
	'assets/images/rift_cloud2.png': '4a19bb58460d297b',
	'assets/images/rift_ramp.png': 'a7ceebf0862c2085',
	'assets/images/shockwave.png': '2b6e6530939dacc9',
	'assets/images/shockwave_blue.png': '203d35e3e4dda760',
	'assets/images/sprites.png': 'fa7180af6b7f60f6',
	'assets/images/warning.png': '04987a61f1a07665',
	'assets/levels.json': 'a86e18f1c80450cc',
	'assets/ships/samurai.json': '322724069e4bec87',
	'assets/ships/samurai_diffuse.png': '04313c6e5352e908',
	'assets/ships/samurai_specular.png': '900f10723aa68fbd',
	'assets/ships/sumo.json': '5f4b44da42e4e924',
	'assets/ships/sumo_diffuse.png': '875cd912200eed8a',
	'assets/ships/sumo_specular.png': '7f64d8c8356b8964',
	'assets/ships/thesvurd.json': '174eb2256e34d359',
	'assets/ships/thesvurd_diffuse.png': '0cec0a8d166f6f88',
	'assets/ships/thesvurd_specular.png': '353411b2685d475b',
	'assets/ships/transmorpher.json': '19242eb5c2aafea9',
	'assets/ships/transmorpher_diffuse.png': 'e35d15c785f5806d',
	'assets/ships/transmorpher_specular.png': 'f3ef10d89298c204',
	'assets/sounds/EnemyDamage.wav': 'cb945c53b158d753',
	'assets/sounds/EnemyExplode.wav': '4fdee5e5d936b7fa',
	'assets/sounds/EnergyPickup.wav': '5e2c20d030460793',
	'assets/sounds/GuiClick.wav': '2c6f86dfd18e4f04',
	'assets/sounds/GuiHot.wav': '1d7aa8857a4e2ff3',
	'assets/sounds/MissileFire.wav': 'ca67f477a2552224',
	'assets/sounds/MissileHit.wav': '1e36d941154ff558',
	'assets/sounds/PlayerExplode.wav': '56f9784c274777f3',
	'assets/sounds/PlayerHit.wav': 'b074cf77e2f63649',
	'assets/sounds/PlayerShoot.wav': '64ab9919933cd78a',
	'assets/sounds/WeaponPickup.wav': '295dad41304b80f0',
	'assets/sprites.json': '60c5d864192acd95',
	'assets/strings.json': '28e075643e1fe464',
} };
const MUSIC = { version: 'df5f9f0392b7f04f', files: {
	'assets/music/Briefing.m4a': '394734f2aa807d67',
	'assets/music/Briefing.ogg': '89619c1fbdecd784',
	'assets/music/Hiscore.m4a': '0461d56a4e366b29',
	'assets/music/Hiscore.ogg': '4dae0567cbd32bfb',
	'assets/music/LevelAA.m4a': '10a681a34d82ba39',
	'assets/music/LevelAA.ogg': '16274b53aff259ce',
	'assets/music/LevelAB.m4a': '292b04c13243dffb',
	'assets/music/LevelAB.ogg': '19cc2f7aec3c0a34',
	'assets/music/Menu.m4a': '4f430f9fb26e8b6f',
	'assets/music/Menu.ogg': '78d6d53790ea6cb5',
} };
// </files>

const PREFIX = 'twtpb-';	// h0bb3.github.io has other pages with caches of their own
const PATIENCE = 4000;		// ms for a network that does not answer, when the same is kept here
const LONG = 30000;			// and for a script when it is not: then there is Try again
const GROUPS = { shell: SHELL, assets: ASSETS, music: MUSIC };
const VERSIONS = Object.values(GROUPS).map(group => group.version);
const cacheName = group => `${PREFIX}${group}-${GROUPS[group].version}`;
const urlOf = name => new URL(name, registration.scope).href;
const groupOf = name => Object.keys(GROUPS).find(group => typeof GROUPS[group].files[name] === 'string');
const find = name => caches.match(urlOf(name), { cacheName: cacheName(groupOf(name)), ignoreVary: true });

/** What the server has now: the browser may remember something from before a release. */
const ask = (url, options) => fetch(url, { cache: 'no-cache', ...options });

/** The same, but null if the whole of it has not come in time. */
async function askInTime(url, patience, options) {
	const abort = new AbortController(), timer = setTimeout(() => abort.abort(), patience);
	try {
		const response = await ask(url, { signal: abort.signal, ...options });
		if (response.type !== 'opaqueredirect') await response.clone().arrayBuffer();
		return response;
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

/** As in the release of this sw.js? */
async function isOurs(name, response) {
	const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
	const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
	return hash.startsWith(GROUPS[groupOf(name)].files[name]);
}

const jobs = new Map();

/** Keeps a file, but only as it is in the release of this sw.js: something else would stay until the next one. */
function keep(name) {
	if (!jobs.has(name)) jobs.set(name, fetchToKeep(name).finally(() => jobs.delete(name)));
	return jobs.get(name);
}

async function fetchToKeep(name) {
	if (await find(name)) return;
	const response = await ask(urlOf(name));
	if (!response.ok) throw new Error(`${name}: ${response.status}`);
	if (!await isOurs(name, response)) throw new Error(`${name} is of another release`);
	if (self.serviceWorker?.state === 'redundant') return;		// the next one has taken away these caches
	await (await caches.open(cacheName(groupOf(name)))).put(urlOf(name), response);
}

/** All that the game cannot start without. Fails only when nothing more is on its way. */
async function keepAll() {
	const jobs = await Promise.allSettled([...Object.keys(SHELL.files), ...Object.keys(ASSETS.files)].map(keep));
	const failed = jobs.find(job => job.status === 'rejected');
	if (failed) throw failed.reason;
}

addEventListener('install', event => event.waitUntil((async () => {
	const before = await caches.keys();
	try {
		await keepAll();
	} catch (error) {
		const added = Object.keys(GROUPS).map(cacheName).filter(name => !before.includes(name));
		await Promise.all(added.map(name => caches.delete(name)));
		throw error;
	}
})()));

addEventListener('activate', event => event.waitUntil((async () => {
	const wanted = Object.keys(GROUPS).map(cacheName);
	const old = (await caches.keys()).filter(name => name.startsWith(PREFIX) && !wanted.includes(name));
	await Promise.all(old.map(name => caches.delete(name)));
})()));

/** Not while there is another page, which may be among its scripts. Without it, the browser does it when all are closed. */
async function takeOver() {
	const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
	if (windows.filter(({ url }) => url.startsWith(registration.scope)).length <= 1) await skipWaiting();
}

// From js/offline.js, when the game has started.
addEventListener('message', event => {
	const { data } = event;
	if (data === 'take over') event.waitUntil(takeOver());
	else if (data === 'repair') event.waitUntil(keepAll().catch(() => {}));
	else if (groupOf(data?.keep) === 'music') event.waitUntil(keep(data.keep).catch(() => {}));
});

// Where each page gets its files, so that it never has scripts of two releases. By the id of the page:
// source: of its scripts, '' as long as the network gives the same as what is kept here. The first that does not come makes
//   it 'kept', and the first that is another makes it 'network'; then all the others come from there.
// current: the groups of files that are the same on the server as here, or null if it did not tell.
const pages = new Map();

async function look() {
	const script = await askInTime(urlOf('sw.js'), PATIENCE), page = { source: '', current: null };
	if (!script?.ok) return page;
	const versions = Array.from((await script.text()).matchAll(/ version: '(\w+)'/g), ([, version]) => version);
	page.current = Object.keys(GROUPS).filter((_, i) => versions[i] === VERSIONS[i]);
	if (!page.current.includes('shell')) page.source = 'network';
	return page;
}

/** A promise. Older Safari does not tell which page it opens, and a worker that was stopped has forgotten: look again. */
function pageOf(id) {
	if (!id) return look();
	if (!pages.has(id)) pages.set(id, look());
	return pages.get(id);
}

/** The page: from the network if it answers, so that a release is seen at once. */
async function openPage({ request, resultingClientId }) {
	const looking = pageOf(resultingClientId), kept = await find('index.html');
	if (!kept) return fetch(request);
	const response = await askInTime(request.url, PATIENCE, { redirect: 'manual' });
	if (response?.type === 'opaqueredirect') return response;
	const page = await looking;
	if (!response?.ok) {
		page.source = 'kept';
		page.current = Object.keys(GROUPS);
		return kept;
	}
	if (!await isOurs('index.html', response)) page.source = 'network';
	return response;
}

/** Chrome gives a page the scripts that it had before, without asking here, for as long as GitHub's max-age says. */
const unremembered = ({ body, status, headers }) =>
	new Response(body, { status, headers: { 'Content-Type': headers.get('Content-Type') ?? '', 'Cache-Control': 'no-cache' } });

async function openScript({ request, clientId }, name) {
	const page = await pageOf(clientId), isKnown = Boolean(groupOf(name)), kept = isKnown ? await find(name) : null;
	if (page.source === 'kept' && kept) return unremembered(kept);
	const response = await askInTime(request.url, page.source === '' && kept ? PATIENCE : LONG);
	const isSame = isKnown && Boolean(response?.ok) && await isOurs(name, response);
	// (another script may have decided it meanwhile)
	if (!isSame && page.source === '') page.source = response?.ok || !kept ? 'network' : 'kept';
	if (page.source === 'kept' && kept) return unremembered(kept);
	return response ? unremembered(response) : Response.error();
}

async function openAsset({ request, clientId }, name) {
	const page = await pageOf(clientId), isCurrent = page.current?.includes(groupOf(name)) ?? page.source !== 'network';
	return isCurrent ? await find(name) ?? fetch(request) : ask(request.url);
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
	const group = groupOf(name), isNewScript = !group && /^js\/.*\.js$/.test(name);	// of a release after this one
	if (group === 'shell' || isNewScript) event.respondWith(openScript(event, name));
	else if (group) event.respondWith(openAsset(event, name));
});
