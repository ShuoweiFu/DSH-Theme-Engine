<div align="center">

<img src="icon.svg" width="76" height="76" alt="DSH Theme Engine" />

[中文](README.md) · [**English**](README.en.md)

# DSH Theme Engine

**Your desktop sits behind glass. Your wallpapers obey you.**

[![version](https://img.shields.io/github/v/tag/ShuoweiFu/DSH-Theme-Engine?style=flat-square&label=version&color=8fd6a0)](https://github.com/ShuoweiFu/DSH-Theme-Engine/tags)
[![license](https://img.shields.io/badge/license-Apache--2.0-8fd6a0?style=flat-square)](LICENSE)
[![npm](https://img.shields.io/npm/v/dsh-theme-engine?style=flat-square&label=npm&color=cb3837)](https://www.npmjs.com/package/dsh-theme-engine)
[![CI](https://img.shields.io/github/actions/workflow/status/ShuoweiFu/DSH-Theme-Engine/ci.yml?style=flat-square&label=CI)](https://github.com/ShuoweiFu/DSH-Theme-Engine/actions)
[![platform](https://img.shields.io/badge/platform-Windows%2010%2020348%2B%20%7C%2011-5a544a?style=flat-square)](#requirements)
[![stars](https://img.shields.io/github/stars/ShuoweiFu/DSH-Theme-Engine?style=flat-square&label=stars&color=ffd84a)](https://github.com/ShuoweiFu/DSH-Theme-Engine/stargazers)

[![Listed on dsh-plugin.org](https://dsh-plugin.org/badges/listed.svg)](https://dsh-plugin.org/plugins/shuoweifu/dsh-theme-engine)
[![dsh.so risk](https://cdn.dsh.so/badge/dsh-theme-engine.svg)](https://www.dsh.so/artifact/dsh-theme-engine/?ref=badge)
[![dsh.so install · dsh 0.2.3-alpha.2](https://cdn.dsh.so/badge/install/dsh-theme-engine@0.2.3-alpha.2.svg)](https://www.dsh.so/artifact/dsh-theme-engine/?ref=badge-install)

Version **v.26.12.13.195053** · Apache-2.0 · DSH Desktop on Windows only

</div>

![Theme Engine settings page and liquid glass](docs/screenshot.png)

---

DSH Theme Engine turns the **opaque, rectangular DeepSeek Harness UI** into a sheet of flowing glass: behind it are your real desktop, the Wallpaper Engine wallpaper currently playing, or an image / video you picked yourself. It also takes over wallpaper selection, appearance tuning, performance protection and diagnostic export.

It is not a chat plugin: **it registers no agent tools, injects no prompt text, and costs you zero tokens**. It only touches the interface.

> [!TIP]
> First time here? Jump straight to [Thirty seconds to running](#thirty-seconds-to-running). Want the feature list first? Read [At a glance](#at-a-glance).

## Contents

- [At a glance](#at-a-glance)
- [Thirty seconds to running](#thirty-seconds-to-running)
- [Five tabs: background modules and tools](#five-tabs-background-modules-and-tools)
- [Where the background comes from](#where-the-background-comes-from)
- [How the liquid glass is drawn](#how-the-liquid-glass-is-drawn)
- [Appearance, text and five colour modes](#appearance-text-and-five-colour-modes)
- [The wallpaper centre, modelled on Wallpaper Engine](#the-wallpaper-centre-modelled-on-wallpaper-engine)
- [Performance: read the tier before forcing FPS](#performance-read-the-tier-before-forcing-fps)
- [The capture engine: resident, compositing, change-only](#the-capture-engine-resident-compositing-change-only)
- [Sound and motion](#sound-and-motion)
- [Settings map](#settings-map)
- [When something is wrong: export a diagnostic log](#when-something-is-wrong-export-a-diagnostic-log)
- [Local HTTP endpoints](#local-http-endpoints)
- [Settings storage and recovery](#settings-storage-and-recovery)
- [Known edges](#known-edges)
- [Development and build](#development-and-build)
- [FAQ](#faq)
- [Ecosystem and licence](#ecosystem-and-licence)

## At a glance

| Capability | What you get |
| --- | --- |
| 🪟 **Real desktop background** | A 1:1 screen-space mapping of the desktop; browsers, editors and players sitting under DSH are composited in, so the glass shows their real occluded pixels |
| 🧊 **Liquid glass** | 13-tap Poisson Gaussian blur, domain warp, pointer ripple, chromatic dispersion, caustics and a sweeping highlight; WebGL / WebGPU backends |
| 🖼 **Wallpaper centre** | Scans the local Steam / Wallpaper Engine library; videos stream directly, web wallpapers render in a sandbox, scenes are played by WE and the glass follows the live desktop |
| 🎛 **Wallpaper property sheet** | Alignment, position, flip, speed, volume, mute and preset import/export, matching Wallpaper Engine semantics |
| 🎨 **Five colour modes + adaptive ink** | Auto / light / dark / custom / intelligent; black or white text picked automatically, targeting WCAG 7:1 |
| 🎵 **Sound and motion** | Local playlists or system-audio analysis; the surface rises and the highlight breathes on bass |
| ⚡ **Hardware adaptation** | Picks WebGL / WebGPU, frame rate and dynamic resolution from the GPU; five protection layers plus evidence-based rollback |
| 🩺 **One-press diagnostics** | Export one text file with versions, hardware, capture, wallpaper, audio and a page snapshot for a machine you cannot open DevTools on |

## Thirty seconds to running

### Requirements

| Item | Requirement |
| --- | --- |
| OS | Windows 11, or Windows 10 build **20348+** |
| Host | **DSH Desktop** (DeepSeek Harness Desktop) |
| Runtime | Node.js **≥ 20** (development / build only; native helpers ship prebuilt) |
| Display | Primary monitor only, see [Known edges](#known-edges) |

### Install

All three sources end up in the same plugin installer:

```powershell
# 1) Release bundle
plugin_manager install_bundle target="<downloaded .tgz>"

# 2) Source (hand the absolute path of the clone to the installer)
git clone https://github.com/ShuoweiFu/DSH-Theme-Engine.git
plugin_manager install_bundle target="<absolute path to the clone>"

# 3) npm (same content as the release)
npm pack dsh-theme-engine
plugin_manager install_bundle target="<the .tgz npm pack produced>"
```

Reload the DSH page. A **Theme Engine** row appears in the left sidebar; click it and the settings page fills the right-hand work area. It is a full page, not a form squeezed into the sidebar and not a collapsible block in DSH's system settings.

### Picking up code changes

| Change | How it takes effect |
| --- | --- |
| `client/src/*.js` | Run `npm run build:client`, then **Ctrl+R** |
| `client/client.js` | **Ctrl+R** directly |
| `index.js`, `host/*` | **Restart DSH**; otherwise the new host routes do not exist |
| `tools/*.cpp` | Rebuild the matching `.exe`, then restart DSH |

### Updating

Open **Theme Engine → Plugin manager → Updates & downloads**. It queries **npm, git tags and GitHub Releases** at the same time and offers a download link for each. Results are cached for 10 minutes and can be force-refreshed. Installing a new version still goes through `plugin_manager install_bundle`.

## Five tabs: background modules and tools

The settings page has five tabs. The first three are **mutually exclusive background modules** — one sheet of glass supplies the background at a time. The last two are not backgrounds.

| Tab | Type | What it does | When it exists |
| --- | --- | --- | --- |
| **Liquid glass** | Background module | Built-in desktop capture + liquid-glass shader | Always |
| **Wallpaper engine** | Background module | Reads the Wallpaper Engine / Steam library, or picks a local file | Always; a reduced shape when WE is missing |
| **elysia395 compatible** | Background module | Compatibility with [elysia395/dsh-wallpaper-engine](https://github.com/elysia395/dsh-wallpaper-engine) | Only when that plugin is detected |
| **Dynamic Island** | Overlay | Independent switch; session state, approvals / questions, usage, resources, material, layout and focus timing | Always |
| **Plugin manager** | Tool | Version, updates, diagnostic log, wallpaper status, reset | Always |

Switching between the first three points the background source at that module's engine: wallpaper engine → WE source, liquid glass → real desktop. The Island is an independent projection layered over Harness and Plugin manager is view-only state; neither **rewrites your active background source**.

### Coexisting with dsh-claude-style

[dsh-claude-style](https://github.com/Nwflower/dsh-claude-style) is a Claude Code Desktop skin for DSH. Neither plugin modifies the other: the skin stamps `data-dsh-claude-style` on `<body>` and we only read it. When the skin is present, the engine is enabled, and one of our wallpaper layers is actually painting (the shader canvas has shown its first frame, or a web wallpaper's iframe is mounted), the adapter sets the wallpaper protocol mark `data-we-wallpaper` on `<body>`.

- With the mark present the skin hands the shell's fills to the wallpaper and hides its own background-opacity row; removing the mark restores everything.
- The mark comes off as soon as the skin leaves, the engine is disabled, the canvas has not painted yet or is parked by a mode rule (web / elysia mode), or no wallpaper layer exists — so it never misleads another wallpaper plugin reading the same protocol.
- The skin paints its mask on `body::after`; under the same mark we stand our own sheen down (`html[data-lg-claude-style="on"] body::after { display: none }`) so two pseudo-elements never fight over that layer.
- The adapter is client-only (`client/src/22-claude-style.js`), independent of the skin's version, and writes nothing into the skin.

## Where the background comes from

### Five sources

| Source | `source` | What is in the picture | Notes |
| --- | --- | --- | --- |
| **Real desktop** | `desktop` | Desktop + icons + app windows occluded by DSH | Default; 1:1 screen-space mapping keeps inside and outside aligned |
| **Wallpaper itself** | `wallpaper` | Usually the wallpaper only, **no desktop icons** | A static wallpaper file, or the WE video currently playing; a WE scene wallpaper has no readable frame and falls back to live capture |
| **WE project** | `we` | A WE video project you picked in the centre | Streamed over HTTP Range; WE does not replay it |
| **Local file** | `file` | An image / video / gif / apng you picked | Chosen through the file browser; Range supported |
| **Web wallpaper** | `web` | HTML rendered in a sandboxed iframe | The host mirrors one workshop folder; no desktop program is run |

Real desktop and wallpaper-only share the same **screen-space mapping**: `uWin` (window top-left on screen), `uScreen` (screen size), `uScale` / `uDpr` (render scale and DPI) convert every fragment back to "which physical desktop pixel is this". Moving the window, resizing it, or dynamic resolution scaling therefore never shifts the picture, and icons are never enlarged, shrunk or mirrored.

### Source priority

- **A pinned WE project or local file**: read that file directly; no capture.
- **Real desktop**: prefer the live desktop capture, which includes desktop icons and composites app windows below DSH; if capture is unavailable, fall back to the WE video wallpaper or the system wallpaper file.
- **Wallpaper only**: prefer the WE video wallpaper, then the system wallpaper file; **do not capture**. If the active WE wallpaper is a scene (`scene.pkg`) there is no readable frame, so it still falls back to live capture — in that edge case the picture may contain desktop icons.

> [!NOTE]
> The plugin never runs `wallpaper64.exe` to change your desktop wallpaper. What plays on your desktop is yours to decide; the plugin only decides what the glass paints.

## How the liquid glass is drawn

### Render pipeline

```mermaid
flowchart LR
  A[Desktop / wallpaper file / WE video / HTML] --> B[Texture upload<br/>long edge ≤ 2048]
  B --> C{Blur > 0?}
  C -- Yes --> D[13-tap Poisson Gaussian<br/>1–4 ping-pong passes]
  C -- No --> E[Sample the raw texture]
  D --> F[Main fragment shader]
  E --> F
  F --> G[Domain warp / ripple / dispersion<br/>caustics / sweep / audio beat]
  G --> H[Full-screen canvas<br/>z-index -2]
```

- **Screen-space mapping**: the glass does not stretch a wallpaper across the window; every pixel in the window declares which desktop pixel it is. The wallpaper inside and outside the window is therefore continuous.
- **Texture cap 2048 px**: a 4K wallpaper is downscaled first so one image cannot eat an iGPU's VRAM.
- **Blur lives in the engine's own FBO**: `#root`'s `backdrop-filter` is forced off in GPU modes, avoiding the old "compositor blurs once + WebGL blurs again" double cost.
- **Sharp mode**: `blur = 0` frees the blur targets and samples the raw texture — pixel-sharp, with no resampling at all.

### Liquid effects

| Effect | Strength / implementation | Notes |
| --- | --- | --- |
| Domain warp | amplitude `0.05 × flow` | Two-octave fbm; the picture swims slowly and icons bend slightly |
| Pointer ripple | `0.012 × flow` | `sin × exp` around the pointer; the whole screen skips it after 2.5 s of a parked cursor |
| Chromatic dispersion | `0.004` | Red and blue shift in opposite directions for a thick-glass edge; collapses via `step()` at rest |
| Caustics | `0.22 × flow` | Two crossing sines, simulating slow water light |
| Sweep | `0.03 × flow` | A slow diagonal highlight band |
| Audio beat | `1 + uBeat × 0.5…0.8` | Warp, ripple, caustics and sweep breathe on bass |

### Two backends

| Backend | Status | Notes |
| --- | --- | --- |
| **WebGL** | Default / recommended | Best compatibility; the 13-tap blur builds radius with ping-pong FBOs |
| **WebGPU** | Experimental | The same pipeline rewritten in WGSL with a dedicated blur pre-pass; on adapter / init failure it **falls back to WebGL**; a running `device.lost` triggers the fifth protection layer |

Both expose the same interface (`start / stop / dispose / setParams / setTargetFps / setAutoScale / setPaused / wake / stats / setWallpaper`), so callers do not branch on the backend; live wallpapers and audio motion behave the same. WebGPU does not yet implement the `flow = 0` render-on-demand suspension — switch to WebGL if you need maximum idle savings.

### Live wallpapers and frame swaps

- A video wallpaper is not one still frame: the client keeps an off-screen hidden `<video muted loop playsInline>` and updates the texture from **`requestVideoFrameCallback`, following the video's own frame clock**; a 110 ms timer is the safety net.
- gif / apng decode through a hidden `<img>` and are painted into a canvas capped at 1600 px on the long edge.
- Uploads are throttled to the render rate: a 60 fps video on a 30 fps loop does not pay for frames nobody sees.
- On a wallpaper swap the old texture is copied into a snapshot and cross-faded for **420 ms**; the old texture is freed only after the fade.

### Why a looping video does not blink black

When a video loops to 0:00 the decoder often emits a near-black frame first. Three gates stop it, all with the rule "never kill a genuinely dark wallpaper":

1. **Engine side**: hold consecutive pure-dark frames; accept only after roughly one second of darkness.
2. **Host side**: if the previous frame was > 0.12 and this one suddenly drops below 0.05, discard it and keep serving the previous picture; two refusals are tolerated, the third is believed.
3. **Client side**: `isBlackSwap()` compares against the last frame that was **actually accepted**; a refused frame does not move the baseline. At most two refusals in a row, then the third frame is accepted.

Both the WebGL and WebGPU upload paths carry this gate.

## Appearance, text and five colour modes

### Appearance sliders

Every background module owns its own copy. Defaults come from `client/src/01-bootstrap.js`:

| Control | Range | Default | What it does |
| --- | --- | --- | --- |
| Background blur | 0–48 px | 10 px | The only blur-radius knob; 0 = sharp original |
| Background saturation | 1.0–2.4 | 1.4 | Pushes wallpaper colour |
| Glass tint | 0–100% | 55% | Colour temperature and overall warm / cool feel; not thickness |
| Frost density | 0–100% | 34% | **The only** thickness knob; higher = more frosted |
| Wallpaper dim | 0–60% | 8% | Darkens the backdrop for readability |
| Liquid flow | 0–1.5 | 0.9 | Strength of refraction, dispersion and caustics; 0 = render on demand |
| Text colour | auto / dark / light | auto | Auto picks black or white from backdrop luminance |
| Colour mode | five modes | follow theme | See below |
| Custom colour | `#rrggbb` | `#8ab4ff` | Base colour for custom mode |
| Auto light/dark | on / off | on | Switch schemes by wallpaper brightness in auto / intelligent |

> `Glass tint` and `Frost density` are independent: the first changes temperature, the second adds thickness. Pulling frost to 0 gives nearly bare glass instead of washing the picture into white paper.

### Adaptive text

- `measureInk()` downscales the wallpaper to 24×24 and measures whole-frame mean luminance `lum`, the mean of the column where chat text lives `content`, and whole-frame standard deviation `busy`.
- The column position reads the real sidebar width (`[data-sidebar-scrollport]`), so collapsed, icon-rail and expanded sidebars all sample the right pixels.
- `decideInk()` composites "wallpaper luminance × (1 − α) + frost colour × α" in sRGB, then compares black-ink and white-ink candidates by WCAG contrast, targeting **7:1**.
- If the current frost is not enough, the auto value only **adds** thickness to reach the target; the user's slider is a floor and is never lowered automatically.
- The token layer then verifies the actual frost-over-wallpaper composite at **4.5:1**; if it fails it thickens further or switches ink.
- **Manual choice always wins**: pick dark text and it stays dark; nothing quietly overrides it.
- Samples are quantised to 0.02 and only a sample that could change the decision enters the token layer; the token set is additionally signature-compared, so every wallpaper refresh does not rebuild the palette and repaint the whole transcript.
- The caret takes the **inverse** of the ink: white on dark text, black on light text. CSS exposes only `caret-color`, so this is the most reliable implementation.

### Five colour modes

| Mode | Behaviour |
| --- | --- |
| **Follow theme** | Glass follows DSH's light / dark theme |
| **Light** | Force light glass; ink flips in step |
| **Dark** | Force dark glass; ink flips in step |
| **Custom colour** | Mix a whole surface palette from one `#rrggbb` base; the alpha curve is unchanged |
| **Intelligent** | Sample the wallpaper's dominant colour: images via `createImageBitmap`, videos seek to ~30%, scene wallpapers sample the live capture; a web wallpaper lives in an opaque-origin sandbox and cannot be read pixel by pixel, so automatic ink falls back to its preview image |

- In auto / intelligent, luminance ≥ 0.54 switches light and ≤ 0.46 switches dark; the hysteresis band stops the whole UI flickering when a wallpaper sits near the threshold.
- A mode switch eases `tint / veil / dim / base` over **240 ms**; dragging any slider cancels the animation and lands on the manual value immediately.
- **Stored per module and per mode**: `moduleValues[module].modeValues[mode]`, so switching never overwrites another bucket.
- Intelligent sampling is not locked: it follows the wallpaper, and "Resample" only recomputes once.

### Beyond text: composer, code and popovers

The theme only changes tokens DSH exposes; it does not take over DSH's React tree. The goal is to keep every text-bearing surface consistent with the ink:

- The composer surface follows the final ink: light ink gets a dark glass plate, dark ink gets a light one, so white text on a white box cannot happen.
- Code blocks, inline code, menus, cards, tooltips and scrollbars each get a matching opaque plate; a light plate never carries white text.
- Menu and modal `backdrop-filter` is supplied by the theme layer, so dialog prose does not sit over a razor-sharp wallpaper.

## The wallpaper centre, modelled on Wallpaper Engine

The wallpaper tab is one top-to-bottom pipeline: **status → glass switch → library → properties → local file → presets**.

### Library scan

The host:

1. Reads `SteamPath` from `HKCU\Software\Valve\Steam`, then merges every `steamapps/libraryfolders.vdf` `path` from each Steam library root.
2. Scans `<root>\steamapps\workshop\content\431960\<id>\project.json` for title, type, primary file, preview and tags.
3. Reads `selectedwallpapers` from WE's `config.json`, takes the first available monitor entry, and marks it as the current wallpaper.
4. Uses `tasklist` to check whether `wallpaper64.exe` / `wallpaper32.exe` is running.
5. Deduplicates workshop ids and library paths, then sorts by title.

The UI is a thumbnail grid plus search and type filters (all / video / scene / web). Video projects can become the glass background directly; scene and web projects take different paths.

### How the three project types are handled

| Type | Handling |
| --- | --- |
| **Video** | Read the media file named by `project.json` and stream it into the glass over HTTP Range; WE does not replay it |
| **Web** | The host mirrors one workshop folder; the client renders it in a `sandbox="allow-scripts allow-pointer-lock"` iframe **without `allow-same-origin`**, with WE's audio / property runtime API injected |
| **Scene** | `scene.pkg` can only be decoded by WE itself; clicking asks WE to switch via `-control openWallpaper`, then the glass samples the live desktop instead of silently pinning a still that pretends to be the wallpaper |
| **Other / app** | With a preview, it explains it can only show the preview; without one, it says it cannot be applied |

> If Wallpaper Engine is already playing a scene wallpaper, **real-desktop mode** still brings it into the glass through live desktop capture. Clicking a scene card in the centre is what produces "cannot be read directly". The two are consistent: one reads WE's desktop output, the other asks the plugin to fetch a frame itself.

> A web wallpaper's sandbox is an opaque origin: it cannot touch this page's DOM, cookies, localStorage or disk, and cannot navigate the host away. Everything it can load comes from the host's read-only mirror of one workshop folder. The host also gives it an in-memory `localStorage` shim and forwards page errors back for diagnosis.

### Property sheet

One-to-one with WE's right-hand panel; edits apply to the wallpaper already on screen:

| Control | Range | What it does |
| --- | --- | --- |
| Alignment | cover / contain / stretch / pixel | How the wallpaper fills the screen; pixel scales without interpolation, for pixel art |
| Position X / Y | 0–100 | Pans under any alignment; 50/50 is centred |
| Flip X / Y | on / off | Horizontal and vertical mirror |
| Playback speed | 0.25–2.00× | Rate for video wallpapers and animations |
| Volume | 0–1 | The wallpaper's own audio track |
| Mute | on / off | Toggles `muted` only, so the video is never reloaded and never flashes |
| Reset | — | Returns every control above to its default in one click |

Alignment, position and flip are computed as UVs inside the fragment shader (`uFit`, `uPan`, `uFlip`), not in CSS — they ride the same sampling pass as the glass blur instead of opening a second render path.

### A web wallpaper's own properties

If a web wallpaper declares `general.properties` in `project.json`, the host's `/web/props` turns it into a schema and the settings page renders:

- `bool` → switch
- `slider` → slider with min / max / step
- `combo` → dropdown
- `color` → colour picker
- `text` → section description

Edited values travel by `postMessage` into the sandbox, where the shim calls the page's own `wallpaperPropertyListener.applyUserProperties` — the same call the real engine makes. Values are stored per wallpaper, so switching does not leak between them.

### Presets

- Name and save the current wallpaper parameter set; load, delete, export JSON, or paste JSON back in — up to **24**.
- A preset stores numbers, not the wallpaper, so it travels between machines.
- Import accepts both `{ "wp": { ... } }` and a bare parameter object.

### What it looks like without Wallpaper Engine

Deliberately different: **no WE, different UI**. The grid, search, type filters and refresh are not rendered at all. What remains is:

- a status line saying WE was not detected
- the Steam store link, if you want to install it
- the full property sheet (local video and images honour alignment, position, flip and speed too)
- the local file browser
- the presets section

Nothing that looks clickable but does nothing.

### Local files

The file browser starts at drive roots, walks directories, lists only supported media, and caps each directory at 400 files. A picked file becomes the glass background directly; video and animation still stream over Range.

| Category | Extensions |
| --- | --- |
| Images | `png` `jpg` `jpeg` `webp` `bmp` `avif` |
| Animations | `gif` `apng` |
| Video | `mp4` `webm` `mkv` `mov` `m4v` |
| Audio (playlist / analysis) | `mp3` `flac` `wav` `ogg` `m4a` `aac` `opus` |

## Performance: read the tier before forcing FPS

### GPU probe

At startup the plugin silently reads `UNMASKED_RENDERER_WEBGL` from `WEBGL_debug_renderer_info` (falling back to `gl.RENDERER`), classifies it **locally** into one of three tiers, and never uploads it. The throwaway WebGL context is released immediately with `WEBGL_lose_context`, so the session does not keep a second context alive.

| GPU signature | Default tier | Backend | FPS | Dynamic resolution | Occlusion compositing |
| --- | --- | --- | --- | --- | --- |
| Intel Iris Xe / UHD / HD, AMD Radeon Graphics / Vega, Apple M, Mali, Adreno, PowerVR | 🛡 iGPU safe | WebGL | 30 | ✅ | ✅ |
| Unknown / VM / software (SwiftShader, llvmpipe, Microsoft Basic Render) | 🛡 iGPU safe | WebGL | 30 | ✅ | ✅ |
| GTX 10 / 16, RTX 20 / 30, RX 5000–7000, Arc A | ⚖ Balanced | WebGL | 60 | ✅ | ✅ |
| RTX 40 / 50, RTX A, RX 9000, Arc B | 🔥 Beast | WebGPU (falls back to WebGL) | 144 | ❌ | ✅ |

- Manual frame rates: **24 / 30 / 40 / 48 / 60 / 90 / 120 / 144 / unlimited**.
- If the manual rate exceeds the machine's safe tier, or an iGPU is pushed above 40 FPS, the panel shows ⚠.
- A smart preset **only writes performance knobs** (backend, frame rate, dynamic resolution, occlusion compositing); it never touches your wallpaper or look, so switching profiles cannot repaint your glass.
- The high-end tier asks the browser for the `high-performance` GPU; the others hint `low-power` so laptops stay on the iGPU.

> [!WARNING]
> A measured counter-example: i7-12700H + Iris Xe + 10 GB LPDDR5, frame cap lifted and dynamic resolution off — 10 minutes later the GPU sat at 96 °C and the machine blue-screened. An iGPU has no dedicated VRAM; every frame above 40 FPS is just heat.

### Five protection layers

| Layer | Mechanism |
| --- | --- |
| **1. Lifecycle cut-off** | Window hidden / unfocused → stop rAF immediately; coming back waits 300 ms of debounce, so Alt+Tab does not thrash the GPU |
| **2. Frame cap** | 30 / 60 / 144 by tier, or a manual value; `unlimited` is only for discrete desktop cards |
| **3. Dynamic resolution** | 10 slow frames → `1.0 → 0.8 → 0.65 → 0.5`; 300 smooth frames → step back up. Screen-space mapping keeps the picture from jumping. Default starts at 0.8; at a target of 40 FPS or below, 0.8 is the ceiling |
| **4. Render on demand (WebGL)** | Flow ≤ 0.02 → fully suspend after 1.5 s; move / click / wheel / drag wakes immediately. The WebGPU backend does not implement this layer yet |
| **5. Escape hatch** | `webglcontextlost` → freeze the GPU and switch to a **static translucent scrim** (themed veil, never a black pane) + a notice; a second loss within 10 minutes disables the plugin, retryable from the notice or the sidebar |

There is also an **evidence-based rollback**: if you force a frame rate beyond the safe tier and frames stay over budget for 5 consecutive seconds (`max(30, 1000 / fps × 1.4)`), the plugin rolls back to the machine's safe profile and says so.

### Measured baseline

| Baseline (i7-12700H / Iris Xe / 2520×1680@150%) | Value |
| --- | --- |
| Frame render 1680×1119 (scale 1.0) | 16.9 ms |
| Frame render 1344×895 (scale 0.8, default) | ≈10–11 ms |
| Plugin VRAM delta | 20–25 MB |
| One capture frame (WGC + compose + JPEG) | ≈32 ms mean (8 fps cap) |
| Desktop at rest | no encoding, no repaint |

These numbers are from that machine; other GPUs and DPI settings differ. The panel's `ms`, `gap`, render resolution and frame count are live.

## The capture engine: resident, compositing, change-only

### Resident helper

`bin/lg-capture.exe` (source `tools/capture/lg-capture.cpp`) runs resident in `--serve` mode, reading newline-delimited commands on stdin:

- `probe`: enumerate window geometry and return a cheap fingerprint; no window renders.
- `<0|1> <out.jpg>`: capture one frame; `1` also composites app windows below DSH.
- `stream <fps> <behind> <force> <stage>`: start the background capture loop.
- `fps <1-30>`: retune the capture rate in place without rebuilding the WGC session, so no border flash.
- `stop`: stop the loop.

The helper does not run from the bundle: the host copies it by "size + mtime" to `%TEMP%\dsh-liquid-glass\lg-capture-<size>-<mtime>.exe` and spawns that. Rebuilding `bin/lg-capture.exe` therefore never hits a locked running image, and you do not have to stop the plugin first.

### Occlusion compositing

1. Create a screen-sized canvas and grab `Progman` with `Windows.Graphics.Capture` as the base layer (including desktop icons).
2. Walk z-order **from the bottom up**, finding ordinary app windows below DSH that are visible and overlap the DSH window.
3. Skip shell classes (`Progman / WorkerW / Shell_TrayWnd / ApplicationFrameWindow / IME …`), same-process / same-title windows, and windows that are too small.
4. Capture each window with WGC and paste it back by screen coordinates; rounded corners and transparent regions use premultiplied alpha, so no black edges.
5. Scale the whole picture to **1600 px** on the long edge, encode JPEG **q82**, write `wallpaper.stage.jpg`, then `rename()` over `wallpaper.jpg` after success.

The result: if a browser, editor or player sits under DSH, the glass shows that app's **real pixels**; if only the wallpaper is there, it shows the wallpaper. The host does not pause the glass because an app is behind it — it keeps flowing and rendering.

> Borderless capture: the helper QIs `IGraphicsCaptureSession3` and calls `put_IsBorderRequired(false)` to remove Windows' yellow "capturing" border. It needs Windows 11 / 10 20348+; older systems get the yellow border back, but the feature still works.

### Publishing only changes

- **Probe**: the host compares window-geometry fingerprints every 1.1 s; an unchanged desktop keeps serving the previous frame without recapturing or re-encoding.
- **Stream**: each engine tick drains queued frames, composites, computes a **16×16 luminance fingerprint**, and encodes/pushes a JPEG only when the picture actually changed (`{"event":"frame",...}`).
- **Publish**: the host renames the staged file, retrying 6 times (Windows may refuse to replace a file being read), and only then falls back to `copyFile`.
- **Client polling**: 1.1 s when idle; once the host reports `streaming`, **0.22 s**, and a texture is re-uploaded only when the `digest` changes.
- **Latency**: moving a window under DSH shows up in the glass in about **0.25–0.4 s**; a still desktop encodes nothing and repaints nothing.

### Fallback chain and cooldown

```
Resident helper --serve
  ↓ start failure / timeout / repeated errors
One-shot lg-capture.exe
  ↓ still failing
PowerShell compositor (slower, always present)
```

- If the stream engine fails 12 consecutive compositions or 5 consecutive encodes, it pushes `{"event":"error"}`; the host drops back to on-demand capture immediately.
- Stream failures enter exponential cooldown: **30 s → 60 s → 2 min → 4 min → 8 min → 10 min**. During cooldown `/state` uses on-demand capture and does not reopen a WGC session every 220 ms.
- A watchdog probes a "streaming" helper every 1.1 s; three consecutive misses stop the stream and fall back.
- The host also tunes the capture rate from the page's `perf:` reports: 2 fps while paused, 4 fps when below 60% of target, 8 fps normally. Retuning only changes a `std::atomic<int> fps`; the session stays alive.

### Why not `desktopCapturer` / `PrintWindow`

- `desktopCapturer` grabs the **visible** content of the screen or a window: a screen source captures DSH itself, a window source cannot reach the part DSH covers, and the bitmap is thumbnail-sized.
- `PrintWindow(Progman, PW_RENDERFULLCONTENT)` on Windows 11 occasionally returns only the icon layer with a black wallpaper layer; measured 10 black runs followed by 12 good ones on the same command — the original "wallpaper blinks black" bug.
- `Windows.Graphics.Capture` reads DWM's window surface directly and still returns content for fully occluded windows; 40 consecutive captures had no black frame.

## Sound and motion

### Local playlist

- An `<audio>` element loops through the list in order; the source goes through `/liquid-glass/media` with Range support, never read whole.
- Supports `mp3 / flac / wav / ogg / m4a / aac / opus`.
- UI speed **1.00–2.00×**, volume 0–1.
- The element lives outside React, so closing the settings page does not stop the music.
- If the browser blocks autoplay, the panel says "press Preview to start"; one click resumes it.

### System audio

The "System audio" row in the sound group captures whatever the machine is playing via `getDisplayMedia`:

- Only audio tracks are kept; video tracks are stopped immediately.
- The signal goes only into an `AnalyserNode` — **never to the speakers, never replayed, never uploaded**.
- Cancelling the permission shows "system audio permission was cancelled".

### The audio runtime for web wallpapers

When a web wallpaper calls `wallpaperRegisterAudioListener`, the plugin starts a real system-audio analysis chain:

1. The host spawns `bin/lg-audio.exe`, which captures the system mix through **WASAPI loopback**, runs an FFT and prints **128 band levels** per line.
2. The host pushes them over **SSE `/liquid-glass/audio/stream`**; it only sends a heartbeat when the helper is silent.
3. The page forwards bins into the sandboxed iframe by `postMessage`; the shim feeds the wallpaper's registered callback.
4. If the SSE route is unavailable, it falls back to **16 ms polling** of `/audio/spectrum`; if `lg-audio.exe` does not exist at all, it falls back to Chromium's `getDisplayMedia`.

### Motion

`audioBeat()` combines `RMS × 2.1 + low-band energy × 0.95` into a fast-attack / slow-release envelope and returns `uBeat` (0–1) to both the WebGL and WebGPU fragment shaders. Warp, ripple, caustics and sweep are multiplied by `(1 + uBeat × factor)`, so the surface rises and the highlight breathes on bass.

## Settings map

| Tab | Contents |
| --- | --- |
| **Liquid glass** | Appearance (sync wallpaper, blur, saturation, tint, frost, dim, flow) + five colour modes + render & status (GPU, smart preset, backend, FPS, dynamic resolution, occlusion compositing, ink) + live facts (mode, FPS, resolution, frames, ms, gap, version) |
| **Wallpaper engine** | Status line, glass switch, collapsible glass appearance, search / type filters / refresh, WE grid, property sheet, web-wallpaper properties, local file, presets, sound panel |
| **elysia395 compatible** | Detection result, plugin name, profile path, restart hint; takeover and migration are still in progress |
| **Dynamic Island** | Independent switch; material (auto / liquid / frost; opacity, blur, saturation, brightness, highlight and grain); layout (position center / left / right, size 0.85–1.25, animation full / reduced / off); focus timing (enable, passive-stay threshold, auto-repeat, strict mode); host connection state and panel entry |
| **Plugin manager** | Version, GitHub / npm links, diagnostic export and copy, three-channel update check, wallpaper status and refresh, reset |

- The sidebar's "Theme Engine" row uses DSH's native `sidebar.panellist` → `main` slot mechanism: clicking it switches the right-hand work area rather than squeezing a form into the sidebar.
- Copy follows DSH's locale service; Chinese and English keys are fully covered.
- `activePanelId` is not persisted, so a reload returns to the conversation.

## When something is wrong: export a diagnostic log

**Theme Engine → Plugin manager → Diagnostic log → Export log**.

- The panel **POSTs** its snapshot to `/liquid-glass/log/export` (not GET, so a plain link cannot write a file).
- The host merges everything it knows and writes `dsh-theme-engine-log-<date>-<time>.txt` into **Downloads**; if that does not exist, the home folder, then the temp directory.
- The panel shows the full path and offers **Copy log** for pasting into a chat.
- If the host route is missing (older build / permission problem), the client degrades to a page-snapshot-only `dsh-theme-engine-client.txt` download.

The file contains:

| Section | Content |
| --- | --- |
| Versions | Plugin version, client build, Node / Electron version, process type |
| Machine | OS, arch, CPU, threads, RAM, Electron / Chrome version |
| Paths | Bundle root, `execPath`, `argv0`, `cwd`, DSH-related environment variables |
| Capture | Engine, stream state, FPS, frames, ms, luminance, occluded app list, helper liveness / fallback reason, cooldown |
| Wallpaper Engine | Installed, install root, running, library count, current wallpaper, note |
| elysia | Detected, via manifest / node_modules, profile |
| Audio | Loopback installed, spectrum running, frames, bins, error |
| Client reports | `ready` / `hw:` / `perf:` / `overlay:` / `bench:` |
| Page snapshot | Viewport, DPR, visibility, canvas size and opacity, key transparency tokens, module flags, full settings JSON, raw localStorage |

> [!WARNING]
> The log contains your user name, install paths and environment variables. Skim it before sending.

## Local HTTP endpoints

All routes live on DSH's webServer under `/liquid-glass`. They serve the client and settings page, and can also drive your own diagnostic scripts.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/state` | Wallpaper state, digest, capture stats, `appsBehind`, stream state, elysia detection |
| GET | `/wallpaper` | Wallpaper bytes; whole file for images, Range for video / animation |
| GET | `/gate` | z-order gate diagnostic (kept) |
| GET | `/log?msg=` | Client writes `ready:` / `hw:` / `perf:` / `overlay:` into host diagnostics |
| POST | `/log/export` | Build and write the diagnostic log (body capped at 4 MB) |
| GET | `/update?force=1` | Check npm / git / GitHub channels |
| GET | `/we?force=1` | Wallpaper Engine library, install, running state, current wallpaper |
| GET | `/we/preview?id=` | Preview image / video for one project |
| GET | `/fs?path=` | File browser: drives, directories, media files |
| GET | `/media?path=` | Local media; video / audio over Range |
| GET | `/web/open?dir=` | Open a workshop folder as the web-wallpaper root |
| GET | `/web/props?dir=` | Read a web wallpaper's `project.json` property schema |
| GET | `/web/*` | Read-only mirror of the opened folder |
| GET | `/web-logs` | Logs reported by the sandboxed page |
| GET | `/audio/loopback` | Try to install the Electron display-media loopback handler |
| GET | `/audio` | Loopback and host-process facts |
| GET | `/audio/spectrum` | Start `lg-audio.exe` if needed and return a 128-bin snapshot |
| GET | `/audio/stream` | SSE stream of spectrum frames |
| GET | `/audio/stop` | Stop `lg-audio.exe` |
| GET | `/island/state?wait=1&since=` | Island state snapshot; with `wait=1` holds for up to 10 s and returns on the next change |
| GET | `/island/health?trace=1` | Meta-health: heartbeat lag, pending approvals / questions, degraded reasons; `trace=1` adds the recent reducer trace |
| GET | `/island/capabilities` | Native sub-capability list and loaded-plugin health projection |
| GET / POST / DELETE | `/island/config` | Read / merge / reset `~/.dsh/dsh-island-config.json`; writes need `x-island-token` |
| POST | `/island/jump` | Ask the presentation host to focus a session; writes need `x-island-token` |
| POST | `/island/jump/ack` | Presentation host acknowledges a consumed jump request |

> [!CAUTION]
> The wallpaper routes listen on a local address but have **no extra authentication**. Anyone on the same machine who can reach the port can also fetch wallpapers, file-browser results or the audio spectrum. Only enable it in a trusted environment, and never expose DSH's webServer to a LAN.

## Settings storage and recovery

- Primary key: `localStorage["dsh-liquid-glass.settings.v3"]`.
- Legacy key: `dsh-liquid-glass.settings.v2`, used only when this build has never written v3.
- Shape:

```text
settings
├─ enabled / wallpaper / source / renderMode / fps / autoScale / behind
├─ module                 // glass | wallpaper | elysia
├─ moduleValues
│  ├─ glass      { blur, saturation, flow, colorMode, customColor, ink, modeValues }
│  ├─ wallpaper  { ... }
│  └─ elysia     { ... }
│     └─ modeValues { auto | light | dark | custom | intelligent }
│        └─ { tint, veil, dim, ink, customColor, autoInvert }
├─ wp                     // fit / panX / panY / flipX / flipY / rate / volume / muted
├─ wpPresets              // up to 24
├─ wpProps                // per-web-wallpaper properties
├─ audio                  // enabled / list / rate / volume / reactive
├─ island                 // Island master switch
├─ islandMaterial         // mode(auto|liquid|frost) / opacity / blur / saturation / brightness / highlight / grain
├─ islandLayout           // position(center|left|right) / size(0.85-1.25) / animation(full|reduced|off)
└─ islandFocus            // enabled / idleMinutes / autoRepeatMinutes / strict
```

- Top-level keys are always the render truth for "active module + active colour mode"; switching writes the top level back to the old bucket first, then loads the target bucket.
- Upgrading an old profile fills every module and mode bucket from the current top level, so the look does not change on upgrade.
- "Reset" restores `DEFAULT_SETTINGS`; it never deletes wallpaper files and never calls WE.

## Known edges

- Maps the **primary monitor only**; secondary screens are not stitched.
- Occluded UWP / DRM / minimised windows may be empty surfaces: skipped rather than pasted black, but still listed in `apps`.
- Borderless capture needs Windows 11 / 10 20348+; older systems get the yellow capture border back, and the background keeps refreshing.
- Minimised windows stop the render loop — Chromium behaviour, and a power-saving one.
- Scene wallpapers (`scene.pkg`) have no readable frame: the plugin never decodes them itself, but clicking one asks WE to switch and then samples the live desktop; web wallpapers render in a local sandboxed iframe, not through WE.
- Speed and volume apply to `<video>` wallpapers and animations; scene wallpapers are tuned inside WE.
- Non-Windows platforms get no occlusion compositing — static wallpaper files only; the official package is marked `win32`.
- The elysia395 branch is a placeholder: it appears when detected, and settings takeover/migration is still in progress.
- The Dynamic Island currently ships a **web presentation host**: macOS menu bar, Windows always-on-top panel and mobile clients can reuse the same host state API, but no native command is provided yet.
- Approval and question decisions are written back through DSH's existing pending objects; the Island does not register a second waterfall, so the main window and the Island always observe the same pending state.
- The system probe reliably reports CPU, memory, load and process footprint; GPU utilisation and temperature need platform APIs and currently render as unavailable. Cost estimation is off by default and only emits money once `pricing` is configured.
- The island console's peak / off-peak chip follows DeepSeek pricing: **Saturdays and Sundays (Beijing time) are all-day off-peak**; weekdays use the configured `pricing.peakWindows`, defaulting to the official window (00:30–08:30 off-peak, peak otherwise). The weekend rule wins over custom windows.
- The WebGPU backend does not yet implement `flow = 0` render-on-demand suspension; use WebGL on power-sensitive machines.
- The composited picture updates only when it changes; a still desktop encodes nothing, while the client still compares the `digest` at a low rate.
- A hard-coded opaque colour inside a panel can still block the background; DSH has to move that spot onto a theme token.
- The wallpaper routes are unauthenticated; see the warning under [Local HTTP endpoints](#local-http-endpoints).

## Development and build

### Commands

```powershell
npm run build:client   # client/src/*.js → client/client.js (zero third-party deps)
npm run build:capture  # tools/capture/lg-capture.cpp → bin/lg-capture.exe
npm run build:audio    # tools/audio/lg-audio.cpp → bin/lg-audio.exe
npm test               # node:test: version parsing, stream cooldown, MIME
npm run check          # verify client/client.js matches the sources
npm pack --dry-run     # inspect the published package
```

- Native helpers need a C++ compiler. The scripts look for MSYS2 UCRT64 `clang++`, then `clang++` / `g++` on PATH; `LG_CLANG` overrides the search.
- Builds use `-static -static-libgcc -static-libstdc++` so the helper runs on a machine without MSYS2, avoiding the slow PowerShell compositor fallback.
- `npm run build` is an alias for `npm run build:client`.

### Layout

| Path | Role |
| --- | --- |
| `index.js` | Host entry: `/liquid-glass/*` routes, capture scheduling, state cache, stream watchdog, update check |
| `host/helper.js` | Resident capture helper: spawn, line protocol, probe, stream publish, dark-frame gate, stats |
| `host/wallpaper.js` | Wallpaper discovery, WE detection, MIME, Range file stream |
| `host/wallpaper-engine.js` | Steam / WE library scan, current wallpaper, previews, file browser, elysia detection |
| `host/web-frame.js` | Read-only web-wallpaper mirror, sandbox shim, log ring buffer |
| `host/audio.js` | Electron loopback install, `lg-audio.exe` lifecycle, 128-bin SSE |
| `host/diagnostics.js` | Diagnostic report formatting and writing |
| `host/update-check.js` | npm / git / GitHub version checks |
| `host/paths.js` | Cache directory, TTL, script and helper paths |
| `host/scripts.js` | PowerShell fallback scripts (capture, probe, composite, gate, macOS wallpaper) |
| `host/run.js` | `run` / `runPowerShellFile` process helpers |
| `client/src/` | Front-end sources concatenated `prologue` + `01` → `14` + `epilogue` |
| `client/client.js` | Build artifact; DSH loads it through `exports["./client"]` |
| `tools/capture/lg-capture.cpp` | Native capture / compositing helper (WGC + GDI+) |
| `tools/audio/lg-audio.cpp` | Native system-audio / FFT helper (WASAPI) |
| `bin/*.exe` | Prebuilt helpers shipped with the plugin |
| `docs/DETAIL.md` | Deeper notes: compositing, screen-space mapping, shader parameters, module data shapes |
| `tests/` | `node:test` regressions |
| `.github/workflows/ci.yml` | Windows CI: tests, bundle sync, syntax check, helper on a clean PATH |

### Versioning

Versions increment as `v.<year>.<month>.<day>.<HHMMSS>` (Xi'an time, UTC+8) and are written into the UI, docs and GitHub Releases. `package.json` requires valid semver, so the same date and time are used as a prerelease tag, e.g. `26.12.5-185500`; display adds the `v.` prefix and dots.

### CI

On a Windows runner:

1. `npm test`
2. `npm run check` (client artifact in sync with sources)
3. `node --check` on `index.js`, `host/*.js`, `scripts/*.mjs`
4. `bin/lg-capture.exe version` on a minimal PATH, proving the statically linked helper does not need MSYS2
5. `npm pack --dry-run` to inspect the package manifest

## FAQ

<details>
<summary><b>The sidebar has no "Theme Engine" row</b></summary>

- Confirm you **reloaded the page** after installing; `sidebar.panellist` registration needs a fresh load.
- Confirm the installer applied `cordis.patch.yml`; a source install must point at the directory containing `package.json`.
- Open DSH's plugin manager and confirm `dsh-theme-engine` is in the bundle list.
- If only the host failed, `/liquid-glass/state` returns 404; restart DSH so `index.js` mounts its routes.

</details>

<details>
<summary><b>The glass is black / no wallpaper at all</b></summary>

- Check that the master switch and "Sync desktop wallpaper" are both on.
- Check the background source: real desktop needs capture; wallpaper-only does not capture video / static files (except when the WE wallpaper is a scene).
- Export the diagnostic log and inspect `capture.engine`, `capture.error`, `captureFallback`. If it says `powershell`, `bin/lg-capture.exe` did not start.
- If `webglcontextlost` happens twice, the plugin disables itself; retry from the notice or the sidebar.
- Remote desktop / VMs may have no usable WebGL; the plugin then shows a static translucent scrim instead of a black pane.

</details>

<details>
<summary><b>The wallpaper looks foggy / washed out</b></summary>

- Lower "Frost density" — that is the thickness knob; "Glass tint" only changes temperature.
- If "Enable liquid glass" is off in the wallpaper tab, the renderer uses neutral parameters (saturation 1, blur 0, flow 0), which looks rawer.
- Check whether another plugin or a DSH overlay is painting above the background.
- Light and dark modes each keep their own bucket; the value you see may not be the one you tuned in the other mode.

</details>

<details>
<summary><b>A video wallpaper blinks black when it loops</b></summary>

- That is the near-black frame a decoder emits at 0:00. Three gates stop it: the engine holds dark frames, the host refuses a suddenly dark composite, and the client compares against the last accepted frame.
- If it still happens, export a log and look for `capture.lum`, `capture.refused` and `blackframe:`.
- A genuinely dark wallpaper is never fought: the rule only fires on "previous frame bright, this one suddenly dark", at most two refusals.

</details>

<details>
<summary><b>No sound / the motion does not react</b></summary>

- Local playlist: make sure "Play local audio" is on, then press "Preview" once to satisfy the autoplay policy.
- System audio: the browser must grant sharing; cancelling shows "system audio permission was cancelled".
- Web-wallpaper audio needs `bin/lg-audio.exe`; if missing it falls back to `getDisplayMedia`. Check `audio.spectrum` in the log.
- Make sure "Audio-reactive" is on; it only affects the shader's `uBeat`, not playback itself.

</details>

<details>
<summary><b>Wallpaper Engine is reported as not detected</b></summary>

- Confirm WE was installed through Steam and `steamapps/workshop/content/431960` exists.
- The plugin reads `HKCU\Software\Valve\Steam\SteamPath` and `libraryfolders.vdf`; if a library lives on an external drive, make sure the drive letter is reachable.
- You can still use the plugin without WE: local files, the property sheet and presets all work; only the library grid is missing.

</details>

<details>
<summary><b>My iGPU gets hot / drops frames</b></summary>

- Pick the "iGPU safe" smart preset: 30 FPS with dynamic resolution on.
- Lower "Background blur" and "Liquid flow", or set flow to 0 for render-on-demand.
- Turn off "Composite occluded windows" to skip per-capture window compositing.
- Do not push an iGPU above 40 FPS: on a machine without a discrete card, the extra frames are mostly heat.

</details>

## Ecosystem and licence

- **Wallpaper Engine** (Steam AppID `431960`): library scanning, project typing and property semantics all follow it; videos stream directly, web wallpapers render locally, scene wallpapers are unsupported.
- **[elysia395/dsh-wallpaper-engine](https://github.com/elysia395/dsh-wallpaper-engine)**: the compatibility target of the third module. Both can be installed; only one supplies the background at a time.
- **DeepSeek Harness**: host plugin mechanism, `webServer`, `theme.overrideTokens()`, `sidebar.panellist` / `main` slots, and the locale service.

Found a bug? Include host / plugin versions, OS, GPU, reproduction steps and a **redacted diagnostic log** in [Issues](https://github.com/ShuoweiFu/DSH-Theme-Engine/issues).

## Licence

[Apache License 2.0](LICENSE) © DSH Theme Engine contributors

Commercial use, modification and redistribution are allowed with copyright and licence notices retained. The native helpers are built with GCC (MinGW-w64) and statically link libstdc++ / libgcc under the GCC Runtime Library Exception; see [LICENSE](LICENSE) and [NOTICE](NOTICE).