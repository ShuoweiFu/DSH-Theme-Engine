
		// ---------------------------------------------------------------------------
		// Dynamic Island (island/* sub-plugins, web presentation host)
		//
		// The host half lives in host/island.js and owns IslandState. This half is a
		// projection: it long-polls /liquid-glass/island/state, merges the host's
		// event-derived rows with the client's live session status, and answers real
		// approvals/questions through the SAME PendingApproval/PendingQuestion objects
		// the main window publishes. It never registers a second approval waterfall
		// listener, so there is exactly one decision write-back path.
		// ---------------------------------------------------------------------------

		const ISLAND_FOCUS_STORAGE_KEY = "dsh-liquid-glass.island.focus.v1";
		const ISLAND_FOCUS_SESSION_KEY = "dsh-liquid-glass.island.session";
		const ISLAND_LOWFX_KEY = "dsh-liquid-glass.island.lowfx.v3";
		const ISLAND_FOCUS_DEFAULT = Object.freeze({
			enabled: true,
			idleMinutes: 15,
			autoRepeatMinutes: 2,
			strict: false
		});
		// Island-only material defaults. These are intentionally independent of
		// DEFAULT_SETTINGS.moduleValues: the island keeps its own optical budget
		// even when the background module's tint/veil changes.
		const ISLAND_MATERIAL_DEFAULT = Object.freeze({
			mode: "auto",
			opacity: 0.66,
			blur: 30,
			saturation: 1.34,
			brightness: 1.02,
			highlight: 0.5,
			grain: 0.18
		});
		let islandFocusInitial = null;
		const ISLAND_STATUS_KEYS = {
			idle: "islandStatusIdle",
			thinking: "islandStatusThinking",
			tool_running: "islandStatusToolRunning",
			awaiting_approval: "islandStatusApproval",
			awaiting_input: "islandStatusInput",
			completed: "islandStatusCompleted",
			failed: "islandStatusFailed",
			cancelled: "islandStatusCancelled"
		};

		function islandText(t, key, vars) {
			let value = t(key);
			if (vars) {
				for (const name of Object.keys(vars)) {
					value = value.split("{" + name + "}").join(String(vars[name]));
				}
			}
			return value;
		}

		function islandMinutesLabel(t, minutes) {
			return islandText(t, "islandFocusMinutes", { n: minutes });
		}

		function islandShort(value, max) {
			const text = typeof value === "string" ? value.trim() : "";
			if (!text) return "";
			if (text.length <= max) return text;
			return text.slice(0, Math.max(1, max - 1)) + "…";
		}

		const ISLAND_APPROVAL_DETAIL_KEYS = {
			command: "islandApprovalCommand",
			path: "islandApprovalPath",
			url: "islandApprovalUrl",
			query: "islandApprovalQuery",
			code: "islandApprovalCode",
			arguments: "islandApprovalArguments"
		};

		const ISLAND_APPROVAL_DETAIL_LIMIT = 4000;
		const ISLAND_APPROVAL_SHELL_TOOLS = { bash: true, shell: true, sh: true, zsh: true, pwsh: true, powershell: true, cmd: true, terminal_send: true, execute: true };
		/**
		 * Approval detail bridge. shell.overlay cannot read Chat state directly
		 * (its standard props have no useChat), but conversation.approval.detail
		 * does receive useChat and { callId }. A dynamic registration shadows the
		 * shipped ApprovalCommand entry for single slots; this probe resolves the
		 * call recursively through subCalls (PTC approvals target a subCallId),
		 * publishes the human-visible operation for the island, and still returns
		 * the same command string the shipped component returned so the main
		 * approval card is unchanged.
		 */
		const islandApprovalDetailStore = (() => {
			const entries = new Map();
			const listeners = new Set();
			let version = 0;
			const emit = () => {
				version += 1;
				for (const listener of Array.from(listeners)) {
					try {
						listener();
					} catch (error) {
						// A projection subscriber must never break the approval card.
					}
				}
			};
			const drop = (id) => {
				if (!entries.has(id)) return;
				entries.delete(id);
				emit();
			};
			return {
				subscribe(listener) {
					if (typeof listener !== "function") return () => {};
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
				getVersion() {
					return version;
				},
				get(callId) {
					return callId ? entries.get(String(callId)) || null : null;
				},
				publish(callId, detail) {
					if (!callId) return;
					const id = String(callId);
					if (!detail || typeof detail.text !== "string" || !detail.text.trim()) {
						drop(id);
						return;
					}
					const next = {
						kind: typeof detail.kind === "string" && detail.kind ? detail.kind : "arguments",
						text: detail.text,
						truncated: detail.truncated === true
					};
					const current = entries.get(id);
					if (current && current.kind === next.kind && current.text === next.text && current.truncated === next.truncated) return;
					entries.set(id, next);
					emit();
				}
			};
		})();

		function islandApprovalDetailText(kind, text) {
			const normalized = typeof text === "string" ? text : "";
			if (!normalized.trim()) return null;
			return {
				kind,
				text: normalized.length > ISLAND_APPROVAL_DETAIL_LIMIT ? normalized.slice(0, ISLAND_APPROVAL_DETAIL_LIMIT) : normalized,
				truncated: normalized.length > ISLAND_APPROVAL_DETAIL_LIMIT
			};
		}

		function islandApprovalArgField(args, names) {
			for (const name of names) {
				const value = args && args[name];
				if (typeof value === "string" && value.trim()) return value;
			}
			return "";
		}

		function islandApprovalParseArguments(raw) {
			if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
			if (typeof raw !== "string" || !raw.trim()) return null;
			try {
				const parsed = JSON.parse(raw);
				return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
			} catch (error) {
				return null;
			}
		}

		/** Mirrors host/island.js approvalDetailFromArguments. */
		function islandApprovalDetailFromArguments(raw, toolName) {
			if (raw === undefined || raw === null || raw === "") return null;
			let args = raw;
			if (typeof raw === "string") {
				const text = raw.trim();
				if (!text) return null;
				try {
					args = JSON.parse(text);
				} catch (error) {
					return islandApprovalDetailText("arguments", raw);
				}
			}
			if (!args || typeof args !== "object" || Array.isArray(args)) {
				return typeof raw === "string" ? islandApprovalDetailText("arguments", raw) : null;
			}
			const tool = typeof toolName === "string" ? toolName.toLowerCase() : "";
			const path = islandApprovalArgField(args, ["file_path", "filePath", "path", "filename", "file"]);
			if (tool === "write") {
				const content = islandApprovalArgField(args, ["content", "text", "data"]);
				const parts = [path, content].filter(Boolean);
				if (parts.length) return islandApprovalDetailText("code", parts.join("\n\n"));
			}
			if (tool === "edit" || tool === "str_replace" || tool === "str-replace") {
				const oldText = typeof args.old_string === "string" ? args.old_string : "";
				const newText = typeof args.new_string === "string" ? args.new_string : "";
				if (oldText || newText) {
					const parts = [];
					if (path) parts.push(path);
					if (oldText) parts.push("--- old_string\n" + oldText);
					if (newText) parts.push("+++ new_string\n" + newText);
					return islandApprovalDetailText("code", parts.join("\n\n"));
				}
				if (path) return islandApprovalDetailText("path", path);
			}
			const command = islandApprovalArgField(args, ["command", "cmd", "script"]);
			if (command) return islandApprovalDetailText("command", command);
			if (path) return islandApprovalDetailText("path", path);
			const url = islandApprovalArgField(args, ["url", "uri", "href"]);
			if (url) return islandApprovalDetailText("url", url);
			const query = islandApprovalArgField(args, ["query", "pattern", "glob"]);
			if (query) {
				const scope = islandApprovalArgField(args, ["path", "file_path", "filePath"]);
				return islandApprovalDetailText("query", scope && scope !== query ? query + "\n" + scope : query);
			}
			const code = islandApprovalArgField(args, ["patch", "diff", "code", "source"]);
			if (code) return islandApprovalDetailText("code", code);
			try {
				return islandApprovalDetailText("arguments", JSON.stringify(args, null, 2));
			} catch (error) {
				return islandApprovalDetailText("arguments", String(raw));
			}
		}

		function islandFindChatToolCall(root, callId) {
			if (!root || !callId) return null;
			if (root.callId === callId) return root;
			const subCalls = Array.isArray(root.subCalls) ? root.subCalls : [];
			for (const sub of subCalls) {
				const found = islandFindChatToolCall(sub, callId);
				if (found) return found;
			}
			return null;
		}

		function islandFindChatToolCallInSnapshot(snapshot, callId) {
			if (!snapshot || !callId || !snapshot.nodes) return null;
			const nodes = typeof snapshot.nodes.values === "function" ? snapshot.nodes.values() : Array.isArray(snapshot.nodes) ? snapshot.nodes : [];
			for (const node of nodes) {
				if (!node || node.kind !== "tool-call" || !node.data || !node.data.root) continue;
				const found = islandFindChatToolCall(node.data.root, callId);
				if (found) return found;
			}
			return null;
		}

		function islandApprovalDetailFromChatCall(call) {
			if (!call) return null;
			const args = islandApprovalParseArguments(call.argsRaw) || (call.args && typeof call.args === "object" ? call.args : null);
			return islandApprovalDetailFromArguments(args, call.name);
		}

		function islandApprovalCommandFromChatCall(call) {
			if (!call) return null;
			const args = islandApprovalParseArguments(call.argsRaw) || (call.args && typeof call.args === "object" ? call.args : null);
			if (!args) return null;
			if (typeof args.command === "string" && args.command.trim()) return args.command;
			if (call.name === "terminal_send" && typeof args.text === "string" && args.text.trim()) return args.text;
			return null;
		}

		function islandApprovalDetailKind(text, toolName) {
			const value = typeof text === "string" ? text.trim() : "";
			if (!value) return "arguments";
			if (/^https?:\/\/\S+$/i.test(value)) return "url";
			if (/^(?:diff --git |--- |\+\+\+ |@@ )/m.test(value)) return "code";
			if (/^[A-Za-z]:[\\/][^\n]*$/.test(value) || (/^\/[^\n]*$/.test(value) && !/\s/.test(value))) return "path";
			const tool = typeof toolName === "string" ? toolName.toLowerCase() : "";
			if (ISLAND_APPROVAL_SHELL_TOOLS[tool] || /^(?:git|npm|pnpm|node|python|python3|pwsh|powershell|cd|ls|dir|rm|mv|cp|curl)\b/i.test(value)) return "command";
			return "arguments";
		}

		/** Last-resort fallback: the shipped detail slot still renders the command
		 * for root-call approvals, so read it from the main card when the bridge
		 * has not published yet (first frame) or the probe is not mounted. */
		function islandApprovalDetailFromDom(pending) {
			if (typeof document === "undefined" || !document.querySelectorAll) return null;
			// Only exact request-key/callId matches are safe: reading the sole
			// on-screen approval card for a different session would attach the wrong
			// command to a decision, which is worse than showing no detail.
			const keys = [pending && pending.key, pending && pending.callId].filter(Boolean).map(String);
			if (!keys.length) return null;
			try {
				const cards = document.querySelectorAll("[data-approval-key]");
				let card = null;
				for (const candidate of cards) {
					if (keys.includes(String(candidate.getAttribute("data-approval-key") || ""))) {
						card = candidate;
						break;
					}
				}
				if (!card) return null;
				const block = card.querySelector("div[class*='_command']");
				const text = block && block.textContent ? block.textContent.trim() : "";
				if (!text) return null;
				return islandApprovalDetailText(islandApprovalDetailKind(text, pending && pending.toolName), text);
			} catch (error) {
				return null;
			}
		}

		function islandApprovalReason(row, pending, lang) {
			const display = pending && pending.displayReason;
			let localized = "";
			if (typeof display === "string") localized = display;
			else if (display && typeof display === "object") localized = display[lang] || display[String(lang).split("-")[0]] || display.en || "";
			return localized || (pending && pending.reason) || (row && row.approval && row.approval.reason) || "";
		}

		function islandApprovalDetail(row, pending) {
			const candidates = [pending && pending.detail, row && row.approval && row.approval.detail];
			for (const source of candidates) {
				if (!source) continue;
				if (typeof source === "string" && source.trim()) return { kind: "arguments", text: source, truncated: false };
				if (typeof source === "object" && typeof source.text === "string" && source.text.trim()) {
					return {
						kind: typeof source.kind === "string" && source.kind ? source.kind : "arguments",
						text: source.text,
						truncated: source.truncated === true
					};
				}
			}
			// Host detail is authoritative when the host is new enough; the chat
			// bridge covers hosts that predate tool/ptc-dispatch-start, and the DOM
			// fallback covers the first frame before the probe publishes.
			const callId = (pending && pending.callId) || (row && row.approval && row.approval.callId) || "";
			const bridged = islandApprovalDetailStore.get(callId);
			if (bridged) return bridged;
			return islandApprovalDetailFromDom(pending);
		}

		/** The collapsed capsule names the decision itself: the first line of the
		 * pending operation, or the first question text. Kept outside the component
		 * so it can be tested without a DOM. */
		function islandCollapsedDecisionPreview(row, expanded) {
			if (expanded || !row) return null;
			if (row.status === "awaiting_approval") {
				const detail = islandApprovalDetail(row, row.pending);
				if (!detail || typeof detail.text !== "string") return null;
				const line = detail.text.split(/\r?\n/).map((part) => part.trim()).find(Boolean) || "";
				return line ? { kind: "approval", text: islandShort(line, 34) } : null;
			}
			if (row.status === "awaiting_input") {
				const questions = row.pending && Array.isArray(row.pending.questions) ? row.pending.questions : [];
				const first = questions.find((question) => question && typeof question.question === "string" && question.question.trim());
				return first ? { kind: "question", text: islandShort(first.question.trim(), 34) } : null;
			}
			return null;
		}

		function islandApprovalDetailLabel(t, kind) {
			return t(ISLAND_APPROVAL_DETAIL_KEYS[kind] || ISLAND_APPROVAL_DETAIL_KEYS.arguments);
		}

		function IslandApprovalDetail(props) {
			const { detail, t } = props;
			if (!detail) return null;
			return h(
				"div",
				{ className: "lg-island-approval-detail" },
				h(
					"div",
					{ className: "lg-island-approval-detail-head" },
					h("span", null, t("islandApprovalOperation")),
					h("span", { className: "lg-island-approval-kind" }, islandApprovalDetailLabel(t, detail.kind)),
					detail.truncated ? h("span", { className: "lg-island-approval-truncated" }, t("islandApprovalTruncated")) : null
				),
				h("pre", null, detail.text)
			);
		}

		/**
		 * Replacement for the shipped conversation.approval.detail entry. Single
		 * slots shadow by priority, and a dynamically registered entry wins, so
		 * this mounts inside every main approval card. It returns exactly the
		 * command string the shipped component returned, preserving the main UI,
		 * while publishing the richer island projection (edit/path/URL/query too).
		 */
		function IslandApprovalDetailProbe(props) {
			const callId = props && typeof props.callId === "string" ? props.callId : "";
			const useChat = props && props.useChat;
			const call = useChat((snapshot) => islandFindChatToolCallInSnapshot(snapshot, callId));
			const detail = islandApprovalDetailFromChatCall(call);
			const command = islandApprovalCommandFromChatCall(call);
			const kind = detail ? detail.kind : "";
			const text = detail ? detail.text : "";
			const truncated = detail ? detail.truncated === true : false;
			useEffect(() => {
				if (!callId) return undefined;
				islandApprovalDetailStore.publish(callId, kind ? { kind, text, truncated } : null);
				return () => islandApprovalDetailStore.publish(callId, null);
			}, [callId, kind, text, truncated]);
			return command || null;
		}

		function islandFormatTokens(value) {
			const n = Number(value);
			if (!Number.isFinite(n) || n <= 0) return "0";
			if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
			if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
			if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "k";
			return String(Math.round(n));
		}

		function islandFormatBytes(value) {
			const n = Number(value);
			if (!Number.isFinite(n) || n <= 0) return "0 B";
			const units = ["B", "KB", "MB", "GB", "TB"];
			let scaled = n;
			let index = 0;
			while (scaled >= 1024 && index < units.length - 1) {
				scaled /= 1024;
				index += 1;
			}
			return scaled.toFixed(scaled >= 100 || index === 0 ? 0 : 1) + " " + units[index];
		}

		function islandFormatDuration(ms) {
			const total = Math.max(0, Math.floor(Number(ms) / 1000));
			const hours = Math.floor(total / 3600);
			const minutes = Math.floor((total % 3600) / 60);
			const seconds = total % 60;
			const pad = (value) => String(value).padStart(2, "0");
			return hours > 0 ? hours + ":" + pad(minutes) + ":" + pad(seconds) : minutes + ":" + pad(seconds);
		}

		function islandFocusConfig(settings) {
			const raw = settings && settings.islandFocus;
			const source = raw && typeof raw === "object" ? raw : {};
			const number = (value, fallback, min, max) => {
				const parsed = typeof value === "number" ? value : Number.parseFloat(value);
				return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
			};
			return {
				enabled: source.enabled !== false,
				idleMinutes: Math.round(number(source.idleMinutes, ISLAND_FOCUS_DEFAULT.idleMinutes, 1, 180)),
				autoRepeatMinutes: Math.round(number(source.autoRepeatMinutes, ISLAND_FOCUS_DEFAULT.autoRepeatMinutes, 0, 10)),
				strict: source.strict === true
			};
		}

		/**
		 * Resolve the island's own material. "auto" follows the background module:
		 * the built-in liquid wallpaper gets a refractive glass capsule, while
		 * Wallpaper Engine / elysia / a custom image gets the island's own frost.
		 * Explicit "liquid"/"frost" pins the look without changing the theme mode.
		 * The returned vars are applied to the island root, so every surface
		 * (compact capsule, expanded skin, panel) samples one coherent material.
		 */
		function islandMaterialConfig(settings) {
			const raw = settings && settings.islandMaterial && typeof settings.islandMaterial === "object" ? settings.islandMaterial : {};
			const number = (value, fallback, min, max) => {
				const parsed = typeof value === "number" ? value : Number.parseFloat(value);
				return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
			};
			const requested = ["auto", "liquid", "frost"].includes(raw.mode) ? raw.mode : ISLAND_MATERIAL_DEFAULT.mode;
			const moduleId = settings && typeof settings.module === "string" ? settings.module : "glass";
			const mode = requested === "auto" ? (moduleId === "glass" ? "liquid" : "frost") : requested;
			const opacity = number(raw.opacity, ISLAND_MATERIAL_DEFAULT.opacity, 0.2, 0.95);
			const strongOpacity = Math.min(0.97, opacity + 0.1);
			const blur = Math.round(number(raw.blur, ISLAND_MATERIAL_DEFAULT.blur, 0, 64));
			const saturation = number(raw.saturation, ISLAND_MATERIAL_DEFAULT.saturation, 0.6, 2.4);
			const brightness = number(raw.brightness, ISLAND_MATERIAL_DEFAULT.brightness, 0.75, 1.5);
			const highlight = number(raw.highlight, ISLAND_MATERIAL_DEFAULT.highlight, 0, 1);
			const grain = number(raw.grain, ISLAND_MATERIAL_DEFAULT.grain, 0, 0.6);
			// Encode the grain into the SVG itself: one static texture, no extra
			// pseudo-element and no runtime canvas. The alpha is the slider value,
			// so 0 really means "no frost".
			const noiseSvg =
				"<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180' color-interpolation-filters='sRGB'>" +
				"<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.86' numOctaves='3' stitchTiles='stitch'/>" +
				"<feColorMatrix type='saturate' values='0'/>" +
				"<feComponentTransfer><feFuncA type='linear' slope='" + grain.toFixed(3) + "' intercept='0'/></feComponentTransfer>" +
				"</filter><rect width='100%' height='100%' filter='url(#n)'/></svg>";
			return {
				mode,
				requestedMode: requested,
				opacity,
				strongOpacity,
				blur,
				saturation,
				brightness,
				highlight,
				grain,
				vars: {
					"--island-glass-pct": (opacity * 100).toFixed(1) + "%",
					"--island-glass-strong-pct": (strongOpacity * 100).toFixed(1) + "%",
					"--island-material-blur": blur + "px",
					"--island-material-saturation": saturation.toFixed(2),
					"--island-material-brightness": brightness.toFixed(2),
					"--island-material-highlight": highlight.toFixed(2),
					"--island-material-grain": grain.toFixed(3),
					"--island-hi": "rgba(255,255,255," + (0.16 + highlight * 0.42).toFixed(3) + ")",
					"--island-hi-soft": "rgba(255,255,255," + (0.03 + highlight * 0.13).toFixed(3) + ")",
					"--island-noise": "url(\"data:image/svg+xml," + encodeURIComponent(noiseSvg) + "\")"
				}
			};
		}

		/**
		 * Island geometry settings. Position anchors the capsule to a screen
		 * corner or the centre; size scales the whole overlay (pill, panel and
		 * deck) as a visual transform, never a reflow; animation "reduced"
		 * snaps instead of easing and "off" removes every transition. Invalid
		 * values fall back to the concept-default: centred, 100%, full motion.
		 */
		function islandLayoutConfig(settings) {
			const raw = settings && settings.islandLayout && typeof settings.islandLayout === "object" ? settings.islandLayout : {};
			const number = (value, fallback, min, max) => {
				const parsed = typeof value === "number" ? value : Number.parseFloat(value);
				return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
			};
			return {
				position: ["center", "left", "right"].includes(raw.position) ? raw.position : "center",
				size: Math.round(number(raw.size, 1, 0.85, 1.25) * 100) / 100,
				animation: ["full", "reduced", "off"].includes(raw.animation) ? raw.animation : "full"
			};
		}

		function islandFocusLoad() {
			// React StrictMode may invoke a state initializer twice. Cache the first
			// result so the second invocation cannot observe the session marker we
			// just wrote and mistake a cold start for a refresh.
			if (islandFocusInitial) return islandFocusInitial;
			let cold = true;
			try {
				cold = sessionStorage.getItem(ISLAND_FOCUS_SESSION_KEY) === null;
				sessionStorage.setItem(ISLAND_FOCUS_SESSION_KEY, "1");
			} catch (error) {
				cold = true;
			}
			const now = Date.now();
			if (cold) {
				islandFocusInitial = { accumulatedMs: 0, roundStartedAt: now, reminders: 0, reminderAt: 0, autoRepeatAt: 0, roundThresholdMs: 0 };
				return islandFocusInitial;
			}
			try {
				const raw = JSON.parse(localStorage.getItem(ISLAND_FOCUS_STORAGE_KEY) || "null");
				if (raw && typeof raw === "object") {
					const finite = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0);
					islandFocusInitial = {
						accumulatedMs: finite(raw.accumulatedMs),
						roundStartedAt: finite(raw.roundStartedAt) || now,
						reminders: Math.floor(finite(raw.reminders)),
						reminderAt: finite(raw.reminderAt),
						autoRepeatAt: finite(raw.autoRepeatAt),
						roundThresholdMs: finite(raw.roundThresholdMs)
					};
					return islandFocusInitial;
				}
			} catch (error) {
				// Corrupt focus state is disposable.
			}
			islandFocusInitial = { accumulatedMs: 0, roundStartedAt: now, reminders: 0, reminderAt: 0, autoRepeatAt: 0, roundThresholdMs: 0 };
			return islandFocusInitial;
		}

		function islandFocusSave(state) {
			try {
				localStorage.setItem(
					ISLAND_FOCUS_STORAGE_KEY,
					JSON.stringify({
						accumulatedMs: Math.max(0, Math.floor(state.accumulatedMs)),
						roundStartedAt: state.roundStartedAt,
						reminders: state.reminders,
						reminderAt: state.reminderAt,
						autoRepeatAt: state.autoRepeatAt,
						roundThresholdMs: Math.max(0, Math.floor(Number(state.roundThresholdMs) || 0))
					})
				);
			} catch (error) {
				// Storage can be unavailable; the timer still works for this page.
			}
		}

		function islandPageActive() {
			try {
				return document.visibilityState === "visible" && document.hasFocus();
			} catch (error) {
				return document.visibilityState === "visible";
			}
		}

		function useIslandFocus(settings) {
			const [state, setState] = useState(islandFocusLoad);
			const stateRef = useRef(state);
			stateRef.current = state;
			const settingsRef = useRef(settings);
			settingsRef.current = settings;
			const savedRef = useRef(0);

			useEffect(() => {
				let last = Date.now();
				const timer = setInterval(() => {
					const now = Date.now();
					const delta = Math.min(2000, Math.max(0, now - last));
					last = now;
					const config = islandFocusConfig(settingsRef.current);
					setState((previous) => {
						if (!config.enabled) return previous;
						const threshold = previous.roundThresholdMs > 0 ? previous.roundThresholdMs : config.idleMinutes * 60000;
						const next = { ...previous };
						if (islandPageActive()) next.accumulatedMs = previous.accumulatedMs + delta;
						if (next.reminderAt) {
							if (!config.strict && config.autoRepeatMinutes > 0 && next.autoRepeatAt > 0 && now >= next.autoRepeatAt) {
								next.accumulatedMs = 0;
								next.roundStartedAt = now;
								next.reminderAt = now;
								next.autoRepeatAt = now + config.autoRepeatMinutes * 60000;
								next.reminders = previous.reminders + 1;
							}
						} else if (next.accumulatedMs >= threshold) {
							next.reminderAt = now;
							next.autoRepeatAt = config.autoRepeatMinutes > 0 ? now + config.autoRepeatMinutes * 60000 : 0;
							next.reminders = previous.reminders + 1;
						}
						return next;
					});
				}, 1000);

				const persist = () => islandFocusSave(stateRef.current);
				const onHide = () => {
					persist();
					last = Date.now();
				};
				document.addEventListener("visibilitychange", onHide);
				window.addEventListener("focus", onHide);
				window.addEventListener("blur", onHide);
				window.addEventListener("beforeunload", persist);
				return () => {
					clearInterval(timer);
					persist();
					document.removeEventListener("visibilitychange", onHide);
					window.removeEventListener("focus", onHide);
					window.removeEventListener("blur", onHide);
					window.removeEventListener("beforeunload", persist);
				};
			}, []);

			useEffect(() => {
				const now = Date.now();
				if (now - savedRef.current < 5000) return;
				savedRef.current = now;
				islandFocusSave(state);
			}, [state]);

			const restart = useCallback(() => {
				setState((previous) => ({ ...previous, accumulatedMs: 0, roundStartedAt: Date.now(), reminderAt: 0, autoRepeatAt: 0, roundThresholdMs: 0 }));
			}, []);
			const continueRound = useCallback(() => {
				setState((previous) => ({ ...previous, accumulatedMs: 0, roundStartedAt: Date.now(), reminderAt: 0, autoRepeatAt: 0, roundThresholdMs: 0 }));
			}, []);
			const skipRound = useCallback((strict) => {
				const at = Date.now();
				setState((previous) => ({
					...previous,
					accumulatedMs: 0,
					roundStartedAt: at,
					reminderAt: 0,
					autoRepeatAt: 0,
					// Strict skip always buys five more minutes, even when the configured
					// passive-stay period itself is shorter than five minutes.
					roundThresholdMs: strict ? 5 * 60000 : 0
				}));
			}, []);
			const config = islandFocusConfig(settings);
			const thresholdMs = state.roundThresholdMs > 0 ? state.roundThresholdMs : config.idleMinutes * 60000;
			const accumulatedMs = Math.min(thresholdMs, Math.max(0, state.accumulatedMs));
			return {
				...state,
				config,
				thresholdMs,
				accumulatedMs,
				remainingMs: Math.max(0, thresholdMs - accumulatedMs),
				ratio: thresholdMs > 0 ? accumulatedMs / thresholdMs : 0,
				// A disabled focus timer must not keep the island expanded. The
				// reminder progress is preserved in storage and resumes when the
				// user enables the timer again.
				reminding: Boolean(config.enabled && state.reminderAt > 0),
				strict: Boolean(config.enabled && config.strict && state.reminderAt > 0),
				active: islandPageActive(),
				actions: { restart, continueRound, skipRound }
			};
		}

		function createIslandHostClient() {
			let snapshot = { phase: "idle", state: null, receivedAt: 0, error: "", attempts: 0 };
			const listeners = new Set();
			let running = false;
			let stopped = false;
			let controller = null;
			let retryTimer = null;

			function emit(patch) {
				snapshot = { ...snapshot, ...patch };
				for (const listener of Array.from(listeners)) {
					try {
						listener();
					} catch (error) {
						// A projection listener must never break the poller.
					}
				}
			}

			function ackJump(id) {
				const token = snapshot.state && snapshot.state.token;
				if (!token || !id) return;
				fetch(API + "/island/jump/ack", {
					method: "POST",
					credentials: "same-origin",
					cache: "no-store",
					headers: { "content-type": "application/json", "x-island-token": token },
					body: JSON.stringify({ id })
				}).catch(() => {});
			}

			async function loop() {
				if (!running || stopped) return;
				const startedAt = Date.now();
				const myController = typeof AbortController === "function" ? new AbortController() : null;
				controller = myController;
				let timeout = null;
				if (myController) timeout = setTimeout(() => myController.abort(), 20000);
				try {
					const since = snapshot.state && snapshot.state.rev ? snapshot.state.rev : 0;
					const response = await fetch(API + "/island/state?wait=1&since=" + encodeURIComponent(String(since)), {
						credentials: "same-origin",
						cache: "no-store",
						headers: { Accept: "application/json" },
						signal: myController ? myController.signal : undefined
					});
					if (!response.ok) throw new Error("HTTP " + response.status);
					const state = await response.json();
					if (!state || !Array.isArray(state.sessions)) throw new Error("invalid island state");
					emit({ phase: "live", state, receivedAt: Date.now(), error: "", attempts: 0 });
					if (state.jump && state.jump.id) ackJump(state.jump.id);
				} catch (error) {
					if (!running || stopped) return;
					const attempts = snapshot.attempts + 1;
					emit({
						phase: snapshot.state ? "stale" : "error",
						error: String((error && error.message) || error || "offline"),
						attempts
					});
				} finally {
					if (timeout) clearTimeout(timeout);
					if (controller === myController) controller = null;
				}
				if (!running || stopped) return;
				const elapsed = Date.now() - startedAt;
				const delay =
					snapshot.phase === "live"
						? Math.max(120, 700 - elapsed)
						: Math.min(15000, 1000 * Math.pow(2, Math.min(snapshot.attempts, 4)));
				retryTimer = setTimeout(() => {
					retryTimer = null;
					void loop();
				}, delay);
			}

			return {
				snapshot() {
					return snapshot;
				},
				subscribe(listener) {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
				start() {
					if (running && !stopped) return;
					running = true;
					stopped = false;
					void loop();
				},
				stop() {
					stopped = true;
					running = false;
					if (retryTimer) clearTimeout(retryTimer);
					retryTimer = null;
					if (controller) controller.abort();
					controller = null;
				},
				ackJump,
				emit
			};
		}

		function islandCurrentSessionId(sessionList) {
			if (!sessionList || !Array.isArray(sessionList.ids)) return null;
			for (const id of sessionList.ids) {
				const summary = sessionList.byId && sessionList.byId[id];
				if (summary && summary.retainedBy && Number(summary.retainedBy.mainView) > 0) return id;
			}
			return null;
		}

		function islandWorkspacePath(workspaceList, currentSummary) {
			const items = workspaceList && Array.isArray(workspaceList.items) ? workspaceList.items : [];
			const cwd = currentSummary && currentSummary.cwd;
			if (!cwd) return null;
			const found = items.find((item) => item && (item.path === cwd || cwd.indexOf(item.path + "\\") === 0 || cwd.indexOf(item.path + "/") === 0));
			return found ? found.path : cwd;
		}

		function islandPriorityOf(row, now, weights, activeWorkspacePath) {
			const config = weights && typeof weights === "object" ? weights : {};
			const approval =
				row.status === "awaiting_approval" || row.status === "awaiting_input" ? Number(config.approval) || 1000 : 0;
			const failure = row.status === "failed" ? Number(config.failure) || 120 : 0;
			const tau = Math.max(1, Number(config.recencyTauMs) || Number(config.tau) || 300000);
			const recency = (Number(config.recency) || 25) * Math.exp(-(now - (row.lastActivityAt || now)) / tau);
			const subagents = (Number(config.subagents) || 8) * Math.log1p(row.subagentCount || 0);
			const workspace = (Number(config.workspace) || 15) * (activeWorkspacePath && row.workspaceId === activeWorkspacePath ? 1 : 0);
			return approval + failure + recency + subagents + workspace + (row.isCurrent ? 1 : 0);
		}

		function islandCollapseRank(row) {
			const score = Number(row.priority) || 0;
			if (row.status === "awaiting_approval") return 6000000 + score;
			if (row.status === "awaiting_input") return 5000000 + score;
			if (row.status === "failed") return 4000000 + score;
			if (row.status === "tool_running" || row.status === "thinking") return 3000000 + score;
			if (row.completionUnread) return 2000000 + score;
			if (row.isCurrent) return 1000000 + score;
			return score;
		}

		function islandStatusLabel(t, row) {
			if (row.status === "thinking" && row.subagentCount > 0) {
				return t("islandStatusThinking") + " +" + row.subagentCount;
			}
			return t(ISLAND_STATUS_KEYS[row.status] || "islandStatusIdle");
		}

		function islandRows(input) {
			const hostState = input.hostState;
			const sessionList = input.sessionList;
			const statusMap = input.statusMap;
			const now = input.now;
			const weights = hostState && hostState.config ? hostState.config.weights : null;
			const hostSessions = hostState && Array.isArray(hostState.sessions) ? hostState.sessions : [];
			const hostById = new Map(hostSessions.map((entry) => [entry.sessionId, entry]));
			const rows = [];
			const seen = new Set();
			const ids = sessionList && Array.isArray(sessionList.ids) ? sessionList.ids : [];
			const statusOf = (id) => {
				if (!statusMap) return null;
				if (typeof statusMap.get === "function") return statusMap.get(id) || null;
				return statusMap[id] || null;
			};

			for (const id of ids) {
				const summary = sessionList && sessionList.byId ? sessionList.byId[id] : null;
				if (!summary || summary.origin === "subagent") continue;
				const host = hostById.get(id) || null;
				seen.add(id);
				const live = statusOf(id);
				const pending = live && live.pendingInteraction ? live.pendingInteraction : null;
				const isCurrent = id === input.currentSessionId;
				let status = "idle";
				if (pending) status = pending.kind === "approval" ? "awaiting_approval" : "awaiting_input";
				else if (live && live.running === true) status = host && host.status === "tool_running" ? "tool_running" : "thinking";
				else if (host && (host.status === "failed" || host.status === "cancelled" || host.status === "completed")) status = host.status;
				else if (host && (host.status === "awaiting_approval" || host.status === "awaiting_input")) status = host.status;
				else if (live && live.completionUnread) status = "completed";
				else if (live && live.running === false) status = "idle";
				else if (host && host.status) status = host.status;

				const completedAt = host && host.completedAt ? host.completedAt : status === "completed" ? summary.updatedAt || 0 : 0;
				if (!isCurrent && status !== "failed" && completedAt && now - completedAt > 600000) continue;
				if (!isCurrent && status === "idle" && !host && !(live && live.running)) continue;
				if (summary.blank && !isCurrent && !host && !pending) continue;

				const title = summary.displayTitle || summary.title || (host && host.title) || id.slice(0, 8);
				const row = {
					id,
					sessionId: id,
					title,
					status,
					hostStatus: host ? host.status : null,
					displayStatus: host ? host.displayStatus : null,
					startedAt: (host && host.startedAt) || summary.updatedAt || now,
					lastActivityAt: (host && host.lastActivityAt) || summary.updatedAt || now,
					completedAt,
					turn: host ? host.turn : 0,
					step: host ? host.step : 0,
					currentStep: host ? host.currentStep : null,
					cwd: (host && host.cwd) || summary.cwd || "",
					workspaceId: (host && host.workspaceId) || summary.cwd || "",
					recentTools: host && Array.isArray(host.recentTools) ? host.recentTools : [],
					context: host && host.context ? host.context : null,
					usage: host && host.usage ? host.usage : null,
					subagents: host && Array.isArray(host.subagents) ? host.subagents : [],
					subagentCount: host && Number.isFinite(host.subagentCount) ? host.subagentCount : 0,
					approval: host ? host.approval : null,
					question: host ? host.question : null,
					pending,
					pendingInteraction: pending ? (pending.kind === "approval" ? "approval" : "question") : host ? host.pendingInteraction : null,
					error: host ? host.error : null,
					origin: summary.origin || (host ? host.origin : null),
					parentSessionId: summary.parentId || (host ? host.parentSessionId : null),
					isCurrent,
					completionUnread: Boolean(live && live.completionUnread)
				};
				row.priority = islandPriorityOf(row, now, weights, input.activeWorkspacePath);
				row.rank = islandCollapseRank(row);
				rows.push(row);
			}

			for (const host of hostSessions) {
				if (!host || seen.has(host.sessionId) || host.origin === "subagent") continue;
				if (host.status === "completed" && !host.completedAt) continue;
				const hostCurrent = host.sessionId === input.currentSessionId;
				if (!hostCurrent && (host.status === "completed" || host.status === "cancelled") && host.completedAt && now - host.completedAt > 600000) continue;
				if (!hostCurrent && host.status === "idle") continue;
				const row = {
					id: host.sessionId,
					sessionId: host.sessionId,
					title: host.title || host.sessionId.slice(0, 8),
					status: host.status || "idle",
					hostStatus: host.status,
					displayStatus: host.displayStatus,
					startedAt: host.startedAt || now,
					lastActivityAt: host.lastActivityAt || now,
					completedAt: host.completedAt || 0,
					turn: host.turn || 0,
					step: host.step || 0,
					currentStep: host.currentStep || null,
					cwd: host.cwd || "",
					workspaceId: host.workspaceId || host.cwd || "",
					recentTools: Array.isArray(host.recentTools) ? host.recentTools : [],
					context: host.context || null,
					usage: host.usage || null,
					subagents: Array.isArray(host.subagents) ? host.subagents : [],
					subagentCount: host.subagentCount || 0,
					approval: host.approval || null,
					question: host.question || null,
					pending: null,
					pendingInteraction: host.pendingInteraction || null,
					error: host.error || null,
					origin: host.origin || null,
					parentSessionId: host.parentSessionId || null,
					isCurrent: host.sessionId === input.currentSessionId,
					completionUnread: false
				};
				row.priority = islandPriorityOf(row, now, weights, input.activeWorkspacePath);
				row.rank = islandCollapseRank(row);
				rows.push(row);
			}

			rows.sort((a, b) => b.rank - a.rank);
			return rows;
		}

		function islandCounts(rows) {
			const counts = { total: rows.length, active: 0, awaiting: 0, failed: 0, subagents: 0 };
			for (const row of rows) {
				if (row.status === "thinking" || row.status === "tool_running") counts.active += 1;
				if (row.status === "awaiting_approval" || row.status === "awaiting_input") counts.awaiting += 1;
				if (row.status === "failed") counts.failed += 1;
				counts.subagents += row.subagentCount || 0;
			}
			return counts;
		}

		function useIslandNow(active) {
			const [now, setNow] = useState(Date.now());
			useEffect(() => {
				if (!active) return undefined;
				// Three seconds is plenty for recency decay and the completion
				// window; a 1 Hz clock here re-rendered the whole overlay every
				// second for no visible gain.
				const timer = setInterval(() => setNow(Date.now()), 3000);
				return () => clearInterval(timer);
			}, [active]);
			return now;
		}

		function islandLowFxStored() {
			try {
				return sessionStorage.getItem(ISLAND_LOWFX_KEY) === "1";
			} catch (error) {
				return false;
			}
		}

		function useIslandLowFx(active, expanded) {
			const [lowFx, setLowFx] = useState(islandLowFxStored);
			useEffect(() => {
				if (!active) return undefined;
				let cancelled = false;
				let raf = 0;
				let timer = 0;
				let started = 0;
				let frames = 0;
				const sample = (ts) => {
					if (cancelled) return;
					if (!started) started = ts;
					frames += 1;
					const elapsed = ts - started;
					if (elapsed < 700) {
						raf = requestAnimationFrame(sample);
						return;
					}
					const fps = (frames * 1000) / elapsed;
					if (fps < 24) {
						if (!lowFx) {
							setLowFx(true);
							try {
								sessionStorage.setItem(ISLAND_LOWFX_KEY, "1");
							} catch (error) {
								// A blocked sessionStorage still allows the in-memory flag.
							}
						}
					} else if (lowFx && fps >= 40) {
						// Hysteresis: a short startup dip must not remove the spring for
						// the rest of the session, and a healthy window restores it.
						setLowFx(false);
						try {
							sessionStorage.removeItem(ISLAND_LOWFX_KEY);
						} catch (error) {
							// Ignore a blocked sessionStorage.
						}
					}
				};
				const canSample = () => {
					try {
						return document.visibilityState === "visible" && document.hasFocus();
					} catch (error) {
						return true;
					}
				};
				const begin = () => {
					if (cancelled || !canSample()) return;
					if (raf) cancelAnimationFrame(raf);
					started = 0;
					frames = 0;
					raf = requestAnimationFrame(sample);
				};
				const onFocus = () => begin();
				const onBlur = () => {
					// Chromium throttles rAF for an unfocused window; sampling
					// then would misread "occluded" as "the island is slow".
					if (raf) cancelAnimationFrame(raf);
					raf = 0;
					started = 0;
					frames = 0;
				};
				// While low-FX is on, probe less often: enough to notice a recovered
				// page, cheap enough not to become its own animation cost.
				timer = setTimeout(begin, lowFx ? 1800 : expanded ? 80 : 1200);
				window.addEventListener("focus", onFocus);
				window.addEventListener("blur", onBlur);
				document.addEventListener("visibilitychange", onFocus);
				return () => {
					cancelled = true;
					clearTimeout(timer);
					if (raf) cancelAnimationFrame(raf);
					window.removeEventListener("focus", onFocus);
					window.removeEventListener("blur", onBlur);
					document.removeEventListener("visibilitychange", onFocus);
				};
			}, [active, expanded, lowFx]);
			return lowFx;
		}

		function IslandDot(props) {
			return h("span", { className: "lg-island-dot", "data-tone": props.tone || "muted", "aria-hidden": "true" });
		}

		function IslandIcon(props) {
			const kind = props.kind;
			const common = {
				className: "lg-island-icon",
				viewBox: "0 0 16 16",
				width: 16,
				height: 16,
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.5,
				strokeLinecap: "round",
				strokeLinejoin: "round",
				"aria-hidden": "true",
				focusable: "false"
			};
			if (kind === "approval") {
				return h("svg", common, h("path", { d: "M8 2.2 14 13.2H2Z" }), h("path", { d: "M8 6.2v3.1" }), h("path", { d: "M8 11.5h.01" }));
			}
			if (kind === "question") {
				return h("svg", common, h("circle", { cx: 8, cy: 8, r: 5.8 }), h("path", { d: "M6.4 6.2a1.7 1.7 0 0 1 3.3.5c0 1.1-1.7 1.2-1.7 2.4" }), h("path", { d: "M8 11.6h.01" }));
			}
			if (kind === "failed") {
				return h("svg", common, h("circle", { cx: 8, cy: 8, r: 5.8 }), h("path", { d: "m6.2 6.2 3.6 3.6" }), h("path", { d: "m9.8 6.2-3.6 3.6" }));
			}
			return h("svg", common, h("circle", { cx: 8, cy: 8, r: 5.6 }), h("path", { d: "M8 4.7V8l2.2 1.4" }));
		}

		function IslandSessionCard(props) {
			const { row, t, onOpen } = props;
			const context = row.context;
			const ratio = context && Number.isFinite(context.ratio) ? Math.min(1, Math.max(0, context.ratio)) : 0;
			const health = context && context.health ? context.health : "unknown";
			const lastTool = row.recentTools.length ? row.recentTools[row.recentTools.length - 1] : null;
			const stepLabel = row.currentStep ? row.currentStep.label : "";
			const showStep = Boolean(stepLabel) && stepLabel !== (lastTool && lastTool.name);
			const active = row.status === "thinking" || row.status === "tool_running";
			return h(
				"div",
				{
					className: "lg-island-session",
					"data-status": row.status,
					"data-current": row.isCurrent ? "true" : "false",
					role: "button",
					tabIndex: 0,
					onClick: () => onOpen(row.id),
					onKeyDown: (event) => {
						if (event.key === "Enter" || event.key === " ") {
							event.preventDefault();
							onOpen(row.id);
						}
					}
				},
				h(
					"div",
					{ className: "lg-island-session-head" },
					h(IslandDot, { tone: active ? "active" : row.status }),
					h("span", { className: "lg-island-session-title" }, row.title),
					row.isCurrent ? h("span", { className: "lg-island-mini" }, t("islandCurrent")) : null,
					h("span", { className: "lg-island-session-status" }, islandStatusLabel(t, row))
				),
				h(
					"div",
					{ className: "lg-island-session-meta" },
					h("span", null, t("islandTurn") + " " + (row.turn || 0) + (showStep ? " · " + islandShort(stepLabel, 28) : "")),
					lastTool ? h("span", { className: "lg-island-tool" }, lastTool.name + (lastTool.status === "error" ? " ✕" : "")) : null,
					row.subagentCount ? h("span", null, row.subagentCount + " " + t("islandSubagents")) : null,
					row.completionUnread ? h("span", { className: "lg-island-mini" }, t("islandUnread")) : null
				),
				context && context.window
					? h(
							"div",
							{ className: "lg-island-context" },
							h("div", { className: "lg-island-bar", "data-health": health }, h("span", { style: { width: Math.round(ratio * 100) + "%" } })),
							h(
								"span",
								{ className: "lg-island-context-text" },
								islandFormatTokens(context.used) + " / " + islandFormatTokens(context.window) + " · " + Math.round(ratio * 100) + "%"
							)
						)
					: null,
				row.subagents.length
					? h(
							"div",
							{ className: "lg-island-subagents" },
							row.subagents.slice(0, 4).map((subagent) =>
								h(
									"span",
									{ key: subagent.id || subagent.runId, className: "lg-island-subagent", "data-status": subagent.status },
									h(IslandDot, { tone: subagent.status === "stopped" ? "muted" : "active" }),
									islandShort(subagent.label || subagent.id || "", 24)
								)
							),
							row.subagents.length > 4 ? h("span", { className: "lg-island-mini" }, "+" + (row.subagents.length - 4)) : null
						)
					: null
			);
		}

		function IslandApprovalCard(props) {
			const { row, t, lang } = props;
			const pending = row.pending;
			const timeoutMs =
				Number.isFinite(Number(props.timeoutMs)) && Number(props.timeoutMs) > 0
					? Math.max(5000, Math.min(300000, Number(props.timeoutMs)))
					: 30000;
			const pendingKey = pending ? String(pending.callId || "pending") : "";
			const [busy, setBusy] = useState(false);
			const [error, setError] = useState("");
			const [remainingMs, setRemainingMs] = useState(timeoutMs);
			// B4: a renderer that stops responding must never turn into a silent
			// allow. The island disables its own buttons after the timeout and
			// leaves the decision to the main window; it never auto-approves.
			useEffect(() => {
				setRemainingMs(timeoutMs);
				if (!pending) return undefined;
				const deadline = Date.now() + timeoutMs;
				let timer = 0;
				const tick = () => {
					const left = Math.max(0, deadline - Date.now());
					setRemainingMs(left);
					if (left <= 0 && timer) {
						clearInterval(timer);
						timer = 0;
					}
				};
				timer = setInterval(tick, 1000);
				return () => {
					if (timer) clearInterval(timer);
				};
			}, [pendingKey, timeoutMs]);
			const expired = Boolean(pending) && remainingMs <= 0;
			const reason = islandApprovalReason(row, pending, lang);
			const toolName = (pending && pending.toolName) || (row.approval && row.approval.toolName) || "tool";
			const detail = islandApprovalDetail(row, pending);
			const answer = async (outcome) => {
				if (!pending || typeof pending.answer !== "function" || busy || expired) return;
				setBusy(true);
				setError("");
				try {
					await pending.answer(outcome);
				} catch (failure) {
					setError(String((failure && failure.message) || failure));
				} finally {
					setBusy(false);
				}
			};
			return h(
				"section",
				{ className: "lg-island-action", "data-tone": "approval", "data-busy": busy ? "true" : "false" },
				h("div", { className: "lg-island-action-head" }, h(IslandIcon, { kind: "approval" }), h("strong", null, t("islandApprovalTitle")), h("span", { className: "lg-island-code" }, toolName)),
				reason ? h("p", { className: "lg-island-approval-reason" }, reason) : null,
				detail ? h(IslandApprovalDetail, { detail, t }) : null,
				!detail && !reason ? h("p", { className: "lg-island-action-detail" }, t("islandApprovalNoDetail")) : null,
				pending && pending.callId
					? h(
							"p",
							{ className: "lg-island-action-id" },
							"callId " + pending.callId,
							h(
								"span",
								{ className: "lg-island-action-time", "data-expired": expired ? "true" : "false" },
								expired ? t("islandAwaitingMain") : Math.max(0, Math.ceil(remainingMs / 1000)) + "s"
							)
						)
					: null,
				error ? h("p", { className: "lg-island-error" }, error) : null,
				h(
					"div",
					{ className: "lg-island-actions" },
					h(
						"button",
						{ type: "button", className: "lg-island-btn", "data-variant": "primary", disabled: busy || !pending || expired, onClick: () => answer("allowed-once") },
						t("islandApprove")
					),
					h(
						"button",
						{ type: "button", className: "lg-island-btn", disabled: busy || !pending || expired, onClick: () => answer("rejected") },
						t("islandReject")
					)
				),
				expired || !pending ? h("p", { className: "lg-island-note" }, t("islandAwaitingMain")) : null
			);
		}

		function IslandHostApprovalCard(props) {
			const { row, t, lang, onOpen } = props;
			const reason = islandApprovalReason(row, null, lang);
			const detail = islandApprovalDetail(row, null);
			const toolName = (row.approval && row.approval.toolName) || "tool";
			return h(
				"section",
				{ className: "lg-island-action", "data-tone": "approval" },
				h("div", { className: "lg-island-action-head" }, h(IslandIcon, { kind: "approval" }), h("strong", null, t("islandApprovalTitle")), h("span", { className: "lg-island-code" }, toolName)),
				reason ? h("p", { className: "lg-island-approval-reason" }, reason) : null,
				detail ? h(IslandApprovalDetail, { detail, t }) : null,
				!detail && !reason ? h("p", { className: "lg-island-action-detail" }, t("islandApprovalNoDetail")) : null,
				h("p", { className: "lg-island-note" }, t("islandAwaitingMain")),
				h(
					"div",
					{ className: "lg-island-actions" },
					h("button", { type: "button", className: "lg-island-btn", "data-variant": "primary", onClick: () => onOpen && onOpen(row.id) }, t("islandOpenSession"))
				)
			);
		}

		function IslandQuestionCard(props) {
			const { row, t } = props;
			const pending = row.pending;
			const questions = pending && Array.isArray(pending.questions) ? pending.questions : [];
			const [selection, setSelection] = useState({});
			const [custom, setCustom] = useState({});
			const [busy, setBusy] = useState(false);
			const [error, setError] = useState("");
			const choose = (question, label) => {
				const current = selection[question.id] || [];
				if (question.multiSelect) {
					const next = current.includes(label) ? current.filter((value) => value !== label) : current.concat(label);
					setSelection({ ...selection, [question.id]: next });
				} else {
					setSelection({ ...selection, [question.id]: [label] });
				}
			};
			const submit = async () => {
				if (!pending || typeof pending.answer !== "function" || busy) return;
				const answers = [];
				for (const question of questions) {
					const selected = selection[question.id] || [];
					const typed = String(custom[question.id] || "").trim();
					if (!selected.length && !typed) {
						setError(t("islandNoAnswer"));
						return;
					}
					answers.push({ id: question.id, selected, ...(typed ? { custom: typed } : {}) });
				}
				setBusy(true);
				setError("");
				try {
					await pending.answer({ answers });
				} catch (failure) {
					setError(String((failure && failure.message) || failure));
				} finally {
					setBusy(false);
				}
			};
			if (!pending) {
				return h(
					"section",
					{ className: "lg-island-action", "data-tone": "question" },
					h("div", { className: "lg-island-action-head" }, h(IslandIcon, { kind: "question" }), h("strong", null, t("islandQuestionTitle"))),
					h("p", { className: "lg-island-note" }, t("islandAwaitingMain"))
				);
			}
			return h(
				"section",
				{ className: "lg-island-action", "data-tone": "question", "data-busy": busy ? "true" : "false" },
				h("div", { className: "lg-island-action-head" }, h(IslandIcon, { kind: "question" }), h("strong", null, t("islandQuestionTitle"))),
				questions.map((question) =>
					h(
						"div",
						{ key: question.id, className: "lg-island-question" },
						question.header ? h("span", { className: "lg-island-question-header" }, question.header) : null,
						h("p", { className: "lg-island-question-text" }, question.question),
						question.detail ? h("p", { className: "lg-island-action-detail" }, question.detail) : null,
						Array.isArray(question.options) && question.options.length
							? h(
									"div",
									{ className: "lg-island-options" },
									question.options.map((option) =>
										h(
											"button",
											{
												key: option.label,
												type: "button",
												className: "lg-island-option",
												"data-on": (selection[question.id] || []).includes(option.label) ? "true" : "false",
												onClick: () => choose(question, option.label),
												title: option.description || option.label
											},
											option.label
										)
									)
								)
							: null,
						h("input", {
							className: "lg-island-input",
							type: "text",
							value: custom[question.id] || "",
							placeholder: t("islandCustomAnswer"),
							onChange: (event) => setCustom({ ...custom, [question.id]: event.target.value })
						})
					)
				),
				error ? h("p", { className: "lg-island-error" }, error) : null,
				h(
					"div",
					{ className: "lg-island-actions" },
					h("button", { type: "button", className: "lg-island-btn", "data-variant": "primary", disabled: busy, onClick: submit }, t("islandSubmitAnswer"))
				)
			);
		}

		function IslandFocusCard(props) {
			const { focus, t, actions } = props;
			const [skipConfirm, setSkipConfirm] = useState(false);
			if (!focus.config.enabled) return null;
			if (focus.reminding) {
				return h(
					"section",
					{ className: "lg-island-action", "data-tone": "focus" },
					h(
						"div",
						{ className: "lg-island-action-head" },
						h(IslandIcon, { kind: "focus" }),
						h("strong", null, t("islandFocusReminder")),
						h("span", { className: "lg-island-code" }, focus.config.idleMinutes + " min")
					),
					h("p", { className: "lg-island-action-detail" }, islandText(t, "islandFocusReminderBody", { n: focus.config.idleMinutes })),
					skipConfirm
						? h(
								"div",
								{ className: "lg-island-confirm" },
								h("p", { className: "lg-island-warn" }, t("islandFocusSkipWarn")),
								h(
									"div",
									{ className: "lg-island-actions" },
									h(
										"button",
										{
											type: "button",
											className: "lg-island-btn",
											"data-variant": "danger",
											onClick: () => {
												actions.skipRound(focus.config.strict);
												setSkipConfirm(false);
											}
										},
										t("islandFocusConfirmSkip")
									),
									h("button", { type: "button", className: "lg-island-btn", onClick: () => setSkipConfirm(false) }, t("islandFocusCancel"))
								)
							)
						: h(
								"div",
								{ className: "lg-island-actions" },
								h("button", { type: "button", className: "lg-island-btn", "data-variant": "primary", onClick: actions.continueRound }, t("islandFocusContinue")),
								h("button", { type: "button", className: "lg-island-btn", onClick: () => setSkipConfirm(true) }, t("islandFocusSkip"))
							)
				);
			}
			const percent = Math.round(focus.ratio * 100);
			const health = focus.ratio >= 0.9 ? "red" : focus.ratio >= 0.7 ? "yellow" : "green";
			return h(
				"section",
				{ className: "lg-island-card lg-island-focus", "data-health": health },
				h(
					"div",
					{ className: "lg-island-focus-hero" },
					h(
						"div",
						{ className: "lg-island-ring", "data-health": health, style: { "--island-progress": percent + "%" }, "aria-hidden": "true" },
						h("span", null, String(percent), h("small", null, "%"))
					),
					h(
						"div",
						{ className: "lg-island-focus-copy" },
						h("span", { className: "lg-island-kicker" }, t("islandFocus")),
						h("strong", { className: "lg-island-focus-time" }, islandFormatDuration(focus.remainingMs), h("small", null, t("islandFocusRemaining"))),
						h("span", { className: "lg-island-focus-sub" }, islandFormatDuration(focus.accumulatedMs) + " / " + islandFormatDuration(focus.thresholdMs))
					)
				),
				h(
					"div",
					{ className: "lg-island-focus-foot" },
					h("span", null, t("islandFocusRounds") + " " + focus.reminders),
					focus.config.strict ? h("span", { className: "lg-island-focus-tag" }, t("islandFocusStrictOn")) : null,
					h("button", { type: "button", className: "lg-island-link", onClick: actions.restart }, t("islandFocusRestart"))
				)
			);
		}

		function IslandUsageCard(props) {
			const { state, primary, t } = props;
			const windows = (state && state.usageWindows) || {};
			const today = windows.today || {};
			const seven = windows.rolling7d || {};
			const thirty = windows.rolling30d || {};
			const totalOf = (entry) =>
				Number(entry.uncachedInputTokens || 0) +
				Number(entry.cacheReadTokens || 0) +
				Number(entry.cacheWriteTokens || 0) +
				Number(entry.outputTokens || 0);
			const cost = (entry) =>
				entry && typeof entry.estimatedCost === "number" ? entry.estimatedCost.toFixed(4) + " " + (entry.currency || "USD") : t("islandCostUnknown");
			const context = primary && primary.context ? primary.context : null;
			return h(
				"section",
				{ className: "lg-island-card" },
				h("div", { className: "lg-island-card-head" }, h("strong", null, t("islandUsage"))),
				h(
					"div",
					{ className: "lg-island-metrics" },
					h("div", { className: "lg-island-metric" }, h("span", null, t("islandToday")), h("strong", null, islandFormatTokens(totalOf(today))), h("small", null, t("islandCacheHit") + " " + Math.round((today.cacheHitRatio || 0) * 100) + "%")),
					h("div", { className: "lg-island-metric" }, h("span", null, t("island7d")), h("strong", null, islandFormatTokens(totalOf(seven))), h("small", null, t("islandTools") + " " + (seven.toolCallCount || 0))),
					h("div", { className: "lg-island-metric" }, h("span", null, t("island30d")), h("strong", null, islandFormatTokens(totalOf(thirty))), h("small", null, t("islandCost") + " " + cost(thirty)))
				),
				context && context.window
					? h(
							"div",
							{ className: "lg-island-context" },
							h(
								"div",
								{ className: "lg-island-bar", "data-health": context.health || "unknown" },
								h("span", { style: { width: Math.round(Math.min(1, Math.max(0, context.ratio || 0)) * 100) + "%" } })
							),
							h("span", { className: "lg-island-context-text" }, t("islandContext") + " " + islandFormatTokens(context.used) + " / " + islandFormatTokens(context.window))
						)
					: null,
				h("p", { className: "lg-island-note" }, t("islandUsageNote"))
			);
		}

		function IslandSystemCard(props) {
			const { system, t } = props;
			if (!system) {
				return h("section", { className: "lg-island-card" }, h("div", { className: "lg-island-card-head" }, h("strong", null, t("islandSystem"))), h("p", { className: "lg-island-note" }, t("islandUnavailable")));
			}
			const cpu = system.cpu ? Math.round(system.cpu.usagePercent || 0) : null;
			const memory = system.memory ? Math.round((system.memory.ratio || 0) * 100) : null;
			const rss = system.process ? system.process.rssBytes : null;
			return h(
				"section",
				{ className: "lg-island-card" },
				h("div", { className: "lg-island-card-head" }, h("strong", null, t("islandSystem")), h("span", { className: "lg-island-mini" }, system.enabled ? system.platform || "" : t("islandDisabled"))),
				h(
					"div",
					{ className: "lg-island-metrics" },
					h("div", { className: "lg-island-metric" }, h("span", null, t("islandCPU")), h("strong", null, cpu === null ? t("islandUnavailable") : cpu + "%")),
					h("div", { className: "lg-island-metric" }, h("span", null, t("islandMemory")), h("strong", null, memory === null ? t("islandUnavailable") : memory + "%"), h("small", null, system.memory ? islandFormatBytes(system.memory.usedBytes) + " / " + islandFormatBytes(system.memory.totalBytes) : "")),
					h("div", { className: "lg-island-metric" }, h("span", null, t("islandProcess")), h("strong", null, rss === null ? t("islandUnavailable") : islandFormatBytes(rss))),
					h("div", { className: "lg-island-metric" }, h("span", null, t("islandGPU")), h("strong", null, system.gpu ? Math.round(system.gpu.usagePercent || 0) + "%" : t("islandUnavailable"))),
					h("div", { className: "lg-island-metric" }, h("span", null, t("islandTemp")), h("strong", null, typeof system.temperatureC === "number" ? system.temperatureC + "°C" : t("islandUnavailable")))
				)
			);
		}

		function IslandCapabilitiesCard(props) {
			const { t } = props;
			const [attempt, setAttempt] = useState(0);
			const [data, setData] = useState(null);
			const [health, setHealth] = useState(null);
			const [error, setError] = useState("");
			const [loading, setLoading] = useState(false);
			useEffect(() => {
				let alive = true;
				setLoading(true);
				setError("");
				Promise.all([
					fetch(API + "/island/capabilities", { credentials: "same-origin", cache: "no-store" }).then((response) => {
						if (!response.ok) throw new Error("capabilities HTTP " + response.status);
						return response.json();
					}),
					fetch(API + "/island/health", { credentials: "same-origin", cache: "no-store" }).then((response) => {
						if (!response.ok) throw new Error("health HTTP " + response.status);
						return response.json();
					})
				])
					.then((result) => {
						if (!alive) return;
						setData(result[0]);
						setHealth(result[1]);
					})
					.catch((failure) => {
						if (alive) setError(String((failure && failure.message) || failure));
					})
					.finally(() => {
						if (alive) setLoading(false);
					});
				return () => {
					alive = false;
				};
			}, [attempt]);
			const native = data && Array.isArray(data.native) ? data.native : [];
			const plugins = data && Array.isArray(data.plugins) ? data.plugins : [];
			return h(
				"section",
				{ className: "lg-island-card" },
				h(
					"div",
					{ className: "lg-island-card-head" },
					h("strong", null, t("islandCapabilities")),
					h("button", { type: "button", className: "lg-island-link", onClick: () => setAttempt((value) => value + 1), disabled: loading }, loading ? "…" : t("islandRefresh"))
				),
				error ? h("p", { className: "lg-island-error" }, error) : null,
				health
					? h(
							"div",
							{ className: "lg-island-cap-line" },
							h("span", null, "heartbeat " + health.heartbeatLagMs + "ms"),
							h("span", null, "approvals " + health.pendingApprovals),
							h("span", null, "questions " + health.pendingQuestions),
							health.degradedReasons && health.degradedReasons.length ? h("span", { className: "lg-island-warn" }, health.degradedReasons.join(" · ")) : null
						)
					: null,
				h(
					"div",
					{ className: "lg-island-cap" },
					h("div", { className: "lg-island-cap-title" }, t("islandNative")),
					native.slice(0, 12).map((item) =>
						h(
							"div",
							{ key: item.id, className: "lg-island-cap-item" },
							h(IslandDot, { tone: item.status === "running" ? "active" : item.status === "degraded" ? "warning" : "muted" }),
							h("span", null, item.id),
							h("span", { className: "lg-island-mini" }, item.version || "")
						)
					)
				),
				h(
					"div",
					{ className: "lg-island-cap" },
					h("div", { className: "lg-island-cap-title" }, t("islandPlugins")),
					plugins.length
						? plugins.slice(0, 10).map((plugin) =>
								h(
									"div",
									{ key: plugin.id, className: "lg-island-cap-item" },
									h(IslandDot, { tone: plugin.status === "running" ? "active" : plugin.status === "stopped" ? "error" : "warning" }),
									h("span", { className: "lg-island-cap-name" }, plugin.name || plugin.id),
									h("span", { className: "lg-island-mini" }, plugin.status + (plugin.enabled === false ? " · off" : ""))
								)
							)
						: h("p", { className: "lg-island-note" }, t("islandNoPlugins"))
				),
				h("p", { className: "lg-island-note" }, t("islandCapNote"))
			);
		}

		function islandV2Ratio(context) {
			if (!context || !Number.isFinite(context.ratio)) return null;
			return Math.min(1, Math.max(0, context.ratio));
		}

		function islandV2LastTool(row) {
			return row.recentTools && row.recentTools.length ? row.recentTools[row.recentTools.length - 1] : null;
		}

		function IslandV2NowCard(props) {
			const { row, t, onOpen } = props;
			const lastTool = islandV2LastTool(row);
			const stepLabel = row.currentStep && row.currentStep.label ? row.currentStep.label : "";
			const showStep = Boolean(stepLabel) && stepLabel !== (lastTool && lastTool.name);
			const ratio = islandV2Ratio(row.context);
			return h(
				"button",
				{
					type: "button",
					className: "li2-now",
					"data-status": row.status,
					"data-current": row.isCurrent ? "true" : "false",
					onClick: () => onOpen(row.id)
				},
				h(
					"span",
					{ className: "li2-now-top" },
					h("span", { className: "li2-now-kicker" }, row.isCurrent ? t("islandCurrent") : t("islandRunning")),
					h("span", { className: "li2-now-status" }, islandStatusLabel(t, row))
				),
				h("span", { className: "li2-now-title" }, row.title),
				h(
					"span",
					{ className: "li2-now-meta" },
					h("span", null, t("islandTurn") + " " + (row.turn || 0) + (showStep ? " · " + islandShort(stepLabel, 42) : "")),
					lastTool ? h("span", { className: "li2-now-tool" }, lastTool.name) : null,
					row.subagentCount ? h("span", null, row.subagentCount + " " + t("islandSubagents")) : null
				),
				ratio === null
					? null
					: h(
							"span",
							{ className: "li2-now-context" },
							h("span", { className: "li2-now-context-bar" }, h("i", { style: { width: Math.round(ratio * 100) + "%" } })),
							h("span", null, Math.round(ratio * 100) + "% " + t("islandContext"))
						)
			);
		}

		function IslandV2FocusStrip(props) {
			const { focus, t, actions } = props;
			const percent = Math.round(Math.min(1, Math.max(0, focus.ratio || 0)) * 100);
			const health = focus.ratio >= 0.9 ? "red" : focus.ratio >= 0.7 ? "yellow" : "green";
			return h(
				"div",
				{ className: "li2-focus", "data-health": health },
				h("div", { className: "li2-focus-ring", style: { "--li2-progress": percent + "%" }, "aria-hidden": "true" }, h("span", null, percent)),
				h(
					"span",
					{ className: "li2-focus-copy" },
					h("span", { className: "li2-focus-kicker" }, t("islandFocus")),
					h("span", { className: "li2-focus-time" }, islandFormatDuration(focus.remainingMs), h("small", null, t("islandFocusRemaining"))),
					h("span", { className: "li2-focus-sub" }, islandFormatDuration(focus.accumulatedMs) + " / " + islandFormatDuration(focus.thresholdMs) + " · " + t("islandFocusRounds") + " " + focus.reminders)
				),
				h("button", { type: "button", className: "li2-focus-restart", onClick: actions.restart }, t("islandFocusRestart"))
			);
		}

		function IslandV2SessionRow(props) {
			const { row, t, onOpen } = props;
			const lastTool = islandV2LastTool(row);
			const ratio = islandV2Ratio(row.context);
			return h(
				"button",
				{
					type: "button",
					className: "li2-session",
					"data-status": row.status,
					"data-current": row.isCurrent ? "true" : "false",
					onClick: () => onOpen(row.id)
				},
				h("span", { className: "li2-session-rail", "aria-hidden": "true" }),
				h(
					"span",
					{ className: "li2-session-copy" },
					h(
						"span",
						{ className: "li2-session-line" },
						h("span", { className: "li2-session-title" }, row.title),
						row.isCurrent ? h("span", { className: "li2-tag" }, t("islandCurrent")) : null,
						row.completionUnread ? h("span", { className: "li2-tag", "data-tone": "accent" }, t("islandUnread")) : null
					),
					h(
						"span",
						{ className: "li2-session-meta" },
						h("span", { className: "li2-session-status" }, islandStatusLabel(t, row)),
						h("span", null, t("islandTurn") + " " + (row.turn || 0)),
						lastTool ? h("span", { className: "li2-session-tool" }, lastTool.name) : null,
						row.subagentCount ? h("span", null, row.subagentCount + " " + t("islandSubagents")) : null
					)
				),
				ratio === null
					? null
					: h(
							"span",
							{ className: "li2-session-ctx" },
							h("span", null, Math.round(ratio * 100) + "%"),
							h("span", { className: "li2-ctx-bar" }, h("i", { style: { width: Math.round(ratio * 100) + "%" } }))
						)
			);
		}

		const ISLAND_TOOL_ACTIONS = {
			read: "islandToolRead",
			edit: "islandToolEdit",
			write: "islandToolWrite",
			run: "islandToolRun",
			search: "islandToolSearch",
			browse: "islandToolBrowse",
			delegate: "islandToolDelegate",
			other: "islandToolOther"
		};

		/** run_code is a wrapper: the visible verb should describe what the code
		 * actually did (edit/read/search...), not always "run". */
		function islandToolInnerKind(text) {
			const code = typeof text === "string" ? text : "";
			if (!code) return "run";
			const counts = {};
			const pattern = /tools\.([a-zA-Z_][\w]*)\s*\(/g;
			let match = pattern.exec(code);
			while (match) {
				const inner = match[1].toLowerCase();
				counts[inner] = (counts[inner] || 0) + 1;
				match = pattern.exec(code);
			}
			if (counts.edit || counts.str_replace || counts.apply_patch) return "edit";
			if (counts.write || counts.create_file) return "write";
			if (counts.read || counts.read_file || counts.view) return "read";
			if (counts.grep || counts.glob || counts.search) return "search";
			if (counts.web_search || counts.web_fetch || counts.fetch || counts.browse) return "browse";
			if (counts.subagent || counts.subagent_fork || counts.delegate) return "delegate";
			return "run";
		}

		function islandToolKind(name, text) {
			const tool = typeof name === "string" ? name.toLowerCase() : "";
			if (tool === "read" || tool === "read_file" || tool === "view" || tool === "open_file") return "read";
			if (tool === "edit" || tool === "str_replace" || tool === "str-replace" || tool === "apply_patch") return "edit";
			if (tool === "write" || tool === "create_file") return "write";
			if (tool === "run_code" || tool === "execute") return islandToolInnerKind(text);
			if (tool === "pwsh" || tool === "shell" || tool === "bash" || tool === "terminal" || tool === "terminal_send") return "run";
			if (tool === "grep" || tool === "glob" || tool === "search") return "search";
			if (tool === "web_search" || tool === "web_fetch" || tool === "fetch" || tool === "browse") return "browse";
			if (tool === "subagent" || tool === "subagent_fork" || tool === "delegate") return "delegate";
			return "other";
		}

		function islandToolDetailText(tool) {
			return tool && tool.detail && typeof tool.detail.text === "string" ? tool.detail.text : "";
		}

		function islandToolFirstLine(tool) {
			return islandToolDetailText(tool).split(/\r?\n/).map((part) => part.trim()).find(Boolean) || "";
		}

		function islandToolDescription(tool) {
			const text = islandToolDetailText(tool);
			const match = text.match(/(?:^|[,{\s])description\s*:\s*["']([^"']{2,120})["']/);
			return match ? match[1].trim() : "";
		}

		function islandToolBaseName(value) {
			const clean = String(value || "").trim().replace(/^["']|["']$/g, "");
			const parts = clean.split(/[\\/]/).filter(Boolean);
			return parts.length ? parts[parts.length - 1] : clean;
		}

		/** Plain-language step text instead of the raw run_code body: a normal
		 * user should see "运行 · 构建客户端", never "const a=await tools.edit". */
		function islandToolLabel(tool, t) {
			const kind = islandToolKind(tool && tool.name, islandToolDetailText(tool));
			return t(ISLAND_TOOL_ACTIONS[kind] || "islandToolOther");
		}

		function islandToolTarget(tool) {
			if (!tool) return "";
			const kind = islandToolKind(tool.name, islandToolDetailText(tool));
			const detail = tool.detail && typeof tool.detail === "object" ? tool.detail : {};
			const text = islandToolDetailText(tool);
			const first = islandToolFirstLine(tool);
			const description = islandToolDescription(tool);
			if (description && (kind === "run" || kind === "delegate" || kind === "other")) return islandShort(description, 64);
			const pathMatch = text.match(/(?:file_path|filePath|path)\s*[:=]\s*["']([^"']+)["']/);
			if (pathMatch) return islandToolBaseName(pathMatch[1]);
			if (kind === "read" || kind === "edit" || kind === "write") {
				if (detail.kind === "path") return islandToolBaseName(first);
				if (detail.kind === "code" && first && !/\s/.test(first) && /[\\/]/.test(first)) return islandToolBaseName(first);
			}
			if (kind === "search") return first ? islandShort(first, 56) : "";
			if (kind === "browse") {
				if (detail.kind === "url" && first) {
					try { return new URL(first).hostname; } catch { return islandShort(first, 56); }
				}
				return first ? islandShort(first, 56) : "";
			}
			if (description) return islandShort(description, 64);
			if (detail.kind === "query" || detail.kind === "url") return first ? islandShort(first, 56) : "";
			return "";
		}

		function islandDeckStep(tool, t) {
			if (!tool) return { label: "—", target: "" };
			return { label: islandToolLabel(tool, t), target: islandToolTarget(tool) };
		}

		const ISLAND_LOCALE_TAGS = {
			zh: "zh-CN",
			en: "en-US",
			de: "de-DE",
			es: "es-ES",
			fr: "fr-FR",
			ja: "ja-JP",
			pt: "pt-BR",
			ru: "ru-RU"
		};

		function islandLocaleTag(lang) {
			return ISLAND_LOCALE_TAGS[lang] || "en-US";
		}

		function islandLunarText(lang, date) {
			if (lang !== "zh") return "";
			try {
				const parts = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", { month: "long", day: "numeric" }).formatToParts(date);
				const month = (parts.find((part) => part.type === "month")?.value || "").replace(/日$/, "");
				const rawDay = (parts.find((part) => part.type === "day")?.value || "").replace(/日$/, "");
				const dayValue = Number(rawDay.replace(/\D/g, ""));
				const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
				let day = "";
				if (Number.isFinite(dayValue) && dayValue > 0) {
					if (dayValue <= 10) day = dayValue === 10 ? "十" : digits[dayValue];
					else if (dayValue < 20) day = "十" + digits[dayValue - 10];
					else if (dayValue === 20) day = "二十";
					else if (dayValue < 30) day = "二十" + digits[dayValue - 20];
					else if (dayValue === 30) day = "三十";
					else day = String(dayValue);
				} else {
					day = rawDay;
				}
				return (month + day).trim();
			} catch (error) {
				return "";
			}
		}

		/** DeepSeek off-peak: 00:30-08:30 Beijing time on weekdays, plus all day
		 * Saturday and Sunday; everything else is peak. */
		function islandPeakNow(date) {
			try {
				const parts = new Intl.DateTimeFormat("en-GB", {
					timeZone: "Asia/Shanghai",
					weekday: "short",
					hour: "2-digit",
					minute: "2-digit",
					hourCycle: "h23"
				}).formatToParts(date);
				const weekday = parts.find((part) => part.type === "weekday")?.value;
				if (weekday === "Sat" || weekday === "Sun") return false;
				const hour = Number(parts.find((part) => part.type === "hour")?.value);
				const minute = Number(parts.find((part) => part.type === "minute")?.value);
				const total = hour * 60 + minute;
				return !(total >= 30 && total < 510);
			} catch (error) {
				const day = date.getDay();
				if (day === 0 || day === 6) return false;
				const total = date.getHours() * 60 + date.getMinutes();
				return !(total >= 30 && total < 510);
			}
		}

		function islandWeatherGlyph(code, isDay) {
			const value = Number(code);
			if (!Number.isFinite(value)) return "·";
			if (value === 0) return isDay === false ? "☾" : "☀";
			if (value <= 2) return "⛅";
			if (value === 3) return "☁";
			if (value === 45 || value === 48) return "≋";
			if ((value >= 51 && value <= 67) || (value >= 80 && value <= 82)) return "☂";
			if ((value >= 71 && value <= 77) || value === 85 || value === 86) return "❄";
			if (value >= 95) return "⚡";
			return "·";
		}

		function islandWeatherView(weather) {
			if (!weather || weather.enabled === false) return null;
			if (weather.status === "loading") return { glyph: "·", text: "…", title: "" };
			if (weather.status === "disabled" || weather.status === "error") return null;
			const temperature = Number(weather.temperatureC);
			const city = String(weather.city || "").trim();
			const high = Number(weather.highC);
			const low = Number(weather.lowC);
			const title = [
				city,
				Number.isFinite(high) && Number.isFinite(low) ? "最高 " + Math.round(high) + "° / 最低 " + Math.round(low) + "°" : ""
			].filter(Boolean).join(" · ");
			return {
				glyph: islandWeatherGlyph(weather.weatherCode, weather.isDay),
				text: (Number.isFinite(temperature) ? Math.round(temperature) + "°" : "—") + (city ? " " + city : ""),
				title
			};
		}

		/** Normalize a 7-day forecast whether it came from the host or the
		 * browser fallback. Older payloads only carried today's high/low. */
		function islandWeatherDailyList(weather) {
			if (!weather) return [];
			const source = Array.isArray(weather.daily) ? weather.daily : [];
			const days = source.slice(0, 7).map((day) => ({
				date: String(day.date || ""),
				code: Number(day.weatherCode ?? day.code),
				highC: Number.isFinite(Number(day.highC)) ? Number(day.highC) : null,
				lowC: Number.isFinite(Number(day.lowC)) ? Number(day.lowC) : null,
				precipProb: Number.isFinite(Number(day.precipProb)) ? Number(day.precipProb) : null
			}));
			if (days.length) return days;
			if (Number.isFinite(Number(weather.highC)) || Number.isFinite(Number(weather.lowC))) {
				return [{
					date: "",
					code: Number(weather.weatherCode),
					highC: Number.isFinite(Number(weather.highC)) ? Number(weather.highC) : null,
					lowC: Number.isFinite(Number(weather.lowC)) ? Number(weather.lowC) : null,
					precipProb: null
				}];
			}
			return [];
		}

		function islandWeatherDayLabel(index, dateText, lang, t) {
			if (index === 0) return t("islandToday");
			if (!dateText) return "·";
			try {
				return new Intl.DateTimeFormat(islandLocaleTag(lang), { weekday: "short" }).format(new Date(dateText + "T12:00:00"));
			} catch (error) {
				return "·";
			}
		}

		function islandChineseDay(value) {
			const dayValue = Number(value);
			const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
			if (!Number.isFinite(dayValue) || dayValue <= 0) return "";
			if (dayValue <= 10) return dayValue === 10 ? "十" : digits[dayValue];
			if (dayValue < 20) return "十" + digits[dayValue - 10];
			if (dayValue === 20) return "二十";
			if (dayValue < 30) return "二十" + digits[dayValue - 20];
			if (dayValue === 30) return "三十";
			return String(dayValue);
		}

		function islandLunarDayText(lang, date) {
			if (lang !== "zh") return "";
			try {
				const parts = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", { day: "numeric" }).formatToParts(date);
				const rawDay = (parts.find((part) => part.type === "day")?.value || "").replace(/\D/g, "");
				return islandChineseDay(rawDay);
			} catch (error) {
				return "";
			}
		}

		function islandDateKey(date) {
			return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
		}

		function islandWeekdayLabels(lang) {
			if (lang === "zh") return ["一", "二", "三", "四", "五", "六", "日"];
			try {
				const formatter = new Intl.DateTimeFormat(islandLocaleTag(lang), { weekday: "narrow" });
				return Array.from({ length: 7 }, (_, index) => formatter.format(new Date(2024, 0, 1 + index)));
			} catch (error) {
				return ["M", "T", "W", "T", "F", "S", "S"];
			}
		}

		/** Monday-first 6x7 month grid. Lunar days are only computed for the
		 * visible month, never for the hidden clock ticks. */
		function islandCalendarDays(monthDate, today, lang) {
			const year = monthDate.getFullYear();
			const month = monthDate.getMonth();
			const first = new Date(year, month, 1);
			const lead = (first.getDay() + 6) % 7;
			const start = new Date(year, month, 1 - lead);
			const todayKey = islandDateKey(today);
			return Array.from({ length: 42 }, (_, index) => {
				const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
				return {
					date,
					key: islandDateKey(date),
					inMonth: date.getMonth() === month,
					today: islandDateKey(date) === todayKey,
					weekend: date.getDay() === 0 || date.getDay() === 6,
					lunar: islandLunarDayText(lang, date)
				};
			});
		}

		function islandCalendarTitle(monthDate, lang) {
			try {
				return new Intl.DateTimeFormat(islandLocaleTag(lang), { year: "numeric", month: "long" }).format(monthDate);
			} catch (error) {
				return monthDate.getFullYear() + " / " + (monthDate.getMonth() + 1);
			}
		}

		function islandTodayTokens(hostState, primary) {
			const today = hostState && hostState.usageWindows ? hostState.usageWindows.today : null;
			if (today) {
				const total =
					(Number(today.uncachedInputTokens) || 0) +
					(Number(today.cacheReadTokens) || 0) +
					(Number(today.cacheWriteTokens) || 0) +
					(Number(today.outputTokens) || 0);
				if (total > 0) return total;
			}
			const context = primary && primary.context ? Number(primary.context.used) || 0 : 0;
			return context;
		}

		function islandMoney(value, currency, lang) {
			const number = Number(value);
			if (!Number.isFinite(number)) return "—";
			try {
				return new Intl.NumberFormat(islandLocaleTag(lang), {
					style: "currency",
					currency: currency || "CNY",
					maximumFractionDigits: 2
				}).format(number);
			} catch (error) {
				return "¥" + number.toFixed(2);
			}
		}

		function islandStepSummary(row, t, lastTool) {
			const step = islandDeckStep(lastTool, t);
			if (row.status === "tool_running" && lastTool) return step.label + (step.target ? " · " + step.target : "");
			if (row.status === "awaiting_approval" || row.status === "awaiting_input") return islandStatusLabel(t, row);
			if (row.status === "failed") return islandStatusLabel(t, row) + (row.error ? " · " + islandShort(row.error, 42) : "");
			if (row.status === "completed") return islandStatusLabel(t, row) + (row.turn ? " · " + t("islandTurn") + " " + row.turn : "");
			return islandStatusLabel(t, row);
		}

		function islandDecodeLiteral(raw) {
			const text = String(raw || "").trim();
			if (!text) return "";
			try {
				if (text[0] === '"' || text[0] === "'") return JSON.parse(text[0] === "'" ? '"' + text.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"') + '"' : text);
				if (text[0] === "\u0060" && text[text.length - 1] === "\u0060") {
					return text.slice(1, -1).replace(/\\\u0060/g, "\u0060").replace(/\\\\/g, "\\");
				}
			} catch (error) {
				/* escape decoding is best effort */
			}
			return text.replace(/^["'\u0060]|["'\u0060]$/g, "");
		}

		/** The step detail is already in the event payload: run_code edit calls
		 * carry the exact old_string/new_string. Parse those, never synthesize. */
		function islandStepDiff(tool) {
			if (!tool) return null;
			const text = islandToolDetailText(tool);
			if (!text) return null;
			const kind = islandToolKind(tool.name, text);
			if (kind !== "edit" && kind !== "write") return null;
			const literalSource = "(\"(?:\\\\.|[^\"\\\\])*\"|'(?:\\\\.|[^'\\\\])*')";
			const oldMatch = new RegExp("old_string\\s*:\\s*" + literalSource).exec(text);
			const newMatch = new RegExp("new_string\\s*:\\s*" + literalSource).exec(text);
			const pathMatch = new RegExp("(?:file_path|filePath|path)\\s*:\\s*" + literalSource).exec(text);
			const path = pathMatch ? islandDecodeLiteral(pathMatch[1]) : "";
			if (kind === "write") {
				const contentMatch = new RegExp("content\\s*:\\s*" + literalSource).exec(text);
				if (!contentMatch) return null;
				return { kind, path, before: "", after: islandDecodeLiteral(contentMatch[1]), truncated: Boolean(tool.detail && tool.detail.truncated) };
			}
			if (!oldMatch && !newMatch) return null;
			return {
				kind,
				path,
				before: oldMatch ? islandDecodeLiteral(oldMatch[1]) : "",
				after: newMatch ? islandDecodeLiteral(newMatch[1]) : "",
				truncated: Boolean(tool.detail && tool.detail.truncated)
			};
		}

		function islandDiffLines(before, after) {
			const a = String(before || "").split("\n");
			const b = String(after || "").split("\n");
			const n = a.length;
			const m = b.length;
			const ops = [];
			if (n * m > 250000) {
				a.forEach((text) => ops.push({ type: "del", text }));
				b.forEach((text) => ops.push({ type: "add", text }));
			} else {
				const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
				for (let i = n - 1; i >= 0; i -= 1) {
					for (let j = m - 1; j >= 0; j -= 1) {
						dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
					}
				}
				let i = 0;
				let j = 0;
				while (i < n && j < m) {
					if (a[i] === b[j]) {
						ops.push({ type: "same", text: a[i] });
						i += 1;
						j += 1;
					} else if (dp[i + 1][j] >= dp[i][j + 1]) {
						ops.push({ type: "del", text: a[i] });
						i += 1;
					} else {
						ops.push({ type: "add", text: b[j] });
						j += 1;
					}
				}
				while (i < n) ops.push({ type: "del", text: a[i++] });
				while (j < m) ops.push({ type: "add", text: b[j++] });
			}
			const keep = new Set();
			ops.forEach((op, index) => {
				if (op.type === "same") return;
				for (let k = Math.max(0, index - 2); k <= Math.min(ops.length - 1, index + 2); k += 1) keep.add(k);
			});
			const lines = [];
			let skipped = 0;
			ops.forEach((op, index) => {
				if (keep.has(index)) {
					if (skipped > 0) {
						lines.push({ type: "gap", text: "…" });
						skipped = 0;
					}
					lines.push(op);
				} else {
					skipped += 1;
				}
			});
			if (skipped > 0) lines.push({ type: "gap", text: "…" });
			let added = 0;
			let removed = 0;
			ops.forEach((op) => {
				if (op.type === "add") added += 1;
				if (op.type === "del") removed += 1;
			});
			return { lines: lines.slice(0, 180), added, removed };
		}

		function IslandConsole(props) {
			const { hostState, primary, t, lang, hostSub, onCollapse, settings } = props;
			const [now, setNow] = useState(() => new Date());
			const [fallbackWeather, setFallbackWeather] = useState(null);
			const [calendarOpen, setCalendarOpen] = useState(false);
			const [forecastOpen, setForecastOpen] = useState(false);
			const [selectedDay, setSelectedDay] = useState("");
			const [calendarMonth, setCalendarMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
			const calendarCache = useRef({ key: "", days: [] });
			useEffect(() => {
				const timer = setInterval(() => setNow(new Date()), 1000);
				return () => clearInterval(timer);
			}, []);
			const hostWeather = hostState && hostState.weather ? hostState.weather : null;
			const citySetting = String((settings && settings.islandWeatherCity) || "").trim();
			const city = citySetting && citySetting.toLowerCase() !== "auto" ? citySetting : "";
			// A host started before the city setting (or on a different network)
			// must not win over the configured city.
			const hostCity = String((hostWeather && hostWeather.city) || "").trim();
			const hostCityMatches = !city || !hostCity || hostCity.includes(city) || city.includes(hostCity);
			const hostUsable = Boolean(hostCityMatches && hostWeather && (hostWeather.status === "ready" || hostWeather.status === "stale"));
			// Prefer the configured city: network egress geolocates to Jiaxing while
			// the user is in Hangzhou. IP is only a fallback when no city is set.
			useEffect(() => {
				if (hostUsable) return undefined;
				let cancelled = false;
				const cacheKey = "dsh-liquid-glass.island.weather.v2";
				try {
					const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
					const fresh = cached && cached.weather && Date.now() - Number(cached.at || 0) < 1800000;
					const sameCity = !city || cached.city === city;
					if (fresh && sameCity) {
						setFallbackWeather(cached.weather);
						return undefined;
					}
				} catch (error) {
					/* private mode */
				}
				setFallbackWeather((previous) => {
					if (previous && previous.status === "ready" && (!city || previous.city === city)) return previous;
					return { enabled: true, status: "loading", city, region: "", source: "client", daily: [] };
				});
				const geocode = async (name) => {
					const url = "https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(name) + "&count=5&language=zh&format=json";
					const response = await fetch(url, { cache: "no-store" });
					if (!response.ok) return null;
					const data = await response.json();
					const hit = Array.isArray(data.results) ? data.results[0] : null;
					if (!hit) return null;
					const latitude = Number(hit.latitude);
					const longitude = Number(hit.longitude);
					if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
					return {
						latitude,
						longitude,
						city: hit.name || name,
						region: [hit.admin1, hit.country].filter(Boolean).join(" · "),
						source: "city"
					};
				};
				const ipPlace = async () => {
					for (const provider of [
						{ url: "https://ipwho.is/", read: (data) => ({ latitude: data.latitude, longitude: data.longitude, city: data.city, region: [data.region, data.country].filter(Boolean).join(" · ") }) },
						{ url: "https://ipapi.co/json/", read: (data) => ({ latitude: data.latitude, longitude: data.longitude, city: data.city, region: [data.region, data.country_name].filter(Boolean).join(" · ") }) }
					]) {
						try {
							const response = await fetch(provider.url, { cache: "no-store" });
							if (!response.ok) continue;
							const place = provider.read(await response.json());
							if (Number.isFinite(Number(place.latitude)) && Number.isFinite(Number(place.longitude))) {
								return { ...place, source: "ip" };
							}
						} catch (error) {
							/* try the next provider */
						}
					}
					return null;
				};
				const load = async () => {
					try {
						const place = city ? await geocode(city) : await ipPlace();
						if (!place) {
							if (!cancelled) setFallbackWeather({ enabled: true, status: "error", city, region: "", source: "client", daily: [] });
							return;
						}
						const url =
							"https://api.open-meteo.com/v1/forecast?latitude=" +
							Number(place.latitude).toFixed(4) +
							"&longitude=" +
							Number(place.longitude).toFixed(4) +
							"&current=temperature_2m,apparent_temperature,is_day,weather_code,relative_humidity_2m,wind_speed_10m,precipitation" +
							"&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max" +
							"&timezone=auto&forecast_days=7";
						const response = await fetch(url, { cache: "no-store" });
						if (!response.ok) throw new Error("forecast " + response.status);
						const data = await response.json();
						const current = data.current || {};
						const daily = data.daily || {};
						const dates = Array.isArray(daily.time) ? daily.time : [];
						const dailyList = dates.slice(0, 7).map((date, index) => ({
							date,
							weatherCode: Array.isArray(daily.weather_code) ? daily.weather_code[index] : null,
							highC: Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max[index] : null,
							lowC: Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min[index] : null,
							precipProb: Array.isArray(daily.precipitation_probability_max) ? daily.precipitation_probability_max[index] : null,
							sunrise: Array.isArray(daily.sunrise) ? daily.sunrise[index] : "",
							sunset: Array.isArray(daily.sunset) ? daily.sunset[index] : "",
							uv: Array.isArray(daily.uv_index_max) ? daily.uv_index_max[index] : null
						}));
						const weather = {
							enabled: true,
							status: "ready",
							city: place.city || city || "",
							region: place.region || "",
							source: place.source,
							latitude: Number(place.latitude),
							longitude: Number(place.longitude),
							timezone: data.timezone || "",
							temperatureC: current.temperature_2m,
							apparentC: current.apparent_temperature,
							humidity: current.relative_humidity_2m,
							windKph: current.wind_speed_10m,
							precipitationMm: current.precipitation,
							weatherCode: current.weather_code,
							isDay: current.is_day === 1,
							highC: dailyList[0] ? dailyList[0].highC : null,
							lowC: dailyList[0] ? dailyList[0].lowC : null,
							daily: dailyList,
							observedAt: current.time ? Date.parse(current.time) : Date.now(),
							fetchedAt: Date.now()
						};
						if (cancelled) return;
						setFallbackWeather(weather);
						try {
							localStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), city, weather }));
						} catch (error) {
							/* private mode */
						}
					} catch (error) {
						if (!cancelled) {
							setFallbackWeather((previous) => previous && previous.status === "ready" ? previous : { enabled: true, status: "error", city, region: "", source: "client", daily: [] });
						}
					}
				};
				load();
				const timer = setInterval(load, 1800000);
				return () => {
					cancelled = true;
					clearInterval(timer);
				};
			}, [hostUsable, city]);
			const tag = islandLocaleTag(lang);
			let time = "";
			try {
				const parts = new Intl.DateTimeFormat("en-GB", {
					hour: "2-digit",
					minute: "2-digit",
					second: "2-digit",
					hourCycle: "h23"
				}).formatToParts(now);
				time = ["hour", "minute", "second"].map((type) => parts.find((part) => part.type === type)?.value || "00").join(":");
			} catch (error) {
				time = [now.getHours(), now.getMinutes(), now.getSeconds()].map((value) => String(value).padStart(2, "0")).join(":");
			}
			let date = "";
			let weekday = "";
			try {
				date = new Intl.DateTimeFormat(tag, { year: "numeric", month: "long", day: "numeric" }).format(now);
				weekday = new Intl.DateTimeFormat(tag, { weekday: "long" }).format(now);
			} catch (error) {
				date = now.toLocaleDateString();
			}
			const lunar = islandLunarText(lang, now);
			const weather = hostUsable ? hostWeather : fallbackWeather;
			const weatherView = islandWeatherView(weather);
			const forecastDays = islandWeatherDailyList(weather);
			const today = islandTodayTokens(hostState, primary);
			const balanceRaw = hostState ? hostState.apiBalance : null;
			const balance =
				typeof balanceRaw === "number"
					? balanceRaw
					: balanceRaw && typeof balanceRaw === "object" && Number.isFinite(Number(balanceRaw.amount))
						? Number(balanceRaw.amount)
						: null;
			const currency = (balanceRaw && typeof balanceRaw === "object" && balanceRaw.currency) || (hostState && hostState.currency) || "CNY";
			const peak = islandPeakNow(now);
			const todayKey = islandDateKey(now);
			const selected = selectedDay || todayKey;
			const calendarKey = islandDateKey(calendarMonth) + "|" + lang;
			if (calendarOpen && calendarCache.current.key !== calendarKey) {
				calendarCache.current = { key: calendarKey, days: islandCalendarDays(calendarMonth, now, lang) };
			}
			const calendarDays = calendarCache.current.days;
			const selectedCell = calendarDays.find((day) => day.key === selected) || null;
			let selectedText = "";
			if (selectedCell) {
				try {
					selectedText = new Intl.DateTimeFormat(tag, { month: "long", day: "numeric", weekday: "long" }).format(selectedCell.date);
				} catch (error) {
					selectedText = selectedCell.key;
				}
			}
			const shiftMonth = (delta) => setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + delta, 1));
			const toggleCalendar = () => {
				setForecastOpen(false);
				setCalendarOpen((value) => !value);
			};
			const toggleForecast = () => {
				setCalendarOpen(false);
				setForecastOpen((value) => !value);
			};
			const weatherReady = Boolean(weather && (weather.status === "ready" || weather.status === "stale"));
			const weatherBits = weather && weatherReady ? [
				Number.isFinite(Number(weather.apparentC)) ? t("islandFeels") + " " + Math.round(Number(weather.apparentC)) + "°" : "",
				Number.isFinite(Number(weather.humidity)) ? t("islandHumidity") + " " + Math.round(Number(weather.humidity)) + "%" : "",
				Number.isFinite(Number(weather.windKph)) ? t("islandWind") + " " + Math.round(Number(weather.windKph)) + " km/h" : ""
			].filter(Boolean) : [];
			const calendarPop = calendarOpen && h(
				"div",
				{ className: "li2-calendar", onClick: (event) => event.stopPropagation() },
				h(
					"div",
					{ className: "li2-cal-head" },
					h("button", { type: "button", className: "li2-cal-nav", title: "Previous month", onClick: () => shiftMonth(-1) }, "‹"),
					h("b", null, islandCalendarTitle(calendarMonth, lang)),
					h("button", { type: "button", className: "li2-cal-nav", title: "Next month", onClick: () => shiftMonth(1) }, "›")
				),
				h(
					"div",
					{ className: "li2-cal-week", "aria-hidden": "true" },
					islandWeekdayLabels(lang).map((label, index) => h("span", { key: index }, label))
				),
				h(
					"div",
					{ className: "li2-cal-grid" },
					calendarDays.map((day) =>
						h(
							"button",
							{
								key: day.key,
								type: "button",
								className: "li2-cal-day",
								"data-outside": day.inMonth ? "false" : "true",
								"data-today": day.today ? "true" : "false",
								"data-weekend": day.weekend ? "true" : "false",
								"data-selected": day.key === selected ? "true" : "false",
								"aria-label": day.key,
								onClick: () => setSelectedDay(day.key)
							},
							h("b", null, String(day.date.getDate())),
							day.lunar ? h("small", null, day.lunar) : null
						)
					)
				),
				h(
					"div",
					{ className: "li2-cal-foot" },
					h("span", null, selectedText),
					h(
						"button",
						{
							type: "button",
							className: "li2-cal-today",
							onClick: () => {
								setSelectedDay(todayKey);
								setCalendarMonth(new Date(now.getFullYear(), now.getMonth(), 1));
							}
						},
						t("islandCalendarToday")
					)
				)
			);
			const forecastPop = forecastOpen && h(
				"div",
				{ className: "li2-forecast", onClick: (event) => event.stopPropagation() },
				h(
					"div",
					{ className: "li2-forecast-head" },
					h("div", null, h("b", null, (weather && weather.city) || city || t("islandWeather")), h("small", null, (weather && weather.region) || "")),
					h("button", { type: "button", className: "li2-cal-nav", title: t("islandCollapse"), onClick: () => setForecastOpen(false) }, "×")
				),
				weatherReady && weatherView
					? h(
							"div",
							{ className: "li2-forecast-now" },
							h("i", { "aria-hidden": "true" }, weatherView.glyph),
							h("b", null, Number.isFinite(Number(weather.temperatureC)) ? Math.round(Number(weather.temperatureC)) + "°" : "—"),
							h("div", null, weatherBits.length ? h("span", null, weatherBits.join(" · ")) : null, h("small", null, weatherView.title || ""))
						)
					: h("div", { className: "li2-forecast-empty" }, weather && weather.status === "loading" ? t("islandWeatherLoading") : t("islandWeatherEmpty")),
				forecastDays.length
					? h(
							"div",
							{ className: "li2-forecast-days" },
							forecastDays.map((day, index) => h(
								"div",
								{ key: day.date || index, className: "li2-forecast-day", "data-today": index === 0 ? "true" : "false" },
								h("span", { className: "li2-forecast-name" }, islandWeatherDayLabel(index, day.date, lang, t)),
								h("i", { "aria-hidden": "true" }, islandWeatherGlyph(day.code, true)),
								h("b", null, (Number.isFinite(Number(day.highC)) ? Math.round(Number(day.highC)) : "—") + "°"),
								h("small", null, (Number.isFinite(Number(day.lowC)) ? Math.round(Number(day.lowC)) : "—") + "°"),
								h("em", null, Number.isFinite(Number(day.precipProb)) && Number(day.precipProb) > 0 ? "☂ " + Math.round(Number(day.precipProb)) + "%" : "")
							))
						)
					: null
			);
			return h(
				"div",
				{ className: "li2-head li2-console", "data-open": calendarOpen || forecastOpen ? "true" : "false" },
				h(
					"div",
					{ className: "li2-console-main" },
					h(
						"div",
						{ className: "li2-console-clock" },
						h("b", null, time),
						h(
							"button",
							{ type: "button", className: "li2-console-date", title: t("islandCalendar"), "aria-expanded": calendarOpen ? "true" : "false", onClick: toggleCalendar },
							h("span", { className: "li2-cal-icon", "aria-hidden": "true" }),
								h("span", null, date),
							h("span", { className: "li2-console-week" }, weekday),
							lunar ? h("em", null, "农历 " + lunar) : null
						)
					),
					h(
						"div",
						{ className: "li2-console-stat" },
						h(
							"div",
							{ className: "li2-console-chips" },
							h("span", { className: "li2-chip li2-chip--peak", "data-peak": peak ? "true" : "false" }, peak ? t("islandPeak") : t("islandOffPeak")),
							h("span", { className: "li2-chip li2-chip--balance", title: t("islandApiBalanceHint") }, t("islandApiBalance") + " " + (balance !== null ? islandMoney(balance, currency, lang) : "—"))
						),
						h(
							"div",
							{ className: "li2-console-weather-row" },
							h("span", { className: "li2-console-used" }, t("islandDeckUsed") + " " + islandFormatTokens(today)),
							weatherView
								? h(
										"button",
										{ type: "button", className: "li2-weather", title: weatherView.title || t("islandWeatherForecast"), "aria-expanded": forecastOpen ? "true" : "false", onClick: toggleForecast },
										h("i", { "aria-hidden": "true" }, weatherView.glyph),
										h("span", null, weatherView.text),
										h("em", { "aria-hidden": "true" }, "⌄")
									)
								: h("span", { className: "li2-weather li2-weather--none" }, t("islandWeatherEmpty"))
						)
					)
				),
				h(
					"button",
					{ type: "button", className: "li2-close", title: t("islandCollapse"), "aria-label": t("islandCollapse"), onClick: onCollapse },
					h("span", { "aria-hidden": "true" }, "×")
				),
				calendarPop,
				forecastPop
			);
		}

		/** Scroll mode is one conversation per viewport, not another compact
		 * list: the card fills the deck height and follows the hand-drawn
		 * console (status, tokens, approval, prev/current step, context). */
		function IslandV2DeckCard(props) {
			const { row, t, onOpen, index, total, lang, offset } = props;
			const [stepDetail, setStepDetail] = useState(null);
			const usage = row.usage || {};
			const context = row.context || {};
			const tools = Array.isArray(row.recentTools) ? row.recentTools : [];
			const lastTool = tools.length ? tools[tools.length - 1] : null;
			const prevTool = tools.length > 1 ? tools[tools.length - 2] : null;
			const stepLabel = row.currentStep && row.currentStep.label ? row.currentStep.label : "";
			const input = Number(usage.inputTokens) || 0;
			const output = Number(usage.outputTokens) || 0;
			const hit = Number(usage.cacheReadTokens) || 0;
			const miss = (Number(usage.uncachedInputTokens) || 0) + (Number(usage.cacheWriteTokens) || 0);
			const window = Number(context.window) || 0;
			const used = Number(context.used) || input + output;
			const totalTokens = input + output;
			const remaining = window > 0 ? Math.max(0, window - used) : 0;
			const ratio = window > 0 ? Math.min(1, Math.max(0, used / window)) : 0;
			const pending = row.pending || null;
			const detail = islandApprovalDetail(row, pending);
			const reason = islandApprovalReason(row, pending, lang);
			const pendingApproval = Boolean(pending || row.approval);
			const approvalLine = pendingApproval
				? reason || (detail && detail.text ? detail.text.split(/\r?\n/).map((part) => part.trim()).find(Boolean) || "" : "")
				: "";
			const approvalTool = (pending && pending.toolName) || (row.approval && row.approval.toolName) || "";
			const active = row.status === "thinking" || row.status === "tool_running";
			const stepAttrs = (tool, label, extraClass) => {
				const attrs = { className: "li2-deck-step" + (extraClass ? " " + extraClass : "") };
				const diff = islandStepDiff(tool);
				if (diff && (diff.before || diff.after)) {
					attrs["data-detail"] = "true";
					attrs.role = "button";
					attrs.tabIndex = offset === 0 || offset === undefined ? 0 : -1;
					attrs.title = t("islandDiffTitle");
					attrs.onClick = (event) => {
						event.stopPropagation();
						setStepDetail({ label, diff });
					};
					attrs.onKeyDown = (event) => {
						if (event.key === "Enter" || event.key === " ") {
							event.preventDefault();
							event.stopPropagation();
							setStepDetail({ label, diff });
						}
					};
				}
				return attrs;
			};
			const onKeyDown = (event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					onOpen(row.id);
				}
			};
			const diffView = stepDetail ? islandDiffLines(stepDetail.diff.before, stepDetail.diff.after) : null;
			return h(
				"article",
				{
					className: "li2-deck-card",
					"data-status": row.status,
					"data-current": row.isCurrent ? "true" : "false",
					role: "button",
					tabIndex: offset === 0 || offset === undefined ? 0 : -1,
					"aria-label": row.title,
					onClick: () => onOpen(row.id),
					onKeyDown
				},
				h(
					"div",
					{ className: "li2-deck-head" },
					h("span", { className: "li2-deck-index" }, String(index + 1).padStart(2, "0") + " / " + String(total).padStart(2, "0")),
					h(IslandDot, { tone: active ? "active" : row.status }),
					h("span", { className: "li2-deck-status" }, islandStatusLabel(t, row)),
					row.isCurrent ? h("span", { className: "li2-tag" }, t("islandCurrent")) : null,
					h("span", { className: "li2-deck-head-tokens" }, t("islandDeckUsed") + " " + islandFormatTokens(used)),
					window ? h("span", { className: "li2-deck-head-left" }, t("islandDeckLeft") + " " + islandFormatTokens(remaining)) : null
				),
				h("div", { className: "li2-deck-title" }, row.title),
				h("div", { className: "li2-deck-summary" }, h("span", { className: "li2-deck-sub" }, islandStepSummary(row, t, lastTool))),
				h(
					"div",
					{ className: "li2-deck-context" },
					h("div", { className: "li2-deck-bar" }, h("i", { style: { width: Math.round(ratio * 100) + "%" } })),
					h("span", null, t("islandDeckUsed") + " " + islandFormatTokens(used) + (window ? " / " + islandFormatTokens(window) : "")),
					window ? h("span", null, t("islandDeckLeft") + " " + islandFormatTokens(Math.max(0, window - used))) : null
				),
				h(
					"div",
					{ className: "li2-deck-metrics" },
					h("span", null, h("small", null, t("islandDeckTotal")), h("b", null, islandFormatTokens(totalTokens))),
					h("span", null, h("small", null, t("islandDeckInput")), h("b", null, islandFormatTokens(input))),
					h("span", null, h("small", null, t("islandDeckOutput")), h("b", null, islandFormatTokens(output))),
					h("span", null, h("small", null, t("islandCacheHit")), h("b", null, islandFormatTokens(hit))),
					h("span", null, h("small", null, t("islandDeckCacheMiss")), h("b", null, islandFormatTokens(miss)))
				),
				h(
					"div",
					{ className: "li2-deck-steps" },
					h(
						"div",
						stepAttrs(prevTool, t("islandDeckPrev")),
						h("span", { className: "li2-deck-label" }, t("islandDeckPrev")),
						h("span", { className: "li2-deck-copy" }, h("b", null, islandDeckStep(prevTool, t).label), h("small", null, islandDeckStep(prevTool, t).target))
					),
					h(
						"div",
						stepAttrs(lastTool, t("islandDeckNow"), "li2-deck-step--now"),
						h("span", { className: "li2-deck-label" }, t("islandDeckNow")),
						h(
							"span",
							{ className: "li2-deck-copy" },
							h("b", null, lastTool ? islandDeckStep(lastTool, t).label : stepLabel || "—"),
							h("small", null, lastTool ? islandDeckStep(lastTool, t).target : "")
						)
					)
				),
				pendingApproval
					? h(
							"div",
							{ className: "li2-deck-approval", "data-pending": "true" },
							h("span", { className: "li2-deck-label" }, t("islandApprovalTitle")),
							h(
								"span",
								{ className: "li2-deck-copy" },
								h("b", null, approvalTool || "—"),
								h("small", null, approvalLine ? islandShort(approvalLine, 96) : t("islandDeckNoApproval"))
							)
						)
					: null,
				h(
					"div",
					{ className: "li2-deck-foot" },
					h("span", null, t("islandTurn") + " " + (row.turn || 0) + " · " + t("islandContext") + " " + (window ? Math.round(ratio * 100) + "%" : "—")),
					total > 1 ? h("span", { className: "li2-deck-hint" }, "↕ " + t("islandDeckScroll")) : null
				),
				stepDetail && diffView
					? h(
							"div",
							{
								className: "li2-deck-diff",
								role: "dialog",
								"aria-label": t("islandDiffTitle"),
								onClick: (event) => event.stopPropagation(),
								onKeyDown: (event) => event.stopPropagation()
							},
							h(
								"div",
								{ className: "li2-deck-diff-head" },
								h("div", null, h("b", null, stepDetail.label), h("small", null, stepDetail.diff.path || "")),
								h(
									"button",
									{
										type: "button",
										className: "li2-deck-diff-close",
										"aria-label": t("islandCollapse"),
										onClick: (event) => {
											event.stopPropagation();
										setStepDetail(null);
									}
									},
									"×"
								)
							),
							h(
								"div",
								{ className: "li2-deck-diff-body" },
								diffView.lines.length
									? diffView.lines.map((line, lineIndex) =>
										h(
											"div",
											{ key: lineIndex, className: "li2-diff-line", "data-type": line.type },
											h("span", { className: "li2-diff-mark", "aria-hidden": "true" }, line.type === "add" ? "+" : line.type === "del" ? "-" : ""),
											h("code", null, line.text || " ")
										)
									)
									: h("p", { className: "li2-empty" }, t("islandDiffEmpty"))
							),
							h(
								"div",
								{ className: "li2-deck-diff-foot" },
								h("span", { "data-type": "add" }, "+" + diffView.added + " " + t("islandDiffAdded")),
								h("span", { "data-type": "del" }, "-" + diffView.removed + " " + t("islandDiffRemoved")),
								stepDetail.diff.truncated ? h("span", null, "…") : null
							)
						)
					: null
			);
		}

		function islandDeckDistance(index, position, total) {
			if (total <= 1) return 0;
			let distance = index - position;
			distance = ((distance % total) + total) % total;
			if (distance > total / 2) distance -= total;
			else if (distance < -total / 2) distance += total;
			return distance;
		}

		/** Continuous face pose on the prism. The front face is square to the
		 * viewer; neighbours rotate away above/below and fade as they leave. */
		function islandDeckFaceStyle(distance) {
			const absolute = Math.abs(distance);
			const near = Math.min(1, absolute);
			const far = Math.max(0, absolute - 1);
			const sign = distance < 0 ? -1 : 1;
			const y = sign * (58 * near + 52 * far);
			const z = -(90 * near + 90 * far);
			const rotate = -sign * (62 * near + 18 * far);
			const scale = 1 - 0.1 * near - 0.1 * far;
			return {
				display: absolute <= 2.02 ? "block" : "none",
				transform: "translate3d(0, " + y.toFixed(2) + "%, " + z.toFixed(2) + "px) rotateX(" + rotate.toFixed(2) + "deg) scale(" + scale.toFixed(3) + ")",
				opacity: Math.max(0, 1 - 0.72 * near - 0.28 * far),
				filter: "brightness(" + Math.max(0.5, 1 - 0.28 * near - 0.2 * far).toFixed(2) + ")",
				zIndex: 10 - Math.round(absolute * 4)
			};
		}

		/** A weighted polyhedral wheel. A wheel notch is an impulse, not a step:
		 * velocity carries the prism through several faces, friction slows it, and
		 * a magnetic spring settles on the nearest face. The faces are a cycle, so
		 * the last one rotates into the first without a seam. */
		function IslandV2Deck(props) {
			const { rows, t, onOpen, lang, tall, motion } = props;
			const motionLevel = typeof motion === "string" ? motion : "full";
			const total = rows.length;
			const initialId = (rows.find((row) => row.isCurrent) || rows[0] || {}).id || "";
			const initialIndex = Math.max(0, rows.findIndex((row) => row.id === initialId));
			const [activeId, setActiveId] = useState(initialId);
			const activeRef = useRef(initialId);
			const rowsRef = useRef(rows);
			const rootRef = useRef(null);
			const faceRefs = useRef(new Map());
			const positionRef = useRef(initialIndex);
			const velocityRef = useRef(0);
			const rafRef = useRef(0);
			const lastFrameRef = useRef(0);
			const lastWheelRef = useRef(0);
			rowsRef.current = rows;
			const activeIndex = Math.max(0, rows.findIndex((row) => row.id === activeId));

			function applyFaces(position) {
				const list = rowsRef.current;
				const count = list.length;
				for (let index = 0; index < count; index += 1) {
					const node = faceRefs.current.get(list[index].id);
					if (!node) continue;
					const distance = islandDeckDistance(index, position, count);
					const style = islandDeckFaceStyle(distance);
					node.style.display = style.display;
					node.style.transform = style.transform;
					node.style.opacity = String(style.opacity);
					node.style.filter = style.filter;
					node.style.zIndex = String(style.zIndex);
					const front = Math.abs(distance) < 0.5;
					node.style.pointerEvents = front ? "auto" : "none";
					node.setAttribute("aria-hidden", front ? "false" : "true");
				}
			}

			function settleTo(position) {
				const list = rowsRef.current;
				const count = list.length;
				if (!count) return;
				const target = ((Math.round(position) % count) + count) % count;
				positionRef.current = target;
				velocityRef.current = 0;
				applyFaces(target);
				const row = list[target];
				if (row && row.id !== activeRef.current) {
					activeRef.current = row.id;
					setActiveId(row.id);
				}
			}

			function frame(now) {
				rafRef.current = 0;
				const list = rowsRef.current;
				if (list.length < 2) {
					settleTo(positionRef.current);
					return;
				}
				const previous = lastFrameRef.current;
				lastFrameRef.current = now;
				const dt = previous ? Math.min(0.05, Math.max(0.001, (now - previous) / 1000)) : 1 / 60;
				let velocity = velocityRef.current;
				let position = positionRef.current;
				const target = Math.round(position);
				const idleFor = now - lastWheelRef.current;
				if (idleFor > 90 && Math.abs(velocity) < 3.4) {
					velocity += (target - position) * 36 * dt;
					velocity *= Math.pow(0.86, dt * 60);
				} else {
					velocity *= Math.pow(0.9, dt * 60);
				}
				if (Math.abs(velocity) > 30) velocity = Math.sign(velocity) * 30;
				position += velocity * dt;
				if (!Number.isFinite(position)) position = target;
				positionRef.current = position;
				velocityRef.current = velocity;
				applyFaces(position);
				if (Math.abs(velocity) < 0.035 && Math.abs(target - position) < 0.004) {
					settleTo(target);
					return;
				}
				rafRef.current = requestAnimationFrame(frame);
			}

			function kick(amount) {
				const list = rowsRef.current;
				if (list.length < 2 || !amount) return;
				const reduced =
					typeof window !== "undefined" &&
					typeof window.matchMedia === "function" &&
					window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
					motionLevel !== "full";
				if (reduced) {
					jumpTo(Math.round(positionRef.current) + Math.sign(amount));
					return;
				}
				const now = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
				const rapid = now - lastWheelRef.current < 70;
				lastWheelRef.current = now;
				const impulse = amount * 0.075 * (rapid ? 1.18 : 1);
				velocityRef.current = Math.max(-30, Math.min(30, velocityRef.current + impulse));
				if (!rafRef.current && typeof requestAnimationFrame === "function") {
					lastFrameRef.current = 0;
					rafRef.current = requestAnimationFrame(frame);
				}
			}

			function jumpTo(index) {
				if (rafRef.current) {
					cancelAnimationFrame(rafRef.current);
					rafRef.current = 0;
				}
				const list = rowsRef.current;
				const count = list.length;
				if (!count) return;
				const target = ((Math.round(index) % count) + count) % count;
				positionRef.current = target;
				velocityRef.current = 0;
				applyFaces(target);
				const row = list[target];
				if (row && row.id !== activeRef.current) {
					activeRef.current = row.id;
					setActiveId(row.id);
				}
			}

			useEffect(() => {
				applyFaces(positionRef.current);
				return () => {
					if (rafRef.current) cancelAnimationFrame(rafRef.current);
					rafRef.current = 0;
				};
			}, []);

			useEffect(() => {
				const list = rowsRef.current;
				if (!list.length) return;
				let index = list.findIndex((row) => row.id === activeRef.current);
				if (index < 0) {
					index = 0;
					activeRef.current = list[0].id;
					setActiveId(list[0].id);
				}
				if (!rafRef.current) {
					positionRef.current = index;
					applyFaces(index);
				}
			}, [rows]);

			useEffect(() => {
				const node = rootRef.current;
				if (!node || total < 2) return undefined;
				const onWheel = (event) => {
					if (event.ctrlKey) return;
					event.preventDefault();
					const raw = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
					if (!raw) return;
					const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1;
					kick(raw * unit);
				};
				node.addEventListener("wheel", onWheel, { passive: false });
				return () => node.removeEventListener("wheel", onWheel);
			}, [total]);

			const onKeyDown = (event) => {
				if (event.key === "ArrowDown" || event.key === "PageDown") {
					event.preventDefault();
					kick(110);
				} else if (event.key === "ArrowUp" || event.key === "PageUp") {
					event.preventDefault();
					kick(-110);
				} else if (event.key === "Home") {
					event.preventDefault();
					jumpTo(0);
				} else if (event.key === "End") {
					event.preventDefault();
					jumpTo(total - 1);
				}
			};

			return h(
				"div",
				{
					className: "li2-deck",
					role: "list",
					"aria-label": t("islandSessions"),
					"data-tall": tall ? "true" : "false",
					ref: rootRef,
					onKeyDown
				},
				h(
					"div",
					{ className: "li2-deck-stage" },
					rows.map((row, index) => {
						const distance = islandDeckDistance(index, activeIndex, total);
						const style = islandDeckFaceStyle(distance);
						const front = Math.abs(distance) < 0.5;
						return h(
							"div",
							{
								key: row.id,
								className: "li2-deck-face",
								"data-offset": Math.round(distance),
								"aria-hidden": front ? "false" : "true",
								style: {
									display: style.display,
									transform: style.transform,
									opacity: style.opacity,
									filter: style.filter,
									zIndex: style.zIndex,
									pointerEvents: front ? "auto" : "none",
									willChange: "transform, opacity, filter"
								},
								ref: (node) => {
									if (node) faceRefs.current.set(row.id, node);
									else faceRefs.current.delete(row.id);
								}
							},
							h(IslandV2DeckCard, { row, t, onOpen, index, total, lang, offset: front ? 0 : 1 })
						);
					})
				)
			);
		}

		function IslandV2Runtime(props) {
			const { tab, onTab, t, hostState, primary } = props;
			const tabs = [
				["usage", t("islandUsage")],
				["system", t("islandSystem")],
				["capabilities", t("islandCapabilities")]
			];
			return h(
				"div",
				{ className: "li2-runtime" },
				h(
					"div",
					{ className: "li2-tabs", role: "tablist", "aria-label": t("islandRuntime") },
					tabs.map((entry) =>
						h(
							"button",
							{
								key: entry[0],
								type: "button",
								role: "tab",
								"aria-selected": tab === entry[0] ? "true" : "false",
								className: "li2-tab",
								"data-active": tab === entry[0] ? "true" : "false",
								onClick: () => onTab(entry[0])
							},
							entry[1]
						)
					)
				),
				h(
					"div",
					{ className: "li2-runtime-body", role: "tabpanel" },
					tab === "usage"
						? h(IslandUsageCard, { state: hostState, primary, t })
						: tab === "system"
							? h(IslandSystemCard, { system: hostState ? hostState.system : null, t })
							: h(IslandCapabilitiesCard, { t })
				)
			);
		}

		function IslandPanel(props) {
			const { t, rows, counts, focus, actions, hostState, snapshot, onOpen, onCollapse, lang, approvalTimeoutMs, settings } = props;
			const [runtimeTab, setRuntimeTab] = useState("usage");
			const [showIdle, setShowIdle] = useState(false);
			const CARD_MODE_KEY = "dsh-liquid-glass.island.cardmode.v1";
			const [cardMode, setCardMode] = useState(() => {
				try {
					const saved = typeof localStorage !== "undefined" ? localStorage.getItem(CARD_MODE_KEY) : "";
					return saved === "scroll" || saved === "group" ? saved : "all";
				} catch (error) {
					return "all";
				}
			});
			const chooseCardMode = (mode) => {
				setCardMode(mode);
				try {
					if (typeof localStorage !== "undefined") localStorage.setItem(CARD_MODE_KEY, mode);
				} catch (error) {
					/* private mode: the choice simply lasts for this mount */
				}
			};
			const pendingApprovals = rows.filter((row) => row.pending && row.pending.kind === "approval");
			const pendingQuestions = rows.filter((row) => row.pending && (row.pending.kind === "question" || row.pending.kind === "plan-review"));
			const hostOnlyApprovals = rows.filter((row) => row.status === "awaiting_approval" && !row.pending);
			// A pending decision is an action surface, not a session row. Keeping it
			// out of the list avoids the same session appearing twice while the
			// decision card is on screen.
			const decisionIds = new Set(pendingApprovals.concat(pendingQuestions, hostOnlyApprovals).map((row) => row.id));
			const sessionRows = rows.filter((row) => !decisionIds.has(row.id));
			const hero =
				sessionRows.find((row) => row.status === "tool_running" || row.status === "thinking") ||
				sessionRows.find((row) => row.isCurrent) ||
				sessionRows.find((row) => row.status === "failed" || row.completionUnread) ||
				sessionRows[0] ||
				null;
			const activeRows = sessionRows.filter(
				(row) =>
					row.id !== (hero && hero.id) &&
					(row.status === "thinking" || row.status === "tool_running" || row.status === "failed" || row.completionUnread || row.isCurrent)
			);
			const idleRows = sessionRows.filter((row) => row.id !== (hero && hero.id) && !activeRows.includes(row));
			const deckRows = sessionRows.slice(0, 12);
			const deckNeedsRoom = deckRows.some((row) => row.pending || row.approval || row.status === "awaiting_approval");
			const decisionCount = pendingApprovals.length + pendingQuestions.length + hostOnlyApprovals.length;
			const focusOn = Boolean(focus && focus.config && focus.config.enabled);
			const visibleIdle = showIdle ? idleRows.slice(0, 8) : [];
			const primary = sessionRows.find((row) => row.context) || hero || rows[0] || null;
			const hostSub = hostState
				? t("islandHost") + " " + String(hostState.hostId || "").slice(0, 8)
				: snapshot && snapshot.phase === "idle"
					? t("islandConnecting")
					: t("islandOffline");
			const runningRows = [hero].concat(activeRows).filter(Boolean);
			const renderSessionList = (items, extraClass) =>
				items && items.length
					? h(
							"div",
							{ className: "li2-session-list" + (extraClass ? " " + extraClass : "") },
							items.map((row) => h(IslandV2SessionRow, { key: row.id, row, t, onOpen }))
						)
					: null;
			const sessionHead = (label, count) =>
				h(
					"div",
					{ className: "li2-section-head" },
					h("span", { className: "li2-section-title" }, label),
					typeof count === "number" ? h("span", { className: "li2-section-count" }, count) : null
				);
			return h(
				"div",
				{ className: "lg-island-panel lg-island-panel-v2", role: "dialog", "aria-label": t("islandTitle"), "data-card-mode": cardMode },
				h(IslandConsole, { hostState, primary, t, lang, hostSub, onCollapse, settings }),
				h(
					"div",
					{ className: "li2-body" },
					focusOn && focus.reminding ? h("div", { className: "li2-focus-reminder" }, h(IslandFocusCard, { focus, t, actions })) : null,
					decisionCount
						? h(
								"div",
								{ className: "li2-decisions" },
								h(
									"div",
									{ className: "li2-section-head li2-section-head--decision" },
									h("span", { className: "li2-section-title" }, t("islandAwaiting")),
									h("span", { className: "li2-section-count", "data-tone": "warn" }, decisionCount)
								),
								pendingApprovals.map((row) => h(IslandApprovalCard, { key: "approval-" + row.id, row, t, lang, timeoutMs: approvalTimeoutMs })),
								pendingQuestions.map((row) => h(IslandQuestionCard, { key: "question-" + row.id, row, t })),
								hostOnlyApprovals.map((row) => h(IslandHostApprovalCard, { key: "host-approval-" + row.id, row, t, lang, onOpen }))
							)
						: null,
					cardMode === "all" && hero ? h(IslandV2NowCard, { row: hero, t, onOpen }) : null,
					focusOn && !focus.reminding ? h(IslandV2FocusStrip, { focus, t, actions }) : null,
					h(
						"div",
						{ className: "li2-modes", role: "group", "aria-label": t("islandCards") },
						h("span", { className: "li2-modes-label" }, t("islandCards")),
						[
							["all", t("islandCardsAll")],
							["scroll", t("islandCardsScroll")],
							["group", t("islandCardsGroup")]
						].map((entry) =>
							h(
								"button",
								{
									key: entry[0],
									type: "button",
									className: "li2-mode",
									"data-active": cardMode === entry[0] ? "true" : "false",
									"aria-pressed": cardMode === entry[0] ? "true" : "false",
									onClick: () => chooseCardMode(entry[0])
								},
								entry[1]
							)
						)
					),
					cardMode === "scroll"
						? h(
								"div",
								{ className: "li2-section li2-deck-section" },
								sessionHead(t("islandSessions"), counts.total),
								deckRows.length
									? h(IslandV2Deck, { rows: deckRows, t, onOpen, lang, tall: deckNeedsRoom, motion: islandLayoutConfig(settings).animation })
									: h("p", { className: "li2-empty" }, t("islandNoSessions"))
							)
						: null,
					cardMode === "group"
						? h(
								"div",
								{ className: "li2-section" },
								sessionHead(t("islandRunning"), runningRows.length),
								renderSessionList(runningRows),
								!runningRows.length ? h("p", { className: "li2-empty" }, t("islandNoSessions")) : null
							)
						: null,
					cardMode === "group" && idleRows.length
						? h(
								"div",
								{ className: "li2-section li2-section--idle" },
								sessionHead(t("islandStatusIdle"), idleRows.length),
								renderSessionList(idleRows.slice(0, 8), "li2-session-list--idle")
							)
						: null,
					cardMode === "all" && (activeRows.length || idleRows.length)
						? h(
						"div",
						{ className: "li2-section" },
						h(
							"div",
							{ className: "li2-section-head" },
							h("span", { className: "li2-section-title" }, t("islandSessions")),
							h("span", { className: "li2-section-count" }, counts.total)
						),
						activeRows.length
							? h("div", { className: "li2-session-list" }, activeRows.slice(0, 6).map((row) => h(IslandV2SessionRow, { key: row.id, row, t, onOpen })))
							: null,
						!hero && !activeRows.length && !idleRows.length ? h("p", { className: "li2-empty" }, t("islandNoSessions")) : null,
						idleRows.length
							? h(
									"button",
									{
										type: "button",
										className: "li2-idle-toggle",
										"data-open": showIdle ? "true" : "false",
										onClick: () => setShowIdle((value) => !value)
									},
									h("span", { className: "li2-idle-mark", "aria-hidden": "true" }, showIdle ? "−" : "+"),
									h("span", null, idleRows.length + " " + t("islandStatusIdle")),
									showIdle ? h("span", { className: "li2-idle-action" }, t("islandCollapse")) : null
								)
							: null,
						visibleIdle.length
							? h("div", { className: "li2-session-list li2-session-list--idle" }, visibleIdle.map((row) => h(IslandV2SessionRow, { key: row.id, row, t, onOpen })))
							: null
					)
						: null,
					h(
						"div",
						{ className: "li2-section li2-runtime-section" },
						h("div", { className: "li2-section-head" }, h("span", { className: "li2-section-title" }, t("islandRuntime"))),
						h(IslandV2Runtime, { tab: runtimeTab, onTab: setRuntimeTab, t, hostState, primary })
					)
				),
				h(
					"div",
					{ className: "li2-foot" },
					focusOn ? h("span", { className: "li2-foot-focus" }, t("islandFocus") + " " + (focus.active ? "●" : "○")) : null
				)
			);
		}
		function IslandStrictOverlay(props) {
			const { focus, rows, t, now, actions, exitStrict, lang, timeoutMs } = props;
			const activeRows = rows.filter(
				(row) => row.status === "thinking" || row.status === "tool_running" || row.status === "awaiting_approval" || row.status === "awaiting_input" || row.isCurrent
			);
			const pendingRows = rows.filter(
				(row) => row.pending && (row.pending.kind === "approval" || row.pending.kind === "question" || row.pending.kind === "plan-review")
			);
			const rootRef = useRef(null);
			// G2/K3: strict mode is a full-screen decision surface, so pending
			// approvals and questions remain answerable here. The dialog keeps
			// keyboard focus inside itself; Escape is intentionally not an exit.
			useEffect(() => {
				const node = rootRef.current;
				if (!node) return undefined;
				const selector = 'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
				const focusables = () => Array.from(node.querySelectorAll(selector)).filter((element) => element.getClientRects().length > 0);
				const preferred = node.querySelector('[data-strict-exit="true"]') || focusables()[0];
				if (preferred) preferred.focus({ preventScroll: true });
				const onKeyDown = (event) => {
					if (event.key !== "Tab") return;
					const items = focusables();
					if (!items.length) {
						event.preventDefault();
						return;
					}
					const first = items[0];
					const last = items[items.length - 1];
					const active = document.activeElement;
					if (event.shiftKey) {
						if (active === first || !node.contains(active)) {
							event.preventDefault();
							last.focus({ preventScroll: true });
						}
					} else if (active === last || !node.contains(active)) {
						event.preventDefault();
						first.focus({ preventScroll: true });
					}
				};
				node.addEventListener("keydown", onKeyDown);
				return () => node.removeEventListener("keydown", onKeyDown);
			}, []);
			return h(
				"div",
				{ ref: rootRef, className: "lg-island-strict", role: "alertdialog", "aria-modal": "true", "aria-label": t("islandFocusStrict") },
				h(
					"div",
					{ className: "lg-island-strict-inner" },
					h("div", { className: "lg-island-strict-mark", "aria-hidden": "true" }),
					h("h2", null, t("islandFocusStrictTitle")),
					h("p", { className: "lg-island-strict-body" }, islandText(t, "islandFocusStrictBody", { n: focus.config.idleMinutes })),
					h(
						"div",
						{ className: "lg-island-strict-list" },
						activeRows.length
							? activeRows.map((row) =>
									h(
										"div",
										{ key: row.id, className: "lg-island-strict-row" },
										h(IslandDot, { tone: row.status === "awaiting_approval" || row.status === "awaiting_input" ? "warning" : "active" }),
										h("span", { className: "lg-island-strict-name" }, row.title),
										h("span", { className: "lg-island-strict-status" }, islandStatusLabel(t, row)),
										h("span", { className: "lg-island-strict-time" }, islandFormatDuration(now - (row.startedAt || now)))
									)
								)
							: h("p", { className: "lg-island-note" }, t("islandNoSessions"))
					),
					pendingRows.length
						? h(
								"div",
								{ className: "lg-island-strict-pending", "aria-label": t("islandAwaiting") },
								pendingRows.map((row) =>
									row.pending.kind === "approval"
										? h(IslandApprovalCard, { key: "strict-approval-" + row.id, row, t, lang, timeoutMs })
										: h(IslandQuestionCard, { key: "strict-question-" + row.id, row, t })
								)
							)
						: null,
					h(
						"div",
						{ className: "lg-island-strict-actions" },
						h("button", { type: "button", className: "lg-island-btn", "data-variant": "danger", onClick: () => actions.skipRound(true) }, t("islandFocusSkipStrict")),
						h("button", { type: "button", className: "lg-island-btn", "data-strict-exit": "true", onClick: exitStrict }, t("islandFocusExitStrict"))
					),
					h("p", { className: "lg-island-strict-foot" }, t("islandFocusStrictFoot"))
				)
			);
		}

		function makeIslandOverlay(deps) {
			return function IslandOverlay(props) {
				const { useSessions, useSessionStatus, useWorkspaces } = props;
				const settings = deps.useSettings();
				const material = islandMaterialConfig(settings);
				const layout = islandLayoutConfig(settings);
				const lang = deps.useLang();
				const t = deps.makeTranslate(lang);
				const enabled = settings.island === true;
				// Re-render when the approval detail bridge publishes a resolved call.
				useSyncExternalStore(islandApprovalDetailStore.subscribe, islandApprovalDetailStore.getVersion, islandApprovalDetailStore.getVersion);
				const sessionList = typeof useSessions === "function" ? useSessions((state) => state) : null;
				const statusMap = typeof useSessionStatus === "function" ? useSessionStatus((state) => state) : null;
				const workspaceList = typeof useWorkspaces === "function" ? useWorkspaces((state) => state) : null;
				const focusState = useIslandFocus(
					enabled
						? settings
						: { ...settings, islandFocus: { ...(settings.islandFocus || {}), enabled: false } }
				);
				// Keep the clock alive for a strict overlay that outlives the module switch.
				const now = useIslandNow(enabled || focusState.strict);
				const [hostSnapshot, setHostSnapshot] = useState(() => deps.host.snapshot());
				const [pinned, setPinned] = useState(false);
				const [hover, setHover] = useState(false);
				const [dismissed, setDismissed] = useState(false);
				const [panelMounted, setPanelMounted] = useState(false);
				const [panelOpen, setPanelOpen] = useState(false);
				const [alert, setAlert] = useState(null);
				const seenCompletions = useRef(null);
				const jumpHandled = useRef("");
				const hoverOpenTimer = useRef(0);
				const hoverCloseTimer = useRef(0);

				useEffect(() => {
					const unsubscribe = deps.host.subscribe(() => setHostSnapshot(deps.host.snapshot()));
					setHostSnapshot(deps.host.snapshot());
					return () => unsubscribe();
				}, []);

				useEffect(() => {
					if (enabled) deps.host.start();
					else deps.host.stop();
					return () => deps.host.stop();
				}, [enabled]);

				const hostState = hostSnapshot.state;
				const staleTimeoutMs = hostState && hostState.config ? Number(hostState.config.staleTimeoutMs) || 30000 : 30000;
				const approvalTimeoutMs =
					hostState && hostState.config && Number(hostState.config.approvalTimeoutMs) > 0
						? Math.max(5000, Math.min(300000, Number(hostState.config.approvalTimeoutMs)))
						: 30000;
				const hostStale = Boolean(hostState && hostSnapshot.receivedAt && Date.now() - hostSnapshot.receivedAt > staleTimeoutMs);
				const currentSessionId = islandCurrentSessionId(sessionList);
				const currentSummary = sessionList && currentSessionId ? sessionList.byId[currentSessionId] : null;
				const activeWorkspacePath = islandWorkspacePath(workspaceList, currentSummary);
				const statusRows = islandRows({
					hostState,
					sessionList,
					statusMap,
					now,
					currentSessionId,
					activeWorkspacePath
				});
				const counts = islandCounts(statusRows);
				const primary = statusRows[0] || null;

				useEffect(() => {
					if (!hostState) return;
					const map = new Map();
					let hit = null;
					for (const row of statusRows) {
						if (!row.completedAt) continue;
						map.set(row.id, row.completedAt);
						if (
							seenCompletions.current &&
							seenCompletions.current.has(row.id) &&
							seenCompletions.current.get(row.id) !== row.completedAt &&
							now - row.completedAt < 3000
						) {
							hit = row;
						}
					}
					seenCompletions.current = map;
					if (hit) setAlert({ id: hit.id, title: hit.title, status: hit.status, at: Date.now() });
				}, [hostState && hostState.rev]);

				useEffect(() => {
					if (!alert) return undefined;
					const timer = setTimeout(() => setAlert(null), 6000);
					return () => clearTimeout(timer);
				}, [alert]);

				useEffect(() => {
					const jump = hostState && hostState.jump;
					if (!jump || !jump.id || !jump.sessionId || jumpHandled.current === jump.id) return;
					const workspace = deps.ctx && deps.ctx.get ? deps.ctx.get("uiWorkspace") : null;
					if (workspace && typeof workspace.openSession === "function") {
						try {
							workspace.openSession(jump.sessionId);
							jumpHandled.current = jump.id;
							deps.host.ackJump(jump.id);
							setPinned(true);
						} catch (error) {
							// Keep the jump pending; a later state refresh retries.
						}
					}
				}, [hostState && hostState.jump && hostState.jump.id]);

				useEffect(() => {
					if (focusState.reminding) setPinned(true);
				}, [focusState.reminding]);

				const pendingRows = statusRows.filter(
					(row) => row.pending && (row.pending.kind === "approval" || row.pending.kind === "question" || row.pending.kind === "plan-review")
				);
				// Host-only approvals have no client PendingApproval object but still
				// need to surface once; otherwise the island stays collapsed while a
				// decision is waiting. They are not answerable here, so the panel shows
				// the host card with an Open session action.
				const hostPendingRows = statusRows.filter(
					(row) => !row.pending && row.status === "awaiting_approval" && row.approval
				);
				// Auto-open only when a session transitions from no pending decision to
				// pending. Tracking per-session presence (not every pending id) keeps
				// the host/live handoff for the same approval from reopening the island
				// after the user has collapsed it.
				const autoPendingSessions = Array.from(new Set(pendingRows.concat(hostPendingRows).map((row) => row.id))).sort();
				const pendingSignal = autoPendingSessions.join("\n");
				const seenPending = useRef(null);
				useEffect(() => {
					const current = new Set(pendingSignal ? pendingSignal.split("\n") : []);
					const previous = seenPending.current;
					seenPending.current = current;
					if (!current.size) return;
					if (previous) {
						let fresh = false;
						for (const id of current) {
							if (!previous.has(id)) {
								fresh = true;
								break;
							}
						}
						if (!fresh) return;
					}
					// A new approval/question should surface itself once, but it must
					// never pin the island open: the compact capsule and +N badge stay
					// available after the user collapses it.
					setPinned(true);
					setDismissed(false);
					setPanelMounted(true);
				}, [pendingSignal]);
				const expanded = Boolean(enabled) && Boolean(pinned || (hover && !dismissed) || focusState.reminding);
				const lowFx = useIslandLowFx(enabled, expanded);
				const offline = !hostState && Boolean(hostSnapshot.error);
				const offlineMode = hostStale || offline;
				const reconnectHost = () => {
					deps.host.stop();
					deps.host.start();
				};
				const caption = alert
					? t("islandCompleted") + " · " + islandShort(alert.title, 24)
					: primary
						? islandShort(primary.title, 26) + " · " + islandStatusLabel(t, primary)
						: t("islandIdle");
				const badge = counts.awaiting > 1 ? counts.awaiting - 1 : counts.active > 1 ? counts.active - 1 : 0;
				const compact = Boolean(
					primary &&
						(primary.status === "thinking" ||
							primary.status === "tool_running" ||
							primary.status === "awaiting_approval" ||
							primary.status === "awaiting_input")
				);
				const form = alert ? "alert" : expanded ? "expanded" : compact ? "compact" : "dormant";
				// While collapsed over a live decision, the capsule must name the
				// operation itself. Otherwise the only visible copy is the tool name
				// and the user has to open the panel to learn what is being asked.
				const decisionPreview = islandCollapsedDecisionPreview(primary, expanded);
				const approvalPreview = decisionPreview && decisionPreview.kind === "approval" ? decisionPreview.text : "";
				const questionPreview = decisionPreview && decisionPreview.kind === "question" ? decisionPreview.text : "";

				const renderTopContent = () => [
					h(
						"span",
						{ className: "lg-island-live", "data-state": offline || hostStale ? "offline" : "on" },
						h(
							"span",
							{ className: "lg-island-signal", "aria-hidden": "true" },
							h("i"),
							h("i"),
							h("i")
						),
						offline || hostStale ? h("span", { className: "lg-island-offline-mark", "aria-hidden": "true" }) : null
					),
					h(
						"span",
						{ className: "lg-island-copy" },
						h("span", { className: "lg-island-eyebrow" }, alert ? t("islandCompleted") : approvalPreview ? t("islandApprovalTitle") : questionPreview ? t("islandQuestionTitle") : primary ? islandStatusLabel(t, primary) : t("islandIdle")),
						h("span", { className: "lg-island-title" }, alert ? islandShort(alert.title, 26) : approvalPreview || questionPreview || (primary ? islandShort(primary.title, 30) : t("islandIdleHint")))
					),
					badge ? h("span", { className: "lg-island-badge" }, "+" + badge) : null,
					!expanded && primary && primary.context && primary.context.used
						? h(
								"span",
								{
									className: "lg-island-token",
									title: t("islandContext") + " " + islandFormatTokens(primary.context.used) + (primary.context.window ? " / " + islandFormatTokens(primary.context.window) : ""),
									"aria-label": t("islandContext") + " " + islandFormatTokens(primary.context.used)
								},
								islandFormatTokens(primary.context.used)
							)
						: null,
					h("span", { className: "lg-island-chevron", "aria-hidden": "true" }, "⌄")
				];

				// Mount the drawer one frame before opening it so the 0fr -> 1fr
				// transition is real on the first hover. On collapse, keep it mounted
				// until the retract animation finishes, then release its hooks.
				useEffect(() => {
					let timer = 0;
					if (expanded) {
						setPanelMounted(true);
						timer = setTimeout(() => setPanelOpen(true), 20);
					} else {
						setPanelOpen(false);
						timer = setTimeout(() => setPanelMounted(false), 440);
					}
					return () => clearTimeout(timer);
				}, [expanded]);

				const clearHoverTimers = () => {
					if (hoverOpenTimer.current) {
						clearTimeout(hoverOpenTimer.current);
						hoverOpenTimer.current = 0;
					}
					if (hoverCloseTimer.current) {
						clearTimeout(hoverCloseTimer.current);
						hoverCloseTimer.current = 0;
					}
				};
				useEffect(() => () => clearHoverTimers(), []);

				const enterIsland = () => {
					clearHoverTimers();
					setDismissed(false);
					if (expanded || pinned) return;
					setPanelMounted(true);
					hoverOpenTimer.current = setTimeout(() => {
						hoverOpenTimer.current = 0;
						setHover(true);
					}, 75);
				};
				const leaveIsland = () => {
					clearHoverTimers();
					if (!hover && !pinned) return;
					hoverCloseTimer.current = setTimeout(() => {
						hoverCloseTimer.current = 0;
						setHover(false);
						setPinned(false);
						setDismissed(false);
					}, 220);
				};
				// Python-style follow-light: the pill and panel glass read these
				// two custom properties for their mouse radial (see 07-styles.js).
				// Values are root-relative; the pill sits at the root's top edge,
				// so its local frame matches closely enough for a soft glow.
				const islandGlowMove = (event) => {
					const node = event.currentTarget;
					const rect = node.getBoundingClientRect();
					node.style.setProperty("--island-mx", (event.clientX - rect.left).toFixed(1) + "px");
					node.style.setProperty("--island-my", (event.clientY - rect.top).toFixed(1) + "px");
				};
				const islandGlowReset = (event) => {
					event.currentTarget.style.setProperty("--island-mx", "-80px");
					event.currentTarget.style.setProperty("--island-my", "-80px");
				};
				const collapseIsland = () => {
					clearHoverTimers();
					setPinned(false);
					setHover(false);
					setDismissed(true);
				};

				const openSession = (id) => {
					const workspace = deps.ctx && deps.ctx.get ? deps.ctx.get("uiWorkspace") : null;
					if (workspace && typeof workspace.openSession === "function") workspace.openSession(id);
				};
				const exitStrict = () => {
					deps.setSettings({ islandFocus: { ...focusState.config, strict: false } });
				};

				if (focusState.strict) {
					return h(IslandStrictOverlay, {
						focus: focusState,
						rows: statusRows,
						t,
						now,
						actions: focusState.actions,
						exitStrict,
						lang,
						timeoutMs: approvalTimeoutMs
					});
				}
				if (!enabled) return null;
				if (offlineMode) {
					// M1: a lost host must not erase the island. Keep a small offline
					// capsule that says what happened and reconnects on click, instead
					// of returning null and leaving the user with no explanation.
					return h(
						"div",
						{
							className: "lg-island-root",
							"data-form": "dormant",
							"data-offline": "true",
							"data-position": layout.position,
							"data-anim": layout.animation,
							"data-lowfx": lowFx ? "true" : "false",
							"data-material": material.mode,
							"data-material-source": material.requestedMode,
							style: { ...material.vars, "--island-scale": String(layout.size) },
							"aria-live": "polite"
						},
						h(
							"button",
							{
								type: "button",
								className: "lg-island-pill",
								"data-form": "dormant",
								"data-status": "offline",
								title: t("islandOffline") + " · " + t("islandConnecting"),
								onClick: reconnectHost
							},
							h(
								"span",
								{ className: "lg-island-live", "data-state": "offline" },
								h("span", { className: "lg-island-offline-mark", "aria-hidden": "true" })
							),
							h(
								"span",
								{ className: "lg-island-copy" },
								h("span", { className: "lg-island-eyebrow" }, t("islandOffline")),
								h("span", { className: "lg-island-title" }, t("islandConnecting"))
							),
							h("span", { className: "lg-island-chevron", "aria-hidden": "true" }, "↻")
						)
					);
				}

				return h(
					"div",
					{
						className: "lg-island-root",
						"data-expanded": expanded ? "true" : "false",
						"data-form": form,
						"data-position": layout.position,
						"data-anim": layout.animation,
						"data-lowfx": lowFx ? "true" : "false",
						"data-material": material.mode,
						"data-material-source": material.requestedMode,
						style: { ...material.vars, "--island-scale": String(layout.size) },
						onPointerMove: islandGlowMove,
						onPointerLeave: islandGlowReset,
						onMouseEnter: enterIsland,
						onMouseLeave: leaveIsland,
						onFocusCapture: () => {
							setDismissed(false);
							if (!expanded) {
								setPanelMounted(true);
								setHover(true);
							}
						},
						onBlurCapture: (event) => {
							if (!event.currentTarget.contains(event.relatedTarget)) leaveIsland();
						}
					},
					h(
						"button",
						{
							type: "button",
							className: "lg-island-pill lg-island-compact",
							"data-form": form,
							"data-status": alert ? "completed" : primary ? primary.status : "idle",
							"aria-expanded": expanded ? "true" : "false",
							tabIndex: expanded ? -1 : 0,
							onClick: () => {
								if (expanded) {
									collapseIsland();
								} else {
									clearHoverTimers();
									setPinned(true);
									setDismissed(false);
									setPanelMounted(true);
								}
							},
							"aria-label": caption
						},
						...renderTopContent()
					),
					h(
						"button",
						{
							type: "button",
							className: "lg-island-expanded",
							"aria-expanded": expanded ? "true" : "false",
							tabIndex: expanded ? 0 : -1,
							"aria-label": caption,
							onClick: () => {
								collapseIsland();
							}
						},
						h("span", { className: "lg-island-pill lg-island-expanded-skin", "aria-hidden": "true" }),
						h("span", { className: "lg-island-expanded-content" }, ...renderTopContent())
					),
					panelMounted
						? h(
								"div",
								{
									className: "lg-island-drawer",
									"data-open": panelOpen ? "true" : "false",
									"aria-hidden": panelOpen ? "false" : "true",
									onMouseEnter: clearHoverTimers
								},
								h(
									"div",
									{ className: "lg-island-drawer-inner" },
									h(IslandPanel, {
										t,
										rows: statusRows,
										counts,
										focus: focusState,
										actions: focusState.actions,
										hostState,
										snapshot: hostSnapshot,
										now,
										onOpen: openSession,
										onCollapse: collapseIsland,
										settings,
										lang,
										approvalTimeoutMs
									})
								)
							)
						: null
				);
			};
		}

		function registerIsland(ctx, deps) {
			const host = createIslandHostClient();
			const Overlay = makeIslandOverlay({ ...deps, ctx, host });
			let disposeEntry = null;
			try {
				disposeEntry = ctx.slots.inject("shell.overlay", () =>
					ctx.slots.register({ name: "shell.overlay", id: "liquid-glass-island", order: 20 }, Overlay)
				);
			} catch (error) {
				host.stop();
				if (typeof console !== "undefined" && console.warn) console.warn("[liquid-glass] island overlay registration failed", error);
				return () => {};
			}
			let disposeApprovalDetail = null;
			try {
				// shell.overlay has no useChat; this session-scoped slot does. A single
				// slot picks the lowest-priority entry, and the shipped ApprovalCommand
				// registers at the default rank 0. Registering at the same rank fails,
				// so the probe registers below it to shadow the shipped root-only
				// lookup while still returning the same command text.
				disposeApprovalDetail = ctx.slots.inject("conversation.approval.detail", () =>
					ctx.slots.register(
						{ name: "conversation.approval.detail", id: "liquid-glass-island-approval-detail", priority: -10 },
						IslandApprovalDetailProbe
					)
				);
			} catch (error) {
				if (typeof console !== "undefined" && console.warn) console.warn("[liquid-glass] island approval detail bridge failed", error);
			}
			const dispose = () => {
				host.stop();
				try {
					if (disposeEntry) disposeEntry();
				} catch (error) {
					// Slot teardown is best-effort.
				}
				try {
					if (disposeApprovalDetail) disposeApprovalDetail();
				} catch (error) {
					// Slot teardown is best-effort.
				}
			};
			if (typeof ctx.effect === "function") {
				ctx.effect(() => dispose);
			}
			return dispose;
		}
