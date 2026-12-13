		const CSS = String.raw`
:root {
	--lg-dim: 0.08;
	--lg-mx: 50%;
	--lg-my: 30%;
	--lg-fallback: #0b0e14;
	/*
	 * Brand blue in every theme, never derived from the ink: an ink-derived
	 * caret is near-white on light glass, i.e. a caret you cannot see where
	 * you type. Mirrors the composer's own business-primary token.
	 */
	--lg-caret: var(--dsw-alias-state-business-primary, #4d6bfe);
}

/*
 * Code text does NOT follow the ink. The ink describes what the glass sits
 * on; a code block is painted with its own opaque markdown token (see the
 * codePlate values in 03-settings.js), so the text on it needs its own grey
 * that flips with the ink instead of with the theme. Without this, light ink
 * on a light code plate is white on white.
 */
:root {
	--lg-code-fg: #4a5261;
}

html[data-lg-ink="light"] {
	--lg-code-fg: #d8dfe8;
}

pre,
pre code,
code,
kbd,
samp {
	color: var(--lg-code-fg) !important;
}

html[data-lg-enabled="on"],
html[data-lg-enabled="on"] body {
	background: transparent !important;
}

/* Startup scrim: a flat themed base behind the app until the shader's first
   frame arrives. The shader canvas covers it completely once running; when the
   fifth protection layer trips, this same layer becomes the static translucent
   fallback (see [data-lg-webgl="static"] below), so a dead GPU can never show a
   black pane. */
html[data-lg-enabled="on"] body::before {
	content: "";
	position: fixed;
	inset: 0;
	z-index: -2;
	pointer-events: none;
	background-color: var(--lg-fallback);
	opacity: calc(1 - var(--lg-dim));
	transition: opacity 240ms ease;
}

/* Static fallback: half-transparent scrim over the desktop, no wallpaper image,
   no shader, no backdrop-filter. Text keeps its themed ink and stays legible. */
html[data-lg-enabled="on"][data-lg-webgl="static"] body::before {
	opacity: 0.62;
}

/* Soft moving sheen + depth over the wallpaper. */
html[data-lg-enabled="on"] body::after {
	content: "";
	position: fixed;
	inset: 0;
	z-index: -1;
	pointer-events: none;
	background:
		radial-gradient(140% 90% at 78% -20%, rgba(255, 255, 255, 0.16), transparent 58%),
		radial-gradient(120% 70% at 12% 110%, rgba(255, 255, 255, 0.07), transparent 55%),
		linear-gradient(160deg, rgba(255, 255, 255, 0.05), transparent 42%, rgba(0, 0, 0, 0.12));
}

html[data-lg-enabled="on"][data-lg-mode="light"] body::after {
	background:
		radial-gradient(140% 90% at 78% -20%, rgba(255, 255, 255, 0.3), transparent 60%),
		radial-gradient(120% 70% at 12% 110%, rgba(255, 255, 255, 0.18), transparent 55%),
		linear-gradient(160deg, rgba(255, 255, 255, 0.12), transparent 45%, rgba(12, 16, 24, 0.04));
}

/* Gate: an application window really sits behind DSH, so nothing may show
   through. Hide every glass layer and let the shipped opaque theme win. */
html[data-lg-suppressed="on"] body::before,
html[data-lg-suppressed="on"] body::after,
html[data-lg-suppressed="on"] canvas[data-liquid-glass],
html[data-lg-suppressed="on"] #root::after,
html[data-lg-suppressed="on"] .lg-light {
	display: none !important;
}

html[data-lg-suppressed="on"] #root {
	background: transparent !important;
	-webkit-backdrop-filter: none !important;
	backdrop-filter: none !important;
}

/* Web wallpaper mode. The frame is an opaque-origin iframe, so no shader can
   sample it: here the frame *is* the backdrop and the compositor has to do the
   glass. This is the only mode where #root carries a backdrop-filter. */
html[data-lg-web="on"] .lg-web-frame {
	position: fixed;
	inset: 0;
	width: 100%;
	height: 100%;
	z-index: -3;
	border: 0;
	background: transparent;
	pointer-events: none;
}

/* The scrim would paint straight over the frame (it sits at z-index -2 and is
   almost opaque). The sheen stays: it is what keeps the pane looking like
   glass rather than a screenshot. */
html[data-lg-web="on"] body::before {
	display: none !important;
}

html[data-lg-web="on"] canvas[data-liquid-glass],
html[data-lg-module="elysia"] canvas[data-liquid-glass] {
	opacity: 0 !important;
	pointer-events: none !important;
}

html[data-lg-web="on"][data-lg-enabled="on"] #root {
	-webkit-backdrop-filter: blur(18px) saturate(1.2);
	backdrop-filter: blur(18px) saturate(1.2);
}

/* "Raw wallpaper": the glass look is switched off, so the picture must be the
   wallpaper's own pixels — no sheen, no pointer halo, no edge bevel. */
html[data-lg-weglass="off"] body::after,
html[data-lg-weglass="off"] .lg-light,
html[data-lg-weglass="off"] #root::after {
	display: none !important;
}

/* The glass pane. Every GPU backend blurs the wallpaper in its own shader
   prepass, so the compositor must never run a second backdrop blur over the
   canvas. The static fallback deliberately has none either: it is a flat
   translucent scrim, which is exactly what "no GPU" can guarantee. */
html[data-lg-enabled="on"][data-lg-webgl="on"] #root,
html[data-lg-enabled="on"][data-lg-webgl="gpu"] #root,
html[data-lg-enabled="on"][data-lg-webgl="static"] #root,
html[data-lg-enabled="on"][data-lg-webgl="off"] #root {
	background: transparent !important;
	-webkit-backdrop-filter: none !important;
	backdrop-filter: none !important;
}

/* DSH's composer card ships as an opaque white slab (rgb(255,255,255)), which
   breaks the glass pane. It carries the stable data-composer-card attribute, so
   the frosted treatment below targets it directly (no CSS-module hash games). */

/* Edge bevel: reads as a thick pane with an inner lens ring. */
html[data-lg-enabled="on"] #root::after {
	content: "";
	position: fixed;
	inset: 0;
	z-index: 2147483000;
	pointer-events: none;
	border-radius: 16px;
	background:
		radial-gradient(520px 420px at var(--lg-mx) var(--lg-my), rgba(255, 255, 255, 0.12), transparent 62%),
		linear-gradient(180deg, rgba(255, 255, 255, 0.1), transparent 12%, transparent 88%, rgba(0, 0, 0, 0.08));
	box-shadow:
		inset 0 0 0 1px rgba(255, 255, 255, 0.18),
		inset 0 1px 0 rgba(255, 255, 255, 0.5),
		inset 0 -1px 0 rgba(0, 0, 0, 0.22),
		inset 0 32px 48px -40px rgba(255, 255, 255, 0.28),
		inset 0 -48px 72px -56px rgba(0, 0, 0, 0.28);
}

/* Wallpaper module: the wallpaper is the subject. Every decorative light layer
   (the moving sheen, the pointer halo, the sweeping beam and the soft lens ring)
   reads as a grey film over the picture, so they step aside and only the crisp
   pane outline survives. */
html[data-lg-module="wallpaper"] body::after,
html[data-lg-module="wallpaper"] .lg-light {
	display: none !important;
}

html[data-lg-module="wallpaper"] #root::after {
	background: none;
	box-shadow:
		inset 0 0 0 1px rgba(255, 255, 255, 0.14),
		inset 0 1px 0 rgba(255, 255, 255, 0.22);
}

/* Pointer-tracked highlight + a slow light sweep, above the whole app. */
.lg-light {
	position: fixed;
	inset: 0;
	z-index: 3;
	pointer-events: none;
	overflow: hidden;
	border-radius: 16px;
}

.lg-light::before {
	content: "";
	position: absolute;
	inset: 0;
	background: radial-gradient(
		420px 340px at var(--lg-mx) var(--lg-my),
		rgba(255, 255, 255, 0.2),
		rgba(255, 255, 255, 0.06) 38%,
		transparent 68%
	);
	mix-blend-mode: screen;
	opacity: 0.55;
	transition: opacity 0.4s ease;
}

.lg-light::after {
	content: "";
	position: absolute;
	inset: -30% -10%;
	background: linear-gradient(
		115deg,
		transparent 32%,
		rgba(255, 255, 255, 0.14) 46%,
		rgba(255, 255, 255, 0.03) 52%,
		transparent 64%
	);
	mix-blend-mode: overlay;
	animation: lg-sweep 16s ease-in-out infinite;
}

@keyframes lg-sweep {
	0% { transform: translate3d(-26%, -4%, 0) rotate(-2deg); }
	50% { transform: translate3d(26%, 4%, 0) rotate(2deg); }
	100% { transform: translate3d(-26%, -4%, 0) rotate(-2deg); }
}

@media (prefers-reduced-motion: reduce) {
	.lg-light::after { animation: none; }
}

@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
	html[data-lg-enabled="on"] #root {
		background: color-mix(in srgb, var(--lg-fallback) 88%, transparent) !important;
	}
}

/* ---- native message composer: frosted glass ---- */
/*
 * The conversation's input card is the one native surface the user stares at
 * all day, so it gets the same treatment as the settings cards: a translucent
 * wash of the overlay token plus a real backdrop blur, a hairline ring and a
 * top-edge highlight.  The wallpaper and the transcript behind it stay visible
 * (frosted), instead of the opaque input slab DSH ships by default.
 */
div[data-composer-card] {
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 64%, transparent);
	-webkit-backdrop-filter: blur(30px) saturate(1.34);
	backdrop-filter: blur(30px) saturate(1.34);
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.3),
		inset 0 0 0 0.5px color-mix(in srgb, var(--dsw-alias-border-l2) 80%, transparent),
		0 12px 32px rgba(8, 12, 20, 0.12);
}

html[data-lg-mode="dark"] div[data-composer-card] {
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.08),
		inset 0 0 0 0.5px color-mix(in srgb, var(--dsw-alias-border-l2) 80%, transparent),
		0 14px 36px rgba(0, 0, 0, 0.42);
}

/*
 * No sidebar frost. The pane used to blur its backdrop and carry a milky
 * floor of its own (--lg-sidebar-fill). Both are gone: a frosted pane hides
 * the wallpaper it is supposed to sit on, and the fill also fogged the
 * whole window while the shell shared the token. The sidebar now paints
 * only the app's own bare-glass fill, and the wallpaper stays sharp behind
 * the nav labels.
 */

/*
 * The insertion caret is the one thing the frosted composer still breaks.
 * DSH paints no caret-color, so it stays currentColor, and the ink the
 * token layer picks is already inverted against the wallpaper (05-ink.js
 * decides "dark" or "light" ink from the sampled luminance).  Reusing that
 * same token alone would paint the caret IN the ink colour, which is exactly
 * where it hides; the caret reads data-lg-ink instead and lands on the far
 * side of the ink, while the ring below keeps the ink tint.
 * caret-color is the only caret property CSS exposes, so the width stays
 * 1px and the rest of the contrast comes from the sheet -- :focus-within
 * lifts the ring and the top highlight while you type.
 */
div[data-composer-card] textarea,
div[data-composer-card] [contenteditable]:not([contenteditable="false"]) {
	caret-color: var(--lg-caret);
}

div[data-composer-card]:focus-within {
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.55),
		inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary) 45%, transparent),
		0 12px 32px rgba(8, 12, 20, 0.16);
}

html[data-lg-mode="dark"] div[data-composer-card]:focus-within {
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.14),
		inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-primary) 45%, transparent),
		0 14px 36px rgba(0, 0, 0, 0.46);
}

div[data-composer-card] textarea::selection,
div[data-composer-card] [contenteditable]:not([contenteditable="false"])::selection {
	background: color-mix(in srgb, var(--dsw-alias-label-primary) 24%, transparent);
	color: var(--dsw-alias-label-primary);
}

html[data-lg-mode="dark"] div[data-composer-card] textarea::selection,
html[data-lg-mode="dark"] div[data-composer-card] [contenteditable]:not([contenteditable="false"])::selection {
	background: color-mix(in srgb, var(--dsw-alias-label-primary) 32%, transparent);
}

/*
 * The "edited N files" turn summary is another floating surface on the
 * transcript, so it gets the same frosted treatment as the composer instead of
 * DSH's filled header slab.  The data-changed-files attribute on the card root
 * (ChangedFiles.tsx) is stable; the module class names are hashed.  The
 * header/list inherit --changes-fill / --changes-hover, so overriding the
 * tokens is enough to keep hover and focus states readable.
 */
div[data-changed-files] {
	--changes-fill: color-mix(in srgb, var(--dsw-alias-bg-overlay) 78%, transparent);
	--changes-hover: color-mix(in srgb, var(--dsw-alias-bg-overlay) 92%, transparent);
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 76%, transparent);
	border-color: color-mix(in srgb, var(--dsw-alias-border-l2) 80%, transparent);
	-webkit-backdrop-filter: blur(26px) saturate(1.28);
	backdrop-filter: blur(26px) saturate(1.28);
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.3),
		0 12px 32px rgba(8, 12, 20, 0.12);
}

html[data-lg-mode="dark"] div[data-changed-files] {
	--changes-fill: color-mix(in srgb, var(--dsw-alias-bg-overlay) 72%, transparent);
	--changes-hover: color-mix(in srgb, var(--dsw-alias-bg-overlay) 86%, transparent);
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 70%, transparent);
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.08),
		0 14px 36px rgba(0, 0, 0, 0.42);
}

/*
 * DSH's native settings sheet is the last filled slab in the UI: SettingsRoot
 * paints its 800x800 panel with --dsw-alias-bg-layer-2 and no backdrop blur, so
 * it hides the wallpaper behind a milky card.  The panel root carries the
 * stable data-shortcut-modal="settings" attribute (SettingsRoot.tsx); the
 * module class names next to it are hashed.  Same recipe as the composer and
 * the edited-files card: a translucent wash, a real blur, a hairline ring and
 * a top-edge highlight, so the sheet reads as frosted glass without dimming
 * the section text.
 */
div[data-shortcut-modal="settings"] {
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 78%, transparent);
	-webkit-backdrop-filter: blur(28px) saturate(1.3);
	backdrop-filter: blur(28px) saturate(1.3);
	box-shadow:
		var(--dsw-elevation-prominent),
		inset 0 1px 0 rgba(255, 255, 255, 0.3),
		inset 0 0 0 0.5px color-mix(in srgb, var(--dsw-alias-border-l2) 75%, transparent);
}

html[data-lg-mode="dark"] div[data-shortcut-modal="settings"] {
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 72%, transparent);
	box-shadow:
		var(--dsw-elevation-prominent),
		inset 0 1px 0 rgba(255, 255, 255, 0.07),
		inset 0 0 0 0.5px color-mix(in srgb, var(--dsw-alias-border-l2) 75%, transparent);
}

/* ---- main panel page (native plugin-page chrome) ---- */
/*
 * DSH 不给插件页面套全局 box-sizing reset：页头/页身用 width:100% 铺满主区域，
 * 左右只留 padding(clamp 24~48px)。默认 content-box 下外框会比 100% 多出两倍
 * 内边距（≈96px），整列就溢出到窗口右缘之外——非最大化时右上角「已同步」
 * 开关正是被窗口边框切掉的那一截。改成 border-box 后宽度才与主区域一致。
 *
 * 这里刻意不再设 max-width:960px：那个窄栏在宽窗上左右各空出几百像素。
 * 现在页头与卡片铺满整个主区域；壁纸页由 .lg-ws 自己切成书架 + 详情两栏，
 * 不再由 .lg-branch-body 做通用网格。
 */
.lg-page,
.lg-page-head,
.lg-page-body {
	box-sizing: border-box;
}

/*
 * The page itself is bare glass: the wallpaper, the liquid shader and the
 * frosted app backdrop must all stay visible through this column.  No sheet is
 * painted over the workspace and no glyph carries a halo; legibility comes
 * from sampling the surface under each region and flipping that region's ink.
 */
.lg-page {
	display: flex;
	flex-direction: column;
	flex: 1;
	width: 100%;
	height: 100%;
	min-height: 0;
	background: transparent;
	color: var(--dsw-alias-label-primary);
	/* Secondary ink is the faintest text on this page; lift it toward primary so
	   the copy survives a busy wallpaper.  Local ink overrides this per region. */
	--dsw-alias-label-secondary: color-mix(in srgb, var(--dsw-alias-label-primary) 94%, transparent);
}

/*
 * Region ink. 05-ink.js samples the wallpaper under a block, composites the
 * block's own translucent fill over it, and stamps dark/light here.  The tokens
 * cascade, so labels, values and hints inside that one block flip together while
 * a neighbouring block over the opposite half of the wallpaper keeps its own
 * pair.  Deliberately no text-shadow: a halo on a bright picture is exactly the
 * white fog this replaces.
 */
[data-lg-ink-local="dark"] {
	--dsw-alias-label-primary: #0c0e14;
	--dsw-alias-label-secondary: rgba(12, 14, 20, 0.8);
	--dsw-alias-label-tertiary: rgba(12, 14, 20, 0.66);
	--dsw-alias-label-quaternary: rgba(12, 14, 20, 0.55);
	--dsw-alias-label-caption: rgba(12, 14, 20, 0.72);
	--dsw-alias-label-dimmed: rgba(12, 14, 20, 0.42);
	--dsw-alias-label-primary-dimmed: rgba(12, 14, 20, 0.6);
	--dsw-alias-menu-icon: rgba(12, 14, 20, 0.75);
}

[data-lg-ink-local="light"] {
	--dsw-alias-label-primary: #f6f8fc;
	--dsw-alias-label-secondary: rgba(246, 248, 252, 0.84);
	--dsw-alias-label-tertiary: rgba(246, 248, 252, 0.7);
	--dsw-alias-label-quaternary: rgba(246, 248, 252, 0.58);
	--dsw-alias-label-caption: rgba(246, 248, 252, 0.74);
	--dsw-alias-label-dimmed: rgba(246, 248, 252, 0.44);
	--dsw-alias-label-primary-dimmed: rgba(246, 248, 252, 0.62);
	--dsw-alias-menu-icon: rgba(246, 248, 252, 0.78);
}

.lg-page-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 24px;
	width: 100%;
	padding: 28px clamp(24px, 4vw, 48px) 20px;
}

.lg-page-heading {
	min-width: 0;
}

.lg-page-title {
	margin: 0;
	font-size: 20px;
	line-height: 28px;
	font-weight: 500;
	letter-spacing: -0.01em;
}

.lg-page-intro {
	margin: 6px 0 0;
	font-size: 13px;
	line-height: 20px;
	color: var(--dsw-alias-label-secondary);
}

.lg-page-actions {
	display: flex;
	align-items: center;
	gap: 12px;
	flex: none;
	padding-top: 4px;
}

.lg-status-pill {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	font-size: 12px;
	line-height: 18px;
	color: var(--dsw-alias-label-secondary);
	white-space: nowrap;
}

.lg-status-pill .lg-dot {
	margin-top: 0;
}

.lg-page-body {
	display: flex;
	flex: 1;
	flex-direction: column;
	min-height: 0;
	width: 100%;
	padding: 0 clamp(24px, 4vw, 48px) 48px;
	overflow-y: auto;
	overscroll-behavior: contain;
}

/* The page body's fixed chrome (tabs, hint, other tabs' cards) keeps its
   natural height; the wallpaper workspace is the one panel that grows into
   the rest of the viewport instead of being pinned to a guessed pixel height. */
.lg-page-body > * {
	flex-shrink: 0;
}

/*
 * Wallpaper workspace — one bounded surface, two independently scrolling
 * columns. On this tab the page body stops scrolling, the branch body takes the
 * rest of the viewport and the card fills that: the library scrolls inside its
 * own column, the selected wallpaper's pane stays exactly where it is, and the
 * card's border, radius and bottom padding form the edge the grid used to run
 * past. The active tab is stamped on the page body as data-tab, so these rules
 * never depend on :has(). Below 1101px the columns fold into one and the page scrolls
 * again (see the media query at the end of the wallpaper block).
 */
.lg-page-body[data-tab="wallpaper"] {
	overflow: hidden;
}

.lg-page-body[data-tab="wallpaper"] > .lg-branch-body {
	display: flex;
	flex: 1 1 auto;
	flex-direction: column;
	min-height: 0;
}

.lg-page-body[data-tab="wallpaper"] > .lg-branch-body > .lg-ws {
	flex: 1 1 auto;
	min-height: 0;
}

/*
 * One floating glass card per group: a faint wash of the theme's own layer-2
 * token plus a backdrop blur.  The card, not the page, is what keeps labels
 * legible over a busy wallpaper; the gaps between cards stay fully transparent
 * so the liquid background reads through.
 */
.lg-group {
	display: flex;
	flex-direction: column;
	gap: 0;
	margin: 0 0 24px;
	padding: 6px 18px;
	border: 0.5px solid var(--dsw-alias-border-l1);
	border-radius: 14px;
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 86%, transparent);
	-webkit-backdrop-filter: blur(24px) saturate(1.18);
	backdrop-filter: blur(24px) saturate(1.18);
	box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
}

.lg-group:last-child {
	margin-bottom: 0;
}

/*
 * elysia395's own panel is a whole settings surface with its own card head,
 * tabs and controls. It sits inside one frosted group so its labels stay
 * readable on any wallpaper; we only give it the full width and a little
 * breathing room, never a second opaque board.
 */
.lg-elysia-embed {
	padding: 6px 14px 14px;
}

.lg-elysia-embed > .we-picker {
	width: 100%;
}

.lg-elysia-wait {
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 18px 0;
}

.lg-elysia-wait .lg-group-hint {
	margin: 0;
}

.lg-group-title {
	margin: 0 0 6px;
	font-size: 14px;
	line-height: 22px;
	font-weight: 500;
	color: var(--dsw-alias-label-primary);
}

.lg-group-hint {
	margin: 10px 0 0;
	font-size: 12px;
	line-height: 18px;
	color: var(--dsw-alias-label-secondary);
}

.lg-group-hint[data-warn="on"] {
	color: var(--dsw-alias-state-warn-primary);
}

.lg-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 24px;
	padding: 16px 0;
	border-bottom: 0.5px solid var(--dsw-alias-border-l2);
}

.lg-group > .lg-row:last-child,
.lg-group > .lg-field:last-child {
	border-bottom-color: transparent;
}

.lg-label {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.lg-label > span:first-child {
	font-size: 14px;
	line-height: 20px;
}

.lg-hint {
	font-size: 12px;
	line-height: 18px;
	color: var(--dsw-alias-label-secondary);
}

.lg-hint[data-warn="on"] {
	color: var(--dsw-alias-state-warn-primary);
}

.lg-badge {
	display: inline-flex;
	align-items: center;
	flex: none;
	height: 18px;
	padding: 0 6px;
	border: 0.5px solid var(--dsw-alias-border-l2);
	border-radius: 4px;
	background: var(--dsw-alias-bg-layer-2);
	color: var(--dsw-alias-label-primary);
	font-size: 10px;
	font-weight: 500;
	line-height: 16px;
	letter-spacing: 0.02em;
	white-space: nowrap;
}

.lg-select {
	height: 34px;
	min-width: 148px;
	max-width: 240px;
	padding: 0 10px;
	border: 0.5px solid color-mix(in srgb, var(--dsw-alias-border-l2) 78%, transparent);
	border-radius: 8px;
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 56%, transparent);
	-webkit-backdrop-filter: blur(18px) saturate(1.22);
	backdrop-filter: blur(18px) saturate(1.22);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18);
	color: var(--dsw-alias-label-primary);
	font-size: 13px;
	line-height: 20px;
	cursor: pointer;
}

.lg-select:hover {
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 72%, transparent);
}

.lg-select:disabled {
	opacity: 0.45;
	cursor: not-allowed;
}

.lg-select:disabled:hover {
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 56%, transparent);
}

.lg-select:focus-visible {
	outline: 2px solid var(--dsw-alias-brand-primary);
	outline-offset: 2px;
}

/* A native <select> popup is painted by the platform, not by the sheet: it
 * keeps the select's own text colour and pairs it with a light list, so white
 * theme text landed white-on-white. Pin both ends of the list to the ink we
 * actually chose, and the popup stays readable on any wallpaper. */
html[data-lg-ink="dark"] select option {
	background-color: #ffffff;
	color: #0c0e14;
}

html[data-lg-ink="light"] select option {
	background-color: #1b1e26;
	color: #f6f8fc;
}

.lg-switch {
	position: relative;
	flex: none;
	width: 36px;
	height: 20px;
	padding: 0;
	border: 0;
	border-radius: 999px;
	background: var(--dsw-alias-bg-layer-3);
	cursor: pointer;
	transition: background-color 0.18s ease;
}

.lg-switch:hover {
	background: var(--dsw-alias-interactive-bg-hover);
}

.lg-switch[data-on="true"] {
	background: var(--dsw-alias-brand-primary);
}

.lg-switch[data-on="true"]:hover {
	filter: brightness(1.05);
}

.lg-switch i {
	position: absolute;
	top: 2px;
	left: 2px;
	width: 16px;
	height: 16px;
	border-radius: 50%;
	background: #fff;
	box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
	transition: transform 0.18s ease;
}

.lg-switch[data-on="true"] i {
	transform: translateX(16px);
}

.lg-switch:focus-visible {
	outline: 0;
	box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, transparent);
}

.lg-switch:disabled {
	opacity: 0.5;
	cursor: default;
}

.lg-field {
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 16px 0;
	border-bottom: 0.5px solid var(--dsw-alias-border-l2);
}

.lg-field-head {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 16px;
	min-width: 0;
	font-size: 14px;
	line-height: 20px;
}

.lg-field-head span {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-field-head b {
	flex: none;
	font-size: 12px;
	font-weight: 500;
	font-variant-numeric: tabular-nums;
	color: var(--dsw-alias-label-secondary);
}

/*
 * Apple-style damped glass slider. The track is a 4px hairline of the theme's
 * own secondary ink at 20%; the travelled part is a barely-there brand wash,
 * painted by a JS-fed custom property so every value change animates the fill
 * without re-rendering anything but the input.
 */
.lg-range {
	--lg-fill: 0%;
	--lg-track: color-mix(in srgb, var(--dsw-alias-label-secondary) 20%, transparent);
	--lg-fill-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent);
	width: 100%;
	height: 20px;
	margin: 0;
	padding: 0;
	appearance: none;
	-webkit-appearance: none;
	background: transparent;
	cursor: pointer;
}

.lg-range::-webkit-slider-runnable-track {
	height: 4px;
	border-radius: 999px;
	background: linear-gradient(
		to right,
		var(--lg-fill-color) 0,
		var(--lg-fill-color) var(--lg-fill),
		var(--lg-track) var(--lg-fill),
		var(--lg-track) 100%
	);
}

.lg-range::-webkit-slider-thumb {
	appearance: none;
	-webkit-appearance: none;
	width: 16px;
	height: 16px;
	margin-top: -6px;
	border: 0;
	border-radius: 50%;
	background: #fff;
	box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15), 0 1px 2px rgba(0, 0, 0, 0.1);
	transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.16s ease;
	will-change: transform;
}

.lg-range:hover::-webkit-slider-thumb {
	transform: scale(1.15);
	box-shadow: 0 3px 8px rgba(0, 0, 0, 0.18), 0 1px 3px rgba(0, 0, 0, 0.12);
}

.lg-range:active::-webkit-slider-thumb {
	transform: scale(0.95);
	box-shadow: 0 1px 3px rgba(0, 0, 0, 0.14);
}

.lg-range::-moz-range-track {
	height: 4px;
	border-radius: 999px;
	background: var(--lg-track);
}

.lg-range::-moz-range-progress {
	height: 4px;
	border-radius: 999px;
	background: var(--lg-fill-color);
}

.lg-range::-moz-range-thumb {
	width: 16px;
	height: 16px;
	border: 0;
	border-radius: 50%;
	background: #fff;
	box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15), 0 1px 2px rgba(0, 0, 0, 0.1);
	transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1);
}

.lg-range:hover::-moz-range-thumb {
	transform: scale(1.15);
}

.lg-range:active::-moz-range-thumb {
	transform: scale(0.95);
}

.lg-range:focus-visible {
	outline: 2px solid var(--dsw-alias-brand-primary);
	outline-offset: 4px;
	border-radius: 999px;
}

.lg-status {
	display: flex;
	align-items: flex-start;
	gap: 10px;
	padding: 16px 0;
	border-bottom: 0.5px solid var(--dsw-alias-border-l2);
	font-size: 12px;
	line-height: 18px;
	color: var(--dsw-alias-label-secondary);
}

.lg-status b {
	font-weight: 500;
	color: var(--dsw-alias-label-primary);
}

.lg-dot {
	flex: none;
	width: 8px;
	height: 8px;
	margin-top: 5px;
	border-radius: 50%;
	background: var(--dsw-alias-state-idle-primary);
}

.lg-dot[data-state="ready"] {
	background: var(--dsw-alias-state-success-primary);
}

.lg-dot[data-state="error"],
.lg-dot[data-state="missing"] {
	background: var(--dsw-alias-state-error-primary);
}

.lg-facts {
	display: flex;
	flex-direction: column;
	margin: 8px 0 0;
	padding: 0;
}

.lg-fact {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 24px;
	min-height: 44px;
	padding: 8px 0;
	margin: 0;
	border-bottom: 0.5px solid var(--dsw-alias-border-l2);
}

.lg-fact:last-child {
	border-bottom: 0;
}

.lg-fact dt {
	margin: 0;
	font-size: 13px;
	line-height: 20px;
	color: var(--dsw-alias-label-secondary);
}

.lg-elysia .lg-fact dd {
	max-width: 68%;
}

.lg-fact dd {
	margin: 0;
	font-size: 13px;
	line-height: 20px;
	font-variant-numeric: tabular-nums;
	text-align: right;
	overflow-wrap: anywhere;
	color: var(--dsw-alias-label-primary);
}

/* Read-only elysia395 values: plain rows on the existing glass card. No extra
   panel or plate — the user allows frosted glass only, nothing that reads as a
   board laid over the wallpaper. */
.lg-elysia {
	margin-top: 4px;
}

.lg-elysia-read {
	margin-top: 8px;
}

.lg-elysia-groups {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
	gap: 4px 40px;
	margin-top: 8px;
}

.lg-elysia-group {
	min-width: 0;
}

.lg-elysia-group-title {
	margin: 14px 0 2px;
	font-size: 12px;
	line-height: 18px;
	font-weight: 600;
	letter-spacing: 0.04em;
	color: var(--dsw-alias-label-secondary);
}

.lg-elysia-rows {
	display: flex;
	flex-direction: column;
}

.lg-elysia-row {
	justify-content: space-between;
	gap: 16px;
	min-height: 32px;
	padding: 6px 0;
	border-bottom: 0.5px solid var(--dsw-alias-border-l2);
}

.lg-elysia-row:last-child {
	border-bottom: 0;
}

.lg-elysia-key {
	min-width: 0;
	font-size: 13px;
	line-height: 20px;
	color: var(--dsw-alias-label-secondary);
}

.lg-elysia-val {
	display: inline-flex;
	align-items: center;
	justify-content: flex-end;
	gap: 6px;
	min-width: 0;
	font-size: 13px;
	line-height: 20px;
	font-variant-numeric: tabular-nums;
	text-align: right;
	overflow-wrap: anywhere;
	color: var(--dsw-alias-label-primary);
}

.lg-elysia-swatch {
	display: inline-flex;
	flex: none;
	gap: 3px;
}

.lg-elysia-swatch i {
	width: 12px;
	height: 12px;
	border-radius: 50%;
	box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l3);
}

.lg-actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 10px;
	padding-top: 16px;
}

.lg-button {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	height: 34px;
	padding: 0 14px;
	border: 0.5px solid var(--dsw-alias-border-l4);
	border-radius: 8px;
	background: var(--dsw-alias-bg-layer-3);
	color: var(--dsw-alias-label-primary);
	font-size: 13px;
	line-height: 20px;
	text-decoration: none;
	cursor: pointer;
}

.lg-button[disabled] {
	opacity: 0.55;
	cursor: default;
}

.lg-button:hover {
	background: var(--dsw-alias-interactive-bg-hover);
}

.lg-button:active {
	background: var(--dsw-alias-interactive-bg-active);
}

.lg-button:focus-visible {
	outline: 2px solid var(--dsw-alias-brand-primary);
	outline-offset: 2px;
}

@media (max-width: 720px) {
	.lg-page-head {
		flex-direction: column;
		gap: 12px;
	}

	.lg-page-actions {
		width: 100%;
		justify-content: space-between;
		padding-top: 0;
	}
}

.lg-warn {
	position: fixed;
	left: 50%;
	bottom: 22px;
	z-index: 2147483000;
	display: flex;
	align-items: center;
	gap: 10px;
	max-width: min(720px, calc(100vw - 40px));
	padding: 10px 14px;
	border: 1px solid var(--dsw-alias-state-warn-primary);
	border-radius: 12px;
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 82%, #000 18%);
	color: var(--dsw-alias-label-primary);
	font-size: 12.5px;
	line-height: 1.45;
	box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
	transform: translateX(-50%);
	pointer-events: auto;
	backdrop-filter: blur(10px);
}

.lg-warn[data-degrade="off"] {
	border-color: var(--dsw-alias-state-error-primary);
}

.lg-warn-text {
	flex: 1;
}

/* ---- Wallpaper Engine centre / file browser ---------------------------- */

.lg-we-status {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 10px;
	padding: 12px 0 0;
	font-size: 13px;
	line-height: 20px;
	color: var(--dsw-alias-label-primary);
}

.lg-we-tools {
	display: flex;
	flex-direction: column;
	gap: 10px;
	margin-top: 12px;
}

.lg-input {
	height: 34px;
	padding: 0 10px;
	border: 0.5px solid color-mix(in srgb, var(--dsw-alias-border-l2) 78%, transparent);
	border-radius: 8px;
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 56%, transparent);
	-webkit-backdrop-filter: blur(18px) saturate(1.22);
	backdrop-filter: blur(18px) saturate(1.22);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18);
	color: var(--dsw-alias-label-primary);
	font-size: 13px;
	line-height: 20px;
}

.lg-input::placeholder {
	color: var(--dsw-alias-label-tertiary);
}

.lg-input:focus-visible {
	outline: 2px solid var(--dsw-alias-brand-primary);
	outline-offset: 1px;
}

.lg-we-search {
	max-width: 340px;
}

.lg-chips {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}

.lg-chip {
	height: 26px;
	padding: 0 10px;
	border: 0.5px solid var(--dsw-alias-border-l2);
	border-radius: 999px;
	background: transparent;
	color: var(--dsw-alias-label-secondary);
	font-size: 12px;
	line-height: 24px;
	cursor: pointer;
}

.lg-chip[data-on] {
	border-color: transparent;
	background: color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent);
	color: var(--dsw-alias-label-primary);
}

.lg-chip:hover {
	color: var(--dsw-alias-label-primary);
}

.lg-we-grid {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
	gap: 12px;
	max-height: 440px;
	overflow-y: auto;
	padding: 4px 2px 8px;
	margin-top: 12px;
}

.lg-we-card {
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding: 6px;
	border: 0.5px solid var(--dsw-alias-border-l1);
	border-radius: 12px;
	background: var(--dsw-alias-bg-layer-2);
	color: var(--dsw-alias-label-primary);
	text-align: left;
	cursor: pointer;
}

.lg-we-card:hover {
	border-color: var(--dsw-alias-brand-primary);
}

.lg-we-card[data-active="on"] {
	border-color: var(--dsw-alias-brand-primary);
	box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, transparent);
}

.lg-we-gold {
	display: inline-flex;
	align-items: center;
	height: 18px;
	padding: 0 6px;
	border-radius: 6px;
	font-size: 10px;
	font-weight: 600;
	line-height: 18px;
	letter-spacing: 0.04em;
	color: #3a2a00;
	background: linear-gradient(135deg, #ffe9a8, #e8b64a 55%, #c78d1f);
	box-shadow: 0 1px 2px rgba(120, 80, 0, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.55);
	flex: none;
}

.lg-we-gold-inline {
	margin-right: 2px;
}

.lg-we-thumb {
	display: flex;
	align-items: center;
	justify-content: center;
	aspect-ratio: 16 / 10;
	border-radius: 8px;
	overflow: hidden;
	background: var(--dsw-alias-bg-layer-3);
}

.lg-we-thumb img {
	width: 100%;
	height: 100%;
	object-fit: cover;
	display: block;
}

.lg-we-fallback {
	font-size: 11px;
	letter-spacing: 0.12em;
	color: var(--dsw-alias-label-secondary);
}

.lg-we-name {
	display: -webkit-box;
	-webkit-line-clamp: 2;
	-webkit-box-orient: vertical;
	overflow: hidden;
	font-size: 12.5px;
	line-height: 17px;
}

.lg-we-meta {
	display: flex;
	align-items: center;
	gap: 6px;
	font-size: 11px;
	line-height: 16px;
	color: var(--dsw-alias-label-secondary);
}

/* Scenes run inside Wallpaper Engine, so the card carries a badge instead of
   pretending the plugin decodes the package itself. */
.lg-we-flag {
	height: 18px;
	padding: 0 6px;
	border-radius: 6px;
	background: color-mix(in srgb, #d4a017 22%, transparent);
	color: #a9770a;
	font-size: 10px;
	line-height: 18px;
	letter-spacing: 0.02em;
	white-space: nowrap;
}

html[data-lg-mode="dark"] .lg-we-flag {
	background: color-mix(in srgb, #f0c04a 26%, transparent);
	color: #f3cf7c;
}


/* The glass sliders under the wallpaper switch live in here. Off means the
   wallpaper is shown raw, so the accordion is not even rendered. */
.lg-accordion {
	border-radius: 12px;
	background: var(--dsw-alias-bg-layer-2);
	overflow: hidden;
}

.lg-accordion-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	width: 100%;
	padding: 10px 12px;
	border: 0;
	background: transparent;
	color: inherit;
	font: inherit;
	font-size: 13px;
	line-height: 20px;
	text-align: left;
	cursor: pointer;
}

.lg-accordion-head:hover {
	background: color-mix(in srgb, currentColor 6%, transparent);
}

.lg-accordion-chevron {
	display: inline-block;
	transition: transform 160ms ease;
}

.lg-accordion-chevron[data-open="on"] {
	transform: rotate(90deg);
}

.lg-accordion-body {
	padding: 2px 12px 12px;
	animation: lg-accordion-in 180ms ease;
}

@keyframes lg-accordion-in {
	from { opacity: 0; transform: translateY(-4px); }
	to { opacity: 1; transform: none; }
}

@media (prefers-reduced-motion: reduce) {
	.lg-accordion-body { animation: none; }
	.lg-accordion-chevron { transition: none; }
}

.lg-we-type {
	height: 18px;
	padding: 0 6px;
	border-radius: 6px;
	background: var(--dsw-alias-bg-layer-3);
	font-size: 10px;
	line-height: 18px;
	letter-spacing: 0.02em;
}

.lg-wp-sheet {
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding: 14px 16px;
	border-radius: 14px;
	background: var(--lg-surface, rgba(255, 255, 255, 0.05));
	border: 1px solid var(--lg-border, var(--dsw-alias-border-l2));
}

/* Section headers inside a wallpaper's own property sheet (project.json text
 * entries such as "===音频响应 / Audio Response==="). */
.lg-wp-section {
	margin: 8px 0 0;
	padding-top: 10px;
	border-top: 1px solid var(--dsw-alias-border-l2);
	font-size: 11px;
	font-weight: 600;
	letter-spacing: 0.04em;
	color: var(--dsw-alias-label-secondary, inherit);
	opacity: 0.85;
}

.lg-wp-color {
	width: 44px;
	height: 24px;
	padding: 0;
	border: 1px solid var(--dsw-alias-border-l2);
	border-radius: 6px;
	background: transparent;
	cursor: pointer;
}

.lg-wp-audio { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.lg-wp-audio .lg-status-pill { min-width: 56px; text-align: center; }

.lg-wp-saverow {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	align-items: center;
}

.lg-wp-saverow .lg-input {
	flex: 1 1 160px;
	min-width: 0;
}

.lg-textarea {
	width: 100%;
	box-sizing: border-box;
	resize: vertical;
	font: inherit;
	font-size: 12px;
	line-height: 1.5;
	padding: 8px 10px;
	border-radius: 10px;
	color: inherit;
	background: color-mix(in srgb, var(--lg-field, var(--dsw-alias-bg-overlay)) 62%, transparent);
	-webkit-backdrop-filter: blur(18px) saturate(1.2);
	backdrop-filter: blur(18px) saturate(1.2);
	border: 1px solid color-mix(in srgb, var(--lg-border, var(--dsw-alias-border-l2)) 76%, transparent);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16);
}

.lg-textarea:focus-visible {
	outline: 2px solid var(--dsw-alias-brand-primary);
	outline-offset: 1px;
}

.lg-wp-presets {
	display: flex;
	flex-direction: column;
	gap: 6px;
}

.lg-wp-preset {
	display: flex;
	gap: 8px;
	align-items: center;
}

.lg-wp-preset-name {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 12px;
}

.lg-browser {

	margin-top: 12px;
	padding: 10px;
	border: 0.5px solid var(--dsw-alias-border-l2);
	border-radius: 12px;
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 72%, transparent);
}

.lg-browser-bar {
	display: flex;
	align-items: center;
	gap: 8px;
}

.lg-browser-path {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 12px;
	color: var(--dsw-alias-label-secondary);
}

.lg-browser-list {
	display: flex;
	flex-direction: column;
	max-height: 260px;
	overflow-y: auto;
	margin-top: 8px;
}

.lg-browser-row {
	padding: 7px 10px;
	border: 0;
	border-radius: 8px;
	background: transparent;
	color: var(--dsw-alias-label-primary);
	font-size: 12.5px;
	line-height: 19px;
	text-align: left;
	cursor: pointer;
}

.lg-browser-row:hover {
	background: var(--dsw-alias-interactive-bg-hover);
}

.lg-audio-list {
	display: flex;
	flex-direction: column;
	gap: 6px;
	margin: 4px 0 8px;
}

.lg-audio-row {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 7px 10px;
	border: 0.5px solid var(--dsw-alias-border-l1);
	border-radius: 8px;
	background: var(--dsw-alias-bg-layer-1);
}

.lg-audio-name {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 12.5px;
	color: var(--dsw-alias-label-primary);
}

.lg-audio-remove {
	width: 22px;
	height: 22px;
	padding: 0;
	border: 0;
	border-radius: 6px;
	background: transparent;
	color: var(--dsw-alias-label-secondary);
	font-size: 15px;
	line-height: 22px;
	cursor: pointer;
}

.lg-audio-remove:hover {
	background: var(--dsw-alias-interactive-bg-hover);
	color: var(--dsw-alias-label-primary);
}

.lg-warn-inline {
	margin: 6px 0 0;
	font-size: 12px;
	line-height: 18px;
	color: var(--dsw-alias-state-warn-primary);
}

.lg-modes {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 10px;
	margin-top: 10px;
}

.lg-mode {
	display: flex;
	flex-direction: column;
	gap: 4px;
	padding: 12px;
	border: 0.5px solid var(--dsw-alias-border-l2);
	border-radius: 12px;
	background: var(--dsw-alias-bg-layer-1);
	color: var(--dsw-alias-label-primary);
	text-align: left;
	cursor: pointer;
}

.lg-mode[data-on] {
	border-color: var(--dsw-alias-brand-primary);
	background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, var(--dsw-alias-bg-layer-1));
}

.lg-mode strong {
	font-size: 13px;
	font-weight: 500;
	line-height: 20px;
}

.lg-mode span {
	font-size: 11.5px;
	line-height: 16px;
	color: var(--dsw-alias-label-secondary);
}

.lg-mode-panel {
	margin-top: 4px;
}

.lg-mode-panel > div > * {
	animation: lg-panel-in 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes lg-panel-in {
	from {
		opacity: 0;
		transform: translateY(-4px);
	}
	to {
		opacity: 1;
		transform: none;
	}
}

@media (prefers-reduced-motion: reduce) {
	.lg-mode-panel > div > * {
		animation: none;
	}
}

.lg-color-value {
	font-size: 12px;
	color: var(--dsw-alias-label-secondary);
	font-variant-numeric: tabular-nums;
}

.lg-swatch {
	width: 18px;
	height: 18px;
	border-radius: 6px;
	border: 0.5px solid var(--dsw-alias-border-l2);
	background: var(--dsw-alias-bg-overlay);
}

.lg-color {
	width: 46px;
	height: 30px;
	padding: 0;
	border: 0.5px solid var(--dsw-alias-border-l2);
	border-radius: 8px;
	background: transparent;
	cursor: pointer;
}

@media (max-width: 720px) {
	.lg-modes {
		grid-template-columns: 1fr;
	}

	.lg-we-grid {
		grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
	}
}

/*
 * The composer's thinking-effort label ("High") ships in DSH as
 * <span class="_9r0rkG_triggerEffort">, painted with --dsw-alias-label-caption,
 * so it reads as idle grey right beside the model name.  The user asked for
 * blue: the effort value gets a hue of its own instead.  Matching on the
 * suffixed local name keeps working when DSH rebuilds and the CSS-module hash
 * in front of the underscore changes.
 */
[class*="_triggerEffort"] {
	color: #4d6bfe !important;
}

html[data-lg-mode="dark"] [class*="_triggerEffort"] {
	color: #93a7ff !important;
}

/* ---- background module chooser ---- */
.lg-group-subtitle {
	margin: 14px 0 8px;
	font-size: 12px;
	font-weight: 500;
	letter-spacing: 0.02em;
	color: var(--dsw-alias-label-secondary);
}

.lg-branch-tabs {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	align-items: center;
	margin: 0 0 14px;
}

.lg-branch-tab {
	height: 32px;
	padding: 0 14px;
	border: 0.5px solid var(--dsw-alias-border-l2);
	border-radius: 10px;
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 70%, transparent);
	color: var(--dsw-alias-label-secondary);
	font-size: 13px;
	cursor: pointer;
}

.lg-branch-tab:hover {
	color: var(--dsw-alias-label-primary);
}

/* Island and the plugin manager are standalone tools, not members of the
   three-way background module choice.  Push them to the far side of the same
   row so the group that is mutually exclusive reads as its own cluster; no
   divider or panel is introduced. */
.lg-branch-tab.lg-tab-common {
	margin-left: auto;
}

.lg-branch-tab[data-on="on"] {
	color: var(--dsw-alias-label-primary);
	border-color: var(--dsw-alias-brand-primary);
	background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent);
}

.lg-island {
	margin-left: auto;
}

.lg-branch-body {
	display: block;
}

.lg-module-grid {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 10px;
	margin: 0 0 10px;
}

.lg-module {
	position: relative;
	display: flex;
	flex-direction: column;
	gap: 4px;
	padding: 14px 16px;
	text-align: left;
	border-radius: 12px;
	border: 0.5px solid var(--dsw-alias-border-l2);
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 55%, transparent);
	color: inherit;
	cursor: pointer;
	transition:
		border-color 0.16s ease,
		background 0.16s ease,
		transform 0.16s ease;
}

.lg-module:hover {
	border-color: var(--dsw-alias-border-l4);
}

.lg-module:active {
	transform: scale(0.99);
}

.lg-module[data-on="on"] {
	border-color: var(--dsw-alias-brand-primary);
	background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent);
}

.lg-module-name {
	font-size: 14px;
	font-weight: 500;
}

.lg-module-hint {
	font-size: 12px;
	line-height: 18px;
	color: var(--dsw-alias-label-secondary);
	padding-right: 14px;
}

.lg-module-dot {
	position: absolute;
	top: 14px;
	right: 14px;
	width: 8px;
	height: 8px;
	border-radius: 50%;
	background: var(--dsw-alias-border-l4);
}

.lg-module[data-on="on"] .lg-module-dot {
	background: var(--dsw-alias-brand-primary);
}

@media (max-width: 720px) {
	.lg-module-grid {
		grid-template-columns: 1fr;
	}
}

/* ---- Wallpaper Engine style settings panel ---- */
.lg-we-app {
	border: 0.5px solid var(--dsw-alias-border-l2);
	border-radius: 16px;
	overflow: hidden;
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 42%, transparent);
	-webkit-backdrop-filter: blur(22px) saturate(1.22);
	backdrop-filter: blur(22px) saturate(1.22);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.24), 0 14px 34px rgba(8, 12, 20, 0.1);
}

html[data-lg-mode="dark"] .lg-we-app {
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 38%, transparent);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.07), 0 16px 38px rgba(0, 0, 0, 0.4);
}

.lg-we-topbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 10px;
	padding: 10px 12px;
	border-bottom: 0.5px solid var(--dsw-alias-border-l2);
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 52%, transparent);
	-webkit-backdrop-filter: blur(18px) saturate(1.2);
	backdrop-filter: blur(18px) saturate(1.2);
}

.lg-we-tabs {
	display: flex;
	align-items: center;
	gap: 4px;
}

.lg-we-tab {
	padding: 6px 12px;
	border: 0;
	border-radius: 8px;
	background: transparent;
	color: var(--dsw-alias-label-secondary);
	font-size: 13px;
	cursor: pointer;
}

.lg-we-tab:hover:not(:disabled) {
	color: var(--dsw-alias-label-primary);
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-3) 60%, transparent);
}

.lg-we-tab[data-on="on"] {
	color: var(--dsw-alias-brand-primary);
	background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
	font-weight: 500;
}

.lg-we-tab:disabled {
	opacity: 0.42;
	cursor: default;
}

.lg-we-toolbar {
	display: flex;
	align-items: center;
	gap: 6px;
	flex: 1;
	min-width: 220px;
}

.lg-we-search {
	flex: 1;
	min-width: 120px;
	height: 30px;
}

.lg-we-toolcount {
	font-size: 12px;
	color: var(--dsw-alias-label-secondary);
	white-space: nowrap;
}

.lg-we-icon {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 28px;
	height: 28px;
	border-radius: 8px;
	border: 0.5px solid var(--dsw-alias-border-l2);
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-3) 58%, transparent);
	color: var(--dsw-alias-label-secondary);
	font-size: 12px;
	text-decoration: none;
	cursor: pointer;
}

.lg-we-icon:hover {
	color: var(--dsw-alias-label-primary);
	border-color: var(--dsw-alias-border-l4);
}

.lg-we-current {
	margin-left: auto;
	max-width: 46%;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 12px;
	color: var(--dsw-alias-label-secondary);
}

.lg-we-body {
	display: grid;
	grid-template-columns: minmax(0, 1fr) 268px;
	min-height: 320px;
}

.lg-we-left {
	padding: 12px;
	overflow-y: auto;
	max-height: 520px;
}

.lg-we-grid-lg {
	grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
	gap: 8px;
	max-height: none;
	padding: 0;
}

.lg-we-card[data-applied="on"] {
	outline: 2px solid var(--dsw-alias-brand-primary);
	outline-offset: -1px;
}

.lg-we-side {
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding: 12px;
	border-left: 0.5px solid var(--dsw-alias-border-l2);
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 48%, transparent);
	-webkit-backdrop-filter: blur(20px) saturate(1.2);
	backdrop-filter: blur(20px) saturate(1.2);
	overflow-y: auto;
	max-height: 520px;
}

.lg-we-side-empty {
	justify-content: center;
	align-items: center;
	text-align: center;
}

.lg-we-side-hero {
	display: flex;
	gap: 10px;
	align-items: center;
}

.lg-we-side-thumb {
	position: relative;
	width: 76px;
	height: 48px;
	flex: none;
	border-radius: 8px;
	overflow: hidden;
	background: var(--dsw-alias-bg-layer-3);
}

.lg-we-side-thumb img {
	width: 100%;
	height: 100%;
	object-fit: cover;
	display: block;
}

.lg-we-side-title {
	min-width: 0;
	display: flex;
	flex-direction: column;
	gap: 2px;
}

.lg-we-side-title strong {
	font-size: 13px;
	font-weight: 500;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-we-side-section {
	margin-top: 4px;
	padding-top: 8px;
	border-top: 0.5px solid var(--dsw-alias-border-l2);
}

.lg-we-side-section h3 {
	margin: 0 0 6px;
	font-size: 12px;
	font-weight: 500;
	color: var(--dsw-alias-label-secondary);
}

.lg-we-prop {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	padding: 5px 0;
}

.lg-we-prop-label {
	font-size: 12px;
	color: var(--dsw-alias-label-secondary);
	white-space: nowrap;
}

.lg-we-prop-control {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	flex: 1;
	min-width: 0;
}

.lg-we-prop-control .lg-range {
	width: 120px;
}

.lg-we-prop-control .lg-input {
	height: 26px;
	max-width: 118px;
	font-size: 12px;
}

.lg-we-prop-value {
	font-size: 12px;
	color: var(--dsw-alias-label-primary);
}

.lg-we-side-actions {
	margin-top: 6px;
}

.lg-we-footer {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 10px;
	padding: 10px 12px;
	border-top: 0.5px solid var(--dsw-alias-border-l2);
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 56%, transparent);
	-webkit-backdrop-filter: blur(18px) saturate(1.2);
	backdrop-filter: blur(18px) saturate(1.2);
}

.lg-we-footer-group {
	display: flex;
	align-items: center;
	gap: 4px;
}

.lg-we-footer-group:last-child {
	margin-left: auto;
}

.lg-we-foot {
	padding: 5px 8px;
	border: 0;
	border-radius: 7px;
	background: transparent;
	color: var(--dsw-alias-label-secondary);
	font-size: 12px;
	cursor: pointer;
}

.lg-we-foot:hover {
	color: var(--dsw-alias-label-primary);
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-3) 60%, transparent);
}

.lg-we-sep {
	width: 0.5px;
	height: 14px;
	background: var(--dsw-alias-border-l2);
	margin: 0 2px;
}

.lg-we-primary {
	color: var(--dsw-alias-on-brand, #fff);
	background: var(--dsw-alias-brand-primary);
	border-color: transparent;
}

.lg-we-primary[disabled] {
	opacity: 0.5;
	cursor: default;
}

@media (max-width: 860px) {
	.lg-we-body {
		grid-template-columns: 1fr;
	}
	.lg-we-side {
		border-left: 0;
		border-top: 0.5px solid var(--dsw-alias-border-l2);
		max-height: 360px;
	}
}

/*
 * Wallpaper workspace. One surface, two panes: the library keeps every column
 * the window can afford, the detail pane holds the selected wallpaper's own
 * controls. The pane is intentionally not a card grid — the wallpaper itself is
 * the subject, and its settings belong beside it, not below another thumbnail.
 */
.lg-ws-shell {
	display: flex;
	flex: 1 1 auto;
	flex-direction: column;
	min-width: 0;
	min-height: 0;
	overflow: hidden;
}

/* ---- page-level categories ---------------------------------------------
   Wallpaper picker, glass look and sound are the three things that may not be
   open together. Their heads sit outside the wallpaper card, on the page
   itself, and exactly one body is mounted below them. */
.lg-ws-cats {
	display: flex;
	flex-direction: column;
	margin: 0 0 12px;
}

.lg-ws-cat {
	border-top: 0.5px solid var(--dsw-alias-border-l2);
}

.lg-ws-cat:last-child {
	border-bottom: 0.5px solid var(--dsw-alias-border-l2);
}

.lg-ws-cat-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	width: 100%;
	padding: 13px 4px;
	border: 0;
	border-radius: 8px;
	background: transparent;
	color: var(--dsw-alias-label-primary);
	font-family: inherit;
	font-size: 14px;
	font-weight: 500;
	line-height: 22px;
	text-align: left;
	cursor: pointer;
	transition: color 180ms ease;
}

.lg-ws-cat-head:hover,
.lg-ws-cat[data-open="on"] .lg-ws-cat-head {
	color: var(--dsw-alias-brand-primary);
}

.lg-ws-cat-main {
	display: flex;
	align-items: baseline;
	gap: 10px;
	min-width: 0;
}

.lg-ws-cat-title {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-ws-cat-meta {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 11px;
	font-weight: 400;
	color: var(--dsw-alias-label-secondary);
}

.lg-ws-cat-chevron {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex: none;
	width: 16px;
	height: 16px;
	font-size: 16px;
	line-height: 1;
	color: var(--dsw-alias-label-secondary);
	transition: transform 340ms cubic-bezier(0.22, 1, 0.36, 1), color 180ms ease;
}

.lg-ws-cat[data-open="on"] .lg-ws-cat-chevron {
	transform: rotate(90deg);
	color: var(--dsw-alias-brand-primary);
}

.lg-ws-panel {
	display: flex;
	flex: 1 1 auto;
	flex-direction: column;
	min-width: 0;
	min-height: 0;
	overflow-y: auto;
	scrollbar-width: thin;
	scrollbar-color: color-mix(in srgb, var(--dsw-alias-label-secondary) 28%, transparent) transparent;
	animation: lg-ws-panel-in 360ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

/* The wallpaper workspace scrolls its two columns, never itself: one page
   scroller moving the library and the detail pane together is exactly what made
   the right side slide away. Glass look and sound keep the panel scroller. */
.lg-ws-panel[data-kind="wallpaper"] {
	overflow: hidden;
}

.lg-ws-wall {
	display: flex;
	flex: 1 1 auto;
	flex-direction: column;
	min-height: 0;
}

@keyframes lg-ws-panel-in {
	from {
		opacity: 0;
		transform: translateY(8px);
	}
	to {
		opacity: 1;
		transform: none;
	}
}

.lg-ws-uni {
	display: flex;
	flex-direction: column;
	gap: 4px;
	box-sizing: border-box;
	max-width: 920px;
	padding: 8px 2px 48px;
}

.lg-ws-uni-upscale {
	max-width: 1000px;
}

@media (min-width: 1200px) {
	.lg-ws-uni-glass {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		column-gap: 44px;
		align-items: start;
		max-width: none;
	}

	.lg-ws-uni-glass > .lg-group-hint,
	.lg-ws-uni-glass > .lg-row,
	.lg-ws-uni-wide {
		grid-column: 1 / -1;
	}
}

.lg-ws {
	display: flex;
	flex-direction: column;
	gap: 14px;
	box-sizing: border-box;
	height: auto;
	min-height: 560px;
	padding: 18px clamp(16px, 2vw, 26px) 20px;
	border: 0.5px solid var(--dsw-alias-border-l1);
	border-radius: 16px;
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 88%, transparent);
	-webkit-backdrop-filter: blur(24px) saturate(1.18);
	backdrop-filter: blur(24px) saturate(1.18);
	box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
}

.lg-ws-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 24px;
	padding: 0 2px;
}

.lg-ws-head-main {
	min-width: 0;
}

.lg-ws-title {
	margin: 0;
	font-size: 15px;
	font-weight: 600;
	line-height: 22px;
	color: var(--dsw-alias-label-primary);
}

.lg-ws-sub {
	margin: 3px 0 0;
	font-size: 12px;
	line-height: 18px;
	color: var(--dsw-alias-label-secondary);
}

.lg-ws-head-compact {
	justify-content: flex-end;
}

.lg-ws-head-side {
	display: flex;
	align-items: center;
	gap: 18px;
	flex: 0 1 auto;
	min-width: 0;
	padding-top: 1px;
}

.lg-ws .lg-we-status {
	padding: 0;
	gap: 8px;
	font-size: 12px;
	flex-wrap: nowrap;
	min-width: 0;
}

/* The running wallpaper's title is user data: cap it instead of letting a long
   name push the glass switch out of the header. */
.lg-ws .lg-we-status .lg-hint {
	min-width: 0;
	max-width: clamp(140px, 18vw, 320px);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-ws-switch {
	display: flex;
	align-items: center;
	gap: 10px;
	flex: none;
	font-size: 12px;
	color: var(--dsw-alias-label-secondary);
	white-space: nowrap;
}

.lg-ws-body {
	display: grid;
	grid-template-columns: minmax(0, 1fr) clamp(340px, 26vw, 480px);
	/* One bounded row: both columns get the card's height and scroll privately.
	   Without this the row sizes to the taller pane and overflow-hides it. */
	grid-template-rows: minmax(0, 1fr);
	flex: 1 1 auto;
	min-height: 0;
	overflow: hidden;
}

/* ---- library ---------------------------------------------------------- */

.lg-ws-library {
	display: flex;
	flex-direction: column;
	min-width: 0;
	min-height: 0;
	padding-right: 22px;
	overflow: hidden;
}

.lg-ws-tools {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 10px;
	margin: 0 0 4px;
}

.lg-ws-tools .lg-we-search {
	flex: 1 1 220px;
	max-width: 420px;
	height: 34px;
}

.lg-ws-tools .lg-chips {
	flex: none;
}

.lg-ws-tools > .lg-button {
	margin-left: auto;
	flex: none;
}

.lg-ws-library .lg-we-grid {
	flex: 1 1 auto;
	min-height: 0;
	max-height: none;
	margin-top: 6px;
	/* The grid is the only thing that scrolls on the left; the gutter stays
	   reserved and the last row keeps 18px of air above the card's bottom edge. */
	padding: 4px 2px 18px;
	overflow-x: hidden;
	overflow-y: auto;
	overscroll-behavior: contain;
	scrollbar-gutter: stable;
	align-content: start;
	grid-template-columns: repeat(auto-fill, minmax(clamp(144px, 10.5vw, 188px), 1fr));
	gap: 14px;
	scrollbar-width: thin;
	scrollbar-color: color-mix(in srgb, var(--dsw-alias-label-secondary) 28%, transparent) transparent;
}

.lg-ws-library .lg-we-card {
	position: relative;
	gap: 7px;
	padding: 7px;
	border-radius: 13px;
	transition:
		transform 260ms cubic-bezier(0.22, 1, 0.36, 1),
		border-color 200ms ease,
		box-shadow 260ms cubic-bezier(0.22, 1, 0.36, 1),
		background 200ms ease;
}

.lg-ws-library .lg-we-card:hover {
	transform: translateY(-2px);
	border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, transparent);
	box-shadow: 0 10px 24px rgba(0, 0, 0, 0.1);
}

.lg-ws-library .lg-we-card[data-selected="on"] {
	border-color: var(--dsw-alias-brand-primary);
	background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, var(--dsw-alias-bg-layer-2));
	box-shadow:
		0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, transparent),
		0 10px 26px rgba(0, 0, 0, 0.12);
}

.lg-ws-library .lg-we-card[data-applied="on"] {
	outline: none;
}

.lg-ws-library .lg-we-card[data-applied="on"]::after {
	content: "";
	position: absolute;
	top: 14px;
	right: 14px;
	width: 7px;
	height: 7px;
	border-radius: 50%;
	background: var(--dsw-alias-brand-primary);
	box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, transparent);
	pointer-events: none;
}

/* ---- selected wallpaper detail ---------------------------------------- */

.lg-ws-detail {
	display: flex;
	flex-direction: column;
	min-height: 0;
	/* max-height, not height: the pane is pinned beside the library and scrolls
	   its own content, so picking a wallpaper on the left never moves it. */
	max-height: 100%;
	padding: 0 4px 18px 22px;
	border-left: 0.5px solid var(--dsw-alias-border-l2);
	/* The pane is a fixed-width column: vertical scrolling only, so a wide child
	   can never summon a second scrollbar across the bottom of the card. */
	overflow-x: hidden;
	overflow-y: auto;
	overscroll-behavior: contain;
	scrollbar-gutter: stable;
	scrollbar-width: thin;
	scrollbar-color: color-mix(in srgb, var(--dsw-alias-label-secondary) 28%, transparent) transparent;
}

.lg-ws-detail-inner {
	display: flex;
	flex-direction: column;
	animation: lg-ws-detail-in 420ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes lg-ws-detail-in {
	from {
		opacity: 0;
		transform: translateX(14px);
	}
	to {
		opacity: 1;
		transform: none;
	}
}

.lg-ws-hero {
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 2px 2px 16px;
}

.lg-ws-preview {
	position: relative;
	width: 100%;
	height: clamp(150px, 17vw, 220px);
	border-radius: 12px;
	overflow: hidden;
	background: var(--dsw-alias-bg-layer-3);
	box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l2);
}

.lg-ws-preview img {
	display: block;
	width: 100%;
	height: 100%;
	object-fit: cover;
}

.lg-ws-hero-text {
	display: flex;
	flex-direction: column;
	gap: 4px;
}

.lg-ws-name {
	display: -webkit-box;
	-webkit-line-clamp: 2;
	-webkit-box-orient: vertical;
	overflow: hidden;
	margin: 0;
	font-size: 15px;
	line-height: 22px;
	font-weight: 600;
	color: var(--dsw-alias-label-primary);
}

.lg-ws-meta {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
	font-size: 11px;
	line-height: 16px;
	color: var(--dsw-alias-label-secondary);
}

.lg-ws-inuse {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	padding: 1px 7px 1px 6px;
	border-radius: 999px;
	background: color-mix(in srgb, var(--dsw-alias-brand-primary) 13%, transparent);
	color: var(--dsw-alias-brand-primary);
	font-size: 10px;
	line-height: 15px;
	font-weight: 500;
}

.lg-ws-inuse::before {
	content: "";
	width: 5px;
	height: 5px;
	border-radius: 50%;
	background: currentColor;
}

.lg-ws-actions {
	display: flex;
	gap: 8px;
	padding-top: 2px;
}

.lg-ws-apply {
	flex: 1;
	height: 36px;
	border: 0;
	border-radius: 10px;
	background: var(--dsw-alias-brand-primary);
	color: var(--dsw-alias-on-brand, #fff);
	font-size: 13px;
	font-weight: 500;
	cursor: pointer;
	transition: filter 180ms ease, transform 120ms ease, background 180ms ease;
}

.lg-ws-apply:hover:not(:disabled) {
	filter: brightness(1.06);
}

.lg-ws-apply:active:not(:disabled) {
	transform: scale(0.985);
}

.lg-ws-apply:disabled {
	opacity: 0.55;
	cursor: default;
}

.lg-ws-apply[data-applied="on"] {
	background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent);
	color: var(--dsw-alias-brand-primary);
	opacity: 1;
}

.lg-ws-note {
	margin: 0;
	font-size: 12px;
	line-height: 18px;
	color: var(--dsw-alias-label-secondary);
}

.lg-ws-scripts {
	display: flex;
	align-items: center;
	gap: 8px;
	margin: 8px 0 0;
	font-size: 12px;
	color: var(--dsw-alias-label-secondary);
	cursor: pointer;
	user-select: none;
}

.lg-ws-scripts input {
	accent-color: var(--dsw-alias-brand-primary);
}

.lg-ws-note[data-warn="on"] {
	color: var(--dsw-alias-state-warn-primary);
}

/* ---- exclusive accordion ---------------------------------------------- */

.lg-ws-sec {
	border-top: 0.5px solid var(--dsw-alias-border-l2);
}

.lg-ws-sec-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	width: 100%;
	padding: 14px 2px;
	border: 0;
	border-radius: 8px;
	background: transparent;
	color: var(--dsw-alias-label-primary);
	font-size: 13px;
	font-weight: 500;
	line-height: 20px;
	text-align: left;
	cursor: pointer;
	transition: color 180ms ease;
}

.lg-ws-sec-head:hover {
	color: var(--dsw-alias-brand-primary);
}

.lg-ws-sec-head-main {
	display: flex;
	align-items: center;
	gap: 8px;
	min-width: 0;
}

.lg-ws-sec-meta {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 11px;
	font-weight: 400;
	color: var(--dsw-alias-label-secondary);
}

.lg-ws-sec-chevron {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex: none;
	width: 16px;
	height: 16px;
	font-size: 16px;
	line-height: 1;
	color: var(--dsw-alias-label-secondary);
	transition: transform 340ms cubic-bezier(0.22, 1, 0.36, 1), color 180ms ease;
}

.lg-ws-sec[data-open="on"] .lg-ws-sec-chevron {
	transform: rotate(90deg);
	color: var(--dsw-alias-brand-primary);
}

/*
 * Height animation without measuring: the body is always mounted, its single
 * grid row goes 0fr -> 1fr. Opening one section closes the others, so the old
 * panel collapses while the new one expands in the same 380ms beat.
 */
.lg-ws-sec-body {
	display: grid;
	grid-template-rows: 0fr;
	transition: grid-template-rows 380ms cubic-bezier(0.22, 1, 0.36, 1);
}

.lg-ws-sec[data-open="on"] .lg-ws-sec-body {
	grid-template-rows: 1fr;
}

.lg-ws-sec-clip {
	overflow: hidden;
	min-height: 0;
	visibility: hidden;
	transition: visibility 0s linear 380ms;
}

.lg-ws-sec[data-open="on"] .lg-ws-sec-clip {
	visibility: visible;
	transition: visibility 0s;
}

.lg-ws-sec-content {
	padding: 0 2px 18px;
	opacity: 0;
	transform: translateY(-6px);
	transition: opacity 200ms ease, transform 340ms cubic-bezier(0.22, 1, 0.36, 1);
}

.lg-ws-sec[data-open="on"] .lg-ws-sec-content {
	opacity: 1;
	transform: none;
	transition-delay: 40ms;
}

.lg-ws-sec .lg-wp-sheet {
	gap: 2px;
	padding: 0;
	border: 0;
	border-radius: 0;
	background: transparent;
}

.lg-ws-sec .lg-wp-sheet > .lg-group-title {
	display: none;
}

.lg-ws-sec .lg-wp-sheet .lg-field:last-child,
.lg-ws-sec .lg-wp-sheet .lg-row:last-child {
	border-bottom-color: transparent;
}

.lg-ws-sec .lg-modes {
	grid-template-columns: repeat(2, minmax(0, 1fr));
}

.lg-ws-file {
	display: flex;
	align-items: flex-end;
	flex-direction: column;
	gap: 10px;
	padding-top: 2px;
}

.lg-ws-file .lg-hint {
	word-break: break-all;
}

.lg-ws-empty {
	display: flex;
	flex: 1;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 12px;
	padding: 48px 20px;
	text-align: center;
	color: var(--dsw-alias-label-secondary);
}

.lg-ws-empty-mark {
	display: grid;
	grid-template-columns: repeat(2, 24px);
	gap: 4px;
	opacity: 0.5;
}

.lg-ws-empty-mark i {
	display: block;
	width: 24px;
	height: 17px;
	border: 1px dashed currentColor;
	border-radius: 4px;
}

.lg-ws-empty p {
	max-width: 250px;
	margin: 0;
	font-size: 12px;
	line-height: 18px;
}

@media (min-width: 1800px) {
	.lg-ws-body {
		/* Wider screens reveal more of the selected wallpaper, never less. */
		grid-template-columns: minmax(0, 1fr) clamp(480px, 26vw, 560px);
	}

	.lg-ws-library .lg-we-grid {
		grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
		gap: 16px;
	}

	.lg-ws-preview {
		height: 240px;
	}
}

@media (max-width: 1100px) {
	/* One column: the two panes stack, so the page itself scrolls again. */
	.lg-page-body[data-tab="wallpaper"] {
		overflow-y: auto;
	}

	.lg-page-body[data-tab="wallpaper"] > .lg-branch-body {
		display: block;
	}

	.lg-page-body[data-tab="wallpaper"] > .lg-branch-body > .lg-ws {
		min-height: 560px;
	}

	.lg-ws {
		height: auto;
	}

	.lg-ws-panel[data-kind="wallpaper"] {
		overflow-y: auto;
	}

	.lg-ws-body {
		overflow: visible;
	}

	.lg-ws-head {
		flex-direction: column;
		gap: 10px;
	}

	.lg-ws-head-side {
		width: 100%;
		justify-content: space-between;
		flex-wrap: wrap;
	}

	.lg-ws-body {
		grid-template-columns: minmax(0, 1fr);
	}

	.lg-ws-library {
		padding-right: 0;
	}

	.lg-ws-library .lg-we-grid {
		max-height: 52vh;
	}

	.lg-ws-detail {
		padding: 18px 2px 0;
		border-left: 0;
		border-top: 0.5px solid var(--dsw-alias-border-l2);
	}
}

@media (prefers-reduced-motion: reduce) {
	.lg-ws-library .lg-we-card,
	.lg-ws-detail-inner,
	.lg-ws-sec-chevron,
	.lg-ws-sec-body,
	.lg-ws-sec-content {
		transition: none;
		animation: none;
	}
}

/*
 * Liquid-glass settings reuse the wallpaper workspace's visual language: one
 * full-height frosted surface instead of a stack of separate cards. The two
 * columns are purely presentational — every control keeps its own binding and
 * copy. Left: appearance + colour modes; right: renderer settings.
 */
.lg-page-body[data-tab="glass"] {
	overflow: hidden;
}

.lg-page-body[data-tab="glass"] > .lg-branch-body {
	display: grid;
	grid-template-columns: minmax(0, 1.12fr) minmax(0, 0.88fr);
	align-items: start;
	gap: clamp(24px, 3vw, 46px);
	flex: 1 1 auto;
	min-height: 0;
	padding: 18px clamp(18px, 2vw, 28px) 22px;
	border: 0.5px solid var(--dsw-alias-border-l1);
	border-radius: 16px;
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 88%, transparent);
	-webkit-backdrop-filter: blur(24px) saturate(1.18);
	backdrop-filter: blur(24px) saturate(1.18);
	box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
	overflow-y: auto;
	scrollbar-width: thin;
	scrollbar-color: color-mix(in srgb, var(--dsw-alias-label-secondary) 28%, transparent) transparent;
}

.lg-page-body[data-tab="glass"] > .lg-branch-body > .lg-group {
	grid-column: 1;
	margin: 0;
	padding: 0;
	border: 0;
	border-radius: 0;
	background: transparent;
	-webkit-backdrop-filter: none;
	backdrop-filter: none;
	box-shadow: none;
}


/* A dedicated card for the theme's upscaler pipeline. Separate from the
   renderer list so it gets its own surface and badge instead of three cramped
   rows inside "render". Still translucent glass, never an opaque slab. */
.lg-page-body[data-tab="glass"] > .lg-branch-body > .lg-upscale-card,
.lg-ws-uni-upscale > .lg-upscale-card {
	grid-column: 1 / -1;
	grid-row: 3;
	margin-top: 2px;
	padding: clamp(16px, 1.7vw, 22px) clamp(18px, 2vw, 26px) clamp(16px, 1.6vw, 20px);
	border: 0.5px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, var(--dsw-alias-border-l1));
	border-radius: 14px;
	background:
		linear-gradient(135deg, color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent), transparent 55%),
		color-mix(in srgb, var(--dsw-alias-bg-overlay) 58%, transparent);
	box-shadow: inset 0 1px 0 color-mix(in srgb, #fff 18%, transparent);
}

.lg-ws-uni-upscale > .lg-upscale-card {
	box-sizing: border-box;
	margin: 0;
	width: 100%;
}

.lg-upscale-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 16px;
	margin-bottom: 14px;
}

.lg-upscale-head .lg-group-title {
	margin: 0;
	padding: 0;
	border-bottom: 0;
	font-size: 15px;
	line-height: 22px;
}

.lg-upscale-head .lg-group-hint {
	margin: 4px 0 0;
	max-width: 68ch;
}

.lg-upscale-badge {
	flex: none;
	padding: 3px 10px;
	border: 0.5px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 38%, transparent);
	border-radius: 999px;
	background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
	color: var(--dsw-alias-brand-primary);
	font-size: 11px;
	line-height: 18px;
	font-weight: 600;
	letter-spacing: 0.02em;
	white-space: nowrap;
}

.lg-upscale-grid {
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	gap: 18px clamp(18px, 2.2vw, 32px);
	align-items: start;
}

.lg-upscale-grid > .lg-row {
	flex-direction: column;
	align-items: stretch;
	gap: 7px;
	min-width: 0;
}

.lg-upscale-grid > .lg-row > .lg-label {
	flex-direction: column;
	align-items: flex-start;
	gap: 2px;
}

.lg-upscale-grid > .lg-row .lg-select {
	width: 100%;
}

.lg-upscale-grid > .lg-group-hint {
	grid-column: 1 / -1;
	margin: 0;
}

@media (max-width: 1240px) {
	.lg-upscale-grid {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
}

@media (max-width: 1100px) {
	.lg-page-body[data-tab="glass"] > .lg-branch-body > .lg-upscale-card {
		padding: 16px 0 0;
		border: 0;
		border-top: 0.5px solid var(--dsw-alias-border-l2);
		border-radius: 0;
		background: transparent;
		box-shadow: none;
	}

	.lg-upscale-grid {
		grid-template-columns: 1fr;
	}

	.lg-upscale-head {
		flex-direction: column;
		gap: 8px;
	}
}

/* Two appearance stacks on the left, all renderer settings on the right. */
.lg-page-body[data-tab="glass"] > .lg-branch-body > .lg-group:nth-child(1) {
	grid-row: 1;
}

.lg-page-body[data-tab="glass"] > .lg-branch-body > .lg-group:nth-child(2) {
	grid-row: 2;
}

.lg-page-body[data-tab="glass"] > .lg-branch-body > .lg-group:nth-child(3) {
	grid-column: 2;
	grid-row: 1 / span 2;
	padding-left: clamp(22px, 2.4vw, 40px);
	border-left: 0.5px solid var(--dsw-alias-border-l2);
}

.lg-page-body[data-tab="glass"] > .lg-branch-body > .lg-group > .lg-group-title {
	margin-top: 0;
	padding-bottom: 10px;
	border-bottom: 0.5px solid var(--dsw-alias-border-l2);
	font-size: 15px;
	line-height: 22px;
	font-weight: 600;
}

.lg-page-body[data-tab="glass"] > .lg-branch-body > .lg-group:nth-child(2) {
	padding-top: 22px;
}

@media (max-width: 1100px) {
	.lg-page-body[data-tab="glass"] {
		overflow-y: auto;
	}

	.lg-page-body[data-tab="glass"] > .lg-branch-body {
		display: block;
		flex: none;
		overflow: visible;
		min-height: 0;
	}

	.lg-page-body[data-tab="glass"] > .lg-branch-body > .lg-group {
		margin: 0 0 24px;
	}

	.lg-page-body[data-tab="glass"] > .lg-branch-body > .lg-group:last-child {
		margin-bottom: 0;
	}

	.lg-page-body[data-tab="glass"] > .lg-branch-body > .lg-group:nth-child(3) {
		padding-top: 22px;
		padding-left: 0;
		border-left: 0;
		border-top: 0.5px solid var(--dsw-alias-border-l2);
	}
}

/* ---------------------------------------------------------------------------
   Dynamic Island overlay
   ---------------------------------------------------------------------------
   The overlay slot is click-through; only the pill and the open panel opt back
   into pointer events. The island deliberately sits below the glass edge and
   warning layers so an open settings sheet still wins.
--------------------------------------------------------------------------- */
.lg-island-root {
	position: fixed;
	top: 10px;
	left: 50%;
	z-index: 2147482000;
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 8px;
	width: max-content;
	max-width: calc(100vw - 20px);
	transform: translateX(-50%);
	pointer-events: none;
	-webkit-app-region: no-drag;
	color: var(--dsw-alias-label-primary);
	font: inherit;
	-webkit-font-smoothing: antialiased;
}

.lg-island-pill {
	pointer-events: auto;
	-webkit-app-region: no-drag;
	display: flex;
	align-items: center;
	gap: 9px;
	box-sizing: border-box;
	min-height: 32px;
	padding: 5px 13px 5px 7px;
	border: 0.5px solid color-mix(in srgb, var(--dsw-alias-border-l4, rgba(255, 255, 255, 0.32)) 82%, transparent);
	border-radius: 999px;
	background:
		linear-gradient(180deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.03)),
		color-mix(in srgb, var(--dsw-alias-bg-layer-1, #11151d) 72%, transparent);
	box-shadow:
		0 10px 30px rgba(0, 0, 0, 0.24),
		inset 0 1px 0 rgba(255, 255, 255, 0.24),
		inset 0 -1px 0 rgba(0, 0, 0, 0.18);
	backdrop-filter: blur(24px) saturate(1.45);
	-webkit-backdrop-filter: blur(24px) saturate(1.45);
	color: inherit;
	font: inherit;
	text-align: left;
	cursor: pointer;
	user-select: none;
	transition:
		width 0.34s cubic-bezier(0.22, 1.2, 0.36, 1),
		min-height 0.34s cubic-bezier(0.22, 1.2, 0.36, 1),
		padding 0.34s cubic-bezier(0.22, 1.2, 0.36, 1),
		border-radius 0.34s cubic-bezier(0.22, 1.2, 0.36, 1),
		transform 0.22s ease,
		box-shadow 0.22s ease;
}

.lg-island-pill:hover {
	box-shadow:
		0 14px 38px rgba(0, 0, 0, 0.3),
		inset 0 1px 0 rgba(255, 255, 255, 0.3),
		inset 0 -1px 0 rgba(0, 0, 0, 0.2);
	transform: translateY(-1px);
}

.lg-island-pill:active {
	transform: translateY(0) scale(0.985);
}

.lg-island-pill[data-form="dormant"] {
	min-width: 118px;
	max-width: 210px;
	min-height: 32px;
}

.lg-island-pill[data-form="compact"] {
	min-width: 212px;
	max-width: 330px;
	min-height: 36px;
}

.lg-island-pill[data-form="expanded"] {
	width: 100%;
	min-width: 312px;
	min-height: 40px;
	border-radius: 18px;
	padding-right: 15px;
}

.lg-island-live {
	position: relative;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex: 0 0 auto;
	width: 22px;
	height: 22px;
	border-radius: 50%;
	background: color-mix(in srgb, var(--dsw-alias-brand-primary, #4d6bfe) 20%, transparent);
	color: var(--dsw-alias-brand-primary, #4d6bfe);
	transition: background 0.25s ease, color 0.25s ease;
}

.lg-island-live[data-state="offline"] {
	background: color-mix(in srgb, #f0a03c 18%, transparent);
	color: #f0a03c;
}

.lg-island-whale {
	position: relative;
	display: block;
	width: 13px;
	height: 10px;
	border-radius: 60% 55% 50% 48%;
	background: currentColor;
	opacity: 0.92;
}

.lg-island-whale::before {
	content: "";
	position: absolute;
	top: 2.4px;
	right: 2px;
	width: 1.6px;
	height: 1.6px;
	border-radius: 50%;
	background: rgba(8, 12, 20, 0.82);
}

.lg-island-whale::after {
	content: "";
	position: absolute;
	right: -4px;
	bottom: 1.5px;
	width: 5px;
	height: 4px;
	border-radius: 0 60% 60% 0;
	background: currentColor;
	transform: rotate(-16deg);
}

.lg-island-pill[data-form="compact"] .lg-island-whale,
.lg-island-pill[data-form="expanded"] .lg-island-whale {
	animation: lg-island-breathe 1.9s ease-in-out infinite;
}

.lg-island-offline-mark {
	position: absolute;
	right: -2px;
	bottom: -2px;
	width: 7px;
	height: 7px;
	border: 1.5px solid var(--dsw-alias-bg-layer-1, #11151d);
	border-radius: 50%;
	background: #f0a03c;
}

.lg-island-copy {
	display: flex;
	flex-direction: column;
	gap: 1px;
	min-width: 0;
	max-width: 224px;
	overflow: hidden;
}

.lg-island-eyebrow {
	overflow: hidden;
	color: var(--dsw-alias-label-secondary);
	font-size: 9.5px;
	font-weight: 600;
	letter-spacing: 0.08em;
	line-height: 1.1;
	text-overflow: ellipsis;
	text-transform: uppercase;
	white-space: nowrap;
}

.lg-island-title {
	overflow: hidden;
	color: var(--dsw-alias-label-primary);
	font-size: 12px;
	font-weight: 600;
	line-height: 1.25;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-pill[data-form="dormant"] .lg-island-title {
	font-weight: 500;
}

.lg-island-badge {
	flex: 0 0 auto;
	min-width: 18px;
	padding: 1px 5px;
	border-radius: 999px;
	background: color-mix(in srgb, var(--dsw-alias-brand-primary, #4d6bfe) 22%, transparent);
	color: var(--dsw-alias-brand-primary, #4d6bfe);
	font-size: 10px;
	font-weight: 700;
	line-height: 1.5;
	text-align: center;
}

.lg-island-chevron {
	flex: 0 0 auto;
	color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
	font-size: 11px;
	line-height: 1;
	transition: transform 0.25s ease;
}

.lg-island-pill[data-form="expanded"] .lg-island-chevron {
	transform: rotate(180deg);
}

.lg-island-panel {
	pointer-events: auto;
	-webkit-app-region: no-drag;
	display: flex;
	flex-direction: column;
	gap: 9px;
	box-sizing: border-box;
	width: min(354px, calc(100vw - 20px));
	max-height: min(72vh, 620px);
	padding: 11px;
	overflow: auto;
	overscroll-behavior: contain;
	border: 0.5px solid color-mix(in srgb, var(--dsw-alias-border-l4, rgba(255, 255, 255, 0.3)) 82%, transparent);
	border-radius: 20px;
	background:
		linear-gradient(180deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.015)),
		color-mix(in srgb, var(--dsw-alias-bg-layer-1, #11151d) 82%, transparent);
	box-shadow:
		0 26px 70px rgba(0, 0, 0, 0.34),
		inset 0 1px 0 rgba(255, 255, 255, 0.2);
	backdrop-filter: blur(34px) saturate(1.5);
	-webkit-backdrop-filter: blur(34px) saturate(1.5);
	color: var(--dsw-alias-label-primary);
	font-size: 12px;
	scrollbar-width: thin;
	animation: lg-island-panel-in 0.34s cubic-bezier(0.22, 1.2, 0.36, 1);
}

.lg-island-panel-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 8px;
	padding: 1px 2px 7px;
	border-bottom: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.12));
}

.lg-island-brand {
	display: flex;
	align-items: center;
	gap: 7px;
	min-width: 0;
}

.lg-island-mark {
	width: 9px;
	height: 9px;
	border-radius: 50%;
	background: var(--dsw-alias-brand-primary, #4d6bfe);
	box-shadow: 0 0 0 4px color-mix(in srgb, var(--dsw-alias-brand-primary, #4d6bfe) 16%, transparent);
}

.lg-island-brand strong {
	font-size: 12.5px;
	font-weight: 700;
	letter-spacing: 0.01em;
}

.lg-island-summary {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	flex-wrap: wrap;
	gap: 4px;
}

.lg-island-chip {
	padding: 2px 6px;
	border-radius: 999px;
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.08)) 66%, transparent);
	color: var(--dsw-alias-label-secondary);
	font-size: 9.5px;
	font-weight: 600;
	white-space: nowrap;
}

.lg-island-chip[data-tone="active"] {
	background: color-mix(in srgb, #46c07a 18%, transparent);
	color: #46c07a;
}

.lg-island-chip[data-tone="warning"] {
	background: color-mix(in srgb, #f0a03c 20%, transparent);
	color: #f0a03c;
}

.lg-island-link {
	padding: 0;
	border: 0;
	background: transparent;
	color: var(--dsw-alias-label-secondary);
	font: inherit;
	font-size: 10px;
	cursor: pointer;
}

.lg-island-link:hover {
	color: var(--dsw-alias-label-primary);
	text-decoration: underline;
}

.lg-island-link:disabled {
	cursor: default;
	opacity: 0.55;
}

.lg-island-mini {
	color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
	font-size: 9.5px;
	font-weight: 500;
	white-space: nowrap;
}

.lg-island-code {
	margin-left: auto;
	padding: 1px 5px;
	border-radius: 5px;
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.08)) 70%, transparent);
	color: var(--dsw-alias-label-secondary);
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	font-size: 9.5px;
	white-space: nowrap;
}

.lg-island-action {
	display: flex;
	flex-direction: column;
	gap: 7px;
	padding: 10px;
	border: 0.5px solid color-mix(in srgb, #f0a03c 34%, transparent);
	border-radius: 13px;
	background:
		linear-gradient(135deg, rgba(240, 160, 60, 0.13), rgba(240, 160, 60, 0.03)),
		color-mix(in srgb, var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.05)) 78%, transparent);
}

.lg-island-action[data-tone="question"] {
	border-color: color-mix(in srgb, #5b9dff 38%, transparent);
	background:
		linear-gradient(135deg, rgba(91, 157, 255, 0.13), rgba(91, 157, 255, 0.03)),
		color-mix(in srgb, var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.05)) 78%, transparent);
}

.lg-island-action[data-tone="focus"] {
	border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #4d6bfe) 38%, transparent);
	background:
		linear-gradient(135deg, rgba(77, 107, 254, 0.14), rgba(77, 107, 254, 0.03)),
		color-mix(in srgb, var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.05)) 78%, transparent);
}

.lg-island-action-head,
.lg-island-card-head {
	display: flex;
	align-items: center;
	gap: 6px;
	min-width: 0;
}

.lg-island-action-head strong,
.lg-island-card-head strong {
	font-size: 11.5px;
	font-weight: 700;
}

.lg-island-icon {
	flex: 0 0 auto;
	color: currentColor;
	opacity: 0.86;
}

.lg-island-action[data-tone="approval"] .lg-island-icon {
	color: #f0a03c;
}

.lg-island-action[data-tone="question"] .lg-island-icon {
	color: #5b9dff;
}

.lg-island-action[data-tone="focus"] .lg-island-icon {
	color: var(--dsw-alias-brand-primary, #4d6bfe);
}

.lg-island-action-detail {
	margin: 0;
	color: var(--dsw-alias-label-secondary);
	font-size: 11px;
	line-height: 1.45;
	white-space: pre-wrap;
	word-break: break-word;
}

.lg-island-action-id {
	margin: 0;
	color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	font-size: 9px;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

.lg-island-actions {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 6px;
}

.lg-island-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 27px;
	padding: 4px 10px;
	border: 0.5px solid var(--dsw-alias-border-l3, rgba(255, 255, 255, 0.18));
	border-radius: 8px;
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.08)) 74%, transparent);
	color: var(--dsw-alias-label-primary);
	font: inherit;
	font-size: 11px;
	font-weight: 600;
	cursor: pointer;
	transition: background 0.16s ease, border-color 0.16s ease, transform 0.16s ease;
}

.lg-island-btn:hover {
	border-color: var(--dsw-alias-border-l4, rgba(255, 255, 255, 0.3));
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.1)) 88%, transparent);
}

.lg-island-btn:active {
	transform: scale(0.97);
}

.lg-island-btn:disabled {
	cursor: default;
	opacity: 0.5;
}

.lg-island-btn[data-variant="primary"] {
	border-color: transparent;
	background: var(--dsw-alias-brand-primary, #4d6bfe);
	color: #fff;
}

.lg-island-btn[data-variant="danger"] {
	border-color: color-mix(in srgb, #e05b5b 55%, transparent);
	background: color-mix(in srgb, #e05b5b 16%, transparent);
	color: #ff9a9a;
}

.lg-island-note {
	margin: 0;
	color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
	font-size: 9.5px;
	line-height: 1.45;
}

.lg-island-warn {
	margin: 0;
	color: #f0a03c;
	font-size: 10px;
	line-height: 1.45;
}

.lg-island-error {
	margin: 0;
	color: #ff8d8d;
	font-size: 10px;
	line-height: 1.45;
	word-break: break-word;
}

.lg-island-confirm {
	display: flex;
	flex-direction: column;
	gap: 7px;
	padding: 8px;
	border-radius: 9px;
	background: color-mix(in srgb, #e05b5b 10%, transparent);
}

.lg-island-question {
	display: flex;
	flex-direction: column;
	gap: 6px;
}

.lg-island-question-header {
	color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
	font-size: 9.5px;
	font-weight: 700;
	letter-spacing: 0.06em;
	text-transform: uppercase;
}

.lg-island-question-text {
	margin: 0;
	font-size: 11.5px;
	font-weight: 600;
	line-height: 1.4;
}

.lg-island-options {
	display: flex;
	flex-wrap: wrap;
	gap: 5px;
}

.lg-island-option {
	padding: 4px 8px;
	border: 0.5px solid var(--dsw-alias-border-l3, rgba(255, 255, 255, 0.18));
	border-radius: 7px;
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.07)) 62%, transparent);
	color: var(--dsw-alias-label-primary);
	font: inherit;
	font-size: 10.5px;
	cursor: pointer;
}

.lg-island-option[data-on="true"] {
	border-color: var(--dsw-alias-brand-primary, #4d6bfe);
	background: color-mix(in srgb, var(--dsw-alias-brand-primary, #4d6bfe) 20%, transparent);
	color: var(--dsw-alias-brand-primary, #4d6bfe);
}

.lg-island-input {
	box-sizing: border-box;
	width: 100%;
	min-height: 27px;
	padding: 4px 8px;
	border: 0.5px solid var(--dsw-alias-border-l3, rgba(255, 255, 255, 0.18));
	border-radius: 7px;
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.04)) 82%, transparent);
	color: var(--dsw-alias-label-primary);
	font: inherit;
	font-size: 11px;
	outline: none;
}

.lg-island-input:focus {
	border-color: var(--dsw-alias-brand-primary, #4d6bfe);
	box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary, #4d6bfe) 20%, transparent);
}

.lg-island-card {
	display: flex;
	flex-direction: column;
	gap: 7px;
	padding: 9px 10px;
	border: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.12));
	border-radius: 12px;
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.04)) 64%, transparent);
}

.lg-island-card-head {
	justify-content: space-between;
}

.lg-island-metrics {
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	gap: 6px;
}

.lg-island-metric {
	display: flex;
	flex-direction: column;
	gap: 1px;
	min-width: 0;
	padding: 5px 6px;
	border-radius: 7px;
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.06)) 58%, transparent);
}

.lg-island-metric span {
	color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
	font-size: 8.5px;
	letter-spacing: 0.04em;
	text-transform: uppercase;
	white-space: nowrap;
}

.lg-island-metric strong {
	overflow: hidden;
	color: var(--dsw-alias-label-primary);
	font-size: 13px;
	font-weight: 700;
	font-variant-numeric: tabular-nums;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-metric small {
	overflow: hidden;
	color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
	font-size: 8.5px;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-context {
	display: flex;
	flex-direction: column;
	gap: 4px;
}

.lg-island-bar {
	position: relative;
	height: 4px;
	overflow: hidden;
	border-radius: 999px;
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.08)) 80%, transparent);
}

.lg-island-bar > span {
	display: block;
	height: 100%;
	border-radius: inherit;
	background: #46c07a;
	transition: width 0.3s ease;
}

.lg-island-bar[data-health="yellow"] > span {
	background: #f0a03c;
}

.lg-island-bar[data-health="red"] > span {
	background: #e05b5b;
}

.lg-island-context-text {
	color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
	font-size: 9px;
	font-variant-numeric: tabular-nums;
}

.lg-island-list {
	display: flex;
	flex-direction: column;
	gap: 5px;
}

.lg-island-session {
	display: flex;
	flex-direction: column;
	gap: 5px;
	padding: 7px 8px;
	border: 0.5px solid transparent;
	border-radius: 10px;
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-2, rgba(255, 255, 255, 0.04)) 55%, transparent);
	cursor: pointer;
	transition: background 0.16s ease, border-color 0.16s ease;
}

.lg-island-session:hover {
	border-color: var(--dsw-alias-border-l3, rgba(255, 255, 255, 0.18));
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.08)) 66%, transparent);
}

.lg-island-session[data-current="true"] {
	border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #4d6bfe) 42%, transparent);
}

.lg-island-session-head {
	display: flex;
	align-items: center;
	gap: 5px;
	min-width: 0;
}

.lg-island-session-title {
	overflow: hidden;
	flex: 1 1 auto;
	font-size: 11px;
	font-weight: 600;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-session-status {
	flex: 0 0 auto;
	color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
	font-size: 9px;
	white-space: nowrap;
}

.lg-island-session[data-status="awaiting_approval"] .lg-island-session-status,
.lg-island-session[data-status="awaiting_input"] .lg-island-session-status {
	color: #f0a03c;
}

.lg-island-session[data-status="failed"] .lg-island-session-status {
	color: #ff8d8d;
}

.lg-island-session-meta {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 3px 8px;
	color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
	font-size: 9px;
	font-variant-numeric: tabular-nums;
}

.lg-island-tool {
	max-width: 46%;
	overflow: hidden;
	padding: 0 5px;
	border-radius: 4px;
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.08)) 66%, transparent);
	color: var(--dsw-alias-label-secondary);
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-subagents {
	display: flex;
	flex-wrap: wrap;
	gap: 4px;
	padding-left: 4px;
}

.lg-island-subagent {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	padding: 1px 5px;
	border-radius: 5px;
	background: color-mix(in srgb, var(--dsw-alias-bg-layer-3, rgba(255, 255, 255, 0.07)) 54%, transparent);
	color: var(--dsw-alias-label-secondary);
	font-size: 9px;
}

.lg-island-dot {
	display: inline-block;
	flex: 0 0 auto;
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: var(--dsw-alias-label-tertiary, #7b8494);
}

.lg-island-dot[data-tone="active"] {
	background: #46c07a;
	box-shadow: 0 0 0 3px color-mix(in srgb, #46c07a 16%, transparent);
	animation: lg-island-dot-pulse 1.6s ease-in-out infinite;
}

.lg-island-dot[data-tone="thinking"] {
	background: #5b9dff;
}

.lg-island-dot[data-tone="awaiting_approval"],
.lg-island-dot[data-tone="awaiting_input"],
.lg-island-dot[data-tone="warning"] {
	background: #f0a03c;
}

.lg-island-dot[data-tone="failed"],
.lg-island-dot[data-tone="error"] {
	background: #e05b5b;
}

.lg-island-empty {
	margin: 0;
	padding: 12px 8px;
	color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
	font-size: 10px;
	text-align: center;
}

.lg-island-cards {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: 7px;
}

.lg-island-cap {
	display: flex;
	flex-direction: column;
	gap: 3px;
}

.lg-island-cap-title {
	color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
	font-size: 8.5px;
	font-weight: 700;
	letter-spacing: 0.08em;
	text-transform: uppercase;
}

.lg-island-cap-item {
	display: flex;
	align-items: center;
	gap: 5px;
	min-width: 0;
	font-size: 9.5px;
}

.lg-island-cap-name {
	overflow: hidden;
	flex: 1 1 auto;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-cap-line {
	display: flex;
	flex-wrap: wrap;
	gap: 3px 8px;
	color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
	font-size: 9px;
}

.lg-island-focus-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 4px;
	color: var(--dsw-alias-label-secondary);
	font-size: 9.5px;
	font-variant-numeric: tabular-nums;
}

.lg-island-panel-foot {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 4px 8px;
	padding-top: 6px;
	border-top: 0.5px solid var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.12));
	color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
	font-size: 8.5px;
}

.lg-island-strict {
	position: fixed;
	inset: 0;
	z-index: 2147483100;
	display: flex;
	align-items: center;
	justify-content: center;
	box-sizing: border-box;
	padding: 24px;
	background:
		radial-gradient(circle at 50% 30%, rgba(77, 107, 254, 0.2), transparent 52%),
		rgba(5, 7, 11, 0.88);
	backdrop-filter: blur(20px) saturate(0.8);
	-webkit-backdrop-filter: blur(20px) saturate(0.8);
	color: #f4f6fb;
	pointer-events: auto;
	animation: lg-island-fade-in 0.3s ease;
}

.lg-island-strict-inner {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 12px;
	max-width: 560px;
	text-align: center;
}

.lg-island-strict-mark {
	width: 38px;
	height: 38px;
	border: 2px solid rgba(255, 255, 255, 0.4);
	border-radius: 50%;
	box-shadow: 0 0 0 9px rgba(255, 255, 255, 0.06);
}

.lg-island-strict-mark::before {
	content: "";
	display: block;
	width: 2px;
	height: 13px;
	margin: 7px auto 0;
	border-radius: 2px;
	background: rgba(255, 255, 255, 0.7);
}

.lg-island-strict h2 {
	margin: 0;
	font-size: 22px;
	font-weight: 700;
	letter-spacing: 0.01em;
}

.lg-island-strict-body {
	max-width: 440px;
	margin: 0;
	color: rgba(244, 246, 251, 0.7);
	font-size: 12.5px;
	line-height: 1.55;
}

.lg-island-strict-list {
	display: flex;
	flex-direction: column;
	gap: 5px;
	box-sizing: border-box;
	width: 100%;
	max-height: 38vh;
	padding: 9px;
	overflow: auto;
	border: 0.5px solid rgba(255, 255, 255, 0.14);
	border-radius: 12px;
	background: rgba(255, 255, 255, 0.05);
	text-align: left;
}

.lg-island-strict-row {
	display: flex;
	align-items: center;
	gap: 7px;
	padding: 4px 2px;
	font-size: 11px;
}

.lg-island-strict-name {
	overflow: hidden;
	flex: 1 1 auto;
	font-weight: 600;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-strict-status {
	color: rgba(244, 246, 251, 0.55);
	font-size: 9.5px;
	white-space: nowrap;
}

.lg-island-strict-time {
	min-width: 42px;
	color: rgba(244, 246, 251, 0.75);
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	font-size: 9.5px;
	text-align: right;
}

.lg-island-strict-actions {
	display: flex;
	flex-wrap: wrap;
	justify-content: center;
	gap: 8px;
}

.lg-island-strict .lg-island-btn {
	border-color: rgba(255, 255, 255, 0.2);
	background: rgba(255, 255, 255, 0.1);
	color: #f4f6fb;
}

.lg-island-strict .lg-island-btn[data-variant="danger"] {
	border-color: rgba(224, 91, 91, 0.6);
	background: rgba(224, 91, 91, 0.22);
}

.lg-island-strict-foot {
	margin: 0;
	color: rgba(244, 246, 251, 0.42);
	font-size: 9.5px;
}


/* ---------------------------------------------------------------------------
   Dynamic Island — liquid-glass v2
   Smoked optical glass, white specular rim, status-tinted live signal. The
   old block above remains as the structural fallback; this layer owns the
   final look so the island reads as one continuous piece of glass instead
   of a gray notification pill.
--------------------------------------------------------------------------- */
.lg-island-root {
	/* No local --dsw-alias-* overrides here. The island is a sibling of the
	   app chrome and must inherit the same adaptive glass tokens, otherwise
	   its "glass" is a private dark palette and stops following the wallpaper. */
	top: 12px;
	gap: 9px;
	color: var(--island-ink, inherit);
	/* Concept geometry: size scales the whole overlay (pill, panel, deck)
	   as a visual transform — layout and hit-testing never reflow. */
	scale: var(--island-scale, 1);
}

/* Position overrides: left / right drop the centering translate and anchor
   the capsule (with its expanded panel) to the chosen screen edge instead. */
.lg-island-root[data-position="left"] {
	left: 12px;
	align-items: flex-start;
	transform: none;
}

.lg-island-root[data-position="right"] {
	left: auto;
	right: 12px;
	align-items: flex-end;
	transform: none;
}

/* Motion budget. "reduced" keeps state changes visible but snaps them short;
   "off" removes every transition and animation. The deck wheel snaps under
   both (see IslandV2Deck.kick); prefers-reduced-motion still wins on its own. */
.lg-island-root[data-anim="reduced"] *,
.lg-island-root[data-anim="reduced"] *::before,
.lg-island-root[data-anim="reduced"] *::after {
	transition-duration: 0.08s !important;
	animation-duration: 0.08s !important;
}

.lg-island-root[data-anim="off"] *,
.lg-island-root[data-anim="off"] *::before,
.lg-island-root[data-anim="off"] *::after {
	transition: none !important;
	animation: none !important;
}

.lg-island-pill {
	position: relative;
	isolation: isolate;
	display: flex;
	align-items: center;
	gap: 10px;
	box-sizing: border-box;
	min-height: 40px;
	padding: 6px 15px 6px 6px;
	overflow: hidden;
	border: 0;
	border-radius: 999px;
	background:
		radial-gradient(120% 170% at 12% -80%, rgba(255, 255, 255, 0.44), rgba(255, 255, 255, 0.04) 48%, transparent 62%),
		linear-gradient(180deg, rgba(255, 255, 255, 0.12), rgba(255, 255, 255, 0.015) 50%, rgba(255, 255, 255, 0.055)),
		rgba(11, 15, 23, 0.55);
	box-shadow:
		0 22px 54px rgba(2, 5, 11, 0.33),
		0 4px 16px rgba(2, 5, 11, 0.17),
		inset 0 1px 0 rgba(255, 255, 255, 0.68),
		inset 0 -1px 0 rgba(255, 255, 255, 0.1),
		inset 0 0 0 0.5px rgba(255, 255, 255, 0.34);
	backdrop-filter: blur(42px) saturate(1.85) brightness(1.03);
	-webkit-backdrop-filter: blur(42px) saturate(1.85) brightness(1.03);
	color: var(--island-ink);
	font: inherit;
	text-align: left;
	cursor: pointer;
	user-select: none;
	transition:
		transform 0.26s cubic-bezier(0.2, 1.3, 0.3, 1),
		box-shadow 0.26s ease,
		background-color 0.26s ease;
}

.lg-island-pill::before {
	content: "";
	position: absolute;
	inset: 0;
	z-index: 0;
	border-radius: inherit;
	background:
		linear-gradient(112deg, transparent 10%, rgba(255, 255, 255, 0.2) 31%, rgba(255, 255, 255, 0.02) 43%, transparent 59%),
		radial-gradient(100% 90% at 50% -45%, rgba(255, 255, 255, 0.3), transparent 64%);
	opacity: 0.9;
	pointer-events: none;
}

.lg-island-pill::after {
	content: "";
	position: absolute;
	right: 13%;
	bottom: 0;
	left: 13%;
	z-index: 2;
	height: 1px;
	background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--island-accent) 62%, transparent), transparent);
	opacity: 0.85;
	pointer-events: none;
}

.lg-island-pill > * {
	position: relative;
	z-index: 1;
}

.lg-island-pill:hover {
	transform: translateY(-1px) scale(1.008);
	box-shadow:
		0 26px 64px rgba(2, 5, 11, 0.4),
		0 6px 20px rgba(2, 5, 11, 0.2),
		inset 0 1px 0 rgba(255, 255, 255, 0.8),
		inset 0 -1px 0 rgba(255, 255, 255, 0.12),
		inset 0 0 0 0.5px rgba(255, 255, 255, 0.42),
		0 0 30px color-mix(in srgb, var(--island-accent) 20%, transparent);
}

.lg-island-pill:active {
	transform: translateY(0) scale(0.992);
}

.lg-island-pill:focus-visible {
	outline: 2px solid color-mix(in srgb, var(--island-accent) 72%, white);
	outline-offset: 3px;
}

.lg-island-pill[data-form="dormant"] {
	min-width: 0;
	max-width: 224px;
	min-height: 36px;
	padding: 4px 13px 4px 5px;
	gap: 8px;
}

.lg-island-pill[data-form="compact"] {
	min-width: 238px;
	max-width: min(366px, calc(100vw - 24px));
	min-height: 40px;
}

.lg-island-pill[data-form="dormant"] .lg-island-live {
	width: 24px;
	height: 24px;
}

.lg-island-pill[data-form="dormant"] .lg-island-copy {
	max-width: 180px;
}

.lg-island-pill[data-form="dormant"] .lg-island-title {
	color: var(--island-ink-2);
	font-size: 11.5px;
	font-weight: 500;
}

/* One card, not a pill above a dropdown: when the island opens the panel is
   the island. The panel carries its own title and collapse affordance. */
.lg-island-root[data-expanded="true"] .lg-island-pill {
	display: none;
}

.lg-island-pill[data-status="thinking"] {
	--island-accent: #8fb7ff;
}

.lg-island-pill[data-status="tool_running"] {
	--island-accent: #6ee7b7;
}

.lg-island-pill[data-status="awaiting_approval"],
.lg-island-pill[data-status="awaiting_input"] {
	--island-accent: #ffc46b;
}

.lg-island-pill[data-status="failed"] {
	--island-accent: #ff8f9e;
}

.lg-island-pill[data-status="completed"] {
	--island-accent: #8fe7b8;
}

.lg-island-pill[data-status="idle"] {
	--island-accent: #b9c6dc;
}

.lg-island-live {
	width: 28px;
	height: 28px;
	border: 0;
	background:
		radial-gradient(circle at 34% 24%, rgba(255, 255, 255, 0.98), rgba(255, 255, 255, 0.3) 27%, transparent 58%),
		color-mix(in srgb, var(--island-accent) 17%, rgba(255, 255, 255, 0.06));
	box-shadow:
		inset 0 0 0 0.5px rgba(255, 255, 255, 0.42),
		inset 0 -6px 12px rgba(0, 0, 0, 0.28),
		0 0 20px color-mix(in srgb, var(--island-accent) 25%, transparent);
	color: color-mix(in srgb, var(--island-accent) 42%, white);
}

.lg-island-live[data-state="offline"] {
	background:
		radial-gradient(circle at 34% 24%, rgba(255, 255, 255, 0.9), rgba(255, 255, 255, 0.2) 28%, transparent 58%),
		rgba(255, 196, 107, 0.14);
	color: #ffd08a;
	box-shadow:
		inset 0 0 0 0.5px rgba(255, 255, 255, 0.36),
		inset 0 -6px 12px rgba(0, 0, 0, 0.25),
		0 0 18px rgba(255, 196, 107, 0.22);
}

.lg-island-offline-mark {
	right: -2px;
	bottom: -2px;
	width: 7px;
	height: 7px;
	border: 1.5px solid rgba(16, 20, 28, 0.9);
	background: #ffc46b;
	box-shadow: 0 0 8px rgba(255, 196, 107, 0.72);
}

.lg-island-signal {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 2px;
	width: 14px;
	height: 13px;
	filter: drop-shadow(0 0 5px color-mix(in srgb, var(--island-accent) 48%, transparent));
}

.lg-island-signal i {
	display: block;
	width: 2px;
	height: 6px;
	border-radius: 999px;
	background: currentColor;
	opacity: 0.96;
	transform-origin: center;
}

.lg-island-signal i:nth-child(2) {
	height: 11px;
}

.lg-island-signal i:nth-child(3) {
	height: 8px;
}

@keyframes lg-island-signal {
	0%, 100% { transform: scaleY(0.55); opacity: 0.62; }
	50% { transform: scaleY(1); opacity: 1; }
}

.lg-island-pill[data-status="thinking"] .lg-island-signal i,
.lg-island-pill[data-status="tool_running"] .lg-island-signal i {
	animation: lg-island-signal 1.15s ease-in-out infinite;
}

.lg-island-pill[data-status="thinking"] .lg-island-signal i:nth-child(2),
.lg-island-pill[data-status="tool_running"] .lg-island-signal i:nth-child(2) {
	animation-delay: 0.13s;
}

.lg-island-pill[data-status="thinking"] .lg-island-signal i:nth-child(3),
.lg-island-pill[data-status="tool_running"] .lg-island-signal i:nth-child(3) {
	animation-delay: 0.26s;
}

.lg-island-copy {
	gap: 2px;
	max-width: 260px;
}

.lg-island-eyebrow {
	color: var(--island-ink-3);
	font-size: 8.5px;
	font-weight: 600;
	letter-spacing: 0.1em;
	line-height: 1.2;
}

.lg-island-title {
	color: var(--island-ink);
	font-size: 12.5px;
	font-weight: 600;
	letter-spacing: -0.005em;
	line-height: 1.18;
}

.lg-island-badge {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-width: 20px;
	height: 18px;
	padding: 0 6px;
	border: 0.5px solid rgba(255, 255, 255, 0.2);
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.12);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.24);
	color: var(--island-ink);
	font-size: 9.5px;
	font-weight: 600;
	line-height: 1;
}

.lg-island-chevron {
	position: relative;
	width: 9px;
	height: 9px;
	color: var(--island-ink-3);
	font-size: 0;
	line-height: 1;
	opacity: 0.8;
}

.lg-island-chevron::before {
	content: "";
	position: absolute;
	top: 1px;
	left: 1px;
	width: 5px;
	height: 5px;
	border-right: 1.2px solid currentColor;
	border-bottom: 1.2px solid currentColor;
	transform: rotate(45deg);
}

.lg-island-panel {
	position: relative;
	isolation: isolate;
	display: flex;
	flex-direction: column;
	gap: 10px;
	box-sizing: border-box;
	width: min(384px, calc(100vw - 24px));
	max-height: min(76vh, 680px);
	padding: 12px;
	overflow: hidden auto;
	overscroll-behavior: contain;
	border: 0;
	border-radius: 26px;
	background:
		radial-gradient(120% 90% at 18% -30%, rgba(255, 255, 255, 0.26), rgba(255, 255, 255, 0.03) 48%, transparent 62%),
		linear-gradient(180deg, rgba(255, 255, 255, 0.12), rgba(255, 255, 255, 0.018) 46%, rgba(255, 255, 255, 0.05)),
		rgba(10, 14, 22, 0.64);
	box-shadow:
		0 34px 100px rgba(1, 4, 10, 0.48),
		0 10px 30px rgba(1, 4, 10, 0.24),
		inset 0 1px 0 rgba(255, 255, 255, 0.6),
		inset 0 -1px 0 rgba(255, 255, 255, 0.08),
		inset 0 0 0 0.5px rgba(255, 255, 255, 0.26);
	backdrop-filter: blur(56px) saturate(1.8) brightness(1.03);
	-webkit-backdrop-filter: blur(56px) saturate(1.8) brightness(1.03);
	color: var(--island-ink);
	font-size: 12px;
	scrollbar-width: thin;
	scrollbar-color: rgba(255, 255, 255, 0.22) transparent;
	animation: lg-island-panel-in 0.38s cubic-bezier(0.18, 1.15, 0.32, 1);
}

.lg-island-panel::before {
	content: "";
	position: absolute;
	inset: 0;
	z-index: 0;
	border-radius: inherit;
	background:
		linear-gradient(114deg, transparent 8%, rgba(255, 255, 255, 0.12) 28%, transparent 45%),
		radial-gradient(90% 58% at 50% -32%, rgba(255, 255, 255, 0.2), transparent 72%);
	pointer-events: none;
}

.lg-island-panel > * {
	position: relative;
	z-index: 1;
}

.lg-island-panel-head {
	align-items: flex-start;
	gap: 10px;
	padding: 2px 3px 10px;
	border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.lg-island-brand {
	gap: 8px;
}

.lg-island-mark {
	width: 7px;
	height: 7px;
	background: #8fa9ff;
	box-shadow:
		0 0 0 4px rgba(127, 155, 255, 0.14),
		0 0 14px rgba(127, 155, 255, 0.62);
}

.lg-island-brand strong {
	font-size: 13px;
	font-weight: 650;
	letter-spacing: 0.005em;
}

.lg-island-brand .lg-island-mini {
	color: var(--island-ink-3);
	font-size: 9px;
}

.lg-island-summary {
	gap: 5px;
}

.lg-island-chip {
	padding: 3px 8px;
	border: 0.5px solid rgba(255, 255, 255, 0.1);
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.06);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
	color: var(--island-ink-2);
	font-size: 9px;
	font-weight: 600;
}

.lg-island-chip[data-tone="active"] {
	border-color: rgba(110, 231, 183, 0.2);
	background: rgba(110, 231, 183, 0.12);
	color: #8fe7b8;
}

.lg-island-chip[data-tone="warning"] {
	border-color: rgba(255, 196, 107, 0.22);
	background: rgba(255, 196, 107, 0.13);
	color: #ffc46b;
}

.lg-island-link {
	padding: 3px 8px;
	border: 0.5px solid rgba(255, 255, 255, 0.12);
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.06);
	color: var(--island-ink-2);
	font-size: 9.5px;
	font-weight: 500;
	text-decoration: none;
	transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}

.lg-island-link:hover {
	border-color: rgba(255, 255, 255, 0.22);
	background: rgba(255, 255, 255, 0.11);
	color: var(--island-ink);
	text-decoration: none;
}

.lg-island-action {
	gap: 8px;
	padding: 12px;
	border: 0.5px solid rgba(255, 255, 255, 0.13);
	border-radius: 18px;
	background:
		radial-gradient(120% 100% at 0% 0%, rgba(255, 196, 107, 0.14), transparent 58%),
		linear-gradient(180deg, rgba(255, 255, 255, 0.07), rgba(255, 255, 255, 0.025));
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.14),
		0 8px 24px rgba(0, 0, 0, 0.12);
}

.lg-island-action[data-tone="question"] {
	border-color: rgba(125, 168, 255, 0.22);
	background:
		radial-gradient(120% 100% at 0% 0%, rgba(125, 168, 255, 0.16), transparent 58%),
		linear-gradient(180deg, rgba(255, 255, 255, 0.07), rgba(255, 255, 255, 0.025));
}

.lg-island-action[data-tone="focus"] {
	border-color: rgba(127, 155, 255, 0.24);
	background:
		radial-gradient(120% 100% at 0% 0%, rgba(127, 155, 255, 0.16), transparent 58%),
		linear-gradient(180deg, rgba(255, 255, 255, 0.07), rgba(255, 255, 255, 0.025));
}

.lg-island-action-head strong,
.lg-island-card-head strong {
	font-size: 12px;
	font-weight: 650;
	letter-spacing: 0.005em;
}

.lg-island-code {
	padding: 2px 6px;
	border: 0.5px solid rgba(255, 255, 255, 0.08);
	border-radius: 6px;
	background: rgba(255, 255, 255, 0.07);
	color: var(--island-ink-2);
	font-size: 9px;
}

.lg-island-action-detail {
	color: var(--island-ink-2);
	font-size: 11.5px;
	line-height: 1.5;
}

.lg-island-approval-reason {
	margin: 0;
	color: var(--island-ink);
	font-size: 11.5px;
	font-weight: 600;
	line-height: 1.5;
	white-space: pre-wrap;
	word-break: break-word;
}

.lg-island-approval-detail {
	overflow: hidden;
	border: 0.5px solid rgba(255, 255, 255, 0.1);
	border-radius: 10px;
	background: rgba(0, 0, 0, 0.18);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
}

.lg-island-approval-detail-head {
	display: flex;
	align-items: center;
	gap: 6px;
	padding: 6px 9px;
	border-bottom: 0.5px solid rgba(255, 255, 255, 0.08);
	color: var(--island-ink-3);
	font-size: 9px;
	font-weight: 600;
	letter-spacing: 0.06em;
	text-transform: uppercase;
}

.lg-island-approval-kind {
	padding: 1px 5px;
	border-radius: 4px;
	background: rgba(255, 255, 255, 0.08);
	color: var(--island-ink-2);
	font-size: 8.5px;
	letter-spacing: 0.02em;
}

.lg-island-approval-truncated {
	margin-left: auto;
	color: #f0a03c;
	font-size: 8.5px;
	letter-spacing: 0;
	text-transform: none;
}

.lg-island-approval-detail pre {
	max-height: 220px;
	margin: 0;
	padding: 8px 10px;
	overflow: auto;
	overscroll-behavior: contain;
	color: var(--island-ink);
	font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
	font-size: 10.5px;
	line-height: 1.55;
	white-space: pre-wrap;
	word-break: break-word;
	tab-size: 2;
	scrollbar-width: thin;
	user-select: text;
}

.lg-island-action-id {
	color: var(--island-ink-3);
	font-size: 9px;
}

.lg-island-btn {
	min-height: 30px;
	padding: 5px 12px;
	border: 0.5px solid rgba(255, 255, 255, 0.16);
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.07);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
	color: var(--island-ink);
	font-size: 11px;
	font-weight: 600;
	transition: background 0.16s ease, border-color 0.16s ease, transform 0.16s ease;
}

.lg-island-btn:hover {
	border-color: rgba(255, 255, 255, 0.24);
	background: rgba(255, 255, 255, 0.12);
}

.lg-island-btn[data-variant="primary"] {
	border-color: rgba(255, 255, 255, 0.22);
	background: linear-gradient(180deg, #93aaff, #5d79ff 55%, #4661e8);
	box-shadow:
		0 6px 18px rgba(77, 107, 254, 0.32),
		inset 0 1px 0 rgba(255, 255, 255, 0.4);
	color: #fff;
}

.lg-island-btn[data-variant="primary"]:hover {
	background: linear-gradient(180deg, #a2b6ff, #6b85ff 55%, #5069ef);
}

.lg-island-btn[data-variant="danger"] {
	border-color: rgba(255, 110, 125, 0.35);
	background: rgba(255, 110, 125, 0.12);
	color: #ffb0b9;
}

.lg-island-note {
	color: var(--island-ink-3);
	font-size: 9.5px;
	line-height: 1.5;
}

.lg-island-warn {
	color: #ffc46b;
	font-size: 10px;
}

.lg-island-error {
	color: #ff9aa5;
	font-size: 10px;
}

.lg-island-confirm {
	padding: 9px;
	border: 0.5px solid rgba(255, 110, 125, 0.16);
	border-radius: 12px;
	background: rgba(255, 110, 125, 0.08);
}

.lg-island-question-header {
	color: var(--island-ink-3);
	font-size: 9px;
	letter-spacing: 0.08em;
}

.lg-island-question-text {
	font-size: 11.5px;
	font-weight: 600;
}

.lg-island-option {
	padding: 4px 9px;
	border: 0.5px solid rgba(255, 255, 255, 0.13);
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.055);
	color: var(--island-ink-2);
	font-size: 10.5px;
	transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}

.lg-island-option[data-on="true"] {
	border-color: rgba(143, 169, 255, 0.55);
	background: rgba(127, 155, 255, 0.18);
	box-shadow: 0 0 0 1px rgba(127, 155, 255, 0.1);
	color: #dfe8ff;
}

.lg-island-input {
	min-height: 29px;
	padding: 5px 9px;
	border: 0.5px solid rgba(255, 255, 255, 0.14);
	border-radius: 10px;
	background: rgba(255, 255, 255, 0.055);
	color: var(--island-ink);
	font-size: 11px;
}

.lg-island-input::placeholder {
	color: rgba(255, 255, 255, 0.34);
}

.lg-island-input:focus {
	border-color: rgba(143, 169, 255, 0.65);
	box-shadow: 0 0 0 2px rgba(127, 155, 255, 0.16);
}

.lg-island-card {
	gap: 9px;
	padding: 11px 12px;
	border: 0.5px solid rgba(255, 255, 255, 0.09);
	border-radius: 18px;
	background: linear-gradient(180deg, rgba(255, 255, 255, 0.055), rgba(255, 255, 255, 0.018));
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
}

.lg-island-metrics {
	gap: 5px;
}

.lg-island-metric {
	gap: 2px;
	padding: 6px 7px;
	border: 0.5px solid rgba(255, 255, 255, 0.05);
	border-radius: 10px;
	background: rgba(255, 255, 255, 0.045);
}

.lg-island-metric span {
	color: var(--island-ink-3);
	font-size: 8px;
	letter-spacing: 0.08em;
}

.lg-island-metric strong {
	color: var(--island-ink);
	font-size: 13px;
	font-weight: 650;
}

.lg-island-metric small {
	color: var(--island-ink-3);
	font-size: 8px;
}

.lg-island-context-text {
	color: var(--island-ink-3);
	font-size: 9px;
}

.lg-island-bar {
	height: 5px;
	background: rgba(255, 255, 255, 0.09);
	box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.2);
}

.lg-island-bar > span {
	background: linear-gradient(90deg, #68e0ad, #8fe7b8);
	box-shadow: 0 0 10px rgba(104, 224, 173, 0.3);
}

.lg-island-bar[data-health="yellow"] > span {
	background: linear-gradient(90deg, #ffd08a, #ffb45e);
	box-shadow: 0 0 10px rgba(255, 180, 94, 0.28);
}

.lg-island-bar[data-health="red"] > span {
	background: linear-gradient(90deg, #ff9aa4, #ff6e7e);
	box-shadow: 0 0 10px rgba(255, 110, 126, 0.3);
}

.lg-island-list {
	gap: 6px;
}

.lg-island-session {
	gap: 6px;
	padding: 9px 10px;
	border: 0.5px solid rgba(255, 255, 255, 0.06);
	border-radius: 15px;
	background: rgba(255, 255, 255, 0.035);
	transition: background 0.16s ease, border-color 0.16s ease;
}

.lg-island-session:hover {
	border-color: rgba(255, 255, 255, 0.14);
	background: rgba(255, 255, 255, 0.075);
}

.lg-island-session[data-current="true"] {
	border-color: rgba(127, 155, 255, 0.32);
	background:
		linear-gradient(90deg, rgba(127, 155, 255, 0.12), rgba(255, 255, 255, 0.035) 56%);
}

.lg-island-session-title {
	font-size: 11.5px;
	font-weight: 600;
}

.lg-island-session-status {
	color: var(--island-ink-3);
	font-size: 9px;
}

.lg-island-session-meta {
	color: var(--island-ink-3);
	font-size: 9px;
	gap: 3px 8px;
}

.lg-island-tool {
	padding: 1px 5px;
	border-radius: 5px;
	background: rgba(255, 255, 255, 0.07);
	color: var(--island-ink-2);
	font-size: 9px;
}

.lg-island-subagent {
	padding: 2px 6px;
	border: 0.5px solid rgba(255, 255, 255, 0.06);
	border-radius: 6px;
	background: rgba(255, 255, 255, 0.055);
	color: var(--island-ink-2);
	font-size: 9px;
}

.lg-island-dot {
	width: 6px;
	height: 6px;
	background: rgba(255, 255, 255, 0.34);
}

.lg-island-dot[data-tone="active"] {
	background: #6ee7b7;
	box-shadow: 0 0 0 3px rgba(110, 231, 183, 0.14), 0 0 10px rgba(110, 231, 183, 0.46);
}

.lg-island-dot[data-tone="thinking"] {
	background: #8fb7ff;
}

.lg-island-dot[data-tone="awaiting_approval"],
.lg-island-dot[data-tone="awaiting_input"],
.lg-island-dot[data-tone="warning"] {
	background: #ffc46b;
}

.lg-island-dot[data-tone="failed"],
.lg-island-dot[data-tone="error"] {
	background: #ff8f9e;
}

.lg-island-empty {
	color: var(--island-ink-3);
	font-size: 10px;
}

.lg-island-cards {
	gap: 8px;
}

.lg-island-cap-title {
	color: var(--island-ink-3);
	font-size: 8px;
	letter-spacing: 0.09em;
}

.lg-island-cap-item {
	font-size: 9.5px;
}

.lg-island-cap-line {
	color: var(--island-ink-3);
	font-size: 9px;
}

.lg-island-focus-row {
	color: var(--island-ink-2);
	font-size: 9.5px;
}

.lg-island-panel-foot {
	padding-top: 8px;
	border-top: 1px solid rgba(255, 255, 255, 0.08);
	color: var(--island-ink-3);
	font-size: 8.5px;
}

.lg-island-strict {
	padding: 24px;
	background:
		radial-gradient(circle at 50% 26%, rgba(127, 155, 255, 0.16), transparent 54%),
		rgba(4, 7, 12, 0.74);
	backdrop-filter: blur(30px) saturate(1.05);
	-webkit-backdrop-filter: blur(30px) saturate(1.05);
}

.lg-island-strict-inner {
	width: min(560px, 100%);
	box-sizing: border-box;
	gap: 13px;
	padding: 30px 30px 26px;
	border: 0.5px solid rgba(255, 255, 255, 0.16);
	border-radius: 30px;
	background:
		radial-gradient(110% 90% at 18% -30%, rgba(255, 255, 255, 0.16), transparent 56%),
		linear-gradient(180deg, rgba(255, 255, 255, 0.07), rgba(255, 255, 255, 0.02)),
		rgba(12, 16, 26, 0.62);
	box-shadow:
		0 40px 120px rgba(0, 0, 0, 0.5),
		inset 0 1px 0 rgba(255, 255, 255, 0.28);
	backdrop-filter: blur(32px) saturate(1.4);
	-webkit-backdrop-filter: blur(32px) saturate(1.4);
}

.lg-island-strict h2 {
	font-size: 24px;
	font-weight: 650;
	letter-spacing: -0.01em;
}

.lg-island-strict .lg-island-strict-list {
	border-radius: 16px;
	background: rgba(255, 255, 255, 0.035);
}

.lg-island-strict .lg-island-strict-mark {
	border-color: rgba(255, 255, 255, 0.5);
	box-shadow:
		0 0 0 9px rgba(255, 255, 255, 0.05),
		0 0 28px rgba(127, 155, 255, 0.22);
}

/* ---------------------------------------------------------------------------
   Dynamic Island — v3 Midnight glass
   Cool smoked glass instead of olive translucency. The focus timer becomes the
   one hero element; sessions get a status spine and real hierarchy; chrome is
   quiet enough to disappear. v2 above stays as the structural fallback.
--------------------------------------------------------------------------- */
.lg-island-root {
	/* Palette inherited from the active glass tokens; the adaptive frost
	   layer below paints the island from those tokens. */
}

.lg-island-pill {
	gap: 9px;
	padding: 5px 13px 5px 5px;
	background:
		radial-gradient(120% 160% at 12% -74%, rgba(226, 238, 255, 0.3), rgba(255, 255, 255, 0.02) 46%, transparent 62%),
		linear-gradient(180deg, rgba(52, 66, 92, 0.38), rgba(10, 14, 22, 0.14) 52%, rgba(255, 255, 255, 0.04)),
		rgba(6, 9, 15, 0.68);
	box-shadow:
		0 18px 46px rgba(0, 3, 9, 0.4),
		0 3px 12px rgba(0, 3, 9, 0.22),
		inset 0 1px 0 rgba(255, 255, 255, 0.55),
		inset 0 -1px 0 rgba(255, 255, 255, 0.08),
		inset 0 0 0 0.5px rgba(255, 255, 255, 0.22);
	backdrop-filter: blur(46px) saturate(1.1) brightness(0.95);
	-webkit-backdrop-filter: blur(46px) saturate(1.1) brightness(0.95);
}

.lg-island-pill::before {
	background:
		linear-gradient(112deg, transparent 10%, rgba(255, 255, 255, 0.16) 30%, rgba(255, 255, 255, 0.01) 43%, transparent 58%),
		radial-gradient(100% 90% at 50% -48%, rgba(255, 255, 255, 0.22), transparent 66%);
	opacity: 0.6;
}

.lg-island-pill::after {
	right: 16%;
	left: 16%;
	opacity: 0.5;
}

.lg-island-pill:hover {
	box-shadow:
		0 22px 56px rgba(0, 3, 9, 0.46),
		0 5px 18px rgba(0, 3, 9, 0.24),
		inset 0 1px 0 rgba(255, 255, 255, 0.66),
		inset 0 -1px 0 rgba(255, 255, 255, 0.1),
		inset 0 0 0 0.5px rgba(255, 255, 255, 0.3);
}

.lg-island-pill[data-form="compact"] {
	max-width: min(390px, calc(100vw - 24px));
}

.lg-island-live {
	width: 27px;
	height: 27px;
	background:
		radial-gradient(circle at 33% 23%, rgba(255, 255, 255, 0.62), rgba(255, 255, 255, 0.08) 33%, transparent 58%),
		radial-gradient(circle at 50% 72%, color-mix(in srgb, var(--island-accent) 26%, transparent), transparent 72%),
		rgba(8, 12, 19, 0.56);
	box-shadow:
		inset 0 0 0 0.5px rgba(255, 255, 255, 0.28),
		inset 0 -7px 13px rgba(0, 0, 0, 0.3),
		0 0 15px color-mix(in srgb, var(--island-accent) 17%, transparent);
	color: color-mix(in srgb, var(--island-accent) 26%, rgba(255, 255, 255, 0.92));
}

.lg-island-live[data-state="offline"] {
	background:
		radial-gradient(circle at 33% 23%, rgba(255, 255, 255, 0.52), rgba(255, 255, 255, 0.06) 33%, transparent 58%),
		rgba(255, 196, 107, 0.12);
	box-shadow:
		inset 0 0 0 0.5px rgba(255, 255, 255, 0.24),
		inset 0 -7px 13px rgba(0, 0, 0, 0.28),
		0 0 14px rgba(255, 196, 107, 0.16);
}

.lg-island-signal {
	width: 13px;
	gap: 2px;
	filter: drop-shadow(0 0 4px color-mix(in srgb, var(--island-accent) 36%, transparent));
}

.lg-island-signal i {
	width: 1.6px;
	opacity: 0.86;
}

.lg-island-copy {
	max-width: 268px;
}

.lg-island-eyebrow {
	color: var(--island-ink-3);
	font-size: 8px;
	font-weight: 600;
	letter-spacing: 0.13em;
}

.lg-island-badge {
	min-width: 17px;
	height: 17px;
	padding: 0 5px;
	border: 0;
	background: rgba(255, 255, 255, 0.08);
	box-shadow: none;
	color: rgba(235, 241, 252, 0.7);
	font-size: 9px;
	font-weight: 600;
}

.lg-island-chevron {
	width: 8px;
	height: 8px;
	opacity: 0.55;
}

.lg-island-panel {
	gap: 12px;
	width: min(396px, calc(100vw - 24px));
	max-height: min(66vh, 620px);
	padding: 13px;
	border-radius: 28px;
	background:
		radial-gradient(120% 80% at 16% -22%, rgba(160, 183, 232, 0.15), transparent 54%),
		linear-gradient(162deg, rgba(38, 49, 70, 0.36), rgba(10, 14, 22, 0.2) 46%, rgba(8, 11, 17, 0.54)),
		rgba(6, 9, 15, 0.74);
	box-shadow:
		0 34px 96px rgba(0, 2, 8, 0.56),
		0 9px 28px rgba(0, 2, 8, 0.28),
		inset 0 1px 0 rgba(255, 255, 255, 0.42),
		inset 0 -1px 0 rgba(255, 255, 255, 0.06),
		inset 0 0 0 0.5px rgba(255, 255, 255, 0.16);
	backdrop-filter: blur(64px) saturate(1.05) brightness(0.92);
	-webkit-backdrop-filter: blur(64px) saturate(1.05) brightness(0.92);
}

.lg-island-panel::before {
	background:
		linear-gradient(114deg, transparent 9%, rgba(255, 255, 255, 0.085) 28%, transparent 45%),
		radial-gradient(90% 58% at 50% -34%, rgba(255, 255, 255, 0.12), transparent 72%);
	opacity: 0.8;
}

.lg-island-panel-head {
	position: sticky;
	top: 0;
	z-index: 4;
	align-items: center;
	margin: -13px -13px 0;
	padding: 14px 15px 10px;
	border-bottom: 1px solid rgba(255, 255, 255, 0.06);
	background: linear-gradient(180deg, rgba(8, 11, 18, 0.94) 0%, rgba(8, 11, 18, 0.78) 62%, rgba(8, 11, 18, 0) 100%);
}

.lg-island-brand {
	align-items: center;
	gap: 9px;
}

.lg-island-mark {
	width: 6px;
	height: 6px;
	background: #aebcff;
	box-shadow:
		0 0 0 3px rgba(143, 169, 255, 0.12),
		0 0 11px rgba(143, 169, 255, 0.56);
}

.lg-island-brand-copy {
	display: flex;
	flex-direction: column;
	gap: 1px;
	min-width: 0;
}

.lg-island-brand strong {
	font-size: 13px;
	font-weight: 650;
	letter-spacing: 0.005em;
	line-height: 1.18;
}

.lg-island-brand-sub {
	overflow: hidden;
	color: var(--island-ink-3);
	font-size: 8.5px;
	font-weight: 500;
	letter-spacing: 0.055em;
	line-height: 1.2;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-brand[data-live="false"] .lg-island-mark {
	background: #ffc46b;
	box-shadow:
		0 0 0 3px rgba(255, 196, 107, 0.1),
		0 0 11px rgba(255, 196, 107, 0.5);
}

.lg-island-summary {
	gap: 9px;
}

.lg-island-chip,
.lg-island-chip[data-tone="active"],
.lg-island-chip[data-tone="warning"],
.lg-island-chip[data-tone="muted"] {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	padding: 0;
	border: 0;
	background: none;
	box-shadow: none;
	color: rgba(224, 232, 246, 0.48);
	font-size: 9.5px;
	font-weight: 500;
}

.lg-island-chip::before {
	content: "";
	width: 4px;
	height: 4px;
	border-radius: 50%;
	background: currentColor;
	opacity: 0.7;
}

.lg-island-chip[data-tone="active"] {
	color: #8fe0bb;
}

.lg-island-chip[data-tone="warning"] {
	color: #ffc46b;
}

.lg-island-chip[data-tone="muted"] {
	color: rgba(224, 232, 246, 0.36);
}

.lg-island-link[data-role="collapse"] {
	display: grid;
	flex: 0 0 26px;
	place-items: center;
	width: 26px;
	height: 26px;
	padding: 0;
	border: 0.5px solid rgba(255, 255, 255, 0.09);
	border-radius: 50%;
	background: rgba(255, 255, 255, 0.045);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.1);
	color: rgba(235, 241, 252, 0.6);
	font-size: 0;
	line-height: 1;
}

.lg-island-link[data-role="collapse"]::before {
	content: "";
	width: 5px;
	height: 5px;
	margin-top: 2px;
	border-top: 1.2px solid currentColor;
	border-left: 1.2px solid currentColor;
	transform: rotate(45deg);
}

.lg-island-link[data-role="collapse"]:hover {
	border-color: rgba(255, 255, 255, 0.18);
	background: rgba(255, 255, 255, 0.09);
	color: rgba(250, 252, 255, 0.9);
	text-decoration: none;
}

.lg-island-section-label {
	display: flex;
	align-items: center;
	gap: 9px;
	padding: 2px 2px 0;
	color: rgba(205, 216, 235, 0.4);
	font-size: 8.5px;
	font-weight: 600;
	letter-spacing: 0.13em;
	line-height: 1.2;
}

.lg-island-section-label::after {
	content: "";
	flex: 1;
	height: 1px;
	background: linear-gradient(90deg, rgba(255, 255, 255, 0.075), transparent);
}

.lg-island-section-count {
	color: rgba(205, 216, 235, 0.32);
	font-size: 8px;
	font-weight: 500;
	letter-spacing: 0.02em;
}

.lg-island-card {
	gap: 10px;
	padding: 12px 13px;
	border: 0.5px solid rgba(255, 255, 255, 0.07);
	border-radius: 18px;
	background: linear-gradient(180deg, rgba(255, 255, 255, 0.048), rgba(255, 255, 255, 0.014));
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.065),
		0 8px 24px rgba(0, 3, 9, 0.1);
}

.lg-island-card-head strong {
	font-size: 12px;
	font-weight: 600;
}

.lg-island-card.lg-island-focus {
	gap: 0;
	padding: 13px 14px 10px;
	border-radius: 20px;
	background:
		radial-gradient(120% 150% at 8% -18%, rgba(143, 169, 255, 0.16), transparent 55%),
		linear-gradient(180deg, rgba(255, 255, 255, 0.062), rgba(255, 255, 255, 0.016));
}

.lg-island-focus-hero {
	display: flex;
	align-items: center;
	gap: 13px;
}

.lg-island-ring {
	--island-ring: #8fe0ba;
	position: relative;
	display: grid;
	flex: 0 0 50px;
	place-items: center;
	width: 50px;
	height: 50px;
	border-radius: 50%;
	background: conic-gradient(
		from -90deg,
		var(--island-ring) var(--island-progress, 0%),
		rgba(255, 255, 255, 0.075) var(--island-progress, 0%)
	);
	box-shadow: 0 0 20px color-mix(in srgb, var(--island-ring) 14%, transparent);
}

.lg-island-ring[data-health="yellow"] {
	--island-ring: #ffc46b;
}

.lg-island-ring[data-health="red"] {
	--island-ring: #ff8f9e;
}

.lg-island-ring::before {
	content: "";
	position: absolute;
	inset: 4px;
	border-radius: 50%;
	background: rgba(9, 13, 20, 0.86);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
}

.lg-island-ring > span {
	position: relative;
	z-index: 1;
	color: rgba(248, 251, 255, 0.92);
	font-size: 13px;
	font-weight: 600;
	font-variant-numeric: tabular-nums;
	line-height: 1;
}

.lg-island-ring small {
	margin-left: 1px;
	color: rgba(224, 232, 246, 0.42);
	font-size: 7.5px;
	font-weight: 500;
}

.lg-island-focus-copy {
	display: flex;
	flex-direction: column;
	gap: 1px;
	min-width: 0;
}

.lg-island-kicker {
	color: rgba(205, 216, 235, 0.42);
	font-size: 8px;
	font-weight: 600;
	letter-spacing: 0.14em;
	line-height: 1.2;
}

.lg-island-focus-time {
	color: rgba(248, 251, 255, 0.96);
	font-size: 26px;
	font-weight: 600;
	font-variant-numeric: tabular-nums;
	letter-spacing: -0.02em;
	line-height: 1.12;
}

.lg-island-focus-time small {
	margin-left: 6px;
	color: rgba(205, 216, 235, 0.38);
	font-size: 9px;
	font-weight: 500;
	letter-spacing: 0.02em;
}

.lg-island-focus-sub {
	color: rgba(224, 232, 246, 0.38);
	font-size: 9px;
	font-variant-numeric: tabular-nums;
	line-height: 1.3;
}

.lg-island-focus-foot {
	display: flex;
	align-items: center;
	gap: 8px;
	margin-top: 10px;
	padding-top: 9px;
	border-top: 1px solid rgba(255, 255, 255, 0.06);
	color: rgba(205, 216, 235, 0.38);
	font-size: 8.5px;
	line-height: 1.2;
}

.lg-island-focus-tag {
	padding: 2px 6px;
	border-radius: 999px;
	background: rgba(255, 196, 107, 0.09);
	color: #ffc46b;
	font-size: 8px;
	font-weight: 500;
}

.lg-island-focus-foot .lg-island-link {
	margin-left: auto;
	padding: 0;
	border: 0;
	background: none;
	color: rgba(224, 232, 246, 0.52);
	font-size: 8.5px;
	font-weight: 500;
}

.lg-island-focus-foot .lg-island-link:hover {
	color: rgba(250, 252, 255, 0.9);
	text-decoration: none;
}

.lg-island-list {
	gap: 7px;
}

.lg-island-session {
	position: relative;
	gap: 7px;
	padding: 10px 11px 10px 13px;
	overflow: hidden;
	border: 0.5px solid rgba(255, 255, 255, 0.055);
	border-radius: 16px;
	background: rgba(255, 255, 255, 0.026);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.035);
	transition: background 0.16s ease, border-color 0.16s ease;
}

.lg-island-session::before {
	content: "";
	position: absolute;
	top: 11px;
	bottom: 11px;
	left: 0;
	width: 2px;
	border-radius: 0 2px 2px 0;
	background: var(--row-accent, rgba(255, 255, 255, 0.14));
	opacity: 0.8;
}

.lg-island-session[data-status="thinking"] {
	--row-accent: #8fb7ff;
}

.lg-island-session[data-status="tool_running"] {
	--row-accent: #6ee7b7;
}

.lg-island-session[data-status="awaiting_approval"],
.lg-island-session[data-status="awaiting_input"] {
	--row-accent: #ffc46b;
}

.lg-island-session[data-status="failed"] {
	--row-accent: #ff8f9e;
}

.lg-island-session[data-status="completed"] {
	--row-accent: #8fe7b8;
}

.lg-island-session:hover {
	border-color: rgba(255, 255, 255, 0.11);
	background: rgba(255, 255, 255, 0.055);
}

.lg-island-session[data-current="true"] {
	border-color: rgba(143, 169, 255, 0.22);
	background: linear-gradient(90deg, rgba(143, 169, 255, 0.09), rgba(255, 255, 255, 0.026) 55%);
}

.lg-island-session-head {
	gap: 7px;
}

.lg-island-session-title {
	min-width: 0;
	flex: 1;
	overflow: hidden;
	color: rgba(248, 251, 255, 0.94);
	font-size: 12.5px;
	font-weight: 600;
	letter-spacing: -0.005em;
	line-height: 1.25;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-session .lg-island-dot {
	width: 5px;
	height: 5px;
	flex: 0 0 5px;
}

.lg-island-session-status {
	flex: 0 0 auto;
	color: rgba(205, 216, 235, 0.38);
	font-size: 9px;
	white-space: nowrap;
}

.lg-island-session[data-status="failed"] .lg-island-session-status {
	color: rgba(255, 143, 158, 0.8);
}

.lg-island-session[data-status="awaiting_approval"] .lg-island-session-status,
.lg-island-session[data-status="awaiting_input"] .lg-island-session-status {
	color: rgba(255, 196, 107, 0.78);
}

.lg-island-session[data-status="completed"] .lg-island-session-status {
	color: rgba(143, 224, 187, 0.72);
}

.lg-island-session .lg-island-mini {
	color: rgba(143, 169, 255, 0.7);
	font-size: 8px;
}

.lg-island-session-meta {
	gap: 3px 8px;
	color: rgba(205, 216, 235, 0.38);
	font-size: 9px;
}

.lg-island-tool {
	padding: 1px 5px;
	border-radius: 5px;
	background: rgba(255, 255, 255, 0.05);
	color: rgba(224, 232, 246, 0.52);
	font-size: 8.5px;
}

.lg-island-session .lg-island-context {
	display: flex;
	align-items: center;
	gap: 8px;
}

.lg-island-bar {
	height: 3px;
	overflow: hidden;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.07);
	box-shadow: none;
}

.lg-island-session .lg-island-bar {
	flex: 1;
	min-width: 0;
}

.lg-island-bar > span {
	background: linear-gradient(90deg, #6fc9a8, #8fe0ba);
	box-shadow: none;
}

.lg-island-bar[data-health="yellow"] > span {
	background: linear-gradient(90deg, #eab266, #ffc46b);
	box-shadow: none;
}

.lg-island-bar[data-health="red"] > span {
	background: linear-gradient(90deg, #e87d8c, #ff8f9e);
	box-shadow: none;
}

.lg-island-session .lg-island-context-text {
	flex: 0 0 auto;
	color: rgba(205, 216, 235, 0.36);
	font-size: 8.5px;
	font-variant-numeric: tabular-nums;
}

.lg-island-subagents {
	gap: 5px;
}

.lg-island-subagent {
	padding: 2px 6px;
	border: 0;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.042);
	color: rgba(224, 232, 246, 0.54);
	font-size: 8.5px;
}

.lg-island-cards {
	gap: 8px;
}

.lg-island-metrics {
	gap: 6px;
}

.lg-island-metric {
	gap: 1px;
	padding: 8px 8px 7px;
	border: 0;
	border-radius: 12px;
	background: rgba(255, 255, 255, 0.032);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.035);
}

.lg-island-metric span {
	color: rgba(205, 216, 235, 0.4);
	font-size: 7.5px;
	letter-spacing: 0.1em;
}

.lg-island-metric strong {
	color: rgba(248, 251, 255, 0.94);
	font-size: 14px;
	font-weight: 600;
	font-variant-numeric: tabular-nums;
	line-height: 1.2;
}

.lg-island-metric small {
	color: rgba(205, 216, 235, 0.36);
	font-size: 7.5px;
}

.lg-island-context-text {
	color: rgba(205, 216, 235, 0.36);
	font-size: 8.5px;
}

.lg-island-btn {
	min-height: 28px;
	padding: 4px 11px;
	border: 0.5px solid rgba(255, 255, 255, 0.12);
	background: rgba(255, 255, 255, 0.055);
	font-size: 10.5px;
	font-weight: 500;
}

.lg-island-btn[data-variant="primary"] {
	border-color: rgba(255, 255, 255, 0.18);
	background: linear-gradient(180deg, #9aafff, #627df5 56%, #5069e8);
	box-shadow:
		0 6px 18px rgba(77, 107, 254, 0.26),
		inset 0 1px 0 rgba(255, 255, 255, 0.34);
	font-weight: 600;
}

.lg-island-panel-foot {
	padding-top: 10px;
	border-top: 1px solid rgba(255, 255, 255, 0.06);
	color: rgba(205, 216, 235, 0.3);
	font-size: 8px;
	line-height: 1.4;
}

.lg-island-empty {
	padding: 4px 2px;
	color: rgba(205, 216, 235, 0.36);
	font-size: 9px;
}

@media (prefers-reduced-motion: reduce) {
	.lg-island-signal i {
		animation: none !important;
	}
}

@keyframes lg-island-breathe {
	0%, 100% { transform: scaleY(0.9) translateY(0); opacity: 0.78; }
	50% { transform: scaleY(1.08) translateY(-0.5px); opacity: 1; }
}

@keyframes lg-island-dot-pulse {
	0%, 100% { box-shadow: 0 0 0 3px color-mix(in srgb, #46c07a 14%, transparent); }
	50% { box-shadow: 0 0 0 4px color-mix(in srgb, #46c07a 24%, transparent); }
}

@keyframes lg-island-panel-in {
	from { opacity: 0; transform: translateY(-7px) scale(0.975); }
	to { opacity: 1; transform: translateY(0) scale(1); }
}

@keyframes lg-island-fade-in {
	from { opacity: 0; }
	to { opacity: 1; }
}


/* ---------------------------------------------------------------------------
   Dynamic Island — v4 adaptive frost
   The island is no longer a dark notification plate. It borrows the same
   glass tokens as the composer and the theme settings page: the plate is a
   translucent slice of the active wallpaper, the ink follows the glass
   polarity, and every hairline/card is derived from --dsw-alias-* so a light
   wallpaper gives a warm white capsule while a dark one gives smoked glass.
   Geometry and hierarchy from v3 stay untouched.
--------------------------------------------------------------------------- */
.lg-island-root {
	--island-ink: var(--dsw-alias-label-primary, rgba(246, 248, 252, 0.96));
	--island-ink-2: var(--dsw-alias-label-secondary, rgba(246, 248, 252, 0.7));
	--island-ink-3: var(--dsw-alias-label-tertiary, rgba(246, 248, 252, 0.54));
	--island-accent: var(--dsw-alias-brand-primary, #4d6bfe);
	--island-hair: var(--dsw-alias-border-l2, rgba(255, 255, 255, 0.16));
	--island-hair-soft: color-mix(in srgb, var(--island-hair) 62%, transparent);
	/* Same frost layer as the composer and the edited-files card: bg-overlay,
	   not the near-opaque bg-layer-3 plate. */
	--island-glass: color-mix(in srgb, var(--dsw-alias-bg-overlay, rgba(255, 255, 255, 0.5)) 64%, transparent);
	--island-glass-strong: color-mix(in srgb, var(--dsw-alias-bg-overlay, rgba(255, 255, 255, 0.5)) 76%, transparent);
	--island-card: color-mix(in srgb, var(--dsw-alias-card-fill, rgba(255, 255, 255, 0.62)) 78%, transparent);
	--island-card-strong: color-mix(in srgb, var(--dsw-alias-card-fill, rgba(255, 255, 255, 0.62)) 92%, transparent);
	--island-sheen: rgba(255, 255, 255, 0.16);
	--island-inner-hi: rgba(255, 255, 255, 0.34);
	--island-shadow-color: rgba(0, 0, 0, 0.3);
	--island-status-thinking: var(--dsw-alias-brand-primary, #4d6bfe);
	--island-status-tool: var(--dsw-alias-state-success-primary, #2b9b74);
	--island-status-wait: var(--dsw-alias-state-warn-primary, #b7791f);
	--island-status-fail: var(--dsw-alias-state-error-primary, #d1435b);
	--island-status-done: var(--dsw-alias-state-success-primary, #2b9b74);
}

/* Dark ink on a light wallpaper: deeper accents, soft grey shadow, a bright
   top highlight. This is the pair the theme settings page uses. */
html[data-lg-ink="dark"] .lg-island-root {
	--island-accent: #3f5fe0;
	--island-sheen: rgba(255, 255, 255, 0.28);
	--island-inner-hi: rgba(255, 255, 255, 0.44);
	--island-shadow-color: rgba(24, 27, 34, 0.17);
	--island-status-thinking: #3d5bd9;
	--island-status-tool: #13795b;
	--island-status-wait: #a4650c;
	--island-status-fail: #c23a50;
	--island-status-done: #1f7a55;
}

/* Light ink on a dark wallpaper: the same glass, lit from inside. */
html[data-lg-ink="light"] .lg-island-root {
	--island-accent: #93a7ff;
	--island-sheen: rgba(255, 255, 255, 0.08);
	--island-inner-hi: rgba(255, 255, 255, 0.12);
	--island-shadow-color: rgba(0, 0, 0, 0.5);
	--island-status-thinking: #8fb7ff;
	--island-status-tool: #6ee7b7;
	--island-status-wait: #ffc46b;
	--island-status-fail: #ff8f9e;
	--island-status-done: #8fe7b8;
}

.lg-island-pill {
	background: var(--island-glass);
	box-shadow:
		0 14px 36px color-mix(in srgb, var(--island-shadow-color) 72%, transparent),
		0 2px 8px color-mix(in srgb, var(--island-shadow-color) 48%, transparent),
		inset 0 1px 0 var(--island-inner-hi),
		inset 0 0 0 0.5px color-mix(in srgb, var(--island-hair) 82%, transparent);
	/* No live backdrop sampling on the always-visible pill. A 30px blur
	   recomposited on every width/spring frame was the island's largest
	   continuous GPU cost; the flat frost mix above keeps the same glass
	   vocabulary without forcing a full-surface backdrop pass. */
}

.lg-island-pill::before {
	background: linear-gradient(180deg, var(--island-sheen), transparent 34%);
	opacity: 0.42;
}

.lg-island-pill::after {
	opacity: 0.32;
}

.lg-island-pill:hover {
	box-shadow:
		0 22px 54px var(--island-shadow-color),
		0 5px 16px color-mix(in srgb, var(--island-shadow-color) 70%, transparent),
		inset 0 1px 0 var(--island-inner-hi),
		inset 0 0 0 0.5px var(--island-hair);
}

.lg-island-pill[data-status="thinking"] { --island-accent: var(--island-status-thinking); }
.lg-island-pill[data-status="tool_running"] { --island-accent: var(--island-status-tool); }
.lg-island-pill[data-status="awaiting_approval"],
.lg-island-pill[data-status="awaiting_input"] { --island-accent: var(--island-status-wait); }
.lg-island-pill[data-status="failed"] { --island-accent: var(--island-status-fail); }
.lg-island-pill[data-status="completed"] { --island-accent: var(--island-status-done); }
.lg-island-pill[data-status="idle"] { --island-accent: var(--island-ink-3); }

.lg-island-live {
	background:
		radial-gradient(circle at 33% 23%, var(--island-inner-hi), transparent 56%),
		color-mix(in srgb, var(--island-accent) 12%, var(--island-card-strong));
	box-shadow:
		inset 0 0 0 0.5px var(--island-hair),
		0 0 14px color-mix(in srgb, var(--island-accent) 16%, transparent);
	color: color-mix(in srgb, var(--island-accent) 66%, var(--island-ink));
}

.lg-island-live[data-state="offline"] {
	background:
		radial-gradient(circle at 33% 23%, var(--island-inner-hi), transparent 58%),
		color-mix(in srgb, var(--island-status-wait) 14%, var(--island-glass-strong));
	box-shadow:
		inset 0 0 0 0.5px var(--island-hair),
		0 0 12px color-mix(in srgb, var(--island-status-wait) 16%, transparent);
}

.lg-island-signal {
	filter: drop-shadow(0 0 4px color-mix(in srgb, var(--island-accent) 28%, transparent));
}

.lg-island-eyebrow {
	color: var(--island-ink-3);
}

.lg-island-title {
	color: var(--island-ink);
}

.lg-island-badge {
	border: 0;
	background: var(--island-card-strong);
	box-shadow: inset 0 0 0 0.5px var(--island-hair-soft);
	color: var(--island-ink-2);
}

.lg-island-chevron {
	color: var(--island-ink-3);
	opacity: 0.7;
}

.lg-island-panel {
	background: var(--island-glass-strong);
	box-shadow:
		0 24px 60px color-mix(in srgb, var(--island-shadow-color) 78%, transparent),
		0 6px 18px color-mix(in srgb, var(--island-shadow-color) 52%, transparent),
		inset 0 1px 0 var(--island-inner-hi),
		inset 0 0 0 0.5px color-mix(in srgb, var(--island-hair) 82%, transparent);
	backdrop-filter: blur(18px) saturate(1.2);
	-webkit-backdrop-filter: blur(18px) saturate(1.2);
	color: var(--island-ink);
	scrollbar-color: color-mix(in srgb, var(--island-ink-3) 55%, transparent) transparent;
}

.lg-island-panel::before {
	background: linear-gradient(180deg, var(--island-sheen), transparent 18%);
	opacity: 0.3;
}

.lg-island-panel-head {
	border-bottom: 1px solid var(--island-hair-soft);
	background: linear-gradient(
		180deg,
		var(--island-glass-strong) 0%,
		color-mix(in srgb, var(--island-glass-strong) 82%, transparent) 66%,
		transparent 100%
	);
}

.lg-island-brand strong {
	color: var(--island-ink);
}

.lg-island-brand-sub {
	color: var(--island-ink-3);
}

.lg-island-mark {
	background: var(--island-accent);
	box-shadow:
		0 0 0 3px color-mix(in srgb, var(--island-accent) 14%, transparent),
		0 0 10px color-mix(in srgb, var(--island-accent) 46%, transparent);
}

.lg-island-brand[data-live="false"] .lg-island-mark {
	background: var(--island-status-wait);
	box-shadow:
		0 0 0 3px color-mix(in srgb, var(--island-status-wait) 12%, transparent),
		0 0 10px color-mix(in srgb, var(--island-status-wait) 42%, transparent);
}

.lg-island-chip,
.lg-island-chip[data-tone="active"],
.lg-island-chip[data-tone="warning"],
.lg-island-chip[data-tone="muted"] {
	color: var(--island-ink-3);
}

.lg-island-chip[data-tone="active"] { color: var(--island-status-tool); }
.lg-island-chip[data-tone="warning"] { color: var(--island-status-wait); }
.lg-island-chip[data-tone="muted"] { color: var(--island-ink-3); }

.lg-island-link[data-role="collapse"] {
	border: 0.5px solid var(--island-hair);
	background: var(--island-card);
	box-shadow: inset 0 1px 0 var(--island-inner-hi);
	color: var(--island-ink-2);
}

.lg-island-link[data-role="collapse"]:hover {
	border-color: var(--island-hair);
	background: var(--island-card-strong);
	color: var(--island-ink);
}

.lg-island-section-label {
	color: var(--island-ink-3);
}

.lg-island-section-label::after {
	background: linear-gradient(90deg, var(--island-hair-soft), transparent);
}

.lg-island-section-count {
	color: var(--island-ink-3);
	opacity: 0.82;
}

.lg-island-card {
	border: 0.5px solid var(--island-hair-soft);
	background: linear-gradient(180deg, var(--island-card-strong), var(--island-card));
	box-shadow:
		inset 0 1px 0 var(--island-inner-hi),
		0 8px 20px color-mix(in srgb, var(--island-shadow-color) 38%, transparent);
}

.lg-island-card-head strong {
	color: var(--island-ink);
}

.lg-island-card.lg-island-focus {
	background:
		radial-gradient(120% 150% at 8% -18%, color-mix(in srgb, var(--island-accent) 9%, transparent), transparent 55%),
		linear-gradient(180deg, var(--island-card-strong), var(--island-card));
}

.lg-island-ring {
	background: conic-gradient(
		from -90deg,
		var(--island-ring, var(--island-status-done)) var(--island-progress, 0%),
		color-mix(in srgb, var(--island-hair) 68%, transparent) var(--island-progress, 0%)
	);
	box-shadow: 0 0 18px color-mix(in srgb, var(--island-ring, var(--island-status-done)) 14%, transparent);
}

.lg-island-ring[data-health="yellow"] { --island-ring: var(--island-status-wait); }
.lg-island-ring[data-health="red"] { --island-ring: var(--island-status-fail); }

.lg-island-ring::before {
	background: var(--island-glass-strong);
	box-shadow: inset 0 1px 0 var(--island-inner-hi);
}

.lg-island-ring > span {
	color: var(--island-ink);
}

.lg-island-ring small {
	color: var(--island-ink-3);
}

.lg-island-kicker {
	color: var(--island-ink-3);
}

.lg-island-focus-time {
	color: var(--island-ink);
}

.lg-island-focus-time small {
	color: var(--island-ink-3);
}

.lg-island-focus-sub {
	color: var(--island-ink-3);
}

.lg-island-focus-foot {
	border-top: 1px solid var(--island-hair-soft);
	color: var(--island-ink-3);
}

.lg-island-focus-tag {
	background: color-mix(in srgb, var(--island-status-wait) 12%, transparent);
	color: var(--island-status-wait);
}

.lg-island-focus-foot .lg-island-link {
	color: var(--island-ink-2);
}

.lg-island-focus-foot .lg-island-link:hover {
	color: var(--island-ink);
}

.lg-island-session {
	border: 0.5px solid var(--island-hair-soft);
	background: var(--island-card);
	box-shadow: inset 0 1px 0 var(--island-inner-hi);
}

.lg-island-session::before {
	background: var(--row-accent, var(--island-hair));
}

.lg-island-session[data-status="thinking"] { --row-accent: var(--island-status-thinking); }
.lg-island-session[data-status="tool_running"] { --row-accent: var(--island-status-tool); }
.lg-island-session[data-status="awaiting_approval"],
.lg-island-session[data-status="awaiting_input"] { --row-accent: var(--island-status-wait); }
.lg-island-session[data-status="failed"] { --row-accent: var(--island-status-fail); }
.lg-island-session[data-status="completed"] { --row-accent: var(--island-status-done); }

.lg-island-session:hover {
	border-color: var(--island-hair);
	background: var(--island-card-strong);
}

.lg-island-session[data-current="true"] {
	border-color: color-mix(in srgb, var(--island-accent) 28%, var(--island-hair));
	background:
		linear-gradient(90deg, color-mix(in srgb, var(--island-accent) 9%, transparent), var(--island-card) 58%);
}

.lg-island-session-title {
	color: var(--island-ink);
}

.lg-island-session-status {
	color: var(--island-ink-3);
}

.lg-island-session[data-status="failed"] .lg-island-session-status {
	color: var(--island-status-fail);
}

.lg-island-session[data-status="awaiting_approval"] .lg-island-session-status,
.lg-island-session[data-status="awaiting_input"] .lg-island-session-status {
	color: var(--island-status-wait);
}

.lg-island-session[data-status="completed"] .lg-island-session-status {
	color: var(--island-status-done);
}

.lg-island-session .lg-island-mini {
	color: color-mix(in srgb, var(--island-accent) 68%, var(--island-ink-2));
}

.lg-island-session-meta {
	color: var(--island-ink-3);
}

.lg-island-tool {
	background: var(--island-card-strong);
	color: var(--island-ink-2);
}

.lg-island-bar {
	background: color-mix(in srgb, var(--island-hair) 60%, transparent);
}

.lg-island-bar > span {
	background: linear-gradient(90deg, color-mix(in srgb, var(--island-status-done) 70%, transparent), var(--island-status-done));
}

.lg-island-bar[data-health="yellow"] > span {
	background: linear-gradient(90deg, color-mix(in srgb, var(--island-status-wait) 70%, transparent), var(--island-status-wait));
}

.lg-island-bar[data-health="red"] > span {
	background: linear-gradient(90deg, color-mix(in srgb, var(--island-status-fail) 70%, transparent), var(--island-status-fail));
}

.lg-island-session .lg-island-context-text {
	color: var(--island-ink-3);
}

.lg-island-subagent {
	background: var(--island-card-strong);
	color: var(--island-ink-2);
}

.lg-island-metric {
	background: var(--island-card);
	box-shadow: inset 0 1px 0 var(--island-inner-hi);
}

.lg-island-metric span {
	color: var(--island-ink-3);
}

.lg-island-metric strong {
	color: var(--island-ink);
}

.lg-island-metric small {
	color: var(--island-ink-3);
}

.lg-island-context-text {
	color: var(--island-ink-3);
}

.lg-island-btn {
	border: 0.5px solid var(--island-hair);
	background: var(--island-card);
	color: var(--island-ink);
}

.lg-island-btn:hover {
	border-color: var(--island-hair);
	background: var(--island-card-strong);
}

.lg-island-btn[data-variant="primary"] {
	border-color: color-mix(in srgb, var(--island-accent) 42%, var(--island-hair));
	background: color-mix(in srgb, var(--island-accent) 22%, var(--island-card-strong));
	box-shadow:
		inset 0 1px 0 var(--island-inner-hi),
		0 4px 12px color-mix(in srgb, var(--island-accent) 12%, transparent);
	color: var(--island-ink);
	font-weight: 600;
}

.lg-island-btn[data-variant="danger"] {
	border-color: color-mix(in srgb, var(--island-status-fail) 42%, var(--island-hair));
	background: color-mix(in srgb, var(--island-status-fail) 14%, var(--island-card));
	color: var(--island-status-fail);
}

.lg-island-panel-foot {
	border-top: 1px solid var(--island-hair-soft);
	color: var(--island-ink-3);
}

.lg-island-empty {
	color: var(--island-ink-3);
}

/* ---------------------------------------------------------------------------
   Dynamic Island — liquid-glass v5 / Apple capsule behavior
   The pill no longer disappears when the island opens: it stays as the top bar
   of one continuous capsule and the panel unfolds beneath it. Pointer intent
   timers and the delayed drawer unmount live in client/src/16-island.js; this
   layer owns geometry, spring motion and idle breathing.
--------------------------------------------------------------------------- */
.lg-island-root {
	--island-spring: cubic-bezier(0.18, 1.28, 0.32, 1);
	pointer-events: auto;
	top: 12px;
	gap: 0;
	width: var(--island-w, 344px);
	max-width: calc(100vw - 20px);
	border-radius: 28px;
	-webkit-app-region: no-drag;
	transition: width 0.46s var(--island-spring);
}

/* The island scales with the viewport instead of being a fixed 216/344/396
   capsule. The whole root is already pointer-events:auto above, so widening it
   also widens the hover/click target — no separate fixed hit rectangle. */
.lg-island-root[data-form="dormant"] { --island-w: clamp(260px, 18vw, 400px); }
.lg-island-root[data-form="compact"] { --island-w: clamp(340px, 24vw, 520px); }
.lg-island-root[data-form="alert"] { --island-w: clamp(360px, 26vw, 560px); }
.lg-island-root[data-offline="true"] { --island-w: clamp(260px, 18vw, 400px); }
.lg-island-root[data-form="expanded"] {
	--island-w: clamp(400px, 30vw, 640px);
	box-shadow:
		0 24px 60px color-mix(in srgb, var(--island-shadow-color) 78%, transparent),
		0 6px 18px color-mix(in srgb, var(--island-shadow-color) 52%, transparent);
}

.lg-island-root .lg-island-pill {
	width: 100%;
	-webkit-app-region: no-drag;
	min-width: 0;
	max-width: none;
	min-height: 38px;
	transition:
		min-height 0.46s var(--island-spring),
		padding 0.46s var(--island-spring),
		border-radius 0.46s var(--island-spring),
		transform 0.22s ease;
}

.lg-island-root[data-expanded="true"] .lg-island-pill {
	display: flex;
	min-height: 46px;
	padding: 7px 15px 7px 7px;
	border-radius: 28px 28px 16px 16px;
	background: var(--island-glass-strong);
	box-shadow:
		inset 0 1px 0 var(--island-inner-hi),
		inset 0 0 0 0.5px color-mix(in srgb, var(--island-hair) 82%, transparent);
}

.lg-island-root[data-expanded="true"] .lg-island-pill:hover,
.lg-island-root[data-expanded="true"] .lg-island-pill:active {
	transform: none;
}

.lg-island-root[data-expanded="true"] .lg-island-pill::after {
	opacity: 0;
}

.lg-island-root[data-expanded="false"] .lg-island-pill::before {
	/* Static sheen: breathing a full-pill overlay repaints the capsule every
	   animation frame even when nothing else moves. The orb carries the life. */
	opacity: 0.46;
}

.lg-island-drawer {
	display: grid;
	grid-template-rows: 0fr;
	width: 100%;
	min-width: 0;
	opacity: 0;
	visibility: hidden;
	transform: translateY(-7px) scale(0.985);
	transform-origin: top center;
	pointer-events: none;
	transition:
		grid-template-rows 0.46s var(--island-spring),
		opacity 0.24s ease,
		transform 0.46s var(--island-spring),
		visibility 0s linear 0.46s;
}

.lg-island-drawer[data-open="true"] {
	grid-template-rows: 1fr;
	opacity: 1;
	visibility: visible;
	transform: none;
	pointer-events: auto;
	transition-delay: 0s;
}

.lg-island-drawer-inner {
	min-height: 0;
	overflow: hidden;
}

.lg-island-root .lg-island-panel {
	width: 100%;
	-webkit-app-region: no-drag;
	min-width: 0;
	max-width: none;
	margin-top: -1px;
	padding: 12px 13px 13px;
	border: 0.5px solid color-mix(in srgb, var(--island-hair) 82%, transparent);
	border-top: 0;
	border-radius: 16px 16px 28px 28px;
	background: var(--island-glass-strong);
	box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--island-inner-hi) 32%, transparent);
	backdrop-filter: blur(18px) saturate(1.2);
	-webkit-backdrop-filter: blur(18px) saturate(1.2);
	animation: none;
}

.lg-island-root .lg-island-panel-head {
	display: none;
}

.lg-island-live[data-state="on"] {
	animation: lg-island-orb-breathe 4.2s ease-in-out infinite;
}

/* Low-frame-budget fallback: drop only the expensive live backdrop pass.
   Motion stays on purpose. Disabling the spring made the island snap open,
   which reads as broken rather than fast; the capsule is already blur-free,
   so the glass cost left here is the panel's backdrop sampling. */
.lg-island-root[data-lowfx="true"] .lg-island-pill,
.lg-island-root[data-lowfx="true"] .lg-island-panel {
	backdrop-filter: none;
	-webkit-backdrop-filter: none;
}

/* ---------------------------------------------------------------------------
   Dynamic Island v6 — compositor-first geometry
   Width and grid-row animation relaid out the capsule and panel every frame,
   which is what turned the spring into a slideshow on a wallpaper-heavy page.
   The root keeps its expanded width; the visible capsule grows with a
   transform and the panel is revealed with clip-path. Expanding changes no
   layout. The panel stays mounted, so moving the pointer down from the bar
   into it is still inside the same hover root and cannot collapse it.
--------------------------------------------------------------------------- */
.lg-island-root:not([data-offline="true"]) {
	--island-expanded-w: min(640px, calc(100vw - 20px));
	--island-compact-w: min(344px, calc(100vw - 20px));
	width: var(--island-expanded-w);
	height: 46px;
	gap: 0;
	transition: none;
	pointer-events: none;
	overflow: visible;
}

.lg-island-root:not([data-offline="true"])[data-form="expanded"] {
	box-shadow: none;
}

/* Collapsed: the compact capsule is its own layer and fades while the wide
   skin grows underneath it. Its box never changes size. */
.lg-island-root:not([data-offline="true"]) > .lg-island-pill.lg-island-compact {
	position: relative;
	z-index: 3;
	width: var(--island-compact-w);
	max-width: 100%;
	height: 38px;
	min-height: 38px;
	margin: 4px auto 0;
	padding: 6px 15px 6px 6px;
	border-radius: 999px;
	background: var(--island-glass);
	-webkit-backdrop-filter: blur(30px) saturate(1.34);
	backdrop-filter: blur(30px) saturate(1.34);
	box-shadow:
		0 14px 36px color-mix(in srgb, var(--island-shadow-color) 72%, transparent),
		0 2px 8px color-mix(in srgb, var(--island-shadow-color) 48%, transparent),
		inset 0 1px 0 var(--island-inner-hi),
		inset 0 0 0 0.5px color-mix(in srgb, var(--island-hair) 82%, transparent);
	transition:
		opacity 0.18s ease,
		transform 0.42s var(--island-spring);
	opacity: 1;
	transform: none;
}

.lg-island-root:not([data-offline="true"])[data-expanded="true"] > .lg-island-pill.lg-island-compact {
	display: flex;
	height: 38px;
	min-height: 38px;
	padding: 6px 15px 6px 6px;
	border-radius: 999px;
	background: transparent;
	box-shadow: none;
	opacity: 0;
	transform: translateY(-2px) scale(0.985);
	pointer-events: none;
	transition:
		opacity 0.16s ease 0.12s,
		transform 0.42s var(--island-spring);
}

/* While the wide skin grows, the compact title remains centred on top of it
   and cross-fades into the left-aligned expanded title. Without this the
   capsule is briefly a blank white bar between the two title layers. */
.lg-island-root:not([data-offline="true"])[data-expanded="true"] > .lg-island-pill.lg-island-compact::before {
	opacity: 0;
}

/* Expanded top bar: transparent button over a skin that is always laid out at
   full width. Only transform changes, so no text reflows during the spring. */
.lg-island-root:not([data-offline="true"]) > .lg-island-expanded {
	position: absolute;
	inset: 0;
	z-index: 2;
	display: flex;
	align-items: center;
	width: 100%;
	height: 46px;
	min-height: 46px;
	margin: 0;
	padding: 0;
	border: 0;
	border-radius: 28px;
	background: transparent;
	color: inherit;
	font: inherit;
	text-align: left;
	cursor: pointer;
	user-select: none;
	-webkit-app-region: no-drag;
	opacity: 1;
	visibility: visible;
	pointer-events: auto;
	transition: opacity 0.18s ease;
}

.lg-island-root:not([data-offline="true"])[data-expanded="false"] > .lg-island-expanded {
	opacity: 0;
	visibility: hidden;
	pointer-events: none;
	transition:
		opacity 0.18s ease,
		visibility 0s linear 0.46s;
}

.lg-island-root:not([data-offline="true"]) .lg-island-expanded-skin {
	position: absolute;
	inset: 0;
	z-index: 0;
	display: block;
	width: 100%;
	height: 100%;
	min-height: 0;
	margin: 0;
	padding: 0;
	border: 0;
	border-radius: 28px 28px 16px 16px;
	background: var(--island-glass-strong);
	-webkit-backdrop-filter: blur(30px) saturate(1.34);
	backdrop-filter: blur(30px) saturate(1.34);
	box-shadow:
		0 14px 36px color-mix(in srgb, var(--island-shadow-color) 72%, transparent),
		0 2px 8px color-mix(in srgb, var(--island-shadow-color) 48%, transparent),
		inset 0 1px 0 var(--island-inner-hi),
		inset 0 0 0 0.5px color-mix(in srgb, var(--island-hair) 82%, transparent);
	pointer-events: none;
	transform-origin: center;
	transform: scaleX(0.5375) scaleY(0.8261);
	transition: transform 0.46s var(--island-spring);
}

.lg-island-root:not([data-offline="true"])[data-expanded="true"] .lg-island-expanded-skin {
	transform: none;
}

.lg-island-root:not([data-offline="true"]) .lg-island-expanded-content {
	position: relative;
	z-index: 1;
	display: flex;
	align-items: center;
	gap: 10px;
	width: 100%;
	height: 46px;
	padding: 7px 15px 7px 7px;
	box-sizing: border-box;
	opacity: 0;
	transform: translateY(2px);
	pointer-events: none;
	transition:
		opacity 0.18s ease 0.16s,
		transform 0.34s var(--island-spring) 0.16s;
}

.lg-island-root:not([data-offline="true"])[data-expanded="true"] .lg-island-expanded-content {
	opacity: 1;
	transform: none;
}

.lg-island-root:not([data-offline="true"])[data-expanded="false"] .lg-island-expanded-content {
	transition:
		opacity 0.1s ease,
		transform 0.18s ease;
}

.lg-island-root:not([data-offline="true"]) .lg-island-expanded-content .lg-island-chevron {
	transform: rotate(180deg);
}

/* The panel is absolutely positioned under the bar. No grid-row animation:
   clip-path reveals it and it keeps a fixed, scrollable height. */
.lg-island-root:not([data-offline="true"]) > .lg-island-drawer {
	position: absolute;
	top: 46px;
	left: 0;
	z-index: 0;
	display: block;
	width: 100%;
	min-width: 0;
	opacity: 0;
	visibility: hidden;
	pointer-events: none;
	transform: translateY(-10px) scale(0.988);
	transform-origin: top center;
	clip-path: inset(0 0 100% 0);
	transition:
		opacity 0.2s ease,
		transform 0.46s var(--island-spring),
		clip-path 0.46s var(--island-spring),
		visibility 0s linear 0.46s;
}

.lg-island-root:not([data-offline="true"]) > .lg-island-drawer[data-open="true"] {
	opacity: 1;
	visibility: visible;
	pointer-events: auto;
	transform: none;
	clip-path: inset(0 0 0 0);
	transition-delay: 0s;
}

.lg-island-root:not([data-offline="true"]) > .lg-island-drawer .lg-island-drawer-inner {
	min-height: 0;
	overflow: visible;
	display: block;
}

.lg-island-root:not([data-offline="true"]) .lg-island-panel {
	width: 100%;
	max-height: min(68vh, 620px);
	overflow-y: auto;
	overflow-x: hidden;
	overscroll-behavior: contain;
	scrollbar-width: thin;
	-webkit-backdrop-filter: blur(30px) saturate(1.34);
	backdrop-filter: blur(30px) saturate(1.34);
}

@keyframes lg-island-sheen-breathe {
	0%, 100% { opacity: 0.34; }
	50% { opacity: 0.54; }
}

@keyframes lg-island-orb-breathe {
	0%, 100% {
		transform: scale(1);
		box-shadow:
			inset 0 0 0 0.5px var(--island-hair),
			0 0 14px color-mix(in srgb, var(--island-accent) 16%, transparent);
	}
	50% {
		transform: scale(1.045);
		box-shadow:
			inset 0 0 0 0.5px var(--island-hair),
			0 0 22px color-mix(in srgb, var(--island-accent) 28%, transparent);
	}
}

.lg-island-root[data-offline="true"] .lg-island-pill {
	background: color-mix(in srgb, var(--island-glass) 82%, rgba(255, 120, 120, 0.08));
}

.lg-island-action-time {
	margin-left: 7px;
	color: var(--island-ink-3);
	font-variant-numeric: tabular-nums;
}

.lg-island-action-time[data-expired="true"] {
	color: #ffc46b;
}

.lg-island-strict-pending {
	display: flex;
	flex-direction: column;
	gap: 8px;
	box-sizing: border-box;
	width: 100%;
	max-height: min(38vh, 420px);
	padding: 2px;
	overflow: auto;
	text-align: left;
}

.lg-island-strict-pending .lg-island-action {
	border-radius: 16px;
	color: #f4f6fb;
}

@media (prefers-reduced-motion: reduce) {
	.lg-island-root,
	.lg-island-root .lg-island-pill,
	.lg-island-drawer,
	.lg-island-root .lg-island-panel {
		transition: none;
	}
	.lg-island-root .lg-island-pill::before,
	.lg-island-live[data-state="on"] {
		animation: none;
	}
}

@media (prefers-reduced-motion: reduce) {
	.lg-island-pill,
	.lg-island-whale,
	.lg-island-chevron,
	.lg-island-dot,
	.lg-island-panel,
	.lg-island-strict {
		animation: none;
		transition: none;
	}
}

/* ---- dsh-context（上下文洞察）适配 ---- */
/*
 * dsh-context 用 body[data-ds-dark-theme] 是否存在决定自己的明暗分支。主题引擎
 * 不写这个属性（只改写 --dsw-alias-* 令牌），插件于是永远走浅色分支，把
 * .lc-ov-page 画成不透明浅灰 #f1f3f5；引擎的墨色（ink）却是白字——白字白底，
 * 对比度只有 1.04。这里把插件自己消费的 --lc-* 变量钉在引擎的实时令牌上：
 * 声明落在插件根节点自身，胜过从 body 继承来的浅色值，也不受两边样式表插入
 * 顺序影响；ink 翻转时画布、轨道、细线一起跟着翻。
 */
.lc-ov-page,
.lc-root {
	--lc-canvas: var(--dsw-alias-bg-base);
	--lc-control-track: var(--dsw-alias-bg-layer-2);
	--lc-subpanel-bg: var(--dsw-alias-bg-layer-2);
	--lc-list-stripe: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);
	--lc-line-fine: 0.5px solid color-mix(in srgb, var(--dsw-alias-label-primary) 14%, transparent);
	--lc-line-strong: 0.5px solid color-mix(in srgb, var(--dsw-alias-label-primary) 20%, transparent);
	--lc-line-dashed: 0.5px dashed color-mix(in srgb, var(--dsw-alias-label-primary) 14%, transparent);
}

/* ---------------------------------------------------------------------------
   Dynamic Island v7 — independent optical material
   The island follows the theme engine's two backgrounds without borrowing its
   glass budget: "liquid" samples the built-in liquid-glass wallpaper with a
   refractive accent wash, "frost" is the island's own static frost for WE,
   elysia and custom wallpapers. All values come from islandMaterial settings,
   so changing the wallpaper module never silently repaints the capsule.
--------------------------------------------------------------------------- */
.lg-island-root[data-material] {
	/* The pane is the island's own material: a fixed deep tint, not the page's
	   overlay token. The theme engine's overlay is translucent and can be light
	   (the actual WE wallpaper session made it cream), which turned the capsule
	   into a light pane with white labels. A fixed tint keeps the material
	   independent of the page and the labels readable. The configured alpha is
	   the final pane alpha; the backdrop blur does the glass work. */
	--island-glass: rgb(18 22 31 / var(--island-glass-pct, 66%));
	--island-glass-strong: rgb(18 22 31 / var(--island-glass-strong-pct, 76%));
	/* The theme's label token follows the page; the island's ink must follow
	   the island's dark material instead. */
	--island-ink: rgba(246, 248, 252, 0.96);
	--island-ink-2: rgba(246, 248, 252, 0.7);
	--island-ink-3: rgba(246, 248, 252, 0.54);
	/* One filter definition keeps capsule, skin and panel optically identical.
	   The variables are emitted by islandMaterialConfig in 16-island.js. */
	--island-material-filter: blur(var(--island-material-blur, 30px))
		saturate(var(--island-material-saturation, 1.34))
		brightness(var(--island-material-brightness, 1.02));
}

/* Fill and backdrop pass: compact capsule stays at the user's opacity, the
   expanded skin and panel get a slightly denser version so text keeps its
   contrast over a bright wallpaper. */
.lg-island-root[data-material]:not([data-offline="true"]) > .lg-island-pill.lg-island-compact {
	background-color: var(--island-glass);
}

.lg-island-root[data-material]:not([data-offline="true"]) .lg-island-expanded-skin,
.lg-island-root[data-material]:not([data-offline="true"]) .lg-island-panel {
	background-color: var(--island-glass-strong);
}

.lg-island-root[data-material]:not([data-offline="true"])[data-expanded="true"] > .lg-island-pill.lg-island-compact {
	background-color: transparent;
	background-image: none;
}

.lg-island-root[data-material]:not([data-offline="true"]) > .lg-island-pill.lg-island-compact,
.lg-island-root[data-material]:not([data-offline="true"]) .lg-island-expanded-skin,
.lg-island-root[data-material]:not([data-offline="true"]) .lg-island-panel {
	-webkit-backdrop-filter: var(--island-material-filter);
	backdrop-filter: var(--island-material-filter);
}

/* Liquid: a cool accent wash on the left, a faint counter-light on the right,
   and one diagonal specular. It reads as a thick refractive slab without
   adding a second backdrop pass or a moving shader behind the text. */
.lg-island-root[data-material="liquid"]:not([data-offline="true"]) > .lg-island-pill.lg-island-compact,
.lg-island-root[data-material="liquid"]:not([data-offline="true"]) .lg-island-expanded-skin,
.lg-island-root[data-material="liquid"]:not([data-offline="true"]) .lg-island-panel {
	background-image:
		radial-gradient(130% 180% at 6% -60%, color-mix(in srgb, var(--island-accent) 20%, transparent), transparent 52%),
		radial-gradient(110% 160% at 92% 140%, color-mix(in srgb, var(--island-accent) 9%, transparent), transparent 62%),
		linear-gradient(118deg, transparent 20%, var(--island-hi-soft) 48%, transparent 74%);
	background-repeat: no-repeat;
}

/* Frost: the island's own built-in frosted pane. The grain is baked into an
   inline SVG with the user's alpha, so grain=0 is a clean glass and grain=.6
   is a visible paper-like frost. No external texture or runtime canvas. */
.lg-island-root[data-material="frost"]:not([data-offline="true"]) > .lg-island-pill.lg-island-compact,
.lg-island-root[data-material="frost"]:not([data-offline="true"]) .lg-island-expanded-skin,
.lg-island-root[data-material="frost"]:not([data-offline="true"]) .lg-island-panel {
	background-image:
		var(--island-noise),
		radial-gradient(120% 100% at 50% -40%, var(--island-hi-soft), transparent 64%);
	background-size: 180px 180px, auto;
	background-repeat: repeat, no-repeat;
	background-blend-mode: soft-light, normal;
}

/* Specular layer. Liquid gets the long diagonal streak and a strong top-left
   bloom; frost gets a quieter, wider bloom so the grain stays the texture. */
.lg-island-root[data-material="liquid"] .lg-island-pill::before,
.lg-island-root[data-material="liquid"] .lg-island-panel::before {
	background:
		linear-gradient(112deg, transparent 8%, var(--island-hi) 30%, transparent 48%),
		radial-gradient(100% 90% at 50% -45%, var(--island-hi-soft), transparent 66%);
	opacity: 0.9;
}

.lg-island-root[data-material="frost"] .lg-island-pill::before,
.lg-island-root[data-material="frost"] .lg-island-panel::before {
	background:
		radial-gradient(110% 100% at 50% -42%, var(--island-hi-soft), transparent 70%),
		linear-gradient(180deg, rgba(255, 255, 255, 0.03), transparent 36%);
	opacity: 0.62;
}

/* Liquid edge: a cool hairline instead of the neutral border. Frost edge:
   a slightly brighter white rim, like a real frosted pane catching light. */
.lg-island-root[data-material="liquid"]:not([data-offline="true"]) > .lg-island-pill.lg-island-compact,
.lg-island-root[data-material="liquid"]:not([data-offline="true"]) .lg-island-expanded-skin,
.lg-island-root[data-material="liquid"]:not([data-offline="true"]) .lg-island-panel {
	box-shadow:
		0 16px 42px color-mix(in srgb, var(--island-shadow-color) 70%, transparent),
		0 3px 12px color-mix(in srgb, var(--island-shadow-color) 44%, transparent),
		inset 0 1px 0 var(--island-inner-hi),
		inset 0 0 0 0.5px color-mix(in srgb, var(--island-accent) 22%, var(--island-hair));
}

.lg-island-root[data-material="frost"]:not([data-offline="true"]) > .lg-island-pill.lg-island-compact,
.lg-island-root[data-material="frost"]:not([data-offline="true"]) .lg-island-expanded-skin,
.lg-island-root[data-material="frost"]:not([data-offline="true"]) .lg-island-panel {
	box-shadow:
		0 18px 44px color-mix(in srgb, var(--island-shadow-color) 66%, transparent),
		0 3px 10px color-mix(in srgb, var(--island-shadow-color) 42%, transparent),
		inset 0 1px 0 color-mix(in srgb, var(--island-inner-hi) 82%, transparent),
		inset 0 0 0 0.5px color-mix(in srgb, #fff 24%, var(--island-hair));
}

/* The offline capsule has no .lg-island-compact wrapper but still belongs to
   the same material family. */
.lg-island-root[data-material][data-offline="true"] > .lg-island-pill {
	background-color: var(--island-glass);
	-webkit-backdrop-filter: var(--island-material-filter);
	backdrop-filter: var(--island-material-filter);
}

/* Low-frame fallback wins over the material block: the style stays, the live
   backdrop pass goes. */
.lg-island-root[data-material][data-lowfx="true"] > .lg-island-pill,
.lg-island-root[data-material][data-lowfx="true"] .lg-island-expanded-skin,
.lg-island-root[data-material][data-lowfx="true"] .lg-island-panel {
	-webkit-backdrop-filter: none;
	backdrop-filter: none;
}

/* ---------------------------------------------------------------------------
   Dynamic Island v2 — interior console
   The v6 shell owns the capsule and drawer geometry; this block only restyles
   the panel interior. A large inset scrim raises local contrast without
   replacing the v7 material layer, so the material still shows through at the
   edges while card text no longer reads the page underneath. All cards and
   actions from the old panel are preserved; the new surface only groups them.
--------------------------------------------------------------------------- */
.lg-island-root[data-material]:not([data-offline="true"]) .lg-island-panel.lg-island-panel-v2 {
	display: flex;
	flex-direction: column;
	gap: 0;
	box-sizing: border-box;
	width: 100%;
	max-height: min(70vh, 640px);
	padding: 0;
	overflow-x: hidden;
	overflow-y: auto;
	overscroll-behavior: contain;
	border: 0.5px solid rgba(255, 255, 255, 0.12);
	border-top: 0;
	border-radius: 16px 16px 28px 28px;
	background-color: var(--island-glass-strong);
	/* Keep the v7 liquid/frost images underneath, but paint a deep local
	   scrim above them. Inset shadows sit below the content, so labels stay
	   crisp while the page behind the panel recedes. */
	box-shadow:
		inset 0 0 0 1000px rgba(5, 8, 13, 0.46),
		0 30px 80px rgba(0, 0, 0, 0.52),
		0 4px 18px rgba(0, 0, 0, 0.34),
		inset 0 1px 0 rgba(255, 255, 255, 0.18);
	color: var(--island-ink);
	font-size: 12px;
	scrollbar-width: thin;
	scrollbar-color: rgba(255, 255, 255, 0.22) transparent;
}

/* The fixed dark pane needs its own readable accents: the theme's status
   tokens can follow a light wallpaper and turn dark inside the island. */
/* No blur means no optical separation; raise the local scrim so low-FPS
   sessions do not read the page through the console. */
.lg-island-root[data-material][data-lowfx="true"] .lg-island-panel.lg-island-panel-v2 {
	box-shadow:
		inset 0 0 0 1000px rgba(5, 8, 13, 0.58),
		0 30px 80px rgba(0, 0, 0, 0.52),
		0 4px 18px rgba(0, 0, 0, 0.34),
		inset 0 1px 0 rgba(255, 255, 255, 0.18);
}

.lg-island-token {
	flex: 0 0 auto;
	padding: 0 1px;
	color: var(--island-ink-3, rgba(246, 248, 252, 0.54));
	font-size: 10px;
	font-weight: 600;
	font-variant-numeric: tabular-nums;
	letter-spacing: 0.01em;
	white-space: nowrap;
}

.lg-island-panel-v2 {
	--island-accent: #9db7ff;
	--island-status-thinking: #9db7ff;
	--island-status-tool: #6ee7b7;
	--island-status-wait: #ffc46b;
	--island-status-fail: #ff8f9e;
	--island-status-done: #8fe7b8;
}

.lg-island-panel-v2,
.lg-island-panel-v2 * {
	box-sizing: border-box;
}

.lg-island-panel-v2 button {
	font-family: inherit;
}

.lg-island-panel-v2 .li2-head {
	position: sticky;
	top: 0;
	z-index: 4;
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	flex: 0 0 auto;
	padding: 12px 16px 10px;
	border-bottom: 0.5px solid rgba(255, 255, 255, 0.08);
	border-radius: 16px 16px 0 0;
	background: linear-gradient(180deg, rgba(8, 12, 18, 0.94), rgba(8, 12, 18, 0.82));
}

.lg-island-panel-v2 .li2-brand {
	display: flex;
	align-items: center;
	gap: 9px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-brand-orb {
	flex: 0 0 auto;
	width: 9px;
	height: 9px;
	border-radius: 50%;
	background: var(--island-status-tool);
	box-shadow: 0 0 0 3px color-mix(in srgb, var(--island-status-tool) 16%, transparent);
}

.lg-island-panel-v2 .li2-brand[data-live="false"] .li2-brand-orb {
	background: var(--island-status-wait);
	box-shadow: 0 0 0 3px color-mix(in srgb, var(--island-status-wait) 16%, transparent);
}

.lg-island-panel-v2 .li2-brand-copy {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-brand-name {
	color: var(--island-ink);
	font-size: 13px;
	font-weight: 700;
	letter-spacing: 0.01em;
	line-height: 1.15;
}

.lg-island-panel-v2 .li2-brand-sub {
	overflow: hidden;
	color: var(--island-ink-3);
	font-size: 9.5px;
	line-height: 1.2;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-head-stats {
	display: flex;
	align-items: center;
	gap: 6px;
	flex: 0 0 auto;
}

.lg-island-panel-v2 .li2-stat {
	display: inline-flex;
	align-items: baseline;
	gap: 4px;
	padding: 3px 7px;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.06);
	color: var(--island-ink-2);
	font-size: 9px;
	line-height: 1.35;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-stat b {
	color: var(--island-ink);
	font-size: 10.5px;
	font-weight: 700;
	font-variant-numeric: tabular-nums;
}

.lg-island-panel-v2 .li2-stat[data-tone="warn"] {
	background: rgba(255, 196, 107, 0.12);
	color: #ffd08c;
}

.lg-island-panel-v2 .li2-stat[data-tone="warn"] b {
	color: #ffd08c;
}

.lg-island-panel-v2 .li2-close {
	display: grid;
	place-items: center;
	width: 24px;
	height: 24px;
	padding: 0;
	border: 0.5px solid transparent;
	border-radius: 8px;
	background: transparent;
	color: var(--island-ink-3);
	font-size: 16px;
	line-height: 1;
	cursor: pointer;
	appearance: none;
	transition: background 0.16s ease, color 0.16s ease;
}

.lg-island-panel-v2 .li2-close:hover {
	border-color: rgba(255, 255, 255, 0.08);
	background: rgba(255, 255, 255, 0.08);
	color: var(--island-ink);
}

.lg-island-panel-v2 .li2-body {
	display: flex;
	flex-direction: column;
	gap: 12px;
	flex: 0 0 auto;
	padding: 12px 16px 14px;
}

.lg-island-panel-v2 .li2-modes {
	display: flex;
	align-items: center;
	gap: 4px;
	padding: 3px;
	border: 0.5px solid rgba(255, 255, 255, 0.09);
	border-radius: 11px;
	background: rgba(255, 255, 255, 0.035);
}

.lg-island-panel-v2 .li2-modes-label {
	margin: 0 auto 0 7px;
	color: var(--island-ink-3);
	font-size: 9px;
	font-weight: 700;
	letter-spacing: 0.09em;
	text-transform: uppercase;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-mode {
	flex: 0 0 auto;
	padding: 5px 10px;
	border: 0.5px solid transparent;
	border-radius: 8px;
	background: transparent;
	color: var(--island-ink-3);
	font-size: 10.5px;
	font-weight: 600;
	line-height: 1.2;
	cursor: pointer;
	appearance: none;
	transition: background 0.16s ease, color 0.16s ease, border-color 0.16s ease;
}

.lg-island-panel-v2 .li2-mode:hover {
	background: rgba(255, 255, 255, 0.06);
	color: var(--island-ink-2);
}

.lg-island-panel-v2 .li2-mode[data-active="true"] {
	border-color: rgba(157, 183, 255, 0.28);
	background: rgba(157, 183, 255, 0.16);
	color: #e6edff;
}

.lg-island-panel-v2 .li2-section {
	display: flex;
	flex-direction: column;
	gap: 7px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-section-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-section-title {
	color: var(--island-ink-3);
	font-size: 9px;
	font-weight: 700;
	letter-spacing: 0.1em;
	line-height: 1.3;
	text-transform: uppercase;
}

.lg-island-panel-v2 .li2-section-count {
	color: var(--island-ink-3);
	font-size: 9px;
	font-variant-numeric: tabular-nums;
	line-height: 1.3;
}

.lg-island-panel-v2 .li2-section-head--decision .li2-section-title,
.lg-island-panel-v2 .li2-section-count[data-tone="warn"] {
	color: #ffc46b;
}

/* ---- featured active session ---- */
.lg-island-panel-v2 .li2-now {
	position: relative;
	display: flex;
	flex-direction: column;
	gap: 7px;
	width: 100%;
	padding: 12px 14px 12px 16px;
	overflow: hidden;
	border: 0.5px solid rgba(255, 255, 255, 0.1);
	border-radius: 16px;
	background: linear-gradient(135deg, rgba(255, 255, 255, 0.075), rgba(255, 255, 255, 0.018));
	color: var(--island-ink);
	text-align: left;
	cursor: pointer;
	appearance: none;
	transition: background 0.16s ease, border-color 0.16s ease;
}

.lg-island-panel-v2 .li2-now:hover {
	border-color: rgba(255, 255, 255, 0.18);
	background: linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.028));
}

.lg-island-panel-v2 .li2-now::before {
	content: "";
	position: absolute;
	top: 13px;
	bottom: 13px;
	left: 0;
	width: 3px;
	border-radius: 0 3px 3px 0;
	background: var(--island-status-thinking);
}

.lg-island-panel-v2 .li2-now[data-status="tool_running"]::before {
	background: var(--island-status-tool);
}

.lg-island-panel-v2 .li2-now[data-status="failed"]::before,
.lg-island-panel-v2 .li2-now[data-status="cancelled"]::before {
	background: var(--island-status-fail);
}

.lg-island-panel-v2 .li2-now[data-status="awaiting_approval"]::before,
.lg-island-panel-v2 .li2-now[data-status="awaiting_input"]::before {
	background: var(--island-status-wait);
}

.lg-island-panel-v2 .li2-now-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}

.lg-island-panel-v2 .li2-now-kicker {
	color: var(--island-ink-3);
	font-size: 8.5px;
	font-weight: 700;
	letter-spacing: 0.12em;
	line-height: 1.3;
	text-transform: uppercase;
}

.lg-island-panel-v2 .li2-now-status {
	color: color-mix(in srgb, var(--island-accent) 66%, white);
	font-size: 10px;
	font-weight: 600;
	line-height: 1.3;
}

.lg-island-panel-v2 .li2-now-title {
	display: -webkit-box;
	overflow: hidden;
	color: var(--island-ink);
	font-size: 16px;
	font-weight: 650;
	letter-spacing: -0.01em;
	line-height: 1.3;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 2;
}

.lg-island-panel-v2 .li2-now-meta {
	display: flex;
	align-items: center;
	gap: 7px;
	flex-wrap: wrap;
	overflow: hidden;
	color: var(--island-ink-2);
	font-size: 10px;
	line-height: 1.35;
}

.lg-island-panel-v2 .li2-now-tool {
	padding: 1px 5px;
	border-radius: 5px;
	background: rgba(255, 255, 255, 0.07);
	color: var(--island-ink);
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	font-size: 9.5px;
}

.lg-island-panel-v2 .li2-now-context {
	display: flex;
	align-items: center;
	gap: 8px;
	color: var(--island-ink-3);
	font-size: 9px;
}

.lg-island-panel-v2 .li2-now-context-bar {
	flex: 1 1 auto;
	height: 3px;
	overflow: hidden;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.1);
}

.lg-island-panel-v2 .li2-now-context-bar i {
	display: block;
	height: 100%;
	border-radius: inherit;
	background: var(--island-accent);
}

/* ---- compact focus strip (the reminder keeps the full action card) ---- */
.lg-island-panel-v2 .li2-focus {
	display: grid;
	grid-template-columns: 34px minmax(0, 1fr) auto;
	align-items: center;
	gap: 10px;
	padding: 9px 12px;
	border: 0.5px solid rgba(255, 255, 255, 0.08);
	border-radius: 14px;
	background: rgba(255, 255, 255, 0.035);
}

.lg-island-panel-v2 .li2-focus[data-health="green"] {
	--li2-focus-color: #6ee7b7;
}

.lg-island-panel-v2 .li2-focus[data-health="yellow"] {
	--li2-focus-color: #ffc46b;
}

.lg-island-panel-v2 .li2-focus[data-health="red"] {
	--li2-focus-color: #ff8f9e;
}

.lg-island-panel-v2 .li2-focus-ring {
	position: relative;
	display: grid;
	place-items: center;
	width: 34px;
	height: 34px;
	border-radius: 50%;
	background: conic-gradient(var(--li2-focus-color) var(--li2-progress), rgba(255, 255, 255, 0.12) 0);
}

.lg-island-panel-v2 .li2-focus-ring::after {
	content: "";
	position: absolute;
	inset: 3px;
	border-radius: 50%;
	background: #0b1017;
}

.lg-island-panel-v2 .li2-focus-ring span {
	position: relative;
	z-index: 1;
	color: var(--island-ink);
	font-size: 9px;
	font-weight: 700;
	font-variant-numeric: tabular-nums;
}

.lg-island-panel-v2 .li2-focus-copy {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-focus-kicker {
	color: var(--island-ink-3);
	font-size: 8.5px;
	font-weight: 700;
	letter-spacing: 0.1em;
	line-height: 1.3;
	text-transform: uppercase;
}

.lg-island-panel-v2 .li2-focus-time {
	color: var(--island-ink);
	font-size: 14px;
	font-weight: 600;
	font-variant-numeric: tabular-nums;
	line-height: 1.25;
}

.lg-island-panel-v2 .li2-focus-time small {
	margin-left: 4px;
	color: var(--island-ink-3);
	font-size: 9px;
	font-weight: 500;
}

.lg-island-panel-v2 .li2-focus-sub {
	overflow: hidden;
	color: var(--island-ink-3);
	font-size: 9.5px;
	line-height: 1.3;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-focus-restart {
	padding: 4px 6px;
	border: 0;
	border-radius: 6px;
	background: transparent;
	color: var(--island-ink-2);
	font-size: 9.5px;
	cursor: pointer;
	appearance: none;
}

.lg-island-panel-v2 .li2-focus-restart:hover {
	background: rgba(255, 255, 255, 0.08);
	color: var(--island-ink);
}

/* ---- session rows ---- */
.lg-island-panel-v2 .li2-session-list {
	display: flex;
	flex-direction: column;
	border-top: 0.5px solid rgba(255, 255, 255, 0.07);
}

/* Scroll mode is a single tray of conversation cards: every row is a card,
   the panel (not a nested box) is the scroll surface, and clicking a card
   switches to that session. */
.lg-island-panel-v2 .li2-session-list--cards {
	gap: 7px;
	padding: 2px 0 1px;
	border-top: 0;
}

.lg-island-panel-v2 .li2-session-list--cards .li2-session {
	padding: 9px 10px;
	border: 0.5px solid rgba(255, 255, 255, 0.085);
	border-bottom: 0.5px solid rgba(255, 255, 255, 0.085);
	border-radius: 12px;
	background: linear-gradient(180deg, rgba(255, 255, 255, 0.052), rgba(255, 255, 255, 0.028));
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.045);
	transition: border-color 0.16s ease, background 0.16s ease;
}

.lg-island-panel-v2 .li2-session-list--cards .li2-session:hover {
	border-color: rgba(157, 183, 255, 0.22);
	background: linear-gradient(180deg, rgba(157, 183, 255, 0.11), rgba(255, 255, 255, 0.04));
}

.lg-island-panel-v2 .li2-session-list--cards .li2-session:last-child {
	border-bottom: 0.5px solid rgba(255, 255, 255, 0.085);
}

.lg-island-panel-v2 .li2-session-list--cards .li2-session-rail {
	height: 28px;
}

/* ---- scroll deck: one full-height conversation card per viewport ---- */
.lg-island-panel-v2 .li2-deck-section {
	gap: 8px;
}

.lg-island-panel-v2 .li2-deck {
	position: relative;
	height: clamp(232px, 29vh, 244px);
	padding: 1px 2px 10px;
	overflow: hidden;
	overscroll-behavior: contain;
}

.lg-island-panel-v2 .li2-deck[data-tall="true"] {
	height: clamp(300px, 44vh, 368px);
}

.lg-island-panel-v2 .li2-deck-stage {
	position: relative;
	height: 100%;
	perspective: 980px;
	perspective-origin: 50% 50%;
	transform-style: preserve-3d;
}

.lg-island-panel-v2 .li2-deck-face {
	position: absolute;
	inset: 0;
	z-index: 1;
	opacity: 0.28;
	transform: translate3d(0, 58%, -90px) rotateX(-62deg) scale(0.9);
	transform-origin: 50% 50%;
	backface-visibility: hidden;
	pointer-events: none;
	will-change: transform, opacity, filter;
	transition: none;
}

.lg-island-panel-v2 .li2-deck-card {
	position: relative;
	display: flex;
	flex: 0 0 auto;
	flex-direction: column;
	gap: 6px;
	width: 100%;
	height: 100%;
	min-height: 100%;
	padding: 10px 13px 8px 16px;
	overflow: hidden;
	border: 0.5px solid rgba(255, 255, 255, 0.115);
	border-radius: 15px;
	background:
		radial-gradient(120% 90% at 8% 0%, rgba(157, 183, 255, 0.11), transparent 54%),
		linear-gradient(145deg, rgba(255, 255, 255, 0.075), rgba(255, 255, 255, 0.022));
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.055),
		0 8px 24px rgba(0, 0, 0, 0.14);
	color: var(--island-ink);
	text-align: left;
	cursor: pointer;
	scroll-snap-align: start;
	scroll-snap-stop: always;
	appearance: none;
	transition: border-color 0.16s ease, background 0.16s ease;
}

.lg-island-panel-v2 .li2-deck-card > * {
	flex-shrink: 0;
}

.lg-island-panel-v2 .li2-deck-card:hover {
	border-color: rgba(157, 183, 255, 0.3);
	background:
		radial-gradient(120% 90% at 8% 0%, rgba(157, 183, 255, 0.16), transparent 56%),
		linear-gradient(145deg, rgba(255, 255, 255, 0.095), rgba(255, 255, 255, 0.03));
}

.lg-island-panel-v2 .li2-deck-card::before {
	content: "";
	position: absolute;
	top: 12px;
	bottom: 12px;
	left: 0;
	width: 3px;
	border-radius: 0 3px 3px 0;
	background: var(--island-status-thinking);
}

.lg-island-panel-v2 .li2-deck-card[data-status="tool_running"]::before {
	background: var(--island-status-tool);
}

.lg-island-panel-v2 .li2-deck-card[data-status="failed"]::before,
.lg-island-panel-v2 .li2-deck-card[data-status="cancelled"]::before {
	background: var(--island-status-fail);
}

.lg-island-panel-v2 .li2-deck-card[data-status="awaiting_approval"]::before,
.lg-island-panel-v2 .li2-deck-card[data-status="awaiting_input"]::before {
	background: var(--island-status-wait);
}

.lg-island-panel-v2 .li2-deck-head {
	display: flex;
	align-items: center;
	gap: 6px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-deck-index {
	flex: 0 0 auto;
	color: var(--island-ink-3);
	font-size: 8.5px;
	font-variant-numeric: tabular-nums;
	font-weight: 700;
	letter-spacing: 0.06em;
	line-height: 1.3;
}

.lg-island-panel-v2 .li2-deck-head .lg-island-dot {
	width: 6px;
	height: 6px;
	flex: 0 0 auto;
}

.lg-island-panel-v2 .li2-deck-status {
	overflow: hidden;
	color: var(--island-ink-2);
	font-size: 9.5px;
	font-weight: 600;
	line-height: 1.3;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-deck-head-tokens {
	flex: 0 0 auto;
	margin-left: auto;
	color: var(--island-ink-3);
	font-size: 8.5px;
	font-variant-numeric: tabular-nums;
	line-height: 1.3;
}

.lg-island-panel-v2 .li2-deck-title {
	overflow: hidden;
	color: var(--island-ink);
	font-size: 15px;
	font-weight: 650;
	letter-spacing: -0.01em;
	line-height: 1.25;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-deck-summary {
	display: flex;
	align-items: center;
	gap: 6px;
	overflow: hidden;
	min-width: 0;
	color: var(--island-ink-3);
	font-size: 9.5px;
	line-height: 1.3;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-deck-turn {
	flex: 0 0 auto;
}

.lg-island-panel-v2 .li2-deck-now {
	overflow: hidden;
	flex: 0 1 auto;
	padding: 1px 5px;
	border-radius: 5px;
	background: rgba(255, 255, 255, 0.075);
	color: var(--island-ink);
	font-family: inherit;
	font-size: 9px;
	font-weight: 600;
	text-overflow: ellipsis;
}

.lg-island-panel-v2 .li2-deck-sub {
	overflow: hidden;
	min-width: 0;
	text-overflow: ellipsis;
}

.lg-island-panel-v2 .li2-deck-context {
	display: flex;
	align-items: center;
	gap: 7px;
	color: var(--island-ink-3);
	font-size: 8.5px;
	font-variant-numeric: tabular-nums;
	line-height: 1.3;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-deck-bar {
	flex: 1 1 auto;
	height: 3px;
	overflow: hidden;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.1);
}

.lg-island-panel-v2 .li2-deck-bar i {
	display: block;
	height: 100%;
	border-radius: inherit;
	background: var(--island-accent);
}

.lg-island-panel-v2 .li2-deck-metrics {
	display: grid;
	grid-template-columns: repeat(4, minmax(0, 1fr));
	overflow: hidden;
	border: 0.5px solid rgba(255, 255, 255, 0.075);
	border-radius: 9px;
	background: rgba(255, 255, 255, 0.022);
}

.lg-island-panel-v2 .li2-deck-metrics > span {
	display: flex;
	flex-direction: column;
	gap: 1px;
	min-width: 0;
	padding: 5px 7px;
	border-right: 0.5px solid rgba(255, 255, 255, 0.065);
}

.lg-island-panel-v2 .li2-deck-metrics > span:last-child {
	border-right: 0;
}

.lg-island-panel-v2 .li2-deck-metrics small {
	overflow: hidden;
	color: var(--island-ink-3);
	font-size: 8px;
	font-weight: 500;
	line-height: 1.2;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-deck-metrics b {
	overflow: hidden;
	color: var(--island-ink);
	font-size: 11px;
	font-variant-numeric: tabular-nums;
	font-weight: 650;
	line-height: 1.2;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-deck-steps {
	display: flex;
	flex-direction: column;
	gap: 4px;
}

.lg-island-panel-v2 .li2-deck-step,
.lg-island-panel-v2 .li2-deck-approval {
	display: grid;
	grid-template-columns: 42px minmax(0, 1fr);
	gap: 6px;
	align-items: start;
	min-width: 0;
}

.lg-island-panel-v2 .li2-deck-label {
	padding-top: 1px;
	color: var(--island-ink-3);
	font-size: 8px;
	font-weight: 650;
	letter-spacing: 0.05em;
	line-height: 1.3;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-deck-copy {
	display: flex;
	flex-direction: column;
	gap: 1px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-deck-copy b {
	overflow: hidden;
	color: var(--island-ink-2);
	font-family: inherit;
	font-size: 9.5px;
	font-weight: 600;
	line-height: 1.3;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-deck-copy small {
	overflow: hidden;
	color: var(--island-ink-3);
	font-size: 8.5px;
	line-height: 1.3;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-deck-step--now .li2-deck-copy b {
	color: color-mix(in srgb, var(--island-accent) 70%, white);
}

.lg-island-panel-v2 .li2-deck-approval .li2-deck-copy b {
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.lg-island-panel-v2 .li2-deck-approval {
	padding: 5px 7px;
	border: 0.5px solid rgba(255, 255, 255, 0.07);
	border-radius: 8px;
	background: rgba(255, 255, 255, 0.025);
}

.lg-island-panel-v2 .li2-deck-approval[data-pending="true"] {
	border-color: rgba(255, 196, 107, 0.26);
	background: rgba(255, 196, 107, 0.07);
}

.lg-island-panel-v2 .li2-deck-approval[data-pending="true"] .li2-deck-label {
	color: #ffc46b;
}

.lg-island-panel-v2 .li2-deck-foot {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	margin-top: auto;
	padding-top: 1px;
	color: var(--island-ink-3);
	font-size: 8px;
	line-height: 1.3;
}

.lg-island-panel-v2 .li2-deck-hint {
	flex: 0 0 auto;
	color: var(--island-ink-3);
}

@media (max-width: 430px) {
	.lg-island-panel-v2 .li2-deck {
		height: clamp(238px, 31vh, 252px);
	}

	.lg-island-panel-v2 .li2-deck[data-tall="true"] {
		height: clamp(300px, 52vh, 390px);
	}

	.lg-island-panel-v2 .li2-deck-card {
		padding-right: 10px;
	}

	.lg-island-panel-v2 .li2-deck-metrics > span {
		padding: 5px 5px;
	}
}



/* ---- console strip: clock, date, peak, balance, weather, usage ---- */
.lg-island-panel-v2 .li2-head.li2-console {
	display: grid;
	grid-template-columns: minmax(0, 1fr) auto;
	align-items: center;
	gap: 12px;
	padding: 9px 14px 9px 16px;
}

.lg-island-panel-v2 .li2-console-main {
	display: flex;
	align-items: center;
	gap: 12px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-console-clock {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-console-clock b {
	color: var(--island-ink);
	font-size: 25px;
	font-variant-numeric: tabular-nums;
	font-weight: 600;
	letter-spacing: -0.025em;
	line-height: 1;
}

.lg-island-panel-v2 .li2-console-date {
	display: flex;
	align-items: center;
	gap: 7px;
	overflow: hidden;
	color: var(--island-ink-3);
	font-size: 9px;
	line-height: 1.3;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-console-date span {
	overflow: hidden;
	text-overflow: ellipsis;
}

.lg-island-panel-v2 .li2-console-date em {
	color: var(--island-ink-3);
	font-style: normal;
	opacity: 0.82;
}

.lg-island-panel-v2 .li2-console-chips {
	display: flex;
	align-items: center;
	gap: 5px;
	flex-wrap: wrap;
	min-width: 0;
}

.lg-island-panel-v2 .li2-chip {
	overflow: hidden;
	max-width: 150px;
	padding: 2px 7px;
	border: 0.5px solid rgba(255, 255, 255, 0.07);
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.045);
	color: var(--island-ink-2);
	font-size: 8.5px;
	font-variant-numeric: tabular-nums;
	line-height: 1.5;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-chip--peak[data-peak="true"] {
	border-color: rgba(255, 196, 107, 0.24);
	background: rgba(255, 196, 107, 0.08);
	color: #ffc46b;
}

.lg-island-panel-v2 .li2-chip--peak[data-peak="false"] {
	border-color: rgba(121, 211, 176, 0.22);
	background: rgba(121, 211, 176, 0.07);
	color: #8ad9bb;
}

.lg-island-panel-v2 .li2-console-sub {
	display: flex;
	align-items: center;
	gap: 8px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-weather {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	overflow: hidden;
	max-width: 150px;
	color: var(--island-ink-2);
	font-size: 9px;
	font-variant-numeric: tabular-nums;
	line-height: 1.3;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-weather i {
	font-size: 12px;
	font-style: normal;
	line-height: 1;
}

.lg-island-panel-v2 .li2-live {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	overflow: hidden;
	max-width: 150px;
	color: var(--island-ink-3);
	font-size: 8.5px;
	line-height: 1.3;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-live i {
	width: 5px;
	height: 5px;
	flex: 0 0 auto;
	border-radius: 50%;
	background: var(--island-status-tool);
	box-shadow: 0 0 0 2px color-mix(in srgb, var(--island-status-tool) 14%, transparent);
}

.lg-island-panel-v2 .li2-live[data-live="false"] i {
	background: var(--island-status-wait);
	box-shadow: 0 0 0 2px color-mix(in srgb, var(--island-status-wait) 14%, transparent);
}

.lg-island-panel-v2 .li2-console .li2-close {
	flex: 0 0 auto;
}

/* ---- step diff: opened by clicking 上一步 / 这一步 ---- */
.lg-island-panel-v2 .li2-deck-step[data-detail="true"] {
	padding: 3px 5px;
	margin: -3px -5px;
	border-radius: 7px;
	cursor: zoom-in;
	transition: background 0.15s ease;
}

.lg-island-panel-v2 .li2-deck-step[data-detail="true"]:hover,
.lg-island-panel-v2 .li2-deck-step[data-detail="true"]:focus-visible {
	background: rgba(157, 183, 255, 0.1);
	outline: none;
}

.lg-island-panel-v2 .li2-deck-step[data-detail="true"] .li2-deck-copy small {
	text-decoration: underline dotted rgba(157, 183, 255, 0.5);
	text-underline-offset: 2px;
}

.lg-island-panel-v2 .li2-deck-diff {
	position: absolute;
	inset: 0;
	z-index: 6;
	display: flex;
	flex-direction: column;
	gap: 5px;
	padding: 9px 11px 8px;
	border-radius: inherit;
	background: linear-gradient(180deg, rgba(11, 15, 23, 0.98), rgba(8, 11, 17, 0.995));
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
	cursor: default;
}

.lg-island-panel-v2 .li2-deck-diff-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 8px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-deck-diff-head > div {
	display: flex;
	flex-direction: column;
	gap: 1px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-deck-diff-head b {
	color: var(--island-ink);
	font-size: 10px;
	font-weight: 650;
	line-height: 1.3;
}

.lg-island-panel-v2 .li2-deck-diff-head small {
	overflow: hidden;
	color: var(--island-ink-3);
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	font-size: 8px;
	line-height: 1.3;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-deck-diff-close {
	display: grid;
	place-items: center;
	flex: 0 0 auto;
	width: 18px;
	height: 18px;
	padding: 0;
	border: 0.5px solid rgba(255, 255, 255, 0.08);
	border-radius: 6px;
	background: rgba(255, 255, 255, 0.05);
	color: var(--island-ink-3);
	font-size: 12px;
	line-height: 1;
	cursor: pointer;
	appearance: none;
}

.lg-island-panel-v2 .li2-deck-diff-close:hover {
	color: var(--island-ink);
	background: rgba(255, 255, 255, 0.12);
}

.lg-island-panel-v2 .li2-deck-diff-body {
	flex: 1 1 auto;
	overflow-y: auto;
	overscroll-behavior: contain;
	margin: 0 -4px;
	padding: 0 4px;
	font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
	font-size: 8px;
	line-height: 1.6;
	scrollbar-width: thin;
}

.lg-island-panel-v2 .li2-diff-line {
	display: grid;
	grid-template-columns: 10px minmax(0, 1fr);
	gap: 4px;
	min-width: 0;
	color: var(--island-ink-2);
	white-space: pre-wrap;
	overflow-wrap: anywhere;
}

.lg-island-panel-v2 .li2-diff-line[data-type="add"] {
	background: rgba(88, 196, 142, 0.12);
	color: #b9e9d0;
}

.lg-island-panel-v2 .li2-diff-line[data-type="del"] {
	background: rgba(255, 107, 107, 0.11);
	color: #ffc2c2;
}

.lg-island-panel-v2 .li2-diff-line[data-type="same"] {
	color: var(--island-ink-3);
}

.lg-island-panel-v2 .li2-diff-line[data-type="gap"] {
	justify-content: center;
	color: var(--island-ink-3);
	opacity: 0.55;
}

.lg-island-panel-v2 .li2-diff-mark {
	text-align: center;
	font-weight: 700;
	user-select: none;
}

.lg-island-panel-v2 .li2-diff-line code {
	font: inherit;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
}

.lg-island-panel-v2 .li2-deck-diff-foot {
	display: flex;
	align-items: center;
	gap: 10px;
	flex: 0 0 auto;
	color: var(--island-ink-3);
	font-size: 8px;
	line-height: 1.3;
}

.lg-island-panel-v2 .li2-deck-diff-foot [data-type="add"] {
	color: #8ad9bb;
}

.lg-island-panel-v2 .li2-deck-diff-foot [data-type="del"] {
	color: #ff9f9f;
}

@media (max-width: 720px) {
	.lg-island-panel-v2 .li2-head.li2-console {
		grid-template-columns: minmax(0, 1fr);
		gap: 6px;
	}

	.lg-island-panel-v2 .li2-console-sub {
		justify-content: flex-end;
	}

	.lg-island-panel-v2 .li2-console-clock b {
		font-size: 22px;
	}
}

@media (max-width: 430px) {
	.lg-island-panel-v2 .li2-console-chips {
		gap: 4px;
	}

	.lg-island-panel-v2 .li2-chip {
		max-width: 118px;
		font-size: 8px;
	}
}

.lg-island-panel-v2 .li2-session {
	display: grid;
	grid-template-columns: 3px minmax(0, 1fr) auto;
	align-items: center;
	gap: 10px;
	width: 100%;
	padding: 8px 3px;
	border: 0;
	border-bottom: 0.5px solid rgba(255, 255, 255, 0.065);
	border-radius: 0;
	background: transparent;
	color: var(--island-ink);
	text-align: left;
	cursor: pointer;
	appearance: none;
}

.lg-island-panel-v2 .li2-session:hover {
	background: rgba(255, 255, 255, 0.035);
}

.lg-island-panel-v2 .li2-session:last-child {
	border-bottom: 0;
}

.lg-island-panel-v2 .li2-session-rail {
	width: 3px;
	height: 24px;
	border-radius: 999px;
	background: var(--island-ink-3);
	justify-self: start;
}

.lg-island-panel-v2 .li2-session[data-status="thinking"] .li2-session-rail {
	background: var(--island-status-thinking);
}

.lg-island-panel-v2 .li2-session[data-status="tool_running"] .li2-session-rail {
	background: var(--island-status-tool);
}

.lg-island-panel-v2 .li2-session[data-status="failed"] .li2-session-rail,
.lg-island-panel-v2 .li2-session[data-status="cancelled"] .li2-session-rail {
	background: var(--island-status-fail);
}

.lg-island-panel-v2 .li2-session[data-status="awaiting_approval"] .li2-session-rail,
.lg-island-panel-v2 .li2-session[data-status="awaiting_input"] .li2-session-rail {
	background: var(--island-status-wait);
}

.lg-island-panel-v2 .li2-session-copy {
	display: flex;
	flex-direction: column;
	gap: 3px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-session-line {
	display: flex;
	align-items: center;
	gap: 6px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-session-title {
	overflow: hidden;
	min-width: 0;
	color: var(--island-ink);
	font-size: 12px;
	font-weight: 600;
	line-height: 1.3;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-tag {
	flex: 0 0 auto;
	padding: 0 5px;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.08);
	color: var(--island-ink-2);
	font-size: 8px;
	font-weight: 500;
	line-height: 1.5;
}

.lg-island-panel-v2 .li2-tag[data-tone="accent"] {
	background: rgba(157, 183, 255, 0.16);
	color: #c4d3ff;
}

.lg-island-panel-v2 .li2-session-meta {
	display: flex;
	align-items: center;
	gap: 6px;
	overflow: hidden;
	color: var(--island-ink-3);
	font-size: 9.5px;
	line-height: 1.3;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-session-status {
	color: var(--island-ink-2);
}

.lg-island-panel-v2 .li2-session[data-status="tool_running"] .li2-session-status {
	color: var(--island-status-tool);
}

.lg-island-panel-v2 .li2-session[data-status="thinking"] .li2-session-status {
	color: var(--island-status-thinking);
}

.lg-island-panel-v2 .li2-session-tool {
	overflow: hidden;
	max-width: 150px;
	font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	font-size: 9px;
	text-overflow: ellipsis;
}

.lg-island-panel-v2 .li2-session-ctx {
	display: flex;
	flex-direction: column;
	align-items: flex-end;
	gap: 3px;
	min-width: 38px;
	color: var(--island-ink-3);
	font-size: 9px;
	font-variant-numeric: tabular-nums;
	line-height: 1.2;
}

.lg-island-panel-v2 .li2-ctx-bar {
	width: 38px;
	height: 3px;
	overflow: hidden;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.1);
}

.lg-island-panel-v2 .li2-ctx-bar i {
	display: block;
	height: 100%;
	border-radius: inherit;
	background: var(--island-accent);
}

.lg-island-panel-v2 .li2-idle-toggle {
	display: flex;
	align-items: center;
	gap: 6px;
	width: 100%;
	padding: 7px 3px 2px;
	border: 0;
	background: transparent;
	color: var(--island-ink-3);
	font-size: 9.5px;
	text-align: left;
	cursor: pointer;
	appearance: none;
}

.lg-island-panel-v2 .li2-idle-toggle:hover {
	color: var(--island-ink-2);
}

.lg-island-panel-v2 .li2-idle-mark {
	width: 10px;
	font-size: 12px;
	line-height: 1;
	text-align: center;
}

.lg-island-panel-v2 .li2-idle-action {
	margin-left: auto;
	color: var(--island-ink-3);
	font-size: 9px;
}

.lg-island-panel-v2 .li2-session-list--idle {
	margin-top: 2px;
	border-top: 0.5px solid rgba(255, 255, 255, 0.05);
}

.lg-island-panel-v2 .li2-empty {
	margin: 0;
	padding: 10px 3px;
	color: var(--island-ink-3);
	font-size: 10px;
}

/* ---- decision cards: keep every control, reduce their visual weight ---- */
.lg-island-panel-v2 .li2-decisions {
	display: flex;
	flex-direction: column;
	gap: 8px;
}

.lg-island-panel-v2 .lg-island-action {
	gap: 7px;
	padding: 11px 12px;
	border: 0.5px solid rgba(255, 196, 107, 0.3);
	border-radius: 14px;
	background: linear-gradient(135deg, rgba(240, 160, 60, 0.1), rgba(240, 160, 60, 0.02)), rgba(20, 24, 32, 0.86);
	color: var(--island-ink);
}

.lg-island-panel-v2 .lg-island-action[data-tone="question"] {
	border-color: rgba(157, 183, 255, 0.32);
	background: linear-gradient(135deg, rgba(91, 157, 255, 0.1), rgba(91, 157, 255, 0.02)), rgba(20, 24, 32, 0.86);
}

.lg-island-panel-v2 .lg-island-action[data-tone="focus"] {
	border-color: rgba(157, 183, 255, 0.32);
	background: linear-gradient(135deg, rgba(93, 126, 255, 0.12), rgba(93, 126, 255, 0.02)), rgba(20, 24, 32, 0.86);
}

.lg-island-panel-v2 .lg-island-action-head strong,
.lg-island-panel-v2 .lg-island-card-head strong {
	color: var(--island-ink);
	font-size: 11.5px;
}

.lg-island-panel-v2 .lg-island-action-detail {
	color: var(--island-ink-2);
	font-size: 11px;
	line-height: 1.5;
}

.lg-island-panel-v2 .lg-island-action-id {
	color: var(--island-ink-3);
	font-size: 9px;
}

.lg-island-panel-v2 .lg-island-note {
	color: var(--island-ink-3);
	font-size: 9.5px;
}

.lg-island-panel-v2 .lg-island-question-text {
	color: var(--island-ink);
	font-size: 11.5px;
}

.lg-island-panel-v2 .lg-island-question-header {
	color: var(--island-ink-3);
	font-size: 9px;
}

.lg-island-panel-v2 .lg-island-btn,
.lg-island-panel-v2 .lg-island-option {
	color: var(--island-ink);
}

.lg-island-panel-v2 .lg-island-btn {
	min-height: 26px;
	padding: 4px 9px;
	border-color: rgba(255, 255, 255, 0.16);
	background: rgba(255, 255, 255, 0.07);
	font-size: 10.5px;
}

.lg-island-panel-v2 .lg-island-btn:hover {
	border-color: rgba(255, 255, 255, 0.26);
	background: rgba(255, 255, 255, 0.11);
}

.lg-island-panel-v2 .lg-island-btn[data-variant="primary"] {
	border-color: transparent;
	background: #6f8dff;
	color: #fff;
}

.lg-island-panel-v2 .lg-island-btn[data-variant="danger"] {
	border-color: rgba(255, 143, 158, 0.5);
	background: rgba(224, 91, 91, 0.15);
	color: #ffb3b3;
}

.lg-island-panel-v2 .lg-island-option {
	border-color: rgba(255, 255, 255, 0.14);
	background: rgba(255, 255, 255, 0.06);
	font-size: 10px;
}

.lg-island-panel-v2 .lg-island-option[data-on="true"] {
	border-color: #9db7ff;
	background: rgba(157, 183, 255, 0.18);
	color: #d5e0ff;
}

.lg-island-panel-v2 .lg-island-input {
	border-color: rgba(255, 255, 255, 0.16);
	background: rgba(0, 0, 0, 0.22);
	color: var(--island-ink);
}

.lg-island-panel-v2 .lg-island-input::placeholder {
	color: var(--island-ink-3);
}

.lg-island-panel-v2 .lg-island-input:focus {
	border-color: #9db7ff;
	box-shadow: 0 0 0 2px rgba(157, 183, 255, 0.16);
}

/* ---- runtime tabs replace the stacked runtime cards ---- */
.lg-island-panel-v2 .li2-runtime {
	display: flex;
	flex-direction: column;
	gap: 8px;
}

.lg-island-panel-v2 .li2-tabs {
	display: flex;
	gap: 2px;
	padding: 3px;
	border: 0.5px solid rgba(255, 255, 255, 0.07);
	border-radius: 11px;
	background: rgba(0, 0, 0, 0.22);
}

.lg-island-panel-v2 .li2-tab {
	flex: 1 1 0;
	min-width: 0;
	height: 26px;
	padding: 0 6px;
	overflow: hidden;
	border: 0;
	border-radius: 8px;
	background: transparent;
	color: var(--island-ink-3);
	font-size: 10px;
	font-weight: 600;
	line-height: 26px;
	text-overflow: ellipsis;
	white-space: nowrap;
	cursor: pointer;
	appearance: none;
	transition: background 0.16s ease, color 0.16s ease;
}

.lg-island-panel-v2 .li2-tab:hover {
	color: var(--island-ink-2);
}

.lg-island-panel-v2 .li2-tab[data-active="true"] {
	background: rgba(255, 255, 255, 0.09);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
	color: var(--island-ink);
}

.lg-island-panel-v2 .li2-runtime-body {
	min-height: 148px;
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-card {
	gap: 6px;
	padding: 10px 11px;
	border-color: rgba(255, 255, 255, 0.07);
	border-radius: 14px;
	background: rgba(255, 255, 255, 0.035);
	color: var(--island-ink);
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-card-head {
	justify-content: flex-end;
	min-height: 0;
	margin: 0;
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-card-head > strong {
	display: none;
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-metrics {
	gap: 6px;
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-metric {
	gap: 1px;
	padding: 7px 8px;
	border-radius: 9px;
	background: rgba(255, 255, 255, 0.035);
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-metric span {
	color: var(--island-ink-3);
	font-size: 8.5px;
	letter-spacing: 0.06em;
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-metric strong {
	color: var(--island-ink);
	font-size: 14px;
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-metric small {
	color: var(--island-ink-3);
	font-size: 8.5px;
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-context-text {
	color: var(--island-ink-3);
	font-size: 9px;
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-bar {
	background: rgba(255, 255, 255, 0.1);
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-bar > span {
	background: var(--island-accent);
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-cap-title {
	color: var(--island-ink-3);
	font-size: 8.5px;
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-cap-item {
	color: var(--island-ink-2);
	font-size: 10px;
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-cap-line {
	color: var(--island-ink-3);
	font-size: 9px;
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-note {
	color: var(--island-ink-3);
	font-size: 9px;
}

.lg-island-panel-v2 .li2-runtime-body .lg-island-error {
	color: #ffb3b3;
	font-size: 10px;
}

/* ---- footer ---- */
.lg-island-panel-v2 .li2-foot {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 4px 10px;
	flex: 0 0 auto;
	padding: 9px 16px 12px;
	border-top: 0.5px solid rgba(255, 255, 255, 0.07);
	color: var(--island-ink-3);
	font-size: 9px;
	line-height: 1.35;
}

.lg-island-panel-v2 .li2-foot-host {
	color: var(--island-ink-2);
}

.lg-island-panel-v2 .li2-foot-focus {
	margin-left: auto;
	color: var(--island-ink-3);
}

@media (max-width: 430px) {
	.lg-island-panel-v2 .li2-head {
		padding: 10px 12px 8px;
	}

	.lg-island-panel-v2 .li2-body {
		padding: 10px 12px 12px;
	}

	.lg-island-panel-v2 .li2-brand-sub {
		max-width: 130px;
	}

	.lg-island-panel-v2 .li2-stat {
		padding: 3px 6px;
	}

	.lg-island-panel-v2 .li2-now-title {
		font-size: 15px;
	}

	.lg-island-panel-v2 .li2-session {
		grid-template-columns: 3px minmax(0, 1fr);
	}

	.lg-island-panel-v2 .li2-session-ctx {
		display: none;
	}

	.lg-island-panel-v2 .li2-runtime-body .lg-island-metrics {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
}

@media (prefers-reduced-motion: reduce) {
	.lg-island-panel-v2 .li2-close,
	.lg-island-panel-v2 .li2-now,
	.lg-island-panel-v2 .li2-tab {
		transition: none;
	}
}

.lg-island-root[data-material][data-lowfx="true"] .lg-island-panel {
	-webkit-backdrop-filter: none;
	backdrop-filter: none;
}


/* ---- v8 console: the concept's large clock, date block, stat stack ---- */
.lg-island-panel-v2 .li2-head.li2-console {
	position: relative;
	display: flex;
	flex-direction: column;
	align-items: stretch;
	gap: 7px;
	padding: 11px 14px 8px 17px;
	overflow: visible;
}

.lg-island-panel-v2 .li2-console-main {
	display: flex;
	align-items: flex-end;
	justify-content: space-between;
	gap: 14px;
	width: 100%;
	min-width: 0;
}

.lg-island-panel-v2 .li2-console-clock {
	display: flex;
	flex-direction: column;
	/* 列内最宽的是日期行;flex-end 会把较窄的时钟右对齐,在左侧留出空玻璃。
	   时钟与日期行都从左内边距起排。 */
	align-items: flex-start;
	gap: 11px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-console-clock > b {
	flex: 0 0 auto;
	color: var(--island-ink);
	font-size: 38px;
	font-variant-numeric: tabular-nums;
	font-weight: 300;
	letter-spacing: -0.045em;
	line-height: 0.86;
	text-shadow: 0 1px 0 rgba(255, 255, 255, 0.08);
}

.lg-island-panel-v2 .li2-console-date {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	align-items: baseline;
	gap: 0;
	min-width: 0;
	padding: 0 0 2px;
	border: 0;
	border-radius: 7px;
	background: transparent;
	color: var(--island-ink-2);
	cursor: pointer;
	font-family: inherit;
	text-align: left;
	transition: background 0.15s ease;
}

.lg-island-panel-v2 .li2-console-date:hover,
.lg-island-panel-v2 .li2-console-date:focus-visible {
	background: rgba(255, 255, 255, 0.055);
	outline: none;
}

.lg-island-panel-v2 .li2-console-date span {
	overflow: hidden;
	font-size: 10.5px;
	line-height: 1.25;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-console-date .li2-console-week {
	color: var(--island-ink-3);
	font-size: 9.5px;
	font-weight: 500;
}

.lg-island-panel-v2 .li2-console-date em {
	grid-column: 1 / -1;
	color: var(--island-ink-3);
	font-size: 8.5px;
	font-style: normal;
	opacity: 0.9;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-console-stat {
	display: flex;
	flex-direction: column;
	align-items: flex-end;
	gap: 4px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-console-chips {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	gap: 5px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-chip {
	max-width: none;
	font-size: 8.5px;
}

.lg-island-panel-v2 .li2-chip--balance {
	border-color: rgba(255, 255, 255, 0.09);
	background: rgba(255, 255, 255, 0.038);
}

.lg-island-panel-v2 .li2-console-weather-row {
	display: flex;
	align-items: center;
	justify-content: flex-end;
	gap: 8px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-console-used {
	overflow: hidden;
	color: var(--island-ink-3);
	font-size: 8.5px;
	font-variant-numeric: tabular-nums;
	line-height: 1.2;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 button.li2-weather {
	max-width: none;
	padding: 2px 7px;
	border: 0.5px solid rgba(255, 255, 255, 0.075);
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.045);
	color: var(--island-ink-2);
	cursor: pointer;
	font-family: inherit;
	font-size: 9px;
	transition: background 0.15s ease, border-color 0.15s ease;
}

.lg-island-panel-v2 button.li2-weather:hover,
.lg-island-panel-v2 button.li2-weather:focus-visible {
	border-color: rgba(157, 183, 255, 0.3);
	background: rgba(157, 183, 255, 0.1);
	outline: none;
}

.lg-island-panel-v2 .li2-weather em {
	color: var(--island-ink-3);
	font-size: 8px;
	font-style: normal;
}

.lg-island-panel-v2 .li2-weather--none {
	color: var(--island-ink-3);
	font-size: 8.5px;
}

.lg-island-panel-v2 .li2-console-sub {
	display: flex;
	align-items: center;
	justify-content: space-between;
	width: 100%;
	min-width: 0;
	padding-top: 1px;
}

.lg-island-panel-v2 .li2-calendar,
.lg-island-panel-v2 .li2-forecast {
	position: absolute;
	top: calc(100% + 6px);
	left: 12px;
	z-index: 30;
	width: min(330px, calc(100% - 24px));
	padding: 11px 11px 9px;
	border: 0.5px solid rgba(255, 255, 255, 0.14);
	border-radius: 15px;
	background: rgba(13, 18, 27, 0.94);
	box-shadow:
		0 18px 50px rgba(0, 0, 0, 0.55),
		0 2px 10px rgba(0, 0, 0, 0.32),
		inset 0 1px 0 rgba(255, 255, 255, 0.1);
	-webkit-backdrop-filter: blur(26px) saturate(1.2);
	backdrop-filter: blur(26px) saturate(1.2);
	animation: li2-pop 0.16s ease-out;
}

@keyframes li2-pop {
	from { opacity: 0; transform: translateY(-4px) scale(0.985); }
	to { opacity: 1; transform: none; }
}

.lg-island-panel-v2 .li2-cal-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	margin-bottom: 7px;
}

.lg-island-panel-v2 .li2-cal-head b {
	color: var(--island-ink);
	font-size: 12px;
	font-weight: 650;
	letter-spacing: -0.01em;
}

.lg-island-panel-v2 .li2-cal-nav {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 22px;
	height: 22px;
	padding: 0;
	border: 0;
	border-radius: 7px;
	background: rgba(255, 255, 255, 0.05);
	color: var(--island-ink-2);
	cursor: pointer;
	font-family: inherit;
	font-size: 14px;
	line-height: 1;
	transition: background 0.15s ease;
}

.lg-island-panel-v2 .li2-cal-nav:hover {
	background: rgba(255, 255, 255, 0.11);
}

.lg-island-panel-v2 .li2-cal-week {
	display: grid;
	grid-template-columns: repeat(7, minmax(0, 1fr));
	gap: 1px;
	margin-bottom: 2px;
	color: var(--island-ink-3);
	font-size: 7.5px;
	text-align: center;
}

.lg-island-panel-v2 .li2-cal-grid {
	display: grid;
	grid-template-columns: repeat(7, minmax(0, 1fr));
	gap: 1px;
}

.lg-island-panel-v2 .li2-cal-day {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 0;
	height: 31px;
	min-width: 0;
	padding: 2px 0 1px;
	border: 0;
	border-radius: 7px;
	background: transparent;
	color: var(--island-ink-2);
	cursor: pointer;
	font-family: inherit;
	transition: background 0.12s ease, color 0.12s ease;
}

.lg-island-panel-v2 .li2-cal-day:hover {
	background: rgba(255, 255, 255, 0.07);
}

.lg-island-panel-v2 .li2-cal-day b {
	font-size: 10px;
	font-variant-numeric: tabular-nums;
	font-weight: 500;
	line-height: 1.05;
}

.lg-island-panel-v2 .li2-cal-day small {
	overflow: hidden;
	max-width: 100%;
	color: var(--island-ink-3);
	font-size: 6px;
	line-height: 1.05;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-cal-day[data-outside="true"] {
	opacity: 0.3;
}

.lg-island-panel-v2 .li2-cal-day[data-weekend="true"] b {
	color: #ffc46b;
}

.lg-island-panel-v2 .li2-cal-day[data-today="true"] {
	box-shadow: inset 0 0 0 1px rgba(157, 183, 255, 0.55);
}

.lg-island-panel-v2 .li2-cal-day[data-selected="true"] {
	background: rgba(157, 183, 255, 0.22);
	color: #fff;
	box-shadow: inset 0 0 0 1px rgba(157, 183, 255, 0.4);
}

.lg-island-panel-v2 .li2-cal-day[data-selected="true"] small {
	color: rgba(255, 255, 255, 0.7);
}

.lg-island-panel-v2 .li2-cal-foot {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	margin-top: 7px;
	padding-top: 6px;
	border-top: 0.5px solid rgba(255, 255, 255, 0.08);
	color: var(--island-ink-3);
	font-size: 8px;
}

.lg-island-panel-v2 .li2-cal-today {
	padding: 2px 6px;
	border: 0;
	border-radius: 6px;
	background: rgba(157, 183, 255, 0.12);
	color: #b9cbff;
	cursor: pointer;
	font-family: inherit;
	font-size: 8.5px;
}

.lg-island-panel-v2 .li2-forecast {
	left: auto;
	right: 12px;
	width: min(348px, calc(100% - 24px));
	padding: 11px 12px 9px;
}

.lg-island-panel-v2 .li2-forecast-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 8px;
	margin-bottom: 3px;
}

.lg-island-panel-v2 .li2-forecast-head b {
	display: block;
	color: var(--island-ink);
	font-size: 12px;
	font-weight: 650;
	line-height: 1.3;
}

.lg-island-panel-v2 .li2-forecast-head small {
	display: block;
	margin-top: 1px;
	color: var(--island-ink-3);
	font-size: 8px;
}

.lg-island-panel-v2 .li2-forecast-now {
	display: flex;
	align-items: center;
	gap: 9px;
	padding: 7px 2px 8px;
	border-bottom: 0.5px solid rgba(255, 255, 255, 0.08);
}

.lg-island-panel-v2 .li2-forecast-now > i {
	flex: 0 0 auto;
	font-size: 24px;
	font-style: normal;
	line-height: 1;
}

.lg-island-panel-v2 .li2-forecast-now > b {
	flex: 0 0 auto;
	color: var(--island-ink);
	font-size: 26px;
	font-variant-numeric: tabular-nums;
	font-weight: 300;
	letter-spacing: -0.04em;
	line-height: 1;
}

.lg-island-panel-v2 .li2-forecast-now > div {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.lg-island-panel-v2 .li2-forecast-now span {
	overflow: hidden;
	color: var(--island-ink-2);
	font-size: 8.5px;
	line-height: 1.3;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-forecast-now small {
	overflow: hidden;
	color: var(--island-ink-3);
	font-size: 8px;
	line-height: 1.3;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-forecast-days {
	display: flex;
	flex-direction: column;
	gap: 1px;
	margin-top: 5px;
}

.lg-island-panel-v2 .li2-forecast-day {
	display: grid;
	grid-template-columns: 56px 22px 34px 30px minmax(0, 1fr);
	align-items: center;
	gap: 3px;
	padding: 4px 5px;
	border-radius: 7px;
	color: var(--island-ink-2);
	font-variant-numeric: tabular-nums;
}

.lg-island-panel-v2 .li2-forecast-day[data-today="true"] {
	background: rgba(255, 255, 255, 0.045);
}

.lg-island-panel-v2 .li2-forecast-day i {
	font-size: 13px;
	font-style: normal;
	line-height: 1;
	text-align: center;
}

.lg-island-panel-v2 .li2-forecast-name {
	overflow: hidden;
	color: var(--island-ink-2);
	font-size: 9px;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-forecast-day b {
	font-size: 10px;
	font-weight: 600;
	text-align: right;
}

.lg-island-panel-v2 .li2-forecast-day small {
	color: var(--island-ink-3);
	font-size: 9px;
	text-align: right;
}

.lg-island-panel-v2 .li2-forecast-day em {
	overflow: hidden;
	color: #9db7ff;
	font-size: 8px;
	font-style: normal;
	text-align: right;
	white-space: nowrap;
}

.lg-island-panel-v2 .li2-forecast-empty {
	padding: 14px 4px;
	color: var(--island-ink-3);
	font-size: 9px;
	text-align: center;
}

.lg-island-panel-v2 .li2-deck-head-left {
	flex: 0 0 auto;
	color: var(--island-ink-3);
	font-size: 8.5px;
	font-variant-numeric: tabular-nums;
	line-height: 1.3;
}

.lg-island-panel-v2 .li2-deck-metrics {
	grid-template-columns: repeat(5, minmax(0, 1fr));
}

@media (max-width: 430px) {
	.lg-island-panel-v2 .li2-head.li2-console {
		padding: 9px 11px 7px 13px;
	}

	.lg-island-panel-v2 .li2-console-main {
		gap: 9px;
	}

	.lg-island-panel-v2 .li2-console-clock {
		gap: 8px;
	}

	.lg-island-panel-v2 .li2-console-clock > b {
		font-size: 30px;
	}

	.lg-island-panel-v2 .li2-console-date span {
		font-size: 9.5px;
	}

	.lg-island-panel-v2 .li2-console-date .li2-console-week {
		font-size: 8.5px;
	}

	.lg-island-panel-v2 .li2-console-used {
		display: none;
	}

	.lg-island-panel-v2 .li2-calendar,
	.lg-island-panel-v2 .li2-forecast {
		left: 8px;
		right: 8px;
		width: auto;
	}

	.lg-island-panel-v2 .li2-deck-metrics > span {
		padding: 5px 4px;
	}

	.lg-island-panel-v2 .li2-deck-metrics small {
		font-size: 7.5px;
	}

	/* dsh-claude-style adapter: while the skin's stamp is on <body>, its
	   wallpaper protocol paints the canvas-colour mask on body::after over our
	   wallpaper layers (see 22-claude-style.js). Our sheen owns the same
	   pseudo-element; stand it down so the mask owns it alone and sits directly
	   on the wallpaper. */
	html[data-lg-claude-style="on"] body::after {
		display: none !important;
	}
}

/* ---------------------------------------------------------------------------
   Dynamic Island — Python 版视觉对齐（v.26.12.13）
   借鉴 E:\DynamicIsland 的 QPainter 配方：扁平深墨玻璃 rgb(25 25 25) +
   顶部高光渐变 + 1px 白描边(15%) + 鼠标跟随光晕 + 系统蓝呼吸光点。
   材质系统不砍：玻璃浓度 / 高光 / 颗粒 / 模糊 / 饱和仍由滑杆驱动。
--------------------------------------------------------------------------- */
.lg-island-root {
	--island-glass: rgb(25 25 25 / var(--island-glass-pct, 66%));
	--island-glass-strong: rgb(25 25 25 / var(--island-glass-strong-pct, 76%));
	--island-mx: -80px;
	--island-my: -80px;
}

/* 胶囊：鼠标光晕 + 顶部高光 + 颗粒 + 深墨底色；外阴影压掉，只留白描边 */
.lg-island-pill {
	background:
		radial-gradient(circle at var(--island-mx) var(--island-my),
			rgba(255, 255, 255, 0.12),
			rgba(255, 255, 255, 0.05) 35%,
			rgba(255, 255, 255, 0.015) 70%,
			transparent 100%),
		linear-gradient(180deg,
			rgba(255, 255, 255, calc(0.05 + var(--island-material-highlight, 0.5) * 0.10)),
			transparent 55%),
		var(--island-noise, linear-gradient(transparent, transparent)),
		var(--island-glass, rgb(25 25 25 / 66%));
	box-shadow:
		inset 0 0 0 1px rgba(255, 255, 255, 0.15),
		inset 0 1px 0 rgba(255, 255, 255, 0.05);
}

.lg-island-pill:hover {
	background:
		radial-gradient(circle at var(--island-mx) var(--island-my),
			rgba(255, 255, 255, 0.16),
			rgba(255, 255, 255, 0.07) 35%,
			rgba(255, 255, 255, 0.02) 70%,
			transparent 100%),
		linear-gradient(180deg,
			rgba(255, 255, 255, calc(0.07 + var(--island-material-highlight, 0.5) * 0.12)),
			transparent 55%),
		var(--island-noise, linear-gradient(transparent, transparent)),
		var(--island-glass-strong, rgb(25 25 25 / 76%));
}

/* 展开皮肤与面板：同一块连续玻璃，与胶囊共用白描边 */
.lg-island-expanded-skin,
.lg-island-panel {
	background:
		linear-gradient(180deg,
			rgba(255, 255, 255, calc(0.04 + var(--island-material-highlight, 0.5) * 0.06)),
			transparent 38%),
		var(--island-noise, linear-gradient(transparent, transparent)),
		var(--island-glass-strong, rgb(25 25 25 / 76%));
	box-shadow:
		inset 0 0 0 1px rgba(255, 255, 255, 0.15),
		inset 0 1px 0 rgba(255, 255, 255, 0.05);
}

/* 呼吸光点：Python 版系统蓝 #0A84FF，1.6s 呼吸周期；信号条让位给纯色核心 */
.lg-island-live {
	border: 0;
	background:
		radial-gradient(circle at 50% 45%,
			rgba(214, 240, 255, 0.95),
			rgba(10, 132, 255, 0.85) 55%,
			rgba(10, 132, 255, 0.32) 100%);
	animation: py-island-breathe 1.6s ease-in-out infinite;
}

.lg-island-live .lg-island-signal {
	display: none;
}

.lg-island-live[data-state="offline"] {
	background:
		radial-gradient(circle at 50% 45%,
			rgba(255, 236, 214, 0.95),
			rgba(240, 160, 60, 0.85) 55%,
			rgba(240, 160, 60, 0.3) 100%);
	animation: none;
	box-shadow: inset 0 0 0 0.5px rgba(255, 255, 255, 0.25);
}

@keyframes py-island-breathe {
	0%, 100% {
		box-shadow:
			inset 0 0 0 0.5px rgba(255, 255, 255, 0.25),
			0 0 0 0 rgba(10, 132, 255, 0);
	}
	50% {
		box-shadow:
			inset 0 0 0 0.5px rgba(255, 255, 255, 0.25),
			0 0 0 5px rgba(10, 132, 255, 0.16),
			0 0 12px 5px rgba(10, 132, 255, 0.28);
	}
}

/* 徽标芯片：Python 白系按钮 token（底 10% / 悬停 25% / 描边 12%） */
.lg-island-panel-v2 .li2-chip,
.lg-island-chip {
	background: rgba(255, 255, 255, 0.10);
	border: 0.5px solid rgba(255, 255, 255, 0.12);
	box-shadow: none;
}

.lg-island-panel-v2 .li2-chip:hover {
	background: rgba(255, 255, 255, 0.25);
}

/* 控制台时钟：Segoe UI 优先 + 等宽数字（Python 版同款观感） */
.lg-island-panel-v2 .li2-console-clock b {
	font-family: "Segoe UI", var(--dsw-font-sans, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif);
	font-variant-numeric: tabular-nums;
	font-weight: 600;
}

/* 控制台日期条：一行横排（图标 + 日期 + 星期 + 农历），Python 版同款简洁观感 */
.lg-island-panel-v2 .li2-console-date {
	display: flex;
	align-items: center;
	gap: 7px;
}

/* Python 版比例：面板收窄，内容自然填满；宿主条删除后关闭按钮挪进右上角 */
.lg-island-panel-v2 {
	width: 360px;
	max-width: calc(100vw - 20px);
}

.lg-island-panel-v2 .li2-head.li2-console {
	position: relative;
	padding-right: 36px;
}

.lg-island-panel-v2 .li2-close {
	position: absolute;
	top: 9px;
	right: 10px;
}

/* 底部行只剩专注指示；没内容时整行塌掉 */
.li2-foot:empty {
	display: none;
}

/* 手绘日历图标（圆角框 + 顶部两个装订环） */
.li2-cal-icon {
	position: relative;
	width: 13px;
	height: 13px;
	flex: 0 0 auto;
	border: 1px solid currentColor;
	border-radius: 3px;
	opacity: 0.75;
}

.li2-cal-icon::before,
.li2-cal-icon::after {
	content: "";
	position: absolute;
	top: -1px;
	width: 3px;
	height: 4px;
	border: 1px solid currentColor;
	border-bottom: 0;
	border-radius: 2px 2px 0 0;
}

.li2-cal-icon::before {
	left: 2px;
}

.li2-cal-icon::after {
	right: 2px;
}

`;

		/**
		 * WebGL liquid wallpaper: the desktop picture is re-rendered every frame
		 * through a shader that warps it like a slow liquid, adds chromatic
		 * dispersion and moving caustics, and ripples around the pointer. CSS alone
		 * cannot do this — backdrop-filter only blurs, it cannot displace.
		 */
