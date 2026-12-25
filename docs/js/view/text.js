// Text, on a canvas of its own above the game. The original drew Verdana bold with a black shadow.
import { WIDTH } from '../model/common.js';

const FAMILY = 'Verdana, "DejaVu Sans", Geneva, sans-serif';
// 14 pixels high at 720 lines, headlines twice that. That is the height of a line: Verdana's em is smaller.
const LINE = 14 * 600 / 720, EM = LINE / 1.2153;

export class TextLayer {
	constructor(canvas) {
		this.canvas = canvas;
		this.context = canvas.getContext('2d');
		this.isDirty = false;
		this.wrapped = new Map();
	}

	startFrame() {
		if (!this.isDirty) return;
		this.context.setTransform(1, 0, 0, 1, 0, 0);
		this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
		this.isDirty = false;
	}

	label(text, x, y, w, h, options) { return this.draw(text, x, y, w, h, 1, options); }
	headline(text, x, y, w, h, options) { return this.draw(text, x, y, w, h, 2, options); }

	/** The height of a text without wrapping. */
	height(text, size = 1) { return text.split('\n').length * LINE * size; }

	/** align: left, center, right. valign: top, middle, bottom. Returns the height of the text as it was drawn. */
	draw(text, x, y, w, h, size, { align = 'left', valign = 'top', wrap = false, color = '#fff' } = {}) {
		const c = this.context, scale = this.canvas.width / WIDTH, line = LINE * size;
		c.setTransform(scale, 0, 0, scale, 0, 0);
		c.font = `bold ${EM * size}px ${FAMILY}`;
		c.textAlign = align;
		c.textBaseline = 'alphabetic';
		const lines = wrap ? this.wrap(text, w) : text.split('\n');
		const left = align === 'left' ? x : align === 'right' ? x + w : x + w / 2;
		let top = y;
		if (valign === 'middle') top += (h - lines.length * line) / 2;
		if (valign === 'bottom') top += h - lines.length * line;
		// Verdana: ascent 1.005 em, descent 0.21 em
		const base = top + EM * size * 1.005;
		for (const [offset, style] of [[0, '#000'], [-1, color]]) {
			c.fillStyle = style;
			for (let i = 0; i < lines.length; i++) c.fillText(lines[i], left + offset, base + i * line + offset);
		}
		this.isDirty = true;
		return lines.length * line;
	}

	wrap(text, width) {
		const key = `${width} ${text}`;
		let lines = this.wrapped.get(key);
		if (lines) return lines;
		lines = [];
		for (const paragraph of text.split('\n')) {
			let line = '';
			for (const word of paragraph.split(' ')) {
				const longer = line === '' ? word : `${line} ${word}`;
				if (line !== '' && this.context.measureText(longer).width > width) {
					lines.push(line);
					line = word;
				} else {
					line = longer;
				}
			}
			lines.push(line);
		}
		this.wrapped.set(key, lines);
		return lines;
	}
}
