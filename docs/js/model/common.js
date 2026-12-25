// Port of T.W.T.P.B. (C++ source in /src) by Tobias Olsson and Spell of Play. CC BY 4.0.
// Constants, the MSVC random generator and small vector helpers used by the whole game.

export const WIDTH = 800;
export const HEIGHT = 600;
export const PLAYER_WIDTH = 7;
export const PLAYER_HEIGHT = 11;
export const BULLET_SIZE = 4;

// the original's own rounded constants (EngineIII/Math)
export const PI = 3.141592;
export const PI_HALF = 1.57079;
export const PI_QUARTER = 0.785398;
export const PI_DOUBLE = 6.28318;

/** rand()/srand() of the Microsoft C runtime: the same seed gives the same debris as in the original. */
export class Rand {
	constructor(seed = 1) { this.seed = seed >>> 0; }
	srand(seed) { this.seed = seed >>> 0; }
	/** 0..32767 */
	next() {
		this.seed = (Math.imul(this.seed, 214013) + 2531011) >>> 0;
		return (this.seed >>> 16) & 0x7fff;
	}
	/** RandomFloat() in Gun.cpp */
	float() { return (this.next() % 1001) / 1000; }
}

/** The random generator of the simulation. Rendering has its own, so it can never change the game. */
export const rng = new Rand(1);

/** Scales v to length len in place (a zero vector stays zero). */
export function setLength(v, len) {
	const l = Math.sqrt(v.x * v.x + v.y * v.y);
	if (l > 0) {
		v.x = v.x / l * len;
		v.y = v.y / l * len;
	}
	return v;
}

/** Boxes are {x, y, w, h} with a centre and HALF sizes, as math::AABoundingBox2D. */
export function intersects(a, b) {
	return !(a.x - a.w > b.x + b.w || a.x + a.w < b.x - b.w ||
			 a.y - a.h > b.y + b.h || a.y + a.h < b.y - b.h);
}

/** AABoundingBox2D::LineAABO: where the line enters the box as a fraction of its length, or null. */
export function lineBox(box, sx, sy, ex, ey) {
	const dx = ex - sx, dy = ey - sy;
	if (dy === 0) {
		if (sy < box.y + box.h && sy > box.y - box.h) {
			return Math.min((box.x + box.w - sx) / dx, (box.x - box.w - sx) / dx);
		}
		return null;
	}
	if (dx === 0) {
		if (sx < box.x + box.w && sx > box.x - box.w) {
			return Math.min((box.y + box.h - sy) / dy, (box.y - box.h - sy) / dy);
		}
		return null;
	}
	const u0 = (box.y + box.h - sy) / dy, u1 = (box.y - box.h - sy) / dy;
	const u2 = (box.x + box.w - sx) / dx, u3 = (box.x - box.w - sx) / dx;
	const min = Math.max(Math.min(u0, u1), Math.min(u2, u3));
	const max = Math.min(Math.max(u0, u1), Math.max(u2, u3));
	return min < max ? min : null;
}
