import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const upscaler = readFileSync(new URL("client/src/10a-upscale.js", root), "utf8");
const locale = readFileSync(new URL("client/src/02-locale.js", root), "utf8");
const settings = readFileSync(new URL("client/src/03-settings.js", root), "utf8");
const webgl = readFileSync(new URL("client/src/10-webgl.js", root), "utf8");
const apply = readFileSync(new URL("client/src/12-apply.js", root), "utf8");
const we = readFileSync(new URL("client/src/13-we.js", root), "utf8");

test("SSAA resolve averages a full 2x2/4x4 block", () => {
	assert.match(upscaler, /vec3 boxDown\(vec2 uv\)/);
	assert.match(upscaler, /for \(int y = 0; y < 4; y\+\+\)/);
	assert.match(upscaler, /for \(int x = 0; x < 4; x\+\+\)/);
	assert.match(upscaler, /return acc \* 0\.0625;/);
	assert.match(upscaler, /gl_FragColor = vec4\(boxDown\(uv\), 1\.0\)/);
});

test("FSR1 is the 12-tap EASU + RCAS port", () => {
	assert.match(upscaler, /AMD FidelityFX FSR1 EASU, 12-tap/);
	assert.match(upscaler, /AMD FidelityFX FSR1 RCAS/);
	assert.equal((upscaler.match(/easuTap\(aC, aW/g) || []).length, 12);
	assert.match(locale, /upscaleFsr1: "FSR1（EASU 12-tap \+ RCAS）"/);
	assert.doesNotMatch(locale, /FSR-style（边缘自适应）/);
});

test("anti-aliasing is labelled SSAA, not hardware MSAA", () => {
	assert.match(locale, /msaa: "抗锯齿（SSAA）"/);
	assert.match(locale, /msaa4: "4x4 SSAA（16MP 封顶）"/);
	assert.match(locale, /WebGL1 没有硬件 MSAA/);
	assert.doesNotMatch(locale, /msaa: "MSAA \/ SSAA"/);
});

test("upscaling and MSAA/SSAA stay mutually exclusive", () => {
	// Settings normalization, renderer API, and both UI entry points.
	assert.match(settings, /if \(upscaleMode !== "off" && msaa > 1\) msaa = 1;/);
	assert.match(webgl, /if \(nextMode !== "off" && nextMsaa > 1\) \{\s*if \(wantsMode\) nextMsaa = 1;/);
	assert.match(apply, /setSettings\(mode === "off" \? \{ upscale: mode \} : \{ upscale: mode, msaa: 1 \}\)/);
	assert.match(apply, /setSettings\(msaa > 1 \? \{ msaa, upscale: "off" \} : \{ msaa \}\)/);
	assert.match(we, /setSettings\(mode === "off" \? \{ upscale: mode \} : \{ upscale: mode, msaa: 1 \}\)/);
	assert.match(we, /setSettings\(msaa > 1 \? \{ msaa, upscale: "off" \} : \{ msaa \}\)/);
	// The renderer must not multiply scale by the AA factor any more.
	assert.doesNotMatch(webgl, /\(upscale\.scale \|\| 1\) \* \(upscale\.msaa \|\| 1\)/);
});

test("WE scenes compose at native output without a second upscale pass", () => {
	// The WWGL scene is already rasterized on a stage capped at a 1600x900
	// pixel budget. The glass layer must not run its own upscaler/SSAA over it,
	// and both panels must say so instead of offering controls that do nothing.
	assert.match(apply, /engineActive\s*\?\s*\{\s*mode: "off", scale: 1, msaa: 1\s*\}/);
	assert.match(apply, /\[value\.upscale, value\.upscaleScale, value\.msaa, engineActive\]/);
	const sceneNative =
		/const sceneNative =\s*value\.enabled && value\.wallpaper && value\.module !== "elysia" && value\.source === "we" && value\.weEngine === true && Boolean\(value\.weId\);/;
	assert.match(apply, sceneNative);
	assert.match(we, sceneNative);
	assert.equal((apply.match(/disabled: sceneNative/g) || []).length, 3);
	assert.equal((we.match(/disabled: sceneNative/g) || []).length, 3);
	assert.match(apply, /t\("upscaleSceneNative"\)/);
	assert.match(we, /t\("upscaleSceneNative"\)/);
});

test("live motion caps the post-process surface and drops stale temporal history", () => {
	// A live frame makes the compositor re-blur every backdrop-filter. FSR and
	// that compositor work must run at a capped 1x/1.4 MP surface, not the static
	// 1.5x DPR canvas. TAAU also has no coherent history on moving video, so the
	// live path falls back to one bilinear tap instead of blending 84% of the
	// previous frame.
	assert.match(webgl, /LIVE_UPSCALE_DPR = 1/);
	assert.match(webgl, /LIVE_UPSCALE_PIXELS = 1400000/);
	assert.match(webgl, /const liveUpscale = upscale\.mode !== "off" && Boolean\(liveSource\)/);
	assert.match(webgl, /upscaler\.setLiveMotion\?\.\(Boolean\(liveSource\)\)/);
	assert.match(upscaler, /let liveMotion = false/);
	assert.match(upscaler, /function setLiveMotion\(value\)/);
	assert.match(upscaler, /mode === "taau" && liveMotion/);
	assert.match(webgl, /setInterval\(sampleLiveInk, 500\)/);
});

test("one background renderer and one post-process pass", () => {
	// The glass/wallpaper switch is a shader-parameter toggle, not a second
	// canvas: exactly one WebGL/WebGPU renderer exists, and the upscaler is
	// invoked once per frame.
	assert.equal((apply.match(/createLiquidCanvas\(/g) || []).length, 1);
	assert.equal((apply.match(/createWebGpuCanvas\(/g) || []).length, 1);
	assert.equal((webgl.match(/upscaler\.render\(/g) || []).length, 1);
	assert.match(apply, /const off = value\.module === "wallpaper" && value\.weGlass === false;/);
});
