// The renderer: textured quads in the 800x600 space of the game, and the ship in 3D.
// The shaders are the original effect files (2d, enemy, rift, bar, particle, standard) in GLSL.
import { WIDTH, HEIGHT } from '../model/common.js';

const FOV = Math.PI / 4, NEAR = 0.1, FAR = 32;
const FOCAL = 1 / Math.tan(FOV / 2), ASPECT = WIDTH / HEIGHT;
/** The ship, its engines and missile trails are at this distance from the eye. */
export const SHIP_Z = 10;

const QUAD_VS = `#version 300 es
in vec2 a_pos; in vec2 a_uv; in vec4 a_color;
out vec2 v_uv; out vec4 v_color;
void main() {
	gl_Position = vec4(a_pos.x / ${WIDTH / 2}.0 - 1.0, 1.0 - a_pos.y / ${HEIGHT / 2}.0, 0.0, 1.0);
	v_uv = a_uv; v_color = a_color;
}`;

const PROJECT = `
vec4 project(vec3 p) {
	return vec4(p.x * ${(FOCAL / ASPECT).toFixed(8)}, p.y * ${FOCAL.toFixed(8)},
		p.z * ${((FAR + NEAR) / (FAR - NEAR)).toFixed(8)} - ${(2 * FAR * NEAR / (FAR - NEAR)).toFixed(8)}, p.z);
}`;

const PARTICLE_VS = `#version 300 es
in vec3 a_pos; in vec2 a_uv; in vec4 a_color;
out vec2 v_uv; out vec4 v_color;
${PROJECT}
void main() { gl_Position = project(a_pos); v_uv = a_uv; v_color = a_color; }`;

const FS = `#version 300 es
precision highp float;
in vec2 v_uv; in vec4 v_color;
uniform sampler2D u_texture;
out vec4 o;
`;

const SPRITE_FS = FS + 'void main() { o = texture(u_texture, v_uv) * v_color; }';
const BAR_FS = FS + 'void main() { o = v_color; }';
const ENEMY_FS = FS + `void main() {
	vec4 t = texture(u_texture, v_uv);
	o = vec4((t.rgb * v_color.rgb + t.a) * v_color.a, 1.0);
}`;

const RIFT_FS = `#version 300 es
precision highp float;
in vec2 v_uv; in vec4 v_color;
uniform sampler2D u_texture, u_cloud2, u_ramp;
uniform float u_time, u_squeeze;
out vec4 o;
void main() {
	vec2 p = v_uv * 2.0 - 1.0;
	float phi = atan(p.x, p.y) + u_time * 0.1;
	float len = pow(length(p), 1.0 / u_squeeze) * 0.6;
	vec2 uv1 = (vec2(cos(phi), sin(phi)) * len + 1.0) / 2.0;
	phi -= u_time * 0.2;
	vec2 uv2 = (vec2(cos(phi), sin(phi)) * len + 1.0) / 2.0;
	vec4 c = textureLod(u_texture, uv1, 0.0) * 0.85
		+ textureLod(u_texture, uv2, 0.0) * 0.25 * cos(u_time * 0.5)
		+ textureLod(u_cloud2, uv2, 0.0) * 0.85;
	vec4 ramp = textureLod(u_ramp, vec2(c.r, 0.5), 0.0);
	c = (c * c * c + c * v_color) * ramp.r + ramp.b * 0.45;
	o = vec4(c.rgb, ramp.g);
}`;

// The light comes from the viewer. The .fx file sets ambient and diffuse with comma expressions, so both are 1.
const SHIP_VS = `#version 300 es
in vec3 a_pos; in vec3 a_normal; in vec2 a_uv;
uniform mat3 u_rotation; uniform vec3 u_translation; uniform float u_scale;
out vec3 v_normal; out vec3 v_view; out vec2 v_uv;
${PROJECT}
void main() {
	vec3 p = u_rotation * a_pos * u_scale + u_translation;
	gl_Position = project(p);
	v_normal = u_rotation * a_normal; v_view = -p; v_uv = a_uv;
}`;
const SHIP_FS = `#version 300 es
precision highp float;
in vec3 v_normal; in vec3 v_view; in vec2 v_uv;
uniform sampler2D u_texture, u_specular;
uniform vec3 u_color;
out vec4 o;
const vec3 LIGHT = vec3(0.19611614, 0.0, -0.98058068);
void main() {
	vec3 n = normalize(v_normal);
	vec4 t = texture(u_texture, v_uv);
	float diff = dot(n, LIGHT);
	vec3 r = normalize(2.0 * diff * n - LIGHT);
	float spec = pow(clamp(dot(r, normalize(v_view)), 0.0, 1.0), 100.0);
	o = vec4((0.4 + 0.8 * clamp(diff, 0.0, 1.0)) * t.rgb + u_color * t.a
		+ spec * texture(u_specular, v_uv).rgb, 1.0);
}`;

const FLOATS_2D = 5, FLOATS_3D = 6;	// position, uv and four colour bytes
const MAX_QUADS = 8192;

export const Blend = { Add: 'add', Alpha: 'alpha', AlphaAdd: 'alphaAdd', Glow: 'glow', Premultiplied: 'premultiplied', None: 'none' };

/**
 * NVIDIA's OpenGL (Chrome on Linux) leaves layers out of random frames of an antialiased canvas, so the picture flickers.
 * The name of the card is only known once there is a context, and then it is too late to choose: ask another canvas.
 */
function canAntialias() {
	const gl = document.createElement('canvas').getContext('webgl2', { antialias: false });
	if (!gl) return true;
	const info = gl.getExtension('WEBGL_debug_renderer_info');
	const card = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
	gl.getExtension('WEBGL_lose_context')?.loseContext();
	return !/NVIDIA/i.test(card) || /Direct3D|Vulkan|Metal/i.test(card);
}

export class Gfx {
	constructor(canvas) {
		this.canvas = canvas;
		const gl = this.gl = canvas.getContext('webgl2', {
			alpha: false, antialias: canAntialias(), depth: true, powerPreference: 'high-performance',
		});
		if (!gl) throw new Error('WebGL 2 is needed to play.');
		this.kept = [];			// textures and meshes, to make again
		this.data = new ArrayBuffer(MAX_QUADS * 4 * FLOATS_3D * 4);
		this.floats = new Float32Array(this.data);
		this.colors = new Uint32Array(this.data);
		this.create();
	}

	/** After the browser has taken the graphics away and given them back: everything again, in the same objects. */
	restore() {
		this.create();
		for (const { object, make } of this.kept) Object.assign(object, make());
	}

	keep(make) {
		const object = make();
		this.kept.push({ object, make });
		return object;
	}

	create() {
		const { gl } = this;
		this.programs = {
			sprite: this.program(QUAD_VS, SPRITE_FS),
			bar: this.program(QUAD_VS, BAR_FS),
			enemy: this.program(QUAD_VS, ENEMY_FS),
			rift: this.program(QUAD_VS, RIFT_FS),
			particle: this.program(PARTICLE_VS, SPRITE_FS),
			ship: this.program(SHIP_VS, SHIP_FS),
		};

		this.buffer = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
		gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
		const indices = new Uint16Array(MAX_QUADS * 6);
		for (let q = 0; q < MAX_QUADS; q++) indices.set([0, 1, 2, 2, 1, 3].map(i => q * 4 + i), q * 6);
		this.indices = gl.createBuffer();
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices);
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
		this.quadArrays2d = this.vertexArray(2, FLOATS_2D);
		this.quadArrays3d = this.vertexArray(3, FLOATS_3D);

		this.at = 0;			// next float to write
		this.state = null;		// what the waiting quads are drawn with
		gl.enable(gl.BLEND);
	}

	program(vs, fs) {
		const gl = this.gl, program = gl.createProgram();
		for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
			const shader = gl.createShader(type);
			gl.shaderSource(shader, source);
			gl.compileShader(shader);
			if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
				throw new Error(gl.getShaderInfoLog(shader));
			}
			gl.attachShader(program, shader);
		}
		// the same places in all programs, so that they share vertex arrays
		['a_pos', 'a_uv', 'a_color', 'a_normal'].forEach((name, i) => gl.bindAttribLocation(program, i, name));
		gl.linkProgram(program);
		const uniforms = {};
		const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) || 0;
		for (let i = 0; i < count; i++) {
			const { name } = gl.getActiveUniform(program, i);
			uniforms[name] = gl.getUniformLocation(program, name);
		}
		gl.useProgram(program);
		['u_texture', 'u_cloud2', 'u_ramp'].forEach((name, i) => uniforms[name] && gl.uniform1i(uniforms[name], i));
		if (uniforms.u_specular) gl.uniform1i(uniforms.u_specular, 1);
		return { program, uniforms };
	}

	vertexArray(dimensions, floats) {
		const gl = this.gl, array = gl.createVertexArray(), stride = floats * 4;
		gl.bindVertexArray(array);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, dimensions, gl.FLOAT, false, stride, 0);
		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, dimensions * 4);
		gl.enableVertexAttribArray(2);
		gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, stride, dimensions * 4 + 8);
		gl.bindVertexArray(null);
		return array;
	}

	texture(image, { wrap = false } = {}) { return this.keep(() => this.makeTexture(image, wrap)); }

	makeTexture(image, wrap) {
		const gl = this.gl, texture = gl.createTexture();
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
		gl.generateMipmap(gl.TEXTURE_2D);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		const mode = wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE;
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, mode);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, mode);
		return { texture, width: image.width, height: image.height };
	}

	/** vertices: position, normal and uv, eight numbers a corner. */
	mesh(vertices) { return this.keep(() => this.makeMesh(vertices)); }

	makeMesh(vertices) {
		const gl = this.gl, array = gl.createVertexArray();
		gl.bindVertexArray(array);
		gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
		for (const [location, size, offset] of [[0, 3, 0], [3, 3, 12], [1, 2, 24]]) {
			gl.enableVertexAttribArray(location);
			gl.vertexAttribPointer(location, size, gl.FLOAT, false, 32, offset);
		}
		gl.bindVertexArray(null);
		return { array, count: vertices.length / 8 };
	}

	startFrame() {
		const gl = this.gl;
		gl.viewport(0, 0, this.canvas.width, this.canvas.height);
		gl.depthMask(true);
		gl.clearColor(0, 4 / 255, 7 / 255, 1);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
	}

	endFrame() { this.flush(); }

	blend(mode) {
		const gl = this.gl;
		switch (mode) {
			case Blend.Add: gl.blendFunc(gl.ONE, gl.ONE); break;
			case Blend.Alpha: gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); break;
			case Blend.AlphaAdd: gl.blendFunc(gl.SRC_ALPHA, gl.ONE); break;
			case Blend.Glow: gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR); break;
			case Blend.Premultiplied: gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); break;
			case Blend.None: gl.blendFunc(gl.ONE, gl.ZERO); break;
		}
	}

	/** Chooses what the next quads are drawn with; what waits is drawn first if it differs. */
	use(program, texture, blend, is3d = false) {
		const s = this.state;
		if (s && s.program === program && s.texture === texture && s.blend === blend && s.is3d === is3d) return;
		this.flush();
		this.state = { program, texture, blend, is3d };
	}

	flush() {
		if (this.at === 0) return;
		const gl = this.gl, { program, texture, blend, is3d } = this.state;
		const floats = is3d ? FLOATS_3D : FLOATS_2D;
		gl.useProgram(program.program);
		if (texture) {
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, texture.texture);
		}
		this.blend(blend);
		if (is3d) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST);
		gl.depthMask(false);
		gl.bindVertexArray(is3d ? this.quadArrays3d : this.quadArrays2d);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
		gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
		gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.floats, 0, this.at);
		gl.drawElements(gl.TRIANGLES, this.at / floats / 4 * 6, gl.UNSIGNED_SHORT, 0);
		gl.bindVertexArray(null);
		this.at = 0;
	}

	vertex(x, y, u, v, color) {
		const f = this.floats, at = this.at;
		f[at] = x; f[at + 1] = y; f[at + 2] = u; f[at + 3] = v;
		this.colors[at + 4] = color;
		this.at = at + FLOATS_2D;
	}

	vertex3d(x, y, z, u, v, color) {
		const f = this.floats, at = this.at;
		f[at] = x; f[at + 1] = y; f[at + 2] = z; f[at + 3] = u; f[at + 4] = v;
		this.colors[at + 5] = color;
		this.at = at + FLOATS_3D;
	}

	/** Makes room for one quad. */
	reserve() { if (this.at + 4 * FLOATS_3D > this.floats.length) this.flush(); }

	/** uv: [left, top, right, bottom]. */
	rect(x, y, w, h, uv, color) {
		this.reserve();
		this.vertex(x, y, uv[0], uv[1], color);
		this.vertex(x + w, y, uv[2], uv[1], color);
		this.vertex(x, y + h, uv[0], uv[3], color);
		this.vertex(x + w, y + h, uv[2], uv[3], color);
	}

	/** Around its centre; x' = x cos + y sin, y' = -x sin + y cos, as the original turned its sprites. */
	sprite(x, y, w, h, angle, uv, color) {
		if (angle === 0) return this.rect(x - w / 2, y - h / 2, w, h, uv, color);
		this.reserve();
		const c = Math.cos(angle), s = Math.sin(angle);
		const cx = c * w / 2, sx = s * w / 2, cy = c * h / 2, sy = s * h / 2;
		this.vertex(x - cx - sy, y + sx - cy, uv[0], uv[1], color);
		this.vertex(x + cx - sy, y - sx - cy, uv[2], uv[1], color);
		this.vertex(x - cx + sy, y + sx + cy, uv[0], uv[3], color);
		this.vertex(x + cx + sy, y - sx + cy, uv[2], uv[3], color);
	}

	/** Any four corners: top left, top right, bottom left, bottom right. */
	corners(x0, y0, x1, y1, x2, y2, x3, y3, uv, color) {
		this.reserve();
		this.vertex(x0, y0, uv[0], uv[1], color);
		this.vertex(x1, y1, uv[2], uv[1], color);
		this.vertex(x2, y2, uv[0], uv[3], color);
		this.vertex(x3, y3, uv[2], uv[3], color);
	}

	bar(x0, y0, x1, y1, topLeft, topRight, bottomLeft, bottomRight) {
		this.use(this.programs.bar, null, Blend.None);
		this.reserve();
		this.vertex(x0, y0, 0, 0, topLeft);
		this.vertex(x1, y0, 0, 0, topRight);
		this.vertex(x0, y1, 0, 0, bottomLeft);
		this.vertex(x1, y1, 0, 0, bottomRight);
	}

	rift(textures, x, y, w, h, color, time, squeeze) {
		this.flush();
		const gl = this.gl, p = this.programs.rift;
		gl.useProgram(p.program);
		gl.uniform1f(p.uniforms.u_time, time);
		gl.uniform1f(p.uniforms.u_squeeze, squeeze);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, textures.cloud2.texture);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, textures.ramp.texture);
		this.use(p, textures.cloud1, Blend.Premultiplied);
		this.rect(x - w / 2, y - h / 2, w, h, [0, 0, 1, 1], color);
		this.flush();
	}

	/** rotation: nine numbers, column by column. */
	ship(mesh, diffuse, specular, rotation, translation, scale, color) {
		this.flush();
		const gl = this.gl, p = this.programs.ship;
		gl.useProgram(p.program);
		gl.uniformMatrix3fv(p.uniforms.u_rotation, false, rotation);
		gl.uniform3fv(p.uniforms.u_translation, translation);
		gl.uniform1f(p.uniforms.u_scale, scale);
		gl.uniform3fv(p.uniforms.u_color, color);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, specular.texture);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, diffuse.texture);
		this.blend(Blend.None);
		gl.enable(gl.DEPTH_TEST);
		gl.depthFunc(gl.LESS);
		gl.depthMask(true);
		gl.enable(gl.CULL_FACE);
		gl.frontFace(gl.CW);
		gl.bindVertexArray(mesh.array);
		gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
		gl.bindVertexArray(null);
		gl.disable(gl.CULL_FACE);
	}
}

const byte = v => v < 0 ? 0 : v > 255 ? 255 : v | 0;

/** A colour as the vertex buffer holds it; the parts are 0..255. */
export function rgb(r, g, b, a = 255) {
	return ((byte(a) << 24) | (byte(b) << 16) | (byte(g) << 8) | byte(r)) >>> 0;
}

export const WHITE = 0xffffffff;

/** From a place on the screen to the plane of the ship. */
export function screenToShip(x, y) {
	return { x: (x / (WIDTH / 2) - 1) * SHIP_Z * ASPECT / FOCAL, y: (1 - y / (HEIGHT / 2)) * SHIP_Z / FOCAL };
}

/** From an offset in the plane of the ship to one on the screen. */
export function shipToScreen(x, y) {
	return { x: x * FOCAL / ASPECT / SHIP_Z * WIDTH / 2, y: -y * FOCAL / SHIP_Z * HEIGHT / 2 };
}
