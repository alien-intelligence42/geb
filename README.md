# GEB · Game for Every Benchmark

根据 [GEB v1.0 规格](GEB_v1_Game_Specification.html) 实现的 **v0.3 本地可玩版本**：Rust 权威游戏核心、浏览器 Canvas 像素 RPG、Human / Agent / Replay，以及十张区域地图、三十处原创试炼。

当前可以完成首章与十个原创区域，并导入真实 GSM8K / ARC 源任务，通过独立 Rust Worker 验证。原创任务标记 `GEB_NATIVE`，导入任务标记 `UNVERIFIED`。**这不是已完成官方 Benchmark 集成的 v1.0**：桌面/代码/浏览器隔离环境与完整官方协议仍未接入。

## 启动

需要 Node.js 22+、npm、Rust stable（本机验证版本 1.99.1，首次安装需下载依赖）。在项目根目录运行：

```sh
npm ci
npm run build
npm run dev
```

打开 **http://127.0.0.1:3000**。`npm run dev` 会先编译静态 Worker，再启动后端。首次 Rust 编译耗时较长。

前端修改时，在第二个终端运行：

```sh
npm run dev:web
```

打开 Vite 输出的地址。Vite 把 `/api` 和 WebSocket 请求代理到 `127.0.0.1:3000`；无需每次重建前端。正式本地预览由 Rust 直接提供 `apps/web/dist`。

`GEB_PORT` 可调整后端端口；`GEB_DATA_DIR` 可调整数据目录，默认 `data/`。若修改后端端口，也要相应修改 Vite 的代理。

## 真实源任务

已实现 GSM8K JSONL 与 ARC JSON 原始格式导入。下载固定版本的 5 个公开训练样例，并验证独立 Worker 的成功/失败路径：

```sh
python3 scripts/fetch-sample-data.py --verify
npm run dev
```

在「远征地图 → 源任务目录」中开始真人或模型挑战。数据放在本地 `data/`，不会提交到 Git；导入后重启服务加载。完整格式、协议差异、证据字段见 [静态任务说明](docs/STATIC_TASKS.md)。

## 怎么玩

- **开始冒险**：WASD / 方向键移动，E / 空格交互；点击 NPC 会自动走近。移动端有方向按钮和交互键。
- 与公会导师交谈，完成补给算术、镜像网格、依赖开关三个挑战，返回北侧传送门通关。
- **观看 Agent**：默认使用免费的本地规则基线。支持暂停、继续、单步和速度调整；挑战之外的检查点可由真人接管。
- **远征地图**：选择十个区域之一，开启独立运行。每个区域有独立地形与三阶段任务链；完成前置试炼才能解锁后续机关。点击任务列表可自动走近目标。开始新远征会结束当前活动运行，并保留记录。
- **继续上次远征**：刷新页面后恢复地图、挑战、进度和预算。恢复 Agent 不会自动开始模型调用。
- **运行记录**：搜索记录、查看只读回放或导出 JSON。回放支持暂停、单步和变速。
- Adventure 允许重试、离开挑战和全运行共 3 次提示；Challenge 全运行只允许 3 次提交，不能提示或重置挑战。三阶段远征需要每关一次通过；每关奖励 100 XP / 25 金币，传送门额外奖励 150 XP / 50 金币。

本地规则 Agent 使用公开 Observation / Action 接口及预设策略，是固定原创任务的演示基线，不代表通用模型的解题能力。用户操作与 Agent 操作走同一 Rust 状态机与验证器。

新建区域远征使用地图版本 `0.3.0`，地图、任务顺序和原生题目定义随会话持久化。升级前的存档保留原地图与单关流程；首章和导入源任务沿用原有布局。结果与回放记录本次运行的实际地图版本。

## 模型连接

无需模型服务即可玩游戏。可选连接支持 `/chat/completions`、JSON 输出及 `usage.prompt_tokens / completion_tokens` 的兼容服务。

参考 [.env.example](.env.example)，在运行后端的终端设置环境变量：

```sh
export GEB_MODEL_BASE_URL='https://your-provider.example/v1'
export GEB_MODEL_API_KEY='your-key'
export GEB_MODEL_ID='your-model-version'
export GEB_MODEL_INPUT_USD_PER_MILLION='2.00'
export GEB_MODEL_OUTPUT_USD_PER_MILLION='8.00'
cargo run -p geb-server
```

上面的费率是配置示例，应填写实际服务费率。程序不会自动读取 `.env`，也不在前端接收或保存模型密钥。连接器支持 HTTPS，另允许 `localhost` / `127.0.0.1` 的 HTTP 本地推理服务。

在 Agent 配置中选择服务端已配置的模型即可。每次调用发送公开观察，模型只返回动作 JSON。调用超时为 45 秒；请求开始前按保守上限预留费用。报告费用根据服务返回的 token 数和配置费率计算，不是账单凭证。连接中断或无法可靠取得用量时，保留费用预留；非法模型动作仍保存其已知 token 和费用。模型标识、费率指纹与 prompt 哈希保存在运行记录中。

取消/暂停会阻止正在返回的旧动作改变世界。已发送的模型请求可能仍由提供方执行并计费；返回后会记录费用和拒绝事件。费用限制不能撤回已经发出的外部请求。

当前 Agent 循环由浏览器驱动；关闭页面会停止发出下一次调用，服务端时间预算继续计时。没有后台任务队列或自动恢复调用。

## 项目结构

```text
apps/web/              TypeScript、Canvas 像素渲染、输入与界面
apps/server/           Axum REST / WebSocket、凭据、预算、SQLite 会话
apps/cli/              无 GUI 运行、GSM8K / ARC / Bundle 导入
apps/worker/           固定静态验证器的独立进程
crates/geb-protocol/   版本化 Observation / Action / Replay 数据结构
crates/geb-core/       碰撞、距离、任务、预算、奖励、控制权状态机
crates/geb-challenge/  Challenge 生命周期与原创验证器
crates/geb-agent/      公开观察驱动的规则基线与模型连接器
crates/geb-eval/       游戏奖励和任务结果的独立表示
crates/geb-replay/     SQLite 事务、事件存储及 SHA-256 链
crates/geb-runner/     任务目录、来源 Schema、导入器、Worker 客户端
packs/                十个 Pack 的元数据、原创练习及官方依赖声明
worlds/guild/         首章 / 源任务营地 Tile Map
worlds/regions.json   十个区域的 16 × 12 地形与站点
packs/expeditions.json 二十个后续阶段的原创任务定义
scripts/              隔离的本地 QA 服务启动脚本
tests/end-to-end/      浏览器全流程、API 和模型连接器契约测试
```

地图和人物为代码绘制的原创 Canvas 素材，无外部图片或字体依赖。十个区域目前共用公会营地地图模板，尚未制作规格中的每区域教学房、挑战房和 Boss 房。随机种子保存在运行配置中；当前原创题与地图是固定内容，不随种子生成新题。

## API

目录接口：`GET /api/v1/worlds`、`GET /api/v1/benchmarks`、`GET /api/v1/tasks`、`GET /api/v1/health`。

创建会话：

```http
POST /api/v1/sessions
Content-Type: application/json

{"actor":"human","world":"guild","mode":"adventure","seed":42,"max_actions":200}
```

返回 `run_id`、会话 `token` 和初始 `observation`。之后该会话的读写请求都需要 `Authorization: Bearer <token>`。

```http
POST /api/v1/sessions/<id>/actions
Content-Type: application/json
Authorization: Bearer <token>
Idempotency-Key: unique-action-key

{"observation_seq":0,"action":{"type":"move","params":{"dx":0,"dy":-1}}}
```

`Idempotency-Key` 重试返回原响应，复用为不同动作会被拒绝。过期观察返回 409，非法动作返回 422，预算/资源限制返回 429。已拒绝的玩家动作不会修改世界状态。

| 接口 | 用途 |
| --- | --- |
| `GET /sessions/<id>/observation` | 公开观察，无隐藏答案 |
| `POST /sessions/<id>/actions` | Human 动作，需观察序号和幂等键 |
| `POST /sessions/<id>/agent-step` | Agent 决策与执行一次动作 |
| `POST /sessions/<id>/pause`、`resume`、`cancel` | 会话控制 |
| `POST /sessions/<id>/takeover` | 检查点接管，记录 assisted |
| `GET /sessions/<id>/results` | 指标、成本、来源与证据引用 |
| `GET /sessions/<id>/replay` | 配置与顺序事件，读取时校验哈希链 |
| `GET /runs` | 本地运行目录，不含 token 或答案 |

表中路径均以 `/api/v1` 开头。WebSocket 地址为 `/api/v1/sessions/<id>/stream`；连接后 5 秒内发送 `{"token":"...","last_seq":12}`。服务端补发序号大于 `last_seq` 的帧并推送后续更新；凭据不放在 URL 中。

## 验证

```sh
cargo test --workspace
npm run build
npx playwright install chromium
npm run test:e2e
```

端到端测试会自动启动 `3100` 端口的独立游戏服务和 `3101` 端口的模型协议模拟器，使用临时 SQLite 目录，结束后清理。不会读取生产模型密钥或调用付费服务。如使用已有 Chromium，可以通过 `GEB_CHROMIUM=/absolute/path/to/chromium` 指定。

测试覆盖首章键鼠通关、390px 触控通关、Agent 自动通关、十个原创适配器的成功/失败路径、100 次确定性重置、十个区域的真人/Agent 等价通关、顺序锁定、三阶段共享预算、跨阶段存档恢复、状态原子性、预算、非法工具、会话凭据、幂等、WebSocket 重连、回放完整性、刷新恢复、模型费用熔断、非法模型输出与取消并发，以及真实 Worker 的协议校验、超时回收、导入任务通关、ARC 多网格编辑与证据脱敏。截图在忽略版本控制的 `test-results/` 中。

无界面运行首章或某一区域：

```sh
cargo run -p geb-cli
cargo run -p geb-cli -- bfcl
```

## 规格进度与剩余工作

| 规格范围 | 当前状态 |
| --- | --- |
| M1 · Playable Core | 首章可通关，碰撞/交互/奖励由 Rust 判定；已有地图、NPC 对话、挑战、背包和结果 |
| M2 · Agent Runtime | 规则基线可通关；模型连接、预算和错误计费有模拟服务测试；真实模型通关尚未验证 |
| 十个主题区域 | 十张独立地形、三十处原创试炼、顺序解锁与任务导航；真人/规则 Agent 通关与移动端验证 |
| M3 · Static / Grid | GSM8K / ARC 原始数据导入、独立 Worker、真实上游训练样例、地图挑战与证据已接通；MATH/BFCL/GAIA 有受限的规范化静态任务接口，均为 UNVERIFIED |
| M4 · 外部环境 | 尚无桌面、代码和浏览器隔离 Runner；AC-05 / AC-06 尚未达标 |
| M5 · Release Hardening | 已有本地鉴权、持久化、回放和移动端测试；云端多租户、资源队列、沙箱执行、运营治理尚未实现 |
| 可扩展性 | 现有验证类型可增加数据定义；全新任务语义仍需新增 Rust 验证器与对应 UI |

要达到原规格的 v1.0，还需要完成剩余 Pack 的数据与原生验证协议，部署并接入 OSWorld / WebArena / SWE-bench / LiveCodeBench 等隔离环境，添加真实样例测试与证据采集，并完善区域剧情及正式评测配置。

后端默认只监听 `127.0.0.1`，按单用户本地工具设计。浏览器保存的是本地会话凭据；清理站点存储后仍保留服务端历史，但该浏览器不再能读取旧会话的私有回放。数据库含验证答案与会话凭据，不作为公开下载文件提供。事件哈希链用于发现日志损坏，不等同于独立签发的官方评测证书。
