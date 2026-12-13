<div align="center">

<img src="icon.svg" width="76" height="76" alt="DSH Theme Engine" />

[**中文**](README.md) · [English](README.en.md)

# DSH Theme Engine

**桌面在玻璃后面，壁纸归你管。**

[![version](https://img.shields.io/github/v/tag/ShuoweiFu/DSH-Theme-Engine?style=flat-square&label=version&color=8fd6a0)](https://github.com/ShuoweiFu/DSH-Theme-Engine/tags)
[![license](https://img.shields.io/badge/license-Apache--2.0-8fd6a0?style=flat-square)](LICENSE)
[![npm](https://img.shields.io/npm/v/dsh-theme-engine?style=flat-square&label=npm&color=cb3837)](https://www.npmjs.com/package/dsh-theme-engine)
[![CI](https://img.shields.io/github/actions/workflow/status/ShuoweiFu/DSH-Theme-Engine/ci.yml?style=flat-square&label=CI)](https://github.com/ShuoweiFu/DSH-Theme-Engine/actions)
[![platform](https://img.shields.io/badge/platform-Windows%2010%2020348%2B%20%7C%2011-5a544a?style=flat-square)](#运行环境)
[![stars](https://img.shields.io/github/stars/ShuoweiFu/DSH-Theme-Engine?style=flat-square&label=stars&color=ffd84a)](https://github.com/ShuoweiFu/DSH-Theme-Engine/stargazers)

[![Listed on dsh-plugin.org](https://dsh-plugin.org/badges/listed.svg)](https://dsh-plugin.org/plugins/shuoweifu/dsh-theme-engine)
[![dsh.so risk](https://cdn.dsh.so/badge/dsh-theme-engine.svg)](https://www.dsh.so/artifact/dsh-theme-engine/?ref=badge)
[![dsh.so install · dsh 0.2.3-alpha.2](https://cdn.dsh.so/badge/install/dsh-theme-engine@0.2.3-alpha.2.svg)](https://www.dsh.so/artifact/dsh-theme-engine/?ref=badge-install)

当前版本 **v.26.12.13.195053** · Apache-2.0 · 只跑在 Windows 上的 DSH 桌面版

</div>

![主题引擎设置页与液态玻璃效果](docs/screenshot.png)

---

DSH Theme Engine 把 **DeepSeek Harness 不透明的方形界面**变成一块会流动的玻璃：玻璃后面是你真实的桌面、正在播放的 Wallpaper Engine 壁纸，或者你随手挑的一张图片 / 一段视频。它同时接管壁纸选择、外观调色、性能保护和诊断导出。

它不是一个聊天插件：**不注册 agent 工具、不向提示词里塞任何内容，不消耗一个 token**。它只做界面。

> [!TIP]
> 第一次使用？直接跳到 [三十秒上手](#三十秒上手)。想先知道它能干什么，看下面的[功能总览](#功能总览)。

## 目录

- [功能总览](#功能总览)
- [三十秒上手](#三十秒上手)
- [五个入口：背景模块与工具](#五个入口背景模块与工具)
- [背景从哪里来](#背景从哪里来)
- [液态玻璃是怎么画出来的](#液态玻璃是怎么画出来的)
- [外观、文字与五种颜色模式](#外观文字与五种颜色模式)
- [壁纸中枢：对着 Wallpaper Engine 做的](#壁纸中枢对着-wallpaper-engine-做的)
- [性能：先看档位，再开帧率](#性能先看档位再开帧率)
- [抓屏引擎：常驻、合成、只发布变化](#抓屏引擎常驻合成只发布变化)
- [声音与律动](#声音与律动)
- [设置页地图](#设置页地图)
- [出问题时：导出诊断日志](#出问题时导出诊断日志)
- [本地 HTTP 接口](#本地-http-接口)
- [设置存储与恢复](#设置存储与恢复)
- [已知边界](#已知边界)
- [开发与构建](#开发与构建)
- [常见问题](#常见问题)
- [生态与许可](#生态与许可)

## 功能总览

| 能力 | 你得到什么 |
| --- | --- |
| 🪟 **真实桌面背景** | 按屏幕坐标 1:1 映射桌面；DSH 下面压着的浏览器、编辑器、播放器会被合成进来，玻璃里透出的是它们被遮住的真实像素 |
| 🧊 **液态玻璃** | 13-tap 泊松高斯模糊、域扭曲、指针涟漪、色散、焦散与扫光；WebGL / WebGPU 双后端 |
| 🖼 **壁纸引擎中枢** | 扫描本机 Steam / Wallpaper Engine 库；视频直接流式播放，网页壁纸在沙箱里渲染，场景壁纸交给 WE 本体播放、玻璃跟随实时桌面 |
| 🎛 **壁纸属性面板** | 对齐、位置、翻转、倍速、音量、静音、预设导入导出，语义与 Wallpaper Engine 对齐 |
| 🎨 **五种颜色模式 + 自适应文字** | 跟随主题 / 浅色 / 深色 / 自定义颜色 / 智能取色；自动在黑白文字之间切换，目标 WCAG 7:1 |
| 🎵 **声音与律动** | 本地播放列表或系统音频分析；低音落下时液面起伏、高光呼吸 |
| ⚡ **硬件自适应** | 按显卡自动选 WebGL / WebGPU、帧率和动态分辨率；五层性能保护 + 实测回滚 |
| 🩺 **一键诊断** | 在另一台机器上导出包含版本、硬件、抓屏、壁纸、音频和页面快照的单个文本文件 |

## 三十秒上手

### 运行环境

| 项 | 要求 |
| --- | --- |
| 系统 | Windows 11，或 Windows 10 build **20348+** |
| 宿主 | **DSH 桌面版**（DeepSeek Harness Desktop） |
| 运行时 | Node.js **≥ 20**（仅开发 / 构建需要；安装包已带原生助手） |
| 显示器 | 只映射**主显示器**，见[已知边界](#已知边界) |

### 安装

三种来源最终都交给同一个插件安装器：

```powershell
# 1) Release 包
plugin_manager install_bundle target="<下载的 .tgz>"

# 2) 源码（clone 后把绝对路径交给安装器）
git clone https://github.com/ShuoweiFu/DSH-Theme-Engine.git
plugin_manager install_bundle target="<clone 出来的绝对路径>"

# 3) npm（内容和 Release 相同）
npm pack dsh-theme-engine
plugin_manager install_bundle target="<npm pack 生成的 .tgz>"
```

安装完成后刷新 DSH 页面，左侧边栏会出现一行 **主题引擎**。点它，设置页会整页铺在右侧主工作区——不是塞进窄边栏的表单，也不是 DSH 系统设置里的一个折叠块。

### 改完代码怎么生效

| 改动 | 生效方式 |
| --- | --- |
| `client/src/*.js` | 先 `npm run build:client`，再 **Ctrl+R** 刷新页面 |
| `client/client.js` | 直接 **Ctrl+R** |
| `index.js`、`host/*` | **重启 DSH**；否则新的宿主路由不存在 |
| `tools/*.cpp` | 重新构建对应 `.exe`，再重启 DSH |

### 更新

打开 **主题引擎 → 插件管理 → 更新与下载**，会同时查询 **npm、git tag、GitHub Releases** 三个渠道，并给出各自的下载入口。检查结果缓存 10 分钟，可以手动强制刷新。安装新版本仍然走 `plugin_manager install_bundle`。

## 五个入口：背景模块与工具

设置页顶部是五个标签。前三个是**互斥的背景模块**，同一时间只有一块玻璃在供背景；后两个不是背景。

| 标签 | 类型 | 作用 | 什么时候出现 |
| --- | --- | --- | --- |
| **液态玻璃背景** | 背景模块 | 内置桌面捕获 + 液态玻璃着色器 | 一直有 |
| **壁纸引擎** | 背景模块 | 读取 Wallpaper Engine / Steam 库，或选本地文件 | 一直有；没装 WE 时是简化形态 |
| **elysia395 壁纸引擎兼容** | 背景模块 | 兼容 [elysia395/dsh-wallpaper-engine](https://github.com/elysia395/dsh-wallpaper-engine) | 检测到该插件才出现 |
| **灵动岛** | 叠加层 | 独立开关；会话状态、审批 / 提问、用量、资源、材质、布局与专注计时 | 一直有 |
| **插件管理** | 工具 | 版本、更新、诊断日志、壁纸状态、恢复默认 | 一直有 |

切换前三个标签时，插件会自动把背景来源指向对应模块：壁纸引擎 → Wallpaper Engine 源，液态玻璃 → 真实桌面。灵动岛是叠加在 Harness 之上的独立投影层，插件管理是纯视图状态，两者都**不会改写你当前的背景来源**。

### 与 dsh-claude-style 共存

[dsh-claude-style](https://github.com/Nwflower/dsh-claude-style) 是 DSH 的 Claude Code 桌面风格皮肤。两者共存时**谁也不修改谁**：皮肤在 `<body>` 上打自己的 `data-dsh-claude-style` 标记，我们只读它；当皮肤在场、主题引擎已启用、并且我们确实有一层壁纸在画（着色器画布已出首帧，或网页壁纸的 iframe 在场）时，适配层才给 `<body>` 加上壁纸协议标记 `data-we-wallpaper`。

- 皮肤看到该标记后把外壳底色让给壁纸、隐藏它自己的背景不透明度设置；标记撤掉后完全恢复。
- 皮肤离场、引擎关闭、画布尚未出帧或被模式规则暂停（网页 / elysia 模式）、壁纸层不存在时，标记立即摘掉，不会误导其他读取同一协议的壁纸插件。
- 皮肤的遮罩画在 `body::after`；同一标记下我们把自己的 sheen 让位（`html[data-lg-claude-style="on"] body::after { display: none }`），避免两个伪元素抢同一层。
- 适配层是纯客户端的 `client/src/22-claude-style.js`，不依赖皮肤版本，也不向皮肤写入任何内容。

## 背景从哪里来

### 五种来源

| 来源 | `source` | 画面里有什么 | 说明 |
| --- | --- | --- | --- |
| **真实桌面** | `desktop` | 桌面 + 图标 + 被 DSH 遮住的应用窗口 | 默认；按屏幕坐标 1:1 映射，窗口内外严格对齐 |
| **壁纸本体** | `wallpaper` | 通常只有壁纸原图，**不含桌面图标** | 静态壁纸文件，或 Wallpaper Engine 正在播放的视频；WE 场景壁纸无可读帧时会退回实时捕获 |
| **WE 项目** | `we` | 你在中枢里点选的某个 WE 视频项目 | 走 HTTP Range 流式读取，不经过 WE 重播 |
| **本地文件** | `file` | 你挑的图片 / 视频 / gif / apng | 通过文件浏览器选，支持 Range |
| **网页壁纸** | `web` | 沙箱 iframe 里渲染的 HTML | 宿主镜像一个 workshop 文件夹，不执行桌面程序 |

真实桌面与壁纸本体共用同一套**屏幕空间映射**：`uWin`（窗口左上角在屏幕上的位置）、`uScreen`（屏幕尺寸）、`uScale` / `uDpr`（渲染缩放与 DPI）把每个片元换算回“桌面上的哪个物理像素”。所以移动窗口、改变窗口大小、动态分辨率降级都不会让画面错位，图标也不会被放大、缩小或镜像。

### 来源选择顺序

- **指定了 WE 项目或本地文件**：直接读取该文件，不再截图。
- **真实桌面**：优先实时桌面捕获，画面包含桌面图标，并合成 DSH 下方的应用窗口；抓屏不可用时，再退回 WE 视频壁纸或系统静态壁纸文件。
- **壁纸本体**：优先使用 WE 视频壁纸，其次使用系统静态壁纸文件，**不截图**；但如果当前 WE 壁纸是场景（`scene.pkg`），因为没有可读帧，仍会退回实时捕获，这种边缘情况下画面可能含桌面图标。

> [!NOTE]
> 插件从不会调用 `wallpaper64.exe` 去改你的桌面壁纸。桌面上正在播什么是你自己的事；插件只负责“把玻璃后面画成什么”。

## 液态玻璃是怎么画出来的

### 渲染管线

```mermaid
flowchart LR
  A[桌面 / 壁纸文件 / WE 视频 / HTML] --> B[纹理上传<br/>长边 ≤ 2048]
  B --> C{模糊 > 0?}
  C -- 是 --> D[13-tap 泊松高斯<br/>1–4 次 ping-pong]
  C -- 否 --> E[直接采样原纹理]
  D --> F[主片元着色器]
  E --> F
  F --> G[域扭曲 / 涟漪 / 色散<br/>焦散 / 扫光 / 音频律动]
  G --> H[全屏 canvas<br/>z-index -2]
```

- **屏幕空间映射**：玻璃不是把壁纸拉伸到窗口里，而是让窗口里的每个像素声明“我是桌面上的哪个像素”。窗口外和窗口内的壁纸因此天然连续。
- **纹理上限 2048 px**：4K 壁纸先缩放，避免核显显存被一张图吃满。
- **模糊放在引擎自己的 FBO 里**：`#root` 的 `backdrop-filter` 在 GPU 模式下被强制关掉，避免“合成器模糊一遍 + WebGL 再模糊一遍”的双重开销。
- **清晰模式**：`背景模糊 = 0` 时直接释放模糊目标、采样原纹理，像素级清晰，没有任何重采样。

### 液态效果

| 效果 | 强度 / 实现 | 说明 |
| --- | --- | --- |
| 域扭曲 | 振幅 `0.05 × flow` | 两倍频 fbm；画面像水一样缓慢游动，图标轻微弯曲 |
| 指针涟漪 | `0.012 × flow` | 以鼠标为中心的 `sin × exp` 波纹；鼠标静止 2.5 秒后整屏跳过 |
| 色散 | `0.004` | 红蓝通道反向偏移，形成“厚玻璃”边缘；静止时用 `step()` 归零 |
| 焦散 | `0.22 × flow` | 两组交叉正弦，模拟缓慢水光 |
| 扫光 | `0.03 × flow` | 对角线方向缓慢掠过的高光带 |
| 音频律动 | `1 + uBeat × 0.5…0.8` | 低音落下时扭曲、涟漪、焦散、扫光一起呼吸 |

### 双后端

| 后端 | 状态 | 特点 |
| --- | --- | --- |
| **WebGL** | 默认 / 推荐 | 兼容性最好；13-tap 模糊用 ping-pong FBO 堆半径 |
| **WebGPU** | 实验 | WGSL 重写同一套管线；独立模糊前置通道；拿不到 adapter 或初始化失败时**自动回落 WebGL**；运行中 `device.lost` 会触发第五层保护 |

两种后端暴露同一组接口（`start / stop / dispose / setParams / setTargetFps / setAutoScale / setPaused / wake / stats / setWallpaper`），上层代码不需要区分后端；活体壁纸与音频律动在两边一致。目前 WebGPU 还没有接入 `flow = 0` 的按需挂起，需要极致省电时请切到 WebGL。

### 活体壁纸与换帧

- 视频壁纸不是只截一帧：客户端在屏幕外挂一个隐藏 `<video muted loop playsInline>`，用 **`requestVideoFrameCallback` 跟随视频自身帧时钟**更新纹理；另有一个 110 ms 定时器作为兜底。
- gif / apng 由隐藏 `<img>` 解码，按同样的节奏画进一块长边 ≤ 1600 px 的 canvas。
- 上传前会按渲染帧率节流：60 fps 的视频在 30 fps 的渲染循环里不会白拷一半帧。
- 换壁纸时旧纹理先拷进快照，做 **420 ms 交叉淡入**，不会硬切；淡入结束后才释放旧纹理。

### 防止“循环播放黑一下”

视频循环回 0:00 时，解码器常会先吐一帧近黑。插件有三道闸门，并且都遵循“暗色壁纸不能被误杀”的原则：

1. **引擎侧**：连续纯暗帧先按住不发布；只有连续约 1 秒都暗才接受。
2. **宿主侧**：上一帧亮度 > 0.12、这一帧突然 < 0.05 时，丢弃这一帧、继续供应上一张；连续两次后第三次相信。
3. **客户端侧**：`isBlackSwap()` 只拿“上一张**已接受**帧”比较，被拒帧不更新基准；最多连拒 2 帧，第 3 帧放行。

WebGL 与 WebGPU 两条上传路径都带这道闸。

## 外观、文字与五种颜色模式

### 外观滑条

每个背景模块都有自己的一份外观参数。以下默认值来自 `client/src/01-bootstrap.js`：

| 控件 | 范围 | 默认 | 作用 |
| --- | --- | --- | --- |
| 背景模糊 | 0–48 px | 10 px | 唯一控制模糊半径的滑条；0 = 清晰原图 |
| 背景饱和 | 1.0–2.4 | 1.4 | 提高壁纸色彩浓度 |
| 玻璃着色 | 0–100% | 55% | 色温与整体偏白 / 偏冷，不负责厚度 |
| 霜面浓度 | 0–100% | 34% | **唯一**控制玻璃厚度的滑条；越高越像磨砂玻璃 |
| 壁纸压暗 | 0–60% | 8% | 压暗背景，提升文字可读性 |
| 液态流动 | 0–1.5 | 0.9 | 折射、色散、焦散的流动强度；0 = 按需渲染 |
| 文字颜色 | 自动 / 深色 / 浅色 | 自动 | 自动模式按背景亮度决定黑白 |
| 颜色模式 | 五种 | 跟随主题 | 见下文 |
| 自定义颜色 | `#rrggbb` | `#8ab4ff` | 自定义模式下的玻璃基色 |
| 按壁纸自动深浅 | 开 / 关 | 开 | 自动 / 智能模式下按亮度切换明暗 |

> `玻璃着色` 与 `霜面浓度` 是两个独立旋钮：前者只调色温，后者只加厚度。把 `霜面浓度` 拉到 0 会得到接近裸玻璃的通透感，而不会把画面洗成一张白纸。

### 自适应文字

- `measureInk()` 把壁纸缩到 24×24，分别测量整图平均亮度 `lum`、聊天文字所在列的平均亮度 `content`、以及全图标准差 `busy`。
- 列采样位置会读取真实侧边栏宽度（`[data-sidebar-scrollport]`），所以侧边栏折叠、图标栏、展开三种状态都不会采错像素。
- `decideInk()` 先把“壁纸亮度 × (1 − α) + 霜面色 × α”按 sRGB 合成，再比较黑字 / 白字候选的 WCAG 对比度，**目标 7:1**。
- 如果当前霜面不够，自动值只会**增加**厚度去够到对比度；用户的滑条是下限，不会被自动逻辑调低。
- 最后的 token 层还会以 **4.5:1** 再验证一次实际会画出来的霜面 + 壁纸组合；不达标就继续加厚，或者换一种墨色。
- **手动选择永远优先**：你选深色文字就是深色文字，插件不会偷偷改掉。
- 采样值按 0.02 量化，只有可能改变决策的样本才会进入 token 层；token 变化还会用签名比较，避免每次壁纸刷新都重建整张调色板、导致整个 transcript 闪烁。
- 光标取墨色的**反色**：深色字配白光标，浅色字配黑光标。CSS 只暴露 `caret-color`，这是最稳妥的实现。

### 五种颜色模式

| 模式 | 行为 |
| --- | --- |
| **跟随主题** | 玻璃底色跟随 DSH 的浅色 / 深色主题 |
| **浅色** | 强制浅色玻璃，文字同步取反 |
| **深色** | 强制深色玻璃，文字同步取反 |
| **自定义颜色** | 用一个 `#rrggbb` 基色混出四层表面色，透明度曲线不变 |
| **智能取色** | 从当前壁纸取主色：图片用 `createImageBitmap` 采样，视频 seek 到约 30% 抓一帧，场景壁纸采样实时捕获图；网页壁纸跑在 opaque-origin 沙箱里，无法逐像素读取，自动墨色改用它的预览图 |

- 自动 / 智能模式下，亮度 ≥ 0.54 切浅色，≤ 0.46 切深色；中间的迟滞带避免壁纸在阈值附近时整个界面反复闪。
- 切换模式有 **240 ms** 数值插值（`tint / veil / dim / base`），拖动任意滑杆会立刻取消动画、落到手动值。
- **每个模块、每种模式各存一份**：`moduleValues[module].modeValues[mode]`，切来切去谁也不覆盖谁。
- 智能取色不锁定：采样跟着壁纸走，“重新取色”只是重算一次。

### 文字之外：输入框、代码块与弹层

玻璃主题只改 DSH 暴露的 token，不接管 DSH 的 React 树。重点是让所有“会承载文字的表面”跟墨色保持一致：

- 输入框（composer）的底色跟着最终墨色走：浅色墨给深色玻璃框，深色墨给浅色玻璃框，避免“白字配白框”。
- 代码块、内联代码、菜单、卡片、提示气泡、滚动条各自有配对的不透明底板，不会出现浅色底板配白字。
- 菜单与弹层的 `backdrop-filter` 由主题层补齐，模态框后面的壁纸不会被磨得过于锐利。

## 壁纸中枢：对着 Wallpaper Engine 做的

壁纸引擎标签从上到下是一条流水线：**状态 → 玻璃开关 → 库 → 属性 → 本地文件 → 预设**。

### 库扫描

宿主会：

1. 从注册表 `HKCU\Software\Valve\Steam` 读 `SteamPath`，再合并各个 Steam 库根目录下 `steamapps/libraryfolders.vdf` 的 `path` 列表。
2. 扫描 `<root>\steamapps\workshop\content\431960\<id>\project.json`，提取标题、类型、主文件、预览图和标签。
3. 读取 WE 安装目录下 `config.json` 的 `selectedwallpapers`，取其中第一个可用的监视器文件，标记“当前壁纸”。
4. 用 `tasklist` 检查 `wallpaper64.exe` / `wallpaper32.exe` 是否运行。
5. 对重复的 workshop id 和重复的库路径去重，按标题排序。

界面上得到的是缩略图网格 + 搜索框 + 类型筛选（全部 / 视频 / 场景 / 网页）。视频项目可以直接成为玻璃背景；场景和网页项目会走不同的处理路径。

### 三种项目怎么处理

| 类型 | 处理方式 |
| --- | --- |
| **视频** | 直接读 `project.json` 指向的媒体文件，通过 HTTP Range 流式送进玻璃，不经过 WE 重播 |
| **网页** | 宿主只镜像一个 workshop 文件夹，客户端在 `sandbox="allow-scripts allow-pointer-lock"`、**不带 `allow-same-origin`** 的 iframe 里本地渲染，并注入 WE 的音频 / 属性运行时 API |
| **场景** | 插件内置的 WebWallGL 精简引擎直接解析 `scene.pkg`（或散装场景目录）并实时渲染，画布作为玻璃的活纹理；不支持的图层会跳过并在界面/控制台提示，只有整个场景加载失败才回退到实时桌面 |
| **其他 / 应用** | 有预览图时说明“只能以预览图形式显示”，没有则提示无法应用 |

> 场景由内置 WebWallGL 引擎在 WebGL2 中实时渲染：宿主按包内条目流式读取 `scene.pkg`，客户端解码 TEX/DXT/LZ4/JPEG、翻译 WE 的 HLSL 风格着色器，并把画布送进玻璃的活纹理路径。它是**精简子集**，不是上游 WebWallGL 的完整实现：支持常见图像层、文本、粒子、常用材质与效果链；puppet/骨骼模型、完整 SceneScript 生命周期和全部效果语义不保证。场景脚本在页面环境里运行、不是安全沙箱，可在场景详情里关闭；不支持的图层/着色器会跳过并给出提示，只有整个场景加载失败才回退到实时桌面，不会留下一块空白玻璃。

> 网页壁纸的沙箱是 opaque origin：它不能碰本页 DOM、Cookie、localStorage、磁盘，也不能把页面导航走；它能看到的所有资源都来自宿主对一个 workshop 文件夹的只读镜像。宿主还会给它一个内存版 `localStorage` 垫片，并把页面内的报错转发回来，方便诊断。

### 属性面板

和 WE 右侧属性栏一一对应，改完立刻作用到当前壁纸：

| 项 | 取值 | 作用 |
| --- | --- | --- |
| 对齐方式 | 覆盖 / 包含 / 拉伸 / 逐像素 | 壁纸铺满屏幕的方式；逐像素只放大不插值，适合像素画 |
| 位置 X / Y | 0–100 | 任意对齐方式下都能平移，50/50 为居中 |
| 翻转 X / Y | 开 / 关 | 水平、垂直镜像 |
| 播放速度 | 0.25–2.00× | 视频壁纸与动态图的播放倍率 |
| 音量 | 0–1 | 壁纸自带音轨 |
| 静音 | 开 / 关 | 只切 `muted`，不重新加载视频，所以不会闪一下 |
| 恢复默认 | — | 一次把上面全部拉回初始值 |

对齐、位置、翻转由片元着色器里的 `uFit` / `uPan` / `uFlip` 直接算 UV，不经过 CSS，所以和玻璃模糊是同一趟采样，不额外开一条渲染链路。

### 网页壁纸自己的属性

如果网页壁纸在 `project.json` 里声明了 `general.properties`，宿主的 `/web/props` 会把它读成 schema，设置页据此渲染：

- `bool` → 开关
- `slider` → 滑条（带 min / max / step）
- `combo` → 下拉框
- `color` → 颜色选择器
- `text` → 分组说明

编辑后的值通过 `postMessage` 送进沙箱，由垫片调用页面自己的 `wallpaperPropertyListener.applyUserProperties`——和真实 Wallpaper Engine 的调用方式一致。每个壁纸的取值单独存一份，切换壁纸不会串。

### 预设

- 命名保存当前这一组壁纸参数，支持加载、删除、导出 JSON、把 JSON 粘回来导入，最多 **24 条**。
- 预设只存壁纸参数，不存壁纸本身——换机器照样能用，只要把参数带上。
- 导入时既接受 `{ "wp": { ... } }`，也接受直接一个参数对象。

### 没装 Wallpaper Engine 的样子

这是刻意的：**检测不到 WE 就换一套界面**。库网格、搜索、类型筛选、刷新全部不渲染，只留：

- 一行状态说明（未检测到 WE）
- Steam 商店入口（想装的时候点）
- 完整的属性面板（本地视频和图片同样吃对齐、位置、翻转、倍速）
- 本地文件浏览器
- 预设区

不会出现一排点了没反应的按钮。

### 本地文件

文件浏览器从盘符根目录开始，可以逐级进入目录，只列出支持的媒体格式，每个目录最多 400 个文件。选中后直接作为玻璃背景，视频与动态图同样走 Range 流式读取。

支持格式：

| 类别 | 扩展名 |
| --- | --- |
| 图片 | `png` `jpg` `jpeg` `webp` `bmp` `avif` |
| 动态图 | `gif` `apng` |
| 视频 | `mp4` `webm` `mkv` `mov` `m4v` |
| 音频（播放列表 / 分析） | `mp3` `flac` `wav` `ogg` `m4a` `aac` `opus` |

## 性能：先看档位，再开帧率

### 显卡探测

启动时静默读一次 `WEBGL_debug_renderer_info` 的 `UNMASKED_RENDERER_WEBGL`（失败则退回 `gl.RENDERER`），在**本地**分类成三档，不联网、不上报。探测用的临时 WebGL 上下文读完立刻 `WEBGL_lose_context` 释放，不会整个会话多占一个 context。

| 显卡特征 | 默认档 | 后端 | 帧率 | 动态分辨率 | 遮挡合成 |
| --- | --- | --- | --- | --- | --- |
| Intel Iris Xe / UHD / HD、AMD Radeon Graphics / Vega、Apple M、Mali、Adreno、PowerVR | 🛡 核显保命 | WebGL | 30 | ✅ | ✅ |
| 未知 / 虚拟机 / 软件渲染（SwiftShader、llvmpipe、Microsoft Basic Render） | 🛡 核显保命 | WebGL | 30 | ✅ | ✅ |
| GTX 10 / 16、RTX 20 / 30、RX 5000–7000、Arc A | ⚖ 独显均衡 | WebGL | 60 | ✅ | ✅ |
| RTX 40 / 50、RTX A、RX 9000、Arc B | 🔥 火神狂暴 | WebGPU（回落 WebGL） | 144 | ❌ | ✅ |

- 手动可选帧率：**24 / 30 / 40 / 48 / 60 / 90 / 120 / 144 / 无限制**。
- 手动帧率超过本机安全档，或核显开到 40 FPS 以上，面板会显示 ⚠。
- 智能预设**只写性能参数**（后端、帧率、动态分辨率、遮挡合成），不碰你的壁纸和观感，切档不会把调好的玻璃改掉。
- 高端档还会向浏览器请求 `high-performance` GPU；其他档提示 `low-power`，让笔记本尽量留在核显。

> [!WARNING]
> 实测反面教材：i7-12700H + Iris Xe + 10 GB LPDDR5，解除帧率限制并关掉动态分辨率，连续 10 分钟后 GPU 96 °C，蓝屏。核显没有独立显存，超过 40 FPS 的每一帧只是在发热。

### 五层保护

| 层 | 机制 |
| --- | --- |
| **1. 生命周期熔断** | 窗口隐藏 / 失焦 → 立刻停 rAF；回来等 300 ms 防抖再恢复，避免 Alt+Tab 抖 GPU |
| **2. 帧率上限** | 按档位限制 30 / 60 / 144，或手动指定；`无限制` 只建议独显台式机 |
| **3. 动态分辨率** | 连续 10 个慢帧 → `1.0 → 0.8 → 0.65 → 0.5` 逐级降；连续 300 个流畅帧再升回。画面因屏幕空间映射不会跳位。默认从 0.8 起步；目标帧率 ≤ 40 时，0.8 就是上限 |
| **4. 按需渲染（WebGL）** | 液态流动 ≤ 0.02 时，1.5 秒后完全挂起；移动 / 点击 / 滚轮 / 拖动会立即唤醒。WebGPU 后端目前尚未接入这一层 |
| **5. 逃生舱** | `webglcontextlost` → 冻结 GPU，切**静态半透明遮罩**（主题色薄纱，不黑屏）+ 提示条；10 分钟内第二次 → 自动关闭插件，可在提示条或侧边栏重试 |

另外还有一条**证据式回滚**：如果你手动把帧率设到超出安全档，运行中连续 5 秒超预算（`max(30, 1000 / fps × 1.4)`），插件会自动回落到本机安全档，并在面板上提示。

### 实测基线

| 基线（i7-12700H / Iris Xe / 2520×1680@150%） | 数值 |
| --- | --- |
| 单帧渲染 1680×1119（scale 1.0） | 16.9 ms |
| 单帧渲染 1344×895（scale 0.8，默认） | ≈10–11 ms |
| 插件显存增量 | 20–25 MB |
| 捕获一帧（WGC 读回 + 合成 + JPEG） | ≈32 ms 均值（8 fps 上限） |
| 桌面静止时 | 零编码、零重绘 |

数值是这台机器的实测，不同显卡 / DPI 会不同；面板里的 `ms`、`gap`、`渲染分辨率`、`累计帧` 可以实时对照。

## 抓屏引擎：常驻、合成、只发布变化

### 常驻助手

`bin/lg-capture.exe`（源码 `tools/capture/lg-capture.cpp`）以 `--serve` 模式常驻，通过 stdin 收换行分隔的命令：

- `probe`：枚举窗口几何，返回一个轻量指纹；不触发任何窗口渲染。
- `<0|1> <out.jpg>`：抓一帧；`1` 表示同时合成 DSH 下方的应用窗口。
- `stream <fps> <behind> <force> <stage>`：启动后台捕获循环。
- `fps <1-30>`：原地调整捕获帧率，不重建 WGC 会话，所以不会闪边框。
- `stop`：停止捕获循环。

助手不直接跑打包里的 exe：宿主会按“大小 + mtime”把它复制成 `%TEMP%\dsh-liquid-glass\lg-capture-<size>-<mtime>.exe` 再启动。这样重编 `bin/lg-capture.exe` 不会被运行中的进程锁住，也不用先停插件。

### 遮挡合成

1. 以屏幕尺寸建画布，用 `Windows.Graphics.Capture` 抓 `Progman` 作为底图（包含桌面图标）。
2. 按 z-order **从最底层往上**，找出位于 DSH 下方、可见、与 DSH 窗口有重叠的普通应用窗口。
3. 跳过 `Progman / WorkerW / Shell_TrayWnd / ApplicationFrameWindow / IME` 等外壳类，跳过同进程 / 同标题的自家窗口，跳过面积过小的窗口。
4. 对每个窗口用 WGC 捕获，按屏幕坐标贴回；圆角与透明区按预乘 alpha 合成，不贴黑边。
5. 整幅缩到长边 **1600 px**，JPEG **q82**，先写 `wallpaper.stage.jpg`，成功后 `rename()` 覆盖 `wallpaper.jpg`。

结果就是：窗口后面若压着浏览器、编辑器或播放器，玻璃里透出的就是那个应用的**实际像素**；如果只有壁纸，就是壁纸本身。宿主不会因为“有应用在后面”而暂停玻璃——它继续流动、继续渲染。

> 无边框捕获：助手会 QI `IGraphicsCaptureSession3` 并 `put_IsBorderRequired(false)`，关掉系统黄色的“正在捕获”边框。需要 Windows 11 / 10 20348+；更老的系统会恢复黄色边框，但功能照常。

### 只发布变化

- **探测**：宿主每 1.1 秒用 `probe` 比较窗口几何指纹；桌面没变就继续供应上一帧，不重新截图、不重新编码。
- **流式**：助手每个 tick 从帧池里排掉排队帧、合成、算 **16×16 亮度指纹**；只有画面真的变化时才编码 JPEG 并推一行 `{"event":"frame",...}`。
- **发布**：宿主收到帧后做重命名，带 6 次重试（Windows 可能拒绝替换正被读取的文件），最后才退回 `copyFile`。
- **客户端轮询**：空闲 1.1 秒一次；宿主报告 `streaming` 后切到 **0.22 秒**一次，并且只在 `digest` 变化时才重新上传纹理。
- **延迟**：窗口在 DSH 下面动一下 → 玻璃里跟上约 **0.25–0.4 秒**；桌面完全静止时引擎不编码、页面也不重绘。

### 回退链与冷却

```
常驻助手 --serve
  ↓ 启动失败 / 超时 / 连续错误
一次性 lg-capture.exe
  ↓ 仍失败
PowerShell 合成脚本（较慢，但总在）
```

- 流式引擎连续 12 帧合成失败或连续 5 次编码失败，会向 stdout 推 `{"event":"error"}`；宿主立即降回按需捕获。
- 流失败后进入指数冷却：**30 s → 60 s → 2 min → 4 min → 8 min → 10 min**。冷却期内的 `/state` 直接走按需捕获，不会每隔 220 ms 重开一次 WGC 会话。
- 看门狗每 1.1 秒用 `probe` 检查“声称在流式”的助手；连续 3 次不应答就停流并回退。
- 宿主还会根据页面自报的 `perf:` 调捕获帧率：窗口暂停 2 fps、掉帧到目标 60% 以下 4 fps、正常 8 fps。调整只改 `std::atomic<int> fps`，会话保持存活。

### 为什么不用 `desktopCapturer` / `PrintWindow`

- `desktopCapturer` 抓的是“屏幕”或“某个窗口”的**可见内容**：屏幕源会把 DSH 自己拍进去，窗口源拿不到被它遮住的部分，而且返回的是缩略图尺寸。
- `PrintWindow(Progman, PW_RENDERFULLCONTENT)` 在 Windows 11 上会偶发只交回图标层、壁纸层是黑的；实测同一命令行连测 10 次全黑、再 12 次全亮，这正是旧版“壁纸不定时闪黑”的来源。
- `Windows.Graphics.Capture` 直接读 DWM 的窗口表面，对被完全遮挡的窗口也能拿到内容；实测连续 40 次无黑帧。

## 声音与律动

### 本地播放列表

- 用 `<audio>` 元素按顺序循环播放；源走 `/liquid-glass/media`，支持 Range，不整段读入。
- 支持 `mp3 / flac / wav / ogg / m4a / aac / opus`。
- UI 倍速 **1.00–2.00×**，音量 0–1。
- 播放器元素活在 React 之外，所以关掉设置页音乐不会停。
- 如果浏览器拦截自动播放，面板提示“点试听开始播放”；点一下即可恢复。

### 系统音频

声音分组里的“系统音频”用 `getDisplayMedia` 捕获本机正在播放的声音：

- 只取音频轨道，视频轨道立即停止。
- 信号只进 `AnalyserNode`，**不接扬声器、不二次播放、不上传**。
- 用户取消授权会显示“已取消系统音频授权”。

### 网页壁纸的音频运行时

网页壁纸调用 `wallpaperRegisterAudioListener` 时，插件会启动真正的系统音频分析链：

1. 宿主启动 `bin/lg-audio.exe`，通过 **WASAPI loopback** 采集系统混音，做 FFT 后按行输出 **128 个频段值**。
2. 宿主用 **SSE `/liquid-glass/audio/stream`** 推给页面；只有助手沉默时才发心跳。
3. 页面把 bins 通过 `postMessage` 送进沙箱 iframe，垫片再喂给壁纸注册的回调。
4. 如果新版 SSE 路由不可用，会退回 **16 ms 轮询** `/audio/spectrum`；如果 `lg-audio.exe` 根本不存在，再退回 Chromium 的 `getDisplayMedia`。

### 律动

`audioBeat()` 用 `RMS × 2.1 + 低频能量 × 0.95` 做快攻慢放包络，返回 0–1 的 `uBeat`，同时写进 WebGL 与 WebGPU 的片元着色器。扭曲、涟漪、焦散、扫光都会乘以 `(1 + uBeat × 系数)`，所以低音落下时液面起伏、高光呼吸。

## 设置页地图

| 标签 | 内容 |
| --- | --- |
| **液态玻璃背景** | 外观组（同步壁纸、模糊、饱和、着色、霜面、压暗、流动）+ 五种颜色模式 + 渲染与状态（显卡、智能预设、后端、帧率、动态分辨率、遮挡合成、文字颜色）+ 实时指标（模式、FPS、分辨率、累计帧、ms、gap、版本） |
| **壁纸引擎** | 状态行、玻璃开关、玻璃外观折叠区、搜索 / 类型筛选 / 刷新、WE 库网格、属性面板、网页壁纸自有属性、本地文件、预设、声音面板 |
| **elysia395 兼容** | 检测结果、插件名、profile 路径、重启提示；接管与迁移仍在完善 |
| **灵动岛** | 独立开关；材质（自动 / 液态 / 磨砂，透明度、模糊、饱和、亮度、高光、颗粒六参数）；布局（位置居中 / 左 / 右、尺寸 0.85–1.25、动画完整 / 减弱 / 关闭）；专注计时（启用、被动停留阈值、自动再来、严格模式）；宿主连接状态与面板入口 |
| **插件管理** | 版本、GitHub / npm 直达、诊断日志导出与复制、三渠道更新检查、壁纸状态与刷新、恢复默认 |

- 左侧边栏的“主题引擎”走 DSH 原生的 `sidebar.panellist` → `main` 槽机制，点它切换右侧主工作区，不向内联侧边栏塞表单。
- 设置页文案跟随 DSH 的 locale 服务，中英文键完整覆盖。
- 刷新后 `activePanelId` 不持久化，会自动回到会话页。

## 出问题时：导出诊断日志

**主题引擎 → 插件管理 → 诊断日志 → 导出日志**。

- 面板把页面快照 **POST** 给 `/liquid-glass/log/export`（不是 GET，避免一个普通链接就能写文件）。
- 宿主把一切它知道的信息合并，写一份 `dsh-theme-engine-log-<日期>-<时间>.txt` 到 **下载** 目录；没有下载目录就退到用户主目录，再退到临时目录。
- 面板直接显示完整路径，旁边有 **复制日志**，可以整份粘进聊天框。
- 如果宿主路由不存在（旧版本 / 权限问题），客户端会退化为只含页面快照的 `dsh-theme-engine-client.txt` 下载。

文件里包含：

| 区块 | 内容 |
| --- | --- |
| 版本 | 插件版本、客户端 build、Node / Electron 版本、进程类型 |
| 机器 | 系统、架构、CPU、线程数、内存、Electron / Chrome 版本 |
| 路径 | 插件包根目录、`execPath`、`argv0`、`cwd`、DSH 相关环境变量 |
| 抓屏 | 引擎、流状态、帧率、帧数、耗时、亮度、遮挡应用列表、助手存活 / 回退原因、冷却时间 |
| Wallpaper Engine | 是否安装、安装根、是否运行、库条目数、当前壁纸、说明 |
| elysia | 是否检测到、来源（manifest / node_modules）、profile |
| 音频 | loopback 安装状态、频谱是否运行、帧数、bins、错误 |
| 客户端报告 | `ready` / `hw:` / `perf:` / `overlay:` / `bench:` |
| 页面快照 | 视口、DPR、可见性、画布尺寸与透明度、关键透明 token、模块开关、完整设置 JSON、localStorage 原文 |

> [!WARNING]
> 日志含本机用户名、安装路径和环境变量。发出去之前可以自己先看一眼。

## 本地 HTTP 接口

所有路由挂在 DSH 的 webServer 上，前缀 `/liquid-glass`。它们是为客户端和管理页服务的，也可以用来写自己的诊断脚本。

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/state` | 当前壁纸状态、摘要、抓屏统计、`appsBehind`、流状态、elysia 检测 |
| GET | `/wallpaper` | 壁纸字节；图片整文件，视频 / 动态图走 Range |
| GET | `/gate` | z-order 门卫诊断（保留） |
| GET | `/log?msg=` | 客户端把 `ready:` / `hw:` / `perf:` / `overlay:` 写进宿主诊断 |
| POST | `/log/export` | 生成并写入诊断日志（请求体上限 4 MB） |
| GET | `/update?force=1` | 查询 npm / git / GitHub 三个更新渠道 |
| GET | `/we?force=1` | Wallpaper Engine 库、安装、运行、当前壁纸快照 |
| GET | `/we/preview?id=` | 某个项目的预览图 / 预览视频 |
| GET | `/fs?path=` | 文件浏览器：盘符、目录、媒体文件 |
| GET | `/media?path=` | 本地媒体文件；视频 / 音频走 Range |
| GET | `/web/open?dir=` | 打开一个 workshop 文件夹作为网页壁纸根 |
| GET | `/web/props?dir=` | 读网页壁纸 `project.json` 的属性 schema |
| GET | `/web/*` | 只读镜像已打开文件夹内的文件 |
| GET | `/web-logs` | 沙箱页面回传的日志 |
| GET | `/audio/loopback` | 尝试安装 Electron display-media loopback 处理器 |
| GET | `/audio` | loopback 与宿主进程信息 |
| GET | `/audio/spectrum` | 启动（如未运行）并返回 128 bins 快照 |
| GET | `/audio/stream` | SSE 推送频谱帧 |
| GET | `/audio/stop` | 停止 `lg-audio.exe` |
| GET | `/island/state?wait=1&since=` | 灵动岛状态快照；`wait=1` 时挂起最多 10 s，有变更立即返回 |
| GET | `/island/health?trace=1` | 元监控：心跳延迟、待审批 / 提问数、降级原因；`trace=1` 附带最近归约轨迹 |
| GET | `/island/capabilities` | 原生子能力清单与已加载插件的健康度投影 |
| GET / POST / DELETE | `/island/config` | 读取 / 合并 / 重置 `~/.dsh/dsh-island-config.json`；写入需 `x-island-token` |
| POST | `/island/jump` | 请求把某个会话调到前台；写入需 `x-island-token` |
| POST | `/island/jump/ack` | 呈现端确认已消费跳转请求 |

> [!CAUTION]
> 壁纸接口监听本机地址，但**没有额外鉴权**。同一台机器上能访问该端口的人也能取到壁纸、文件浏览结果或音频频谱。只在可信环境启用；不要把 DSH 的 webServer 暴露到局域网。

## 设置存储与恢复

- 主键：`localStorage["dsh-liquid-glass.settings.v3"]`。
- 旧版键：`dsh-liquid-glass.settings.v2`，只在新版本从未写入 v3 时作为迁移来源。
- 结构：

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
├─ wpPresets              // 最多 24 条
├─ wpProps                // 每个网页壁纸自己的属性
├─ audio                  // enabled / list / rate / volume / reactive
├─ island                 // 灵动岛总开关
├─ islandMaterial         // mode(auto|liquid|frost) / opacity / blur / saturation / brightness / highlight / grain
├─ islandLayout           // position(center|left|right) / size(0.85-1.25) / animation(full|reduced|off)
└─ islandFocus            // enabled / idleMinutes / autoRepeatMinutes / strict
```

- 顶层字段始终是“当前模块 + 当前颜色模式”的渲染真相；切换模块或模式时先把顶层回写旧桶，再把目标桶装载回顶层。
- 老配置升级时会用当前顶层值填满所有模块和模式桶，升级后视觉零变化。
- “恢复默认”会把整份设置重置为 `DEFAULT_SETTINGS`；它不会删除你的壁纸文件，也不会调用 WE。

## 已知边界

- 只映射**主显示器**；副屏不拼接。
- 被遮挡的 UWP / DRM / 最小化窗口可能是空表面：跳过不贴黑，但 `apps` 里仍会列出。
- 无边框捕获要 Windows 11 / 10 20348+；更老系统上系统黄框会回来，背景照常刷新。
- 窗口最小化时 Chromium 会停渲染循环，这是浏览器行为，也顺带省电。
- 场景壁纸由内置 WebWallGL 精简引擎直接解码渲染，不依赖 WE 本体；模型/骨骼、完整 SceneScript 语义、相机路径/透视投影、Bloom/HDR 与部分私有效果不支持。不支持的图层会跳过并在界面提示，只有加载失败才回退到实时桌面。网页壁纸仍由本地沙箱 iframe 渲染。
- 场景脚本默认开启但只应在信任的场景里使用：它在页面 realm 里执行，不是安全边界。可在场景详情里关闭。
- 倍速 / 音量只作用于 `<video>` 类壁纸与动态图；场景没有音频播放通道，只消费宿主 128 段回环频谱驱动着色器。
- 非 Windows 平台没有遮挡合成，只能同步静态壁纸文件；官方包在 `package.json` 里标记为 `win32`。
- elysia395 分支目前是占位：检测到就出现，接管与迁移还在做。
- 灵动岛目前是 **Web 呈现端**：macOS 菜单栏、Windows 置顶浮层与手机端仍可复用同一套宿主状态接口，但尚未提供原生命令。
- 审批与提问的裁决沿 DSH 主窗口的挂起对象回写，灵动岛不会注册第二个 waterfall；主窗口与灵动岛始终看到同一份待处理状态。
- 灵动岛控制台的峰 / 谷标记按 DeepSeek 定价判定：北京时间**周六、周日全天谷时**；工作日使用 `pricing.peakWindows` 自定义窗口，未配置时默认官方窗口（00:30–08:30 谷时、其余峰时）。周末规则优先于自定义窗口。
- 系统探针只稳定提供 CPU、内存、负载与进程占用；GPU 使用率与温度需要平台专用接口，当前显示为不可用。费用估算默认关闭，只有配置了 `pricing` 才输出金额。
- WebGPU 后端尚未接入 `flow = 0` 的按需挂起；对省电敏感的机器建议使用 WebGL。
- 合成结果只在画面变化时更新；桌面完全静止时引擎不编码，客户端仍会低频比对 `digest`。
- 面板内部若有硬编码的不透明色，仍可能挡住背景；这需要 DSH 把该处改成主题 token。
- 壁纸接口未做鉴权，见[本地 HTTP 接口](#本地-http-接口)的安全提示。

## 开发与构建

### 命令

```powershell
npm run build:client   # client/src/*.js → client/client.js（零第三方依赖）
npm run build:capture  # tools/capture/lg-capture.cpp → bin/lg-capture.exe
npm run build:audio    # tools/audio/lg-audio.cpp → bin/lg-audio.exe
npm test               # node:test：版本解析、流冷却、MIME
npm run check          # 校验 client/client.js 与源码同步
npm pack --dry-run     # 检查发布包内容
```

- 原生助手需要 C++ 编译器。脚本会依次找 MSYS2 UCRT64 的 `clang++`、PATH 上的 `clang++` / `g++`；也可以用 `LG_CLANG` 显式指定。
- 编译参数带 `-static -static-libgcc -static-libstdc++`，保证没有 MSYS2 的机器也能直接跑，避免回退到慢速 PowerShell 合成。
- `npm run build` 等价于 `npm run build:client`。

### 目录

| 路径 | 作用 |
| --- | --- |
| `index.js` | 宿主入口：`/liquid-glass/*` 路由、抓屏调度、状态缓存、流看门狗、更新检查 |
| `host/helper.js` | 常驻捕获助手：spawn、行协议、探针、流发布、暗帧闸门、统计 |
| `host/wallpaper.js` | 壁纸探测、WE 识别、MIME、Range 文件流 |
| `host/wallpaper-engine.js` | Steam / WE 库扫描、当前壁纸、预览、文件浏览器、elysia 检测 |
| `host/web-frame.js` | 网页壁纸只读镜像、沙箱垫片、日志环形缓冲 |
| `host/audio.js` | Electron loopback 安装、`lg-audio.exe` 启停、128 bins SSE |
| `host/diagnostics.js` | 诊断日志格式化与落盘 |
| `host/update-check.js` | npm / git / GitHub 三渠道版本检查 |
| `host/paths.js` | 缓存目录、TTL、各脚本与助手路径 |
| `host/scripts.js` | PowerShell 兜底脚本（抓屏、探测、合成、门卫、macOS 壁纸） |
| `host/run.js` | `run` / `runPowerShellFile` 进程帮助函数 |
| `client/src/` | 前端源码，按 `prologue` + `01` → `14` + `epilogue` 顺序拼接 |
| `client/client.js` | 构建产物；DSH 通过 `exports["./client"]` 加载 |
| `tools/capture/lg-capture.cpp` | 原生捕获 / 合成助手（WGC + GDI+） |
| `tools/audio/lg-audio.cpp` | 原生系统音频 / FFT 助手（WASAPI） |
| `bin/*.exe` | 预编译助手，随插件分发 |
| `docs/DETAIL.md` | 更深的合成原理、屏幕空间映射、着色器参数、模块数据形状 |
| `tests/` | `node:test` 回归测试 |
| `.github/workflows/ci.yml` | Windows CI：测试、bundle 同步、语法检查、干净 PATH 下运行助手 |

### 版本号

版本按 `v.<年>.<月>.<日>.<时><分><秒>`（西安授时，UTC+8）递增，写进 UI、文档与 GitHub Release。`package.json` 的 `version` 必须是合法 semver，所以使用同日日期加时间作为预发布号，例如 `26.12.5-185500`；展示时再加 `v.` 前缀和点号。

### CI

Windows runner 上执行：

1. `npm test`
2. `npm run check`（客户端产物与源码同步）
3. `node --check` 检查 `index.js`、`host/*.js`、`scripts/*.mjs`
4. 在最小 PATH 下运行 `bin/lg-capture.exe version`，确认静态链接的助手不依赖 MSYS2
5. `npm pack --dry-run` 检查发布清单

## 常见问题

<details>
<summary><b>装好了，但侧边栏没有“主题引擎”</b></summary>

- 确认安装后**刷新过页面**；`sidebar.panellist` 的注册需要页面重新加载。
- 确认包里的 `cordis.patch.yml` 被安装器应用；源码安装时目标路径必须是包含 `package.json` 的目录。
- 打开 DSH 的插件管理，确认 `dsh-theme-engine` 已在 bundle 列表里。
- 如果只有宿主没起来，`/liquid-glass/state` 会 404；重启 DSH，让 `index.js` 的新路由挂上。

</details>

<details>
<summary><b>玻璃是黑的 / 完全看不到壁纸</b></summary>

- 先确认总开关和“同步桌面壁纸”都开着。
- 看“背景来源”：真实桌面需要抓屏权限；壁纸本体模式对视频 / 静态文件不截图（WE 场景壁纸除外）。
- 打开诊断日志，检查 `capture.engine`、`capture.error`、`captureFallback`。如果显示 `powershell`，说明 `bin/lg-capture.exe` 没跑起来。
- 如果 `webglcontextlost` 连续出现两次，插件会主动关闭自己；提示条或侧边栏可以重试。
- 远程桌面 / 虚拟机可能没有可用的 WebGL；此时会进入静态半透明遮罩，而不是黑屏。

</details>

<details>
<summary><b>壁纸看起来有一层雾 / 发白</b></summary>

- 降低“霜面浓度”，它才是控制厚度的旋钮；“玻璃着色”只调色温。
- 壁纸引擎标签里如果关了“启用液态玻璃”，玻璃会退回中性参数（饱和 1、模糊 0、流动 0），看起来会更“生”。
- 检查是否同时开了其他会盖住背景的插件或 DSH 内置遮罩。
- 深色 / 浅色模式下分别保存了一份参数，切模式时看到的可能不是同一组值。

</details>

<details>
<summary><b>视频壁纸循环时黑一下</b></summary>

- 这是解码器回到 0:00 时的近黑帧。插件在三处拦它：引擎按住暗帧、宿主拒收突然变暗的合成帧、客户端用“上一张已接受帧”比较。
- 如果仍然出现，导出日志，重点看 `capture.lum`、`capture.refused`、`blackframe:`。
- 暗色壁纸本身不会被误杀：规则只在“上一帧亮、这一帧突然暗”时触发，最多连拒 2 帧。

</details>

<details>
<summary><b>没有声音 / 律动不动</b></summary>

- 本地播放列表：确认“播放本地音频”打开，点一次“试听”解除浏览器自动播放限制。
- 系统音频：需要浏览器授权共享；取消授权会显示“已取消系统音频授权”。
- 网页壁纸的音频需要 `bin/lg-audio.exe`；缺失时会退回 `getDisplayMedia`。看诊断日志里的 `audio.spectrum`。
- 确认“音频律动”开关是开的；它只影响 shader 的 `uBeat`，不影响播放本身。

</details>

<details>
<summary><b>Wallpaper Engine 显示未检测到</b></summary>

- 确认 WE 是通过 Steam 安装的，且 `steamapps/workshop/content/431960` 存在。
- 插件会读注册表 `HKCU\Software\Valve\Steam\SteamPath` 和 `libraryfolders.vdf`；如果 Steam 库在移动硬盘上，确认盘符可访问。
- 没装 WE 也能用：本地文件、属性面板和预设都在，只是没有库网格。

</details>

<details>
<summary><b>核显发热 / 掉帧</b></summary>

- 智能预设选“核显保命档”，帧率 30，打开动态分辨率。
- 把“背景模糊”和“液态流动”降低，或者把流动设为 0 使用按需渲染。
- 关闭“合成被遮挡的窗口”可以省掉每次抓取的窗口合成开销。
- 不要把核显帧率开到 40 以上：没有独显的机器，多出来的帧主要是热量。

</details>

## 生态与许可

- **Wallpaper Engine**（Steam AppID `431960`）：库扫描、项目类型判断、属性语义都照它来；视频流式读取，网页本地沙箱渲染，场景由内置 WebWallGL 精简引擎渲染。
- **[elysia395/dsh-wallpaper-engine](https://github.com/elysia395/dsh-wallpaper-engine)**：第三种背景模块的兼容目标。装了两个可以共存，但同一时间只有一个在供背景。
- **DeepSeek Harness**：宿主插件机制、`webServer`、`theme.overrideTokens()`、`sidebar.panellist` / `main` 槽、locale 服务。

发现 bug 请带上宿主 / 插件版本、系统、显卡、复现步骤和**脱敏后的诊断日志**，在 [Issues](https://github.com/ShuoweiFu/DSH-Theme-Engine/issues) 提出。

## 许可

[Apache License 2.0](LICENSE) © DSH Theme Engine contributors

允许商用、修改、再分发，需保留版权与许可声明。原生助手使用 GCC（MinGW-w64）构建并静态链接 libstdc++ / libgcc，适用 GCC Runtime Library Exception；详见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。