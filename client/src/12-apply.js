		function apply(ctx) {
			// One-time cleanup of the stale marker a diagnostic build left behind.
			try {
				if (document.title.startsWith("LG-BUILD-")) document.title = "AI助手身份与版本询问 — DeepSeek Harness";
			} catch {
				/* the title is cosmetic */
			}
			if (typeof window !== "undefined") {
				window.addEventListener("error", (event) => {
					reportClientError(`window: ${String(event?.message ?? "error")} @ ${event?.filename ?? "?"}:${event?.lineno ?? 0}`);
				});
				window.addEventListener("unhandledrejection", (event) => {
					reportClientError(`promise: ${String(event?.reason?.stack ?? event?.reason ?? "rejection")}`);
				});
			}

			// Follow the DSH locale preference, not the browser's language list.
			const locale = (() => {
				try {
					return ctx.get("locale") ?? null;
				} catch {
					return null;
				}
			})();
			// Bind the method: the locale service implements subscribe with `this`,
			// so a detached reference throws instead of subscribing.
			const subscribeLocale = locale?.subscribe ? (listener) => locale.subscribe(listener) : () => () => {};
			const snapshotLocale = locale?.getSnapshot
				? () => locale.getSnapshot().active
				: () => String(navigator.language || "en");
			let activeLang = snapshotLocale();

			const useLang = () => {
				const lang = useSyncExternalStore(subscribeLocale, snapshotLocale, snapshotLocale);
				activeLang = lang;
				return lang;
			};

			const t = (key) => makeTranslate(activeLang)(key);

			let settings = readSettings();
			const settingsListeners = new Set();
			const getSettings = () => settings;
			const setSettings = (patch) => {
				const prev = settings;
				// Each module keeps its own appearance copy; clone before editing so a
				// rejected normalize can never leave two modules sharing a bucket.
				const moduleValues = {};
				for (const moduleId of MODULE_IDS) {
					const bucket = prev.moduleValues[moduleId];
					moduleValues[moduleId] = { ...bucket, modeValues: { ...bucket.modeValues } };
				}
				const current = moduleValues[prev.module];
				// The top-level keys are the render truth: write them back first.
				current.blur = prev.blur;
				current.saturation = prev.saturation;
				current.flow = prev.flow;
				current.colorMode = prev.colorMode;
				current.customColor = prev.customColor;
				current.autoInvert = prev.autoInvert;
				current.ink = prev.ink;
				current.modeValues = { ...prev.modeValues };
				// 1) A patch touching an appearance slider lands in the active module
				//    (and, for per-mode keys, in the active colour bucket).
				const touchedModes = MODE_KEYS.filter((key) => key in patch);
				if (touchedModes.length) {
					const bucket = { ...current.modeValues[prev.colorMode] };
					for (const key of touchedModes) bucket[key] = patch[key];
					current.modeValues[prev.colorMode] = bucket;
				}
				for (const key of APPEARANCE_SCALARS) {
					if (key in patch && !MODE_KEYS.includes(key)) current[key] = patch[key];
				}
				const next = { ...patch };
				// 2) Colour-mode switch inside a module: load that module's bucket.
				if (patch.colorMode && patch.colorMode !== prev.colorMode) {
					const target = current.modeValues[patch.colorMode] || DEFAULT_SETTINGS.modeValues[patch.colorMode];
					for (const key of MODE_KEYS) if (!(key in patch)) next[key] = target[key];
					current.colorMode = patch.colorMode;
				}
				// 3) Module switch: save the current copy, then load the target copy;
				//    keys explicitly present in the patch still win.
				const module = patch.module && MODULE_IDS.includes(patch.module) ? patch.module : prev.module;
				if (module !== prev.module) {
					const target = moduleValues[module];
					for (const key of APPEARANCE_SCALARS) if (!(key in patch)) next[key] = target[key];
					for (const key of MODE_KEYS) if (!(key in patch)) next[key] = target.modeValues[target.colorMode][key];
					if (!("source" in patch)) {
						next.source = module === "wallpaper" ? "we" : module === "glass" ? "desktop" : prev.source;
					}
				}
				settings = normalize({ ...prev, ...next, module, moduleValues });
				persistSettings(settings);
				for (const listener of settingsListeners) listener();
			};
						const subscribeSettings = (listener) => {
				settingsListeners.add(listener);
				return () => settingsListeners.delete(listener);
			};
			const useSettings = () => useSyncExternalStore(subscribeSettings, getSettings, getSettings);

			// ---- Intelligent-mode colour bridge --------------------------------
			// The sampler lives in GlassLayer, but the appearance panel also needs the
			// sampled colour (swatch + resample button), so the value sits in a tiny
			// external store that both sides subscribe to.
			let intelColor = "";
			let intelToken = 0;
			const intelListeners = new Set();
			const intelNotify = () => {
				for (const listener of intelListeners) listener();
			};
			const intelSubscribe = (listener) => {
				intelListeners.add(listener);
				return () => intelListeners.delete(listener);
			};
			const intelSnapshotColor = () => intelColor;
			const intelSnapshotToken = () => intelToken;
			const intelSetColor = (next) => {
				if (next === intelColor) return;
				intelColor = next;
				intelNotify();
			};
			const intelResample = () => {
				intelToken += 1;
				intelNotify();
			};
			const useIntelColor = () => useSyncExternalStore(intelSubscribe, intelSnapshotColor, intelSnapshotColor);
			const useIntelToken = () => useSyncExternalStore(intelSubscribe, intelSnapshotToken, intelSnapshotToken);

			// ---- Hardware adaptive presets --------------------------------------
			// The probe runs once per page load and only reads a renderer string; the
			// tier decides the startup profile and the ceiling the guard enforces.
			const hw = probeHardware();
			const tierPreset = PRESET_OF_TIER[hw.tier] ?? "igpu";
			const hasStoredSettings = (() => {
				try {
					return localStorage.getItem(STORAGE_KEY) !== null;
				} catch {
					return false;
				}
			})();
			let startupNotice = "";
			/** Apply a profile. `auto` resolves to whatever the detected tier maps to. */
			const applyPreset = (id) => {
				const chosen = !id || id === "auto" ? tierPreset : PRESETS[id] ? id : tierPreset;
				setSettings({ ...PRESETS[chosen], preset: !id || id === "auto" ? "auto" : chosen });
				return chosen;
			};
			/** Roll back to the protective profile for this machine. */
			const applySafePreset = () => {
				setSettings({ ...PRESETS[tierPreset], preset: tierPreset });
				return tierPreset;
			};
			if (!hasStoredSettings) {
				// First run: never start at full tilt on an unknown machine.
				const chosen = applyPreset("auto");
				startupNotice = chosen === "beast" ? "beastNotice" : chosen === "balanced" ? "balancedNotice" : "igpuNotice";
			}
			reportClientError(
				`hw: tier=${hw.tier} preset=${settings.preset} gpu="${hw.renderer || "unknown"}" webgpu=${hw.webgpu} firstRun=${!hasStoredSettings}`,
				true
			);

			let wallpaper = { status: "idle", url: "", kind: "image", name: "", mtime: 0, bytes: 0, error: "", appsBehind: false, bench: 0, elysia: { installed: false, name: "" } };
			const wallpaperListeners = new Set();
			const getWallpaper = () => wallpaper;
			const setWallpaper = (patch) => {
				wallpaper = { ...wallpaper, ...patch };
				for (const listener of wallpaperListeners) listener();
			};
			const subscribeWallpaper = (listener) => {
				wallpaperListeners.add(listener);
				return () => wallpaperListeners.delete(listener);
			};
			const useWallpaper = () => useSyncExternalStore(subscribeWallpaper, getWallpaper, getWallpaper);

			// Audio-reactive wallpapers read the system mix through the shim callback.
			// The state lives here so the property sheet can say whether the capture
			// actually started, instead of a silent no-op.
			let audio = { state: "idle", detail: "" };
			const audioListeners = new Set();
			const getAudio = () => audio;
			const setAudio = (patch) => {
				audio = { ...audio, ...patch };
				for (const listener of audioListeners) listener();
			};
			const useAudio = () =>
				useSyncExternalStore(
					(listener) => {
						audioListeners.add(listener);
						return () => audioListeners.delete(listener);
					},
					getAudio,
					getAudio
				);
			const audioControl = { start: null, stop: null };

			// The panel components (13-we.js) live outside this closure; hand them the
			// live store hooks so every surface reads the same settings object.
			panelHooks.useSettings = useSettings;
			panelHooks.setSettings = setSettings;
			panelHooks.useLang = useLang;
			panelHooks.useWallpaper = useWallpaper;
			panelHooks.useIntelColor = useIntelColor;
			panelHooks.resampleIntel = intelResample;
			panelHooks.useAudio = useAudio;
			panelHooks.startAudio = () => audioControl.start?.();
			panelHooks.stopAudio = () => audioControl.stop?.();

			// What sits behind the window is now part of the wallpaper picture:
			// the host composites the occluded app windows into the same capture, so
			// the glass keeps flowing and simply shows the real app behind it.

			let refreshNow = () => {};

			const theme = () => {
				try {
					return ctx.get("theme") ?? ctx.theme;
				} catch {
					return ctx.theme;
				}
			};

			// The renderer lives in the overlay layer; the settings panel reads this
			// registry so the guard state can be inspected without DevTools.
			let activeRenderer = null;

			function GlassLayer() {
				const value = useSettings();
				const state = useWallpaper();
				const lang = useLang();
				const [mode, setMode] = useState(currentMode);
				// Layer 5: 'webgl' → 'static' (translucent scrim, no black pane) →
				// 'off' (plugin disabled). There is no CSS wallpaper mode any more:
				// the shader is the only wallpaper renderer.
				const [degrade, setDegrade] = useState("webgl");
				const [webglEpoch, setWebglEpoch] = useState(0);
				const [notice, setNotice] = useState(() => (startupNotice ? makeTranslate(activeLang)(startupNotice) : ""));
				// Adaptive ink: null until the first wallpaper sample lands. `dark`
				// means "the wallpaper is bright, so write black text".
				//
				// The sample is quantised and compared against the previous one: a
				// live wallpaper changes `lum` on every capture, and letting that
				// flow into the token layer used to dispose/recreate the palette and
				// repaint the whole transcript once per poll (the flicker). Only a
				// sample that could change the decision is allowed through.
				const [inkInfo, setInkInfo] = useState(null);
				// Which scheme the wallpaper itself is in. The glass is locked to the opposite
				// one, so the pane always contrasts with the picture behind it.
				const [wallMode, setWallMode] = useState("");
				const wallModeRef = useRef("");
				const intelColor = useIntelColor();
				const intelToken = useIntelToken();
				const inkRef = useRef(null);
				// While a web wallpaper owns the backdrop, the shader canvas is hidden and
				// its texture is the *desktop* capture, not the picture on screen. Letting
				// it vote flipped a bright wallpaper back to white text within a minute of
				// the preview having decided black. Only the preview votes in that mode.
				const webBackdropRef = useRef(false);
				// Belt and braces for the frame right after the toggle: the preview sample is the
				// only one that knows the picture, so once it has spoken it keeps the floor until
				// the web backdrop goes away.
				const previewLockRef = useRef(false);
				const inkSourceRef = useRef("");
				const onInk = useCallback((next, origin) => {
					if (!next || typeof next.lum !== "number") return;
					const from = origin || "glass";
					if (from !== "preview" && (webBackdropRef.current || previewLockRef.current)) {
						if (Math.abs(Number(next.lum) - Number(inkRef.current?.lum ?? -1)) > 0.1) webLog(`ink vote dropped: ${from} lum=${Number(next.lum).toFixed(3)}`);
						return;
					}
					if (from === "preview") previewLockRef.current = true;
					inkSourceRef.current = from;
					const quantise = (value) => Math.round((Number(value) || 0) * 50) / 50;
					const sample = { lum: quantise(next.lum), content: quantise(next.content ?? next.lum), busy: quantise(next.busy) };
					const prev = inkRef.current;
					if (prev && prev.lum === sample.lum && prev.content === sample.content) return;
					inkRef.current = sample;
					inkProbe.sample = sample;
					setInkInfo(sample);
				}, []);
				const lossRef = useRef({ count: 0, at: 0 });
				const translate = makeTranslate(lang);
				const t = (key) => translate(key);
				// The host folds the occluded windows into the wallpaper capture, so
				// this is informational only — the glass never pauses for it.
				const appsBehind = state.appsBehind === true;

				// The palette selector lives on <body>; observe it so an OS theme flip
				// or a preference change recolors the glass without a reload.
				useEffect(() => {
					const api = theme();
					let dispose;
					if (api?.getTheme) {
						const sync = () => setMode(api.getTheme()?.active?.colorScheme === "dark" ? "dark" : "light");
						sync();
						if (typeof ctx.on === "function") dispose = ctx.on("theme/change", sync);
					}
					const observer = new MutationObserver(() => setMode(currentMode()));
					observer.observe(document.body, { attributes: true, attributeFilter: ["data-ds-dark-theme"] });
					return () => {
						observer.disconnect();
						if (typeof dispose === "function") dispose();
					};
				}, []);

				// Colour modes (tasks 12-15): force light / dark, colour the glass from a
				// custom hex, or follow the wallpaper's own dominant colour. "auto" is the
				// system theme plus the optional auto-invert rule.
				const colorMode = value.colorMode || "auto";
				const autoInvert = value.autoInvert !== false;
				const glassBase = colorMode === "custom" ? value.customColor : colorMode === "intelligent" ? intelColor : "";
				let forcedMode = colorMode === "light" ? "light" : colorMode === "dark" ? "dark" : "";
				// Special case, hard-wired for 音域回响 only: that wallpaper ships its own
				// light/dark switch, and the glass has to be the opposite of it — a light
				// picture gets the dark glass, a dark picture gets the light one. It is a
				// fixed mapping, not an adaptive one: it never reads the desktop capture
				// and never flips while the window is in front. Every other wallpaper
				// keeps the plain dark glass. A colour mode picked in the panel still wins.
				const YUYU_WALLPAPER = "3747222633";
				const yuyuScheme = value.source === "web" && String(value.weId || "") === YUYU_WALLPAPER;
				if (!forcedMode && autoInvert) forcedMode = "dark";
				// 音域回响 follows its own light/dark switch, and follows it *directly*: a
				// light picture gets the light pane and dark text, a dark picture gets the
				// dark pane and light text. The frost is thin, so the pane is mostly the
				// picture anyway — matching it is what keeps the text legible without a
				// board. The colour mode, the auto-invert switch and the ink override are
				// all ignored for this wallpaper.
				if (yuyuScheme) forcedMode = wallMode === "light" ? "light" : "dark";
				const appliedMode = forcedMode || mode;

				// ---- Appearance transition -----------------------------------------
				// A mode switch can also change tint / veil / dim / base colour, because
				// every mode owns its own values. Ease those numbers over 240 ms so the
				// glass cross-fades instead of hard-cutting.
				const displayRef = useRef({ tint: value.tint, veil: value.veil, dim: value.dim, base: glassBase, force: forcedMode });
				const [display, setDisplay] = useState(displayRef.current);
				const transitionRef = useRef(0);
				const switchingRef = useRef(false);
				const targetDisplay = () => ({ tint: value.tint, veil: value.veil, dim: value.dim, base: glassBase, force: forcedMode });
				const applyDisplay = (next) => {
					displayRef.current = next;
					setDisplay(next);
				};
				useEffect(() => {
					const from = displayRef.current;
					const to = targetDisplay();
					if (from.tint === to.tint && from.veil === to.veil && from.dim === to.dim && from.base === to.base && from.force === to.force) return undefined;
					const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
					const fromRgb = hexRgb(from.base);
					const toRgb = hexRgb(to.base);
					// iGPU / reduced motion / hidden window / no base colour: snap. The
					// transition is a nicety and never a reason to miss a frame.
					if (!value.enabled || hw.tier === "igpu" || document.hidden || reduce || !fromRgb || !toRgb) {
						switchingRef.current = false;
						applyDisplay(to);
						return undefined;
					}
					switchingRef.current = true;
					const started = performance.now();
					const duration = 240;
					const step = (now) => {
						const progress = Math.min(1, (now - started) / duration);
						const eased = 1 - Math.pow(1 - progress, 3);
						applyDisplay({
							tint: from.tint + (to.tint - from.tint) * eased,
							veil: from.veil + (to.veil - from.veil) * eased,
							dim: from.dim + (to.dim - from.dim) * eased,
							base: rgbHex(mixRgb(fromRgb, toRgb, eased)),
							force: to.force
						});
						if (progress < 1) transitionRef.current = requestAnimationFrame(step);
						else switchingRef.current = false;
					};
					cancelAnimationFrame(transitionRef.current);
					transitionRef.current = requestAnimationFrame(step);
					return () => cancelAnimationFrame(transitionRef.current);
				}, [value.colorMode]);
				const modeSeenRef = useRef(value.colorMode);
				useEffect(() => {
					// The mode-switch render also changes tint/veil/dim; the transition above
					// owns that frame. Any later slider move wins immediately — an eased
					// catch-up would feel laggy while the user is watching their own drag.
					if (modeSeenRef.current !== value.colorMode) {
						modeSeenRef.current = value.colorMode;
						return;
					}
					cancelAnimationFrame(transitionRef.current);
					switchingRef.current = false;
					applyDisplay(targetDisplay());
				}, [value.enabled, value.tint, value.veil, value.dim, glassBase, forcedMode, value.colorMode]);
				useEffect(() => () => cancelAnimationFrame(transitionRef.current), []);

				useEffect(() => {
					const root = document.documentElement;
					root.dataset.lgEnabled = value.enabled ? "on" : "off";
					root.dataset.lgMode = appliedMode;
					root.dataset.lgScheme = appliedMode;
					root.style.setProperty("--lg-dim", String(display.dim));
					root.style.setProperty("--lg-fallback", appliedMode === "dark" ? "#0b0e14" : "#eef1f6");
					root.dataset.lgBehind = appsBehind ? "on" : "off";
				}, [value.enabled, display.dim, appliedMode, appsBehind]);

				// WebGL liquid wallpaper: owns its canvas under <body>.
				const liquidRef = useRef(null);
				// Wallpaper Engine user properties travel to the sandboxed frame as
				// messages, so the effect that owns the frame keeps a ref the props
				// effect can post through.
				const webFrameRef = useRef(null);
				const webPropsRef = useRef({});
				const webPreviewRef = useRef("");
				const liquid = liquidRef.current;
				// elysia395's module owns the background: its own WebWallGL layer draws
				// the scene. Fetching our wallpaper too would decode a second full-screen
				// video behind an opaque layer nobody can see.
				const elysiaActive = value.module === "elysia";
				// A scene drawn by the bundled engine owns the live texture. Asking the
				// host for a wallpaper URL as well would decode a second background and
				// fight the canvas upload for the same GL texture.
				const engineActive =
					value.enabled && value.wallpaper && !elysiaActive && value.source === "we" && value.weEngine === true && Boolean(value.weId);
				const wallpaperUrl = value.wallpaper && !engineActive && !elysiaActive && state.url ? state.url : "";
				const wallpaperKind = state.kind === "video" ? "video" : state.kind === "animation" ? "animation" : "image";
				// The live capture URL carries a new rev= on every streamed frame (8 fps),
				// so keying the sampler on it re-ran the whole fetch + canvas average every
				// 125 ms: the accent, and with it the glass and sidebar tint, chased the
				// desktop content. Sample once per wallpaper identity instead. The panel's
				// resample button bumps intelToken when the user wants a fresh sample.
				const wallpaperSampleKey = wallpaperUrl
					? wallpaperUrl.replace(/([?&])rev=[^&]*/g, "$1").replace(/[?&]+$/, "")
					: "";

				// Intelligent mode needs one dominant colour per wallpaper. Image and
				// video sources are sampled client-side; scene/web wallpapers arrive as
				// the live desktop image, so the desktop capture is sampled instead.
				useEffect(() => {
					if (colorMode !== "intelligent" || !wallpaperUrl) {
						intelSetColor("");
						return undefined;
					}
					let alive = true;
					sampleWallpaperColor(wallpaperUrl, wallpaperKind).then((color) => {
						if (alive && color) intelSetColor(color);
					});
					return () => {
						alive = false;
					};
				}, [colorMode, wallpaperSampleKey, wallpaperKind, intelToken]);

				// Layer 1 + 2: a pointer move only wakes the renderer; it never starts
				// a second loop, and the highlight itself is throttled to one rAF.
				useEffect(() => {
					if (!value.enabled) return;
					const root = document.documentElement;
					let queued = 0;
					const onMove = (event) => {
						if (queued) return;
						queued = requestAnimationFrame(() => {
							queued = 0;
							root.style.setProperty("--lg-mx", `${event.clientX}px`);
							root.style.setProperty("--lg-my", `${event.clientY}px`);
							liquidRef.current?.setMouse(event.clientX, event.clientY);
							liquidRef.current?.wake();
						});
					};
					window.addEventListener("pointermove", onMove, { passive: true });
					return () => {
						if (queued) cancelAnimationFrame(queued);
						window.removeEventListener("pointermove", onMove);
					};
				}, [value.enabled]);

				// Layer 5: a lost context freezes WebGL and drops to the static scrim;
				// a second failure inside ten minutes turns the plugin off entirely.
				const onFault = (kind) => {
					if (kind === "restored") return;
					const now = Date.now();
					const record = lossRef.current;
					record.count = now - record.at < 10 * 60 * 1000 ? record.count + 1 : 1;
					record.at = now;
					reportClientError(`context: ${kind} count=${record.count}`, true);
					// Layer 3: whatever profile was running, the machine just proved it
					// cannot take it — roll back to the safe one before retrying.
					const rolled = applySafePreset();
					reportClientError(`preset: rollback -> ${rolled}`, true);
					if (record.count >= 2) {
						setDegrade("off");
						setNotice(translate("autoDisabled"));
						setSettings({ enabled: false });
						reportClientError("degrade: off", true);
					} else {
						// Fifth protection layer: keep the app legible, never a black
						// pane. A flat translucent scrim replaces the shader output.
						setDegrade("static");
						setNotice(translate("staticMode"));
						reportClientError("degrade: static", true);
					}
				};

				// Layer 3: a manual override that overheats the GPU is rolled back on
				// evidence — five consecutive seconds of over-budget frames or a driver
				// reset — instead of a guess based on the model name.
				const overBudgetRef = useRef(0);
				useEffect(() => {
					if (!value.enabled) return undefined;
					const ceiling = SAFE_FPS[hw.tier] ?? 30;
					const timer = setInterval(() => {
						try {
							const stats = activeRenderer?.stats();
							if (!stats || stats.mode !== "running") {
								overBudgetRef.current = 0;
								return;
							}
							const forced = value.fps === 0 || value.fps > ceiling;
							const budget = value.fps === 0 ? 26 : 1000 / Math.max(1, value.fps);
							const observed = stats.frameGap || stats.ms || 0;
							if (forced && observed > Math.max(30, budget * 1.4)) {
								overBudgetRef.current += 1;
							} else {
								overBudgetRef.current = Math.max(0, overBudgetRef.current - 1);
							}
							if (overBudgetRef.current >= 5) {
								overBudgetRef.current = 0;
								const rolled = applySafePreset();
								setNotice(translate("presetClamped"));
								reportClientError(`preset: clamp ${value.fps}fps@${Math.round(observed)}ms tier=${hw.tier} -> ${rolled}`, true);
							}
						} catch {
							/* the guard never throws into render */
						}
					}, 1000);
					return () => clearInterval(timer);
				}, [value.enabled, value.fps, value.autoScale, translate]);

				// When the wallpaper module runs with the liquid glass layer switched
				// off, the renderer still paints the wallpaper but with neutral glass
				// parameters (no extra blur, no saturation push, no flow).
				const glassParams = () => {
					const off = value.module === "wallpaper" && value.weGlass === false;
					const wp = value.wp && typeof value.wp === "object" ? value.wp : DEFAULT_SETTINGS.wp;
					return {
						sat: off ? 1 : value.saturation,
						dim: value.dim,
						flow: off ? 0 : value.flow,
						blur: off ? 0 : value.blur,
						// Wallpaper Engine properties: alignment, position, mirroring.
						fit: Math.max(0, FIT_IDS.indexOf(wp.fit)),
						pan: [wp.panX / 100, wp.panY / 100],
						flip: [wp.flipX ? 1 : 0, wp.flipY ? 1 : 0]
					};
				};
				useEffect(() => {
					const root = document.documentElement;
					if (!value.enabled) return;
					if (degrade !== "webgl") {
						// The stylesheet owns the static scrim; make sure a stale canvas
						// flag cannot keep the WebGL-only rules alive.
						root.dataset.lgWebgl = "static";
						return;
					}
					const mode = value.renderMode;
					// The high-end preset is also how the user asks for the discrete
					// GPU; everything else hints low-power so laptops stay on the iGPU.
					const powerPreference = preferredPower(value.preset, hw.tier);
					let cancelled = false;
					const liquid = mode === "webgpu" ? createWebGpuCanvas({ onFault, onInk: (sample) => onInk(sample, "glass"), onBeat: audioBeat, powerPreference }) : createLiquidCanvas({ onFault, onInk: (sample) => onInk(sample, "glass"), onBeat: audioBeat, powerPreference });
					if (!liquid) {
						reportClientError(`renderMode ${mode}: unavailable`, true);
						if (mode === "webgpu") {
							// WebGPU is the only mode with an alternative backend: fall
							// back to WebGL instead of degrading the whole plugin.
							setSettings({ renderMode: "webgl" });
							setNotice(translate("webgpuUnavailable"));
						} else {
							setDegrade("static");
							setNotice(translate("staticMode"));
						}
						return;
					}
					if (liquid.ready) {
						liquid.ready.then((ok) => {
							if (cancelled || ok) return;
							liquid.dispose();
							setSettings({ renderMode: "webgl" });
							setNotice(translate("webgpuUnavailable"));
						});
					}
					document.body.appendChild(liquid.canvas);
					liquidRef.current = liquid;
					activeRenderer = liquid;
					root.dataset.lgWebgl = mode === "webgpu" ? "gpu" : "on";
					liquid.setParams(glassParams());
					liquid.setTargetFps(value.fps);
					liquid.setAutoScale(value.autoScale);
					// A WE scene is already rasterized on its own stage, capped at a
					// 1600x900 pixel budget. Running the glass upscaler/SSAA on top would
					// resample that source a second time; compose it at native output.
					liquid.setUpscale?.(
						engineActive
							? { mode: "off", scale: 1, msaa: 1 }
							: { mode: value.upscale, scale: value.upscaleScale, msaa: value.msaa }
					);
					liquid.start();
					if (value.module === "elysia") liquid.setPaused("elysia", true);
					return () => {
						cancelled = true;
						liquid.dispose();
						liquidRef.current = null;
						if (activeRenderer === liquid) activeRenderer = null;
						if (root.dataset.lgWebgl !== "static") {
							root.dataset.lgWebgl = "off";
						}
					};
					// eslint-disable-next-line react-hooks/exhaustive-deps
				}, [value.enabled, degrade, webglEpoch, value.renderMode]);

				// Keep the renderer's own protection state (fps / DRS) in sync.
				useEffect(() => {
					liquidRef.current?.setTargetFps(value.fps);
				}, [value.fps]);

				useEffect(() => {
					liquidRef.current?.setAutoScale(value.autoScale);
				}, [value.autoScale]);

				useEffect(() => {
					liquidRef.current?.setUpscale?.(
						engineActive
							? { mode: "off", scale: 1, msaa: 1 }
							: { mode: value.upscale, scale: value.upscaleScale, msaa: value.msaa }
					);
				}, [value.upscale, value.upscaleScale, value.msaa, engineActive]);

				// Mutual exclusion at the renderer level: only the module the user picked
				// paints the background. "elysia" leaves the scene to its live layer;
				// "wallpaper" keeps our WebGL shader and hides that layer below.
				useEffect(() => {
					liquidRef.current?.setPaused("elysia", value.module === "elysia");
				}, [value.module]);

				// Layer 1: hidden window, blurred window, or lost focus stops the loop;
				// coming back waits 300 ms so rapid Alt+Tab cannot thrash the GPU.
				// Polled as well as event-driven: programmatic window raises do not
				// always emit focus events, and a stale "running" is the expensive bug.
				useEffect(() => {
					const sync = () => {
						const liquid = liquidRef.current;
						if (!liquid) return;
						const hidden = document.visibilityState === "hidden" || !document.hasFocus();
						liquid.setPaused("window", hidden);
						// A hidden window throttles video decode, so a video wallpaper can
						// still be missing when focus comes back: retry once it is shown.
						if (!hidden && wallpaperUrl && !liquid.hasTexture()) {
							liquid.setWallpaper(wallpaperUrl, wallpaperKind);
						}
					};
					document.addEventListener("visibilitychange", sync);
					window.addEventListener("blur", sync);
					window.addEventListener("focus", sync);
					const timer = setInterval(sync, 700);
					sync();
					return () => {
						clearInterval(timer);
						document.removeEventListener("visibilitychange", sync);
						window.removeEventListener("blur", sync);
						window.removeEventListener("focus", sync);
					};
				}, [value.enabled, degrade, wallpaperUrl, wallpaperKind]);

				// Layer 4: wake on any pointer activity so "flow = 0" is not a dead end.
				useEffect(() => {
					if (!value.enabled) return;
					const wake = () => liquidRef.current?.wake();
					window.addEventListener("pointerdown", wake, { passive: true });
					window.addEventListener("wheel", wake, { passive: true });
					return () => {
						window.removeEventListener("pointerdown", wake);
						window.removeEventListener("wheel", wake);
					};
				}, [value.enabled]);

				// Keep shader parameters in sync with the sliders. `blur` is part of the
				// dependency list: the prepass radius is computed inside setParams, so
				// without it the blur slider only takes effect on the next reload.
				useEffect(() => {
					liquidRef.current?.setParams(glassParams());
				}, [
					value.saturation, value.dim, value.flow, value.blur, value.module, value.weGlass,
					value.wp.fit, value.wp.panX, value.wp.panY, value.wp.flipX, value.wp.flipY
				]);

				// Playback speed, volume and mute belong to the property sheet, not to the
				// shader, so they travel through the capture module instead.
				useEffect(() => {
					setLivePrefs({ rate: value.wp.rate, volume: value.wp.volume, muted: value.wp.muted });
				}, [value.wp.rate, value.wp.volume, value.wp.muted]);

				// (Re)load the wallpaper texture whenever the fingerprint advances.
				useEffect(() => {
					if (!wallpaperUrl) return;
					liquidRef.current?.setWallpaper(wallpaperUrl, wallpaperKind);
				}, [wallpaperUrl, wallpaperKind]);

				// A Wallpaper Engine scene can be drawn by the bundled WebWallGL engine.
				// The stage stays out of layout but is still rasterized, and its canvas is
				// copied into the liquid texture through the live-canvas path.
				useEffect(() => {
					if (!engineActive) return undefined;
					// Declared before showPoster: the missing-engine branch returns before
					// the later declarations run, and a TDZ reference would turn the poster
					// fallback into a ReferenceError.
					let disposed = false;
					let failed = false;
					const WWGL = window.__DSH_WWGL;
					// A scene that cannot be drawn must never fall through to desktop capture:
					// that would sample this very window and feed the UI back into the glass.
					// Show the host's poster and keep the engine pin active instead.
					const poster = () => {
						const canvas = document.createElement("canvas");
						canvas.width = 320;
						canvas.height = 180;
						const context = canvas.getContext("2d");
						if (context) {
							const gradient = context.createLinearGradient(0, 0, 320, 180);
							gradient.addColorStop(0, "#0d1017");
							gradient.addColorStop(1, "#232b39");
							context.fillStyle = gradient;
							context.fillRect(0, 0, 320, 180);
						}
						return canvas.toDataURL("image/png");
					};
					const showPoster = () => {
						const target = liquidRef.current;
						if (!target || typeof target.setWallpaper !== "function") return;
						const preview = `${API}/we/preview?id=${encodeURIComponent(value.weId)}`;
						Promise.resolve(target.setWallpaper(preview, "image")).then((ok) => {
							// The fetch can resolve after the effect was cleaned up and a
							// new wallpaper was already applied; never let a stale poster
							// replace it.
							if (disposed || liquidRef.current !== target) return;
							if (!ok) target.setWallpaper(poster(), "image");
						});
					};
					if (!WWGL || typeof WWGL.createPlayer !== "function") {
						reportClientError("wwgl: client engine is missing from the bundle", true);
						setNotice(translate("weSceneUnsupported"));
						showPoster();
						// No player and no timers to clean up, but a poster fetch may
						// still be in flight; mark it stale so it cannot overwrite the
						// next wallpaper.
						return () => {
							disposed = true;
						};
					}
					const host = document.createElement("div");
					host.dataset.lgWwgl = "stage";
					host.setAttribute("aria-hidden", "true");
					host.style.cssText = [
						"position:fixed",
						"left:-20000px",
						"top:0",
						"width:1600px",
						"height:900px",
						"opacity:0",
						"pointer-events:none",
						"z-index:-2147483647",
						"contain:strict"
					].join(";");
					document.body.appendChild(host);
					let attached = false;
					let attachedTarget = null;
					let attachTimer = 0;
					let watchdog = 0;
					let player;
					let readyTimer = 0;
					const clearReadyTimer = () => {
						if (readyTimer) clearTimeout(readyTimer);
						readyTimer = 0;
					};
					// SceneScript is a compatibility layer, not a sandbox. If the scene cannot
					// be built, dispose its GPU resources and leave a static poster in place.
					const fallback = (error) => {
						if (disposed || failed) return;
						failed = true;
						clearReadyTimer();
						if (attachTimer) clearTimeout(attachTimer);
						attachTimer = 0;
						reportClientError("wwgl: " + String(error?.stack ?? error ?? "scene failed"), true);
						setNotice(translate("weSceneUnsupported"));
						try {
							player?.dispose();
						} catch {
							// The context may already be lost; the poster still has to appear.
						}
						// The failed stage has no pixels left; keeping a 1600x900
						// compositor layer around only costs memory.
						host.remove();
						showPoster();
					};
					try {
						player = WWGL.createPlayer(host, {
							apiBase: API,
							maxDpr: 1,
							maxPixels: 1600 * 900,
							maxSide: 1600,
							targetFps: 60,
							autoQuality: true,
							pauseWhenHidden: true,
							pauseOffscreen: false,
							preserveDrawingBuffer: true,
							scripts: value.weScripts !== false
						});
					} catch (error) {
						host.remove();
						fallback(error);
						return () => {
							disposed = true;
						};
					}
					// Match the scene's aspect to the glass target, capped at the same
					// 1600x900 pixel budget the live texture path can afford. Scaling
					// with maxSide alone would give a portrait scene a 1600px tall
					// canvas and blow the budget on empty side pixels.
					const fitStage = (width, height) => {
						const w = Math.max(1, Number(width) || 1280);
						const h = Math.max(1, Number(height) || 720);
						const scale = Math.min(1600 / w, 1600 / h, Math.sqrt((1600 * 900) / (w * h)));
						host.style.width = Math.max(1, Math.round(w * scale)) + "px";
						host.style.height = Math.max(1, Math.round(h * scale)) + "px";
						player.measure();
						player.resize();
					};
					const attach = () => {
						if (disposed || failed || attached) return;
						const target = liquidRef.current;
						if (!target || typeof target.setWallpaperCanvas !== "function") {
							attachTimer = setTimeout(attach, 250);
							return;
						}
						Promise.resolve(target.setWallpaperCanvas(player.canvas)).then((ok) => {
							if (disposed || failed) return;
							if (ok) {
								attached = true;
								attachedTarget = target;
							} else {
								attachTimer = setTimeout(attach, 300);
							}
						});
					};
					// The glass renderer is rebuilt when it recovers from a GPU fault or
					// the user switches backend. A rebuilt renderer starts with no texture,
					// so re-attach the scene when the live target changes.
					watchdog = setInterval(() => {
						if (disposed || failed || !attached) return;
						if (liquidRef.current !== attachedTarget) {
							attached = false;
							attachedTarget = null;
							attach();
						}
					}, 1000);
					// The stage is parked off-screen, so its own pointermove listener can
					// never fire. Feed the renderer from the viewport instead; that is the
					// surface the mouse actually crosses. Coordinates stay normalized.
					const pointFromEvent = (event) => ({
						x: Math.min(1, Math.max(0, event.clientX / Math.max(1, window.innerWidth))),
						y: Math.min(1, Math.max(0, 1 - event.clientY / Math.max(1, window.innerHeight)))
					});
					const onPointerMove = (event) => {
						if (failed) return;
						const point = pointFromEvent(event);
						player.setPointer(point.x, point.y, event.buttons);
						player.renderer?.dispatchCursor?.("cursorMove", point.x, point.y);
					};
					const onPointerDown = (event) => {
						if (failed) return;
						const point = pointFromEvent(event);
						player.setPointer(point.x, point.y, event.buttons);
						player.renderer?.dispatchCursor?.("cursorDown", point.x, point.y);
						player.renderer?.dispatchCursor?.("cursorClick", point.x, point.y);
					};
					const onPointerUp = (event) => {
						if (failed) return;
						const point = pointFromEvent(event);
						player.setPointer(point.x, point.y, event.buttons);
						player.renderer?.dispatchCursor?.("cursorUp", point.x, point.y);
					};
					const onPointerLeave = () => {
						if (failed) return;
						player.renderer?.dispatchCursor?.("cursorLeave", player.pointerX || 0.5, player.pointerY || 0.5);
					};
					window.addEventListener("pointermove", onPointerMove, { passive: true });
					window.addEventListener("pointerdown", onPointerDown, { passive: true });
					window.addEventListener("pointerup", onPointerUp, { passive: true });
					window.addEventListener("blur", onPointerLeave);
					// Audio-reactive scene shaders read g_AudioSpectrum*. The host already
					// exposes a 128-bin loopback FFT: start it once, then stream. If the
					// helper is unavailable the scene keeps rendering with a flat spectrum.
					let audioAbort = null;
					let audioStarted = false;
					const startAudio = () => {
						if (disposed || audioStarted || value.audio?.reactive === false) return;
						audioStarted = true;
						const controller = new AbortController();
						audioAbort = controller;
						const readBins = (bins) => {
							if (!disposed && Array.isArray(bins) && bins.length) player.setSpectrum(bins);
						};
						fetch(`${API}/audio/spectrum`, { cache: "no-store", signal: controller.signal })
							.then((response) => (response.ok ? response.json() : null))
							.then((probe) => {
								if (disposed || !probe || (!probe.ok && !probe.running)) return null;
								return fetch(`${API}/audio/stream`, { cache: "no-store", signal: controller.signal });
							})
							.then((response) => {
								if (!response || !response.ok || !response.body || disposed) return null;
								const reader = response.body.getReader();
								const decoder = new TextDecoder();
								let buffer = "";
								const pump = () => reader.read().then(({ value, done }) => {
									if (done || disposed) return null;
									buffer += decoder.decode(value, { stream: true });
									let cut = buffer.indexOf("\n\n");
									while (cut >= 0) {
										const block = buffer.slice(0, cut);
										buffer = buffer.slice(cut + 2);
										cut = buffer.indexOf("\n\n");
										const line = block.split("\n").find((row) => row.indexOf("data: ") === 0);
										if (!line) continue;
										try {
											const beat = JSON.parse(line.slice(6));
											if (beat && beat.bins) readBins(beat.bins);
										} catch (error) {
											// Half-written frame: the next one is already in flight.
										}
									}
									return pump();
								});
								pump().catch(() => {});
								return null;
							})
							.catch(() => {});
					};
					const offState = player.on("state", (next) => {
						// A load that resolves after the fallback deadline must not
						// re-attach a disposed stage over the poster.
						if (disposed || failed) return;
						if (next.phase === "ready" && next.scene) {
							clearReadyTimer();
							fitStage(next.scene.width, next.scene.height);
							attachTimer = setTimeout(attach, 250);
							startAudio();
							const diagnostics = next.diagnostics;
							if (diagnostics && diagnostics.shaderErrors.length) {
								console.warn("[webwallgl] shader diagnostics", diagnostics.shaderErrors);
							}
							if (diagnostics && diagnostics.unsupported && diagnostics.unsupported.length) {
								console.warn("[webwallgl] unsupported layers", diagnostics.unsupported);
								setNotice(translate("weScenePartial"));
							}
						} else if (next.phase === "error") {
							clearReadyTimer();
							fallback(next.error || "load failed");
						}
					});
					const offError = player.on("error", (error) => {
						fallback(error);
					});
					player.setUserProperties(value.wpProps || {});
					// A package decode can stall on a very large texture. Never leave the
					// glass showing the previous wallpaper forever: if the scene does not
					// reach "ready", dispose it and show the static preview.
					readyTimer = setTimeout(() => fallback(new Error("scene load timed out")), 20000);
					player.load(value.weId).catch((error) => {
						if (!disposed) {
							console.warn("[webwallgl] scene load failed", error);
							fallback(error);
						}
					});
					return () => {
						disposed = true;
						clearReadyTimer();
						clearTimeout(attachTimer);
						clearInterval(watchdog);
						offState();
						offError();
						window.removeEventListener("pointermove", onPointerMove);
						window.removeEventListener("pointerdown", onPointerDown);
						window.removeEventListener("pointerup", onPointerUp);
						window.removeEventListener("blur", onPointerLeave);
						audioAbort?.abort();
						liquidRef.current?.clearWallpaperSource?.();
						player.dispose();
						host.remove();
					};
				}, [engineActive, value.weId, value.weScripts]);


				// Token layering is the supported way to restyle shipped surfaces:
				// the theme service composes our layer above the active theme.
				//
				// The 0.11 ink feature is back, but the layer is only re-applied when
				// the *resolved* tokens actually change (signature guard on an
				// applied-layer ref). Rebuilding the palette on every wallpaper
				// sample was exactly what repainted the whole transcript every poll;
				// with the guard a moving wallpaper can at most swap one palette.
				const appliedRef = useRef(null);
				// A window in front of ours means the frost is sitting over *that* window, not
				// over the wallpaper, so the desktop sample is simply the wrong pixel. Track
				// focus and treat a covered window as a light app surface instead.
				const [focusTick, setFocusTick] = useState(0);
				useEffect(() => {
					const bump = () => setFocusTick((n) => n + 1);
					window.addEventListener("focus", bump);
					window.addEventListener("blur", bump);
					document.addEventListener("visibilitychange", bump);
					return () => {
						window.removeEventListener("focus", bump);
						window.removeEventListener("blur", bump);
						document.removeEventListener("visibilitychange", bump);
					};
				}, []);
				useEffect(
					() => () => {
						appliedRef.current?.dispose?.();
						appliedRef.current = null;
					},
					[]
				);
				useEffect(() => {
					const api = theme();
					if (!api?.overrideTokens) return;
					try {
						if (!value.enabled) {
							appliedRef.current?.dispose?.();
							appliedRef.current = null;
							delete document.documentElement.dataset.lgInk;
							return;
						}
						// The ink is locked to the pane, never sampled: a dark pane gets light
						// text and a light pane gets dark text. Sampling it is what produced
						// white text on a white pill (the sample said "bright wallpaper" while
						// the pill under the text was white) and dark text on dark glass. The
						// wallpaper only chooses the pane; a manual override still wins.
						let ink = value.ink;
						const veil = display.veil;
						const covered = !document.hasFocus();
						// The sample is still reported for the log, but it no longer decides
						// anything: the pair is fixed by the scheme above.
						const backdrop = covered && !webBackdropRef.current ? 0.82 : inkInfo ? (inkInfo.content ?? inkInfo.lum) : null;
						if (yuyuScheme) ink = wallMode === "light" ? "dark" : "light";
						else if (ink !== "dark" && ink !== "light") ink = appliedMode === "dark" ? "light" : "dark";
						// The composer is its own surface: the frosted card reads the overlay
						// token, which glassTokens() already tints toward the ink in use.
						// The caret must land on the far side of the ink, and the ink is a
						// token itself, so stamp the decision on <html> and let 07-styles.js
						// map it: dark ink -> light caret, light ink -> dark caret.
						// One decision, two outputs. The palette is forced to the scheme we
						// reasoned about, then the pair is *verified* against the composite that
						// will actually be painted: the frost over the sample. The veil is the one
						// knob that works whatever sits behind the window, so it is raised until
						// the pair clears WCAG AA. A bad sample can then only make the glass
						// thicker, never make the text disappear.
						const glassLum = appliedMode === "dark" ? relativeLum(9, 11, 16) : relativeLum(255, 255, 255);
						const sampleLum = backdrop === null ? glassLum : backdrop;
						const alphaAt = (v) => Math.min(1, (0.02 + 0.45 * v) * (0.9 + 0.2 * display.tint));
						// Alpha compositing happens in sRGB channels, not in luminance. Mixing the
						// luminances claimed that a 13% white pane over a dark picture landed near
						// mid-grey (4.5:1 for dark text) while the browser actually painted #484a4c
						// (~2:1). Convert the sample luminance back to an sRGB grey, blend the pane
						// in that space and judge the grey that really shows up.
						const greyFromLum = (y) => 255 * (y <= 0.0031308 ? y * 12.92 : 1.055 * Math.pow(y, 1 / 2.4) - 0.055);
						const glassGrey = appliedMode === "dark" ? 11 : 253;
						const sampleGrey = greyFromLum(sampleLum);
						const underAt = (a) => {
							const mixed = a * glassGrey + (1 - a) * sampleGrey;
							return relativeLum(mixed, mixed, mixed);
						};
						const ratioAt = (v, name) => {
							const under = underAt(alphaAt(v));
							const lit = name === "dark" ? relativeLum(12, 14, 20) : relativeLum(246, 248, 252);
							const hi = Math.max(under, lit);
							const lo = Math.min(under, lit);
							return (hi + 0.05) / (lo + 0.05);
						};
						// Transparency is the whole point of this engine, so nothing is ever
						// thickened behind the user's back: the frost stays exactly as thin as the
						// slider says, for every wallpaper including 音域回响. A board is not a fix.
						const paneVeil = veil;
						const density = 0;
						const bestRatio = ratioAt(paneVeil, ink);
						if (ink === "dark" || ink === "light") document.documentElement.dataset.lgInk = ink;
						const next = glassTokens(display.tint, paneVeil, ink, { force: appliedMode, base: display.base, density });
						const signature = JSON.stringify(next);
						if (appliedRef.current && appliedRef.current.signature === signature) return;
						appliedRef.current?.dispose?.();
						appliedRef.current = { signature, dispose: api.overrideTokens(SOURCE, next) };
						const readToken = (name) => { try { return getComputedStyle(document.body).getPropertyValue(name).trim(); } catch { return "?"; } };
						// What the bubble element actually paints, not just the token:
						// a stale token is invisible while a hard-coded plate is not.
						const bubbleCss = () => { try { const node = document.querySelector(".bubble, [class*=\"bubble\"]"); if (!node) return "none"; const s = getComputedStyle(node); return String(node.className).slice(0, 40) + " " + s.backgroundColor + "/" + s.color; } catch (error) { return "err"; } };
						webLog(`contrast ink=${ink} veil=${paneVeil.toFixed(2)} ratio=${bestRatio.toFixed(2)} lum=${sampleLum.toFixed(3)} glass=${appliedMode} dens=${density.toFixed(2)} src=${covered ? "covered" : inkSourceRef.current || "none"}`);
						webLog(`palette ink=${ink} scheme=${appliedMode} card=${readToken("--dsw-alias-card-fill")} layer2=${readToken("--dsw-alias-bg-layer-2")} overlay=${readToken("--dsw-alias-bg-overlay")} bubble=${readToken("--dsw-specific-bubble")} menu=${readToken("--dsw-menu-surface-fill")} bubbleCss=${bubbleCss()}`);
					} catch (error) {
						reportClientError(`overrideTokens: ${String(error?.stack ?? error)}`);
					}
				}, [value.enabled, display.tint, display.veil, display.base, display.force, value.ink, inkInfo, colorMode, value.customColor, appliedMode, focusTick]);

				useEffect(() => {
					if (!value.enabled || !value.wallpaper || value.source === "web" || engineActive || value.module === "elysia") {
						// Desktop capture is a resident 8 fps WGC loop, not a per-request
						// snapshot. Leaving it running while another module owns the
						// background burns GPU and keeps /state on its 220 ms fast poll.
						void fetch(`${API}/capture/stop`, { method: "POST", credentials: "same-origin" }).catch(() => {});
						setWallpaper({
							status: value.enabled ? "missing" : "off",
							url: "",
							kind: "image",
							name: "",
							mtime: 0,
							bytes: 0,
							error: ""
						});
						return;
					}

				let alive = true;
				let lastElysiaKey = "";
				// The host pushes live frames while streaming, so the digest poll speeds up
				// with it instead of waiting out the idle cadence between captures.
				let fast = false;
				let timer = 0;
				let lastDigest = "";
				const idlePollMs = 1100;
				const fastPollMs = 220;

				const tick = async () => {
					if (!alive) return;
					try {
						// Source "we" pins one Wallpaper Engine project; source "file"
						// pins a local video/image. Sources "desktop"/"wallpaper" never
						// carry a path and always resolve from the live desktop.
						const pinned = value.source === "we" ? value.wePath : value.source === "file" ? value.filePath : "";
						const query = `source=${encodeURIComponent(value.source)}&behind=${value.behind ? 1 : 0}${pinned ? `&path=${encodeURIComponent(pinned)}` : ""}`;
						const response = await fetch(`${API}/state?${query}`, { cache: "no-store", credentials: "same-origin" });
						if (!alive) return;
						if (!response.ok) throw new Error(`HTTP ${response.status}`);
						const data = await response.json();
						if (!alive) return;
						const streaming = data?.streaming === true;
						if (streaming !== fast) {
							fast = streaming;
							clearInterval(timer);
							timer = setInterval(tick, fast ? fastPollMs : idlePollMs);
						}
						// elysia's settings change independently of the wallpaper digest: if
						// the user edits them in elysia's own panel the picture may stay
						// byte-identical, so compare the snapshot on its own.
						const nextElysia = data?.elysia && typeof data.elysia === "object" ? data.elysia : null;
						const nextElysiaKey = nextElysia ? JSON.stringify(nextElysia) : "";
						if (nextElysiaKey !== lastElysiaKey) {
							lastElysiaKey = nextElysiaKey;
							setWallpaper({ elysia: nextElysia ?? { installed: false, name: "" } });
						}
						if (data?.available) {
							// Rev by content digest, not by mtime: a recapture that produced
							// an identical picture must not change the URL, otherwise the
							// texture is re-uploaded and the wallpaper jumps every second.
							const rev = data.digest || data.mtime || 0;
							if (rev !== lastDigest) {
								lastDigest = rev;
								setWallpaper({
									status: "ready",
									url: `${API}/wallpaper?rev=${encodeURIComponent(rev)}&${query}`,
									kind: data.kind === "video" ? "video" : data.kind === "animation" ? "animation" : "image",
									name: typeof data.name === "string" ? data.name : "",
									mtime: typeof data.mtime === "number" ? data.mtime : 0,
									bytes: typeof data.bytes === "number" ? data.bytes : 0,
									appsBehind: data.appsBehind === true,
									bench: Number(data.bench) || 0,
									error: ""
								});
							}
						} else if (lastDigest !== "") {
							lastDigest = "";
							setWallpaper({ status: "missing", url: "", kind: "image", name: "", mtime: 0, bytes: 0, appsBehind: false, bench: 0, error: "" });
						}
					} catch (error) {
						if (!alive) return;
						setWallpaper({ status: "error", url: "", kind: "image", name: "", mtime: 0, bytes: 0, error: String(error?.message ?? error) });
					}
				};

				refreshNow = tick;
				// Idle cadence first, then the first tick: tick() switches the interval
				// to fastPollMs as soon as the host reports a live capture stream, and it
				// must not be racing an assignment that would overwrite that switch.
				timer = setInterval(tick, idlePollMs);
				tick();
				const onVisible = () => {
					if (document.visibilityState === "visible") tick();
				};
				const onFocus = () => tick();
				document.addEventListener("visibilitychange", onVisible);
				window.addEventListener("focus", onFocus);
				return () => {
					alive = false;
					refreshNow = () => {};
					clearInterval(timer);
					document.removeEventListener("visibilitychange", onVisible);
					window.removeEventListener("focus", onFocus);
				};
			}, [value.enabled, value.wallpaper, value.source, value.behind, value.wePath, value.filePath, value.module, engineActive]);

				// --- Web wallpapers ---------------------------------------------------
				// A web wallpaper is HTML, so the only way to show it is to let the browser
				// render it. The frame is created with exactly "allow-scripts
				// allow-pointer-lock" and no allow-same-origin: that combination gives the
				// document an *opaque origin* — it cannot touch this window's DOM, cookies or
				// storage, cannot read the disk, cannot navigate us, and cannot even learn
				// which folder it came from. All it can do is paint, script itself and ask for
				// pointer lock, and everything it loads comes from the host's read-only mirror
				// of one workshop folder.
				// Everything the frame does is logged twice: into the page's own console via
				// the shim, and back to the host ring buffer, which is how a wallpaper that
				// fails inside an opaque origin can still explain itself.
				const webLog = (text) => {
					try {
						fetch(`${API}/web/__log?level=client&msg=${encodeURIComponent(String(text).slice(0, 300))}`, { cache: "no-store" }).catch(() => {});
					} catch {
						// Logging must never be the reason a wallpaper fails.
					}
				};

				const webActive = Boolean(value.enabled && value.wallpaper && value.source === "web" && value.webPath);
				// One bucket of user properties per wallpaper, keyed the same way the
				// settings store names it.
				const wallpaperPropKey = String(value.weId || value.webPath || "");
				useEffect(() => {
					document.documentElement.dataset.lgSource = value.source;
				}, [value.source]);

				useEffect(() => {
					document.documentElement.dataset.lgModule = value.module;
				}, [value.module]);

				// A pinned still image has no future frames to vote on. Freeze the
				// local-ink decision after its first pass instead of letting JPEG /
				// capture noise flip labels every few seconds.
				useEffect(() => {
					const still = value.enabled && value.wallpaper && (value.source === "file" || value.source === "we") && state.kind === "image";
					// Force one fresh pass whenever the still image itself changes; the
					// freeze then holds until the next digest.
					if (typeof setLocalInkStatic === "function") setLocalInkStatic(still, true);
				}, [value.enabled, value.wallpaper, value.source, state.kind, state.url]);

				// "Raw wallpaper" switch: with the glass look off the wallpaper module
				// must show the picture as the wallpaper paints it, so the decorative
				// glass overlays (sheen, pointer halo, edge bevel) step aside.
				useEffect(() => {
					const root = document.documentElement;
					if (value.module === "wallpaper" && value.weGlass === false) root.dataset.lgWeGlass = "off";
					else delete root.dataset.lgWeGlass;
				}, [value.module, value.weGlass]);

				useEffect(() => {
					if (!webActive) return;
					const root = document.documentElement;
					root.dataset.lgWeb = "on";
					webLog(`mount dir=${value.webPath}`);
					// The shader canvas is opaque and sits above the frame; here the frame *is*
					// the wallpaper, so the renderer steps aside and the glass comes from the CSS
					// backdrop-filter on the panels instead of from the shader.
					liquidRef.current?.setPaused("web", true);
					const frame = document.createElement("iframe");
					frame.className = "lg-web-frame";
					frame.dataset.lgWeb = "frame";
					// The whole security boundary is this one attribute.
					frame.setAttribute("sandbox", "allow-scripts allow-pointer-lock");
					frame.setAttribute("referrerpolicy", "no-referrer");
					frame.setAttribute("tabindex", "-1");
					frame.setAttribute("aria-hidden", "true");
					document.body.appendChild(frame);
					webFrameRef.current = frame;
					// project.json values reach the page through the shim. Defaults are
					// injected into the document itself, overrides from the panel are
					// posted; a reload builds a new document, so resend after every load.
					const postProps = () => {
						const win = frame.contentWindow;
						if (!win) return;
						try {
							win.postMessage({ __lg: "props", props: webPropsRef.current }, "*");
						} catch (error) {}
					};
					// Opaque origin: postMessage is the only channel this page has.
					// Real system audio comes from bin/lg-audio.exe: the host runs as an
					// Electron utility process, so the electron module is absent and
					// getDisplayMedia() here is refused. The helper owns WASAPI, does the FFT
					// and prints 128 band levels; this loop forwards them to the frame. The
					// shim keeps its synthetic sweep until the first bins arrive, so a helper
					// that cannot start degrades instead of going flat.
					let loopback = null;
					const stopLoopback = () => {
						if (!loopback) return;
						if (loopback.timer) clearInterval(loopback.timer);
						if (loopback.clear) loopback.clear();
						if (loopback.controller) loopback.controller.abort();
						if (loopback.stopHost) fetch(`${API}/audio/stop`, { cache: "no-store" }).catch(() => {});
						if (loopback.stream) for (const track of loopback.stream.getTracks()) track.stop();
						if (loopback.ctx) loopback.ctx.close().catch(() => {});
						loopback = null;
						setAudio({ state: "idle", detail: "" });
						webLog("loopback: stopped");
					};
					const pushBins = (payload) => {
						const win = frame.contentWindow;
						if (!win || !payload) return;
						win.postMessage({ __lg: "audio", bins: payload }, "*");
					};
					const beginLoopback = async () => {
						if (loopback) return;
						setAudio({ state: "requesting", detail: "" });
						try {
							// A host that predates these routes answers 404 with an empty body, which
							// used to surface as "denied" and read like a permissions problem.
							// Tell the two apart instead of guessing.
							const probeResponse = await fetch(`${API}/audio/spectrum`, { cache: "no-store" });
							if (!probeResponse.ok) {
								webLog(`loopback: host route missing (${probeResponse.status}) - restart DSH to load it`);
								setAudio({ state: "stale", detail: String(probeResponse.status) });
								return;
							}
							const probe = await probeResponse.json();
							webLog(`loopback: spectrum ${probe.ok ? "live" : probe.running ? "warming" : "down"} ${probe.error || ""}`.trim());
							if (probe.ok || probe.running) {
								// Push first: the host writes a frame the instant the helper prints one,
								// so the page never waits for a poll slot. The 16 ms poller below is
								// only the fallback for a host that predates /audio/stream.
								const controller = new AbortController();
								let pollTimer = null;
								let streamed = false;
								let misses = 0;
								let closed = false;
								const readBins = (bins) => {
									if (!Array.isArray(bins) || !bins.length) return;
									streamed = true;
									misses = 0;
									pushBins(bins);
								};
								const startPolling = () => {
									if (pollTimer || closed || !frame.isConnected) return;
									webLog("loopback: falling back to 16 ms spectrum polling");
									pollTimer = setInterval(async () => {
										if (!frame.isConnected) return;
										try {
											const beat = await fetch(`${API}/audio/spectrum`, { cache: "no-store" }).then((r) => r.json());
											if (beat.ok && beat.bins) readBins(beat.bins);
											else if (++misses > 6) {
												webLog(`loopback: spectrum idle (${beat.error || "no data"})`);
												stopLoopback();
											}
										} catch (error) {
											if (++misses > 6) stopLoopback();
										}
									}, 16);
								};
								(async () => {
									try {
										const response = await fetch(`${API}/audio/stream`, { cache: "no-store", signal: controller.signal });
										if (!response.ok || !response.body) throw new Error(`status ${response.status}`);
										const reader = response.body.getReader();
										const decoder = new TextDecoder();
										let buffer = "";
										for (;;) {
											const { value, done } = await reader.read();
											if (done) break;
											buffer += decoder.decode(value, { stream: true });
											let cut = buffer.indexOf("\n\n");
											while (cut >= 0) {
												const block = buffer.slice(0, cut);
												buffer = buffer.slice(cut + 2);
												cut = buffer.indexOf("\n\n");
												const line = block.split("\n").find((row) => row.indexOf("data: ") === 0);
												if (!line) continue;
												try {
													const beat = JSON.parse(line.slice(6));
													if (beat && beat.bins) readBins(beat.bins);
												} catch (error) {
													// A half-written frame is skipped; the next one is already in flight.
												}
											}
										}
									} catch (error) {
										if (!controller.signal.aborted) webLog(`loopback: stream ended (${(error && error.message) || error})`);
									}
									startPolling();
								})();
								const guard = setTimeout(() => { if (!streamed) startPolling(); }, 700);
								loopback = {
									stopHost: true,
									controller,
									clear: () => {
										closed = true;
										clearTimeout(guard);
										if (pollTimer) clearInterval(pollTimer);
										pollTimer = null;
									}
								};
								setAudio({ state: "live", detail: "system loopback" });
								webLog("loopback: streaming from lg-audio.exe bins=128 via /audio/stream");
								return;
							}
							// No helper on disk: fall back to Chromium's own loopback.
							const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
							const tracks = stream.getAudioTracks();
							for (const track of stream.getVideoTracks()) { track.stop(); stream.removeTrack(track); }
							webLog(`loopback: tracks audio=${tracks.length}`);
							if (!tracks.length) { stream.getTracks().forEach((t) => t.stop()); return; }
							const AudioCtx = window.AudioContext || window.webkitAudioContext;
							const ctx = new AudioCtx();
							if (ctx.state === "suspended") await ctx.resume().catch(() => {});
							const source = ctx.createMediaStreamSource(new MediaStream(tracks));
							const analyser = ctx.createAnalyser();
							analyser.fftSize = 256;
							analyser.smoothingTimeConstant = 0.72;
							source.connect(analyser);
							const bins = new Uint8Array(analyser.frequencyBinCount);
							const payload = new Array(bins.length);
							const timer = setInterval(() => {
								analyser.getByteFrequencyData(bins);
								for (let i = 0; i < bins.length; i += 1) payload[i] = bins[i] / 255;
								pushBins(payload);
							}, 16);
							loopback = { stream, ctx, timer };
							setAudio({ state: "live", detail: `${bins.length} bins` });
							webLog(`loopback: streaming fft=256 bins=${bins.length}`);
						} catch (error) {
							webLog(`loopback failed: ${String((error && error.message) || error)}`);
							setAudio({ state: "denied", detail: String((error && error.message) || error) });
						}
					};
					audioControl.start = beginLoopback;
					audioControl.stop = stopLoopback;

					// The page reports its own backdrop colour; that beats guessing from
					// the desktop capture, which for a web wallpaper is somebody else.
					const adoptSurface = (text) => {
						if (value.source !== "web") return;
						// The author's own preview image is a render of the picture; the page's
						// body colour is not (a canvas wallpaper clears to #000 and paints over
						// it). When a preview exists it decides the ink, so this report is
						// ignored instead of flipping the page to white on a light wallpaper.
						if (webPreviewRef.current) {
							webLog(`ink sample <- page surface skipped, preview decides: ${text}`);
							return;
						}
						const match = /rgba?\(([^)]+)\)/.exec(String(text || ""));
						if (!match) return;
						const parts = match[1].split(",").map((n) => Number(n));
						const alpha = parts.length > 3 ? parts[3] : 1;
						if (!Number.isFinite(parts[0]) || alpha < 0.5) return;
						const lum = relativeLum(parts[0], parts[1], parts[2]);
						onInk({ lum, content: lum }, "page");
						webLog(`ink sample <- page surface ${text} lum=${lum.toFixed(3)}`);
					};
					const onFrameMessage = (event) => {
						if (!frame.contentWindow || event.source !== frame.contentWindow) return;
						const data = event.data;
						if (!data || data.__lg !== "frame") return;
						webLog(`frame ${data.kind}: ${data.text}`);
						if (data.kind === "audio") beginLoopback();
						if (data.kind === "surface") adoptSurface(data.text);
					};
					window.addEventListener("message", onFrameMessage);
					
					// ?lgpanel=1 asks the shim to leave the wallpaper's own control drawer
					// open; by default the shim seeds it shut (see host/web-frame.js).
					const source = `${API}/web/index.html${value.wePanel ? "?lgpanel=1" : ""}`;
					let disposed = false;
					let loaded = false;
					let paused = false;
					let watchdog = 0;
					const fail = (reason) => {
						if (disposed) return;
						const preview = value.webPreview;
						setSettings(preview ? { source: "file", filePath: preview, wallpaper: true } : { source: "desktop" });
						setNotice(translate("weWebFailed"));
						if (reason) reportClientError(`web wallpaper: ${reason}`);
						webLog(`fail: ${reason}`);
					};
					watchdog = setTimeout(() => { webLog("watchdog: no load event in 5 s"); if (!loaded) fail("no load event in 5 s"); }, 5000);
					frame.addEventListener("load", () => {
						webLog(`load event src=${frame.getAttribute("src") || ""}`);
						try {
							webLog(`frame location readable? ${frame.contentWindow.location.href}`);
						} catch (error) {
							// Expected: the frame is opaque-origin, so even reading this is refused.
							webLog(`opaque origin confirmed: ${String((error && error.message) || error)}`);
						}
						if (disposed) return;
						if (frame.getAttribute("src") === "about:blank") return;
						loaded = true;
						clearTimeout(watchdog);
						postProps();
						setTimeout(postProps, 250);
						setTimeout(postProps, 1200);
					});
					fetch(`${API}/web/open?dir=${encodeURIComponent(value.webPath)}`, { cache: "no-store" })
						.then((response) => response.json())
						.then((data) => {
							webLog(`open ${data && data.ok === true ? "ok" : "refused"} ${JSON.stringify(data && (data.error || data.root || ""))}`);
							if (disposed) return;
							if (!data || data.ok !== true) {
								fail(String((data && data.error) || "open failed"));
								return;
							}
							frame.src = source;
						})
						.catch((error) => fail(String((error && error.message) || error)));
					
					// Same rule as the shader: a hidden or unfocused window must not leave an
					// animation running off-screen. Tearing the document down is cheaper than
					// pausing it, and it also stops any audio the page started on its own —
					// but a wallpaper that reloads on every alt-tab restarts its whole scene
					// (models, splash, audio) for a glance at another window. Give it a grace
					// period: quick switches just leave it running, a real absence tears it down.
					const TEARDOWN_MS = 20000;
					let teardown = 0;
					let torn = false;
					const sync = () => {
						const hidden = document.visibilityState === "hidden" || !document.hasFocus();
						if (hidden === paused) return;
						paused = hidden;
						if (hidden) {
							clearTimeout(teardown);
							teardown = setTimeout(() => {
								teardown = 0;
								if (document.visibilityState !== "hidden" && document.hasFocus()) return;
								if (frame.getAttribute("src") === "about:blank") return;
								torn = true;
								frame.src = "about:blank";
								webLog(`hidden ${Math.round(TEARDOWN_MS / 1000)}s: frame -> about:blank`);
							}, TEARDOWN_MS);
						} else {
							clearTimeout(teardown);
							teardown = 0;
							if (torn && loaded) {
								torn = false;
								webLog("visible again: reloading the frame");
								frame.src = source;
							}
						}
					};
					document.addEventListener("visibilitychange", sync);
					window.addEventListener("blur", sync);
					window.addEventListener("focus", sync);
					const timer = setInterval(sync, 900);
					sync();
					return () => {
						disposed = true;
						clearTimeout(watchdog);
						clearTimeout(teardown);
						clearInterval(timer);
						document.removeEventListener("visibilitychange", sync);
						window.removeEventListener("blur", sync);
						window.removeEventListener("focus", sync);
						stopLoopback();
						window.removeEventListener("message", onFrameMessage);
						frame.remove();
						if (webFrameRef.current === frame) webFrameRef.current = null;
						root.dataset.lgWeb = "off";
						liquidRef.current?.setPaused("web", false);
					};
				}, [webActive, value.webPath, value.webPreview, value.wePanel]);

				// Panel edits go out the same channel the shim listens on. It applies them
				// on arrival, so a slider moves the wallpaper on the next animation frame.
				useEffect(() => {
					webPropsRef.current = (value.wpProps && value.wpProps[wallpaperPropKey]) || {};
					const frame = webFrameRef.current;
					const win = frame && frame.contentWindow;
					if (!win) return;
					try {
						win.postMessage({ __lg: "props", props: webPropsRef.current }, "*");
					} catch (error) {}
				}, [webActive, wallpaperPropKey, value.wpProps]);

				// The wallpaper's own scheme decides which pane we paint, and the pane is
				// the opposite of it. A live web wallpaper is an opaque frame, so its
				// preview image is the only honest read of the picture; a wallpaper built
				// around a light/dark switch (音域回响) also exposes that switch as a
				// boolean property, and the property wins over the preview, which is only
				// ever a render of the author's default scheme.
				useEffect(() => {
					if (!yuyuScheme && (!autoInvert || colorMode !== "auto")) return;
					const props = (value.wpProps && value.wpProps[wallpaperPropKey]) || {};
					let next = "";
					let who = "";
					for (const key of Object.keys(props)) {
						const flag = props[key];
						if (typeof flag === "boolean" && /light|day|bright/i.test(key)) { next = flag ? "light" : "dark"; who = "prop:" + key + "=" + flag; break; }
					}
					if (!next) {
						const lum = inkInfo ? (inkInfo.content ?? inkInfo.lum) : null;
						if (lum === null || !Number.isFinite(lum)) return;
						// Hysteresis: the sample moves with the picture, the pane must not.
						next = lum >= (wallModeRef.current === "light" ? 0.42 : 0.5) ? "light" : "dark";
						who = "lum:" + lum.toFixed(3) + " + b:" + Number(inkInfo.busy ?? 0).toFixed(3);
					}
					if (next === wallModeRef.current) return;
					wallModeRef.current = next;
					setWallMode(next);
					webLog(`wallpaper scheme ${next} (${who}) -> ${next === "light" ? "dark" : "light"} glass`);
					console.warn(`[lg] wallpaper scheme ${next} via ${who}`);
				}, [value.wpProps, wallpaperPropKey, inkInfo, autoInvert, colorMode, yuyuScheme]);

				// adoptSurface runs from a message handler created once, so it reads this
				// ref instead of a possibly stale render value.
				useEffect(() => {
					webPreviewRef.current = String(value.webPreview || "");
					const webBackdrop = Boolean(value.enabled && value.wallpaper && value.source === "web");
					if (!webBackdrop) previewLockRef.current = false;
					webBackdropRef.current = webBackdrop;
				}, [value.webPreview, value.enabled, value.wallpaper, value.source]);

				// A web wallpaper renders in an opaque-origin frame, so neither the
				// shader nor this page can read a single pixel of it. The wallpaper's
				// own preview image is the only honest sample available, and it is
				// what the automatic ink decision gets whenever the source is a page.
				useEffect(() => {
					if (!value.enabled || !value.wallpaper || value.source !== "web") return undefined;
					const preview = String(value.webPreview || "");
					if (!preview) return undefined;
					let disposed = false;
					(async () => {
						try {
							const url = `${API}/wallpaper?source=file&path=${encodeURIComponent(preview)}`;
							const response = await fetch(url, { cache: "no-store" });
							if (!response.ok) throw new Error(`HTTP ${response.status}`);
							const bitmap = await createImageBitmap(await response.blob());
							if (disposed) {
								bitmap.close?.();
								return;
							}
							const sample = measureInk(bitmap);
							bitmap.close?.();
							if (sample && !isBlackSwap(sample)) onInk(sample, "preview");
							webLog(`ink sample <- preview ${sample ? Math.round(sample.lum * 100) : 0}%`);
						} catch (error) {
							webLog(`ink preview failed: ${String((error && error.message) || error)}`);
						}
					})();
					return () => {
						disposed = true;
					};
				}, [value.enabled, value.wallpaper, value.source, value.webPreview, onInk]);

				// The playlist lives in settings; the audio bus owns the <audio> element
				// so it keeps playing while the settings page is closed.
				useEffect(() => {
					audioSync(value.audio);
				}, [value.audio]);

				// Report guard-state transitions (mode/scale/fps/pause set) so the
				// host's lastClientError doubles as a live perf log during testing.
				useEffect(() => {
					let last = "";
					const timer = setInterval(() => {
						try {
							const stats = activeRenderer?.stats() ?? null;
							// The stored values (not the render-time snapshot) so a stale
							// or overridden setting can be spotted from the host log.
							const live = getSettings();
							// The token layer re-applies on the quantised sample, so report
							// the quantised one: a diagnostics reader then sees exactly
							// what drove the palette.
							const sample = inkRef.current;
							// The tokens actually applied, so readability problems can be
							// diagnosed from the host log instead of a DevTools session.
							// Only the guard state, never the counters: `frames` grows on
							// every frame, so including it made the signature change once a
							// second and turned this into a permanent HTTP log stream.
							const stable = stats
								? {
										mode: stats.mode,
										scale: stats.scale,
										fps: stats.fps,
										paused: stats.paused,
										focus: stats.focus,
										vis: stats.vis,
										vp: stats.vp,
										dpr: stats.dpr
									}
								: null;
							const signature = JSON.stringify({
								degrade,
								stats: stable,
								build: CLIENT_BUILD,
								ink: sample ? { c: sample.content, b: sample.busy } : null,
								label: getComputedStyle(document.body).getPropertyValue("--dsw-alias-label-primary").trim(),
								surface: getComputedStyle(document.body).getPropertyValue("--dsw-alias-bg-base").trim(),
								veil: live.veil,
								tint: live.tint,
								mode: live.ink,
								capture: { lum: blackWatch.last, refused: blackWatch.skips },
								settings: {
									blur: live.blur,
									flow: live.flow,
									refreshSec: live.refreshSec,
									dim: live.dim,
									fps: live.fps,
									preset: live.preset,
									renderMode: live.renderMode
								}
							});
							if (signature === last) return;
							if (reportClientError(`perf: ${signature}`, true)) last = signature;
						} catch {
							/* ignore */
						}
					}, 1000);
					return () => clearInterval(timer);
				}, [degrade, value.tint]);

				// DSH's own shell paints a full-viewport slab on top of every glass
				// layer: the frame element carries a hard-coded
				// "background: var(--dsw-alias-bg-base)", and inside the app root that
				// alias resolves to the theme's opaque #f9fafb even though the glass
				// tokens are applied on body. An opaque box at z-index 0, in the same
				// stacking context as the canvas at z-index -2, hides the entire
				// backdrop while every style probe still reads healthy -- the window
				// looks exactly like the plugin is not installed. Strip the fill from
				// any full-viewport opaque shell (never the canvas, never the web
				// frame, never a position:fixed dialog) and report the hit on the
				// "hw:" channel, which the perf samples do not overwrite.
				useEffect(() => {
					const alphaOf = (css) => {
						const match = /rgba?\(([^)]+)\)/.exec(String(css || ""));
						if (!match) return 0;
						const parts = match[1].split(",").map((piece) => Number(piece.trim()));
						return parts.length > 3 ? parts[3] : 1;
					};
					const tagOf = (el) => {
						const cls = String(el.className || "").split(" ")[0].slice(0, 20);
						return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (cls ? "." + cls : "");
					};
					const strip = () => {
						const out = [];
						const viewport = innerWidth * innerHeight;
						const shells = [];
						const collect = (node, depth) => {
							if (!node || depth > 3 || shells.length > 300) return;
							shells.push(node);
							for (const child of node.children) collect(child, depth + 1);
						};
						collect(document.getElementById("root"), 0);
						for (const node of shells) {
							const rect = node.getBoundingClientRect();
							if (rect.width * rect.height < viewport * 0.9) continue;
							const style = getComputedStyle(node);
							if (style.position === "fixed") continue;
							if (alphaOf(style.backgroundColor) < 0.85) continue;
							// Read the colour BEFORE mutating: the style object is live.
							const before = style.backgroundColor;
							node.style.setProperty("background-color", "transparent", "important");
							out.push(tagOf(node) + "|" + before);
							if (out.length >= 4) break;
						}
						return out;
					};
					const report = (stripped) => {
						try {
							const root = document.documentElement;
							const canvasEl = document.querySelector("canvas[data-liquid-glass]");
							const style = canvasEl ? getComputedStyle(canvasEl) : null;
							const chain = [];
							let node = document.elementFromPoint(Math.round(innerWidth * 0.5), Math.round(innerHeight * 0.5));
							while (node && chain.length < 6) {
								const cs = getComputedStyle(node);
								if (alphaOf(cs.backgroundColor) > 0.05) chain.push(tagOf(node) + "|" + cs.backgroundColor);
								node = node.parentElement;
							}
							reportClientError(
								"hw: shell " +
									JSON.stringify({
										en: root.dataset.lgEnabled ?? null,
										gl: root.dataset.lgWebgl ?? null,
										stripped,
										cv: style
											? {
													op: style.opacity,
													disp: style.display,
													z: style.zIndex,
													px: [canvasEl.width, canvasEl.height]
											  }
											: null,
										root: (() => {
											const el = document.getElementById("root");
											return el ? getComputedStyle(el).backgroundColor : null;
										})(),
										token: getComputedStyle(document.body).getPropertyValue("--dsw-alias-bg-base").trim(),
										chain: chain.join(" ^ ") || "none"
									}),
								true
							);
						} catch (error) {
							reportClientError("hw: shell failed " + String(error?.message ?? error), true);
						}
					};
					const early = setTimeout(() => strip(), 180);
					const late = setTimeout(() => {
						const stripped = strip();
						report(stripped);
					}, 1500);
					return () => {
						clearTimeout(early);
						clearTimeout(late);
					};
				}, []);

				useEffect(() => {
					// Overlay audit. The wallpaper sits at z-index -3; any viewport-sized
					// layer above it that paints a translucent wash is what reads as a fog
					// over the picture. Report the stack once, on the hw: channel.
					const timer = setTimeout(() => {
						try {
							const alphaOf = (css) => {
								const match = /rgba?\(([^)]+)\)/.exec(String(css || ""));
								if (!match) return /^#0{3,8}$/i.test(String(css || "").trim()) ? 0 : 1;
								const parts = match[1].split(",");
								return parts.length > 3 ? parseFloat(parts[3]) : 1;
							};
							const area = window.innerWidth * window.innerHeight;
							const found = [];
							const paint = (cs) => {
								const out = [];
								if (alphaOf(cs.backgroundColor) > 0.01) out.push(cs.backgroundColor.replace(/\s+/g, ""));
								if (cs.backgroundImage && cs.backgroundImage !== "none") out.push("img");
								if (cs.backdropFilter && cs.backdropFilter !== "none") out.push("bf:" + cs.backdropFilter);
								if (cs.filter && cs.filter !== "none") out.push("f:" + cs.filter);
								if (cs.mixBlendMode && cs.mixBlendMode !== "normal") out.push("mix:" + cs.mixBlendMode);
								if (Number(cs.opacity) < 0.999) out.push("op:" + cs.opacity);
								return out.join(" ");
							};
							for (const node of document.querySelectorAll("body *")) {
								if (found.length >= 8) break;
								const r = node.getBoundingClientRect();
								if (r.width < 32 || r.height < 32) continue;
								if (r.width * r.height < area * 0.9) continue;
								const cs = getComputedStyle(node);
								if (cs.display === "none" || cs.visibility === "hidden") continue;
								const sig = paint(cs);
								if (!sig) continue;
								found.push(node.tagName.toLowerCase() + "." + String(node.className || "").slice(0, 26) + "|" + cs.position + "|z" + cs.zIndex + "|" + sig);
							}
							const pseudo = (which) => {
								const cs = getComputedStyle(document.body, which);
								return which + " " + cs.display + " " + cs.opacity + " " + (cs.backgroundImage === "none" ? "-" : "img") + " " + cs.backgroundColor;
							};
							const root = document.documentElement;
							const frameEl = document.querySelector("iframe.lg-web-frame");
							const canvasEl = document.querySelector("canvas[data-liquid-glass]");
							const rootEl = document.getElementById("root");
							const rootCs = rootEl ? getComputedStyle(rootEl) : null;
							reportClientError(
								"hw: fog " +
									JSON.stringify({
										mod: value.module,
										src: value.source,
										inkv: value.ink,
										wm: wallMode || null,
										auto: value.autoInvert !== false ? 1 : 0,
										cm: value.colorMode,
										modes: mode,
										scheme: appliedMode,
										weGlass: value.weGlass,
										veil: value.veil,
										tint: value.tint,
										dim: value.dim,
										blur: value.blur,
										web: root.dataset.lgWeb ?? null,
										gl: root.dataset.lgWebgl ?? null,
										dp: root.dataset.lgDead ?? null,
										pb: pseudo("::before"),
										pa: pseudo("::after"),
										root: rootCs ? rootCs.backgroundColor + "|" + (rootCs.backdropFilter || "none") : null,
										frame: frameEl ? getComputedStyle(frameEl).zIndex : null,
										sc: (() => {
											const el = document.querySelector('[class*="_sidebarCol"]');
											if (!el) return null;
											const cs = getComputedStyle(el);
											return cs.backgroundColor + "|" + (cs.backdropFilter || "none");
										})(),
										cv: canvasEl ? getComputedStyle(canvasEl).opacity : null,
										ll: (() => {
											const el = document.querySelector(".lg-light");
											if (!el) return null;
											const cs = getComputedStyle(el);
											return cs.display + "|" + cs.opacity;
										})(),
										ra: rootEl ? getComputedStyle(rootEl, "::after").display + "|" + (getComputedStyle(rootEl, "::after").backgroundImage === "none" ? "none" : "img") : null,
										items: found
									}),
								true
							);
						} catch (error) {
							reportClientError("hw: fog failed " + String(error?.message ?? error), true);
						}
					}, 2600);
					return () => clearTimeout(timer);
				}, []);

				useEffect(() => {
					// Header audit. The brand row at the top of the sidebar is laid out by
					// the app, so when a logo and a version pill collide the only useful
					// evidence is the real geometry: report the boxes once on hw:.
					const timer = setTimeout(() => {
						try {
							const side = document.querySelector('[class*="_sidebarCol"]');
							if (!side) {
								reportClientError("hw: hdr missing", true);
								return;
							}
							const rows = [];
							const walk = (node, depth) => {
								if (!node || depth > 5 || rows.length >= 18) return;
								const rect = node.getBoundingClientRect();
								if (rect.bottom < 0 || rect.top > 150) return;
								const cs = getComputedStyle(node);
								const cls = String(node.className || "")
									.split(" ")
									.filter(Boolean)
									.map((name) => name.replace(/^.*_/, ""))
									.join(".")
									.slice(0, 24);
								rows.push(
									[
										node.tagName.toLowerCase().slice(0, 4) + (cls ? "." + cls : ""),
										Math.round(rect.left) + "," + Math.round(rect.top),
										Math.round(rect.width) + "x" + Math.round(rect.height),
										cs.position,
										cs.display,
										cs.overflow,
										cs.marginLeft + "/" + cs.marginRight,
										cs.paddingLeft
									].join("|")
								);
								for (const child of node.children) walk(child, depth + 1);
							};
							walk(side, 0);
							const sr = side.getBoundingClientRect();
							const own = getComputedStyle(side);
							const frost = getComputedStyle(side, "::before");
							reportClientError(
								"hw: hdr " +
									JSON.stringify({
										side: Math.round(sr.left) + "," + Math.round(sr.width),
										mod: document.documentElement.dataset.lgModule ?? null,
										fill: own.backgroundColor,
										ownBf: own.backdropFilter || "none",
										frostBf: frost.backdropFilter || "none",
										frostPos: frost.position + "|" + frost.inset,
										rows
									}),
								true
							);
						} catch (error) {
							reportClientError("hw: hdr failed " + String(error?.message ?? error), true);
						}
					}, 3000);
					return () => clearTimeout(timer);
				}, []);

				useEffect(() => {
					// Overlay audit: the user reported a wallpaper-sized picture sitting
					// on top of the conversation. Report what is actually painted on top
					// at a few points, plus every big media box, with its stacking data.
					const timer = setTimeout(() => {
						try {
							const describe = (el) => {
								if (!el) return "null";
								const cs = getComputedStyle(el);
								const rect = el.getBoundingClientRect();
								const cls = String(el.className || "")
									.split(" ")
									.filter(Boolean)
									.map((name) => name.replace(/^.*_/, ""))
									.join(".")
									.slice(0, 18);
								return (
									el.tagName.toLowerCase().slice(0, 4) +
									(cls ? "." + cls : "") +
									"|" +
									Math.round(rect.left) +
									"," +
									Math.round(rect.top) +
									" " +
									Math.round(rect.width) +
									"x" +
									Math.round(rect.height) +
									"|" +
									cs.position +
									"|z" +
									cs.zIndex +
									"|op" +
									cs.opacity
								);
							};
							const pts = [];
							for (const [fx, fy] of [[0.5, 0.5], [0.5, 0.32], [0.3, 0.45], [0.82, 0.5]]) {
								pts.push(fx + "," + fy + " => " + describe(document.elementFromPoint(Math.round(innerWidth * fx), Math.round(innerHeight * fy))));
							}
							const big = [];
							for (const el of document.body.querySelectorAll("iframe,img,video,canvas")) {
								const rect = el.getBoundingClientRect();
								if (rect.width * rect.height < innerWidth * innerHeight * 0.05) continue;
								big.push(describe(el));
								if (big.length >= 6) break;
							}
							const rootEl = document.getElementById("root");
							reportClientError(
								"hw: over " +
									JSON.stringify({
										vp: innerWidth + "x" + innerHeight,
										mod: document.documentElement.dataset.lgModule ?? null,
										web: document.documentElement.dataset.lgWeb ?? null,
										s: value.source,
										id: String(value.weId || ""),
										wp: String(value.webPath || "").slice(-10),
										wt: String(value.webTitle || "").slice(0, 20),
										fr: (() => {
											const el = document.querySelector(".lg-web-frame");
											return el ? String(el.getAttribute("src") || "") + "|" + el.style.cssText.slice(0, 60) : "none";
										})(),
										rootZ: rootEl ? getComputedStyle(rootEl).zIndex : null,
										pts,
										big
									}),
								true
							);
						} catch (error) {
							reportClientError("hw: over failed " + String(error?.message ?? error), true);
						}
					}, 3600);
					return () => clearTimeout(timer);
				}, []);

				useEffect(() => {
					// Contrast audit: the settings dialog pill and a queued message row both
					// came out as text and plate of the same polarity — unreadable, and no
					// static reading of the app CSS says which token did it. Measure the
					// painted pairs instead and report the ones under 3:1 with class names.
					const rgba = (css) => {
						const m = String(css).match(/rgba?\(([^)]+)\)/);
						if (!m) return null;
						const parts = m[1].split(/[,\s\/]+/).filter(Boolean).map(Number);
						if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return null;
						return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
					};
					const lum = (rgb) => {
						const f = (c) => {
							const v = c / 255;
							return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
						};
						return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
					};
					const over = (base, top) => {
						const a = top[3];
						return [top[0] * a + base[0] * (1 - a), top[1] * a + base[1] * (1 - a), top[2] * a + base[2] * (1 - a), 1];
					};
					// Returns the composited plate plus whether any ancestor actually painted
					// one. Text that sits straight on the wallpaper is not a token problem, and
					// treating the unplated area as near-black made every translucent row look
					// like a contrast bug — only judge pairs that have a real plate under them.
					const backdropOf = (el) => {
						const chain = [];
						for (let node = el; node; node = node.parentElement) chain.push(node);
						chain.reverse();
						let acc = [16, 18, 21, 1];
						let plated = false;
						let painted = 0;
						for (const node of chain) {
							const style = getComputedStyle(node);
							const bg = rgba(style.backgroundColor);
							if (bg && bg[3] > 0.01) { acc = over(acc, bg); plated = true; }
							// A gradient (or any image) cannot be composited from here, so a plate
							// that paints one is reported as unknown instead of judged wrong.
							if (style.backgroundImage && style.backgroundImage !== "none") painted += 1;
						}
						return { rgb: acc, plated: plated && painted === 0 };
					};
					const hex = (c) => "#" + c.slice(0, 3).map((n) => Math.round(n).toString(16).padStart(2, "0")).join("");
					const seen = new Set();
					let reports = 0;
					let pending = 0;
					const scan = () => {
						pending = 0;
						if (reports >= 4) return;
						const items = [];
						let scanned = 0;
						for (const el of document.body.querySelectorAll("*")) {
							if (++scanned > 3000) break;
							const hasText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
							if (!hasText) continue;
							const cs = getComputedStyle(el);
							if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.2) continue;
							const rect = el.getBoundingClientRect();
							if (rect.width < 8 || rect.height < 8) continue;
							const fg = rgba(cs.color);
							if (!fg || fg[3] < 0.2) continue;
							const plate = backdropOf(el);
							if (!plate.plated) continue;
							const bg = plate.rgb;
							const painted = over(bg, fg);
							const ratio = (Math.max(lum(painted), lum(bg)) + 0.05) / (Math.min(lum(painted), lum(bg)) + 0.05);
							if (ratio >= 3) continue;
							const cls = String(el.className || "").split(" ").filter(Boolean).map((n) => n.replace(/^.*_/, "")).join(".").slice(0, 24);
							const label = el.tagName.toLowerCase().slice(0, 4) + (cls ? "." + cls : "");
							const sig = label + "|" + hex(bg);
							if (seen.has(sig)) continue;
							seen.add(sig);
							items.push(label + "|" + cs.color + "|" + hex(bg) + "|" + ratio.toFixed(2));
							if (items.length >= 6) break;
						}
						if (!items.length) return;
						reports++;
						reportClientError("hw: cc " + JSON.stringify({ ink: document.documentElement.dataset.lgInk ?? null, items }), true);
					};
					const bump = () => {
						if (pending) return;
						pending = setTimeout(scan, 700);
					};
					const observer = new MutationObserver(bump);
					observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "aria-selected"] });
					const timer = setTimeout(bump, 1500);
					return () => {
						observer.disconnect();
						clearTimeout(timer);
						clearTimeout(pending);
					};
				}, []);

				useEffect(() => {
					// One small, local-only snapshot so the host can report whether the
					// glass actually mounted (and why not) without a DevTools session.
					try {
						const root = document.documentElement;
						const rootEl = document.getElementById("root");
						const rootStyle = rootEl ? getComputedStyle(rootEl) : null;
						const bodyBefore = getComputedStyle(document.body, "::before");
						reportClientError(`ready: ${CLIENT_BUILD} load=${LOAD_TAG} source=${value.source} surface=screen`, true);
						reportClientError(
							JSON.stringify({
								diag: 1,
								backend: value.renderMode,
								gpuApi: !!navigator.gpu,
								hw: { tier: hw.tier, renderer: hw.renderer, vendor: hw.vendor, webgpu: hw.webgpu },
								preset: value.preset,
								behind: value.behind,
								ink: value.ink,
								veil: value.veil,
								inkInfo: inkProbe.sample,
								enabled: root.dataset.lgEnabled ?? null,
								webgl: root.dataset.lgWebgl ?? null,
								suppressed: false,
								appsBehind: state.appsBehind === true,
								kind: state.kind ?? null,
								mode: root.dataset.lgMode ?? null,
								rootBackground: rootStyle?.backgroundColor ?? null,
								rootBackdrop: rootStyle?.backdropFilter || rootStyle?.webkitBackdropFilter || null,
								bodyBeforeImage: String(bodyBefore.backgroundImage || "").slice(0, 72),
								canvases: document.querySelectorAll("canvas").length,
								liquidCanvas: Boolean(document.querySelector("canvas[data-liquid-glass]")),
								viewport: [window.innerWidth, window.innerHeight, window.devicePixelRatio],
								lang: activeLang,
								sample: makeTranslate(activeLang)("section"),
								bodyToken: getComputedStyle(document.body).getPropertyValue("--dsw-alias-bg-base").trim(),
								perf: (() => {
									try {
										return activeRenderer?.stats() ?? null;
									} catch {
										return null;
									}
								})(),
								settings: value
							}),
							true
						);
						// Host-triggered closed-loop benchmark (`bench: N` in the plugin
						// config). It reports ms/frame after gl.finish(), which is the only
						// number that survives a headless / occluded window.
					} catch (error) {
						reportClientError(`diag: ${String(error?.stack ?? error)}`);
					}
				}, []);



				// Kept out of the mount effect above so it reads the live wallpaper
				// state (the texture only exists once the first frame arrived).
				useEffect(() => {
					const frames = Number(state.bench) || 0;
					if (!frames) return undefined;
					let tries = 0;
					const timer = setInterval(() => {
						tries += 1;
						const renderer = activeRenderer;
						if (!renderer) return;
						if (!renderer.hasTexture()) {
							if (tries > 40) clearInterval(timer);
							return;
						}
						clearInterval(timer);
						try {
							Promise.resolve(renderer.benchmark?.(frames))
								.then((result) => {
									if (result) reportClientError(`bench: ${JSON.stringify(result)}`, true);
								})
								.catch((error) => reportClientError(`bench: failed ${String(error?.message ?? error)}`, true));
						} catch (error) {
							reportClientError(`bench: failed ${String(error?.message ?? error)}`, true);
						}
					}, 700);
					return () => clearInterval(timer);
				}, [state.bench]);

				return h(
					Fragment,
					null,
					h("style", { "data-liquid-glass": "true" }, CSS),
					value.enabled ? h("div", { className: "lg-light", "data-liquid-glass": "light" }) : null,
					notice || degrade !== "webgl"
						? h(
								"div",
								{ className: "lg-warn", "data-degrade": degrade, "data-liquid-glass": "warn" },
								h("span", { className: "lg-warn-text" }, notice || t("staticMode")),
								degrade !== "webgl"
									? h(
											"button",
											{
												type: "button",
												className: "lg-button",
												onClick: () => {
													setNotice("");
													setDegrade("webgl");
													setWebglEpoch((epoch) => epoch + 1);
													if (!value.enabled) setSettings({ enabled: true });
												}
											},
											t("retry")
										)
									: null,
								h(
									"button",
									{ type: "button", className: "lg-button", onClick: () => setNotice("") },
									t("noticeClose")
								)
							)
						: null
				);
			}

			// Everything a remote tester's log should carry about the page. Kept
			// small enough to ride the export URL as a query parameter.
			const clientSnapshot = (settings, perf) => {
				const root = document.documentElement;
				const style = getComputedStyle(document.body);
				const token = (name) => style.getPropertyValue(name).trim();
				const canvas = document.querySelector("canvas[data-liquid-glass]");
				const canvasStyle = canvas ? getComputedStyle(canvas) : null;
				let stored = "";
				try {
					stored = localStorage.getItem(STORAGE_KEY) ?? "";
				} catch {
					stored = "";
				}
				return {
					build: CLIENT_BUILD,
					load: LOAD_TAG,
					ua: navigator.userAgent,
					lang: navigator.language,
					vp: [innerWidth, innerHeight],
					dpr: devicePixelRatio,
					screen: [screen.width, screen.height],
					vis: document.visibilityState,
					flags: { ...root.dataset },
					canvas: canvas
						? { w: canvas.width, h: canvas.height, op: canvasStyle.opacity, disp: canvasStyle.display, z: canvasStyle.zIndex }
						: null,
					frame: Boolean(document.querySelector("[data-lg-web='frame']")),
					token: {
						base: token("--dsw-alias-bg-base"),
						label: token("--dsw-alias-label-primary"),
						sidebar: token("--dsw-specific-sidebar-fill"),
						lgSidebar: token("--lg-sidebar-fill"),
						surface: token("--lg-surface"),
						caret: token("--lg-caret")
					},
					perf,
					settings,
					stored
				};
			};
			const copyText = (text) => {
				try {
					if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
				} catch {
					// Fall through to the selection trick.
				}
				try {
					const area = document.createElement("textarea");
					area.value = text;
					area.style.position = "fixed";
					area.style.opacity = "0";
					document.body.appendChild(area);
					area.select();
					document.execCommand("copy");
					area.remove();
				} catch {
					// Nothing else to try.
				}
				return Promise.resolve();
			};
			const saveText = (text, name) => {
				try {
					const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
					const link = document.createElement("a");
					link.href = url;
					link.download = name;
					link.style.display = "none";
					document.body.appendChild(link);
					link.click();
					link.remove();
					setTimeout(() => URL.revokeObjectURL(url), 4000);
					return true;
				} catch {
					return false;
				}
			};

			// elysia395's settings are read-only here. Labels are deliberately local
			// to this panel: a future elysia build may add a key we do not know, and
			// that key must still appear with its raw name instead of disappearing.
			const ELYSIA_GROUP_IDS = ["look", "playback", "glass", "library", "other"];
			const ELYSIA_GROUP_LABELS = {
				look: "elysiaGroupLook",
				playback: "elysiaGroupPlayback",
				glass: "elysiaGroupGlass",
				library: "elysiaGroupLibrary",
				other: "elysiaGroupOther"
			};
			const ELYSIA_PERCENT = new Set([
				"backgroundBrightness", "backgroundContrast", "backgroundSaturate", "wallpaperOpacity",
				"glassAlpha", "sidebarAlpha", "sidebarContentAlpha"
			]);
			const ELYSIA_PX = new Set(["blur", "wallpaperBlur", "sidebarBlur", "capsuleBlur", "titlebarBlur"]);
			const ELYSIA_MULT = new Set(["playbackRate"]);

			function elysiaLabel(key, lang) {
				const label = dictFor(lang)["elysiaLabel_" + key];
				return label || key;
			}

			function elysiaValue(item, lang, t) {
				if (!item) return "—";
				if (item.kind === "boolean") return item.value ? t("elysiaOn") : t("elysiaOff");
				if (item.kind === "count") return String(Number(item.value) || 0);
				if (item.kind === "list") {
					if (!item.value) return "—";
					return item.count > 8 ? item.value + " +" + (item.count - 8) : item.value;
				}
				if (item.kind === "number") {
					const number = Number(item.value);
					if (!Number.isFinite(number)) return "—";
					if (item.key === "fpsCap") return number === 0 ? "∞" : number + " fps";
					if (item.key === "sceneLiveFps") return number + " fps";
					if (item.key === "liveBootDelay" || item.key === "switchTransitionSpeed") return number + " ms";
					if (ELYSIA_MULT.has(item.key)) return number + "×";
					if (ELYSIA_PX.has(item.key)) return number + " px";
					if (ELYSIA_PERCENT.has(item.key)) return number <= 100 ? number + "%" : String(number);
					if (item.key === "scrim" || item.key === "border") return number <= 1 ? Math.round(number * 100) + "%" : String(number);
					if (item.key === "videoVolume") return number <= 1 ? Math.round(number * 100) + "%" : String(number);
					return String(number);
				}
				return item.value === "" || item.value === null || item.value === undefined ? "—" : String(item.value);
			}

			function elysiaIsColor(value) {
				return typeof value === "string" && /^#[0-9a-f]{3,8}$/i.test(value.trim());
			}

			function elysiaTime(value, lang) {
				const time = Number(value);
				if (!time) return "—";
				try {
					return new Date(time).toLocaleString(lang || undefined, { hour12: false });
				} catch {
					return "—";
				}
			}

			function elysiaGroupNodes(snapshot, lang, t) {
				const items = snapshot && Array.isArray(snapshot.items) ? snapshot.items : [];
				return ELYSIA_GROUP_IDS.map((id) => {
					const list = items.filter((item) => item && item.group === id);
					if (!list.length) return null;
					return h(
						"div",
						{ className: "lg-elysia-group", key: id },
						h("h3", { className: "lg-elysia-group-title" }, t(ELYSIA_GROUP_LABELS[id])),
						h(
							"div",
							{ className: "lg-elysia-rows" },
							list.map((item) =>
								h(
									"div",
									{ className: "lg-row lg-elysia-row", key: item.key },
									h("span", { className: "lg-elysia-key" }, elysiaLabel(item.key, lang)),
									h(
										"span",
										{ className: "lg-elysia-val" },
										item.colorPair
											? h(
													"span",
													{ className: "lg-elysia-swatch" },
													h("i", { style: { background: item.colorPair.light } }),
													h("i", { style: { background: item.colorPair.dark } })
												)
											: null,
										h("span", null, elysiaValue(item, lang, t))
									)
								)
							)
						)
					);
				});
			}

			function elysiaMetaFacts(status, lang, t) {
				const settings = (status && status.settings) || {};
				const rows = [
					[t("version"), status && status.version ? String(status.version) : settings.version ? String(settings.version) : "—"],
					[t("elysiaProfile"), status && status.profile ? String(status.profile) : "—"],
					[t("elysiaConfig"), settings.path ? String(settings.path) : "—"],
					[t("elysiaWallpaper"), settings.wallpaperId ? String(settings.wallpaperId) : "—"],
					[t("elysiaItems"), settings.available ? String(settings.shown) : "—"],
					[t("elysiaUpdated"), elysiaTime(settings.updatedAt, lang)]
				];
				return rows.map(([label, value]) =>
					h("div", { className: "lg-fact", key: label }, h("dt", null, label), h("dd", null, value))
				);
			}

			/*
			 * elysia395's own settings section is registered on DSH's
			 * "settings.section" slot under id "wallpaper-engine". Instead of
			 * mirroring its form (and drifting from it on every upstream release)
			 * we render that registered component here. It keeps its own store,
			 * its own fetch calls and its own write path, so every edit made here
			 * is a real edit of elysia's config. The slot may be declared after
			 * this panel mounts, so we subscribe and re-read on change.
			 */
			/*
			 * Third-party panel, untrusted tree: contain a render failure inside this
			 * card instead of taking the whole settings page down with it.
			 */
			class ElysiaPanelBoundary extends React.Component {
				constructor(props) {
					super(props);
					this.state = { failure: "" };
				}
				static getDerivedStateFromError(cause) {
					return { failure: String((cause && cause.message) || cause) };
				}
				componentDidCatch(cause) {
					try {
						reportClientError("elysia panel: " + ((cause && cause.stack) || cause), true);
					} catch {
						/* reporting must never throw out of the boundary */
					}
				}
				render() {
					if (this.state.failure) return this.props.fallback(this.state.failure);
					return this.props.children;
				}
			}

			function ElysiaSettingsPanel() {
				const [entry, setEntry] = useState(null);
				const [error, setError] = useState("");
				const [searched, setSearched] = useState(false);
				const [attempt, setAttempt] = useState(0);
				const lang = useLang();
				const t = makeTranslate(lang);
				useEffect(() => {
					let alive = true;
					let unsubscribe = null;
					const read = () => {
						if (!alive) return;
						let found = null;
						let failure = "";
						try {
							const entries =
								ctx.slots && typeof ctx.slots.entriesOfSlot === "function"
									? ctx.slots.entriesOfSlot("settings.section") || []
									: [];
							const hit = entries.find((item) => item && item.options && item.options.id === "wallpaper-engine");
							if (hit && hit.component) found = hit.component;
						} catch (cause) {
							failure = String((cause && cause.message) || cause);
						}
						if (!alive) return;
						setSearched(true);
						setError(failure);
						setEntry((prev) => {
							if (prev && prev.Component === found) return prev;
							return found ? { Component: found } : null;
						});
					};
					read();
					try {
						if (ctx.slots && typeof ctx.slots.subscribe === "function") {
							unsubscribe = ctx.slots.subscribe("settings.section", read);
						}
					} catch (cause) {
						if (alive) setError(String((cause && cause.message) || cause));
					}
					return () => {
						alive = false;
						try {
							if (unsubscribe) unsubscribe();
						} catch {
							/* a disposed slot registry cannot unsubscribe us */
						}
					};
				}, [attempt]);
				return h(
					"section",
					{ className: "lg-group lg-elysia-embed" },
					entry
						? h(
								ElysiaPanelBoundary,
								{
									key: "elysia-boundary-" + attempt,
									fallback: (failure) =>
										h(
											"div",
											{ className: "lg-elysia-wait" },
											h("p", { className: "lg-group-hint", "data-warn": "on" }, t("elysiaPanelError") + " " + failure),
											h(
												"div",
												{ className: "lg-actions" },
												h("button", { type: "button", className: "lg-button", onClick: () => setAttempt((value) => value + 1) }, t("elysiaRefresh"))
											)
										)
								},
								h(entry.Component, { key: "elysia-settings" })
							)
						: h(
								"div",
								{ className: "lg-elysia-wait" },
								h("p", { className: "lg-group-hint" }, t(searched ? "elysiaPanelMissing" : "elysiaPanelLoading")),
								error ? h("p", { className: "lg-group-hint", "data-warn": "on" }, t("elysiaPanelError") + " " + error) : null,
								h(
									"div",
									{ className: "lg-actions" },
									h("button", { type: "button", className: "lg-button", onClick: () => setAttempt((value) => value + 1) }, t("elysiaRefresh"))
								)
							)
				);
			}

			function SettingsPanel() {
				const value = useSettings();
				const state = useWallpaper();
				const lang = useLang();
				const translate = makeTranslate(lang);
				const t = (key) => translate(key);
				const [perf, setPerf] = useState(null);
				const [update, setUpdate] = useState(null);
				const [tab, setTab] = useState(null);
				const [log, setLog] = useState(null);
				const checkUpdates = useCallback((force) => {
					setUpdate((prev) => ({ ...(prev ?? {}), loading: true, error: "" }));
					fetch(`${API}/update${force ? "?force=1" : ""}`)
						.then((response) => response.json())
						.then((data) =>
							setUpdate({ loading: false, data, error: data && data.ok === false ? String(data.error ?? "failed") : "" })
						)
						.catch((error) => setUpdate({ loading: false, data: null, error: String((error && error.message) || error) }));
				}, []);
				useEffect(() => {
					checkUpdates(false);
				}, [checkUpdates]);
				// One press, one file: the panel collects the page, the host adds
				// everything it knows and writes the result to disk. POST because a
				// diagnostic export must not be triggerable by a plain GET.
				const exportLog = useCallback(() => {
					setLog({ loading: true });
					const snapshot = clientSnapshot(value, perf);
					fetch(`${API}/log/export`, {
						method: "POST",
						headers: { "content-type": "application/json" },
						credentials: "same-origin",
						body: JSON.stringify(snapshot)
					})
						.then((response) => response.json())
						.then((data) => {
							if (!data || data.ok === false) throw new Error(String((data && data.error) || "export failed"));
							setLog({ loading: false, path: String(data.path ?? ""), text: String(data.text ?? ""), hostOnly: false });
						})
						.catch((error) => {
							const text = "DSH Theme Engine — client-only snapshot\n\n" + JSON.stringify(snapshot, null, 2);
							saveText(text, "dsh-theme-engine-client.txt");
							setLog({
								loading: false,
								path: "",
								text,
								error: String((error && error.message) || error),
								hostOnly: true
							});
						});
				}, [value, perf]);
				const copyLog = useCallback(() => {
					const text = String((log && log.text) || "");
					copyText(text).then(() => setLog((prev) => ({ ...(prev ?? {}), copied: true })));
				}, [log]);
				useEffect(() => {
					let timer = null;
					const stop = () => {
						if (timer !== null) {
							clearInterval(timer);
							timer = null;
						}
					};
					const read = () => {
						if (document.hidden) return;
						try {
							setPerf(activeRenderer?.stats() ?? null);
						} catch {
							setPerf(null);
						}
					};
					const start = () => {
						stop();
						if (document.hidden) return;
						read();
						timer = setInterval(read, 1000);
					};
					const onVisibility = () => {
						if (document.hidden) stop();
						else start();
					};
					start();
					document.addEventListener("visibilitychange", onVisibility);
					return () => {
						stop();
						document.removeEventListener("visibilitychange", onVisibility);
					};
				}, []);
				const modeText = perf
					? perf.mode === "running"
						? t("running")
						: perf.mode === "idle"
							? t("idleState")
							: perf.mode === "paused"
								? t("pausedState")
								: t("frozen")
					: t("frozen");
				const statusText =
					state.status === "ready" ? t("ready") : state.status === "off" ? t("off") : state.status === "error" ? t("error") : t("missing");
				const currentBuild = (update && update.data && update.data.current) || CLIENT_BUILD;
				const compareBuild = (left, right) => {
					const parse = (value) => {
						const match = String(value ?? "").match(/(\d{2})\.(\d{1,2})\.(\d{1,2})[.\-](\d+)/);
						return match ? match.slice(1).map(Number) : null;
					};
					const a = parse(left);
					const b = parse(right);
					if (!a || !b) return 0;
					for (let index = 0; index < 4; index += 1) if (a[index] !== b[index]) return a[index] - b[index];
					return 0;
				};
				const channelState = (channel) => {
					const info = update && update.data && update.data.channels ? update.data.channels[channel] : null;
					if (!info) return t("checking");
					if (info.error) {
						if (info.error === "not-found") return t("updateNotPublished");
						if (info.error === "timeout") return t("updateTimeout");
						if (info.error === "unreachable") return t("updateUnreachable");
						return t("updateFailed");
					}
					return compareBuild(info.latest, currentBuild) > 0
						? `${t("updateAvailable")} · ${info.latest}`
						: `${t("updateUpToDate")} · ${info.latest}`;
				};
				const moduleValue = value.module ?? "glass";
				const focusValue = value.islandFocus ?? DEFAULT_SETTINGS.islandFocus;
				const materialValue = value.islandMaterial ?? DEFAULT_SETTINGS.islandMaterial;
			const weatherCityValue = value.islandWeatherCity ?? DEFAULT_SETTINGS.islandWeatherCity;
				const updateMaterial = (patch) => setSettings({ islandMaterial: { ...materialValue, ...patch } });
				const layoutValue = value.islandLayout ?? DEFAULT_SETTINGS.islandLayout;
				const updateLayout = (patch) => setSettings({ islandLayout: { ...layoutValue, ...patch } });
				// `tab` is view-only: island and the plugin manager are not background
				// modules, so they must not overwrite settings.module.
				const tabValue = tab ?? moduleValue;
				// Mirrors the renderer's engineActive decision: a WWGL scene is
				// composited at native output, so its card must not offer an upscaler
				// or SSAA that the renderer is going to override.
				const sceneNative =
					value.enabled && value.wallpaper && value.module !== "elysia" && value.source === "we" && value.weEngine === true && Boolean(value.weId);
				const chooseTab = (next) => {
					setTab(next);
					if (next === "glass" || next === "wallpaper" || next === "elysia") {
						if (next === moduleValue) return;
						const patchValue = { module: next };
						// Only one background module may run at a time: switching modules
						// also points the wallpaper source at that module's engine.
						if (next === "wallpaper") patchValue.source = "we";
						if (next === "glass") patchValue.source = "desktop";
						setSettings(patchValue);
					}
				};

				// Both background modules expose the same appearance controls, but each
				// module owns its own stored copy (settings.moduleValues), so editing a
				// slider here never changes the other module's look.
				const renderAppearance = () => [
					h(
						"section",
						{ className: "lg-group", key: "appearance" },
						h("h2", { className: "lg-group-title" }, t("look")),
						h("p", { className: "lg-group-hint" }, t("appearanceSharedHint")),
						h(
							Row,
							{ label: t("wallpaper"), hint: t("wallpaperHint") },
							h(Switch, { on: value.wallpaper, onChange: (next) => setSettings({ wallpaper: next }), label: t("wallpaper") })
						),
						h(Slider, {
							label: t("blur"),
							value: value.blur,
							min: 0,
							max: 48,
							step: 1,
							display: value.blur + " px",
							onChange: (next) => setSettings({ blur: next })
						}),
						h(Slider, {
							label: t("saturation"),
							value: value.saturation,
							min: 1,
							max: 2.4,
							step: 0.05,
							display: value.saturation.toFixed(2),
							onChange: (next) => setSettings({ saturation: next })
						}),
						h(Slider, {
							label: t("tint"),
							value: value.tint,
							min: 0,
							max: 1,
							step: 0.01,
							display: Math.round(value.tint * 100) + "%",
							onChange: (next) => setSettings({ tint: next })
						}),
						h(Slider, {
							label: t("veil"),
							value: value.veil,
							min: 0,
							max: 1,
							step: 0.01,
							display: Math.round(value.veil * 100) + "%",
							onChange: (next) => setSettings({ veil: next })
						}),
						h("p", { className: "lg-group-hint" }, t("veilHint")),
						h(Slider, {
							label: t("dim"),
							value: value.dim,
							min: 0,
							max: 0.6,
							step: 0.01,
							display: Math.round(value.dim * 100) + "%",
							onChange: (next) => setSettings({ dim: next })
						}),
						h(Slider, {
							label: t("flow"),
							value: value.flow,
							min: 0,
							max: 1.5,
							step: 0.05,
							display: value.flow.toFixed(2),
							onChange: (next) => setSettings({ flow: next })
						}),
						h("p", { className: "lg-group-hint" }, t("flowHint")),
						h("p", { className: "lg-group-hint" }, t("moveHint"))
					),
					h(AppearanceModes, { key: "modes" })
				];

				return h(
					"section",
					{ className: "lg-page" },
					h(
						"header",
						{ className: "lg-page-head" },
						h(
							"div",
							{ className: "lg-page-heading", "data-window-drag": true },
							h("h1", { className: "lg-page-title" }, t("title")),
							h("p", { className: "lg-page-intro" }, t("intro"))
						),
						h(
							"div",
							{ className: "lg-page-actions" },
							h(
								"span",
								{ className: "lg-status-pill" },
								h("span", { className: "lg-dot", "data-state": state.status }),
								h("span", null, value.enabled ? statusText : t("off"))
							),
							h(Switch, {
								on: value.enabled,
								onChange: (next) => setSettings({ enabled: next }),
								label: t("enable")
							})
						)
					),
					h(
						"div",
						{ className: "lg-page-body", "data-tab": tabValue },
						h(
							"div",
							null,
							h(
								"div",
								{ className: "lg-branch-tabs" },
								h(
									"button",
									{ type: "button", className: "lg-branch-tab", "data-on": tabValue === "glass" ? "on" : undefined, onClick: () => chooseTab("glass") },
									t("moduleGlass")
								),
								h(
									"button",
									{ type: "button", className: "lg-branch-tab", "data-on": tabValue === "wallpaper" ? "on" : undefined, onClick: () => chooseTab("wallpaper") },
									t("moduleWallpaper")
								),
								state.elysia && state.elysia.installed
									? h(
											"button",
											{ type: "button", className: "lg-branch-tab", "data-on": tabValue === "elysia" ? "on" : undefined, onClick: () => chooseTab("elysia") },
											t("moduleElysia")
										)
									: null,
								h(
									"button",
									{ type: "button", className: "lg-branch-tab lg-tab-common", "data-on": tabValue === "island" ? "on" : undefined, onClick: () => chooseTab("island") },
									t("moduleIsland")
								),
								h(
									"button",
									{ type: "button", className: "lg-branch-tab", "data-on": tabValue === "plugin" ? "on" : undefined, onClick: () => chooseTab("plugin") },
									t("modulePlugin")
								)
							),
							h("p", { className: "lg-group-hint" }, t("moduleHint"))
						),
						tabValue === "glass"
							? h(
									"div",
									{ className: "lg-branch-body" },
renderAppearance(),
									h(
										"section",
										{ className: "lg-group" },
										h("h2", { className: "lg-group-title" }, t("renderGroup")),
										h(
											"div",
											{ className: "lg-row" },
											h(
												"div",
												{ className: "lg-label" },
												h("span", null, t("hardware")),
												h("span", { className: "lg-hint" }, `${hw.vendor || "—"} · ${hw.renderer || t("tier_unknown")}`)
											),
											h("b", { className: "lg-badge" }, t(`tier_${hw.tier}`))
										),
										h(
											"div",
											{ className: "lg-row" },
											h("div", { className: "lg-label" }, h("span", null, t("preset")), h("span", { className: "lg-hint" }, t("presetHint"))),
											h(
												"select",
												{
													className: "lg-select",
													value: value.preset ?? "auto",
													onChange: (event) => applyPreset(event.target.value)
												},
												h("option", { value: "auto" }, t("presetAuto")),
												h("option", { value: "igpu" }, t("presetIgpu")),
												h("option", { value: "balanced" }, t("presetBalanced")),
												h("option", { value: "beast" }, t("presetBeast"))
											)
										),
										(value.fps === 0 || value.fps > (SAFE_FPS[hw.tier] ?? 30)) && (hw.tier === "igpu" || hw.tier === "unknown")
											? h("p", { className: "lg-group-hint", "data-warn": "on" }, `⚠ ${t("fpsWarn")}`)
											: null,
										h(
											Row,
											{ label: t("renderMode"), hint: t("renderModeHint") },
											h(
												"select",
												{ className: "lg-select", value: value.renderMode, onChange: (event) => setSettings({ renderMode: event.target.value }) },
												h("option", { value: "webgl" }, t("renderWebgl")),
												h("option", { value: "webgpu" }, t("renderWebgpu"))
											)
										),
										h(
											"div",
											{ className: "lg-row" },
											h("div", { className: "lg-label" }, h("span", null, t("fps")), h("span", { className: "lg-hint" }, t("fpsHint"))),
											h(
												"select",
												{ className: "lg-select", value: String(value.fps), onChange: (event) => setSettings({ fps: Number(event.target.value) }) },
												[24, 30, 40, 48, 60, 90, 120, 144, 0].map((option) =>
													h("option", { key: option, value: String(option) }, option === 0 ? t("unlimited") : `${option} FPS`)
												)
											)
										),
										h(
											Row,
											{ label: t("autoScale"), hint: t("autoScaleHint") },
											h(Switch, { on: value.autoScale, onChange: (next) => setSettings({ autoScale: next }), label: t("autoScale") })
										),
										h(
											Row,
											{ label: t("behind"), hint: t("behindHint") },
											h(Switch, { on: value.behind, onChange: (next) => setSettings({ behind: next }), label: t("behind") })
										),
										h(
											"div",
											{ className: "lg-row" },
											h(
												"div",
												{ className: "lg-label" },
												h("span", null, t("ink")),
												h(
													"span",
													{ className: "lg-hint" },
													inkProbe.sample
														? `${t("inkHint")} · ${Math.round((inkProbe.sample.content ?? inkProbe.sample.lum) * 100)}%`
														: t("inkHint")
												)
											),
											h(
												"select",
												{ className: "lg-select", value: value.ink, onChange: (event) => setSettings({ ink: event.target.value }) },
												h("option", { value: "auto" }, t("inkAuto")),
												h("option", { value: "dark" }, t("inkDark")),
												h("option", { value: "light" }, t("inkLight"))
											)
										),
										h(
											"dl",
											{ className: "lg-facts" },
											h("div", { className: "lg-fact" }, h("dt", null, t("renderer")), h("dd", null, modeText)),
											h("div", { className: "lg-fact" }, h("dt", null, t("fps")), h("dd", null, perf ? (perf.fps === 0 ? "∞" : `${perf.fps}`) : "—")),
											h("div", { className: "lg-fact" }, h("dt", null, t("scale")), h("dd", null, perf ? `${Math.round(perf.scale * 100)}%` : "—")),
											h("div", { className: "lg-fact" }, h("dt", null, t("frames")), h("dd", null, perf ? `${perf.frames}` : "—")),
											h("div", { className: "lg-fact" }, h("dt", null, "ms"), h("dd", null, perf && typeof perf.ms === "number" ? `${perf.ms}` : "—")),
											h("div", { className: "lg-fact" }, h("dt", null, "gap"), h("dd", null, perf && typeof perf.frameGap === "number" ? `${perf.frameGap}` : "—")),
											h("div", { className: "lg-fact" }, h("dt", null, t("version")), h("dd", null, CLIENT_BUILD))
										),
										h(
											"section",
											{ className: "lg-group lg-upscale-card" },
											h(
												"div",
												{ className: "lg-upscale-head" },
												h(
													"div",
													null,
													h("h2", { className: "lg-group-title" }, t("upscaleGroup")),
													h("p", { className: "lg-group-hint" }, t("upscaleGroupHint"))
												),
												h("span", { className: "lg-upscale-badge" }, t("upscaleBadge"))
											),
											sceneNative ? h("p", { className: "lg-group-hint lg-upscale-native", "data-native": "on" }, t("upscaleSceneNative")) : null,
											h(
												"div",
												{ className: "lg-upscale-grid" },
												h(
													Row,
													{ label: t("upscaler"), hint: t("upscalerHint") },
													h(
														"select",
														{
															className: "lg-select",
															value: value.upscale,
															disabled: sceneNative,
															onChange: (event) => {
																const mode = event.target.value;
																setSettings(mode === "off" ? { upscale: mode } : { upscale: mode, msaa: 1 });
															}
														},
														h("option", { value: "off" }, t("upscaleOff")),
														h("option", { value: "bilinear" }, t("upscaleBilinear")),
														h("option", { value: "bicubic" }, t("upscaleBicubic")),
														h("option", { value: "lanczos" }, t("upscaleLanczos")),
														h("option", { value: "fsr1" }, t("upscaleFsr1")),
														h("option", { value: "taau" }, t("upscaleTaau")),
														h("option", { value: "checker" }, t("upscaleChecker")),
														h("option", { value: "neural" }, t("upscaleNeural"))
													)
												),
												h(
													Row,
													{ label: t("upscaleScale"), hint: t("upscaleScaleHint") },
													h(
														"select",
														{
															className: "lg-select",
															value: String(value.upscaleScale),
															disabled: sceneNative || value.upscale === "off",
															onChange: (event) => setSettings({ upscaleScale: Number(event.target.value) })
														},
														h("option", { value: "1" }, "100%"),
														h("option", { value: "0.8" }, "80%"),
														h("option", { value: "0.65" }, "65%"),
														h("option", { value: "0.5" }, "50%")
													)
												),
												h(
													Row,
													{ label: t("msaa"), hint: t("msaaHint") },
													h(
														"select",
														{
															className: "lg-select",
															value: String(value.msaa),
															disabled: sceneNative,
															onChange: (event) => {
																const msaa = Number(event.target.value);
																setSettings(msaa > 1 ? { msaa, upscale: "off" } : { msaa });
															}
														},
														h("option", { value: "1" }, t("msaaOff")),
														h("option", { value: "2" }, t("msaa2")),
														h("option", { value: "4" }, t("msaa4"))
													)
												),
												!sceneNative && value.msaa === 4 ? h("p", { className: "lg-group-hint", "data-warn": "on" }, t("msaa4Warn")) : null
											)
										)
									)
								)
							: null,
						tabValue === "wallpaper"
							? h(
									"div",
									{ className: "lg-branch-body" },
									h(WallpaperCenter, { key: "we" })
								)
							: null,

						tabValue === "elysia"
							? h("div", { className: "lg-branch-body" }, h(ElysiaSettingsPanel, { key: "elysia" }))
							: null,
						tabValue === "island"
							? h(
									"div",
									{ className: "lg-branch-body" },
									h(
										"section",
										{ className: "lg-group" },
										h("h2", { className: "lg-group-title" }, t("moduleIsland")),
										h(
											Row,
											{ label: t("moduleIsland"), hint: t("moduleIslandHint") },
											h(Switch, { on: value.island, onChange: (next) => setSettings({ island: next }), label: t("moduleIsland") })
										),
										h("p", { className: "lg-group-hint" }, t("moduleIslandNote"))
									),
									h(
										"section",
										{ className: "lg-group" },
										h("h2", { className: "lg-group-title" }, t("islandWeatherCalendar")),
										h("p", { className: "lg-group-hint" }, t("islandWeatherCityHint")),
										h(
											Row,
											{ label: t("islandWeatherCity"), hint: t("islandWeatherCityHint") },
											h("input", {
												key: weatherCityValue,
												className: "lg-select lg-input",
												type: "text",
												defaultValue: weatherCityValue,
												placeholder: "杭州",
												maxLength: 40,
												onBlur: (event) => setSettings({ islandWeatherCity: event.target.value }),
												onKeyDown: (event) => {
													if (event.key === "Enter") event.currentTarget.blur();
												}
											})
										)
									),
									h(
										"section",
										{ className: "lg-group" },
										h("h2", { className: "lg-group-title" }, t("islandMaterial")),
										h("p", { className: "lg-group-hint" }, t("islandMaterialHint")),
										h(
											Row,
											{ label: t("islandMaterialMode"), hint: t("islandMaterialModeHint") },
											h(
												"select",
												{
													className: "lg-select",
													value: materialValue.mode,
													onChange: (event) => updateMaterial({ mode: event.target.value })
												},
												h("option", { value: "auto" }, t("islandMaterialAuto")),
												h("option", { value: "liquid" }, t("islandMaterialLiquid")),
												h("option", { value: "frost" }, t("islandMaterialFrost"))
											)
										),
										h(Slider, {
											label: t("islandMaterialOpacity"),
											value: materialValue.opacity,
											min: 0.2,
											max: 0.95,
											step: 0.01,
											display: Math.round(materialValue.opacity * 100) + "%",
											onChange: (next) => updateMaterial({ opacity: next })
										}),
										h(Slider, {
											label: t("islandMaterialBlur"),
											value: materialValue.blur,
											min: 0,
											max: 64,
											step: 1,
											display: materialValue.blur + " px",
											onChange: (next) => updateMaterial({ blur: next })
										}),
										h(Slider, {
											label: t("islandMaterialSaturation"),
											value: materialValue.saturation,
											min: 0.6,
											max: 2.4,
											step: 0.01,
											display: materialValue.saturation.toFixed(2),
											onChange: (next) => updateMaterial({ saturation: next })
										}),
										h(Slider, {
											label: t("islandMaterialBrightness"),
											value: materialValue.brightness,
											min: 0.75,
											max: 1.5,
											step: 0.01,
											display: materialValue.brightness.toFixed(2),
											onChange: (next) => updateMaterial({ brightness: next })
										}),
										h(Slider, {
											label: t("islandMaterialHighlight"),
											value: materialValue.highlight,
											min: 0,
											max: 1,
											step: 0.01,
											display: Math.round(materialValue.highlight * 100) + "%",
											onChange: (next) => updateMaterial({ highlight: next })
										}),
										h(Slider, {
											label: t("islandMaterialGrain"),
											value: materialValue.grain,
											min: 0,
											max: 0.6,
											step: 0.01,
											display: Math.round(materialValue.grain * 100) + "%",
											onChange: (next) => updateMaterial({ grain: next })
										})
									),
									h(
										"section",
										{ className: "lg-group" },
										h("h2", { className: "lg-group-title" }, t("islandLayout")),
										h("p", { className: "lg-group-hint" }, t("islandLayoutHint")),
										h(
											Row,
											{ label: t("islandPosition"), hint: t("islandPositionHint") },
											h(
												"select",
												{
													className: "lg-select",
													value: layoutValue.position,
													onChange: (event) => updateLayout({ position: event.target.value })
												},
												h("option", { value: "center" }, t("islandPositionCenter")),
												h("option", { value: "left" }, t("islandPositionLeft")),
												h("option", { value: "right" }, t("islandPositionRight"))
											)
										),
										h(Slider, {
											label: t("islandSize"),
											value: layoutValue.size,
											min: 0.85,
											max: 1.25,
											step: 0.01,
											display: Math.round(layoutValue.size * 100) + "%",
											onChange: (next) => updateLayout({ size: next })
										}),
										h(
											Row,
											{ label: t("islandAnim"), hint: t("islandAnimHint") },
											h(
												"select",
												{
													className: "lg-select",
													value: layoutValue.animation,
													onChange: (event) => updateLayout({ animation: event.target.value })
												},
												h("option", { value: "full" }, t("islandAnimFull")),
												h("option", { value: "reduced" }, t("islandAnimReduced")),
												h("option", { value: "off" }, t("islandAnimOff"))
											)
										)
									),
									h(
										"section",
										{ className: "lg-group" },
										h("h2", { className: "lg-group-title" }, t("islandFocus")),
										h("p", { className: "lg-group-hint" }, t("islandFocusHint")),
										h(
											Row,
											{ label: t("islandFocusEnabled"), hint: t("islandFocusEnabledHint") },
											h(Switch, {
												on: focusValue.enabled,
												onChange: (next) => setSettings({ islandFocus: { ...focusValue, enabled: next } }),
												label: t("islandFocusEnabled")
											})
										),
										h(
											Row,
											{ label: t("islandFocusIdle"), hint: t("islandFocusIdleHint") },
											h(
												"select",
												{
													className: "lg-select",
													value: String(focusValue.idleMinutes),
													onChange: (event) =>
														setSettings({ islandFocus: { ...focusValue, idleMinutes: Number(event.target.value) } })
												},
												[1, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180].map((minutes) =>
													h("option", { key: minutes, value: String(minutes) }, islandMinutesLabel(t, minutes))
												)
											)
										),
										h(
											Row,
											{ label: t("islandFocusRepeat"), hint: t("islandFocusRepeatHint") },
											h(
												"select",
												{
													className: "lg-select",
													value: String(focusValue.autoRepeatMinutes),
													onChange: (event) =>
														setSettings({ islandFocus: { ...focusValue, autoRepeatMinutes: Number(event.target.value) } })
												},
												[0, 1, 2, 3, 5, 10].map((minutes) =>
													h("option", { key: minutes, value: String(minutes) }, minutes === 0 ? t("islandFocusRepeatOff") : islandMinutesLabel(t, minutes))
												)
											)
										),
										h(
											Row,
											{ label: t("islandFocusStrict"), hint: t("islandFocusStrictHint") },
											h(Switch, {
												on: focusValue.strict,
												onChange: (next) => setSettings({ islandFocus: { ...focusValue, strict: next } }),
												label: t("islandFocusStrict")
											})
										)
									)
								)
							: null,
						tabValue === "plugin"
							? h(
									"div",
									{ className: "lg-branch-body" },
										h(
											"section",
											{ className: "lg-group" },
											h("h2", { className: "lg-group-title" }, t("modulePlugin")),
											h("p", { className: "lg-group-hint" }, t("pluginHint")),
											h(
												"div",
												{ className: "lg-row" },
												h("div", { className: "lg-label" }, h("span", null, t("version")), h("span", { className: "lg-hint" }, CLIENT_BUILD))
											),
											h(
												"div",
												{ className: "lg-row" },
												h("div", { className: "lg-label" }, h("span", null, "GitHub")),
												h(
													"a",
													{ className: "lg-button", href: "https://github.com/ShuoweiFu/DSH-Theme-Engine", target: "_blank", rel: "noreferrer" },
													t("download")
												)
											),
											h(
												"div",
												{ className: "lg-row" },
												h("div", { className: "lg-label" }, h("span", null, "npm")),
												h(
													"a",
													{ className: "lg-button", href: "https://www.npmjs.com/package/dsh-theme-engine", target: "_blank", rel: "noreferrer" },
													t("download")
												)
											)
										),
										h(
											"section",
											{ className: "lg-group" },
											h("h2", { className: "lg-group-title" }, t("diagGroup")),
											h("p", { className: "lg-group-hint" }, t("diagHint")),
											h(
												"div",
												{ className: "lg-actions" },
												h(
													"button",
													{
														type: "button",
														className: "lg-button",
														disabled: Boolean(log && log.loading),
														onClick: exportLog
													},
													log && log.loading ? t("exporting") : t("exportLog")
												),
												log && log.text
													? h("button", { type: "button", className: "lg-button", onClick: copyLog }, t("copyLog"))
													: null
											),
											log && log.path ? h("p", { className: "lg-group-hint" }, `${t("logSaved")} ${log.path}`) : null,
											log && log.error && !log.path
												? h("p", { className: "lg-group-hint" }, `${t("logHostMissing")} ${log.error}`)
												: null,
											log && log.hostOnly && log.path
												? h("p", { className: "lg-group-hint" }, t("logHostOnly"))
												: null,
											log && log.copied ? h("p", { className: "lg-group-hint" }, t("logCopied")) : null
										),
h(
							"section",
							{ className: "lg-group" },
							h("h2", { className: "lg-group-title" }, t("updateGroup")),
							h("p", { className: "lg-group-hint" }, t("updateHint")),
							h(
								"div",
								{ className: "lg-actions" },
								h(
									"button",
									{
										type: "button",
										className: "lg-button",
										disabled: Boolean(update && update.loading),
										onClick: () => checkUpdates(true),
									},
									update && update.loading ? t("checking") : t("checkUpdate")
								),
								h("span", { className: "lg-hint" }, `${t("updateCurrent")} ${currentBuild}`)
							),
							["npm", "git", "github"].map((channel) =>
								h(
									"div",
									{ className: "lg-row", key: channel },
									h(
										"div",
										{ className: "lg-label" },
										h("span", null, channel === "github" ? "GitHub" : channel),
										h("span", { className: "lg-hint" }, channelState(channel))
									),
									update && update.data && update.data.channels && update.data.channels[channel] && update.data.channels[channel].url
										? h(
												"a",
												{
													className: "lg-button",
													href: update.data.channels[channel].url,
													target: "_blank",
													rel: "noreferrer",
												},
												t("download")
											)
										: null
								)
							),
							h("p", { className: "lg-group-hint" }, t("updateInstallHint"))
						),
						h(
							"section",
							{ className: "lg-group" },
							h("h2", { className: "lg-group-title" }, t("status")),
							h(
								"div",
								{ className: "lg-status" },
								h("span", { className: "lg-dot", "data-state": state.status }),
								h(
									"div",
									null,
									h("b", null, statusText),
									state.name ? h("div", null, `${state.name} · ${formatBytes(state.bytes)}`) : null,
									state.error ? h("div", null, state.error) : null,
									!state.name && state.status === "missing"
										? h("div", null, t("weNoWallpaper"))
										: null
								)
							),
							h(
								"div",
								{ className: "lg-actions" },
								h(
									"button",
									{ type: "button", className: "lg-button", onClick: () => refreshNow() },
									t("refreshNow")
								),
								h(
									"button",
									{ type: "button", className: "lg-button", onClick: () => setSettings(DEFAULT_SETTINGS) },
									t("reset")
								)
							)
						)
							)
						: null,
					)
				);
			}

			// The sidebar row is a real panel entry: a `sidebar.panellist` id
			// addresses the keyed `main` slot, so clicking it switches the
			// right-hand work area to our page — exactly how the shipped Plugins
			// page works. Nothing is injected into the sidebar's <nav>, and no
			// settings form is rendered inline.
			const LG_PANEL_ID = "liquid-glass";

			function LiquidGlassIcon(props) {
				const size = Number(props?.size) || 16;
				return h(
					"svg",
					{
						width: size,
						height: size,
						viewBox: "0 0 16 16",
						fill: "none",
						stroke: "currentColor",
						strokeWidth: 1.4,
						strokeLinecap: "round",
						strokeLinejoin: "round",
						"aria-hidden": "true",
						focusable: "false"
					},
					h("path", { d: "M8 2.4c2.1 2.4 3.4 4.3 3.4 6.1A3.4 3.4 0 0 1 8 11.9a3.4 3.4 0 0 1-3.4-3.4c0-1.8 1.3-3.7 3.4-6.1Z" }),
					h("path", { d: "M6.7 9.3a1.8 1.8 0 0 0 1.4 1.3" })
				);
			}

			ctx.slots.inject("shell.overlay", () =>
				ctx.slots.register({ name: "shell.overlay", id: "liquid-glass-backdrop", order: 10 }, GlassLayer)
			);

			ctx.slots.inject("main", () =>
				ctx.slots.register({ name: "main", key: LG_PANEL_ID }, () => h(Guard, null, h(SettingsPanel)))
			);

			ctx.slots.inject("sidebar.panellist", () =>
				ctx.slots.register(
					{
						name: "sidebar.panellist",
						id: LG_PANEL_ID,
						order: 20,
						label: () => makeTranslate(snapshotLocale())("section")
					},
					LiquidGlassIcon
				)
			);

			// The island projection is a sibling overlay, not part of the backdrop.
			registerIsland(ctx, { useSettings, setSettings, useLang, snapshotLocale, makeTranslate });
		}
