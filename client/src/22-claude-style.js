		// ---------------------------------------------------------------------------
		// dsh-claude-style adapter
		//
		// dsh-claude-style (the Claude Code Desktop skin for the dsh web GUI)
		// already speaks the wallpaper-plugin protocol: while its stamp is on
		// <body>, its theme/wallpaper.css and theme/third-party.css read
		// body[data-we-wallpaper] as "a wallpaper plugin holds a layer behind the
		// canvas". With the mark set they stand the shell's fills down, paint one
		// canvas-colour mask over the wallpaper layers (body::after, z-index -1)
		// and surface their own background-opacity settings row.
		//
		// We are not that plugin and we never modify it: this file is the adapter
		// half. It watches for the skin's stamp, watches our own wallpaper layers
		// (the shader canvas, the web-mode frame), and keeps the protocol mark in
		// sync — body[data-we-wallpaper] is present exactly when the skin is
		// present AND one of our wallpaper layers is live behind the shell. The
		// skin's mask then takes over body::after, and our sheen stands down under
		// html[data-lg-claude-style="on"] (07-styles.js) so the mask sits directly
		// on the wallpaper layers instead of fighting our pseudo-element for it.
		//
		// The mark is the skin's contract, so it stays off while the skin is
		// absent: no reader exists then, and a stray mark would confuse other
		// wallpaper plugins that read it (the skin documents the mark as belonging
		// to another plugin, out of the host contract).
		// ---------------------------------------------------------------------------

		const CLAUDE_SKIN_ATTR = "data-dsh-claude-style";
		const CLAUDE_MARK_ATTR = "data-we-wallpaper";
		const CLAUDE_ADAPTER_ATTR = "data-lg-claude-style";

		/**
		 * The one decision the adapter makes: is the protocol mark owed right now?
		 * Pure so the test suite can hold it still. The skin must be present (the
		 * mark is its contract) and one of our wallpaper layers must be live: the
		 * shader canvas at full opacity, or the web-mode frame. The elysia module
		 * hides our canvas through CSS (opacity 0), which reads as no layer of
		 * ours at all, and the web mode parks the canvas the same way while the
		 * frame is the backdrop.
		 */
		function claudeMarkState({ skin, enabled, canvasLive, webLive }) {
			return Boolean(skin && enabled && (canvasLive || webLive));
		}

		/**
		 * Install the adapter once. A no-op outside the web GUI — the factory also
		 * runs under the client test harness, where there is no document — and a
		 * no-op where MutationObserver is missing, where the mark simply stays off.
		 */
		function installClaudeAdapter() {
			if (typeof document === "undefined" || !document.body || typeof MutationObserver === "undefined") return undefined;
			const body = document.body;
			const root = document.documentElement;

			let markOn = false;
			let watchedCanvas = null;

			const sync = () => {
				const skin = body.hasAttribute(CLAUDE_SKIN_ATTR);
				const enabled = root.dataset.lgEnabled === "on";
				let canvasLive = false;
				const canvas = document.querySelector("canvas[data-liquid-glass]");
				if (canvas && canvas.isConnected) {
					try {
						const style = getComputedStyle(canvas);
						// Only a canvas that actually paints counts: the engine parks it
						// at opacity 0 until the first frame, and a mode rule can park it
						// again. In both cases the shell must stay opaque — marking the
						// protocol there would ask the skin to reveal an empty layer.
						canvasLive = style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
					} catch {
						// A style read that throws means no live layer can be proven.
					}
				}
				const webLive = Boolean(document.querySelector(".lg-web-frame"));
				const want = claudeMarkState({ skin, enabled, canvasLive, webLive });
				if (want !== markOn) {
					markOn = want;
					if (want) body.setAttribute(CLAUDE_MARK_ATTR, "");
					else body.removeAttribute(CLAUDE_MARK_ATTR);
				}
				if (skin) root.dataset.lgClaudeStyle = "on";
				else delete root.dataset.lgClaudeStyle;
			};

			// The skin may load after us (plugin order is not ours to choose) and
			// may unload while the page lives: watch its stamp where it is written.
			// Our own layer events arrive as childList changes on <body> (the
			// shader canvas and the web frame mount and unmount there) and as the
			// lg-* mode attributes on <html> (web and elysia modes park the canvas
			// through CSS without touching the element). The canvas itself has to
			// be watched too: the engine reveals it by writing inline opacity after
			// the first painted frame, and that attribute change is the moment the
			// mark becomes owed — there is no later body or html mutation to catch.
			const attach = () => {
				observer.disconnect();
				observer.observe(body, {
					attributes: true,
					attributeFilter: [CLAUDE_SKIN_ATTR],
					childList: true,
				});
				observer.observe(root, {
					attributes: true,
					attributeFilter: ["data-lg-enabled", "data-lg-module", "data-lg-web", "data-lg-suppressed"],
				});
				const canvas = document.querySelector("canvas[data-liquid-glass]");
				watchedCanvas = canvas && canvas.isConnected ? canvas : null;
				if (watchedCanvas) observer.observe(watchedCanvas, { attributes: true, attributeFilter: ["style"] });
			};

			const observer = new MutationObserver(() => {
				// A replaced canvas is a new target; re-observe before deciding.
				const canvas = document.querySelector("canvas[data-liquid-glass]");
				if ((canvas && canvas.isConnected ? canvas : null) !== watchedCanvas) attach();
				sync();
			});
			attach();
			sync();
			return sync;
		}

		installClaudeAdapter();

		if (typeof globalThis !== "undefined") {
			globalThis.__claudeStyleAdapter = { claudeMarkState };
		}
