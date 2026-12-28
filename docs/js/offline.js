// Makes sw.js keep the game for when there is no network. A browser that does not want it plays as before.

/** To be called when the game has started: a worker of a new release may take over now, for this page has all its scripts. */
export async function keepOffline() {
	try {
		if (!isSecureContext || !('serviceWorker' in navigator)) return;
		const registration = await navigator.serviceWorker.register(new URL('../sw.js', import.meta.url));
		const watch = worker => worker?.addEventListener('statechange', letIn);
		let timer = 0;
		// Not at once: Chrome may forget it if the old worker is busy just then, as with the music. Then again, for the
		// worker says no while there is another page.
		const takeOver = () => {
			registration.waiting?.postMessage('take over');
			waitToTakeOver();
		};
		const waitToTakeOver = () => {
			clearTimeout(timer);
			if (registration.waiting) timer = setTimeout(takeOver, 5000);
		};
		const letIn = () => {
			tellTracks();	// the old worker's music goes away with it
			waitToTakeOver();
		};
		registration.addEventListener('updatefound', () => watch(registration.installing));
		watch(registration.installing);
		letIn();
		registration.active?.postMessage('repair');
		await registration.update();	// the browser does it too, but on a busy machine it can be long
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
