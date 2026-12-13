		function createLiquidCanvas(options = {}) {
			const onFault = typeof options.onFault === "function" ? options.onFault : () => {};
			const onInk = typeof options.onInk === "function" ? options.onInk : null;
			const onBeat = typeof options.onBeat === "function" ? options.onBeat : null;
			const canvas = document.createElement("canvas");
			canvas.setAttribute("aria-hidden", "true");
			canvas.dataset.liquidGlass = "canvas";
			Object.assign(canvas.style, {
				position: "fixed",
				inset: "0",
				width: "100%",
				height: "100%",
				zIndex: "-2",
				pointerEvents: "none",
				display: "block",
				// Hidden until the first real frame: an empty WebGL canvas is
				// opaque black and would flash a black window during startup.
				opacity: "0",
				transition: "opacity 420ms ease"
			});

			const gl = canvas.getContext("webgl", {
				antialias: false,
				alpha: false,
				depth: false,
				stencil: false,
				premultipliedAlpha: false,
				// Keep the last frame on screen when the guard freezes the loop;
				// otherwise a paused WebGL canvas can composite as transparent/black.
				preserveDrawingBuffer: true,
				powerPreference: options.powerPreference ?? "high-performance"
			});
			if (!gl) return null;

			let contextLost = false;
			// Our own dispose() loses the context on purpose; that event is not a fault.
			let disposed = false;
			// The canvas stays transparent until the first wallpaper frame is on
			// screen, so startup never flashes a black pane.
			let shown = false;
			function reveal() {
				if (shown) return;
				shown = true;
				// Inline !important: a stylesheet that parks the canvas with
				// opacity:0 !important must never keep a painted frame invisible.
				canvas.style.setProperty("opacity", "1", "important");
			}
			let running = false;
			let frame = 0;
			let lastRenderAt = 0;
			let lastTickAt = 0;
			let slowTicks = 0;
			let fastTicks = 0;
			let scaleIndex = 1;
			let idleTimer = 0;
			let resumeTimer = 0;
			const SCALES = [1, 0.8, 0.65, 0.5];
			const perf = {
				targetFps: 30,
				autoScale: true,
				idle: false,
				frames: 0,
				ms: 0,
				paused: new Set()
			};
			const frameInterval = () => (perf.targetFps > 0 ? 1000 / perf.targetFps : 0);

			let program;
			try {
				program = gl.createProgram();
				gl.attachShader(program, compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER));
				gl.attachShader(program, compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
				gl.linkProgram(program);
				if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
					throw new Error(`liquid-glass link: ${gl.getProgramInfoLog(program)}`);
				}
			} catch (error) {
				console.warn("[liquid-glass]", error);
				return null;
			}

			gl.useProgram(program);

			const buffer = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
			gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
			const aPos = gl.getAttribLocation(program, "aPos");
			gl.enableVertexAttribArray(aPos);
			gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

			const uniforms = {
				res: gl.getUniformLocation(program, "uRes"),
				jitter: gl.getUniformLocation(program, "uJitter"),
				screen: gl.getUniformLocation(program, "uScreen"),
				win: gl.getUniformLocation(program, "uWin"),
				scale: gl.getUniformLocation(program, "uScale"),
				dpr: gl.getUniformLocation(program, "uDpr"),
				texRes: gl.getUniformLocation(program, "uTexRes"),
				tex: gl.getUniformLocation(program, "uTex"),
				prev: gl.getUniformLocation(program, "uPrev"),
				blend: gl.getUniformLocation(program, "uBlend"),
				time: gl.getUniformLocation(program, "uTime"),
				sat: gl.getUniformLocation(program, "uSat"),
				dim: gl.getUniformLocation(program, "uDim"),
				flow: gl.getUniformLocation(program, "uFlow"),
				beat: gl.getUniformLocation(program, "uBeat"),
				ripple: gl.getUniformLocation(program, "uRipple"),
				mouse: gl.getUniformLocation(program, "uMouse"),
				fit: gl.getUniformLocation(program, "uFit"),
				pan: gl.getUniformLocation(program, "uPan"),
				flip: gl.getUniformLocation(program, "uFlip")
			};

			// Blur prepass program: the whole point is that the compositor never
			// runs `backdrop-filter` on top of the animated canvas. One blur pass
			// per wallpaper change, then the animated pass samples the result.
			let blurProgram = null;
			const blurUniforms = {};
			try {
				blurProgram = gl.createProgram();
				gl.attachShader(blurProgram, compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER));
				gl.attachShader(blurProgram, compileShader(gl, gl.FRAGMENT_SHADER, BLUR_FRAGMENT_SHADER));
				gl.linkProgram(blurProgram);
				if (!gl.getProgramParameter(blurProgram, gl.LINK_STATUS)) {
					gl.deleteProgram(blurProgram);
					blurProgram = null;
				}
			} catch {
				blurProgram = null;
			}
			if (blurProgram) {
				blurUniforms.tex = gl.getUniformLocation(blurProgram, "uTex");
				blurUniforms.texel = gl.getUniformLocation(blurProgram, "uTexel");
				blurUniforms.radius = gl.getUniformLocation(blurProgram, "uRadius");
				blurUniforms.aPos = gl.getAttribLocation(blurProgram, "aPos");
			}

			let texture = null;
			// Upscaler / AA stage. `off` keeps the legacy direct-to-canvas path.
			// The scene is rendered into `sceneTarget` only when a mode is active.
			const upscale = { mode: "off", scale: 1, msaa: 1 };
			const upscaler = typeof createUpscaler === "function" ? createUpscaler(gl) : null;
			let sceneTarget = null;
			const JITTER = [
				[0, 0], [-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25],
				[-0.375, 0], [0.375, 0], [0, -0.375], [0, 0.375]
			];
			let jitterIndex = 0;
			/** Blurred copy of the wallpaper: { tex, fbo, width, height }. */
			let blurTarget = null;
			/** Ping-pong partner for multi-pass blur; always a scratch buffer. */
			let blurTargetB = null;
			/** Snapshot of the previous blurred frame, used for the swap cross-fade. */
			let prevBlur = null;
			/** Scratch FBO used to copy a texture into the snapshot. */
			let copyFbo = null;
			let blendStart = 0;
			let textureError = "";
			let textureRequest = 0;
			// Task 8: a live wallpaper keeps re-uploading its texture on a timer
			// instead of freezing on the first decoded frame.
			let liveSource = null;
			let liveTimer = 0;
			let inkTimer = 0;
			let liveCanvas = null;
			let lastUploadAt = 0;
			let lastLiveTime = -1;
			// Fallback cadence only: sources with a frame clock drive their own uploads.
			const LIVE_INTERVAL = 33;
			// Motion wallpapers cap the post-process canvas below the static 1.5x DPR.
			// A live frame invalidates every backdrop-filter in the window, and the
			// compositor blurs those regions from the canvas at its backing size. At
			// 1.5x DPR one 1680x1119 FSR frame plus the UI blurs sat right at the
			// 33 ms budget; the video is already soft glass, so 1x (with a 1.4 MP
			// absolute ceiling for large windows) is visually indistinguishable and
			// leaves real headroom. Static wallpapers keep full DPR sharpness.
			const LIVE_UPSCALE_DPR = 1;
			const LIVE_UPSCALE_PIXELS = 1400000;
			const clock = { start: performance.now() };
			const mouse = { x: 0, y: 0 };
			let lastMouseAt = 0;
			const params = { sat: 1.6, dim: 0.08, flow: 0.85, blur: 10, fit: 0, pan: [0.5, 0.5], flip: [0, 0] };
			// The wallpaper is blurred by the prepass anyway, so above DPR_CAP
			// rendering costs DPR² fragments that cannot be seen. Both backends
			// share the same cap so switching engines never changes sharpness.
			const dpr = () => Math.min(DPR_CAP, window.devicePixelRatio || 1);

			function setScale(next) {
				const index = Math.max(0, Math.min(SCALES.length - 1, next));
				if (index === scaleIndex) return;
				scaleIndex = index;
				if (running && !perf.idle) schedule(true);
			}

			function resize() {
				// With an upscaler active the low internal resolution lives in
				// sceneTarget, not in the canvas. For live motion, however, the
				// post-process output itself is the expensive surface: cap it so FSR
				// and the compositor's backdrop blurs do not run at full DPR.
				const liveUpscale = upscale.mode !== "off" && Boolean(liveSource);
				const outputDpr = liveUpscale ? Math.min(dpr(), LIVE_UPSCALE_DPR) : dpr();
				const pixelCap = liveUpscale
					? Math.sqrt(LIVE_UPSCALE_PIXELS / Math.max(1, window.innerWidth * window.innerHeight))
					: Infinity;
				const ratio = Math.min(outputDpr, pixelCap) * (upscale.mode === "off" ? SCALES[scaleIndex] : 1);
				const width = Math.max(1, Math.round(window.innerWidth * ratio));
				const height = Math.max(1, Math.round(window.innerHeight * ratio));
				if (canvas.width !== width || canvas.height !== height) {
					canvas.width = width;
					canvas.height = height;
				}
				gl.viewport(0, 0, width, height);
				return ratio;
			}

			/** Copy the current blur target into the fade snapshot (no shader needed). */
			function copyToPrev(source) {				if (!source) return;
				if (!prevBlur || prevBlur.width !== source.width || prevBlur.height !== source.height) {
					if (prevBlur) gl.deleteTexture(prevBlur.tex);
					const tex = gl.createTexture();
					gl.bindTexture(gl.TEXTURE_2D, tex);
					gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, source.width, source.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
					prevBlur = { tex, width: source.width, height: source.height };
				}
				gl.bindFramebuffer(gl.FRAMEBUFFER, source.fbo);
				gl.bindTexture(gl.TEXTURE_2D, prevBlur.tex);
				gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, source.width, source.height);
				gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			}

			/**
			 * Copy any uploaded texture (the sharp wallpaper has no prepass) into the
			 * fade snapshot. Without this, blur = 0 skipped the cross-fade entirely and
			 * every recapture replaced the picture in one frame — the background
			 * "jumping" on each refresh.
			 */
			function snapshotTexture(source, width, height) {
				if (!source || !width || !height) return false;
				if (!prevBlur || prevBlur.width !== width || prevBlur.height !== height) {
					if (prevBlur) gl.deleteTexture(prevBlur.tex);
					const tex = gl.createTexture();
					gl.bindTexture(gl.TEXTURE_2D, tex);
					gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
					prevBlur = { tex, width, height };
				}
				if (!copyFbo) copyFbo = gl.createFramebuffer();
				gl.bindFramebuffer(gl.FRAMEBUFFER, copyFbo);
				gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, source, 0);
				gl.bindTexture(gl.TEXTURE_2D, prevBlur.tex);
				gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
				// Detach before the caller frees the source texture.
				gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
				gl.bindFramebuffer(gl.FRAMEBUFFER, null);
				return true;
			}

			/** Drop the live wallpaper source and its upload timer. */
			function stopLiveWallpaper() {
				if (liveTimer) clearInterval(liveTimer);
				liveTimer = 0;
				if (inkTimer) clearInterval(inkTimer);
				inkTimer = 0;
				if (liveSource) liveSource.stopFrames?.();
				if (liveSource) liveSource.dispose();
				liveSource = null;
				liveCanvas = null;
			}

			/** Upload the current live frame into the existing wallpaper texture. */
			function uploadLiveWallpaper() {
				if (!texture || !liveSource || !liveCanvas) return;
				if (perf.paused.size || !running) return;
				// Never upload faster than the renderer draws: a 60 fps video on a 30 fps
				// loop would pay for half its frames and show none of them.
				const now = performance.now();
				const interval = frameInterval();
				if (interval && now - lastUploadAt < interval * 0.9) return;
				// A paused or stalled decoder keeps handing back the same frame; uploading
				// it again costs a full texture copy and changes nothing on screen.
				const element = liveSource.element;
				if (element && typeof element.currentTime === "number") {
					if (element.currentTime === lastLiveTime) return;
					// A looping <video> decodes one near-black frame when it wraps to 0:00.
					// Uploading it paints the whole glass black for ~110 ms — the "blink" on
					// every loop. The timestamp makes that frame cheap to identify; the old
					// per-frame colour probe cost a GPU readback on every upload.
					const wrapped = lastLiveTime > 0.5 && element.currentTime < 0.15;
					lastLiveTime = element.currentTime;
					if (wrapped) return;
				}
				lastUploadAt = now;
				const liveFrame = liveWallpaperFrame(liveSource, liveCanvas);
				if (!liveFrame) return;
				gl.bindTexture(gl.TEXTURE_2D, texture.handle);
				gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
				// A scene canvas is resized after the player reports the scene aspect.
				// texSubImage2D would leave the old rows in place, so a size change has
				// to reallocate the texture before uploading the new frame.
				if (texture.width !== liveFrame.width || texture.height !== liveFrame.height) {
					gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, liveFrame);
					texture.width = liveFrame.width;
					texture.height = liveFrame.height;
				} else {
					// DOM-source overload: width/height are only valid on the
					// ArrayBufferView overload. Passing the canvas to the typed-array
					// form throws and silently stops every live upload.
					gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, liveFrame);
				}
				renderBlur();
				lastRenderAt = 0;
				schedule(true);
			}

			/** Start uploading a decoded live source, driven by its own frame clock. */
			function startLiveWallpaper(source, canvas) {
				stopLiveWallpaper();
				liveSource = source;
				liveCanvas = canvas;
				lastUploadAt = 0;
				lastLiveTime = -1;
				// The interval is the safety net: requestVideoFrameCallback only fires while
				// the compositor keeps presenting the (off-screen) video, which is not
				// guaranteed. Both paths land in the same throttled upload.
				liveTimer = setInterval(uploadLiveWallpaper, LIVE_INTERVAL);
				// 2 Hz, not 4 Hz: measureInk forces a 2D canvas readback, and on a live
				// video that sync lands in the middle of the frame loop. Text ink does not
				// need four probes a second; the color transition is animated anyway.
				inkTimer = setInterval(sampleLiveInk, 500);
				if (source.onFrame) source.onFrame(uploadLiveWallpaper);
			}

			/**
			 * Colour probes are far slower than one texture upload (getImageData forces a
			 * pipeline sync), so live ink is sampled on its own 2 Hz clock. The canvas
			 * already holds the newest uploaded frame; nothing is drawn twice.
			 */
			function sampleLiveInk() {
				if (!liveCanvas || perf.paused.size) return;
				const sample = measureInk(liveCanvas, 10);
				if (sample && !isBlackSwap(sample)) onInk?.(sample);
			}

			/** Free one blur target (idempotent). */
			function freeTarget(target) {
				if (!target) return null;
				gl.deleteFramebuffer(target.fbo);
				gl.deleteTexture(target.tex);
				return null;
			}

			/** (Re)allocate one full-resolution blur target, freeing the old one. */
			function makeTarget(current, width, height) {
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

			/**
			 * One-shot blur of the current wallpaper into an FBO. Runs on upload and
			 * when the blur slider moves — never per frame.
			 *
			 * Full resolution on purpose: a half-size target lets the bilinear
			 * upscale do part of the blurring, which smears icons and text into
			 * astigmatism. Only the 13-tap poisson kernel blurs, and blur = 0 skips
			 * the pass entirely so the wallpaper stays pixel-sharp.
			 *
			 * One 13-tap pass bands visibly past ~10 texels, so the same kernel is
			 * ping-ponged 1–4 times: the slider maps to a target radius in texture
			 * texels, the pass count grows with it, and every pass keeps its radius
			 * inside the kernel's well-sampled range. That is what makes 100% soft
			 * instead of a clamped, undersampled smear.
			 */
			function renderBlur() {
				if (!blurProgram || !texture) return;
				if (params.blur <= 0.5) {
					// Sharp mode: sample the wallpaper directly, zero extra GPU memory.
					blurTarget = freeTarget(blurTarget);
					blurTargetB = freeTarget(blurTargetB);
					return;
				}
				const width = texture.width;
				const height = texture.height;
				// Keep the previous blurred frame for the cross-fade before the
				// targets are reused.
				if (blurTarget) copyToPrev(blurTarget);
				const pixelScale = width / Math.max(1, window.innerWidth || width);
				const targetRadius = Math.min(36, Math.max(1.2, params.blur * pixelScale * 0.9));
				const passes = Math.max(1, Math.min(4, Math.ceil(targetRadius / 9)));
				const radius = Math.max(1.2, Math.min(10, targetRadius / passes));
				blurTarget = makeTarget(blurTarget, width, height);
				// Single-pass blurs read the source straight into blurTarget, so the
				// scratch buffer (another full-resolution texture) is pure waste.
				blurTargetB = passes > 1 ? makeTarget(blurTargetB, width, height) : freeTarget(blurTargetB);
				gl.useProgram(blurProgram);
				gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
				if (blurUniforms.aPos >= 0) {
					gl.enableVertexAttribArray(blurUniforms.aPos);
					gl.vertexAttribPointer(blurUniforms.aPos, 2, gl.FLOAT, false, 0, 0);
				}
				gl.uniform1i(blurUniforms.tex, 0);
				gl.uniform2f(blurUniforms.texel, 1 / width, 1 / height);
				gl.uniform1f(blurUniforms.radius, radius);
				let source = texture.handle;
				let finalIsB = false;
				for (let pass = 0; pass < passes; pass++) {
					const dest = pass % 2 === 0 ? blurTarget : blurTargetB;
					gl.bindFramebuffer(gl.FRAMEBUFFER, dest.fbo);
					gl.viewport(0, 0, width, height);
					gl.activeTexture(gl.TEXTURE0);
					gl.bindTexture(gl.TEXTURE_2D, source);
					gl.drawArrays(gl.TRIANGLES, 0, 3);
					source = dest.tex;
					finalIsB = pass % 2 === 1;
				}
				// The main pass always samples blurTarget: swap the pair when the
				// final pass landed in the scratch buffer.
				if (finalIsB) {
					const swap = blurTarget;
					blurTarget = blurTargetB;
					blurTargetB = swap;
				}
				gl.bindFramebuffer(gl.FRAMEBUFFER, null);
				// Start the 420 ms cross-fade from the snapshot to the fresh blur.
				blendStart = prevBlur ? performance.now() : 0;
				gl.useProgram(program);
				gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
				gl.enableVertexAttribArray(aPos);
				gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
			}

			/** Where the window sits on screen, in CSS pixels (plus canvas scale). */
			function geometry() {
				const dpr = window.devicePixelRatio || 1;
				const screenW = window.screen?.width || window.innerWidth;
				const screenH = window.screen?.height || window.innerHeight;
				const frameX = Math.max(0, ((window.outerWidth || window.innerWidth) - window.innerWidth) / 2);
				const frameY = Math.max(0, (window.outerHeight || window.innerHeight) - window.innerHeight);
				const left = (window.screenX || 0) + frameX;
				const top = (window.screenY || 0) + frameY;
				const scale = canvas.width / Math.max(1, window.innerWidth);
				return { dpr, screenW, screenH, left, scale, winBottom: screenH - (top + window.innerHeight) };
			}

			function render(now) {
				resize();
				const outputW = canvas.width;
				const outputH = canvas.height;
				const active = Boolean(upscaler && (upscale.mode !== "off" || upscale.msaa > 1));
				// Tell the post pass whether the source is moving video/animation. It
				// disables temporal accumulation and resets stale history on transitions.
				if (upscaler) upscaler.setLiveMotion?.(Boolean(liveSource));
				// Internal resolution: upscale scale times the SSAA factor. The
				// pixel budget keeps a 4K + 4x request from allocating a 8K
				// RGBA texture on an iGPU.
				const adaptive = upscale.mode === "off" ? 1 : SCALES[scaleIndex];
				// Upscaling and SSAA are mutually exclusive. (The setting key is
				// still "msaa" for compatibility; this is SSAA, not hardware MSAA.)
				// Never multiply them: FSR1 at 65% plus 4x SSAA would render at
				// 2.6x and then "upscale" to a smaller output, a downscale.
				let factor =
					upscale.mode === "off"
						? Math.max(1, Math.min(4, upscale.msaa || 1))
						: Math.max(0.125, Math.min(1, (upscale.scale || 1) * adaptive));
				const budget = 16000000;
				if (outputW * outputH * factor * factor > budget) {
					factor = Math.max(0.25, Math.sqrt(budget / Math.max(1, outputW * outputH)));
				}
				const internalW = active ? Math.max(1, Math.round(outputW * factor)) : outputW;
				const internalH = active ? Math.max(1, Math.round(outputH * factor)) : outputH;
				const drawScale = internalW / Math.max(1, window.innerWidth);
				const jitter = active && upscale.mode === "taau" ? JITTER[jitterIndex++ % JITTER.length] : [0, 0];

				// Re-bind the main program: the post pass leaves its own program
				// and vertex attribute state current.
				gl.useProgram(program);
				gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
				gl.enableVertexAttribArray(aPos);
				gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
				gl.uniform2f(uniforms.res, internalW, internalH);
				gl.uniform2f(uniforms.jitter, jitter[0], jitter[1]);
				gl.uniform1f(uniforms.scale, drawScale);
				gl.uniform1f(uniforms.time, (now - clock.start) / 1000);
				gl.uniform1f(uniforms.sat, params.sat);
				gl.uniform1f(uniforms.dim, params.dim);
				gl.uniform1f(uniforms.flow, params.flow);
				gl.uniform1f(uniforms.fit, params.fit);
				gl.uniform2f(uniforms.pan, params.pan[0], params.pan[1]);
				gl.uniform2f(uniforms.flip, params.flip[0], params.flip[1]);
				gl.uniform1f(uniforms.beat, onBeat ? Math.max(0, Math.min(1, Number(onBeat()) || 0)) : 0);
				// Ripple only while the pointer is actually moving: a parked cursor
				// skips the sin/exp pair for the whole screen.
				gl.uniform1f(uniforms.ripple, performance.now() - lastMouseAt < 2500 ? 1 : 0);
				const geo = geometry();
				gl.uniform2f(uniforms.screen, geo.screenW, geo.screenH);
				gl.uniform2f(uniforms.win, geo.left, geo.winBottom);
				gl.uniform1f(uniforms.dpr, geo.dpr);
				gl.uniform2f(
					uniforms.mouse,
					(geo.left + mouse.x) / geo.screenW,
					1 - (geo.winBottom + (window.innerHeight - mouse.y)) / geo.screenH
				);
				// The blurred prepass is the display source, so the shader samples it
				// instead of the raw wallpaper — no compositor blur on top.
				const source = blurTarget || texture;
				const paint = (width, height, scale) => {
					gl.useProgram(program);
					gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
					gl.enableVertexAttribArray(aPos);
					gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
					gl.uniform2f(uniforms.res, width, height);
					gl.uniform1f(uniforms.scale, scale);
					if (!source) return;
					gl.activeTexture(gl.TEXTURE0);
					gl.bindTexture(gl.TEXTURE_2D, blurTarget ? blurTarget.tex : texture.handle);
					gl.uniform1i(uniforms.tex, 0);
					gl.uniform2f(uniforms.texRes, blurTarget ? blurTarget.width : texture.width, blurTarget ? blurTarget.height : texture.height);
					const blend = blendStart ? Math.min(1, (performance.now() - blendStart) / 420) : 1;
					if (blend >= 1) blendStart = 0;
					gl.uniform1f(uniforms.blend, blend);
					if (prevBlur && blend < 1) {
						gl.activeTexture(gl.TEXTURE1);
						gl.bindTexture(gl.TEXTURE_2D, prevBlur.tex);
						gl.uniform1i(uniforms.prev, 1);
					} else if (uniforms.prev) {
						// Bind the current frame so the shader never samples an empty unit.
						gl.activeTexture(gl.TEXTURE1);
						gl.bindTexture(gl.TEXTURE_2D, blurTarget ? blurTarget.tex : texture.handle);
						gl.uniform1i(uniforms.prev, 1);
					}
					gl.activeTexture(gl.TEXTURE0);
					gl.drawArrays(gl.TRIANGLES, 0, 3);
				};
				if (active) {
					sceneTarget = makeTarget(sceneTarget, internalW, internalH);
					gl.bindFramebuffer(gl.FRAMEBUFFER, sceneTarget.fbo);
					gl.viewport(0, 0, internalW, internalH);
					paint(internalW, internalH, drawScale);
					gl.bindFramebuffer(gl.FRAMEBUFFER, null);
					const ok = upscaler.render(sceneTarget, outputW, outputH);
					if (!ok) {
						// A shader compile failure must not leave a black canvas:
						// fall back to the native path for the rest of the session.
						upscale.mode = "off";
						upscale.msaa = 1;
						gl.viewport(0, 0, outputW, outputH);
						paint(outputW, outputH, outputW / Math.max(1, window.innerWidth));
					}
				} else {
					gl.bindFramebuffer(gl.FRAMEBUFFER, null);
					gl.viewport(0, 0, outputW, outputH);
					paint(outputW, outputH, outputW / Math.max(1, window.innerWidth));
				}
				if (source) reveal();
				perf.frames += 1;
				lastRenderAt = now;
			}

			/** Adapt the resolution from the rAF cadence: only a real stall downsamples. */
			function adapt(gap) {
				if (!perf.autoScale) return;
				// Never adapt from throttled background frames: Chromium stretches
				// rAF gaps to seconds for occluded windows, which is not a real stall.
				if (!document.hasFocus() || document.visibilityState !== "visible") return;
				if (gap > 1000) return;
				const target = 1000 / 60;
				if (gap > Math.max(34, target * 1.6)) {
					slowTicks += 1;
					fastTicks = 0;
				} else if (gap < target * 1.35) {
					fastTicks += 1;
					slowTicks = 0;
				} else {
					slowTicks = 0;
					fastTicks = 0;
				}
				if (slowTicks >= 10) {
					setScale(scaleIndex + 1);
					slowTicks = 0;
				} else if (fastTicks >= 300) {
					setScale(scaleIndex - 1);
					fastTicks = 0;
				}
			}

			function tick(now) {
				frame = 0;
				if (!running || contextLost) return;
				// A paused (unfocused / hidden) window must not keep a rAF alive:
				// the loop stays fully parked until focus returns.
				if (perf.paused.size) return;
				if (perf.idle) return; // Fully suspended until wake().
				const gap = lastTickAt ? now - lastTickAt : 16.7;
				lastTickAt = now;
				const interval = frameInterval();
				const due = !interval || now - lastRenderAt >= interval - 0.5;
				if (due) {
					// Same rule as the WebGL renderer: the guard needs the render cost,
					// not the rAF gap, which is pinned to the fps cap.
					const startedAt = performance.now();
					render(now);
					const cost = performance.now() - startedAt;
					if (cost >= 0 && cost < 500) perf.ms = perf.ms ? perf.ms * 0.85 + cost * 0.15 : cost;
					if (gap > 0 && gap < 500) perf.frameGap = perf.frameGap ? perf.frameGap * 0.85 + gap * 0.15 : gap;
					lastRenderAt = now;
					adapt(gap);
				}
				schedule();
			}

			function schedule(force) {
				if (!running || perf.idle || perf.paused.size || contextLost) return;
				if (frame && !force) return;
				if (frame) cancelAnimationFrame(frame);
				frame = requestAnimationFrame(tick);
			}

			function stopFrames() {
				if (frame) cancelAnimationFrame(frame);
				frame = 0;
				lastTickAt = 0;
			}

			function stop() {
				running = false;
				clearTimeout(idleTimer);
				clearTimeout(resumeTimer);
				stopFrames();
			}

			function start() {
				if (running) return;
				running = true;
				perf.idle = false;
				// A window that was hidden when the canvas was created keeps the
				// default 300x150 backing store unless it re-measures here.
				resize();
				lastRenderAt = 0;
				lastTickAt = 0;
				schedule();
			}

			/** Layer 4: nothing changes visually, so stop asking the GPU for frames. */
			function armIdle() {
				clearTimeout(idleTimer);
				if (!running || perf.paused.size) return;
				if (params.flow > 0.02) return;
				idleTimer = setTimeout(() => {
					if (!running || perf.paused.size) return;
					if (params.flow > 0.02) return;
					perf.idle = true;
					stopFrames();
				}, 1500);
			}

			function wake() {
				if (!running || contextLost) return;
				perf.idle = false;
				resize();
				lastRenderAt = 0;
				schedule(true);
			}

			canvas.addEventListener(
				"webglcontextlost",
				(event) => {
					event.preventDefault();
					if (disposed) return;
					contextLost = true;
					stop();
					onFault("lost");
				},
				false
			);
			canvas.addEventListener("webglcontextrestored", () => onFault("restored"), false);

			// The canvas must re-measure when the window is restored or resized,
			// otherwise it keeps the 300x150 default and the whole shader runs at
			// that resolution while CSS stretches the result.
			const onWindowResize = () => {
				if (!running) return;
				resize();
				lastRenderAt = 0;
				schedule(true);
			};
			window.addEventListener("resize", onWindowResize, { passive: true });

			/**
			 * Pull a single frame out of a video wallpaper. Range support on the
			 * host route means only the beginning + the seek target are fetched.
			 */
			/** Upload the first frame of a live source and start its upload clock. */
			function startLiveSource(live) {
				const canvas = document.createElement("canvas");
				const liveFrame = liveWallpaperFrame(live, canvas);
				if (!liveFrame) return false;
				// A video may open on a black frame; that is a transient
				// state, not a failed capture, so it must not refuse the
				// wallpaper. Only skip its ink vote until it has content.
				const liveSample = measureInk(liveFrame);
				if (!isBlackSwap(liveSample)) onInk?.(liveSample);
				const liveHandle = gl.createTexture();
				gl.bindTexture(gl.TEXTURE_2D, liveHandle);
				gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, liveFrame);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
				if (params.blur <= 0.5 && texture && snapshotTexture(texture.handle, texture.width, texture.height)) {
					blendStart = performance.now();
				}
				if (texture) gl.deleteTexture(texture.handle);
				texture = { handle: liveHandle, width: liveFrame.width, height: liveFrame.height };
				textureError = "";
				// The shader still runs under a paused rAF; reveal from the data path
				// too so a wallpaper set while the window is hidden is visible on return.
				reveal();
				renderBlur();
				startLiveWallpaper(live, canvas);
				if (running) {
					lastRenderAt = 0;
					schedule(true);
				}
				return true;
			}

			/**
			 * Use another WebGL2 canvas (for example the WebWallGL scene player) as
			 * the live wallpaper source. The texture keeps the canvas resolution, so
			 * the caller should size its stage to the scene aspect ratio first.
			 */
			async function setWallpaperCanvas(sourceCanvas) {
				const request = ++textureRequest;
				try {
					stopLiveWallpaper();
					if (!sourceCanvas || !sourceCanvas.width || !sourceCanvas.height) {
						throw new Error("canvas wallpaper has no pixels yet");
					}
					const live = {
						kind: "canvas",
						element: sourceCanvas,
						ready: Promise.resolve(true),
						onFrame: null,
						stopFrames() {},
						dispose() {}
					};
					if (!startLiveSource(live)) throw new Error("canvas wallpaper has no frame");
					if (request !== textureRequest) return false;
					return true;
				} catch (error) {
					textureError = String(error?.message ?? error);
					console.warn("[liquid-glass] canvas wallpaper failed", error);
					return false;
				}
			}

			/** Detach a live canvas/video source without replacing the current texture. */
			function clearWallpaperSource() {
				textureRequest++;
				stopLiveWallpaper();
			}

			async function setWallpaper(url, kind = "image") {
				const request = ++textureRequest;
				try {
					// A live source belongs to exactly one wallpaper; replacing the
					// wallpaper replaces the source even if the new upload later fails.
					stopLiveWallpaper();
					if (kind === "video" || kind === "animation") {
						const live = createLiveWallpaper(url, kind);
						const liveReady = await live.ready;
						if (request !== textureRequest || !liveReady) {
							live.dispose();
							if (request !== textureRequest) return;
							throw new Error("live wallpaper failed to decode");
						}
						if (!startLiveSource(live)) {
							live.dispose();
							throw new Error("live wallpaper has no frame");
						}
						return true;
					}
					// Cap every texture so a 4K wallpaper cannot blow up VRAM on an iGPU.
					const MAX_TEX = 2048;
					/** @type {TexImageSource} */
					let source;
					if (kind === "video") {
						source = await frameFromVideo(url);
						if (request !== textureRequest) return;
					} else {
						const response = await fetch(url, { cache: "no-store", credentials: "same-origin" });
						if (!response.ok) throw new Error(`HTTP ${response.status}`);
						const blob = await response.blob();
						let bitmap = await createImageBitmap(blob);
						if (request !== textureRequest) {
							bitmap.close?.();
							return;
						}
						const widest = Math.max(bitmap.width, bitmap.height);
						if (widest > MAX_TEX) {
							const factor = MAX_TEX / widest;
							const scaled = await createImageBitmap(blob, {
								resizeWidth: Math.round(bitmap.width * factor),
								resizeHeight: Math.round(bitmap.height * factor),
								resizeQuality: "high"
							});
							bitmap.close?.();
							bitmap = scaled;
						}
						source = bitmap;
					}
					// Read the dimensions before close(): a closed ImageBitmap reports 0x0.
					const sourceWidth = source.width;
					const sourceHeight = source.height;
					const sample = measureInk(source);
					if (isBlackSwap(sample)) {
						source.close?.();
						reportClientError(`blackframe: refused a capture that measured ${sample.lum}`);
						return false;
					}
					onInk?.(sample);
					const handle = gl.createTexture();
					gl.bindTexture(gl.TEXTURE_2D, handle);
					// Rows are uploaded top-down; the shader flips V explicitly.
					gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
					gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
					gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
					source.close?.();
					// Sharp mode draws the raw texture, so the old one has to be kept for
					// one cross-fade before it is freed; otherwise the swap is a hard cut.
					if (params.blur <= 0.5 && texture && snapshotTexture(texture.handle, texture.width, texture.height)) {
						blendStart = performance.now();
					}
					if (texture) gl.deleteTexture(texture.handle);
					texture = { handle, width: sourceWidth, height: sourceHeight };
					textureError = "";
					reveal();
					renderBlur();
					if (running) {
						lastRenderAt = 0;
						schedule(true);
					}
					return true;
				} catch (error) {
					textureError = String(error?.message ?? error);
					console.warn("[liquid-glass] wallpaper texture failed", error);
					return false;
				}
			}

			return {
				canvas,
				setWallpaper,
				setWallpaperCanvas,
				clearWallpaperSource,
				setParams(next) {
					if (typeof next.sat === "number") params.sat = next.sat;
					if (typeof next.dim === "number") params.dim = next.dim;
					if (typeof next.flow === "number") params.flow = next.flow;
				if (typeof next.fit === "number") params.fit = next.fit;
				if (Array.isArray(next.pan)) params.pan = next.pan;
				if (Array.isArray(next.flip)) params.flip = next.flip;
					if (typeof next.blur === "number" && next.blur !== params.blur) {
						params.blur = next.blur;
						renderBlur();
					}
					armIdle();
				},
				setMouse(x, y) {
					mouse.x = x;
					mouse.y = y;
					lastMouseAt = performance.now();
				},
				setTargetFps(value) {
					const next = Number.isFinite(value) ? Math.max(0, Math.min(240, value)) : 30;
					if (next === perf.targetFps) return;
					perf.targetFps = next;
					lastRenderAt = 0;
					schedule(true);
				},
				setAutoScale(value) {
					perf.autoScale = Boolean(value);
					if (!perf.autoScale) setScale(0);
				},
				setUpscale(next) {
					if (!next || typeof next !== "object") return;
					const modes = ["off", "bilinear", "bicubic", "lanczos", "fsr1", "taau", "checker", "neural"];
					const wantsMode = typeof next.mode === "string" && modes.includes(next.mode);
					const wantsMsaa = Number.isFinite(next.msaa) && [1, 2, 4].includes(Number(next.msaa));
					let nextMode = wantsMode ? next.mode : upscale.mode;
					let nextMsaa = wantsMsaa ? Number(next.msaa) : upscale.msaa;
					// Last line of defence for stale callers or older persisted
					// settings: an explicit upscaler choice wins and forces AA to 1x.
					if (nextMode !== "off" && nextMsaa > 1) {
						if (wantsMode) nextMsaa = 1;
						else if (wantsMsaa) nextMode = "off";
						else nextMsaa = 1;
					}
					upscale.mode = nextMode;
					upscale.msaa = nextMsaa;
					if (Number.isFinite(next.scale)) upscale.scale = Math.max(0.25, Math.min(1, Number(next.scale)));
					if (upscaler) {
						upscaler.setOptions({ mode: upscale.mode });
						if (upscale.mode !== "taau") upscaler.resetHistory();
					}
					if (upscale.mode === "off" && upscale.msaa === 1) sceneTarget = freeTarget(sceneTarget);
					resize();
					lastRenderAt = 0;
					schedule(true);
				},
				setPaused(reason, paused) {
					const key = String(reason || "manual");
					if (paused) {
						perf.paused.add(key);
						stopFrames();
					} else {
						perf.paused.delete(key);
						if (!perf.paused.size) {
							clearTimeout(resumeTimer);
							resumeTimer = setTimeout(() => {
								if (!running || perf.paused.size || perf.idle) return;
								lastRenderAt = 0;
								lastTickAt = 0;
								schedule(true);
							}, 300);
						}
					}
				},
				wake,
				hasTexture() {
					return Boolean(texture);
				},
				/**
				 * Closed-loop GPU cost of one full frame: render + gl.finish() so the
				 * timer stops only after the driver retired the draw calls.
				 */
				benchmark(count = 120) {
					if (!texture) return null;
					const frames = Math.max(10, Math.min(600, Math.round(count)));
					const probe = new Uint8Array(4);
					const started = performance.now();
					for (let frameIndex = 0; frameIndex < frames; frameIndex++) {
						render(started + frameIndex * 16.7);
						// gl.finish() alone still lets ANGLE batch; a 1px readback is the
						// only call that cannot return before the GPU retired the frame.
						gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, probe);
					}
					const elapsed = performance.now() - started;
					return {
						frames,
						msPerFrame: Number((elapsed / frames).toFixed(3)),
						canvas: [canvas.width, canvas.height],
						tex: [texture.width, texture.height],
						blur: blurTarget ? [blurTarget.width, blurTarget.height] : null,
						scale: SCALES[scaleIndex]
					};
				},
				stats() {
					return {
						mode: contextLost
							? "lost"
							: perf.idle
								? "idle"
								: perf.paused.size
									? "paused"
									: "running",
						scale: SCALES[scaleIndex],
						fps: perf.targetFps,
						frames: perf.frames,
						paused: Array.from(perf.paused),
						focus: document.hasFocus(),
						vis: document.visibilityState,
						vp: [window.innerWidth, window.innerHeight],
						geo: {
							scr: [screen.width, screen.height],
							dpr: window.devicePixelRatio,
							pos: [window.screenX, window.screenY],
							canvas: [canvas.width, canvas.height],
							scale: canvas.width / Math.max(1, window.innerWidth)
						},
						tex: texture ? [texture.width, texture.height] : null,
						blur: blurTarget ? [blurTarget.width, blurTarget.height] : null,
						canvas: [canvas.width, canvas.height],
						ms: Math.round((perf.ms || 0) * 10) / 10,
						frameGap: Math.round((perf.frameGap || 0) * 10) / 10,
						texErr: textureError || null,
						upscale: { mode: upscale.mode, scale: upscale.scale, msaa: upscale.msaa, history: upscaler ? upscaler.stats().history : false },
						canvases: document.querySelectorAll("canvas").length,
						// Renderer-process JS heap, in MB. The rest of the renderer's
						// footprint is DOM, decoded images and GPU buffers; separating
						// the two stops a wallpaper plugin being blamed for the chat.
						mem: performance.memory
							? {
									used: Math.round(performance.memory.usedJSHeapSize / 1048576),
									total: Math.round(performance.memory.totalJSHeapSize / 1048576),
									limit: Math.round(performance.memory.jsHeapSizeLimit / 1048576)
								}
							: null
					};
				},
				start,
				stop,
				dispose() {
					disposed = true;
					stop();
					stopLiveWallpaper();
					textureRequest += 1;
					if (texture) gl.deleteTexture(texture.handle);
					if (blurTarget) {
						blurTarget = freeTarget(blurTarget);
					}
					if (blurTargetB) {
						blurTargetB = freeTarget(blurTargetB);
					}
					sceneTarget = freeTarget(sceneTarget);
					if (upscaler) upscaler.dispose();
					if (prevBlur) {
						gl.deleteTexture(prevBlur.tex);
						prevBlur = null;
					}
					// copyFbo is created lazily by snapshotTexture() and survives every
					// other reset; without this it leaks one framebuffer per renderer
					// rebuild (every backend / degrade / webglEpoch change).
					if (copyFbo) gl.deleteFramebuffer(copyFbo);
					copyFbo = null;
					if (blurProgram) gl.deleteProgram(blurProgram);
					gl.deleteProgram(program);
					gl.deleteBuffer(buffer);
					window.removeEventListener("resize", onWindowResize);
					const lose = gl.getExtension("WEBGL_lose_context");
					if (lose) lose.loseContext();
					canvas.remove();
				}
			};
		}
