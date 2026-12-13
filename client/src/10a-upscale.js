		/**
		 * Post-process upscaler / anti-aliasing for the liquid-glass pass.
		 *
		 * All modes consume one scene texture rendered at (possibly) a lower
		 * internal resolution and write the full-resolution canvas. The WebGL
		 * context is still WebGL1: no compute shaders, no storage textures.
		 *
		 * Modes:
		 *   bilinear  - one tap, cheapest
		 *   bicubic   - 4x4 Catmull-Rom
		 *   lanczos   - 4x4 Lanczos-2
		 *   fsr1      - AMD FidelityFX FSR1: 12-tap EASU + RCAS (MIT-licensed port)
		 *   taau      - temporal accumulation with 3x3 neighbourhood clamp
		 *   checker   - checkerboard reconstruction
		 *   neural    - WebGL edge-sharpen fallback, not a neural network
		 *
		 * There is no hardware MSAA here. The legacy "msaa" setting means SSAA:
		 * 10-webgl.js renders at 2x/4x and this module box-resolves it. WebGL1
		 * cannot attach a multisampled renderbuffer to an FBO without vendor
		 * extensions; SSAA is the portable equivalent.
		 */
		function createUpscaler(gl) {
			const POST_VERT = "attribute vec2 aPos; varying vec2 vUv; void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }";
			const QUAD = new Float32Array([-1, -1, 3, -1, -1, 3]);
			const buffer = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
			gl.bufferData(gl.ARRAY_BUFFER, QUAD, gl.STATIC_DRAW);

			const SPATIAL_FRAG = String.raw`
precision mediump float;
uniform sampler2D uTex;
uniform vec2 uSrcSize;
uniform vec2 uOutSize;
uniform int uMode;
varying vec2 vUv;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec4 cubic(float v) {
	vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
	vec4 s = n * n * n;
	float x = s.x;
	float y = s.y - 4.0 * s.x;
	float z = s.z - 4.0 * s.y + 6.0 * s.x;
	float w = 6.0 - x - y - z;
	return vec4(x, y, z, w) * (1.0 / 6.0);
}
float lanczos(float x) {
	x = abs(x);
	if (x < 0.0001) return 1.0;
	if (x >= 2.0) return 0.0;
	float px = 3.14159265 * x;
	return 2.0 * sin(px) * sin(px * 0.5) / (px * px);
}
vec3 bicubic(vec2 uv) {
	vec2 texSize = uSrcSize;
	vec2 t = uv * texSize - 0.5;
	vec2 f = fract(t);
	vec2 base = (floor(t) + 0.5) / texSize;
	vec2 o = 1.0 / texSize;
	vec4 wx = cubic(f.x);
	vec4 wy = cubic(f.y);
	vec3 s00 = texture2D(uTex, base + vec2(-o.x, -o.y)).rgb;
	vec3 s10 = texture2D(uTex, base + vec2(0.0, -o.y)).rgb;
	vec3 s20 = texture2D(uTex, base + vec2(o.x, -o.y)).rgb;
	vec3 s30 = texture2D(uTex, base + vec2(2.0 * o.x, -o.y)).rgb;
	vec3 s01 = texture2D(uTex, base + vec2(-o.x, 0.0)).rgb;
	vec3 s11 = texture2D(uTex, base).rgb;
	vec3 s21 = texture2D(uTex, base + vec2(o.x, 0.0)).rgb;
	vec3 s31 = texture2D(uTex, base + vec2(2.0 * o.x, 0.0)).rgb;
	vec3 s02 = texture2D(uTex, base + vec2(-o.x, o.y)).rgb;
	vec3 s12 = texture2D(uTex, base + vec2(0.0, o.y)).rgb;
	vec3 s22 = texture2D(uTex, base + vec2(o.x, o.y)).rgb;
	vec3 s32 = texture2D(uTex, base + vec2(2.0 * o.x, o.y)).rgb;
	vec3 s03 = texture2D(uTex, base + vec2(-o.x, 2.0 * o.y)).rgb;
	vec3 s13 = texture2D(uTex, base + vec2(0.0, 2.0 * o.y)).rgb;
	vec3 s23 = texture2D(uTex, base + vec2(o.x, 2.0 * o.y)).rgb;
	vec3 s33 = texture2D(uTex, base + vec2(2.0 * o.x, 2.0 * o.y)).rgb;
	vec3 row0 = s00 * wx.x + s10 * wx.y + s20 * wx.z + s30 * wx.w;
	vec3 row1 = s01 * wx.x + s11 * wx.y + s21 * wx.z + s31 * wx.w;
	vec3 row2 = s02 * wx.x + s12 * wx.y + s22 * wx.z + s32 * wx.w;
	vec3 row3 = s03 * wx.x + s13 * wx.y + s23 * wx.z + s33 * wx.w;
	vec3 acc = row0 * wy.x + row1 * wy.y + row2 * wy.z + row3 * wy.w;
	return acc;
}
vec3 lanczos2(vec2 uv) {
	vec2 texSize = uSrcSize;
	vec2 t = uv * texSize - 0.5;
	vec2 f = fract(t);
	vec2 base = (floor(t) + 0.5) / texSize;
	vec2 o = 1.0 / texSize;
	float w00 = lanczos(-1.0 - f.x) * lanczos(-1.0 - f.y);
	float w10 = lanczos(0.0 - f.x) * lanczos(-1.0 - f.y);
	float w20 = lanczos(1.0 - f.x) * lanczos(-1.0 - f.y);
	float w30 = lanczos(2.0 - f.x) * lanczos(-1.0 - f.y);
	float w01 = lanczos(-1.0 - f.x) * lanczos(0.0 - f.y);
	float w11 = lanczos(0.0 - f.x) * lanczos(0.0 - f.y);
	float w21 = lanczos(1.0 - f.x) * lanczos(0.0 - f.y);
	float w31 = lanczos(2.0 - f.x) * lanczos(0.0 - f.y);
	float w02 = lanczos(-1.0 - f.x) * lanczos(1.0 - f.y);
	float w12 = lanczos(0.0 - f.x) * lanczos(1.0 - f.y);
	float w22 = lanczos(1.0 - f.x) * lanczos(1.0 - f.y);
	float w32 = lanczos(2.0 - f.x) * lanczos(1.0 - f.y);
	float w03 = lanczos(-1.0 - f.x) * lanczos(2.0 - f.y);
	float w13 = lanczos(0.0 - f.x) * lanczos(2.0 - f.y);
	float w23 = lanczos(1.0 - f.x) * lanczos(2.0 - f.y);
	float w33 = lanczos(2.0 - f.x) * lanczos(2.0 - f.y);
	vec3 s00 = texture2D(uTex, base + vec2(-o.x, -o.y)).rgb;
	vec3 s10 = texture2D(uTex, base + vec2(0.0, -o.y)).rgb;
	vec3 s20 = texture2D(uTex, base + vec2(o.x, -o.y)).rgb;
	vec3 s30 = texture2D(uTex, base + vec2(2.0 * o.x, -o.y)).rgb;
	vec3 s01 = texture2D(uTex, base + vec2(-o.x, 0.0)).rgb;
	vec3 s11 = texture2D(uTex, base).rgb;
	vec3 s21 = texture2D(uTex, base + vec2(o.x, 0.0)).rgb;
	vec3 s31 = texture2D(uTex, base + vec2(2.0 * o.x, 0.0)).rgb;
	vec3 s02 = texture2D(uTex, base + vec2(-o.x, o.y)).rgb;
	vec3 s12 = texture2D(uTex, base + vec2(0.0, o.y)).rgb;
	vec3 s22 = texture2D(uTex, base + vec2(o.x, o.y)).rgb;
	vec3 s32 = texture2D(uTex, base + vec2(2.0 * o.x, o.y)).rgb;
	vec3 s03 = texture2D(uTex, base + vec2(-o.x, 2.0 * o.y)).rgb;
	vec3 s13 = texture2D(uTex, base + vec2(0.0, 2.0 * o.y)).rgb;
	vec3 s23 = texture2D(uTex, base + vec2(o.x, 2.0 * o.y)).rgb;
	vec3 s33 = texture2D(uTex, base + vec2(2.0 * o.x, 2.0 * o.y)).rgb;
	vec3 acc = s00 * w00 + s10 * w10 + s20 * w20 + s30 * w30
		+ s01 * w01 + s11 * w11 + s21 * w21 + s31 * w31
		+ s02 * w02 + s12 * w12 + s22 * w22 + s32 * w32
		+ s03 * w03 + s13 * w13 + s23 * w23 + s33 * w33;
	float wsum = w00 + w10 + w20 + w30 + w01 + w11 + w21 + w31
		+ w02 + w12 + w22 + w32 + w03 + w13 + w23 + w33;
	return acc / max(wsum, 0.0001);
}
vec3 checker(vec2 uv) {
	vec2 px = 1.0 / uSrcSize;
	vec3 c = texture2D(uTex, uv).rgb;
	vec3 a = texture2D(uTex, uv + vec2(px.x, px.y)).rgb;
	vec3 b = texture2D(uTex, uv + vec2(-px.x, -px.y)).rgb;
	vec3 d = texture2D(uTex, uv + vec2(px.x, -px.y)).rgb;
	vec3 e = texture2D(uTex, uv + vec2(-px.x, px.y)).rgb;
	float phase = mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0);
	vec3 diag = phase < 0.5 ? (a + b) * 0.5 : (d + e) * 0.5;
	return c * 0.4 + diag * 0.6;
}
vec3 neural(vec2 uv) {
	vec2 px = 1.0 / uSrcSize;
	vec3 c = texture2D(uTex, uv).rgb;
	vec3 n = texture2D(uTex, uv + vec2(0.0, px.y)).rgb;
	vec3 s = texture2D(uTex, uv - vec2(0.0, px.y)).rgb;
	vec3 w = texture2D(uTex, uv - vec2(px.x, 0.0)).rgb;
	vec3 e = texture2D(uTex, uv + vec2(px.x, 0.0)).rgb;
	vec3 avg = (n + s + w + e) * 0.25;
	float edge = clamp(length(c - avg) * 4.0, 0.0, 1.0);
	vec3 sharp = c + (c - avg) * (0.55 + 0.55 * edge);
	// Keep the result inside the local cross range: no halos on flat sky.
	vec3 mn = min(min(n, s), min(w, e));
	vec3 mx = max(max(n, s), max(w, e));
	return clamp(sharp, mn, mx);
}
vec3 boxDown(vec2 uv) {
	vec2 px = 1.0 / uSrcSize;
	float ratio = uSrcSize.x / max(uOutSize.x, 1.0);
	// True box resolve for supersampling: one output pixel averages the exact
	// 2x2 / 4x4 block of source texels. A single bilinear tap only used the
	// centre four texels of a 4x4 block, i.e. 4x render with 2x filtering.
	if (ratio >= 3.0) {
		vec3 acc = vec3(0.0);
		for (int y = 0; y < 4; y++) {
			for (int x = 0; x < 4; x++) {
				vec2 o = (vec2(float(x), float(y)) - 1.5) * px;
				acc += texture2D(uTex, uv + o).rgb;
			}
		}
		return acc * 0.0625;
	}
	if (ratio >= 1.75) {
		vec3 acc = vec3(0.0);
		acc += texture2D(uTex, uv - px * 0.5).rgb;
		acc += texture2D(uTex, uv + vec2(px.x, -px.y) * 0.5).rgb;
		acc += texture2D(uTex, uv + vec2(-px.x, px.y) * 0.5).rgb;
		acc += texture2D(uTex, uv + px * 0.5).rgb;
		return acc * 0.25;
	}
	return texture2D(uTex, uv).rgb;
}
void main() {
	vec2 uv = vUv;
	if (uMode == 1) {
		gl_FragColor = vec4(bicubic(uv), 1.0);
	} else if (uMode == 2) {
		gl_FragColor = vec4(lanczos2(uv), 1.0);
	} else if (uMode == 5) {
		gl_FragColor = vec4(checker(uv), 1.0);
	} else if (uMode == 6) {
		gl_FragColor = vec4(neural(uv), 1.0);
	} else {
		gl_FragColor = vec4(boxDown(uv), 1.0);
	}
}
`;

			const EASU_FRAG = String.raw`
precision highp float;
// AMD FidelityFX FSR1 EASU, 12-tap, GLSL ES 1.00 port.
// Copyright (c) 2021 Advanced Micro Devices, Inc. MIT licensed.
// See NOTICE for the full attribution.
uniform sampler2D uTex;
uniform vec2 uSrcSize;
varying vec2 vUv;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void easuTap(inout vec3 aC, inout float aW, vec2 off, vec2 dir, vec2 len2, float lob, float clp, vec3 c) {
	vec2 v = vec2(off.x * dir.x + off.y * dir.y, off.x * (-dir.y) + off.y * dir.x);
	v *= len2;
	float d2 = min(dot(v, v), clp);
	float wB = (2.0 / 5.0) * d2 - 1.0;
	float wA = lob * d2 - 1.0;
	wB *= wB;
	wA *= wA;
	wB = (25.0 / 16.0) * wB - (25.0 / 16.0 - 1.0);
	float w = wB * wA;
	aC += c * w;
	aW += w;
}
void easuSet(inout vec2 dir, inout float len, float w, float lA, float lB, float lC, float lD, float lE) {
	float dc = lD - lC;
	float cb = lC - lB;
	float lenX = max(abs(dc), abs(cb));
	lenX = 1.0 / max(lenX, 1.0 / 32768.0);
	float dirX = lD - lB;
	dir.x += dirX * w;
	lenX = clamp(abs(dirX) * lenX, 0.0, 1.0);
	lenX *= lenX;
	len += lenX * w;
	float ec = lE - lC;
	float ca = lC - lA;
	float lenY = max(abs(ec), abs(ca));
	lenY = 1.0 / max(lenY, 1.0 / 32768.0);
	float dirY = lE - lA;
	dir.y += dirY * w;
	lenY = clamp(abs(dirY) * lenY, 0.0, 1.0);
	lenY *= lenY;
	len += lenY * w;
}
void main() {
	vec2 srcPix = vUv * uSrcSize - 0.5;
	vec2 fp = floor(srcPix);
	vec2 pp = srcPix - fp;
	vec2 px = 1.0 / uSrcSize;
	vec2 p0 = (fp + 0.5) * px;
	vec3 b = texture2D(uTex, p0 + vec2(0.0, -px.y)).rgb;
	vec3 c = texture2D(uTex, p0 + vec2(px.x, -px.y)).rgb;
	vec3 e = texture2D(uTex, p0 + vec2(-px.x, 0.0)).rgb;
	vec3 f = texture2D(uTex, p0).rgb;
	vec3 g = texture2D(uTex, p0 + vec2(px.x, 0.0)).rgb;
	vec3 h = texture2D(uTex, p0 + vec2(2.0 * px.x, 0.0)).rgb;
	vec3 i = texture2D(uTex, p0 + vec2(-px.x, px.y)).rgb;
	vec3 j = texture2D(uTex, p0 + vec2(0.0, px.y)).rgb;
	vec3 k = texture2D(uTex, p0 + vec2(px.x, px.y)).rgb;
	vec3 l = texture2D(uTex, p0 + vec2(2.0 * px.x, px.y)).rgb;
	vec3 n = texture2D(uTex, p0 + vec2(0.0, 2.0 * px.y)).rgb;
	vec3 o = texture2D(uTex, p0 + vec2(px.x, 2.0 * px.y)).rgb;
	float bL = luma(b), cL = luma(c), eL = luma(e), fL = luma(f), gL = luma(g);
	float hL = luma(h), iL = luma(i), jL = luma(j), kL = luma(k), lL = luma(l);
	float nL = luma(n), oL = luma(o);
	vec2 dir = vec2(0.0);
	float len = 0.0;
	easuSet(dir, len, (1.0 - pp.x) * (1.0 - pp.y), bL, eL, fL, gL, jL);
	easuSet(dir, len, pp.x * (1.0 - pp.y), cL, fL, gL, hL, kL);
	easuSet(dir, len, (1.0 - pp.x) * pp.y, fL, iL, jL, kL, nL);
	easuSet(dir, len, pp.x * pp.y, gL, jL, kL, lL, oL);
	vec2 dir2 = dir * dir;
	float dirR = dir2.x + dir2.y;
	bool zro = dirR < (1.0 / 32768.0);
	dirR = inversesqrt(max(dirR, 1.0 / 32768.0));
	dirR = zro ? 1.0 : dirR;
	dir.x = zro ? 1.0 : dir.x;
	dir *= dirR;
	len *= 0.5;
	len *= len;
	float stretch = dot(dir, dir) / max(abs(dir.x), abs(dir.y));
	vec2 len2 = vec2(1.0 + (stretch - 1.0) * len, 1.0 - 0.5 * len);
	float lob = 0.5 + ((1.0 / 4.0 - 0.04) - 0.5) * len;
	float clp = 1.0 / lob;
	vec3 min4 = min(min(f, h), min(j, k));
	vec3 max4 = max(max(f, h), max(j, k));
	vec3 aC = vec3(0.0);
	float aW = 0.0;
	easuTap(aC, aW, vec2(0.0, -1.0) - pp, dir, len2, lob, clp, b);
	easuTap(aC, aW, vec2(1.0, -1.0) - pp, dir, len2, lob, clp, c);
	easuTap(aC, aW, vec2(-1.0, 1.0) - pp, dir, len2, lob, clp, i);
	easuTap(aC, aW, vec2(0.0, 1.0) - pp, dir, len2, lob, clp, j);
	easuTap(aC, aW, vec2(0.0, 0.0) - pp, dir, len2, lob, clp, f);
	easuTap(aC, aW, vec2(-1.0, 0.0) - pp, dir, len2, lob, clp, e);
	easuTap(aC, aW, vec2(1.0, 1.0) - pp, dir, len2, lob, clp, k);
	easuTap(aC, aW, vec2(2.0, 1.0) - pp, dir, len2, lob, clp, l);
	easuTap(aC, aW, vec2(2.0, 0.0) - pp, dir, len2, lob, clp, h);
	easuTap(aC, aW, vec2(1.0, 0.0) - pp, dir, len2, lob, clp, g);
	easuTap(aC, aW, vec2(1.0, 2.0) - pp, dir, len2, lob, clp, o);
	easuTap(aC, aW, vec2(0.0, 2.0) - pp, dir, len2, lob, clp, n);
	gl_FragColor = vec4(clamp(aC / max(aW, 1.0 / 32768.0), min4, max4), 1.0);
}
`;

			const RCAS_FRAG = String.raw`
precision highp float;
// AMD FidelityFX FSR1 RCAS (contrast-adaptive sharpening), GLSL ES 1.00 port.
// Copyright (c) 2021 Advanced Micro Devices, Inc. MIT licensed.
uniform sampler2D uTex;
uniform vec2 uSrcSize;
uniform float uSharp;
varying vec2 vUv;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main() {
	vec2 px = 1.0 / uSrcSize;
	vec3 b = texture2D(uTex, vUv + vec2(0.0, -px.y)).rgb;
	vec3 d = texture2D(uTex, vUv + vec2(-px.x, 0.0)).rgb;
	vec3 e = texture2D(uTex, vUv).rgb;
	vec3 f = texture2D(uTex, vUv + vec2(px.x, 0.0)).rgb;
	vec3 h = texture2D(uTex, vUv + vec2(0.0, px.y)).rgb;
	float bL = luma(b), dL = luma(d), eL = luma(e), fL = luma(f), hL = luma(h);
	vec3 mn4 = min(min(b, d), min(f, h));
	vec3 mx4 = max(max(b, d), max(f, h));
	vec3 hitMin = min(mn4, e) / max(4.0 * mx4, vec3(1.0 / 32768.0));
	vec3 denom = min(4.0 * mn4 - 4.0, vec3(-1.0 / 32768.0));
	vec3 hitMax = (vec3(1.0) - max(mx4, e)) / denom;
	vec3 lobe3 = max(-hitMin, hitMax);
	float lobe = max(-(0.25 - 1.0 / 16.0), min(max(max(lobe3.r, lobe3.g), lobe3.b), 0.0)) * uSharp;
	float rcpL = 1.0 / (4.0 * lobe + 1.0);
	gl_FragColor = vec4((lobe * (b + d + h + f) + e) * rcpL, 1.0);
}
`;

			const TAAU_FRAG = String.raw`
precision mediump float;
uniform sampler2D uTex;
uniform sampler2D uHist;
uniform vec2 uSrcSize;
uniform vec2 uOutSize;
uniform float uBlend;
varying vec2 vUv;
void main() {
	vec2 px = 1.0 / uOutSize;
	vec3 c = texture2D(uTex, vUv).rgb;
	vec3 h = texture2D(uHist, vUv).rgb;
	vec3 mn = c;
	vec3 mx = c;
	for (int j = -1; j <= 1; j++) {
		for (int i = -1; i <= 1; i++) {
			vec3 n = texture2D(uTex, vUv + vec2(float(i), float(j)) * px).rgb;
			mn = min(mn, n);
			mx = max(mx, n);
		}
	}
	h = clamp(h, mn, mx);
	gl_FragColor = vec4(mix(h, c, uBlend), 1.0);
}
`;

			const COPY_FRAG = String.raw`
precision mediump float;
uniform sampler2D uTex;
varying vec2 vUv;
void main() { gl_FragColor = vec4(texture2D(uTex, vUv).rgb, 1.0); }
`;

			function program(frag) {
				try {
					const p = gl.createProgram();
					gl.attachShader(p, compileShader(gl, gl.VERTEX_SHADER, POST_VERT));
					gl.attachShader(p, compileShader(gl, gl.FRAGMENT_SHADER, frag));
					gl.linkProgram(p);
					if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
						console.warn("[liquid-glass] upscaler link:", gl.getProgramInfoLog(p));
						gl.deleteProgram(p);
						return null;
					}
					return { p, aPos: gl.getAttribLocation(p, "aPos") };
				} catch (error) {
					console.warn("[liquid-glass] upscaler compile:", error);
					return null;
				}
			}

			const spatial = program(SPATIAL_FRAG);
			const easu = program(EASU_FRAG);
			const rcas = program(RCAS_FRAG);
			const taau = program(TAAU_FRAG);
			const copy = program(COPY_FRAG);
			const uniforms = {};
			const loc = (entry, name) => (entry ? gl.getUniformLocation(entry.p, name) : null);
			if (spatial) {
				uniforms.spatial = {
					tex: loc(spatial, "uTex"), src: loc(spatial, "uSrcSize"), out: loc(spatial, "uOutSize"), mode: loc(spatial, "uMode")
				};
			}
			if (easu) uniforms.easu = { tex: loc(easu, "uTex"), src: loc(easu, "uSrcSize") };
			if (rcas) uniforms.rcas = { tex: loc(rcas, "uTex"), src: loc(rcas, "uSrcSize"), sharp: loc(rcas, "uSharp") };
			if (taau) uniforms.taau = { tex: loc(taau, "uTex"), hist: loc(taau, "uHist"), src: loc(taau, "uSrcSize"), out: loc(taau, "uOutSize"), blend: loc(taau, "uBlend") };
			if (copy) uniforms.copy = { tex: loc(copy, "uTex") };

			let temp = null;
			let histA = null;
			let histB = null;
			let histValid = false;
			// Live wallpapers invalidate history every frame: a 0.16 blend leaves
			// 84% of the previous video frame on screen (visible ghosting/judder).
			// The caller flips this whenever a video/animation source attaches.
			let liveMotion = false;
			let outWidth = 0;
			let outHeight = 0;
			let options = { mode: "off" };
			let frames = 0;
			let lastMode = "off";

			function free(target) {
				if (!target) return null;
				gl.deleteFramebuffer(target.fbo);
				gl.deleteTexture(target.tex);
				return null;
			}

			function target(current, width, height) {
				if (current && current.width === width && current.height === height) return current;
				if (current) {
					gl.deleteFramebuffer(current.fbo);
					gl.deleteTexture(current.tex);
				}
				const tex = gl.createTexture();
				gl.bindTexture(gl.TEXTURE_2D, tex);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
				const fbo = gl.createFramebuffer();
				gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
				gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
				gl.bindFramebuffer(gl.FRAMEBUFFER, null);
				return { tex, fbo, width, height };
			}

			function use(entry) {
				gl.useProgram(entry.p);
				gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
				if (entry.aPos >= 0) {
					gl.enableVertexAttribArray(entry.aPos);
					gl.vertexAttribPointer(entry.aPos, 2, gl.FLOAT, false, 0, 0);
				}
			}

			function draw(entry, targetFbo, width, height) {
				gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo);
				gl.viewport(0, 0, width, height);
				use(entry);
				gl.drawArrays(gl.TRIANGLES, 0, 3);
			}

			function resetHistory() {
				histValid = false;
				histA = free(histA);
				histB = free(histB);
			}

			function setOptions(next) {
				if (!next || typeof next !== "object") return;
				if (typeof next.mode === "string") options.mode = next.mode;
			}

			/** Live video must not accumulate temporal history; see liveMotion. */
			function setLiveMotion(value) {
				const next = Boolean(value);
				if (next === liveMotion) return;
				liveMotion = next;
				resetHistory();
			}

			/** Reset when the output size changes: stale history is a smear. */
			function prepare(width, height) {
				if (width === outWidth && height === outHeight) return;
				outWidth = width;
				outHeight = height;
				temp = free(temp);
				histA = free(histA);
				histB = free(histB);
				histValid = false;
			}

			/**
			 * Draw one scene texture to the default framebuffer.
			 * scene: { tex, width, height }; outW/outH: canvas backing size.
			 */
			function render(scene, outW, outH) {
				if (!scene || !scene.tex || !outW || !outH) return false;
				prepare(outW, outH);
				const mode = options.mode || "off";
				lastMode = mode;
				gl.disable(gl.BLEND);
				gl.disable(gl.DEPTH_TEST);
				if (mode === "off" || mode === "bilinear") {
					if (!spatial) return false;
					use(spatial);
					gl.bindFramebuffer(gl.FRAMEBUFFER, null);
					gl.viewport(0, 0, outW, outH);
					gl.activeTexture(gl.TEXTURE0);
					gl.bindTexture(gl.TEXTURE_2D, scene.tex);
					gl.uniform1i(uniforms.spatial.tex, 0);
					gl.uniform2f(uniforms.spatial.src, scene.width, scene.height);
					gl.uniform2f(uniforms.spatial.out, outW, outH);
					gl.uniform1i(uniforms.spatial.mode, mode === "off" ? 0 : 0);
					gl.drawArrays(gl.TRIANGLES, 0, 3);
				} else if (mode === "fsr1") {
					if (!easu || !rcas) return false;
					temp = target(temp, outW, outH);
					use(easu);
					gl.bindFramebuffer(gl.FRAMEBUFFER, temp.fbo);
					gl.viewport(0, 0, outW, outH);
					gl.activeTexture(gl.TEXTURE0);
					gl.bindTexture(gl.TEXTURE_2D, scene.tex);
					gl.uniform1i(uniforms.easu.tex, 0);
					gl.uniform2f(uniforms.easu.src, scene.width, scene.height);
					gl.drawArrays(gl.TRIANGLES, 0, 3);
					use(rcas);
					gl.bindFramebuffer(gl.FRAMEBUFFER, null);
					gl.viewport(0, 0, outW, outH);
					gl.activeTexture(gl.TEXTURE0);
					gl.bindTexture(gl.TEXTURE_2D, temp.tex);
					gl.uniform1i(uniforms.rcas.tex, 0);
					gl.uniform2f(uniforms.rcas.src, outW, outH);
					gl.uniform1f(uniforms.rcas.sharp, 0.8);
					gl.drawArrays(gl.TRIANGLES, 0, 3);
				} else if (mode === "taau" && liveMotion) {
					// A moving video has no coherent sub-pixel history. Temporal
					// accumulation would blend 84% of the previous frame in, which reads
					// as a permanent smear and makes every cut look like a hitch. Pay for
					// one bilinear tap on motion instead of twelve temporal taps plus a
					// copy; the glass hides the difference anyway.
					if (!spatial) return false;
					use(spatial);
					gl.bindFramebuffer(gl.FRAMEBUFFER, null);
					gl.viewport(0, 0, outW, outH);
					gl.activeTexture(gl.TEXTURE0);
					gl.bindTexture(gl.TEXTURE_2D, scene.tex);
					gl.uniform1i(uniforms.spatial.tex, 0);
					gl.uniform2f(uniforms.spatial.src, scene.width, scene.height);
					gl.uniform2f(uniforms.spatial.out, outW, outH);
					gl.uniform1i(uniforms.spatial.mode, 0);
					gl.drawArrays(gl.TRIANGLES, 0, 3);
				} else if (mode === "taau") {
					if (!taau || !spatial || !copy) return false;
					if (!histA) histA = target(histA, outW, outH);
					if (!histB) histB = target(histB, outW, outH);
					if (!histValid) {
						use(spatial);
						gl.bindFramebuffer(gl.FRAMEBUFFER, histA.fbo);
						gl.viewport(0, 0, outW, outH);
						gl.activeTexture(gl.TEXTURE0);
						gl.bindTexture(gl.TEXTURE_2D, scene.tex);
						gl.uniform1i(uniforms.spatial.tex, 0);
						gl.uniform2f(uniforms.spatial.src, scene.width, scene.height);
						gl.uniform2f(uniforms.spatial.out, outW, outH);
						gl.uniform1i(uniforms.spatial.mode, 0);
						gl.drawArrays(gl.TRIANGLES, 0, 3);
						histValid = true;
					} else {
						use(taau);
						gl.bindFramebuffer(gl.FRAMEBUFFER, histB.fbo);
						gl.viewport(0, 0, outW, outH);
						gl.activeTexture(gl.TEXTURE0);
						gl.bindTexture(gl.TEXTURE_2D, scene.tex);
						gl.activeTexture(gl.TEXTURE1);
						gl.bindTexture(gl.TEXTURE_2D, histA.tex);
						gl.uniform1i(uniforms.taau.tex, 0);
						gl.uniform1i(uniforms.taau.hist, 1);
						gl.uniform2f(uniforms.taau.src, scene.width, scene.height);
						gl.uniform2f(uniforms.taau.out, outW, outH);
						gl.uniform1f(uniforms.taau.blend, 0.16);
						gl.drawArrays(gl.TRIANGLES, 0, 3);
						const swap = histA;
						histA = histB;
						histB = swap;
					}
					// Present the history buffer. A separate copy avoids relying on
					// implicit feedback loops between the FBO and the canvas.
					use(copy);
					gl.bindFramebuffer(gl.FRAMEBUFFER, null);
					gl.viewport(0, 0, outW, outH);
					gl.activeTexture(gl.TEXTURE0);
					gl.bindTexture(gl.TEXTURE_2D, histA.tex);
					gl.uniform1i(uniforms.copy.tex, 0);
					gl.drawArrays(gl.TRIANGLES, 0, 3);
				} else {
					if (!spatial) return false;
					const modeMap = { bicubic: 1, lanczos: 2, checker: 5, neural: 6 };
					const modeId = modeMap[mode] ?? 0;
					use(spatial);
					gl.bindFramebuffer(gl.FRAMEBUFFER, null);
					gl.viewport(0, 0, outW, outH);
					gl.activeTexture(gl.TEXTURE0);
					gl.bindTexture(gl.TEXTURE_2D, scene.tex);
					gl.uniform1i(uniforms.spatial.tex, 0);
					gl.uniform2f(uniforms.spatial.src, scene.width, scene.height);
					gl.uniform2f(uniforms.spatial.out, outW, outH);
					gl.uniform1i(uniforms.spatial.mode, modeId);
					gl.drawArrays(gl.TRIANGLES, 0, 3);
				}
				gl.bindFramebuffer(gl.FRAMEBUFFER, null);
				frames += 1;
				return true;
			}

			function dispose() {
				temp = free(temp);
				histA = free(histA);
				histB = free(histB);
				for (const entry of [spatial, easu, rcas, taau, copy]) {
					if (entry) gl.deleteProgram(entry.p);
				}
				gl.deleteBuffer(buffer);
			}

			return {
				setOptions,
				setLiveMotion,
				render,
				resetHistory,
				dispose,
				stats() {
					return { mode: lastMode, frames, out: [outWidth, outHeight], history: histValid };
				}
			};
		}
