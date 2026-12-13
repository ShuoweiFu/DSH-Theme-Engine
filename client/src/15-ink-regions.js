/*
 * Region ink.
 *
 * The pane has one global ink pair, chosen once for the whole window. That is
 * wrong the moment the wallpaper is light on the left and dark on the right:
 * one half of every label disappears. This pass samples the remembered
 * wallpaper bitmap under each text-bearing region, composites that region's own
 * translucent fill (the card, the button chip) over the sample, and stamps
 * data-lg-ink-local="dark|light" on it. The label tokens cascade from that node,
 * so the region flips as a block while its neighbour over the other half keeps
 * the other pair.
 *
 * It never paints a background and never adds a halo: the sampled wall is still
 * the wall. Only the ink changes.
 */
const LOCAL_INK_SELECTOR = [
	".lg-page-heading",
	".lg-page-actions",
	".lg-branch-tab",
	".lg-page-body > div > .lg-group-hint",
	".lg-group",
	".lg-ws-head",
	".lg-ws-cat",
	".lg-ws-library",
	".lg-ws-detail",
	"main"
].join(",");

/** Parse the resolved background-color a computed style reports. */
function parseInkColor(value) {
	const text = String(value || "").trim().toLowerCase();
	if (!text || text === "transparent") return null;
	const clamp01 = (n) => Math.min(1, Math.max(0, n));
	const channel = (part) => {
		const n = parseFloat(part);
		if (!Number.isFinite(n)) return NaN;
		return Math.min(255, Math.max(0, part.trim().endsWith("%") ? n * 2.55 : n));
	};
	const alpha = (part) => {
		if (part === undefined) return 1;
		const n = parseFloat(part);
		if (!Number.isFinite(n)) return NaN;
		return clamp01(part.trim().endsWith("%") ? n / 100 : n);
	};
	let match = text.match(/^rgba?\(([^)]+)\)$/);
	if (match) {
		const parts = match[1].split(/[\s,\/]+/).filter(Boolean);
		if (parts.length < 3) return null;
		const r = channel(parts[0]);
		const g = channel(parts[1]);
		const b = channel(parts[2]);
		const a = alpha(parts[3]);
		if (![r, g, b, a].every(Number.isFinite)) return null;
		return { r, g, b, a };
	}
	// Chromium resolves color-mix() on a computed background to
	// color(srgb r g b / a) with 0…1 channels.
	match = text.match(/^color\(srgb\s+([^)]+)\)$/);
	if (match) {
		const parts = match[1].split(/[\s\/]+/).filter(Boolean);
		if (parts.length < 3) return null;
		const r = parseFloat(parts[0]) * 255;
		const g = parseFloat(parts[1]) * 255;
		const b = parseFloat(parts[2]) * 255;
		const a = alpha(parts[3]);
		if (![r, g, b, a].every(Number.isFinite)) return null;
		return { r, g, b, a };
	}
	return null;
}

function localInkFromRect(rect) {
	const pixels = liveInkMapPixels;
	if (!pixels || !pixels.data || !rect) return null;
	const vw = window.innerWidth || 0;
	const vh = window.innerHeight || 0;
	if (!vw || !vh) return null;
	const width = pixels.width;
	const height = pixels.height;
	const x0 = Math.max(0, Math.min(width - 1, Math.floor((rect.left / vw) * width)));
	const y0 = Math.max(0, Math.min(height - 1, Math.floor((rect.top / vh) * height)));
	const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil((rect.right / vw) * width)));
	const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil((rect.bottom / vh) * height)));
	const data = pixels.data;
	// A full-width row can cover thousands of map pixels; cap the loop so this
	// stays a cheap 6 Hz task even with ten regions.
	const area = (x1 - x0) * (y1 - y0);
	const step = Math.max(1, Math.floor(Math.sqrt(area / 4096)));
	let r = 0;
	let g = 0;
	let b = 0;
	let n = 0;
	for (let y = y0; y < y1; y += step) {
		for (let x = x0; x < x1; x += step) {
			const i = (y * width + x) * 4;
			r += data[i];
			g += data[i + 1];
			b += data[i + 2];
			n += 1;
		}
	}
	if (!n) return null;
	return [r / n, g / n, b / n];
}

function effectiveRegionRgb(el, sampled) {
	// Collect the chain first: the outermost fill is the floor, each inner layer
	// is composited over it, and the element's own chip is last.
	const layers = [];
	for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
		try {
			const color = parseInkColor(getComputedStyle(node).backgroundColor);
			if (color && color.a > 0.002) layers.push(color);
		} catch {
			// A detached node during a React commit: keep the layers we have.
		}
		if (node === document.body) break;
	}
	let rgb = sampled;
	for (let i = layers.length - 1; i >= 0; i -= 1) {
		const layer = layers[i];
		rgb = [
			layer.r * layer.a + rgb[0] * (1 - layer.a),
			layer.g * layer.a + rgb[1] * (1 - layer.a),
			layer.b * layer.a + rgb[2] * (1 - layer.a)
		];
	}
	return rgb;
}

/*
 * A single sample is not a decision. A moving wallpaper crosses the mid-grey
 * point twice per cycle, and the old "whichever side wins now" rule followed it
 * every 120 ms: the text strobed between black and white at roughly 8 Hz. Keep
 * a per-region vote instead. The challenger must win clearly, repeatedly, and
 * not sooner than the cooldown after the previous flip; until then the region
 * keeps the ink it already has.
 */
const LOCAL_INK_CONFIRM = 6;
const LOCAL_INK_HOLD_MS = 3000;
const LOCAL_INK_MARGIN = 1.35;
const localInkStates = new WeakMap();
// A still wallpaper cannot change its pixels, so any later flip can only be
// sampling noise. Freeze the first complete decision; new nodes still get an
// initial decision when they appear, but an existing label never re-votes.
let localInkStatic = false;
let localInkStaticPending = false;

function setLocalInkStatic(next, force = false) {
	const value = !!next;
	if (value === localInkStatic && !force) return;
	localInkStatic = value;
	localInkStaticPending = value;
	scheduleLocalInk();
}

function stabilizeLocalInk(el, darkRatio, lightRatio, now) {
	const current = el.dataset.lgInkLocal || "";
	let state = localInkStates.get(el);
	if (!state || (state.stable && current && state.stable !== current)) {
		state = { stable: current, candidate: "", count: 0, lastSwitch: now };
		localInkStates.set(el, state);
	}
	// First decision for this node: there is nothing to protect yet.
	if (!current) {
		const picked = darkRatio >= lightRatio ? "dark" : "light";
		state.stable = picked;
		state.candidate = "";
		state.count = 0;
		state.lastSwitch = now;
		return picked;
	}
	state.stable = current;
	// Keep the current side unless the other one is genuinely better. Clearing
	// AA is the strongest reason to move; otherwise demand a wide margin so a
	// wallpaper sitting on the threshold cannot keep nominating a challenger.
	const currentRatio = current === "dark" ? darkRatio : lightRatio;
	const challenger = current === "dark" ? "light" : "dark";
	const challengerRatio = current === "dark" ? lightRatio : darkRatio;
	const clearlyBetter =
		challengerRatio >= 4.5 && currentRatio < 4.5
			? challengerRatio > currentRatio + 0.35
			: challengerRatio > currentRatio * LOCAL_INK_MARGIN + 0.1;
	if (!clearlyBetter || now - state.lastSwitch < LOCAL_INK_HOLD_MS) {
		state.candidate = "";
		state.count = 0;
		return current;
	}
	if (state.candidate === challenger) state.count += 1;
	else {
		state.candidate = challenger;
		state.count = 1;
	}
	if (state.count < LOCAL_INK_CONFIRM) return current;
	state.stable = challenger;
	state.candidate = "";
	state.count = 0;
	state.lastSwitch = now;
	return challenger;
}

function regionInk(el) {
	const rect = el.getBoundingClientRect();
	if (rect.width < 6 || rect.height < 6) return "";
	if (rect.bottom <= 0 || rect.top >= (window.innerHeight || 0)) return "";
	const sampled = localInkFromRect(rect);
	if (!sampled) return "";
	const [r, g, b] = effectiveRegionRgb(el, sampled);
	const under = relativeLum(r, g, b);
	const darkInk = relativeLum(12, 14, 20);
	const lightInk = relativeLum(246, 248, 252);
	const contrast = (a, c) => (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05);
	return stabilizeLocalInk(el, contrast(under, darkInk), contrast(under, lightInk), performance.now());
}

let localInkTimer = 0;
let localInkStarted = false;
let localInkObserver = null;
let localInkAbort = null;

function applyLocalInk() {
	if (document.documentElement.dataset.lgEnabled !== "on") return;
	let nodes;
	try {
		nodes = document.querySelectorAll(LOCAL_INK_SELECTOR);
	} catch {
		return;
	}
	for (const el of nodes) {
		// Frozen: keep the ink a node already has. The one pass that enters
		// static mode is allowed through so live-mode values can settle.
		if (localInkStatic && !localInkStaticPending && el.dataset.lgInkLocal) continue;
		const ink = regionInk(el);
		if (!ink) continue;
		if (el.dataset.lgInkLocal !== ink) el.dataset.lgInkLocal = ink;
	}
	if (localInkStatic) localInkStaticPending = false;
}

function scheduleLocalInk() {
	if (localInkTimer) return;
	localInkTimer = window.setTimeout(() => {
		localInkTimer = 0;
		applyLocalInk();
	}, 120);
}

function startLocalInk() {
	if (localInkStarted) return;
	localInkStarted = true;
	localInkAbort = new AbortController();
	const { signal } = localInkAbort;
	window.addEventListener("resize", scheduleLocalInk, { passive: true, signal });
	window.addEventListener("scroll", scheduleLocalInk, { passive: true, capture: true, signal });
	localInkObserver = new MutationObserver(scheduleLocalInk);
	localInkObserver.observe(document.documentElement, {
		subtree: true,
		childList: true,
		attributes: true,
		attributeFilter: ["class", "style", "data-on", "data-lg-ink"]
	});
	scheduleLocalInk();
}

function stopLocalInk() {
	if (!localInkStarted) return;
	localInkStarted = false;
	localInkAbort?.abort();
	localInkAbort = null;
	localInkObserver?.disconnect();
	localInkObserver = null;
	if (localInkTimer) {
		clearTimeout(localInkTimer);
		localInkTimer = 0;
	}
	document.querySelectorAll("[data-lg-ink-local]").forEach((el) => el.removeAttribute("data-lg-ink-local"));
}

function syncLocalInkGate() {
	if (document.documentElement.dataset.lgEnabled === "on") startLocalInk();
	else stopLocalInk();
}

if (typeof document !== "undefined" && document.documentElement) {
	const gate = new MutationObserver(syncLocalInkGate);
	gate.observe(document.documentElement, { attributes: true, attributeFilter: ["data-lg-enabled"] });
	syncLocalInkGate();
}
