		function normalize(raw) {
			const source = raw && typeof raw === "object" ? raw : {};
			const num = (value, fallback, min, max) => {
				const parsed = typeof value === "number" ? value : Number.parseFloat(value);
				return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
			};
			const pickColorMode = (value) => (["light", "dark", "custom", "intelligent"].includes(value) ? value : "auto");
			const pickInk = (value) => (value === "dark" || value === "light" ? value : "auto");
			const pickColor = (value, fallback) => (/^#[0-9a-f]{6}$/i.test(value) ? value : fallback);
			const readBucket = (bucket, fallback) => ({
				tint: num(bucket.tint, fallback.tint, 0, 1),
				veil: num(bucket.veil, fallback.veil, 0, 1),
				dim: num(bucket.dim, fallback.dim, 0, 0.6),
				ink: pickInk(bucket.ink === undefined ? fallback.ink : bucket.ink),
				customColor: pickColor(bucket.customColor, fallback.customColor),
				autoInvert: bucket.autoInvert === undefined ? fallback.autoInvert : bucket.autoInvert !== false
			});
			const wpRaw = source.wp && typeof source.wp === "object" ? source.wp : {};
			const wpPresets = Array.isArray(source.wpPresets)
				? source.wpPresets
						.filter((entry) => entry && typeof entry === "object" && typeof entry.name === "string" && entry.value && typeof entry.value === "object")
						.slice(0, 24)
						.map((entry) => ({ name: entry.name.slice(0, 40), value: entry.value }))
				: [];
			// Wallpaper Engine user properties, one bucket per wallpaper. Values are
			// what the wallpaper's own project.json declares; anything else is noise.
			const wpPropsRaw = source.wpProps && typeof source.wpProps === "object" ? source.wpProps : {};
			const wpProps = {};
			for (const propWallpaper of Object.keys(wpPropsRaw).slice(0, 8)) {
				const propBucket = wpPropsRaw[propWallpaper];
				if (!propBucket || typeof propBucket !== "object") continue;
				const cleaned = {};
				for (const propKey of Object.keys(propBucket).slice(0, 200)) {
					const propValue = propBucket[propKey];
					const propType = typeof propValue;
					if (propValue === null || propType === "string" || propType === "number" || propType === "boolean") {
						cleaned[propKey] = typeof propValue === "string" ? propValue.slice(0, 64) : propValue;
					}
				}
				wpProps[propWallpaper] = cleaned;
			}
			const audioRaw = source.audio && typeof source.audio === "object" ? source.audio : {};
			const audioList = Array.isArray(audioRaw.list)
				? audioRaw.list.filter((entry) => typeof entry === "string" && entry.length > 0).slice(0, 200)
				: [];
			// Upscaling and SSAA both change the internal render size. (The stored
			// key is "msaa" for compatibility, but this renderer only implements
			// SSAA, not hardware multisampling.) Feeding a supersampled image into
			// an upscaler is a downscale, so the two are mutually exclusive.
			const upscaleMode = ["off", "bilinear", "bicubic", "lanczos", "fsr1", "taau", "checker", "neural"].includes(source.upscale)
				? source.upscale
				: "off";
			let msaa = [1, 2, 4].includes(Number(source.msaa)) ? Number(source.msaa) : 1;
			if (upscaleMode !== "off" && msaa > 1) msaa = 1;
			// Legacy top-level appearance. The first profile that grows moduleValues
			// is seeded from these values, so upgrading never repaints the look the
			// user already signed off on.
			const legacyTint = num(source.tint, DEFAULT_SETTINGS.tint, 0, 1);
			const legacyVeil = num(source.veil, DEFAULT_SETTINGS.veil, 0, 1);
			const legacyDim = num(source.dim, DEFAULT_SETTINGS.dim, 0, 0.6);
			const legacyInk = pickInk(source.ink);
			const legacyColor = pickColor(source.customColor, DEFAULT_SETTINGS.customColor);
			const legacyMode = pickColorMode(source.colorMode);
			const legacyBlur = Math.round(num(source.blur, DEFAULT_SETTINGS.blur, 0, 48));
			const legacySaturation = num(source.saturation, DEFAULT_SETTINGS.saturation, 1, 2.4);
			const legacyFlow = num(source.flow, DEFAULT_SETTINGS.flow, 0, 1.5);
			const rawLegacyModes = source.modeValues && typeof source.modeValues === "object" ? source.modeValues : null;
			const legacyModes = {};
			for (const mode of MODE_IDS) {
				const rawBucket = rawLegacyModes && rawLegacyModes[mode] && typeof rawLegacyModes[mode] === "object" ? rawLegacyModes[mode] : null;
				if (rawBucket) {
					legacyModes[mode] = readBucket(rawBucket, { tint: legacyTint, veil: legacyVeil, dim: legacyDim, ink: legacyInk, customColor: legacyColor, autoInvert: source.autoInvert !== false });
				} else if (rawLegacyModes) {
					legacyModes[mode] = { ...DEFAULT_SETTINGS.modeValues[mode] };
				} else {
					legacyModes[mode] = {
						tint: legacyTint,
						veil: legacyVeil,
						dim: legacyDim,
						ink: legacyInk,
						customColor: legacyColor,
						autoInvert: source.autoInvert !== false
					};
				}
			}
			// Every background module owns its own appearance copy: sliders, colour
			// mode and the five per-mode buckets. The top-level keys stay the render
			// truth and mirror the active module (12-apply.js setSettings loads the
			// target module's copy back into them).
			const rawModules = source.moduleValues && typeof source.moduleValues === "object" ? source.moduleValues : null;
			const moduleValues = {};
			for (const moduleId of MODULE_IDS) {
				const rawModule = rawModules && rawModules[moduleId] && typeof rawModules[moduleId] === "object" ? rawModules[moduleId] : null;
				const colorMode = pickColorMode(rawModule ? rawModule.colorMode : legacyMode);
				const activeFallback = legacyModes[colorMode];
				const rawModuleModes = rawModule && rawModule.modeValues && typeof rawModule.modeValues === "object" ? rawModule.modeValues : null;
				const modeValues = {};
				for (const mode of MODE_IDS) {
					const rawBucket = rawModuleModes && rawModuleModes[mode] && typeof rawModuleModes[mode] === "object" ? rawModuleModes[mode] : null;
					if (rawBucket) {
						modeValues[mode] = readBucket(rawBucket, activeFallback);
					} else if (rawModuleModes) {
						modeValues[mode] = { ...DEFAULT_SETTINGS.modeValues[mode] };
					} else if (rawModule) {
						modeValues[mode] = readBucket(rawModule, activeFallback);
					} else {
						modeValues[mode] = { ...legacyModes[mode] };
					}
				}
				moduleValues[moduleId] = {
					blur: Math.round(num(rawModule ? rawModule.blur : undefined, legacyBlur, 0, 48)),
					saturation: num(rawModule ? rawModule.saturation : undefined, legacySaturation, 1, 2.4),
					flow: num(rawModule ? rawModule.flow : undefined, legacyFlow, 0, 1.5),
					colorMode,
					customColor: pickColor(rawModule && rawModule.customColor, activeFallback.customColor),
					autoInvert: rawModule ? rawModule.autoInvert !== false : activeFallback.autoInvert,
					ink: pickInk(rawModule ? rawModule.ink : activeFallback.ink),
					modeValues
				};
			}
			const focusRaw = source.islandFocus && typeof source.islandFocus === "object" ? source.islandFocus : {};
			const weatherCity =
				typeof source.islandWeatherCity === "string" && source.islandWeatherCity.trim()
					? source.islandWeatherCity.trim().slice(0, 40)
					: DEFAULT_SETTINGS.islandWeatherCity;
			// The island's optical material is deliberately not one of the
			// background module buckets: it must survive a module switch and keep
			// its own opacity/blur/highlight budget. Old profiles get the defaults
			// here instead of inheriting the wallpaper's tint/veil.
			const materialRaw = source.islandMaterial && typeof source.islandMaterial === "object" ? source.islandMaterial : {};
			const materialDefault = DEFAULT_SETTINGS.islandMaterial;
			const materialMode = ["auto", "liquid", "frost"].includes(materialRaw.mode) ? materialRaw.mode : "auto";
				// Island geometry: position/size/animation. Same discipline as the
				// material — invalid values fall back to the concept defaults, old
				// profiles get the defaults, and nothing else borrows these keys.
				const layoutRaw = source.islandLayout && typeof source.islandLayout === "object" ? source.islandLayout : {};
				const layoutDefault = DEFAULT_SETTINGS.islandLayout;
			const module = MODULE_IDS.includes(source.module) ? source.module : "glass";
			const activeModule = moduleValues[module];
			const activeMode = activeModule.modeValues[activeModule.colorMode];
			return {
				enabled: source.enabled !== false,
				wallpaper: source.wallpaper !== false,
				blur: activeModule.blur,
				saturation: activeModule.saturation,
				tint: activeMode.tint,
				veil: activeMode.veil,
				dim: activeMode.dim,
				refreshSec: Math.round(num(source.refreshSec, DEFAULT_SETTINGS.refreshSec, 1, 60)),
				flow: activeModule.flow,
				fps: Math.round(num(source.fps, DEFAULT_SETTINGS.fps, 0, 240)),
				autoScale: source.autoScale !== false,
				source: ["wallpaper", "we", "file", "web", "desktop"].includes(source.source) ? source.source : "desktop",
				wePath: typeof source.wePath === "string" ? source.wePath : "",
				weId: typeof source.weId === "string" ? source.weId : "",
				weEngine: source.weEngine === true,
				weScripts: source.weScripts !== false,
				filePath: typeof source.filePath === "string" ? source.filePath : "",
				webPath: typeof source.webPath === "string" ? source.webPath.slice(0, 512) : "",
				webTitle: typeof source.webTitle === "string" ? source.webTitle.slice(0, 120) : "",
				webPreview: typeof source.webPreview === "string" ? source.webPreview.slice(0, 512) : "",
				colorMode: activeModule.colorMode,
				customColor: activeMode.customColor,
				autoInvert: activeMode.autoInvert,
				modeValues: activeModule.modeValues,
				moduleValues,
				wp: {
					fit: FIT_IDS.includes(wpRaw.fit) ? wpRaw.fit : DEFAULT_SETTINGS.wp.fit,
					panX: Math.round(num(wpRaw.panX, DEFAULT_SETTINGS.wp.panX, 0, 100)),
					panY: Math.round(num(wpRaw.panY, DEFAULT_SETTINGS.wp.panY, 0, 100)),
					flipX: wpRaw.flipX === true,
					flipY: wpRaw.flipY === true,
					rate: Math.round(num(wpRaw.rate, DEFAULT_SETTINGS.wp.rate, 0.25, 2) * 100) / 100,
					volume: num(wpRaw.volume, DEFAULT_SETTINGS.wp.volume, 0, 1),
					muted: wpRaw.muted !== false
				},
				wpPresets,
				wpProps,
				wePanel: source.wePanel === true,
				audio: {
					enabled: audioRaw.enabled === true,
					list: audioList,
					rate: Math.round(num(audioRaw.rate, 1, 0.5, 2) * 100) / 100,
					volume: num(audioRaw.volume, 0.6, 0, 1),
					reactive: audioRaw.reactive !== false
				},
				renderMode: source.renderMode === "webgpu" ? "webgpu" : "webgl",
				upscale: upscaleMode,
				upscaleScale: Math.round(num(source.upscaleScale, 0.65, 0.25, 1) * 100) / 100,
				msaa,
				behind: source.behind !== false,
				ink: activeMode.ink,
				preset: PRESET_IDS.includes(source.preset) ? source.preset : "auto",
				module,
				island: source.island === true,
				islandFocus: {
					enabled: focusRaw.enabled !== false,
					idleMinutes: Math.round(num(focusRaw.idleMinutes, 15, 1, 180)),
					autoRepeatMinutes: Math.round(num(focusRaw.autoRepeatMinutes, 2, 0, 10)),
					strict: focusRaw.strict === true
				},
				islandWeatherCity: weatherCity,
				islandMaterial: {
					mode: materialMode,
					opacity: num(materialRaw.opacity, materialDefault.opacity, 0.2, 0.95),
					blur: Math.round(num(materialRaw.blur, materialDefault.blur, 0, 64)),
					saturation: num(materialRaw.saturation, materialDefault.saturation, 0.6, 2.4),
					brightness: num(materialRaw.brightness, materialDefault.brightness, 0.75, 1.5),
					highlight: num(materialRaw.highlight, materialDefault.highlight, 0, 1),
					grain: num(materialRaw.grain, materialDefault.grain, 0, 0.6)
				},
				islandLayout: {
					position: ["center", "left", "right"].includes(layoutRaw.position) ? layoutRaw.position : "center",
					size: Math.round(num(layoutRaw.size, layoutDefault.size, 0.85, 1.25) * 100) / 100,
					animation: ["full", "reduced", "off"].includes(layoutRaw.animation) ? layoutRaw.animation : "full"
				},
				weGlass: source.weGlass !== false
			};
		}

				/**
		 * One-off settings repair. The 0.11 build let the hardware preset overwrite
		 * the user's own values (blur 3, saturation 1, flow 0.6, refreshSec 60,
		 * behind off) and persisted that mess into BOTH storage keys, so reading v2
		 * no longer recovers anything. These are the values that were actually in
		 * use before that rewrite, captured from the plugin's own diagnostic log.
		 * The flag makes the repair run exactly once.
		 */
		const RECOVERY_KEY = "dsh-liquid-glass.recovered-0.13";
		const RECOVERED_SETTINGS = Object.freeze({
			enabled: true,
			wallpaper: true,
			blur: 0,
			saturation: 1.4,
			tint: 1,
			// 0.13 brings the frost slider back; 1.0 is the same surface opacity the
			// 0.8 formula produced at tint 1 (see glassTokens), so restoring the old
			// values cannot repaint the glass the user just signed off on.
			veil: 1,
			dim: 0,
			refreshSec: 5,
			flow: 1.5,
			fps: 30,
			autoScale: true,
			source: "desktop",
			renderMode: "webgl",
			upscale: "off",
			upscaleScale: 0.65,
			msaa: 1,
			behind: true,
			ink: "auto",
			preset: "auto"
		});

		/**
		 * v3 is the live store; v2 is only a fallback for a profile this build has
		 * never touched. (0.11 wrote preset values into v2 as well, so treating v2
		 * as authoritative would keep resurrecting the clobbered look.)
		 */
		function readSettings() {
			try {
				// Only repair a profile that already had this plugin installed: a fresh
				// install must start from DEFAULT_SETTINGS, not from someone else's taste.
				// Only a profile that predates v3 may be repaired. Counting the live
				// v3 key as "had this plugin installed" rewrote a user's current
				// settings with RECOVERED_SETTINGS whenever the marker was missing
				// (a fresh checkout of the marker, a cleaned profile), which is a
				// silent data loss rather than a repair.
				const hadLegacy = LEGACY_STORAGE_KEYS.some((key) => localStorage.getItem(key) !== null);
				const hasCurrent = localStorage.getItem(STORAGE_KEY) !== null;
				if (hadLegacy && !hasCurrent && !localStorage.getItem(RECOVERY_KEY)) {
					const restored = normalize(RECOVERED_SETTINGS);
					persistSettings(restored);
					localStorage.setItem(LEGACY_STORAGE_KEYS[0], JSON.stringify(restored));
					localStorage.setItem(RECOVERY_KEY, "1");
					return restored;
				}
				const raw = localStorage.getItem(STORAGE_KEY);
				const current = raw ? JSON.parse(raw) : null;
				if (current) return normalize(current);
				const legacyRaw = LEGACY_STORAGE_KEYS.map((key) => localStorage.getItem(key)).find(Boolean);
				const legacy = legacyRaw ? JSON.parse(legacyRaw) : null;
				if (legacy) {
					const merged = normalize({ ...DEFAULT_SETTINGS, ...stripUndefined(legacy) });
					persistSettings(merged);
					return merged;
				}
				return normalize(DEFAULT_SETTINGS);
			} catch {
				return normalize(DEFAULT_SETTINGS);
			}
		}

		function stripUndefined(object) {
			const out = {};
			for (const [key, value] of Object.entries(object)) if (value !== undefined) out[key] = value;
			return out;
		}

		function persistSettings(value) {
			try {
				localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
			} catch {
				// Private mode or a full quota: the panel still works for this page.
			}
		}

		function clampAlpha(value) {
			return Math.min(1, Math.max(0, Number(value.toFixed(3))));
		}

		/**
		 * Per-token glass values. `veil` is the frost density (0 = bare glass,
		 * 1 = heavy frosting) and is the only knob that raises surface opacity, so
		 * the tint slider can never reintroduce the milky fog. 0.13 keeps the 0.11
		 * contract (veil drives the frost) but maps the curve so veil = 1 lands on
		 * exactly the surface the 0.8 formula produced at tint 1 (0.47 * 1.1 ≈
		 * 0.52): the restored slider cannot repaint a look the user just approved.
		 *
		 * `ink` is the adaptive text colour: "dark" ink on a bright backdrop,
		 * "light" ink on a dark one. Both theme modes receive the same colour, so
		 * the switch happens live no matter which DSH theme the user picked.
		 */
		function hexRgb(hex) {
			const match = /^#([0-9a-f]{6})$/i.exec(String(hex || ""));
			if (!match) return null;
			const value = parseInt(match[1], 16);
			return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
		}

		function mixRgb(from, to, amount) {
			const t = Math.min(1, Math.max(0, amount));
			return [
				Math.round(from[0] + (to[0] - from[0]) * t),
				Math.round(from[1] + (to[1] - from[1]) * t),
				Math.round(from[2] + (to[2] - from[2]) * t)
			];
		}

		function rgbHex(rgb) {
			return "#" + rgb.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("");
		}

		function rgba(rgb, alpha) {
			return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${clampAlpha(alpha)})`;
		}

		/**
		 * Per-token glass values. `veil` is the frost density (0 = bare glass,
		 * 1 = heavy frosting) and is the only knob that raises surface opacity, so
		 * the tint slider can never reintroduce the milky fog. 0.13 keeps the 0.11
		 * contract (veil drives the frost) but maps the curve so veil = 1 lands on
		 * exactly the surface the 0.8 formula produced at tint 1 (0.47 * 1.1 ≈
		 * 0.52): the restored slider cannot repaint a look the user just approved.
		 *
		 * `ink` is the adaptive text colour: "dark" ink on a bright backdrop,
		 * "light" ink on a dark one. Both theme modes receive the same colour, so
		 * the switch happens live no matter which DSH theme the user picked.
		 *
		 * `options.force` pins both theme slots to the palette of one mode (the WE
		 * light/dark switch of tasks 12-13). `options.base` tints the glass from a
		 * custom colour or the wallpaper's dominant colour (tasks 14-15); the alpha
		 * curve is unchanged so the frost slider keeps its meaning.
		 */
		function glassTokens(tint, veil, ink, options = {}) {
			const t = Math.min(1, Math.max(0, tint));
			const v = Math.min(1, Math.max(0, veil == null ? DEFAULT_SETTINGS.veil : veil));
			const base = 0.02 + 0.45 * v;
			const lift = 0.02 + 0.05 * v;
			const tintLift = 0.9 + 0.2 * t;
			const force = options.force === "light" || options.force === "dark" ? options.force : "";
			// The frost curve tops out near 0.52 alpha, which is glass enough on a
			// dark picture but washes out on a bright one: white text then sits on a
			// mid-grey pane (~2:1). `density` is a floor on every glass and plate
			// alpha — same dark glass, just enough of it to stay readable — and the
			// caller derives it from the composite that will actually be painted.
			const dens = Math.min(0.85, Math.max(0, Number(options.density) || 0));
			const denser = (value, cap = 0.96) => Math.max(value, Math.min(cap, dens));
			const accent = hexRgb(options.base);
			const lightRgb = accent ? mixRgb(accent, [255, 255, 255], 0.68) : [255, 255, 255];
			const lightLayerRgb = accent ? mixRgb(accent, [252, 253, 255], 0.56) : [252, 253, 255];
			const lightOverlayRgb = accent ? mixRgb(accent, [251, 252, 255], 0.72) : [251, 252, 255];
			const darkRgb = accent ? mixRgb(accent, [9, 11, 16], 0.62) : [9, 11, 16];
			const darkLayerRgb = accent ? mixRgb(accent, [20, 25, 35], 0.55) : [20, 25, 35];
			const darkOverlayRgb = accent ? mixRgb(accent, [18, 22, 31], 0.6) : [18, 22, 31];
			const light = {
				"--dsw-alias-bg-base": rgba(lightRgb, denser(base * tintLift)),
				"--dsw-alias-bg-layer-1": rgba(lightRgb, denser((base + lift) * tintLift)),
				"--dsw-alias-bg-layer-2": rgba(lightLayerRgb, denser((base + lift * 2.4) * tintLift)),
				// The composer, menus and popovers paint with bg-overlay. It used to be
				// pinned at 0.5 white regardless of veil, so at "bare glass" the input
				// box stayed a solid white slab while every other surface dropped to
				// 0.02 — that white slab is what swallowed white placeholder text.
				// Overlay now rides the same frost curve (0.06 → 0.92) so it can only be
				// as dense as the rest of the glass.
				"--dsw-alias-bg-overlay": rgba(lightOverlayRgb, denser(0.06 + 0.86 * v, 0.97)),
				// The shell also paints --dsw-specific-sidebar-fill: in Windows
				// titlebar mode the app frame and its drag strip both use it, so a
				// milky value there washes the entire window — a fog over the
				// wallpaper. Keep the shell token at bare-glass level and give the
				// real sidebar pane its own milky floor (--lg-sidebar-fill). That frost
				// is gone now; the token is kept only for the diagnostic snapshot.
				"--dsw-specific-sidebar-fill": rgba(lightRgb, denser((0.02 + 0.38 * v) * tintLift, 0.9)),
				"--lg-sidebar-fill": rgba(lightRgb, denser((0.12 + 0.5 * v) * tintLift, 0.94)),
				"--dsw-alias-border-l1": "rgba(20,24,32,0.1)",
				"--dsw-alias-border-l2": "rgba(20,24,32,0.16)"
			};
			const dark = {
				"--dsw-alias-bg-base": rgba(darkRgb, denser((base + 0.03) * tintLift)),
				"--dsw-alias-bg-layer-1": rgba(darkRgb, denser((base + lift + 0.03) * tintLift)),
				"--dsw-alias-bg-layer-2": rgba(darkLayerRgb, denser((base + lift * 2.4 + 0.03) * tintLift)),
				"--dsw-alias-bg-overlay": rgba(darkOverlayRgb, denser(0.1 + 0.85 * v, 0.97)),
				"--dsw-specific-sidebar-fill": rgba(darkRgb, denser((0.02 + 0.38 * v + 0.03) * tintLift, 0.9)),
				"--lg-sidebar-fill": rgba(darkRgb, denser((0.16 + 0.5 * v) * tintLift, 0.94)),
				"--dsw-alias-border-l1": "rgba(255,255,255,0.1)",
				"--dsw-alias-border-l2": "rgba(255,255,255,0.16)"
			};
			const out = {};
			const lightMode = force === "dark" ? dark : light;
			const darkMode = force === "light" ? light : dark;
			for (const token of Object.keys(light)) out[token] = { light: lightMode[token], dark: darkMode[token] };
			if (ink === "dark" || ink === "light") {
				const primary = ink === "dark" ? "rgba(12,14,20,0.95)" : "rgba(246,248,252,0.96)";
				const secondary = ink === "dark" ? "rgba(12,14,20,0.68)" : "rgba(246,248,252,0.72)";
				const both = (value) => ({ light: value, dark: value });
				// The app keeps a whole family of text tokens. Overriding only primary
				// and secondary left tertiary/quaternary/caption/dimmed at the app's own
				// theme values — dark grey on the dark glass, i.e. an unreadable queued
				// message, a dashed "pending" line, chips and captions nobody can read.
				// The family moves as one unit, so a new component cannot bring a stray
				// text token back to the wrong polarity.
				const family = ink === "dark"
					? { primary, secondary, tertiary: "rgba(12,14,20,0.62)", quaternary: "rgba(12,14,20,0.48)", caption: "rgba(12,14,20,0.6)", dimmed: "rgba(12,14,20,0.32)", primaryDimmed: "rgba(12,14,20,0.55)", menuIcon: "rgba(12,14,20,0.72)" }
					: { primary, secondary, tertiary: "rgba(246,248,252,0.64)", quaternary: "rgba(246,248,252,0.5)", caption: "rgba(246,248,252,0.6)", dimmed: "rgba(246,248,252,0.34)", primaryDimmed: "rgba(246,248,252,0.52)", menuIcon: "rgba(246,248,252,0.74)" };
				out["--dsw-alias-label-primary"] = both(family.primary);
				out["--dsw-alias-label-secondary"] = both(family.secondary);
				out["--dsw-alias-label-tertiary"] = both(family.tertiary);
				out["--dsw-alias-label-quaternary"] = both(family.quaternary);
				out["--dsw-alias-label-caption"] = both(family.caption);
				out["--dsw-alias-label-dimmed"] = both(family.dimmed);
				out["--dsw-alias-label-primary-dimmed"] = both(family.primaryDimmed);
				out["--dsw-alias-menu-icon"] = both(family.menuIcon);
				// "Inverted" is the text colour for a contrast-filled plate, and those
				// plates follow the ink too (dark plate under light ink), so inverted
				// tracks the primary text instead of staying the app's white.
				out["--dsw-alias-label-primary-inverted"] = both(family.primary);
				out["--dsw-alias-label-primary-foreground"] = both(family.primary);
				// The settings dialog marks its current page with this pill, and it is
				// painted from the app's own light token (#ebeef2) while our text went
				// white — white on near-white. Give the pill the ink's polarity.
				const navActive = ink === "dark" ? "rgba(12,14,20,0.07)" : "rgba(255,255,255,0.16)";
				const navAccent = ink === "dark" ? "rgba(12,14,20,0.06)" : "rgba(255,255,255,0.1)";
				out["--dsw-specific-sidebar-nav-item-active"] = both(navActive);
				out["--dsw-specific-sidebar-nav-item-active-accent"] = both(navAccent);
				// Small chips and tags paint --dsw-alias-fill-tsp-*: light plates in the
				// app's light theme, which vanish or glare against the dark glass.
				const chip = ink === "dark" ? "rgba(12,14,20,0.06)" : "rgba(255,255,255,0.1)";
				out["--dsw-alias-fill-tsp-primary"] = both(chip);
				out["--dsw-alias-fill-tsp-secondary"] = both(chip);
				out["--dsw-alias-fill-tsp-tertiary"] = both(chip);
				// Code blocks and inline code carry their own opaque surface, so they
				// cannot ride the glass: with light ink they need a dark plate. The text
				// on that plate is a fixed grey in 07-styles.js, not label-primary.
				const codePlate = ink === "dark" ? "rgba(12,14,20,0.055)" : "rgba(12,14,20,0.78)";
				const codeBanner = ink === "dark" ? "rgba(12,14,20,0.09)" : "rgba(12,14,20,0.88)";
				const inlinePlate = ink === "dark" ? "rgba(12,14,20,0.07)" : "rgba(12,14,20,0.7)";
				out["--dsw-alias-markdown-code-block"] = { light: codePlate, dark: codePlate };
				out["--dsw-alias-markdown-code-block-banner"] = { light: codeBanner, dark: codeBanner };
				out["--dsw-alias-markdown-inline-code"] = { light: inlinePlate, dark: inlinePlate };
				// Cards, popovers and menus carry their own plate; they are not part
				// of the frost. Pair the plate with the ink so a light plate never
				// wears white text, whichever scheme the app itself is in. Without
				// this, forcing dark glass over a light app left white text on the
				// app's own light cards (user message bubbles, menus, tool cards).
				// A plate over a bright picture needs the same floor as the glass.
				const plateA = (value, cap = 0.95) => Number(denser(value, cap).toFixed(3));
				const plates = ink === "dark"
					? { layer3: `rgba(255,255,255,${plateA(0.72)})`, card: `rgba(255,255,255,${plateA(0.62)})`, hover: `rgba(255,255,255,${plateA(0.74)})`, tile: "rgba(255,255,255,0.5)", menu: `rgba(248,249,250,${plateA(0.94)})`, bar1: "rgba(229,229,229,0.9)", bar2: "rgb(229,229,229)" }
					: { layer3: `rgba(53,54,56,${plateA(0.72)})`, card: `rgba(33,33,35,${plateA(0.62)})`, hover: `rgba(41,41,41,${plateA(0.74)})`, tile: "rgba(255,255,255,0.05)", menu: `rgba(48,49,54,${plateA(0.94)})`, bar1: "rgba(60,60,61,0.9)", bar2: "rgb(84,85,87)" };
				out["--dsw-alias-bg-layer-3"] = { light: plates.layer3, dark: plates.layer3 };
				out["--dsw-alias-card-fill"] = { light: plates.card, dark: plates.card };
				out["--dsw-alias-card-fill-hover"] = { light: plates.hover, dark: plates.hover };
				out["--dsw-alias-card-tile-fill"] = { light: plates.tile, dark: plates.tile };
				out["--dsw-alias-menu-group-header-fill"] = { light: plates.menu, dark: plates.menu };
				out["--dsw-alias-scrollbar-bg-l1"] = { light: plates.bar1, dark: plates.bar1 };
				out["--dsw-alias-scrollbar-bg-l2"] = { light: plates.bar2, dark: plates.bar2 };
				// Menus, the user message bubble and the composer plate are painted
				// from --dsw-specific-* which the app re-declares on body, so they
				// ignored the frost and stayed light while the glass went dark. Same
				// rule as above: the plate follows the ink, not the app theme.
				const surfaces = ink === "dark"
					// Dialogs, popovers and menus carry real prose, so their plate is near opaque:
					// a 0.7 alpha over a busy wallpaper reads as noise whatever the text colour.
					// The frost still shows through the border, the shadow and the blur behind it.
					? { menu: "rgba(252,253,254,0.90)", bubble: "rgba(237,243,254,0.90)", input: "rgba(255,255,255,0.86)", platform: "rgba(245,246,247,0.82)", hover: "rgba(38,49,72,0.06)", tip: "rgba(44,44,46,0.96)", skeleton: "rgba(0,0,0,0.04)" }
					: { menu: "rgba(48,49,54,0.88)", bubble: "rgba(44,44,46,0.88)", input: "rgba(44,44,46,0.86)", platform: "rgba(53,54,56,0.82)", hover: "rgba(255,255,255,0.08)", tip: "rgba(67,69,74,0.96)", skeleton: "rgba(255,255,255,0.08)" };
				out["--dsw-menu-surface-fill"] = { light: surfaces.menu, dark: surfaces.menu };
				out["--dsw-specific-menu"] = { light: surfaces.menu, dark: surfaces.menu };
				out["--dsw-specific-bubble"] = { light: surfaces.bubble, dark: surfaces.bubble };
				out["--dsw-specific-input-major"] = { light: surfaces.input, dark: surfaces.input };
				out["--dsw-alias-bg-module-platform"] = { light: surfaces.platform, dark: surfaces.platform };
				out["--dsw-alias-interactive-bg-hover"] = { light: surfaces.hover, dark: surfaces.hover };
				out["--dsw-alias-tooltip-bg"] = { light: surfaces.tip, dark: surfaces.tip };
				out["--dsw-alias-toast-bg"] = { light: surfaces.tip, dark: surfaces.tip };
				out["--dsw-alias-bg-skeleton"] = { light: surfaces.skeleton, dark: surfaces.skeleton };
				// The app only defines this token inside one decorative stylesheet, so elsewhere
				// `backdrop-filter: var(--dsw-menu-backdrop-filter)` resolved to nothing and the
				// wallpaper stayed razor sharp behind dialog prose. Declared here, every menu
				// and modal frosts instead.
				out["--dsw-menu-backdrop-filter"] = { light: "blur(40px) saturate(1.5)", dark: "blur(40px) saturate(1.5)" };
				out["--dsw-mask-blur"] = { light: "blur(14px)", dark: "blur(14px)" };
﻿// Every remaining plate that the app paints under label-primary text
// and that stayed white while the ink went light: buttons, tags,
// placeholders, document previews, platform modules. One rule, two
// variants, so a new component cannot arrive with a white plate and
// light text on it again.
const flat = ink === "dark"
? { module: "rgba(245,246,247,0.62)", multi: "rgba(245,246,247,0.62)", placeholder: "rgba(12,14,20,0.05)", hoverSolid: "rgba(12,14,20,0.06)", floatHover: "rgba(12,14,20,0.06)", tag: "rgba(12,14,20,0.06)", illus: "rgba(237,240,244,0.7)", preview: "rgba(235,238,242,0.7)", ghost: "rgba(12,14,20,0.08)", dimmed: "rgba(77,107,254,0.35)", elevated: "rgba(255,255,255,0.66)", contrast: "rgba(255,255,255,0.92)", settings: "rgba(255,255,255,0.62)" }
: { module: "rgba(53,54,56,0.62)", multi: "rgba(60,61,63,0.5)", placeholder: "rgba(255,255,255,0.07)", hoverSolid: "rgba(255,255,255,0.10)", floatHover: "rgba(255,255,255,0.10)", tag: "rgba(255,255,255,0.08)", illus: "rgba(46,47,50,0.6)", preview: "rgba(40,41,44,0.7)", ghost: "rgba(255,255,255,0.12)", dimmed: "rgba(77,107,254,0.35)", elevated: "rgba(255,255,255,0.10)", contrast: "rgba(12,14,20,0.7)", settings: "rgba(255,255,255,0.05)" };
const flatList = [
["--dsw-alias-bg-module-platform", flat.module],
["--dsw-alias-bg-multi-select", flat.multi],
["--dsw-alias-markdown-placeholder", flat.placeholder],
["--dsw-alias-interactive-bg-hover-solid", flat.hoverSolid],
["--dsw-alias-button-floating-hover", flat.floatHover],
["--dsw-alias-markdown-tag", flat.tag],
["--dsw-alias-illustration-surface", flat.illus],
["--dsw-alias-bg-document-preview", flat.preview],
["--dsw-alias-button-ghost-active-fill", flat.ghost],
["--dsw-alias-button-primary-dimmed", flat.dimmed],
["--dsw-alias-button-elevated-fill", flat.elevated],
["--dsw-alias-button-contrast-fill", flat.contrast],
["--dsw-alias-settings-card-fill", flat.settings]
];
for (const [name, value] of flatList) out[name] = { light: value, dark: value };
			}
			return out;
		}

		/**
		 * Seek a hidden <video> to ~18% of its duration and snapshot one frame,
		 * capped at 2048 px. The host route supports Range, so only the head and
		 * the seek target are fetched. Used by the wallpaper texture upload.
		 */