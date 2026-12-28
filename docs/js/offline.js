// Makes sw.js keep the game for when there is no network. A browser that does not want it plays as before.

/** To be called when the game has started: a worker of a new release may take over now, for this page has all its scripts. */
export async function keepOffline() {
	try {
		if (!isSecureContext || !('serviceWorker' in navigator)) return;
		const registration = await navigator.serviceWorker.register(new URL('../sw.js', import.meta.url));
		const watch = worker => worker?.addEventListener('statechange', letIn);
		const letIn = () => {
			tellTracks();	// the old worker's music goes away with it
			registration.waiting?.postMessage('take over');
		};
		registration.addEventListener('updatefound', () => watch(registration.installing));
		watch(registration.installing);
		letIn();
		if (!registration.installing && !registration.waiting) registration.active?.postMessage('repair');	// else it is on its way out
	} catch { /* private window, or not allowed */ }
}

const tracks = new Set();

async function tellTracks() {
	try {
		const { active, waiting } = await navigator.serviceWorker.ready;
		for (const file of tracks) for (const worker of [active, waiting]) worker?.postMessage({ keep: `assets/music/${file}` });
	} catch { /* as above */ }
}

/** The music that was read, in the format that this browser can play. */
export function keepMusic(file) {
	tracks.add(file);
	tellTracks();
}
