# 浏览器本地版

打开网页即可探索农场。游戏规则由原 Rust 核心编译成 WebAssembly，在玩家的浏览器中运行；无需游戏服务器、登录账号或云端数据库。

十个地点的三十项内置委托、通关奖励、背包、装饰、走路碰撞和进出门操作均保留。编程小屋使用浏览器 Python，首次执行时按需下载约 13.56 MB；代码在可停止的独立 Worker 中运行。它不是官方 Benchmark 的隔离评测服务。

## 存档

- 首页底部的“新游戏”会创建独立存档，可选填名称；原有进度保留为第一份存档。
- 点击“存档”可以切换回旧档。进度、金币、布置和草稿分别保存，语言和声音设置共用。

- 进度和回放自动保存到 IndexedDB，农场位置、装饰和未提交草稿保存在本浏览器的网站数据中。
- 关页期间不累计游戏时间，不会因为过了两小时就失去存档。
- 在农场的“冒险记录”里导出存档，可在其他设备打开同一游戏后导入。导入需要确认替换当前存档的进度，其他存档不受影响，损坏文件不会覆盖原档。
- 清除网站数据会移除存档；有价值的进度请导出备份。当前完整备份上限为 32 MiB，超过时会提示，游戏本身仍保留本机记录。
- 首次联网载入并完成缓存后可以断网重新打开；编程运行环境需要至少联网加载过一次。

真人玩法在本机判定。玩家可以查看和修改自己的客户端，因此这些结果适用于单机游戏，不作为可信的线上排行榜或官方评测成绩。

## 声音

首次点击或按键后，原创小调“晨光出发”会轻声循环播放：120 BPM，连续八分音符的轻拨伴奏衬托连贯的管乐主旋律，明亮的 D 大调和声每小节流转，1 分 36 秒一轮。农场右侧和小屋地图右下角的音符按钮可以调整音乐音量，分别开关背景音乐和通关音效；设置会保存在本浏览器。进屋时音乐稍放轻，做委托时进一步降低，切到其他标签页会暂停。

音乐使用 Web Audio 实时合成，无需下载音频文件，也能离线播放。

## 构建与发布

需要 Node.js 22、Rust stable 和 `wasm32-unknown-unknown` target：

```sh
npm ci
rustup target add wasm32-unknown-unknown
npm run build:browser
npm run preview:browser
```

发布 `dist/` 中的静态文件即可。它不包含本机 SQLite、账号凭据或玩家存档；不要上传开发机 `data/`。可放在 GitHub Pages 等静态托管服务上，无需运行 Rust 服务端。构建支持站点子路径，并自动生成离线缓存。

本仓库的 `gh-pages` 分支存放已构建的网页。在 GitHub 的 **Settings → Pages** 中选择 **Deploy from a branch**，分支选 **gh-pages**、目录选 **/(root)**。启用 Pages 需要仓库管理权限，私有仓库能否启用取决于账号或组织套餐。

若托管平台自定义 CSP，需要允许同源 Web Worker 和 WebAssembly（`script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'`）。Python 的核心资源和许可证随静态文件分发，不依赖运行时第三方 CDN。

完整源题目录、真实 ARC-AGI-3 SDK 环境和云端模型调用仍属于原服务端版本。本地版不展示这些入口；农场里的内置 ARC 委托正常保留。原有 `npm run build` / `npm run dev` 仍用于服务端版本。

## 验证

```sh
npm run test:browser-engine
npm run test:browser-save
npm run test:browser
python3 tests/unit/browser-harness.test.py
```

浏览器测试需要 Playwright Chromium，或通过 `GEB_CHROMIUM` 指定已有 Chrome。引擎检查覆盖八个非 Python 地点的二十四项委托；Python 检查覆盖执行关卡的正确/错误程序和超时；网页检查覆盖真实奖励、备份换设备恢复、断网加载与代码草稿，以及真实音频信号、声音偏好持久化和手机声音面板。
