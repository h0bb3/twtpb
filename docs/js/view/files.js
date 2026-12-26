/** What has come or is on its way, by name. After a failure, read the same again: only what is missing is asked for. */
export class Files {
	constructor() {
		this.jobs = new Map();
		this.failed = new Set();
	}

	/** get(name, cache): cache is for fetch. A browser may keep "not found" for minutes, so the next try goes past it. */
	read(name, get) {
		let job = this.jobs.get(name);
		if (job) return job;
		job = get(name, this.failed.has(name) ? 'reload' : 'default');
		this.jobs.set(name, job);
		job.catch(() => {
			this.failed.add(name);
			this.jobs.delete(name);
		});
		return job;
	}
}
