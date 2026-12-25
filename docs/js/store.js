// What is kept between visits, in this browser only: settings, unlocked levels and highscores (HighScores.cpp).
const KEY = 'twtpb';
const MAX_SCORES = 100;

let data = {};

export const store = {
	load() {
		try { data = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { data = {}; }
		return { settings: data.settings ?? {}, unlockedLevels: data.unlockedLevels ?? 0, scores: data.scores ?? [] };
	},

	save(part) {
		Object.assign(data, part);
		try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* not allowed here: it lasts until the page closes */ }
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
