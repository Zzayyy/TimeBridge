# 时区桥 TimeBridge

北京时间 ⇄ 美东时间的双向转换桌面应用，自动处理冬令时 / 夏令时。

## 技术栈

- Electron 45 + electron-vite 6
- Vue 3（`<script setup>`，无额外 UI 库）
- 时区换算完全走 `Intl`（IANA 时区数据库），不手写夏令时规则

## 开发

```bash
npm install
npm run dev        # 启动开发窗口（热更新）
npm run test:tz    # 校验时区/夏令时换算逻辑
npm run build      # 编译到 out/
npm run build:win  # 打包 Windows 安装包/便携版到 release/（Win10+，x64）
npm run build:win7 # 打包 Win7/8/8.1 兼容版到 release-win7/（Electron 22，ia32）
npm run icons      # 改完 build/icon.svg 后重新生成 png / ico
```

> 国内网络打包前先设镜像，否则会卡在下载 Electron / NSIS：
>
> ```powershell
> $env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
> $env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
> ```

## 兼容性

- `release/`：Electron 45，仅支持 **Windows 10/11 x64**。
- `release-win7/`：Electron 22（最后一个支持 Win7 的版本），**ia32 包在 32/64 位 Win7 上都能跑**，运行时自动回退到系统原生标题栏。
- 两者都只打包 `zh-CN` / `en-US` 语言包。

## 目录

```
src/main/index.js          Electron 主进程（无边框窗口 + 标题栏覆盖）
src/preload/index.js       contextBridge，仅暴露版本信息
src/renderer/src/App.vue   全部界面与交互
src/renderer/src/lib/timezone.mjs  时区换算核心（挂钟时间 ⇄ 绝对瞬间、DST、切换点）
build/icon.svg             图标源文件（改颜色/形状只需要改这里）
build/icons, icon.ico      由 `npm run icons` 生成的各尺寸图标
scripts/test-timezone.mjs  Node 直接跑的换算测试
scripts/build-icons.cjs    用 Electron 把 SVG 渲染成 png/ico
```

## 关键逻辑

- 北京 → 美东：把输入当作 `Asia/Shanghai` 的挂钟时间求出绝对瞬间，再用 `America/New_York` 渲染。
- 美东 → 北京：把输入当作 `America/New_York` 的挂钟时间反解瞬间；夏令时开始时会遇到“不存在的时刻”（gap），自动顺延；夏令时结束时会遇到“出现两次的时刻”（ambiguous），由用户选择第一次或第二次。
- 偏移量通过 `Intl.DateTimeFormat.formatToParts` 比对得出，因此规则随系统/ICU 更新，无需每年维护。
