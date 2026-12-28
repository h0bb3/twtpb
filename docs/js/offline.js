// Makes sw.js keep the game for when there is no network. A browser that does not want it plays as before.

/** When the game has started: a worker of a new release may take over now, for this page has all its scripts. */
export async function keepOffline() {
	try {
		if (!isSecureContext || !('serviceWorker' in navigator)) return;
		const registration = await navigator.serviceWorker.register(new URL('../sw.js', import.meta.url));
		const watch = worker => worker?.addEventListener('statechange', letIn);
		const letIn = () => registration.waiting?.postMessage('take over');
		registration.addEventListener('updatefound', () => watch(registration.installing));
		watch(registration.installing);
		letIn();
		registration.active?.postMessage('repair');
	} catch { /* private window, or not allowed */ }
}

/** The music that was read, in the format that this browser can play. */
export async function keepMusic(file) {
	try {
		(await navigator.serviceWorker.ready).active.postMessage({ keep: `assets/music/${file}` });
	} catch { /* as above */ }
}
