window.__ModuleLoader__.load({
	id: "dsh-theme-engine",
	factory: (require) => {
		const React = require("react");
		const { createElement: h, Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore } = React;

		const SOURCE = "dsh-liquid-glass";
		const STORAGE_KEY = "dsh-liquid-glass.settings.v3";
		const LEGACY_STORAGE_KEYS = ["dsh-liquid-glass.settings.v2"];
		const API = "/liquid-glass";
		/** Bumped whenever the mapping or the settings contract changes; visible via /liquid-glass/state. */
		const CLIENT_BUILD = "v.26.12.05.210901";
		const LOAD_TAG = String((globalThis.__lgLoadCount = (globalThis.__lgLoadCount || 0) + 1));
		/**
		 * Appearance values are archived per colour mode. These ids and keys are
		 * shared by the settings model, the panel and the transition code; do not
		 * rename them without migrating storage (see 03-settings.js).
		 */
		const MODE_IDS = Object.freeze(["auto", "light", "dark", "custom", "intelligent"]);
		const MODE_KEYS = Object.freeze(["tint", "veil", "dim", "ink", "customColor", "autoInvert"]);
		const MODE_DEFAULTS = Object.freeze({ tint: 0.55, veil: 0.34, dim: 0.08, ink: "auto", customColor: "#8ab4ff", autoInvert: true });

		/**
		 * The theme engine hosts independent background modules; each one keeps
		 * its own copy of the appearance knobs below so switching modules never
		 * inherits the other module's look.
		 */
		const MODULE_IDS = Object.freeze(["glass", "wallpaper", "elysia"]);
		/** Wallpaper Engine alignment ids, in the order the shader branches on. */
		const FIT_IDS = Object.freeze(["cover", "contain", "stretch", "pixel"]);
		const APPEARANCE_SCALARS = Object.freeze(["blur", "saturation", "flow", "colorMode", "customColor", "autoInvert", "ink"]);
		const DEFAULT_SETTINGS = Object.freeze({
			enabled: true,
			wallpaper: true,
			blur: 10,
			saturation: 1.4,
			tint: 0.55,
			veil: 0.34,
			dim: 0.08,
			refreshSec: 6,
			flow: 0.9,
			fps: 30,
			autoScale: true,
			source: "desktop",
			wePath: "",
			weId: "",
			filePath: "",
			// Web wallpapers: the host mirrors one workshop folder at a time, so the
			// folder is the thing we store; the URL is rebuilt every session.
			webPath: "",
			webTitle: "",
			webPreview: "",
			colorMode: "auto",
			customColor: "#8ab4ff",
			autoInvert: true,
			audio: { enabled: false, list: [], rate: 1, volume: 0.6, reactive: true },
			renderMode: "webgl",
			behind: true,
			ink: "auto",
			preset: "auto",
			module: "glass",
			island: false,
			weGlass: true,
			// Wallpaper property sheet: per-wallpaper playback and framing, the same
			// knobs Wallpaper Engine exposes in its own properties panel.
			wp: { fit: "cover", panX: 50, panY: 50, flipX: false, flipY: false, rate: 1, volume: 0, muted: true },
			wpPresets: [],
			wpProps: {},
			wePanel: false,
			modeValues: Object.fromEntries(MODE_IDS.map((id) => [id, { ...MODE_DEFAULTS }])),
			moduleValues: Object.fromEntries(
				MODULE_IDS.map((id) => [
					id,
					{
						blur: 10,
						saturation: 1.4,
						flow: 0.9,
						colorMode: "auto",
						customColor: "#8ab4ff",
						autoInvert: true,
						ink: "auto",
						modeValues: Object.fromEntries(MODE_IDS.map((mode) => [mode, { ...MODE_DEFAULTS }]))
					}
				])
			)
		});

		/**
		 * One cap for both backends: above 1.5x the wallpaper is blurred by the
		 * shader anyway, so the extra fragments are invisible but the GPU still
		 * pays DPR虏 of them. WebGL used to cap at 1 while WebGPU capped at 2,
		 * which made the two engines resolve noticeably differently on HiDPI.
		 */
		const DPR_CAP = 1.5;

		/** Power hint for the renderer: high-end presets ask for the dGPU. */
		function preferredPower(preset, tier) {
			return preset === "beast" || tier === "beast" ? "high-performance" : "low-power";
		}

		/**
		 * Hardware profiles. A preset only writes the knobs that keep the machine
		 * alive (engine, frame cap, dynamic resolution, occluded-window
		 * compositing) —never the wallpaper, the look or the capture cadence the
		 * user picked, so switching profile cannot repaint their glass.
		 */
		const PRESETS = Object.freeze({
			// Integrated GPU / unknown: 30 fps, DRS on.
			igpu: Object.freeze({ renderMode: "webgl", fps: 30, autoScale: true, behind: true }),
			// Entry discrete card: 60 fps, DRS on.
			balanced: Object.freeze({ renderMode: "webgl", fps: 60, autoScale: true, behind: true }),
			// High-end discrete card: WebGPU, uncapped-ish frame rate, no DRS.
			beast: Object.freeze({ renderMode: "webgpu", fps: 144, autoScale: false, behind: true })
		});
		const SAFE_FPS = Object.freeze({ igpu: 30, unknown: 30, balanced: 60, beast: 144 });
		const PRESET_OF_TIER = Object.freeze({ igpu: "igpu", unknown: "igpu", balanced: "balanced", beast: "beast" });
		const PRESET_IDS = Object.freeze(["auto", "igpu", "balanced", "beast"]);

		/**
		 * Latest quantised wallpaper sample, shared with the settings panel so it
		 * can show the measured brightness. 0.11 kept this in a useState scoped to
		 * the overlay and then *used it in the panel's scope* —a ReferenceError on
		 * every panel render. A plain object fixes that without adding a store.
		 */
		const inkProbe = { sample: null };

		/** Cached across reloads: the probe costs one throwaway GL context. */
		const HW = (globalThis.__lgHardware ??= { probed: false, renderer: "", vendor: "", tier: "unknown", webgpu: false });

		function classifyGpu(raw) {
			const text = String(raw || "");
			// Apple silicon is an integrated GPU sharing the CPU's package and power
			// budget: treat it as the protective profile, never the beast one.
			if (/apple\s*m\d|apple\s*gpu/i.test(text)) return "igpu";
			if (/rtx\s*(40|50)\d{2}|rtx\s*a\d{4}|rx\s*9\d{3}|arc\s*b\d{3}/i.test(text)) return "beast";
			if (/\brtx\b|\bgtx\b|rx\s*[5-7]\d{2}|radeon\s*rx|arc\s*a\d{3}/i.test(text)) return "balanced";
			if (/intel|iris|uhd|\bhd\s*graphics|radeon\s*(graphics|vega)|vega\s*\d|mali|adreno|powervr|swiftshader|llvmpipe|basic\s*render|microsoft\s*basic/i.test(text)) {
				return "igpu";
			}
			return "unknown";
		}

		function probeHardware() {
			if (HW.probed) return HW;
			HW.probed = true;
			try {
				const canvas = document.createElement("canvas");
				canvas.width = 1;
				canvas.height = 1;
				const gl = canvas.getContext("webgl2") || canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
				if (gl) {
					const debug = gl.getExtension("WEBGL_debug_renderer_info");
					HW.renderer = String((debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || "").trim();
					HW.vendor = String((debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)) || "").trim();
					// Free the probe context immediately: leaving it alive would cost a
					// second GPU context for the whole session.
					gl.getExtension("WEBGL_lose_context")?.loseContext();
				}
			} catch {
				// A blocked probe only means we stay on the protective profile.
			}
			try {
				HW.webgpu = Boolean(navigator.gpu);
			} catch {
				HW.webgpu = false;
			}
			HW.tier = classifyGpu(`${HW.vendor} ${HW.renderer}`);
			return HW;
		}
		const zh = {
			section: "主题引擎",
			title: "主题引擎",
			look: "外观",
			renderGroup: "渲染与状态",
			intro: "一个总插件，三种背景模块：内置液态玻璃、Wallpaper Engine、elysia395 兼容。三者互斥，灵动岛可独立开启。",
			enable: "启用主题引擎",
			weTabInstalled: "已安装",
			weTabDiscover: "发现",
			weTabWorkshop: "创意工坊",
			weTabDisabled: "此版本只展示已安装的壁纸",
			weFilterResults: "筛选结果",
			weProps: "属性",
			wePropColor: "主题配色",
			wePropColorAuto: "跟随壁纸",
			wePropVolume: "音量",
			wePropSpeed: "播放速度",
			wePropAlign: "对齐方式",
			wePropOffset: "位置",
			wePropFlip: "翻转",
			wePropFilter: "图片筛选器",
			wePropColorOptions: "显示颜色选项",
			wePresets: "您的预设",
			wePresetLoad: "加载",
			wePresetSave: "保存",
			wePresetSaved: "预设已保存到本机。",
			wePresetLoaded: "已加载本机预设。",
			weApplyAll: "应用到所有壁纸",
			weShare: "分享 JSON",
			weShareDone: "已生成分享 JSON（界面演示）。",
			weSelectHint: "先在左侧选择一张壁纸，右侧会显示它的属性。",
			wePlaylist: "播放列表",
			wePlaylistHint: "播放列表由 Wallpaper Engine 接管。",
			weRead: "读取",
			weReadHint: "读取功能由 Wallpaper Engine 接管。",
			weSave: "保存",
			weConfig: "配置",
			weConfigHint: "更多配置请打开 Wallpaper Engine。",
			weAdd: "添加壁纸",
			weEditor: "打开壁纸编辑器",
			weConfirm: "确认",
			weCancel: "取消",
			weAlignCover: "覆盖",
			weAlignContain: "包含",
			weAlignStretch: "拉伸",
			weAlignCenter: "居中",
			weFilterNone: "无",
			weFilterMono: "黑白",
			weFilterWarm: "暖色",
			moduleTitle: "背景模块",
			moduleHint: "液态玻璃背景、壁纸引擎、elysia395 兼容三者互斥，只能开启一个；灵动岛独立，可与任意模块同时开启。",
			moduleGlass: "液态玻璃背景",
			moduleGlassHint: "内置渲染：桌面实时捕获 + 13-tap 高斯液态玻璃",
			moduleWallpaper: "壁纸引擎",
			moduleWallpaperHint: "读取 Wallpaper Engine 壁纸库并实时播放",
			moduleElysia: "elysia395 壁纸引擎兼容",
			moduleElysiaHint: "已检测到，可接管其设置",
			elysiaProfile: "配置文件：",
			elysiaRestart: "插件已安装，重启 DSH 后它的壁纸层才会加载；两者同时开启会各画一层。",
			elysiaMissing: "没有在 profile 的依赖或 node_modules 里找到壁纸引擎插件。",
			moduleIsland: "灵动岛",
			moduleIslandHint: "独立模块，可与其他模块同时开启",
			wallpaperGlassHint: "背景模糊、饱和度、玻璃着色、霜面浓度、压暗与液态流动属于玻璃层参数，壁纸引擎与液态玻璃共用同一层玻璃，统一在「液态玻璃背景」里调整。",
			wallpaperGlassJump: "去调整玻璃外观",
			appearanceSharedHint: "外观参数按模块各存一份：这里调整的是当前模块（液态玻璃或壁纸引擎）自己的外观，切换模块不会互相影响。",
			moduleWeGlass: "启用液态玻璃",
			moduleWeGlassHint: "关闭后壁纸引擎只显示原始壁纸，不再叠加液态玻璃效果。",
			moduleIslandNote: "灵动岛是叠加层，功能施工中；开启后不会替换当前背景模块。",
			modulePlugin: "插件管理",
			modulePluginHint: "本插件的版本、更新与运行状态。",
			pluginHint: "模块选择、检查更新与壁纸状态集中在这里。",
			moduleLocked: "安装 elysia395 壁纸引擎后，这里会出现兼容选项。",
			wallpaper: "同步桌面壁纸",
			wallpaperHint: "抓取当前桌面（含 Wallpaper Engine 动态壁纸）；窗口后面压着别的应用时，会把那个应用被遮住的部分一起合成进来。",
			blur: "背景模糊",
			saturation: "背景饱和",
			tint: "玻璃着色",
			veil: "霜面浓度",
			veilHint: "越低越通透（接近裸玻璃），越高越像磨砂玻璃；文字在亮壁纸上对比不足时，把它调高一点。",
			dim: "壁纸压暗",
			flow: "液态流动",
			flowHint: "壁纸折射、色散与高光的流动强度。",
			sourceLabel: "背景来源",
			sourceHint: "「真实桌面」按屏幕坐标 1:1 映射桌面（含图标）；「壁纸本体」只取壁纸原图，不含图标。",
			sourceDesktop: "真实桌面（含图标）",
			sourceWallpaper: "壁纸本体（无图标）",
			refreshNow: "立即刷新",
			reset: "恢复默认",
			status: "壁纸状态",
			ready: "已同步",
			missing: "未找到壁纸",
			error: "读取失败",
			off: "已关闭",
			unknown: "—",
			version: "版本",
			moveHint: "桌面上移动鼠标，可以看到玻璃上的高光跟随。",
			perf: "性能保护",
			fps: "最大帧率",
			fpsHint: "核显建议 30；「无限制」只在独显台式机上使用。",
			autoScale: "自动降分辨率",
			renderMode: "渲染引擎",
			renderModeHint: "WebGL 兼容最好；WebGPU 需要显卡/浏览器支持。两种模式都由 Shader 完成高斯模糊。",
			renderWebgl: "WebGL（推荐）",
			renderWebgpu: "WebGPU（实验）",
			webgpuUnavailable: "此环境不支持 WebGPU，已自动切回 WebGL。",
			autoScaleHint: "帧时间过高时降低着色器分辨率保命，流畅后自动恢复。",
			unlimited: "无限制",
			staticMode: "显卡渲染异常：已切换为静态半透明遮罩兜底。冷却后点「重新尝试」恢复液态玻璃。",
			autoDisabled: "连续两次显卡异常，已自动关闭液态玻璃。确认机器冷却后再手动开启。",
			retry: "重新尝试",
			noticeClose: "知道了",
			renderer: "渲染模式",
			running: "流动中",
			idleState: "按需渲染",
			pausedState: "已暂停",
			frozen: "冻结（静态）",
			scale: "渲染分辨率",
			frames: "累计帧",
			hardware: "显卡",
			hardwareHint: "启动时静默读取（WEBGL_debug_renderer_info），只用于选择性能档位，不会上传到任何地方。",
			preset: "智能预设",
			presetHint: "按显卡自动选择性能档位；切换只改帧率/引擎/分辨率上限，不会动你的壁纸与观感设置。",
			presetAuto: "自动（跟随显卡）",
			presetIgpu: "核显保命档",
			presetBalanced: "独显均衡档",
			presetBeast: "火神狂暴档",
			tier_igpu: "核显",
			tier_balanced: "入门独显",
			tier_beast: "高端独显",
			tier_unknown: "未知显卡",
			igpuNotice: "检测到核显，已为你开启性能保护模式：30 帧、自动降分辨率。",
			balancedNotice: "检测到独立显卡，已启用均衡模式：60 帧 + 自动降分辨率。",
			beastNotice: "检测到高性能显卡，已启用狂暴模式：WebGPU + 高阶帧率。",
			presetClamped: "该档位超出显卡安全范围，已自动回落到保护配置。",
			fpsWarn: "核显超过 40 帧只会更烫，不会更顺滑。",
			behind: "合成被遮挡的窗口",
			behindHint: "开启后，窗口后面压着的应用会被一起拍进背景，玻璃里能透出它们（每次抓取多花 0.3–0.8 秒）；关掉只保留桌面底图。",
			ink: "文字颜色",
			inkHint: "按背景亮度自动切换黑/白文字；手动选择会被尊重，不再被改写",
			inkHintWeb: "取样自壁纸缩略图（网页内容读不到像素）",
			inkAuto: "自动（按背景亮度）",
			inkDark: "深色文字",
			inkLight: "浅色文字",
			updateGroup: "更新与下载",
			updateHint: "从 npm、GitHub 和 git 三个渠道查询最新版本；「下载」会打开对应页面。",
			checkUpdate: "检查更新",
	diagGroup: "诊断日志",
	diagHint: "在别的电脑上测试时，点一下导出，生成一份包含版本、硬件、壁纸状态和页面快照的日志文件，发回来即可。",
	exportLog: "导出日志",
	exporting: "正在导出…",
	copyLog: "复制日志",
	logSaved: "已保存到",
	logCopied: "已复制到剪贴板。",
	logHostOnly: "页面快照未能随请求上传，日志只含宿主信息。",
	logHostMissing: "导出接口尚未加载（重启桌面端后可用），已改为下载页面快照：",
			checking: "检查中…",
			updateCurrent: "当前版本",
			updateUpToDate: "已是最新",
			updateAvailable: "有新版本",
			updateFailed: "检查失败",
			updateNotPublished: "尚未发布",
			updateTimeout: "网络超时",
			updateUnreachable: "无法访问",
			download: "下载",
			updateInstallHint: "其他电脑安装：插件管理器 → 安装 → dsh-theme-engine。",
			sourceWe: "Wallpaper Engine 项目",
			sourceFile: "本地文件",
			weGroup: "壁纸中枢（Wallpaper Engine）",
			weHint: "读取本机 Steam 与 Wallpaper Engine 的壁纸库：视频壁纸可直接成为玻璃背景；场景/网页壁纸由 WE 播放，经实时桌面捕获进入玻璃。",
			weNoEngine: "本机未安装 Wallpaper Engine：下面的属性面板与本地文件照样能用，壁纸库不会出现。",
			weHintAlign: "对齐方式、位置、翻转与播放速度只作用于玻璃背景这一层，不改动 Wallpaper Engine 本身的设置。",
			weAlignPixel: "像素（1:1）",
			wePropMute: "静音",
			wePropMuteHint: "壁纸默认静音；打开音量后需要手动关闭静音才会出声。",
			wePropAudio: "系统音频",
			wePropAudioHint: "音域回响这类壁纸要读系统声音才会动。启用后按 128 段频谱送进页面；被拒绝时页面自动回落到内置合成谱。",
			weAudioStart: "启用",
			weAudioStop: "停止",
			weAudioLive: "已连接",
			weAudioDenied: "被拒绝",
			weAudioAsking: "请求中",
			weAudioIdle: "未启用",
			weAudioStale: "需重启 DSH",
			wePropReset: "恢复默认属性",
			weOwnProps: "壁纸参数",
			weOwnHint: "这些控件由壁纸自己的 project.json 定义，和 Wallpaper Engine 的“属性”面板一致；改动会实时下发。",
			weOwnScheme: "主题配色",
				wePanelShow: "显示壁纸自带的设置面板",
				wePanelShowHint: "默认收起。壁纸自己画的设置抽屉会盖在对话上，需要调壁纸参数时再打开。",
			wePresetName: "预设名称",
			wePresetDelete: "删除",
			wePresetEmpty: "还没有预设：调好属性后起个名字保存。",
			weShareHint: "这里是预设 JSON，可复制给别人，也可粘贴别人的 JSON 后点导入。",
			weImport: "导入",
			weJsonBad: "这段 JSON 读不出来，检查一下再试。",
			weStorePage: "Wallpaper Engine（Steam 商店）",

			weMissing: "未检测到 Wallpaper Engine",
			weRunning: "Wallpaper Engine 运行中",
			weNotRunning: "Wallpaper Engine 未运行",
			weCurrent: "当前：",
			weRefresh: "刷新壁纸库",
			weLoading: "读取中…",
			weStore: "瓦特加速器（微软商店）",
			weSearch: "搜索壁纸…",
			weFilter_all: "全部",
			weFilter_video: "视频",
			weFilter_scene: "场景",
			weFilter_web: "网页",
			weType_video: "视频",
			weType_scene: "场景",
			weType_web: "网页",
			weType_other: "其他",
			weType_app: "应用",
			weGold: "Wallpaper Engine 金标",
			weEmpty: "没有符合筛选条件的壁纸。",
			weCustom: "自定义壁纸文件",
			weCustomHint: "也可以直接选择本机的图片 / 视频文件作为玻璃背景",
			weBrowse: "浏览文件",
			weClear: "清除",
			weApplied: "已应用为该玻璃背景。",
			wePreviewOnly: "场景/网页壁纸没有可读的画面，这里显示它的预览图；不会改动你桌面上的壁纸。",
			wePreviewNone: "这一项没有预览图，也没有可直接读取的视频文件。",
			weSceneUnsupported: "场景壁纸无法直接读取，暂不支持。",
			weSceneFlag: "不支持",
			weWebOpening: "正在准备网页壁纸沙箱…",
			weWebApplied: "网页壁纸已在沙箱里渲染，玻璃效果覆盖在它上面。",
			weWebFailed: "网页壁纸打不开：这一项没有可用的 index.html，已回退。",
			weGlassGroup: "玻璃外观",
			modesGroup: "外观模式（四象）",
			modesIndependentHint: "每个模式各自保存参数：切到浅色调的数值不会影响深色。",
			modeResetColor: "恢复默认色",
			modeSampledColor: "当前主色",
			modeResample: "重新取色",
			modesHint: "让玻璃颜色跟随壁纸或手动指定；只覆盖玻璃面板底色，不改 DSH 自身主题设置。",
			mode_auto: "跟随主题",
			mode_light: "浅色",
			mode_dark: "深色",
			mode_custom: "自定义颜色",
			mode_intelligent: "智能取色",
			modeHint_auto: "玻璃底色跟随 DSH 深浅主题（当前行为）。",
			modeHint_light: "始终使用浅色玻璃。",
			modeHint_dark: "始终使用深色玻璃。",
			modeHint_custom: "从下方颜色生成整套玻璃底色。",
			modeHint_intelligent: "从当前壁纸主色生成玻璃底色。",
			modeCustomColor: "玻璃主色",
			modeAutoInvert: "始终使用深色玻璃",
			modeAutoInvertHint: "壁纸再亮也保持深色玻璃：深色底、浅色字、深色卡片。霜层只按文字是否清楚自动加厚，不会为了变亮把卡片刷成白底。关闭则跟随 DSH 主题。",
			browserRoots: "磁盘",
			browserUp: "上一级",
			browserEmpty: "这里没有可用的媒体文件。",
			audioGroup: "声音（声临其境）",
			audioHint: "给玻璃背后配音：可以用 Wallpaper Engine 自带的声音（由它自己播放），也可以在这里放本地音乐播放列表，并让玻璃随节拍律动。",
			audioEnable: "播放本地音频",
			audioPlaylist: "播放列表",
			audioPlaylistHint: "支持 mp3 / flac / wav / ogg / m4a / aac / opus；按顺序循环播放。",
			audioAdd: "添加音频",
			audioEmpty: "还没有音频文件。",
			audioRate: "播放倍速",
			audioVolume: "音量",
			audioReactive: "音频律动",
			audioReactiveHint: "把音频能量传给 Shader，让液面随节拍起伏（低音更明显）。",
			audioSystem: "系统音频",
			audioSystemHint: "捕获本机正在播放的声音用于律动（需要浏览器授权共享），不会二次播放。",
			audioSystemOn: "开启系统音频",
			audioSystemOff: "关闭系统音频",
			audioTest: "试听",
			audioBlocked: "浏览器拦截了自动播放，点「试听」开始播放。",
			audioSystemDenied: "已取消系统音频授权。",
			audioFailed: "音频加载失败。"

		};
		const en = {
			section: "Theme Engine",
			title: "Theme Engine",
			look: "Appearance",
			renderGroup: "Rendering & status",
			intro: "One plugin, three background modules: built-in Liquid Glass, Wallpaper Engine and elysia395 compatibility. Pick exactly one; Dynamic Island is independent.",
			enable: "Enable Theme Engine",
			weTabInstalled: "Installed",
			weTabDiscover: "Discover",
			weTabWorkshop: "Workshop",
			weTabDisabled: "Only installed wallpapers are shown here",
			weFilterResults: "Filtered",
			weProps: "Properties",
			wePropColor: "Color theme",
			wePropColorAuto: "Follow wallpaper",
			wePropVolume: "Volume",
			wePropSpeed: "Playback speed",
			wePropAlign: "Alignment",
			wePropOffset: "Position",
			wePropFlip: "Flip",
			wePropFilter: "Image filter",
			wePropColorOptions: "Show color options",
			wePresets: "Your presets",
			wePresetLoad: "Load",
			wePresetSave: "Save",
			wePresetSaved: "Preset saved locally.",
			wePresetLoaded: "Local preset loaded.",
			weApplyAll: "Apply to all wallpapers",
			weShare: "Share JSON",
			weShareDone: "Share JSON generated (UI demo).",
			weSelectHint: "Pick a wallpaper on the left to see its properties here.",
			wePlaylist: "Playlist",
			wePlaylistHint: "The playlist is handled by Wallpaper Engine.",
			weRead: "Read",
			weReadHint: "Reading is handled by Wallpaper Engine.",
			weSave: "Save",
			weConfig: "Config",
			weConfigHint: "Open Wallpaper Engine for the full configuration.",
			weAdd: "Add wallpaper",
			weEditor: "Open wallpaper editor",
			weConfirm: "Confirm",
			weCancel: "Cancel",
			weAlignCover: "Cover",
			weAlignContain: "Contain",
			weAlignStretch: "Stretch",
			weAlignCenter: "Center",
			weFilterNone: "None",
			weFilterMono: "Monochrome",
			weFilterWarm: "Warm",
			moduleTitle: "Background module",
			moduleHint: "Liquid Glass, Wallpaper Engine and elysia395 compatibility are mutually exclusive: pick one. Dynamic Island is independent and can run alongside any module.",
			moduleGlass: "Liquid Glass background",
			moduleGlassHint: "Built-in renderer: live desktop capture + 13-tap Gaussian glass",
			moduleWallpaper: "Wallpaper Engine",
			moduleWallpaperHint: "Reads the Wallpaper Engine library and plays it live",
			moduleElysia: "elysia395 engine compatibility",
			moduleElysiaHint: "Detected here; can take over its settings",
			elysiaProfile: "Profile:",
			elysiaRestart: "The plugin is installed; its wallpaper layer only loads after DSH restarts. With both on, each paints its own layer.",
			elysiaMissing: "No wallpaper engine plugin found in the profile dependencies or node_modules.",
			moduleIsland: "Dynamic Island",
			moduleIslandHint: "Independent module, runs with any other module",
			wallpaperGlassHint: "Blur, saturation, tint, frost, dim and flow belong to the glass layer. Wallpaper Engine and Liquid Glass share the same layer, so they are tuned under \"Liquid Glass\".",
			wallpaperGlassJump: "Tune glass appearance",
			appearanceSharedHint: "Appearance is stored per module: these knobs edit the current module's own copy, so switching modules never inherits the other look.",
			moduleWeGlass: "Enable liquid glass",
			moduleWeGlassHint: "Turn off to show the raw wallpaper without the liquid glass layer.",
			moduleIslandNote: "Dynamic Island is an overlay and still under construction; it never replaces the active background module.",
			modulePlugin: "Plugin manager",
			modulePluginHint: "Version, updates and runtime status for this plugin.",
			pluginHint: "Module choice, update checks and wallpaper status live here.",
			moduleLocked: "Install the elysia395 wallpaper engine to unlock the compatibility option.",
			wallpaper: "Sync desktop wallpaper",
			wallpaperHint: "Captures the live desktop (Wallpaper Engine included); when another app sits behind this window, the occluded part of that app is composited in too.",
			blur: "Background blur",
			saturation: "Background saturation",
			tint: "Glass tint",
			veil: "Frost density",
			veilHint: "Lower is clearer (bare glass), higher is more frosted; raise it a little when text is hard to read over a bright wallpaper.",
			dim: "Wallpaper dim",
			flow: "Liquid flow",
			flowHint: "Strength of the refraction, dispersion and moving highlights.",
			sourceLabel: "Background source",
			sourceHint: "Real desktop maps the desktop 1:1 in screen space (icons included); Wallpaper only takes the icon-free wallpaper picture.",
			sourceDesktop: "Real desktop (icons)",
			sourceWallpaper: "Wallpaper only (no icons)",
			refreshNow: "Refresh now",
			reset: "Reset",
			status: "Wallpaper status",
			ready: "Synced",
			missing: "No wallpaper found",
			error: "Read failed",
			off: "Disabled",
			unknown: "—",
			version: "Version",
			moveHint: "Move the pointer over the window to see the glass highlights follow.",
			perf: "Performance guard",
			fps: "Max frame rate",
			fpsHint: "30 is the safe choice on integrated GPUs; use unlimited only on a discrete desktop GPU.",
			autoScale: "Dynamic resolution",
			renderMode: "Renderer",
			renderModeHint: "WebGL is the most compatible; WebGPU needs GPU/browser support. Both run their Gaussian blur in the shader.",
			renderWebgl: "WebGL (recommended)",
			renderWebgpu: "WebGPU (experimental)",
			webgpuUnavailable: "WebGPU is unavailable here; switched back to WebGL.",
			autoScaleHint: "Drops the shader resolution when frame times spike, and restores it when smooth again.",
			unlimited: "Unlimited",
			staticMode: "Graphics failure: switched to the static translucent fallback. When the machine cools down, press Retry to restore liquid glass.",
			autoDisabled: "The GPU failed twice, so liquid glass was disabled automatically. Re-enable it after the machine cools down.",
			retry: "Retry",
			noticeClose: "Got it",
			renderer: "Renderer",
			running: "Flowing",
			idleState: "On demand",
			pausedState: "Paused",
			frozen: "Frozen (static)",
			scale: "Resolution",
			frames: "Frames",
			hardware: "GPU",
			hardwareHint: "Read silently at startup (WEBGL_debug_renderer_info) only to pick a performance profile; it never leaves the machine.",
			preset: "Smart preset",
			presetHint: "Picks a performance profile from the detected GPU; switching only touches frame rate, engine and resolution caps, not your wallpaper or look.",
			presetAuto: "Auto (follow GPU)",
			presetIgpu: "Integrated (safe)",
			presetBalanced: "Discrete (balanced)",
			presetBeast: "High-end (unleashed)",
			tier_igpu: "Integrated",
			tier_balanced: "Entry discrete",
			tier_beast: "High-end discrete",
			tier_unknown: "Unknown GPU",
			igpuNotice: "Integrated GPU detected. Performance guard enabled: 30 fps, dynamic resolution.",
			balancedNotice: "Discrete GPU detected. Balanced mode enabled: 60 fps with dynamic resolution.",
			beastNotice: "High-end GPU detected. Unleashed mode enabled: WebGPU with a high frame cap.",
			presetClamped: "That profile exceeds your GPU's safe range, so it was reset to the protective configuration.",
			fpsWarn: "Above 40 fps an integrated GPU only gets hotter, not smoother.",
			behind: "Composite occluded windows",
			behindHint: "When on, apps sitting behind the window are captured into the background too, so the glass shows them (+0.3–0.8 s per capture); off keeps only the desktop.",
			ink: "Text colour",
			inkHint: "Picks black or white text from the background; a manual choice is respected and never rewritten",
			inkHintWeb: "Sampled from the wallpaper preview (page pixels are unreadable)",
			inkAuto: "Auto (by background)",
			inkDark: "Dark text",
			inkLight: "Light text",
			updateGroup: "Updates & downloads",
			updateHint: "Queries npm, GitHub and git for the newest version; Download opens that channel's page.",
			checkUpdate: "Check for updates",
	diagGroup: "Diagnostic log",
	diagHint: "Testing on another computer? Export a log with the versions, the hardware, the wallpaper state and a page snapshot, then send the file back.",
	exportLog: "Export log",
	exporting: "Exporting…",
	copyLog: "Copy log",
	logSaved: "Saved to",
	logCopied: "Copied to the clipboard.",
	logHostOnly: "The page snapshot did not ride along; the log carries the host half only.",
	logHostMissing: "The export route is not loaded yet (restart the desktop app), so the page snapshot was downloaded instead:",
			checking: "Checking…",
			updateCurrent: "Current version",
			updateUpToDate: "Up to date",
			updateAvailable: "Update available",
			updateFailed: "Check failed",
			updateNotPublished: "Not published yet",
			updateTimeout: "Network timeout",
			updateUnreachable: "Unreachable",
			download: "Download",
			updateInstallHint: "Install on another machine: plugin manager → install → dsh-theme-engine.",
			sourceWe: "Wallpaper Engine project",
			sourceFile: "Local file",
			weGroup: "Wallpaper centre (Wallpaper Engine)",
			weHint: "Reads the local Steam / Wallpaper Engine library: video wallpapers can back the glass directly; scenes and web wallpapers are played by WE and arrive through the live desktop capture.",
			weNoEngine: "Wallpaper Engine is not installed: the property sheet and local files below still work, the library will not appear.",
			weHintAlign: "Alignment, position, flip and playback speed only affect the glass layer; Wallpaper Engine's own settings are untouched.",
			weAlignPixel: "Pixel (1:1)",
			wePropMute: "Mute",
			wePropMuteHint: "Wallpapers start muted; raise the volume and turn mute off to hear them.",
			wePropAudio: "System audio",
			wePropAudioHint: "Audio-reactive wallpapers need the system mix to move. Enabling sends 128 spectrum bins into the page; if the capture is refused the page falls back to its built-in sweep.",
			weAudioStart: "Enable",
			weAudioStop: "Stop",
			weAudioLive: "Live",
			weAudioDenied: "Refused",
			weAudioAsking: "Asking",
			weAudioIdle: "Off",
			weAudioStale: "Restart DSH",
			wePropReset: "Reset properties",
			weOwnProps: "Wallpaper properties",
			weOwnHint: "These controls come from the wallpaper's own project.json, the same panel Wallpaper Engine shows. Changes apply immediately.",
			weOwnScheme: "Scheme color",
				wePanelShow: "Show the wallpaper's own settings panel",
				wePanelShowHint: "Hidden by default: the drawer the wallpaper draws sits on top of the chat. Turn it on when you need its controls.",
			wePresetName: "Preset name",
			wePresetDelete: "Delete",
			wePresetEmpty: "No presets yet: dial the properties in, name them and save.",
			weShareHint: "Preset JSON lives here: copy it to someone else, or paste theirs and press import.",
			weImport: "Import",
			weJsonBad: "That JSON could not be parsed; check it and try again.",
			weStorePage: "Wallpaper Engine (Steam store)",

			weMissing: "Wallpaper Engine not detected",
			weRunning: "Wallpaper Engine is running",
			weNotRunning: "Wallpaper Engine is not running",
			weCurrent: "Current:",
			weRefresh: "Refresh library",
			weLoading: "Reading…",
			weStore: "Watt accelerator (Microsoft Store)",
			weSearch: "Search wallpapers…",
			weFilter_all: "All",
			weFilter_video: "Video",
			weFilter_scene: "Scene",
			weFilter_web: "Web",
			weType_video: "Video",
			weType_scene: "Scene",
			weType_web: "Web",
			weType_other: "Other",
			weType_app: "App",
			weGold: "Wallpaper Engine badge",
			weEmpty: "No wallpaper matches the current filter.",
			weCustom: "Custom wallpaper file",
			weCustomHint: "Or pick a local image / video file as the glass background",
			weBrowse: "Browse files",
			weClear: "Clear",
			weApplied: "Applied as the glass background.",
			wePreviewOnly: "Scenes and web wallpapers have no frame we can read, so this shows their preview still — nothing on your desktop is touched.",
			wePreviewNone: "This item ships no preview image and no video file we can stream.",
			weSceneUnsupported: "Scene wallpapers cannot be read directly — not supported yet.",
			weSceneFlag: "NOT SUPPORTED",
			weWebOpening: "Preparing the web wallpaper sandbox…",
			weWebApplied: "The web wallpaper runs in a sandbox; the glass renders above it.",
			weWebFailed: "This web wallpaper could not be opened: no usable index.html. Reverted.",
			weGlassGroup: "Glass look",
			modesGroup: "Appearance modes",
			modesIndependentHint: "Each mode keeps its own values — tweaking Light never changes Dark.",
			modeResetColor: "Reset colour",
			modeSampledColor: "Sampled colour",
			modeResample: "Resample",
			modesHint: "Let the glass follow the wallpaper or pin a colour; this only overrides the glass surfaces, not the DSH theme itself.",
			mode_auto: "Follow theme",
			mode_light: "Light",
			mode_dark: "Dark",
			mode_custom: "Custom colour",
			mode_intelligent: "Smart sampling",
			modeHint_auto: "Glass follows the DSH light/dark theme (current behaviour).",
			modeHint_light: "Always light glass.",
			modeHint_dark: "Always dark glass.",
			modeHint_custom: "Build the glass palette from the colour below.",
			modeHint_intelligent: "Buid the glass palette from the current wallpaper's dominant colour.",
			modeCustomColor: "Glass colour",
			modeAutoInvert: "Always dark glass",
			modeAutoInvertHint: "Keeps the dark glass on a bright wallpaper too — dark plates, light text — and thickens the frost only as far as the text needs to stay legible, instead of painting white cards. Off follows the DSH theme.",
			browserRoots: "Drives",
			browserUp: "Up",
			browserEmpty: "No usable media file here.",
			audioGroup: "Sound",
			audioHint: "Give the glass a voice: Wallpaper Engine can play its own audio, or add a local playlist here and let the liquid react to the beat.",
			audioEnable: "Play local audio",
			audioPlaylist: "Playlist",
			audioPlaylistHint: "mp3 / flac / wav / ogg / m4a / aac / opus, played in order and looped.",
			audioAdd: "Add audio",
			audioEmpty: "No audio file yet.",
			audioRate: "Playback rate",
			audioVolume: "Volume",
			audioReactive: "Audio reactive",
			audioReactiveHint: "Feeds audio energy to the shader so the liquid pulses with the beat (bass is stronger).",
			audioSystem: "System audio",
			audioSystemHint: "Captures what the machine is playing for the reactive effect (needs browser permission); never played twice.",
			audioSystemOn: "Enable system audio",
			audioSystemOff: "Disable system audio",
			audioTest: "Preview",
			audioBlocked: "The browser blocked autoplay; press Preview to start.",
			audioSystemDenied: "System audio permission was cancelled.",
			audioFailed: "Audio failed to load."

		};

		function dictFor(lang) {
			return String(lang || "").toLowerCase().startsWith("zh") ? zh : en;
		}

		function makeTranslate(lang) {
			const dict = dictFor(lang);
			return (key) => dict[key] ?? key;
		}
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
				behind: source.behind !== false,
				ink: activeMode.ink,
				preset: PRESET_IDS.includes(source.preset) ? source.preset : "auto",
				module,
				island: source.island === true,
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
		function frameFromVideo(url) {
			return new Promise((resolve, reject) => {
				const video = document.createElement("video");
				video.muted = true;
				video.playsInline = true;
				video.preload = "auto";
				video.crossOrigin = "anonymous";
				let settled = false;
				const timer = setTimeout(() => fail(new Error("video frame timeout")), 20_000);
				function cleanup() {
					video.removeAttribute("src");
					try {
						video.load();
					} catch {
						// Detaching an already detached element is harmless.
					}
					video.remove();
				}
				function fail(error) {
					if (settled) return;
					settled = true;
					clearTimeout(timer);
					cleanup();
					reject(error instanceof Error ? error : new Error("video frame failed"));
				}
				video.addEventListener("error", () => fail(new Error("video decode failed")), { once: true });
				video.addEventListener(
					"loadedmetadata",
					() => {
						const duration = Number.isFinite(video.duration) ? video.duration : 0;
						const target = duration > 2 ? Math.min(duration - 0.4, Math.max(0.6, duration * 0.18)) : 0;
						video.addEventListener(
							"seeked",
							() => {
								try {
									const widest = Math.max(video.videoWidth, video.videoHeight);
									const scale = Math.min(1, 2048 / Math.max(1, widest));
									const snapshot = document.createElement("canvas");
									snapshot.width = Math.max(1, Math.round(video.videoWidth * scale));
									snapshot.height = Math.max(1, Math.round(video.videoHeight * scale));
									snapshot.getContext("2d").drawImage(video, 0, 0, snapshot.width, snapshot.height);
									if (settled) return;
									settled = true;
									clearTimeout(timer);
									cleanup();
									resolve(snapshot);
								} catch (error) {
									fail(error);
								}
							},
							{ once: true }
						);
						try {
							video.currentTime = target;
						} catch (error) {
							fail(error);
						}
					},
					{ once: true }
				);
				video.src = url;
				video.load();
			});
		}

		/**
		 * Average luminance of the wallpaper behind the window, plus how busy it
		 * is. Sampled from the same bitmap that becomes the texture, so it costs
		 * one 24x24 draw per wallpaper update and never touches the GPU loop.
		 * `content` measures the column where the chat text lives; `busy` is the
		 * standard deviation of the whole frame.
		 */
		// One persistent probe canvas: a fresh canvas + 2D context for every video
		// frame (30-60 a second) cost more than the measurement itself.
		let liveInkProbe = null;
		function measureInk(source, sizeHint = 24) {
			try {
				const size = Math.max(4, Math.min(64, Math.round(sizeHint) || 24));
				// The sidebar can be collapsed, icon-rail or expanded, so a fixed
				// 24% cut sampled the wrong pixels in two of those states. Measure
				// the real scrollport; fall back to the old 24% when it is hidden.
				const scrollport = document.querySelector("[data-sidebar-scrollport]");
				const sidebarWidth = scrollport?.getBoundingClientRect?.().width ?? 0;
				const viewport = window.innerWidth || 0;
				const contentStart =
					viewport > 0 && sidebarWidth > 0 ? Math.min(0.45, Math.max(0.16, sidebarWidth / viewport)) : 0.24;
				const probe = liveInkProbe || (liveInkProbe = document.createElement("canvas"));
				probe.width = size;
				probe.height = size;
				const ctx = probe.getContext("2d", { willReadFrequently: true });
				if (!ctx) return null;
				ctx.drawImage(source, 0, 0, size, size);
				const { data } = ctx.getImageData(0, 0, size, size);
				let sum = 0;
				let sum2 = 0;
				let contentSum = 0;
				let contentN = 0;
				for (let y = 0; y < size; y += 1) {
					for (let x = 0; x < size; x += 1) {
						const i = (y * size + x) * 4;
						const l = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
						sum += l;
						sum2 += l * l;
						if (x / size >= contentStart) {
							contentSum += l;
							contentN += 1;
						}
					}
				}
				const n = size * size;
				const mean = sum / n;
				return {
					lum: Number(mean.toFixed(3)),
					content: Number((contentSum / Math.max(1, contentN)).toFixed(3)),
					busy: Number(Math.sqrt(Math.max(0, sum2 / n - mean * mean)).toFixed(3))
				};
			} catch {
				return null;
			}
		}


		/* Average colour of a wallpaper frame. Used by the intelligent mode. */
		function colorFromCanvas(canvas) {
			const ctx = canvas.getContext("2d", { willReadFrequently: true });
			if (!ctx) return "";
			const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
			let r = 0;
			let g = 0;
			let b = 0;
			let n = 0;
			let ar = 0;
			let ag = 0;
			let ab = 0;
			let an = 0;
			for (let i = 0; i < data.length; i += 4) {
				const rr = data[i];
				const gg = data[i + 1];
				const bb = data[i + 2];
				const max = Math.max(rr, gg, bb);
				const min = Math.min(rr, gg, bb);
				const lum = (0.299 * rr + 0.587 * gg + 0.114 * bb) / 255;
				const sat = max === 0 ? 0 : (max - min) / max;
				ar += rr;
				ag += gg;
				ab += bb;
				an += 1;
				if (lum > 0.06 && lum < 0.94 && sat > 0.12) {
					r += rr;
					g += gg;
					b += bb;
					n += 1;
				}
			}
			if (an === 0) return "";
			const pick = n >= an * 0.08 ? [r / n, g / n, b / n] : [ar / an, ag / an, ab / an];
			return "#" + pick.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("");
		}

		function probeCanvas(width, height) {
			const canvas = document.createElement("canvas");
			canvas.width = width;
			canvas.height = height;
			return canvas;
		}

		function hexLuminance(color) {
			const match = /^#([0-9a-f]{6})$/i.exec(String(color || ""));
			if (!match) return null;
			const value = parseInt(match[1], 16);
			const r = (value >> 16) & 255;
			const g = (value >> 8) & 255;
			const b = value & 255;
			return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
		}

		async function sampleImageColor(url) {
			const response = await fetch(url, { cache: "no-store" });
			if (!response.ok) return "";
			const blob = await response.blob();
			const bitmap = await createImageBitmap(blob);
			const canvas = probeCanvas(28, 18);
			canvas.getContext("2d", { willReadFrequently: true }).drawImage(bitmap, 0, 0, canvas.width, canvas.height);
			bitmap.close?.();
			return colorFromCanvas(canvas);
		}

		async function sampleVideoColor(url) {
			const video = document.createElement("video");
			video.muted = true;
			video.playsInline = true;
			video.preload = "metadata";
			video.src = url;
			const ready = await new Promise((resolve) => {
				let done = false;
				const finish = (ok) => {
					if (done) return;
					done = true;
					resolve(ok);
				};
				video.addEventListener("loadeddata", () => finish(true), { once: true });
				video.addEventListener("error", () => finish(false), { once: true });
				setTimeout(() => finish(false), 5000);
			});
			if (!ready) {
				video.removeAttribute("src");
				return "";
			}
			try {
				video.currentTime = Number.isFinite(video.duration) && video.duration > 1 ? Math.min(3, video.duration * 0.3) : 0;
			} catch {
				/* seek not ready */
			}
			await new Promise((resolve) => {
				let done = false;
				const finish = () => {
					if (done) return;
					done = true;
					resolve();
				};
				video.addEventListener("seeked", finish, { once: true });
				setTimeout(finish, 2500);
			});
			const canvas = probeCanvas(28, 18);
			let color = "";
			try {
				canvas.getContext("2d", { willReadFrequently: true }).drawImage(video, 0, 0, canvas.width, canvas.height);
				color = colorFromCanvas(canvas);
			} catch {
				color = "";
			}
			video.removeAttribute("src");
			video.load();
			return color;
		}

		async function sampleWallpaperColor(url, kind) {
			try {
				if (!url) return "";
				return kind === "video" ? await sampleVideoColor(url) : await sampleImageColor(url);
			} catch {
				return "";
			}
		}

		/**
		 * Playback properties of the wallpaper video: the "playback speed",
		 * "volume" and "mute" rows of the property sheet. Applied to every live
		 * element, including ones created before the user touched a slider.
		 */
		const livePrefs = { rate: 1, volume: 0, muted: true };
		const liveElements = new Set();

		function applyLivePrefs(element) {
			if (!element || !("playbackRate" in element)) return;
			const rate = Math.min(2, Math.max(0.25, Number(livePrefs.rate) || 1));
			const volume = Math.min(1, Math.max(0, Number(livePrefs.volume) || 0));
			element.playbackRate = rate;
			element.volume = volume;
			// Muted by default: a wallpaper that talks over the user is worse than
			// a silent one, so audio has to be switched on explicitly.
			element.muted = livePrefs.muted !== false || volume === 0;
		}

		function setLivePrefs(next) {
			if (!next) return;
			if (typeof next.rate === "number") livePrefs.rate = next.rate;
			if (typeof next.volume === "number") livePrefs.volume = next.volume;
			if (typeof next.muted === "boolean") livePrefs.muted = next.muted;
			for (const element of liveElements) applyLivePrefs(element);
		}

		/**
		 * Task 8: a live wallpaper source. Local videos decode off-screen and
		 * animated images are drawn from a hidden <img>; both feed the shared
		 * canvas returned by liveWallpaperFrame() on a short timer.
		 */
		function createLiveWallpaper(url, kind) {
			const animated = kind === "animation";
			const element = document.createElement(animated ? "img" : "video");
			element.setAttribute("aria-hidden", "true");
			element.style.cssText = "position:fixed;left:-20000px;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
			if (animated) {
				element.decoding = "async";
			} else {
				element.muted = true;
				element.loop = true;
				element.playsInline = true;
				element.preload = "auto";
				liveElements.add(element);
				applyLivePrefs(element);
			}
			const ready = new Promise((resolve) => {
				let settled = false;
				const finish = (ok) => {
					if (settled) return;
					settled = true;
					resolve(ok);
				};
				const check = () => {
					if (animated) {
						finish(element.naturalWidth > 0);
					} else if (element.readyState >= 2) {
						element.play().catch(() => {});
						finish(true);
					}
				};
				element.addEventListener(animated ? "load" : "loadeddata", check, { once: true });
				element.addEventListener("error", () => finish(false), { once: true });
				setTimeout(check, 4000);
			});
			// Frame cadence: requestVideoFrameCallback fires once per decoded video frame,
			// so the texture follows the video instead of a fixed 110 ms timer (~9 fps),
			// which is exactly what made video wallpapers look like a slideshow.
			let frameHandle = 0;
			let frameCallback = null;
			let frameStopped = false;
			const pump = () => {
				frameHandle = 0;
				if (frameStopped || !frameCallback) return;
				frameCallback();
				if (frameStopped || !frameCallback) return;
				frameHandle = element.requestVideoFrameCallback(pump);
			};
			element.src = url;
			document.body.appendChild(element);
			return {
				kind,
				element,
				ready,
				/** True when the element can drive uploads off its own frame clock. */
				onFrame(callback) {
					if (animated || typeof element.requestVideoFrameCallback !== "function") return false;
					frameCallback = callback;
					frameStopped = false;
					if (!frameHandle) frameHandle = element.requestVideoFrameCallback(pump);
					return true;
				},
				stopFrames() {
					frameStopped = true;
					frameCallback = null;
					if (frameHandle && typeof element.cancelVideoFrameCallback === "function") {
						element.cancelVideoFrameCallback(frameHandle);
					}
					frameHandle = 0;
				},
				dispose() {
					frameStopped = true;
					frameCallback = null;
					try {
						element.pause?.();
					liveElements.delete(element);
						element.removeAttribute("src");
						element.remove();
					} catch {
						/* best effort */
					}
				}
			};
		}

		/**
		 * Paint the current frame of a live source into `canvas` (≤1600 px edge).
		 * Returns null while the element still has no decoded frame.
		 */
		function liveWallpaperFrame(source, canvas) {
			const element = source && source.element;
			if (!element) return null;
			const naturalWidth = element.videoWidth || element.naturalWidth || 0;
			const naturalHeight = element.videoHeight || element.naturalHeight || 0;
			if (!naturalWidth || !naturalHeight) return null;
			const ratio = Math.min(1, 1600 / Math.max(naturalWidth, naturalHeight));
			const width = Math.max(1, Math.round(naturalWidth * ratio));
			const height = Math.max(1, Math.round(naturalHeight * ratio));
			if (canvas.width !== width || canvas.height !== height) {
				canvas.width = width;
				canvas.height = height;
			}
			try {
				const context = canvas.getContext("2d", { alpha: false });
				context.drawImage(element, 0, 0, width, height);
			} catch {
				return null;
			}
			return canvas;
		}
		// Shared darkness thresholds. 06-guard rejects a frame that drops below
		// BLACK_LUM after a bright one; anything above RECOVER_LUM counts as a
		// real bright frame. Kept here so the guard and the ink sampler cannot
		// drift apart again (they used to disagree about what "black" means).
		const BLACK_LUM = 0.05;
		const RECOVER_LUM = 0.12;

		/** sRGB channel → linear light, per WCAG 2.1 relative luminance. */
		function linearize(channel) {
			const c = Math.min(1, Math.max(0, channel));
			return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		}

		/** WCAG relative luminance of a raw `r,g,b` triple in 0…255. */
		function relativeLum(r, g, b) {
			return 0.2126 * linearize(r / 255) + 0.7152 * linearize(g / 255) + 0.0722 * linearize(b / 255);
		}

		/** Inverse of `linearize`, so a required luminance can become an alpha. */
		function encodeLum(lum) {
			const value = Math.min(1, Math.max(0, lum));
			return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
		}

		/**
		 * Decides the ink colour *and* how dense the frost has to be.
		 *
		 * Picking black or white by WCAG contrast is not enough on a busy desktop:
		 * 5:1 white-on-grey still reads as a smudge when icons sit behind the text.
		 * So the column targets 7:1 — if the current frost cannot reach it, the
		 * frost is thickened just enough for the chosen ink. The slider keeps the
		 * user's own look as a floor; the auto value can only add density.
		 */
		function decideInk(contentLum, tint, veil, darkTheme) {
			const blackInk = relativeLum(12, 14, 20);
			const whiteInk = relativeLum(246, 248, 252);
			// Surface colour of the frost itself: white in light mode, near-black
			// in dark mode (matches --dsw-alias-bg-base for each theme).
			const surfaceEnc = darkTheme ? 0.1 : 1;
			const target = 7;
			const alphaFor = (inkLum, wantDarkInk) => {
				// Contrast against the black ink needs a bright backdrop; against the
				// white ink it needs a dark one.
				const needLum = wantDarkInk ? target * (inkLum + 0.05) - 0.05 : (inkLum + 0.05) / target - 0.05;
				const needEnc = encodeLum(needLum);
				if (!Number.isFinite(needEnc)) return 1;
				// Legibility is one-sided: dark ink only improves as the backdrop
				// brightens, light ink only as it darkens. Once the wallpaper already
				// sits on the good side of the requirement no frost is needed — the
				// old interpolation kept thickening in that direction and then clamped
				// to 0.9, which is how a black wallpaper asked for 100% fog.
				if (wantDarkInk ? contentLum >= needEnc : contentLum <= needEnc) return 0;
				const span = surfaceEnc - contentLum;
				if (Math.abs(span) < 0.02) return 0.85;
				// The frost can only push the backdrop towards the surface colour,
				// so an option is feasible only when that surface already lies past
				// the luminance the ink needs. Checking the *sign* of the span was
				// not enough: on a near-black wallpaper in the dark theme the span
				// is positive (0.10 - 0.06), yet black ink needs an encoded 0.62
				// backdrop that the frost can never reach — and the old test let it
				// win with alpha 0.9, i.e. dark text on dark glass.
				if (wantDarkInk ? surfaceEnc < needEnc : surfaceEnc > needEnc) return 1;
				return Math.min(0.9, Math.max(0, (needEnc - contentLum) / span));
			};
			const darkAlpha = alphaFor(blackInk, true);
			const lightAlpha = alphaFor(whiteInk, false);
			const useDark = darkAlpha <= lightAlpha;
			const ink = useDark ? "dark" : "light";
			const alpha = useDark ? darkAlpha : lightAlpha;
			// The tokens derive the column alpha as `(0.02 + 0.45 * veil) *
			// (0.9 + 0.2 * tint)`; invert that so the decision can name a veil.
			const tintLift = 0.9 + 0.2 * tint;
			const floor = darkTheme ? 0.05 : 0.02;
			const neededVeil = Math.min(1, Math.max(0, (alpha / tintLift - floor) / 0.45));
			return { ink, veil: Math.max(veil, neededVeil) };
		}
				/**
		 * Second line of defence behind the host luminance check. A capture can
		 * still land black (a compositor pause, a decoder hiccup, the PowerShell
		 * fallback): swapping such a frame in shows up as the whole glass blinking
		 * black, so a near-black frame is refused while a bright one is on screen
		 * and the previous texture stays.
		 *
		 * `accepted` records the last frame that was actually shown and is not
		 * updated for a refused frame — otherwise the next near-black frame would be
		 * compared against black and pass. After two refusals the third frame is
		 * believed, so switching to a dark wallpaper is not fought forever.
		 */
		const blackWatch = { accepted: -1, last: -1, skips: 0 };
		function isBlackSwap(sample) {
			const lum = Number(sample?.lum);
			if (!Number.isFinite(lum)) return false;
			blackWatch.last = lum;
			const previous = blackWatch.accepted;
			if (lum < BLACK_LUM && previous > RECOVER_LUM && blackWatch.skips < 2) {
				blackWatch.skips += 1;
				return true;
			}
			blackWatch.skips = 0;
			blackWatch.accepted = lum;
			return false;
		}

		function currentMode() {
			if (document.body?.hasAttribute("data-ds-dark-theme")) return "dark";
			return "light";
		}

		function formatBytes(bytes) {
			if (!bytes || bytes <= 0) return "—";
			const units = ["B", "KB", "MB", "GB"];
			let value = bytes;
			let unit = 0;
			while (value >= 1024 && unit < units.length - 1) {
				value /= 1024;
				unit += 1;
			}
			return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
		}

		let reportedAt = 0;

		/** Forward client-side failures to the host so they survive a reload.
		 * Returns false when the throttle swallowed the message, so callers that
		 * dedupe on a signature know to retry instead of losing the report. */
		function reportClientError(message, urgent = false) {
			try {
				const now = Date.now();
				if (!urgent && now - reportedAt < 1500) return false;
				reportedAt = now;
				const text = encodeURIComponent(String(message).slice(0, 3500));
				void fetch(`${API}/log?msg=${text}`, { credentials: "same-origin" }).catch(() => {});
				return true;
			} catch {
				// Diagnostics are best effort.
				return false;
			}
		}

		/** Keeps one failing overlay from deactivating the whole slot entry. */
		class Guard extends React.Component {
			constructor(props) {
				super(props);
				this.state = { error: null };
			}

			static getDerivedStateFromError(error) {
				return { error: String(error?.message ?? error) };
			}

			componentDidCatch(error) {
				reportClientError(`overlay: ${String(error?.stack ?? error)}`);
			}

			render() {
				if (!this.state.error) return this.props.children;
				return h(
					"section",
					{ className: "lg-group", "data-liquid-glass": "crash" },
					h("h2", { className: "lg-group-title" }, "主题引擎：界面渲染出错"),
					h("p", { className: "lg-hint", "data-warn": "on" }, this.state.error),
					h("p", { className: "lg-hint" }, "请把上面这段错误文字发给项目经理，我会按堆栈修复。")
				);
			}
		}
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

html[data-lg-web="on"] canvas[data-liquid-glass] {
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
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 82%, transparent);
	-webkit-backdrop-filter: blur(26px) saturate(1.28);
	backdrop-filter: blur(26px) saturate(1.28);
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
 * DSH 不给插件页面套全局 box-sizing reset：页头/页身是 width:100% +
 * max-width:960px + 左右 padding(clamp 24~48px) 的组合，默认 content-box
 * 下外框会比 960 多出两倍内边距（≈96px），整列就会溢出到窗口右缘之外——
 * 非最大化时右上角「已同步」开关正是被窗口边框切掉的那一截。
 * 改成 border-box 后 960 才是外框宽度，标题、状态开关与下方卡片重新对齐。
 */
.lg-page,
.lg-page-head,
.lg-page-body {
	box-sizing: border-box;
}

/*
 * The page itself is bare glass: the wallpaper, the liquid shader and the
 * frosted app backdrop must all stay visible through this column.  Clarity is
 * bought locally — every settings group is its own translucent floating card —
 * never by painting an opaque sheet over the whole workspace.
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
}

.lg-page-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 24px;
	width: 100%;
	max-width: 960px;
	margin: 0 auto;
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
	flex: 1;
	min-height: 0;
	width: 100%;
	max-width: 960px;
	margin: 0 auto;
	padding: 0 clamp(24px, 4vw, 48px) 48px;
	overflow-y: auto;
	overscroll-behavior: contain;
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
	/* layer-2 is a near transparent veil by design (it sits on the shader), which
	   left this card's prose floating on the wallpaper. Overlay carries the ink
	   plate, so mixing it here gives the group a surface of its own. */
	background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 86%, transparent);
	-webkit-backdrop-filter: blur(24px) saturate(1.18);
	backdrop-filter: blur(24px) saturate(1.18);
	box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
}

.lg-group:last-child {
	margin-bottom: 0;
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
	border: 0.5px solid var(--dsw-alias-border-l4);
	border-radius: 8px;
	background: var(--dsw-alias-bg-layer-3);
	color: var(--dsw-alias-label-primary);
	font-size: 13px;
	line-height: 20px;
	cursor: pointer;
}

.lg-select:hover {
	background: var(--dsw-alias-interactive-bg-hover);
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

.lg-fact dd {
	margin: 0;
	font-size: 13px;
	line-height: 20px;
	font-variant-numeric: tabular-nums;
	color: var(--dsw-alias-label-primary);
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
	border: 0.5px solid var(--dsw-alias-border-l4);
	border-radius: 8px;
	background: var(--dsw-alias-bg-layer-3);
	color: var(--dsw-alias-label-primary);
	font-size: 13px;
	line-height: 20px;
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

/* A scene is a compiled package we cannot decode, so the card says so instead
   of offering a click that quietly does nothing. */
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

.lg-we-card[data-blocked="on"] {
	cursor: default;
}

.lg-we-card[data-blocked="on"] .lg-we-thumb img {
	filter: grayscale(0.7);
	opacity: 0.6;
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
	background: var(--lg-field, rgba(127, 127, 127, 0.12));
	border: 1px solid var(--lg-border, var(--dsw-alias-border-l2));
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

`;

		/**
		 * WebGL liquid wallpaper: the desktop picture is re-rendered every frame
		 * through a shader that warps it like a slow liquid, adds chromatic
		 * dispersion and moving caustics, and ripples around the pointer. CSS alone
		 * cannot do this — backdrop-filter only blurs, it cannot displace.
		 */
		const VERTEX_SHADER = "attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }";

		const FRAGMENT_SHADER = String.raw`
precision highp float;
uniform vec2 uRes;
uniform vec2 uScreen;
uniform vec2 uWin;
uniform float uScale;
uniform float uDpr;
uniform vec2 uTexRes;
uniform sampler2D uTex;
uniform sampler2D uPrev;
uniform float uBlend;
uniform float uTime;
uniform float uSat;
uniform float uDim;
uniform float uFlow;
uniform float uBeat;
uniform float uRipple;
uniform vec2 uMouse;
uniform float uFit;
uniform vec2 uPan;
uniform vec2 uFlip;

float hash(vec2 p) {
	return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
		mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
		u.y
	);
}

// Two octaves only: on an iGPU the third and fourth octave are invisible after
// the blur prepass but cost 2x the noise instructions per pixel.
float fbm(vec2 p) {
	float value = 0.5 * noise(p);
	value += 0.25 * noise(p * 2.03);
	return value;
}

void main() {
	vec2 frag = gl_FragCoord.xy;

	// Screen-space mapping: this fragment shows a real desktop pixel, so the
	// picture behind the window matches the wallpaper around it instead of
	// being stretched over the window rectangle. Everything is computed in CSS
	// pixels so dynamic resolution scaling cannot shift the picture.
	vec2 fragCss = frag / uScale;
	vec2 screenUv = (uWin + fragCss) / uScreen;
	vec2 screenDev = uScreen * uDpr;
	// Wallpaper Engine's alignment property: 0 cover, 1 contain, 2 stretch,
	// 3 pixel exact. cover stays the default, the glass is designed around a
	// wallpaper that bleeds past the window on every side.
	vec2 fitScale;
	if (uFit < 0.5) {
		fitScale = screenDev / (uTexRes * max(screenDev.x / uTexRes.x, screenDev.y / uTexRes.y));
	} else if (uFit < 1.5) {
		fitScale = screenDev / (uTexRes * min(screenDev.x / uTexRes.x, screenDev.y / uTexRes.y));
	} else if (uFit < 2.5) {
		fitScale = vec2(1.0);
	} else {
		fitScale = screenDev / (uTexRes * uDpr);
	}
	// gl_FragCoord counts upwards from the bottom; texture rows count from the
	// top, so flip V here instead of relying on UNPACK_FLIP_Y_WEBGL (which
	// Chromium ignores for ImageBitmap uploads).
	screenUv.y = 1.0 - screenUv.y;
	vec2 uv = (screenUv - 0.5) * fitScale + 0.5;
	// Position and mirror, both part of the per-wallpaper property sheet.
	uv += (vec2(0.5) - uPan) * fitScale;
	if (uFlip.x > 0.5) uv.x = 1.0 - uv.x;
	if (uFlip.y > 0.5) uv.y = 1.0 - uv.y;

	float t = uTime;
	vec2 p = uv * vec2(uTexRes.x / uTexRes.y, 1.0) * 2.0;

	// Liquid domain warp. This is the original 0.8 "liquid" amount: the picture
	// swims like water and icons bend slightly, which is the look the glass was
	// designed around. The sharper 1.2% variant read as flat glass.
	float n = fbm(p + vec2(t * 0.03, -t * 0.02));
	float n2 = fbm(p * 1.3 + vec2(-t * 0.025, t * 0.03) + n);
	vec2 warp = vec2(n - 0.5, n2 - 0.5) * 0.05 * uFlow * (1.0 + uBeat * 0.75);

	// Ripple around the pointer. uRipple is 0 whenever the cursor is parked, so
	// the sin/exp pair is skipped entirely (branch coherency: whole-screen skip).
	vec2 rippled = uv;
	if (uRipple > 0.001) {
		vec2 delta = uv - uMouse;
		float dist = length(delta) + 1e-4;
		float ripple = sin(dist * 26.0 - t * 2.2) * exp(-dist * 5.0) * 0.012 * uFlow * uRipple * (1.0 + uBeat);
		rippled += (delta / dist) * ripple;
	}

	vec2 fuv = clamp(rippled + warp, 0.002, 0.998);

	// Chromatic dispersion: the "thick glass" look. The texture is already
	// blurred by the prepass, so this is one cheap tap per channel. At rest the
	// split collapses, which saves two dependent texture fetches per pixel.
	vec2 ca = (fuv - 0.5) * 0.004 * step(0.02, uFlow);
	vec3 color;
	color.r = texture2D(uTex, clamp(fuv + ca, 0.002, 0.998)).r;
	color.g = texture2D(uTex, fuv).g;
	color.b = texture2D(uTex, clamp(fuv - ca, 0.002, 0.998)).b;
	// Cross-fade after a wallpaper swap: a 1.1 s recapture otherwise lands as a
	// visible jump every time, even when only a caret moved on the desktop.
	if (uBlend < 0.999) {
		vec3 before = texture2D(uPrev, fuv).rgb;
		color = mix(before, color, uBlend);
	}

	// Slow caustics: two crossing sines read as slow water. This is the analytic
	// 0.11 form the user asked for by name; the *strength* stays at the 0.8 value
	// (0.22) because 0.11's 0.055 multiplied the water away.
	float caustic = 0.5 + 0.5 * sin(p.x * 1.7 + t * 0.9) * sin(p.y * 1.3 - t * 0.7);
	color *= 0.9 + caustic * 0.22 * uFlow * (1.0 + uBeat * 0.8) + (1.0 - uFlow) * 0.05;

	// A slow specular band sweeping diagonally.
	float band = smoothstep(0.36, 0.56, abs(sin((uv.x + uv.y * 0.6) * 3.2 - t * 0.35)));
	color += band * 0.03 * uFlow * (1.0 + uBeat * 0.5);

	float luma = dot(color, vec3(0.299, 0.587, 0.114));
	color = mix(vec3(luma), color, uSat);
	color *= 1.0 - uDim * 0.85;

	gl_FragColor = vec4(color, 1.0);
}
`;

		// 13-tap poisson-disc Gaussian, normalised so repeated passes cannot
		// accumulate brightness (an unnormalised kernel used to gain ~19% per
		// pass). Offsets: centre, 4 axis at 1.41r, 4 diagonal at 1r, 4 axis at
		// 2.2r. The renderer runs this one kernel 1–4 times (ping-pong) so the
		// same 13 taps stay smooth all the way to a 48 px slider position.
		const BLUR_FRAGMENT_SHADER = String.raw`
precision mediump float;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uRadius;
void main() {
	vec2 uv = gl_FragCoord.xy * uTexel;
	vec2 r = uTexel * uRadius;
	vec3 color = texture2D(uTex, uv).rgb * 0.1370;
	color += texture2D(uTex, uv + vec2(r.x * 1.41, 0.0)).rgb * 0.1044;
	color += texture2D(uTex, uv - vec2(r.x * 1.41, 0.0)).rgb * 0.1044;
	color += texture2D(uTex, uv + vec2(0.0, r.y * 1.41)).rgb * 0.1044;
	color += texture2D(uTex, uv - vec2(0.0, r.y * 1.41)).rgb * 0.1044;
	color += texture2D(uTex, uv + vec2(r.x, r.y)).rgb * 0.0820;
	color += texture2D(uTex, uv - vec2(r.x, r.y)).rgb * 0.0820;
	color += texture2D(uTex, uv + vec2(r.x, -r.y)).rgb * 0.0820;
	color += texture2D(uTex, uv - vec2(r.x, -r.y)).rgb * 0.0820;
	color += texture2D(uTex, uv + vec2(r.x * 2.2, 0.0)).rgb * 0.0294;
	color += texture2D(uTex, uv - vec2(r.x * 2.2, 0.0)).rgb * 0.0294;
	color += texture2D(uTex, uv + vec2(0.0, r.y * 2.2)).rgb * 0.0294;
	color += texture2D(uTex, uv - vec2(0.0, r.y * 2.2)).rgb * 0.0294;
	gl_FragColor = vec4(color, 1.0);
}
`;

		function compileShader(gl, type, source) {
			const shader = gl.createShader(type);
			gl.shaderSource(shader, source);
			gl.compileShader(shader);
			if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
				const info = gl.getShaderInfoLog(shader);
				gl.deleteShader(shader);
				throw new Error(`liquid-glass shader: ${info}`);
			}
			return shader;
		}
		/**
		 * Owns the WebGL canvas that paints the liquid wallpaper and its five
		 * protection layers: visibility/focus circuit breaker, frame-rate
		 * throttle, dynamic resolution, render-on-demand, and a context-lost
		 * escape hatch that drops to a static translucent scrim.
		 */
		// WebGPU backend: the same screen-space liquid pipeline, written in WGSL.
		// It keeps the WebGL renderer's contract (start/stop/pause/fps/DRS) so the
		// protection layers work unchanged; any setup failure returns null and the
		// caller degrades to a static translucent scrim.
		function createWebGpuCanvas(options = {}) {
			const onFault = typeof options.onFault === "function" ? options.onFault : () => {};
			const onInk = typeof options.onInk === "function" ? options.onInk : null;
			const onBeat = typeof options.onBeat === "function" ? options.onBeat : null;
			// Per preset: the caller passes high-performance for the high-end
			// profile and low-power for integrated/unknown hardware. Hard-coding
			// low-power made a discrete GPU run the glass on the iGPU.
			const powerPreference = options.powerPreference ?? "low-power";
			if (!navigator.gpu) return null;
			const canvas = document.createElement("canvas");
			canvas.setAttribute("aria-hidden", "true");
			canvas.dataset.liquidGlass = "gpu";
			Object.assign(canvas.style, {
				position: "fixed",
				inset: "0",
				width: "100%",
				height: "100%",
				zIndex: "-2",
				pointerEvents: "none",
				display: "block",
				opacity: "0",
				transition: "opacity 420ms ease"
			});
			const SCALES = [1, 0.8, 0.65, 0.5];
			let device = null;
			let context = null;
			let pipeline = null;
			let bindGroup = null;
			let uniformBuffer = null;
			let texture = null;
			let sampler = null;
			let textureVersion = 0;
			let blurPipeline = null;
			let blurUniformBuffer = null;
			let wallpaperView = null;
			let blurA = null;
			let blurB = null;
			let blurAView = null;
			let blurBView = null;
			let blurKey = "";
			const blurUniforms = new Float32Array(4);
			// Task 8: a live wallpaper re-uploads its texture on a timer.
			let liveSource = null;
			let liveTimer = 0;
			let lastUploadAt = 0;
			let lastLiveTime = -1;
			let liveCanvas = null;
			const LIVE_INTERVAL = 110;
			let running = false;
			let disposed = false;
			let shown = false;
			let frame = 0;
			let lastTick = 0;
			let lastRender = 0;
			let frames = 0;
			let slow = 0;
			let fast = 0;
			let scaleIndex = 1;
			let mouse = { x: 0.5, y: 0.5 };
			const params = { flow: 0.9, sat: 1.4, dim: 0.08, tint: 0.55, blur: 0, fit: 0, pan: [0.5, 0.5], flip: [0, 0] };
			const perf = { targetFps: 30, autoScale: true, idle: false, paused: new Set(), frames: 0, ms: 0 };
			// 28 floats = 112 B: the original 17 plus fit / pan / flip, padded so the
			// buffer keeps the 16-byte alignment WebGPU requires.
			const uniforms = new Float32Array(28);
			const vertexShader = `
struct Uniforms {
  time: f32, mx: f32, my: f32, scrW: f32,
  scrH: f32, winX: f32, winY: f32, texW: f32,
  texH: f32, flow: f32, sat: f32, dim: f32,
  tint: f32, dpr: f32, vpW: f32, vpH: f32,
  beat: f32, fit: f32, panX: f32, panY: f32,
  flipX: f32, flipY: f32, pad0: f32, pad1: f32,
  pad2: f32, pad3: f32, pad4: f32, pad5: f32,
};
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var tex: texture_2d<f32>;
struct VSOut { @builtin(position) pos: vec4<f32>, @location(0) frag: vec2<f32> };
@vertex
fn vs(@builtin(vertex_index) i: u32) -> VSOut {
  var p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  var out: VSOut;
  out.pos = vec4<f32>(p[i], 0.0, 1.0);
  out.frag = p[i] * 0.5 + vec2<f32>(0.5);
  return out;
}
fn hash(p: vec2<f32>) -> f32 {
  return fract(sin(dot(p, vec2<f32>(127.1, 311.7))) * 43758.5453);
}
fn noise(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let a = hash(i);
  let b = hash(i + vec2<f32>(1.0, 0.0));
  let c = hash(i + vec2<f32>(0.0, 1.0));
  let d = hash(i + vec2<f32>(1.0, 1.0));
  let u2 = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, u2.x), mix(c, d, u2.x), u2.y);
}
@fragment
fn fs(in: VSOut) -> @location(0) vec4<f32> {
  // CSS viewport, not texture size: the wallpaper is capped at 2048 px, so
  // deriving the CSS coordinate from res/cScale shifted and stretched the
  // desktop mapping whenever the texture and the canvas differed in size.
  let fragCss = in.frag * vec2<f32>(u.vpW, u.vpH);
  let screenUv = (vec2<f32>(u.winX, u.winY) + fragCss) / vec2<f32>(u.scrW, u.scrH);
  let screenDev = vec2<f32>(u.scrW, u.scrH) * u.dpr;
  // Same four alignment modes as the WebGL shader, plus the WE style
  // position and mirroring knobs.
  var fitScale = screenDev / (vec2<f32>(u.texW, u.texH) * max(screenDev.x / u.texW, screenDev.y / u.texH));
  if (u.fit > 0.5 && u.fit < 1.5) {
    fitScale = screenDev / (vec2<f32>(u.texW, u.texH) * min(screenDev.x / u.texW, screenDev.y / u.texH));
  } else if (u.fit >= 1.5 && u.fit < 2.5) {
    fitScale = vec2<f32>(1.0, 1.0);
  } else if (u.fit >= 2.5) {
    fitScale = screenDev / (vec2<f32>(u.texW, u.texH) * u.dpr);
  }
  var uv = (screenUv - vec2<f32>(0.5)) * fitScale + vec2<f32>(0.5);
  uv = uv + (vec2<f32>(0.5, 0.5) - vec2<f32>(u.panX, u.panY)) * fitScale;
  if (u.flipX > 0.5) { uv.x = 1.0 - uv.x; }
  if (u.flipY > 0.5) { uv.y = 1.0 - uv.y; }
  uv.y = 1.0 - uv.y;
  let t = u.time;
  let w1 = noise(uv * 3.1 + vec2<f32>(t * 0.05, t * 0.04));
  let w2 = noise(uv * 5.7 - vec2<f32>(t * 0.07, t * 0.03));
  let warp = (vec2<f32>(w1, w2) - vec2<f32>(0.5)) * 0.05 * u.flow * (1.0 + u.beat * 0.75);
  let m = vec2<f32>(u.mx - uv.x, u.my - uv.y);
  let d = length(m) + 0.0001;
  let ripple = sin(d * 34.0 - t * 2.4) * exp(-d * 9.0) * 0.012 * u.flow * (1.0 + u.beat);
  uv += warp + (m / d) * ripple;
  let ca = (uv - vec2<f32>(0.5)) * 0.004;
  var col = vec3<f32>(
    textureSample(tex, samp, uv + ca).r,
    textureSample(tex, samp, uv).g,
    textureSample(tex, samp, uv - ca).b
  );
  let p = uv * vec2<f32>(u.texW / u.texH, 1.0) * 2.0;
  let caustic = 0.5 + 0.5 * sin(p.x * 1.7 + t * 0.9) * sin(p.y * 1.3 - t * 0.7);
  col *= 0.9 + caustic * 0.22 * u.flow * (1.0 + u.beat * 0.8) + (1.0 - u.flow) * 0.05;
  let band = smoothstep(0.36, 0.56, abs(sin((uv.x + uv.y * 0.6) * 3.2 - t * 0.35)));
  col += vec3<f32>(band * 0.03 * u.flow * (1.0 + u.beat * 0.5));
  col = mix(col, vec3<f32>(0.98, 0.98, 1.0), u.tint * 0.06);
  col = (col - vec3<f32>(0.5)) * u.sat + vec3<f32>(0.5);
  col *= 1.0 - u.dim;
  return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}`;

			// 13-tap poisson-disc Gaussian for the WebGPU prepass, numerically the
			// same kernel as BLUR_FRAGMENT_SHADER in 08-shaders.js: centre 0.1370,
			// four axes at 1.41r 0.1044, four diagonals at 1r 0.0820, four axes at
			// 2.2r 0.0294 (sum 1.0002, so repeated passes cannot gain brightness).
			// The renderer ping-pongs this one kernel 1–4 times, which is what keeps
			// a 48 px slider smooth instead of a clamped, banded smear.
			const blurShader = `
struct BlurU { texel: vec2<f32>, radius: f32, pad: f32 };
@group(0) @binding(0) var<uniform> b: BlurU;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var src: texture_2d<f32>;
struct VSOut { @builtin(position) pos: vec4<f32>, @location(0) uv: vec2<f32> };
@vertex
fn vs(@builtin(vertex_index) i: u32) -> VSOut {
  var p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
  var out: VSOut;
  out.pos = vec4<f32>(p[i], 0.0, 1.0);
  out.uv = p[i] * 0.5 + vec2<f32>(0.5);
  return out;
}
fn tap(uv: vec2<f32>, off: vec2<f32>) -> vec3<f32> {
  return textureSample(src, samp, uv + off * b.texel * b.radius).rgb;
}
@fragment
fn fs(in: VSOut) -> @location(0) vec4<f32> {
  let uv = in.uv;
  var col = tap(uv, vec2<f32>(0.0, 0.0)) * 0.1370;
  col += tap(uv, vec2<f32>(1.41, 0.0)) * 0.1044;
  col += tap(uv, vec2<f32>(-1.41, 0.0)) * 0.1044;
  col += tap(uv, vec2<f32>(0.0, 1.41)) * 0.1044;
  col += tap(uv, vec2<f32>(0.0, -1.41)) * 0.1044;
  col += tap(uv, vec2<f32>(1.0, 1.0)) * 0.0820;
  col += tap(uv, vec2<f32>(-1.0, -1.0)) * 0.0820;
  col += tap(uv, vec2<f32>(1.0, -1.0)) * 0.0820;
  col += tap(uv, vec2<f32>(-1.0, 1.0)) * 0.0820;
  col += tap(uv, vec2<f32>(2.2, 0.0)) * 0.0294;
  col += tap(uv, vec2<f32>(-2.2, 0.0)) * 0.0294;
  col += tap(uv, vec2<f32>(0.0, 2.2)) * 0.0294;
  col += tap(uv, vec2<f32>(0.0, -2.2)) * 0.0294;
  return vec4<f32>(col, 1.0);
}
`;

			function geometry() {
				const frameX = Math.max(0, (window.outerWidth - window.innerWidth) / 2);
				const frameY = Math.max(0, window.outerHeight - window.innerHeight);
				const screenH = window.screen.height || window.innerHeight;
				return {
					winX: window.screenX + frameX,
					winY: Math.max(0, screenH - (window.screenY + frameY + window.innerHeight)),
					scrW: window.screen.width || window.innerWidth,
					scrH: screenH,
					dpr: window.devicePixelRatio || 1
				};
			}
			function resize() {
				const ratio = Math.min(DPR_CAP, (window.devicePixelRatio || 1) * SCALES[scaleIndex]);
				const w = Math.max(2, Math.round(window.innerWidth * ratio));
				const h = Math.max(2, Math.round(window.innerHeight * ratio));
				if (canvas.width !== w || canvas.height !== h) {
					canvas.width = w;
					canvas.height = h;
				}
				return w / Math.max(1, window.innerWidth);
			}
			function makeBlurTargets(width, height) {
				if (blurA && blurA.width === width && blurA.height === height) return;
				for (const tex of [blurA, blurB]) {
					try { tex?.destroy(); } catch { /* already gone */ }
				}
				const make = () =>
					device.createTexture({
						size: [width, height],
						format: "rgba8unorm",
						usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT
					});
				blurA = make();
				blurB = make();
				blurAView = blurA.createView();
				blurBView = blurB.createView();
				blurKey = "";
			}
			function blurBindGroup(view) {
				return device.createBindGroup({
					layout: blurPipeline.getBindGroupLayout(0),
					entries: [
						{ binding: 0, resource: { buffer: blurUniformBuffer } },
						{ binding: 1, resource: sampler },
						{ binding: 2, resource: view }
					]
				});
			}
			/**
			 * Encode the blur prepass and return the view the main pass samples.
			 * Same mapping as the WebGL renderer: the slider is in CSS pixels, the
			 * target radius is in wallpaper texels, and the pass count grows with
			 * it so every individual 13-tap pass keeps its radius inside the
			 * kernel's well-sampled range.
			 */
			function runBlur(encoder) {
				if (!blurPipeline || !blurUniformBuffer || !texture) return null;
				if (params.blur <= 0.5) return wallpaperView;
				const width = texture.width;
				const height = texture.height;
				makeBlurTargets(width, height);
				const pixelScale = width / Math.max(1, window.innerWidth);
				const targetRadius = Math.min(36, Math.max(1.2, params.blur * pixelScale * 0.9));
				const passes = Math.max(1, Math.min(4, Math.ceil(targetRadius / 9)));
				const radius = Math.max(1.2, Math.min(10, targetRadius / passes));
				blurUniforms[0] = 1 / width;
				blurUniforms[1] = 1 / height;
				blurUniforms[2] = radius;
				blurUniforms[3] = 0;
				device.queue.writeBuffer(blurUniformBuffer, 0, blurUniforms);
				let source = wallpaperView;
				for (let pass = 0; pass < passes; pass++) {
					const dest = pass % 2 === 0 ? blurAView : blurBView;
					const command = encoder.beginRenderPass({
						colorAttachments: [{
							view: dest,
							clearValue: { r: 0, g: 0, b: 0, a: 1 },
							loadOp: "clear",
							storeOp: "store"
						}]
					});
					command.setPipeline(blurPipeline);
					command.setBindGroup(0, blurBindGroup(source));
					command.draw(3);
					command.end();
					source = dest;
				}
				return source;
			}
			function bindDisplay(view) {
				bindGroup = device.createBindGroup({
					layout: pipeline.getBindGroupLayout(0),
					entries: [
						{ binding: 0, resource: { buffer: uniformBuffer } },
						{ binding: 1, resource: sampler },
						{ binding: 2, resource: view }
					]
				});
			}
			function frameInterval() {
				return perf.targetFps > 0 ? 1000 / perf.targetFps : 0;
			}
			/** Drop the live wallpaper source and its upload timer. */
			function stopLiveWallpaper() {
				if (liveTimer) clearInterval(liveTimer);
				liveTimer = 0;
				if (liveSource) liveSource.stopFrames?.();
				if (liveSource) liveSource.dispose();
				liveSource = null;
				liveCanvas = null;
			}

			/** Upload the current live frame into the existing wallpaper texture. */
			function uploadLiveWallpaper() {
				if (!device || !texture || !liveSource || !liveCanvas) return;
				if (paused() || !running) return;
				const now = performance.now();
				const interval = frameInterval();
				if (interval && now - lastUploadAt < interval * 0.9) return;
				const element = liveSource.element;
				if (element && typeof element.currentTime === "number") {
					if (element.currentTime === lastLiveTime) return;
					lastLiveTime = element.currentTime;
				}
				lastUploadAt = now;
				const liveFrame = liveWallpaperFrame(liveSource, liveCanvas);
				if (!liveFrame) return;
				// A looping <video> decodes one near-black frame when it wraps to 0:00;
				// uploading it blacks out the glass for ~110 ms. Same guard as WebGL.
				const liveSample = measureInk(liveFrame, 10);
				if (liveSample && isBlackSwap(liveSample)) return;
				device.queue.copyExternalImageToTexture({ source: liveFrame }, { texture }, [texture.width, texture.height]);
				blurKey = "";
				draw(performance.now());
			}

			/** Start uploading a decoded live source, driven by its own frame clock. */
			function startLiveWallpaper(source, canvas) {
				stopLiveWallpaper();
				liveSource = source;
				liveCanvas = canvas;
				lastUploadAt = 0;
				lastLiveTime = -1;
				liveTimer = setInterval(uploadLiveWallpaper, LIVE_INTERVAL);
				if (source.onFrame) source.onFrame(uploadLiveWallpaper);
			}

			function paused() {
				return perf.paused.size > 0 || perf.idle || disposed;
			}
			function stopFrames() {
				if (frame) cancelAnimationFrame(frame);
				frame = 0;
			}
			function schedule() {
				if (paused() || !running || frame) return;
				frame = requestAnimationFrame(tick);
			}
			function adapt(gap) {
				if (!perf.autoScale || !document.hasFocus() || document.visibilityState !== "visible" || gap > 1000) return;
				if (gap > 34) {
					slow += 1; fast = 0;
					if (slow >= 10 && scaleIndex < SCALES.length - 1) { scaleIndex += 1; slow = 0; }
				} else if (gap < 22) {
					fast += 1; slow = 0;
					// At 40 fps or below, full resolution buys nothing visible but
					// doubles the fragment count, so 0.8 is the ceiling there.
					const topIndex = perf.targetFps > 0 && perf.targetFps <= 40 ? 1 : 0;
					if (fast >= 300 && scaleIndex > topIndex) { scaleIndex -= 1; fast = 0; }
				}
			}
			function draw(now) {
				if (!device || !context || !pipeline) return;
				const g = geometry();
				uniforms[0] = (now || performance.now()) / 1000;
				uniforms[1] = mouse.x; uniforms[2] = mouse.y;
				uniforms[3] = g.scrW; uniforms[4] = g.scrH;
				uniforms[5] = g.winX; uniforms[6] = g.winY;
				uniforms[7] = texture ? texture.width : 1; uniforms[8] = texture ? texture.height : 1;
				uniforms[9] = params.flow; uniforms[10] = params.sat; uniforms[11] = params.dim;
				uniforms[12] = params.tint; uniforms[13] = g.dpr;
				uniforms[14] = window.innerWidth; uniforms[15] = window.innerHeight;
				uniforms[16] = onBeat ? Math.max(0, Math.min(1, Number(onBeat()) || 0)) : 0;
				uniforms[17] = params.fit;
				uniforms[18] = params.pan[0]; uniforms[19] = params.pan[1];
				uniforms[20] = params.flip[0]; uniforms[21] = params.flip[1];
				device.queue.writeBuffer(uniformBuffer, 0, uniforms);
				const encoder = device.createCommandEncoder();
				if (texture) {
					// Wallpaper uploads and blur-slider moves invalidate the prepass;
					// ordinary frames reuse the last blurred view.
					const key = `${textureVersion}:${texture.width}x${texture.height}:${window.innerWidth}:${params.blur}`;
					if (key !== blurKey || !bindGroup) {
						const source = runBlur(encoder);
						if (!source) return;
						bindDisplay(source);
						blurKey = key;
					}
				}
				const view = context.getCurrentTexture().createView();
				const pass = encoder.beginRenderPass({
					colorAttachments: [{
						view,
						clearValue: { r: 0, g: 0, b: 0, a: 0 },
						loadOp: "clear",
						storeOp: "store"
					}]
				});
				if (bindGroup) {
					pass.setPipeline(pipeline);
					pass.setBindGroup(0, bindGroup);
					pass.draw(3);
				}
				pass.end();
				device.queue.submit([encoder.finish()]);
				if (!shown && texture) {
					shown = true;
					// Inline !important: a stylesheet that parks the canvas with
				// opacity:0 !important must never keep a painted frame invisible.
				canvas.style.setProperty("opacity", "1", "important");
				}
			}
			function tick(now) {
				frame = 0;
				if (paused() || !running) return;
				const interval = frameInterval();
				if (interval && now - lastRender < interval - 0.5) { schedule(); return; }
				const gap = lastTick ? now - lastTick : 16;
				lastTick = now;
				lastRender = now;
				adapt(gap);
				resize();
				// Measure the render itself, not the rAF gap: at a 30 fps cap the gap is
				// always ≈33 ms, so a gap-based number would look like a stall that
				// isn't there and trip the fallback guard.
				const startedAt = performance.now();
				draw(now);
				const cost = performance.now() - startedAt;
				if (cost >= 0 && cost < 500) perf.ms = perf.ms ? perf.ms * 0.85 + cost * 0.15 : cost;
				// Pacing is the only end-to-end signal available without stalling the
				// pipeline: at a capped fps the gap equals the interval when the GPU
				// keeps up, and grows past it when it does not.
				if (gap > 0 && gap < 500) perf.frameGap = perf.frameGap ? perf.frameGap * 0.85 + gap * 0.15 : gap;
				perf.frames += 1;
				frames += 1;
				schedule();
			}
			function start() {
				if (running || disposed) return;
				running = true;
				perf.paused.delete("init");
				schedule();
			}
			function stop() {
				running = false;
				stopFrames();
			}
			async function setWallpaper(url, kind = "image") {
				if (!device || !url) return false;
				try {
					stopLiveWallpaper();
					if (kind === "video" || kind === "animation") {
						const live = createLiveWallpaper(url, kind);
						const liveReady = await live.ready;
						if (disposed || !liveReady) {
							live.dispose();
							return false;
						}
						const canvas = document.createElement("canvas");
						const liveFrame = liveWallpaperFrame(live, canvas);
						if (!liveFrame) {
							live.dispose();
							return false;
						}
						// Transient black first frames must not refuse the live
						// wallpaper; skip the ink vote while the picture is dark.
						const liveSample = measureInk(liveFrame);
						if (!isBlackSwap(liveSample)) onInk?.(liveSample);
						const MAX = 2048;
						const ratio = Math.min(1, MAX / Math.max(liveFrame.width, liveFrame.height));
						const w = Math.max(1, Math.round(liveFrame.width * ratio));
						const h = Math.max(1, Math.round(liveFrame.height * ratio));
						textureVersion += 1;
						if (texture) texture.destroy();
						texture = device.createTexture({
							size: [w, h],
							format: "rgba8unorm",
							usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
						});
						device.queue.copyExternalImageToTexture({ source: liveFrame }, { texture }, [w, h]);
						wallpaperView = texture.createView();
						bindGroup = null;
						blurKey = "";
						startLiveWallpaper(live, canvas);
						draw(performance.now());
						return true;
					}
					let source = null;
					if (kind === "video") {
						source = await frameFromVideo(url);
					} else {
						const blob = await (await fetch(url, { cache: "no-store" })).blob();
						source = await createImageBitmap(blob);
					}
					if (!source) return false;
					// Adaptive ink: sample the same bitmap that becomes the texture,
					// before it is closed (a closed ImageBitmap reports 0x0).
					const sample = measureInk(source);
					if (isBlackSwap(sample)) {
						source.close?.();
						reportClientError(`blackframe: refused a capture that measured ${sample.lum}`);
						return false;
					}
					onInk?.(sample);
					const MAX = 2048;
					const ratio = Math.min(1, MAX / Math.max(source.width, source.height));
					const w = Math.max(1, Math.round(source.width * ratio));
					const h = Math.max(1, Math.round(source.height * ratio));
					textureVersion += 1;
					if (texture) texture.destroy();
					texture = device.createTexture({
						size: [w, h],
						format: "rgba8unorm",
						usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
					});
					device.queue.copyExternalImageToTexture({ source }, { texture }, [w, h]);
					source.close?.();
					wallpaperView = texture.createView();
					bindGroup = null;
					blurKey = "";
					draw(performance.now());
					return true;
				} catch (error) {
					reportClientError(`webgpu wallpaper: ${error?.message ?? error}`, true);
					return false;
				}
			}
			const ready = (async () => {
				try {
					const adapter = await navigator.gpu.requestAdapter({ powerPreference });
					if (!adapter) throw new Error("no adapter");
					device = await adapter.requestDevice();
					device.lost?.then((info) => {
						if (disposed) return;
						stop();
						onFault("lost");
						reportClientError(`webgpu lost: ${info?.message ?? ""}`, true);
					});
					context = canvas.getContext("webgpu");
					if (!context) throw new Error("no context");
					const format = navigator.gpu.getPreferredCanvasFormat();
					context.configure({ device, format, alphaMode: "premultiplied" });
					uniformBuffer = device.createBuffer({ size: uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
					sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });
					pipeline = device.createRenderPipeline({
						layout: "auto",
						vertex: { module: device.createShaderModule({ code: vertexShader }), entryPoint: "vs" },
						fragment: { module: device.createShaderModule({ code: vertexShader }), entryPoint: "fs", targets: [{ format }] },
						primitive: { topology: "triangle-list" }
					});
					blurUniformBuffer = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
					blurPipeline = device.createRenderPipeline({
						layout: "auto",
						vertex: { module: device.createShaderModule({ code: blurShader }), entryPoint: "vs" },
						fragment: { module: device.createShaderModule({ code: blurShader }), entryPoint: "fs", targets: [{ format: "rgba8unorm" }] },
						primitive: { topology: "triangle-list" }
					});
					return true;
				} catch (error) {
					reportClientError(`webgpu init: ${error?.message ?? error}`, true);
					return false;
				}
			})();
			return {
				canvas,
				ready,
				start,
				stop,
				dispose() {
					disposed = true;
					stop();
					stopLiveWallpaper();
					try { texture?.destroy(); } catch {}
					for (const tex of [blurA, blurB]) {
						try { tex?.destroy(); } catch {}
					}
					blurA = null;
					blurB = null;
					blurAView = null;
					blurBView = null;
					wallpaperView = null;
					bindGroup = null;
					try { blurUniformBuffer?.destroy(); } catch {}
					try { device?.destroy(); } catch {}
					canvas.remove();
				},
				setParams(next = {}) {
					if (typeof next.flow === "number") params.flow = next.flow;
					if (typeof next.sat === "number") params.sat = next.sat;
					if (typeof next.dim === "number") params.dim = next.dim;
					if (typeof next.tint === "number") params.tint = next.tint;
					if (typeof next.fit === "number") params.fit = next.fit;
					if (Array.isArray(next.pan)) params.pan = next.pan;
					if (Array.isArray(next.flip)) params.flip = next.flip;
					if (typeof next.blur === "number" && next.blur !== params.blur) {
						params.blur = next.blur;
						blurKey = "";
						if (device && texture) draw(performance.now());
					}
				},
				setMouse(x, y) { mouse.x = x; mouse.y = y; },
				setTargetFps(v) { perf.targetFps = v > 0 ? Math.min(240, v) : 0; },
				setAutoScale(v) { perf.autoScale = !!v; },
				setPaused(reason, value) {
					if (value) perf.paused.add(reason);
					else perf.paused.delete(reason);
					if (paused()) stopFrames();
					else schedule();
				},
				wake() { if (perf.idle) { perf.idle = false; schedule(); } },
				hasTexture: () => !!texture,
				setWallpaper,
				/** Closed-loop GPU cost of one frame, measured after the queue drains. */
				async benchmark(count = 120) {
					if (!device || !texture) return null;
					const frames = Math.max(10, Math.min(400, Math.round(count)));
					const started = performance.now();
					for (let i = 0; i < frames; i++) draw(started + i * 16.7);
					await device.queue.onSubmittedWorkDone();
					const elapsed = performance.now() - started;
					return {
						frames,
						msPerFrame: Number((elapsed / frames).toFixed(3)),
						canvas: [canvas.width, canvas.height],
						tex: [texture.width, texture.height],
						blur: params.blur > 0.5 ? [texture.width, texture.height] : null,
						scale: SCALES[scaleIndex],
						backend: "webgpu"
					};
				},
				stats() {
					const g = geometry();
					return {
						mode: perf.idle ? "idle" : paused() ? "paused" : running ? "running" : "stopped",
						scale: SCALES[scaleIndex],
						fps: perf.targetFps,
						frames,
						paused: [...perf.paused],
						focus: document.hasFocus(),
						vis: document.visibilityState,
						vp: [window.innerWidth, window.innerHeight],
						geo: { scr: [g.scrW, g.scrH], dpr: g.dpr, pos: [window.screenX, window.screenY], canvas: [canvas.width, canvas.height], scale: canvas.width / Math.max(1, window.innerWidth) },
						tex: texture ? [texture.width, texture.height] : null,
						texErr: null,
						backend: "webgpu",
						ms: Math.round((perf.ms || 0) * 10) / 10,
						frameGap: Math.round((perf.frameGap || 0) * 10) / 10,
						texVersion: textureVersion
					};
				}
			};
		}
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
			let liveCanvas = null;
			let lastUploadAt = 0;
			let lastLiveTime = -1;
			// Fallback cadence only: sources with a frame clock drive their own uploads.
			const LIVE_INTERVAL = 33;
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
				const ratio = dpr() * SCALES[scaleIndex];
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
					lastLiveTime = element.currentTime;
				}
				lastUploadAt = now;
				const liveFrame = liveWallpaperFrame(liveSource, liveCanvas);
				if (!liveFrame) return;
				// A looping <video> decodes one near-black frame when it wraps to 0:00.
				// Uploading it paints the whole glass black for ~110 ms — the "blink" on
				// every loop. Skip that single frame; isBlackSwap() only fires on a dark
				// frame right after a lit one and gives up after two tries, so a genuinely
				// dark wallpaper is never stuck.
				const liveSample = measureInk(liveFrame, 10);
				if (liveSample && isBlackSwap(liveSample)) return;
				gl.bindTexture(gl.TEXTURE_2D, texture.handle);
				gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
				gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, liveFrame);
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
				if (source.onFrame) source.onFrame(uploadLiveWallpaper);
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
				const ratio = resize();
				gl.uniform2f(uniforms.res, canvas.width, canvas.height);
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
				gl.uniform1f(uniforms.scale, geo.scale);
				gl.uniform1f(uniforms.dpr, geo.dpr);
				gl.uniform2f(
					uniforms.mouse,
					(geo.left + mouse.x) / geo.screenW,
					1 - (geo.winBottom + (window.innerHeight - mouse.y)) / geo.screenH
				);
				// The blurred prepass is the display source, so the shader samples it
				// instead of the raw wallpaper — no compositor blur on top.
				const source = blurTarget || texture;
				if (source) {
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
				}
				gl.drawArrays(gl.TRIANGLES, 0, 3);
				if (!shown && source) {
					shown = true;
					// Inline !important: a stylesheet that parks the canvas with
					// opacity:0 !important must never keep a painted frame invisible.
					canvas.style.setProperty("opacity", "1", "important");
				}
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
						const canvas = document.createElement("canvas");
						const liveFrame = liveWallpaperFrame(live, canvas);
						if (!liveFrame) {
							live.dispose();
							throw new Error("live wallpaper has no frame");
						}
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
						renderBlur();
						startLiveWallpaper(live, canvas);
						if (running) {
							lastRenderAt = 0;
							schedule(true);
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
					renderBlur();
					if (running) {
						lastRenderAt = 0;
						schedule(true);
					}
				} catch (error) {
					textureError = String(error?.message ?? error);
					console.warn("[liquid-glass] wallpaper texture failed", error);
				}
			}

			return {
				canvas,
				setWallpaper,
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
						canvases: document.querySelectorAll("canvas").length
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
		function Switch({ on, onChange, label }) {
			return h(
				"button",
				{
					type: "button",
					className: "lg-switch",
					role: "switch",
					"aria-checked": on,
					"aria-label": label,
					"data-on": on ? "true" : "false",
					onClick: () => onChange(!on)
				},
				h("i")
			);
		}

		function Slider({ label, value, min, max, step, display, onChange }) {
			const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
			return h(
				"label",
				{ className: "lg-field" },
				h("div", { className: "lg-field-head" }, h("span", null, label), h("b", null, display)),
				h("input", {
					type: "range",
					className: "lg-range",
					min,
					max,
					step,
					value,
					style: { "--lg-fill": `${pct}%` },
					onChange: (event) => onChange(Number(event.target.value))
				})
			);
		}

		function Row({ label, hint, children }) {
			return h(
				"div",
				{ className: "lg-row" },
				h("div", { className: "lg-label" }, h("span", null, label), hint ? h("span", { className: "lg-hint" }, hint) : null),
				children
			);
		}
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
				// The glass stays dark whatever sits behind it, and a bright
				// wallpaper is no exception: the old rule flipped the whole UI to the
				// light theme on a bright picture (white plates over a white
				// wallpaper), which is exactly what hid the text. The frost now
				// thickens instead (see `density` below), so a light picture still
				// shows through a dark pane. An explicit light/dark colour mode wins.
				if (!forcedMode && autoInvert) forcedMode = "dark";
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
				const wallpaperUrl = value.wallpaper && state.url ? state.url : "";
				const wallpaperKind = state.kind === "video" ? "video" : state.kind === "animation" ? "animation" : "image";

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
				}, [colorMode, wallpaperUrl, wallpaperKind, intelToken]);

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
					liquid.start();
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
						// Manual override wins, always: picking white text on a bright
						// wallpaper is the user's call, not ours. Only "auto" derives an
						// ink from the sample.
						let ink = value.ink;
						let veil = display.veil;
						const covered = !document.hasFocus();
						// Another window in front of ours only spoils the sample when the
						// sample comes from the desktop capture. A web wallpaper's preview is
						// its own picture, so it stays valid while we are unfocused — worth
						// keeping, because the 0.82 stand-in now also raises the density and
						// would thicken the glass every time the window loses focus.
						const backdrop = covered && !webBackdropRef.current ? 0.82 : inkInfo ? (inkInfo.content ?? inkInfo.lum) : null;
						if (ink !== "dark" && ink !== "light") {
							if (backdrop !== null) {
								// What the text really sits on is the frost *over* the wallpaper, so the
								// decision has to see both: the sampled brightness and the glass colour
								// that is actually painted (appliedMode). Feeding it the wallpaper alone
								// put white text on white glass; feeding it the scheme alone puts dark
								// text on a dark wallpaper at veil 0.
								const decided = decideInk(backdrop, display.tint, display.veil, appliedMode === "dark");
								// The ink follows the theme mode, full stop: light glass gets dark
								// text, dark glass gets light text. Sampling the picture only decides
								// how thick the pane has to be, never which way the text goes — an
								// auto-flip is what put white text on a light pane and dark text on a
								// dark one within the same minute.
								ink = appliedMode === "dark" ? "light" : "dark";
								if (value.ink === "dark" || value.ink === "light") ink = value.ink;
								veil = decided.veil;
							} else {
								// No sample yet: fall back to the painted scheme so the pair is at least
								// consistent for the first frame.
								ink = appliedMode === "dark" ? "light" : "dark";
							}
						}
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
						// The decided ink wins unless it cannot be made to read at all. The
						// glass is dark on purpose, so swapping to light plates on a bright
						// wallpaper is the look the user just rejected: try the preferred ink
						// first with a thicker veil, then with a denser plate, and only hand
						// the job to the other ink when even that cannot reach AA.
						const prefer = ink;
						// The ink is pinned by the theme mode (or the user), so the loop may
						// only thicken the pane — never swap to the other polarity.
						const pinned = true;
						let bestRatio = -1;
						let density = 0;
						for (const name of pinned ? [prefer] : [prefer, prefer === "dark" ? "light" : "dark"]) {
							const lit = name === "dark" ? relativeLum(12, 14, 20) : relativeLum(246, 248, 252);
							let best = -1;
							let bestVeil = veil;
							let probe = veil;
							for (let step = 0; step <= 20; step += 1) {
								const ratio = ratioAt(probe, name);
								if (ratio > best) { best = ratio; bestVeil = probe; }
								if (ratio >= 4.5 || step === 20) break;
								probe = Math.min(1, probe + 0.05);
							}
							// The token frost curve stops at ~0.52 alpha, so on a bright picture
							// even a full veil leaves a mid-grey pane under light text (about
							// 2:1). `density` lifts the glass and plate alphas themselves, just
							// far enough for the pair to clear AA — the dark glass stays dark,
							// it only gets thicker.
							let dens = 0;
							if (best < 4.5 && Math.abs(glassLum - sampleLum) > 0.001) {
								// Same sRGB blend for the denser plate: solve for the alpha whose
								// composite grey lands on the luminance the ink needs.
								const needGrey = greyFromLum(name === "dark" ? 4.5 * (lit + 0.05) - 0.05 : (lit + 0.05) / 4.5 - 0.05);
								dens = Math.max(0, Math.min(0.85, (needGrey - sampleGrey) / (glassGrey - sampleGrey)));
								if (dens > 0) {
									const under = underAt(Math.max(alphaAt(bestVeil), dens));
									const hi = Math.max(under, lit);
									const lo = Math.min(under, lit);
									best = (hi + 0.05) / (lo + 0.05);
								}
							}
							if (best > bestRatio) { bestRatio = best; ink = name; veil = bestVeil; density = dens; }
							if (best >= 4.5) break;
						}
						// 4.5:1 alone only got the pane to a mid grey on a dark picture, which reads
						// as fog rather than as a light surface: dark text on #93 grey looks broken
						// even though the ratio passes. A light theme has to *look* light and a dark
						// theme has to look dark, so lift the plate density until the composite lands
						// on the intended side of the scale, whatever is behind the window.
						if (Math.abs(glassGrey - sampleGrey) > 1) {
							const targetGrey = ink === "dark" ? 218 : 70;
							const floor = (targetGrey - sampleGrey) / (glassGrey - sampleGrey);
							const wanted = Math.max(0, Math.min(0.88, floor));
							if (wanted > density) density = wanted;
						}
						if (ink === "dark" || ink === "light") document.documentElement.dataset.lgInk = ink;
						const next = glassTokens(display.tint, veil, ink, { force: appliedMode, base: display.base, density });
						const signature = JSON.stringify(next);
						if (appliedRef.current && appliedRef.current.signature === signature) return;
						appliedRef.current?.dispose?.();
						appliedRef.current = { signature, dispose: api.overrideTokens(SOURCE, next) };
						const readToken = (name) => { try { return getComputedStyle(document.body).getPropertyValue(name).trim(); } catch { return "?"; } };
						// What the bubble element actually paints, not just the token:
						// a stale token is invisible while a hard-coded plate is not.
						const bubbleCss = () => { try { const node = document.querySelector(".bubble, [class*=\"bubble\"]"); if (!node) return "none"; const s = getComputedStyle(node); return String(node.className).slice(0, 40) + " " + s.backgroundColor + "/" + s.color; } catch (error) { return "err"; } };
						webLog(`contrast ink=${ink} veil=${veil.toFixed(2)} ratio=${bestRatio.toFixed(2)} lum=${sampleLum.toFixed(3)} glass=${appliedMode} dens=${density.toFixed(2)} src=${covered ? "covered" : inkSourceRef.current || "none"}`);
						webLog(`palette ink=${ink} scheme=${appliedMode} card=${readToken("--dsw-alias-card-fill")} layer2=${readToken("--dsw-alias-bg-layer-2")} overlay=${readToken("--dsw-alias-bg-overlay")} bubble=${readToken("--dsw-specific-bubble")} menu=${readToken("--dsw-menu-surface-fill")} bubbleCss=${bubbleCss()}`);
					} catch (error) {
						reportClientError(`overrideTokens: ${String(error?.stack ?? error)}`);
					}
				}, [value.enabled, display.tint, display.veil, display.base, display.force, value.ink, inkInfo, colorMode, value.customColor, appliedMode, focusTick]);

				useEffect(() => {
					if (!value.enabled || !value.wallpaper || value.source === "web") {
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
									...(data.elysia && typeof data.elysia === "object" ? { elysia: data.elysia } : {}),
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
			}, [value.enabled, value.wallpaper, value.source, value.behind, value.wePath, value.filePath]);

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
				// `tab` is view-only: island and the plugin manager are not background
				// modules, so they must not overwrite settings.module.
				const tabValue = tab ?? moduleValue;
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
						{ className: "lg-page-body" },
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
								{ type: "button", className: "lg-branch-tab", "data-on": tabValue === "island" ? "on" : undefined, onClick: () => chooseTab("island") },
								t("moduleIsland")
							),
							h(
								"button",
								{ type: "button", className: "lg-branch-tab", "data-on": tabValue === "plugin" ? "on" : undefined, onClick: () => chooseTab("plugin") },
								t("modulePlugin")
							),						),
						h("p", { className: "lg-group-hint" }, t("moduleHint")),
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
										)
									)
								)
							: null,
						tabValue === "wallpaper"
							? h(
									"div",
									{ className: "lg-branch-body" },
									h(WallpaperCenter, { key: "we" }),
									h(AudioPanel, { key: "audio" })
								)
							: null,

						tabValue === "elysia"
							? h(
									"div",
									{ className: "lg-branch-body" },
									h(
										"section",
										{ className: "lg-group" },
										h("h2", { className: "lg-group-title" }, t("moduleElysia")),
										h("p", { className: "lg-group-hint" }, t("moduleElysiaHint")),
										state.elysia && state.elysia.name ? h("p", { className: "lg-group-hint" }, `✓ ${state.elysia.name}`) : null,
										state.elysia && state.elysia.profile ? h("p", { className: "lg-group-hint" }, `${translate("elysiaProfile")} ${state.elysia.profile}`) : null,
										state.elysia && state.elysia.installed ? h("p", { className: "lg-group-hint" }, translate("elysiaRestart")) : null,
										state.elysia && !state.elysia.installed ? h("p", { className: "lg-group-hint" }, translate("elysiaMissing")) : null
									)
								)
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
										? h("div", null, lang.startsWith("zh") ? "在系统设置里设置桌面壁纸后，回到这里刷新。" : "Set a desktop wallpaper in the system settings, then refresh here.")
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
		}
		/* ---- Wallpaper Engine center (task 7 / task 10) --------------------- */
		/*
		 * The panel components below are declared at module scope, but the settings
		 * store, the locale subscription and setSettings() live inside apply()'s
		 * closure. apply() publishes those live bindings into panelHooks when it
		 * runs; the thin wrappers keep the components readable (and keep React's
		 * hook order intact — each wrapper adds no hooks of its own).
		 */
		const panelHooks = {
			useSettings: null,
			setSettings: null,
			useLang: null,
			useWallpaper: null,
			useIntelColor: null,
			resampleIntel: null,
			useAudio: null,
			startAudio: null,
			stopAudio: null
		};

		function useSettings() {
			return panelHooks.useSettings();
		}

		function setSettings(patch) {
			return panelHooks.setSettings(patch);
		}

		function useLang() {
			return panelHooks.useLang();
		}

		function useWallpaper() {
			return panelHooks.useWallpaper();
		}

		function useIntelColor() {
			return panelHooks.useIntelColor();
		}

		function resampleIntel() {
			return panelHooks.resampleIntel();
		}

		function useAudio() {
			return panelHooks.useAudio();
		}

		function startAudio() {
			return panelHooks.startAudio();
		}

		function stopAudio() {
			return panelHooks.stopAudio();
		}

		/*
		 * A read-only bridge to the local Steam / Wallpaper Engine installation:
		 * the grid lists the real workshop projects, the apply buttons pin a video
		 * file as the glass wallpaper (the only kind we can read directly), and the
		 * remaining buttons launch Steam / Wallpaper Engine for everything else.
		 * Scenes and web wallpapers have no readable file, so applying one falls
		 * back to the live desktop capture and tells the user to play it in WE.
		 */

		function WeTypeLabel(props) {
			const t = props.t;
			return h("span", { className: "lg-we-type", "data-type": props.type }, t(`weType_${props.type}`));
		}

		function WeFileBrowser(props) {
			const lang = useLang();
			const t = makeTranslate(lang);
			const [path, setPath] = useState(props.path || "");
			const [data, setData] = useState(null);
			useEffect(() => {
				let alive = true;
				fetch(`${API}/fs?path=${encodeURIComponent(path)}`, { cache: "no-store" })
					.then((response) => response.json())
					.then((value) => {
						if (alive) setData(value);
					})
					.catch(() => {
						if (alive) setData({ ok: false, roots: [], dirs: [], files: [] });
					});
				return () => {
					alive = false;
				};
			}, [path]);
			const audioOnly = props.kind === "audio";
			const files = (data && data.files ? data.files : []).filter((file) => (audioOnly ? file.kind === "audio" : file.kind !== "audio"));
			const dirs = data && data.dirs ? data.dirs : [];
			const roots = data && data.roots ? data.roots : [];
			return h(
				"div",
				{ className: "lg-browser" },
				h(
					"div",
					{ className: "lg-browser-bar" },
					h("button", { type: "button", className: "lg-button", onClick: () => setPath("") }, t("browserRoots")),
					data && data.path ? h("button", { type: "button", className: "lg-button", onClick: () => setPath(data.parent || "") }, t("browserUp")) : null,
					h("span", { className: "lg-browser-path", title: (data && data.path) || "" }, (data && data.path) || t("browserRoots")),
					h("button", { type: "button", className: "lg-button", onClick: props.onClose }, t("noticeClose"))
				),
				roots.length
					? h("div", { className: "lg-chips" }, roots.map((root) => h("button", { key: root, type: "button", className: "lg-chip", onClick: () => setPath(root) }, root)))
					: null,
				dirs.length
					? h(
							"div",
							{ className: "lg-browser-list" },
							dirs.map((dir) =>
								h("button", { key: dir.path, type: "button", className: "lg-browser-row", onClick: () => setPath(dir.path) }, `📁 ${dir.name}`)
							)
						)
					: null,
				files.length
					? h(
							"div",
							{ className: "lg-browser-list" },
							files.map((file) =>
								h(
									"button",
									{ key: file.path, type: "button", className: "lg-browser-row", onClick: () => props.onPick(file) },
									`${file.kind === "audio" ? "🎵" : "🎞"} ${file.name} · ${formatBytes(file.size)}`
								)
							)
						)
					: null,
				!roots.length && !dirs.length && !files.length ? h("p", { className: "lg-group-hint" }, t("browserEmpty")) : null
			);
		}

		function WallpaperCenter() {
			const value = useSettings();
			const lang = useLang();
			const t = makeTranslate(lang);
			const [library, setLibrary] = useState(null);
			const [loading, setLoading] = useState(false);
			const [error, setError] = useState("");
			const [search, setSearch] = useState("");
			const [filter, setFilter] = useState("all");
			const [browser, setBrowser] = useState(false);
			const [notice, setNotice] = useState("");
			const [presetName, setPresetName] = useState("");
			const [share, setShare] = useState("");
			const [glassOpen, setGlassOpen] = useState(false);
			const audio = useAudio();
			const load = useCallback((force) => {
				setLoading(true);
				setError("");
				fetch(`${API}/we${force ? "?force=1" : ""}`, { cache: "no-store" })
					.then((response) => response.json())
					.then((next) => {
						setLibrary(next);
						if (next && next.ok === false) setError(String(next.error ?? "failed"));
					})
					.catch((failure) => setError(String((failure && failure.message) || failure)))
					.finally(() => setLoading(false));
			}, []);
			useEffect(() => {
				load(false);
			}, [load]);
			const installed = Boolean(library && library.installed);
			const current = library && library.current;
			const items = (library && library.items) || [];
			const needle = search.trim().toLowerCase();
			const shown = items.filter((item) => {
				if (filter !== "all" && item.type !== filter) return false;
				return !needle || String(item.title || "").toLowerCase().includes(needle);
			});
			const wp = value.wp || DEFAULT_SETTINGS.wp;
			const presets = Array.isArray(value.wpPresets) ? value.wpPresets : [];
			const patchWp = (patchValue) => setSettings({ wp: { ...wp, ...patchValue } });
			/*
			 * The controls a web wallpaper declares in its own project.json. The host
			 * reads the schema out of the opened folder; 12-apply sends the edited
			 * values into the sandboxed page, where the shim hands them to the
			 * wallpaper through applyUserProperties — the same call the real engine
			 * makes. Keyed by wallpaper so each one keeps its own settings.
			 */
			const [propSchema, setPropSchema] = useState(null);
			const webWallpaperKey = String(value.weId || value.webPath || "");
			const webDir = value.source === "web" ? String(value.webPath || "") : "";
			useEffect(() => {
				setPropSchema(null);
				if (!webDir) return undefined;
				let alive = true;
				fetch(`${API}/web/props?dir=${encodeURIComponent(webDir)}`, { cache: "no-store" })
					.then((response) => response.json())
					.then((data) => {
						if (!alive) return;
						setPropSchema(data && data.ok === true && Array.isArray(data.props) ? data.props : []);
					})
					.catch(() => {
						if (alive) setPropSchema([]);
					});
				return () => {
					alive = false;
				};
			}, [webDir]);
			const propValues = (value.wpProps && value.wpProps[webWallpaperKey]) || {};
			const patchProp = (propKey, next) => {
				const bucket = { ...propValues, [propKey]: next };
				setSettings({ wpProps: { ...(value.wpProps || {}), [webWallpaperKey]: bucket } });
			};
			const resetProps = () => {
				const next = { ...(value.wpProps || {}) };
				delete next[webWallpaperKey];
				setSettings({ wpProps: next });
			};

			/*
			 * Applying a library entry. Three shapes, and we only take what we can really
			 * render:
			 *   video — streamed off disk as a texture (the wallpaper itself);
			 *   web   — a folder with index.html, mirrored by the host and rendered in a
			 *           sandboxed iframe, because HTML is not something a shader samples;
			 *   scene — packed into scene.pkg: no frame and no HTML we can read, so it is
			 *           refused out loud instead of pinning a still that pretends to be
			 *           the wallpaper.
			 * We never ask Wallpaper Engine to switch — what runs on the user's desktop is
			 * not ours to change.
			 */
			const applyItem = (item) => {
				if (!item) return;
				if (item.type === "video") {
					setSettings({ module: "wallpaper", source: "we", wePath: item.filePath, weId: item.id, wallpaper: true });
					setNotice(t("weApplied"));
					return;
				}
				if (item.type === "scene") {
					// Deliberately no preview still: a picture of the wallpaper is not the
					// wallpaper, and silently pinning one is what made this look broken.
					setNotice(t("weSceneUnsupported"));
					return;
				}
				if (item.type === "web" && item.dir) {
					setNotice(t("weWebOpening"));
					fetch(`${API}/web/open?dir=${encodeURIComponent(item.dir)}`, { cache: "no-store" })
						.then((response) => response.json())
						.then((data) => {
							if (!data || data.ok !== true) {
								setNotice(t("weWebFailed"));
								return;
							}
							setSettings({
								module: "wallpaper",
								source: "web",
								webPath: item.dir,
								webTitle: item.title || "",
								webPreview: item.preview || "",
								weId: item.id,
								wallpaper: true
							});
							setNotice(t("weWebApplied"));
						})
						.catch(() => setNotice(t("weWebFailed")));
					return;
				}
				if (item.preview) {
					setSettings({ module: "wallpaper", source: "file", filePath: item.preview, weId: item.id, wallpaper: true });
					setNotice(t("wePreviewOnly"));
					return;
				}
				setNotice(t("wePreviewNone"));
			};
			const pickFile = (file) => {
				if (!file || !file.path) return;
				setSettings({ module: "wallpaper", source: "file", filePath: file.path, wallpaper: true });
				setBrowser(false);
			};
			const savePreset = () => {
				const name = presetName.trim() || `${t("wePresets")} ${presets.length + 1}`;
				setSettings({
					wpPresets: [...presets.filter((entry) => entry.name !== name), { name, value: { ...wp } }].slice(-24)
				});
				setPresetName("");
				setNotice(t("wePresetSaved"));
			};
			const loadPreset = (preset) => {
				if (!preset || !preset.value) return;
				setSettings({ wp: { ...wp, ...preset.value } });
				setNotice(t("wePresetLoaded"));
			};
			const removePreset = (name) => setSettings({ wpPresets: presets.filter((entry) => entry.name !== name) });
			const exportPreset = () => setShare(JSON.stringify({ wp }, null, 2));
			const importPreset = () => {
				try {
					const parsed = JSON.parse(share);
					const next = parsed && typeof parsed === "object" && parsed.wp ? parsed.wp : parsed;
					if (!next || typeof next !== "object") throw new Error("no wp");
					setSettings({ wp: { ...wp, ...next } });
					setNotice(t("wePresetLoaded"));
				} catch {
					setNotice(t("weJsonBad"));
				}
			};

			/* The property sheet mirrors Wallpaper Engine's own panel. */
			const sheet = h(
				"div",
				{ className: "lg-wp-sheet" },
				h("h3", { className: "lg-group-title" }, t("weProps")),
				h(
					Row,
					{ label: t("wePropAlign"), hint: t("weHintAlign") },
					h(
						"select",
						{ className: "lg-select", value: wp.fit, onChange: (event) => patchWp({ fit: event.target.value }) },
						h("option", { value: "cover" }, t("weAlignCover")),
						h("option", { value: "contain" }, t("weAlignContain")),
						h("option", { value: "stretch" }, t("weAlignStretch")),
						h("option", { value: "pixel" }, t("weAlignPixel"))
					)
				),
				h(Slider, {
					label: `${t("wePropOffset")} X`,
					value: wp.panX,
					min: 0,
					max: 100,
					step: 1,
					display: `${Math.round(wp.panX)}%`,
					onChange: (next) => patchWp({ panX: next })
				}),
				h(Slider, {
					label: `${t("wePropOffset")} Y`,
					value: wp.panY,
					min: 0,
					max: 100,
					step: 1,
					display: `${Math.round(wp.panY)}%`,
					onChange: (next) => patchWp({ panY: next })
				}),
				h(
					Row,
					{ label: t("wePropFlip") },
					h(
						"div",
						{ className: "lg-actions" },
						h(Switch, { on: wp.flipX, onChange: (next) => patchWp({ flipX: next }), label: `${t("wePropFlip")} X` }),
						h("span", { className: "lg-hint" }, "X"),
						h(Switch, { on: wp.flipY, onChange: (next) => patchWp({ flipY: next }), label: `${t("wePropFlip")} Y` }),
						h("span", { className: "lg-hint" }, "Y")
					)
				),
				h(Slider, {
					label: t("wePropSpeed"),
					value: wp.rate,
					min: 0.25,
					max: 2,
					step: 0.05,
					display: `${Math.round(wp.rate * 100)}%`,
					onChange: (next) => patchWp({ rate: next })
				}),
				h(Slider, {
					label: t("wePropVolume"),
					value: wp.volume,
					min: 0,
					max: 1,
					step: 0.01,
					display: `${Math.round(wp.volume * 100)}`,
					onChange: (next) => patchWp({ volume: next, muted: next > 0 ? false : true })
				}),
				h(
					Row,
					{ label: t("wePropMute"), hint: t("wePropMuteHint") },
					h(Switch, { on: wp.muted, onChange: (next) => patchWp({ muted: next }), label: t("wePropMute") })
				),
				h(
					Row,
					{ label: t("wePropAudio"), hint: t("wePropAudioHint") },
					h(
						"div",
						{ className: "lg-wp-audio" },
						h(
							"span",
							{ className: "lg-status-pill", "data-on": audio.state === "live" ? "on" : undefined },
							audio.state === "live" ? t("weAudioLive") : audio.state === "denied" ? t("weAudioDenied") : audio.state === "requesting" ? t("weAudioAsking") : audio.state === "stale" ? t("weAudioStale") : t("weAudioIdle")
						),
						audio.state === "live"
							? h("button", { type: "button", className: "lg-button", onClick: () => stopAudio() }, t("weAudioStop"))
							: h("button", { type: "button", className: "lg-button", onClick: () => startAudio() }, t("weAudioStart"))
					)
				),
				h(
					"div",
					{ className: "lg-actions" },
					h(
						"button",
						{ type: "button", className: "lg-button", onClick: () => setSettings({ wp: { ...DEFAULT_SETTINGS.wp } }) },
						t("wePropReset")
					)
				)
			);

			const presetsBlock = h(
				"div",
				{ className: "lg-wp-sheet" },
				h("h3", { className: "lg-group-title" }, t("wePresets")),
				h(
					"div",
					{ className: "lg-wp-saverow" },
					h("input", {
						className: "lg-input",
						type: "text",
						placeholder: t("wePresetName"),
						value: presetName,
						onChange: (event) => setPresetName(event.target.value)
					}),
					h("button", { type: "button", className: "lg-button", onClick: savePreset }, t("wePresetSave")),
					h("button", { type: "button", className: "lg-button", onClick: exportPreset }, t("weShare")),
					h("button", { type: "button", className: "lg-button", onClick: importPreset }, t("weImport"))
				),
				h("textarea", {
					className: "lg-textarea",
					rows: 3,
					placeholder: t("weShareHint"),
					value: share,
					onChange: (event) => setShare(event.target.value)
				}),
				presets.length
					? h(
							"div",
							{ className: "lg-wp-presets" },
							presets.map((preset) =>
								h(
									"div",
									{ key: preset.name, className: "lg-wp-preset" },
									h("span", { className: "lg-wp-preset-name" }, preset.name),
									h("button", { type: "button", className: "lg-button", onClick: () => loadPreset(preset) }, t("wePresetLoad")),
									h("button", { type: "button", className: "lg-button", onClick: () => removePreset(preset.name) }, t("wePresetDelete"))
								)
							)
						)
					: h("p", { className: "lg-group-hint" }, t("wePresetEmpty"))
			);

			/* Wallpaper Engine colour properties are "r g b" floats; <input type="color">
			 * only speaks hex, so both directions are spelled out here. */
			const propHex = (raw) => {
				const parts = String(raw || "").trim().split(/\s+/).map(Number);
				if (parts.length < 3 || parts.slice(0, 3).some((part) => !Number.isFinite(part))) return "#ffffff";
				return "#" + parts.slice(0, 3).map((part) => Math.round(Math.max(0, Math.min(1, part)) * 255).toString(16).padStart(2, "0")).join("");
			};
			const propColor = (hex) => {
				const int = parseInt(String(hex || "#ffffff").slice(1), 16);
				return `${((int >> 16) & 255) / 255} ${((int >> 8) & 255) / 255} ${(int & 255) / 255}`;
			};
			// project.json may carry a localisation key instead of literal text; the one
			// Wallpaper Engine itself translates is the scheme colour.
			const propLabel = (entry) =>
				entry.text === "ui_browse_properties_scheme_color" ? t("weOwnScheme") : entry.text;
			const propDisplay = (entry, raw) => {
				if (entry.type === "slider") {
					const number = Number(raw);
					if (!Number.isFinite(number)) return String(entry.value ?? "");
					return entry.step && entry.step >= 1 ? String(Math.round(number)) : String(Math.round(number * 100) / 100);
				}
				return String(raw ?? "");
			};
			/* Rendered straight from the schema: any web wallpaper with controls in
			 * project.json gets its own panel, not only the one that prompted this. */
			const ownSheet =
				propSchema && propSchema.length
					? h(
							"div",
							{ className: "lg-wp-sheet" },
							h("h3", { className: "lg-group-title" }, t("weOwnProps")),
							h("p", { className: "lg-group-hint" }, t("weOwnHint")),
							propSchema.map((entry) => {
								if (entry.type === "text") {
									return h("div", { key: entry.key, className: "lg-wp-section" }, entry.text || "");
								}
								const current = propValues[entry.key] === undefined ? entry.value : propValues[entry.key];
								if (entry.type === "bool") {
									return h(
										Row,
										{ key: entry.key, label: propLabel(entry) },
										h(Switch, {
											on: current === true,
											onChange: (next) => patchProp(entry.key, next),
											label: propLabel(entry)
										})
									);
								}
								if (entry.type === "slider") {
									return h(Slider, {
										key: entry.key,
										label: propLabel(entry),
										value: Number.isFinite(Number(current)) ? Number(current) : Number(entry.value),
										min: Number(entry.min),
										max: Number(entry.max),
										step: Number(entry.step) || 0.01,
										display: propDisplay(entry, current),
										onChange: (next) => patchProp(entry.key, next)
									});
								}
								if (entry.type === "combo") {
									const options = Array.isArray(entry.options) ? entry.options : [];
									const selected = options.find((option) => String(option.value) === String(current));
									return h(
										Row,
										{ key: entry.key, label: propLabel(entry) },
										h(
											"select",
											{
												className: "lg-select",
												value: String(current ?? ""),
												onChange: (event) => {
													const picked = options.find((option) => String(option.value) === event.target.value);
													patchProp(entry.key, picked ? picked.value : event.target.value);
												}
											},
											options.map((option) => h("option", { key: String(option.value), value: String(option.value) }, option.label))
										)
									);
								}
								if (entry.type === "color") {
									return h(
										Row,
										{ key: entry.key, label: propLabel(entry) },
										h("input", {
											type: "color",
											className: "lg-wp-color",
											value: propHex(current),
											"aria-label": propLabel(entry),
											onChange: (event) => patchProp(entry.key, propColor(event.target.value))
										})
									);
								}
								return null;
							}),
							h(
								"div",
								{ className: "lg-actions" },
								h("button", { type: "button", className: "lg-button", onClick: resetProps }, t("wePropReset"))
							)
						)
					: null;

			return h(
				"section",
				{ className: "lg-group" },
				h("h2", { className: "lg-group-title" }, t("weGroup")),
				h("p", { className: "lg-group-hint" }, t("weHint")),
				h(
					"div",
					{ className: "lg-we-status" },
					h("span", { className: "lg-dot", "data-state": installed ? (library.running ? "ready" : "idle") : "error" }),
					h("span", null, installed ? (library.running ? t("weRunning") : t("weNotRunning")) : t("weMissing")),
					current && current.title ? h("span", { className: "lg-hint" }, `${t("weCurrent")} ${current.title}`) : null
				),
				installed ? null : h("p", { className: "lg-group-hint" }, t("weNoEngine")),
				h(
					Row,
					{ label: t("moduleWeGlass"), hint: t("moduleWeGlassHint") },
					h(Switch, { on: value.weGlass, onChange: (next) => setSettings({ weGlass: next }), label: t("moduleWeGlass") })
				),
				// The glass sliders belong to this switch: off means the wallpaper is shown
				// raw, so the controls that would do nothing are not even rendered.
				value.weGlass
					? h(
						"div",
						{ className: "lg-accordion", "data-open": glassOpen ? "on" : undefined },
						h(
							"button",
							{
								type: "button",
								className: "lg-accordion-head",
								"aria-expanded": glassOpen ? "true" : "false",
								onClick: () => setGlassOpen((open) => !open)
							},
							h("span", null, t("weGlassGroup")),
							h("span", { className: "lg-accordion-chevron", "data-open": glassOpen ? "on" : undefined }, "›")
						),
						glassOpen
							? h(
								"div",
								{ className: "lg-accordion-body" },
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
								// The ink colour is a per-module setting, so it belongs next to the
								// sliders that decide what the glass looks like, not only in the glass tab.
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
											value.source === "web"
												? t("inkHintWeb")
												: inkProbe.sample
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
								h(AppearanceModes, { key: "modes" })
							)
							: null
					)
					: null,
				installed
					? h(
							"div",
							{ className: "lg-we-tools" },
							h("input", {
								className: "lg-input lg-we-search",
								type: "search",
								placeholder: t("weSearch"),
								value: search,
								onChange: (event) => setSearch(event.target.value)
							}),
							h(
								"div",
								{ className: "lg-chips" },
								["all", "video", "scene", "web"].map((id) =>
									h(
										"button",
										{
											key: id,
											type: "button",
											className: "lg-chip",
											"data-on": filter === id ? "on" : undefined,
											onClick: () => setFilter(id)
										},
										t(`weFilter_${id}`)
									)
								)
							),
							h("button", { type: "button", className: "lg-button", disabled: loading, onClick: () => load(true) }, loading ? t("weLoading") : t("weRefresh")),
						)
					: h(
							"div",
							{ className: "lg-we-tools" },
							h(
								"a",
								{
									className: "lg-button",
									href: "https://store.steampowered.com/app/431960/Wallpaper_Engine/",
									target: "_blank",
									rel: "noreferrer"
								},
								t("weStorePage")
							)
						),
				installed && shown.length
					? h(
							"div",
							{ className: "lg-we-grid" },
							shown.map((item) =>
								h(
									"button",
									{
										key: item.id,
										type: "button",
										className: "lg-we-card",
										title: item.type === "scene" ? `${item.title} · ${t("weSceneUnsupported")}` : item.title,
										"data-applied": value.source === "we" && value.weId === item.id ? "on" : undefined,
										"data-blocked": item.type === "scene" ? "on" : undefined,
										onClick: () => applyItem(item)
									},
									h(
										"span",
										{ className: "lg-we-thumb" },
										item.preview
											? h("img", { src: `${API}/we/preview?id=${encodeURIComponent(item.id)}`, alt: "", loading: "lazy" })
											: h("span", { className: "lg-we-fallback" }, String(item.type || "").toUpperCase())
									),
									h("span", { className: "lg-we-name" }, item.title),
									h(
										"span",
										{ className: "lg-we-meta" },
										h("span", { className: "lg-we-gold", title: t("weGold") }, "WE"),
										h(WeTypeLabel, { t, type: item.type }),
										item.type === "scene" ? h("span", { className: "lg-we-flag" }, t("weSceneFlag")) : null
									)
								)
							)
						)
					: installed
						? h("p", { className: "lg-group-hint" }, t("weEmpty"))
						: null,
				sheet,
				ownSheet,
				// Web wallpapers draw their own control drawer; hide it unless asked.
				value.source === "web"
					? h(
							Row,
							{ label: t("wePanelShow"), hint: t("wePanelShowHint") },
							h(Switch, {
								on: value.wePanel === true,
								onChange: (next) => setSettings({ wePanel: next }),
								label: t("wePanelShow")
							})
						)
					: null,
				h(
					"div",
					{ className: "lg-row" },
					h(
						"div",
						{ className: "lg-label" },
						h("span", null, t("weCustom")),
						h("span", { className: "lg-hint" }, value.filePath || t("weCustomHint"))
					),
					h(
						"div",
						{ className: "lg-actions" },
						h("button", { type: "button", className: "lg-button", onClick: () => setBrowser((open) => !open) }, t("weBrowse")),
						value.filePath
							? h("button", { type: "button", className: "lg-button", onClick: () => setSettings({ source: "desktop", filePath: "", wallpaper: true }) }, t("weClear"))
							: null
					)
				),
				browser ? h(WeFileBrowser, { path: value.filePath || "", kind: "media", onPick: pickFile, onClose: () => setBrowser(false) }) : null,
				presetsBlock,
				notice ? h("p", { className: "lg-group-hint" }, notice) : null,
				error ? h("p", { className: "lg-group-hint", "data-warn": "on" }, error) : null
			);
		}
		function AppearanceModes() {
			const value = useSettings();
			const lang = useLang();
			const t = makeTranslate(lang);
			const intelColor = useIntelColor();
			const mode = value.colorMode;
			const autoInvertRow = h(
				Row,
				{ label: t("modeAutoInvert"), hint: t("modeAutoInvertHint") },
				h(Switch, { on: value.autoInvert, onChange: (next) => setSettings({ autoInvert: next }), label: t("modeAutoInvert") })
			);
			const hint = (id) => h("p", { className: "lg-group-hint" }, t(`modeHint_${id}`));
			let body = null;
			if (mode === "auto") {
				body = h(Fragment, null, autoInvertRow, hint("auto"));
			} else if (mode === "light" || mode === "dark") {
				// Forced modes derive their ink from the mode itself; the invert switch
				// has no effect there, so it is not rendered (no dead controls).
				body = hint(mode);
			} else if (mode === "custom") {
				body = h(
					Row,
					{ label: t("modeCustomColor"), hint: t("modeHint_custom") },
					h(
						"div",
						{ className: "lg-actions" },
						h("input", {
							className: "lg-color",
							type: "color",
							value: value.customColor,
							onChange: (event) => setSettings({ customColor: event.target.value })
						}),
						h("span", { className: "lg-color-value" }, String(value.customColor).toUpperCase()),
						h(
							"button",
							{ type: "button", className: "lg-button", onClick: () => setSettings({ customColor: DEFAULT_SETTINGS.customColor }) },
							t("modeResetColor")
						)
					)
				);
			} else if (mode === "intelligent") {
				body = h(
					Fragment,
					null,
					h(
						Row,
						{ label: t("modeSampledColor"), hint: t("modeHint_intelligent") },
						h(
							"div",
							{ className: "lg-actions" },
							h("span", { className: "lg-swatch", style: { background: intelColor || "transparent" } }),
							h("span", { className: "lg-color-value" }, intelColor ? String(intelColor).toUpperCase() : "—"),
							h("button", { type: "button", className: "lg-button", onClick: () => resampleIntel() }, t("modeResample"))
						)
					),
					autoInvertRow
				);
			}
			return h(
				"section",
				{ className: "lg-group" },
				h("h2", { className: "lg-group-title" }, t("modesGroup")),
				h("p", { className: "lg-group-hint" }, t("modesHint")),
				h("p", { className: "lg-group-hint" }, t("modesIndependentHint")),
				h(
					"div",
					{ className: "lg-modes" },
					MODE_IDS.map((id) =>
						h(
							"button",
							{
								key: id,
								type: "button",
								className: "lg-mode",
								"data-on": mode === id || undefined,
								onClick: () => setSettings({ colorMode: id })
							},
							h("strong", null, t(`mode_${id}`)),
							h("span", null, t(`modeHint_${id}`))
						)
					)
				),
				// The panel is the only dynamic block: it mounts with the mode as its
				// key, so the entry animation replays on every switch, and unselected
				// modes render nothing at all.
				h("div", { className: "lg-mode-panel", "data-mode": mode, key: mode }, h("div", null, body))
			);
		}
		function AudioPanel() {
			const value = useSettings();
			const lang = useLang();
			const t = makeTranslate(lang);
			const audio = value.audio || {};
			const list = Array.isArray(audio.list) ? audio.list : [];
			const [browser, setBrowser] = useState(false);
			const [system, setSystem] = useState(audioBus.system);
			const [error, setError] = useState(audioBus.error);
			const update = (patch) => setSettings({ audio: { ...audio, ...patch } });
			const addFile = (file) => {
				update({ list: list.concat(file.path).slice(0, 200) });
				setBrowser(false);
			};
			const removeAt = (index) => update({ list: list.filter((_, i) => i !== index) });
			const toggleSystem = () => {
				if (audioBus.system) {
					audioStopSystem();
					setSystem(false);
					return;
				}
				audioStartSystem().then((ok) => {
					setSystem(ok);
					setError(audioBus.error);
				});
			};
			return h(
				"section",
				{ className: "lg-group" },
				h("h2", { className: "lg-group-title" }, t("audioGroup")),
				h("p", { className: "lg-group-hint" }, t("audioHint")),
				h(
					Row,
					{ label: t("audioEnable") },
					h(Switch, {
						on: audio.enabled === true,
						label: t("audioEnable"),
						onChange: (next) => {
							update({ enabled: next });
							if (next) setTimeout(audioKick, 80);
						}
					})
				),
				h(
					Row,
					{ label: t("audioPlaylist"), hint: t("audioPlaylistHint") },
					h("button", { type: "button", className: "lg-button", onClick: () => setBrowser(true) }, t("audioAdd"))
				),
				h(
					"div",
					{ className: "lg-audio-list" },
					list.length === 0
						? h("p", { className: "lg-group-hint" }, t("audioEmpty"))
						: list.map((file, index) =>
								h(
									"div",
									{ className: "lg-audio-row", key: file + "|" + index },
									h("span", { className: "lg-audio-name" }, audioName(file)),
									h("button", { type: "button", className: "lg-audio-remove", onClick: () => removeAt(index) }, "×")
								)
							)
				),
				h(Slider, {
					label: t("audioRate"),
					value: Number(audio.rate) || 1,
					min: 1,
					max: 2,
					step: 0.05,
					display: (Number(audio.rate) || 1).toFixed(2) + "×",
					onChange: (next) => update({ rate: next })
				}),
				h(Slider, {
					label: t("audioVolume"),
					value: Number(audio.volume) || 0,
					min: 0,
					max: 1,
					step: 0.02,
					display: Math.round((Number(audio.volume) || 0) * 100) + "%",
					onChange: (next) => update({ volume: next })
				}),
				h(
					Row,
					{ label: t("audioReactive"), hint: t("audioReactiveHint") },
					h(Switch, {
						on: audio.reactive === true,
						label: t("audioReactive"),
						onChange: (next) => update({ reactive: next })
					})
				),
				h(
					Row,
					{ label: t("audioSystem"), hint: t("audioSystemHint") },
					h("button", { type: "button", className: "lg-button", onClick: toggleSystem }, system ? t("audioSystemOff") : t("audioSystemOn"))
				),
				h(
					Row,
					{ label: t("audioTest") },
					h(
						"button",
						{
							type: "button",
							className: "lg-button",
							onClick: () => {
								audioKick();
								setError(audioBus.error);
							}
						},
						t("audioTest")
					)
				),
				error ? h("p", { className: "lg-warn-inline" }, error) : null,
				browser ? h(WeFileBrowser, { path: "", kind: "audio", onPick: addFile, onClose: () => setBrowser(false) }) : null
			);
		}
/**
 * Audio bus.
 *
 * One shared <audio> element plays the user playlist (path served by
 * /liquid-glass/media, so Range and every local codec work), and an
 * AnalyserNode turns the signal into a single 0..1 "beat" value that the
 * renderer polls through options.onBeat. Two sources are supported:
 *
 * - the playlist itself (audible), routed element -> analyser -> destination;
 * - a system loopback capture (getDisplayMedia), routed stream -> analyser only
 *   so the desktop audio is measured but never played a second time.
 *
 * The element lives outside React on purpose: closing the settings page must
 * not stop the music, and the renderer keeps its beat callback.
 */

const audioBus = {
	level: 0,
	smooth: 0,
	lastAt: 0,
	el: null,
	ctx: null,
	analyser: null,
	elementSource: null,
	systemStream: null,
	systemSource: null,
	systemAnalyser: null,
	system: false,
	list: [],
	index: 0,
	loaded: "",
	enabled: false,
	reactive: false,
	rate: 1,
	volume: 0.6,
	error: "",
	freq: null
};

function audioSetError(message) {
	audioBus.error = message ? String(message) : "";
}

function audioName(file) {
	const path = typeof file === "string" ? file : "";
	return path.split(/[\\/]/).pop() || path;
}

function audioContext() {
	if (audioBus.ctx) return audioBus.ctx;
	const Ctor = window.AudioContext || window.webkitAudioContext;
	if (!Ctor) {
		audioSetError("当前环境不支持 Web Audio");
		return null;
	}
	try {
		audioBus.ctx = new Ctor();
	} catch (error) {
		audioSetError(error?.message);
		return null;
	}
	return audioBus.ctx;
}

function audioElement() {
	if (audioBus.el) return audioBus.el;
	const el = document.createElement("audio");
	el.preload = "auto";
	el.addEventListener("ended", () => audioNext());
	el.addEventListener("error", () => {
		if (audioBus.enabled) audioSetError("音频加载失败");
	});
	audioBus.el = el;
	return el;
}

function audioAnalyserElement() {
	if (audioBus.analyser) return audioBus.analyser;
	const ctx = audioContext();
	if (!ctx) return null;
	const analyser = ctx.createAnalyser();
	analyser.fftSize = 512;
	analyser.smoothingTimeConstant = 0.75;
	audioBus.analyser = analyser;
	return analyser;
}

function audioRouteElement() {
	const el = audioElement();
	const ctx = audioContext();
	if (!ctx) return;
	if (audioBus.elementSource) return;
	try {
		const analyser = audioAnalyserElement();
		audioBus.elementSource = ctx.createMediaElementSource(el);
		audioBus.elementSource.connect(analyser);
		analyser.connect(ctx.destination);
	} catch (error) {
		// createMediaElementSource throws if the element was already routed.
		audioSetError(error?.message);
	}
}

/** Load/refresh the playlist element from the current bus state. */
function audioApply() {
	const el = audioElement();
	if (!audioBus.enabled || audioBus.list.length === 0) {
		if (!el.paused) el.pause();
		return;
	}
	if (audioBus.index >= audioBus.list.length) audioBus.index = 0;
	const src = `${API}/media?path=${encodeURIComponent(audioBus.list[audioBus.index])}`;
	if (audioBus.loaded !== src) {
		audioBus.loaded = src;
		el.src = src;
	}
	el.playbackRate = audioBus.rate;
	el.volume = audioBus.volume;
	audioRouteElement();
	if (audioBus.ctx?.state === "suspended") audioBus.ctx.resume().catch(() => {});
	const playing = el.play();
	if (playing && typeof playing.catch === "function") {
		playing.catch(() => {
			audioSetError("浏览器拦截了自动播放，点「试听」开始播放");
		});
	}
}

function audioSync(audio) {
	const next = audio && typeof audio === "object" ? audio : {};
	const list = Array.isArray(next.list) ? next.list.filter((file) => typeof file === "string" && file) : [];
	const changed = list.join("\n") !== audioBus.list.join("\n");
	audioBus.list = list;
	audioBus.enabled = next.enabled === true;
	audioBus.reactive = next.reactive === true;
	audioBus.rate = Number.isFinite(next.rate) ? Math.min(2, Math.max(0.5, next.rate)) : 1;
	audioBus.volume = Number.isFinite(next.volume) ? Math.min(1, Math.max(0, next.volume)) : 0.6;
	if (changed) {
		audioBus.index = 0;
		audioBus.loaded = "";
	}
	audioApply();
}

/** User gesture hook: resume the context and start the current track. */
function audioKick() {
	const ctx = audioContext();
	if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
	audioApply();
}

function audioNext() {
	if (audioBus.list.length === 0) return;
	audioBus.index = (audioBus.index + 1) % audioBus.list.length;
	audioBus.loaded = "";
	audioApply();
}

function audioStartSystem() {
	const media = navigator.mediaDevices;
	if (!media?.getDisplayMedia) {
		audioSetError("当前环境不支持系统音频采集");
		return Promise.resolve(false);
	}
	return media
		.getDisplayMedia({ audio: true, video: true })
		.then((stream) => {
			const audioTracks = stream.getAudioTracks();
			if (audioTracks.length === 0) {
				for (const track of stream.getTracks()) track.stop();
				audioSetError("没有捕获到音频轨道，请勾选「分享系统音频」");
				return false;
			}
			for (const track of stream.getVideoTracks()) track.stop();
			const ctx = audioContext();
			if (!ctx) {
				for (const track of stream.getTracks()) track.stop();
				return false;
			}
			audioStopSystem();
			const analyser = ctx.createAnalyser();
			analyser.fftSize = 1024;
			analyser.smoothingTimeConstant = 0.78;
			const source = ctx.createMediaStreamSource(new MediaStream(audioTracks));
			source.connect(analyser);
			audioBus.systemStream = stream;
			audioBus.systemSource = source;
			audioBus.systemAnalyser = analyser;
			audioBus.system = true;
			audioSetError("");
			return true;
		})
		.catch((error) => {
			audioSetError(error?.name === "NotAllowedError" ? "已取消系统音频授权" : String(error?.message ?? error));
			return false;
		});
}

function audioStopSystem() {
	const stream = audioBus.systemStream;
	audioBus.systemStream = null;
	audioBus.system = false;
	if (stream) {
		for (const track of stream.getTracks()) {
			try {
				track.stop();
			} catch {
				/* already stopped */
			}
		}
	}
	if (audioBus.systemSource) {
		try {
			audioBus.systemSource.disconnect();
		} catch {
			/* already disconnected */
		}
		audioBus.systemSource = null;
	}
	audioBus.systemAnalyser = null;
}

/** Energy of the active source, 0..1, with fast attack / slow release. */
function audioBeat() {
	const analyser = audioBus.systemStream ? audioBus.systemAnalyser : audioBus.analyser;
	if (!audioBus.reactive || !analyser) {
		audioBus.smooth *= 0.85;
		return 0;
	}
	const now = performance.now();
	const dt = Math.min(0.2, Math.max(0.001, (now - (audioBus.lastAt || now)) / 1000));
	audioBus.lastAt = now;
	if (!audioBus.freq || audioBus.freq.length !== analyser.frequencyBinCount) {
		audioBus.freq = new Uint8Array(analyser.frequencyBinCount);
	}
	analyser.getByteFrequencyData(audioBus.freq);
	const data = audioBus.freq;
	let sum = 0;
	for (let i = 0; i < data.length; i += 1) sum += data[i] * data[i];
	const rms = Math.sqrt(sum / data.length) / 255;
	const edge = Math.max(1, Math.floor(data.length / 8));
	let low = 0;
	for (let i = 0; i < edge; i += 1) low += data[i];
	low /= edge * 255;
	const target = Math.min(1, rms * 2.1 + low * 0.95);
	const k = target > audioBus.smooth ? 1 - Math.exp(-dt / 0.02) : 1 - Math.exp(-dt / 0.3);
	audioBus.smooth += (target - audioBus.smooth) * k;
	return audioBus.smooth;
}
		return { name: "liquid-glass", inject: ["slots", "theme", "locale"], apply };
	}
});
