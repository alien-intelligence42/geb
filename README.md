# GEB · Game for Every Benchmark

根据 [GEB v1.0 规格](GEB_v1_Game_Specification.html) 实现的 **v0.4 本地可玩版本**：Rust 权威游戏核心、浏览器 Three.js 第一人称 3D 探索、Human / Agent / Replay，十个 Benchmark 区域（每个区域三关，按该 Benchmark 的真实交互方式与判定规则进行），以及真实 ARC-AGI-3 本地交互环境。

当前可以完成首章与十个 Benchmark 区域，并批量收录各 Benchmark 的公开源题。区域关卡分两类：GSM8K、MATH、ARC-AGI-1/2、BFCL 使用公开原题，按官方评分规则的本地移植判定，标记 `UNVERIFIED`；SWE-bench、LiveCodeBench、WebArena、OSWorld、GAIA、ARC-AGI-3 的官方环境无法随仓库分发，关卡用 GEB 原创任务在同样的交互协议和判定规则下运行，标记 `GEB_NATIVE`。**两类都不是官方成绩，这也不是已完成官方 Benchmark 集成的 v1.0**：官方 Docker 镜像、桌面虚拟机、网站集群与私有测试集仍未接入。

## 启动

需要 Node.js 22+、npm、Rust stable（本机验证版本 1.99.1，首次安装需下载依赖）。SWE-bench 与 LiveCodeBench 两个区域会运行代码，另需 Python 3.8+（`python3` 在 `PATH` 中，或用 `GEB_PYTHON` 指定）；没有 Python 时其余八个区域不受影响。在项目根目录运行：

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

## 十个 Benchmark 关卡

「远征地图」里的每个区域就是一个 Benchmark。走到站点后打开**关卡工作台**：左侧是委托人的原话（即该 Benchmark 的任务输入）、评测规则、动作空间和来源，中间是这个 Benchmark 的操作面。工作台上的每次点击、调用、运行都是一次游戏动作，走同一个 Rust 核心，计入行动预算、行动轨迹和回放；真人与 Agent 使用完全相同的动作接口。三关沿该 Benchmark 自己的难度分级递进，通过后结算卡片用它自己的指标报告结果（例如 `FAIL_TO_PASS 2/2 · PASS_TO_PASS 15/15`）。

| 区域 | 关卡怎么玩 | 判定 | 内容 |
| --- | --- | --- | --- |
| GSM8K | 读应用题，在账页上分步计算（对应数据集的 `<<算式=结果>>` 标注），提交最终数字 | 上游 `#### ` 数字抽取后逐字符比较 | 公开 test 原题 |
| MATH | 读 LaTeX 题面，提交 LaTeX 答案（带预览） | hendrycks/math `is_equiv` 字符串归一化；不是符号等价 | 公开原题，Level 1 / 3 / 5 |
| ARC-AGI-1 / 2 | 看示例对，画出测试输出，可改尺寸 | 逐格精确匹配，每个测试输入两次尝试 | 公开训练 / 评估任务 |
| ARC-AGI-3 | 只有画面和 ACTION1–4、RESET，没有任何说明，规则与目标靠试探 | 环境自己报告 WIN / GAME_OVER，无提交 | GEB 原创环境；官方环境见下文主线 |
| BFCL | 读用户请求与函数文档，组装函数调用 | 排行榜 AST 检查器的移植（函数名、必填、类型、可接受取值、并行不分先后） | v4 原题与官方参考答案 |
| LiveCodeBench | 三个场景：预测程序输出、写程序、修复错误程序；公开样例可反复运行 | Python 真实运行，公开与隐藏用例全部通过 | GEB 原创题与隐藏用例 |
| SWE-bench | 读 issue，浏览和修改仓库，运行可见测试或自己的复现脚本，提交补丁 | 隐藏测试补丁覆盖后真实运行，FAIL_TO_PASS 与 PASS_TO_PASS 全过才算 resolved | GEB 原创的小型 Python 仓库 |
| WebArena | 在渲染出的网站里点击、输入、筛选、排序、翻页；可切换查看 Agent 所见的可访问性树 | `string_match` / `url_match` / `program_html`，看回答与网站最终状态 | GEB 模拟的电商后台，意图仿照上游模板 |
| OSWorld | 模拟桌面：文件管理器、终端（bash 子集）、文本编辑器、设置；以 DONE 或 FAIL 结束 | 只检查最终系统状态；不可行任务只有 FAIL 才通过 | 两条上游原指令加一条原创指令，桌面为模拟器 |
| GAIA | 用检索、打开页面、读附件、计算器在离线存档里查证，提交一个简短答案 | 官方 `question_scorer` 归一化比较 | GEB 原创的存档与问题，Level 1–3 |

每个区域在世界卡片上写明「还原了什么」和「与官方的差别」，同样的信息在 `packs/registry.json` 和 `/api/v1/benchmarks` 里。关卡定义在 `packs/levels/`：任务输入在 `data`（可观察），评测配置、隐藏测试和模拟器种子数据在 `private` / `answer`（从不进入 Observation 或回放）。四个真实原题关卡包可用 `python3 scripts/build-levels.py` 从本地题库重新生成。

**代码执行。** SWE-bench 与 LiveCodeBench 的程序在服务端的本机沙箱里运行：独立临时目录、清空环境变量、每个用例单独进程并限时限资源；macOS 上整个执行器再套一层 `sandbox-exec`，禁用网络、只允许写临时目录、不可读取用户主目录（解释器目录除外）。其他平台目前只有限时与资源上限。这是进程级隔离，不是官方评测使用的容器；`/api/v1/health` 的 `code_sandbox_isolation` 报告当前级别。执行器故障记为 `runner.error`，不消耗提交次数。

**演示基线。**「观看 Agent」默认的基线按规则在地图上行走，在每一关回放 `packs/levels/` 里预置的参考操作序列。它走的是公开动作接口，用来演示关卡怎么做并在测试中证明每关可解；它读取了私有的参考解，不是模型，也不代表任何模型的能力。配置了模型后，模型只看到公开 Observation。

区域运行默认 1000 次行动、7200 秒；首章仍为 200 次、1800 秒。

## 可玩的新闯关：异律回廊

首页「新闯关 · 异律回廊」可以直接开始一段独立保存的远征。主线交回拓印后，也会进入同一张回廊地图。两种入口的进度各自保存。

回廊由三座岛、两段断桥、三扇回声门和营地的归航钟组成。WASD / 方向键按视角方向移动，E 交互；鼠标观察，手机提供方向按钮。

回声湖采用雨雾工业风格的原创第一人称 3D 场景：从地面视角穿行冷灰色湖岸、桥梁、营地建筑与回声装置，配合雨夜光照、雾和琥珀色引导灯。场景不渲染玩家身体或 NPC 人物模型，使用通讯终端承接原有角色交互。地图下方的「去花圃 / 去营火 / 找艾琳」会自动走近对应地点，附近操作直接出现在地图下。可选生活支线：播种回声花 → 浇水 → 营火过夜，两次浇水过夜后可以采花赠给艾琳，小屋门前会出现花盆。干土不会生长；休息推进天数，行走推进清晨 / 午后 / 黄昏，没有体力惩罚。天数、花圃、背包和赠花状态自动保存，旧存档会保留原有探索进度并获得初始营地状态。种花不解锁桥梁或计入原生关卡成绩。

- **可选石碑**：两组输入／输出刻痕提供规则证据，玩家绘制第三组输出。镜像、平移、补全三种原创练习可随时研究，镜面纹样仍可用于修复引路灯；石碑不再是进入真实环境的前置考试。
- **湖畔勘察**：直接走近回声门，在同一张湖区地图旁展开「回声透镜」。真实 ARC-AGI-3 画面成为可操作的远方装置，湖区保持可见；原生检查点传回信号后，桥在旁边的地图上即时接通。手机上湖区缩成场景预览，原生画面保留完整的正方形和 64×64 坐标。
- **雾湖来信**：首岛新增一段可完成的湖畔短篇。纸船在雾里等待两拍灯号；在真实原生画面圈选一块 8×8 区域，选择「先静后动」或「改变后还原」的两步计划，再连续亲手操作。每一步由服务端对照已提交的真实画面判定。第一拍让纸船靠近，第二拍成功后可回岸边选择「留一盏归航灯」或「把回信送往远方」，分别留下灯、停泊的纸船，或信箱与远行的纸船。两种结尾持久保存，不能反复领取。失败可重新观察、选择计划；任务不要求先唤醒灯灵。它是 GEB 原创观察任务，成功只说明这两步符合预期，不代表证明了普遍规律，也不授予原生关卡或桥梁进度。
- **追光捉萤**：透镜里有一只还没醒来的灯灵「小满」。圈住原生画面中的一块 8×8 区域，先猜「会变化／保持原样」，再执行一次真实动作，立刻揭晓。成功收集跃光（一次变化）、静光（一次不变）、远光（另一块区域的变化）；顺序自由，三种齐备后灯灵醒来。猜错不丢已捕捉的光，同一区域和纯静止预测不能刷满。普通原生操作始终可直接进行，追光是可选游戏。
- **同行的小伙伴**：醒来的灯灵跟随角色在湖边飘动，可点击地图里的它或「摸摸它」互动，也能起一个 1–12 字的名字。花圃、营火和艾琳附近有不同的小反应；名字、三束光和真实配色随远征保存。灯灵属于 GEB 游戏奖励，不改变桥梁、原生关卡或预算。
- **观察与留证**：每次动作后可切换「此刻／上一步／变化」，比较真实前后帧。比较时暂不接受原生操作，回到此刻继续。可以写下至多 160 字猜想，把这一步收进手账；每次远征最多保留 12 张「回声底片」。无变化也能记录，猜想只是玩家笔记，不会被标成已证实规则。
- **把发现带回家**：营地手账可以翻开底片，查看动作、前后原生画面和当时的猜想。小屋前出现晾影绳，底片颜色取自实际收藏画面的配色。收藏由服务端核验当前旅程、相邻原生帧及哈希链，重复请求不重复收藏，不消耗原生预算，也不替代通关。RESET 清除当前比较，但保留已经收下的底片。
- **回声架桥**：在原生环境完成一关后取回回声。退回原位置，地图上的断桥重新铺上可通行的木板，下一岛才可抵达；原生完整通关仍另行显示。可以中途退出，之后从同一原生运行继续。
- **沿路归航**：三段回声齐备后，实际走回营地、靠近归航钟完成结算。归航者徽记保存在该远征日志中，重复敲钟不叠加奖励。

「营地手账」把探索与营地修复连起来。每座岛有一包只能领取一次的旧材料；手账显示缺少的条件，可自动带玩家走近材料或艾琳。三项可选修复依次为：

| 修复 | 所需探索与材料 | 营地变化 |
| --- | --- | --- |
| 湖畔引路灯 | 第一岛漂流木、解开镜面石碑 | 小路出现带对称纹样的灯柱，黄昏发光 |
| 听风花架 | 引路灯已建、第一段原生回声、第二岛旧铜铃、回声花 × 1 | 花架与铜铃出现在花圃旁；浇水过夜一次即可开花 |
| 归航灯 | 花架已建、三段原生回声、第三岛彩玻璃 | 归航钟旁亮起彩玻璃灯，营地挂上彩旗 |

材料拾取、修复交付均由服务器校验位置和进度，交付必须在艾琳身旁。材料和修复永久保存；花架交付消耗一朵花，重复交付不会再次扣除。手账从艾琳的第一封信开始，随三段原生回声依次收到研究员、诺瓦和远征队的来信。修复不会授予原生回声或替代归航钟结算。旧存档自动补上未收集、未修复的初始状态。


位置、碰撞、可选石碑、原生检查点和归航位置均在 Rust 服务端检查。浏览器刷新保留当前位置、正在研究的石碑、已接通航路和原生运行；石板草稿保存在当前浏览器。石碑练习不授予信标，自由练习不能架桥，重置原生环境不会拆掉已经恢复的桥。尚未安装 ARC 时仍可走动并解开首岛石碑，进入原生环境会明确提示尚未就绪。

石碑属于 `GEB_NATIVE`，门内属于真实 ARC-AGI-3 `UNVERIFIED / LOCAL_PRACTICE`。这段远征目前由真人操作，未接入自动模型；它也不把原创石碑包装为官方 ARC-AGI-1/2 任务。

接口：`POST /api/v1/arc3/trials` 创建独立远征并返回凭据；`POST /api/v1/arc3/journeys/{id}/corridor` 进入／恢复地图；`POST .../corridor/actions` 接受 `observation_seq` 与 `move / interact / submit / leave` 动作。获取主线快照与归航仍使用下述 journey 接口。已有主线运行首次进入地图时，已经获得的原生信标与桥梁会保持开放。

## 主线：失联的航路（ARC 融合）

首页与任务栏的「主线 · 失联的航路」连接公会、符文遗迹和未知迷宫。具体流程：

1. 完成公会首章，重启传送门。艾琳发现远征队仍然失联，委托玩家复原旧航路。
2. 前往符文遗迹，完成三个 ARC-AGI 公开任务（三段拓印，第三段来自 ARC-AGI-2 评估集，难度明显更高；Adventure 模式可用提示）并激活区域传送门。在主线日志「将拓印交给艾琳」，服务器核验完整远征记录及凭据。
3. 走进异律回廊，按顺序在「回声之门」「折光庭院」「归航核心」展开透镜，在实际操作中观察和记录变化。石碑为可选练习。每个节点完成至少一个原生关卡，即恢复一枚信标、解锁下一段航路。三处名称与委托属于 GEB 叙事，不是官方环境名称或攻略。
4. 三枚信标齐备后，沿地图上的木桥返回营地，靠近并敲响「归航钟」，获得归航者徽记。徽记保存在主线日志中，不增加 Benchmark 分数。

静态网格承担“从已有示例复原记录”，交互环境承担“在未知世界用行动检验规律”。主线目标与原生全关卡通关分开显示。原生动作、画面、判定和预算保持一致；达到首次关卡检查点的证据随 ARC 运行事务保存，RESET、结束探索和刷新不会撤销已恢复信标。主线状态由服务端存储派生，浏览器只保存访问凭据与当前主线指针。回放不发放进度，自由练习和其他公会存档也不会计入当前航路。

「远征地图 → Unknown Labyrinth → 公会演练 · 自由探索」展示已安装的全部公开环境，数量显示在区域入口。未配置 ARC 时，公会和遗迹仍可进行，回廊可走动与解读石碑，主线会明确停在进入原生环境之前。已有公会存档可通过「继续上次远征」加入主线；以前的自由 ARC 运行仍可回放，但不追溯兑换信标。主线保留三个固定环境：`ls20-9607627b`、`ft09-0d8bbf25`、`vc33-5430563c`，更多环境可以自由探索。游戏画面、允许动作、关卡完成与失败状态均由官方 SDK / 引擎返回。方向键对应 ACTION1–4，空格对应 ACTION5，点击对应 ACTION6，Z 对应 ACTION7；界面只显示当前环境允许的操作。

首次安装（macOS / Linux，需要联网）：

```sh
npm run setup:arc3
npm run build
npm run dev
```

安装脚本在 `data/arc3/` 内创建独立 Python 3.12、SDK 和依赖，不修改系统 Python。SDK 固定为 `arc-agi==0.9.10`，引擎固定为 `arcengine==0.9.3`，全部 Python 依赖见 `scripts/arc3/requirements.txt`。脚本发现官方公开目录中的环境，保存文件 SHA-256 和初始画面，并逐一验证离线加载。重新执行会检查已有文件并追加新发现的版本，不静默替换已锁定环境；下载需要官方服务可访问。目录获取或环境安装失败会明确报告，保留已有可用环境。

安装后游戏使用 `OFFLINE` 模式，无需 ARC API 密钥或模型密钥。支持键盘、鼠标、触屏、原生 RESET、刷新继续、逐步回放、JSON 导出。每次运行默认最多 500 个动作（包括重置）；API 可设置 10–1000。原生 WIN 结束运行，GAME_OVER 允许使用原生 RESET 重试；重置不会清除累计行动数。

本轮接入提供**真人玩法与统一动作 API**，尚未把配置模型的自动操作接入未知迷宫。原有 RPG 的模型入口仍使用原有规则与接口。此处是可重试的公开环境练习，结果为 `UNVERIFIED / LOCAL_PRACTICE`，不计算或上传官方排行榜成绩。

运行与凭据保存在本地 `arc3.sqlite`，原生帧与动作记录组成 SHA-256 链。Worker 重启后从固定版本环境、种子和已保存动作重建状态，执行下一步前核对重建画面。环境或 SDK 版本变化、Worker 错误和过期动作都不会写成一次成功操作。Python 子进程清空环境变量、限制请求/响应和执行超时；只加载已锁定的官方环境文件，不接受用户代码。这是进程边界，**不是 OS 级代码沙箱**。

`data/arc3/` 的运行时、下载环境与 `arc3.sqlite` 均不提交到 Git。更换运行时目录可设置 `GEB_ARC3_DIR`。未安装环境时，公会与原有静态任务仍可使用。

API：

主线接口使用公会会话的 `Authorization: Bearer <token>`：

- `GET /api/v1/arc3/journeys/{guild_run_id}`：主线阶段、节点锁定、信标证据、完整通关、回廊地图和徽记。
- `POST .../{guild_run_id}/runes`：`{"run_id":"符文遗迹运行 ID","token":"对应会话凭据"}`；只接受已完成的 ARC12 区域 Adventure。
- `POST .../{guild_run_id}/debrief`：三枚信标齐备后校准，重复提交不重复奖励。
- `POST .../{id}/field-notes`：`{"run_id":"原生运行 ID","seq":1,"note":"可选猜想"}`，只接受本旅程已经提交的非 RESET 动作，返回含 `field_notes` 摘要的主线快照。`GET` 同路径返回 `{notes}`，附带各底片的 `before/after` 最终原生帧；两者都使用旅程凭据。
- 创建主线 ARC 运行时增加 `journey_id` 并使用公会凭据；服务器核验该节点前置条件。返回的 ARC 凭据用于后续动作与回放，凭据不进入公开记录。

追光接口：`POST /api/v1/arc3/journeys/{id}/echo-hunt` 使用旅程凭据，支持 `{"type":"predict","run_id":"...","observation_seq":0,"x":32,"y":40,"expectation":"change"}`、`{"type":"cancel"}`、`{"type":"name","name":"小满"}`。坐标须为 0–56 的 8 倍数；预测只针对当前运行的下一步，忙碌、过期、跨旅程与终态请求会被拒绝。结算与原生帧在同一数据库事务中提交，失败请求不产生奖励，RESET 和结束探索撤回待揭晓预测，回放不结算。快照中的 `echo_hunt` 保存三槽、连中表现、最后结果及同伴名称。命名仅在唤醒后开放。

来信接口沿用 `POST /api/v1/arc3/journeys/{id}/echo-hunt`：`voyage_start` 接受 `route: "steady" | "return"` 以及当前 `run_id / observation_seq / x / y`；`voyage_cancel` 接受当前航次的 `attempts` 并取消本次计划（两拍进度清零，过期航次返回 409）；`voyage_end` 接受 `ending: "harbor" | "faraway"`。只允许首岛本旅程运行，连续两步在原生保存事务中自动判定。RESET、结束运行或不匹配会中断计划；匹配的最后一步优先于原生终态。结尾须实际站在首岛岸边 `(4,9)` 一格内、且未研究石碑；同一结尾幂等，不可改选另一个结尾。旧存档自动获得未开始状态，原生预算仅由实际动作消耗。

原生环境接口：

- `GET /api/v1/arc3/environments`：公开目录、初始画面和就绪状态。
- `POST /api/v1/arc3/runs`：`{"game_id":"ls20-9607627b","seed":0,"max_actions":500}`，返回 `token` 和公开 `run`。
- `GET /api/v1/arc3/runs/{id}`：使用 `Authorization: Bearer <token>` 恢复当前画面。
- `POST /api/v1/arc3/runs/{id}/actions`：同一凭据加 `Idempotency-Key`；正文为 `{"observation_seq":0,"action":{"name":"ACTION4"}}`。点击时使用 `{"name":"ACTION6","x":10,"y":20}`，坐标范围 0–63。
- `POST /api/v1/arc3/runs/{id}/finish`：结束当前探索；`GET .../{id}/replay` 返回原生帧、动作与版本证据。两者都需凭据。

真实环境的离线集成测试：

```sh
data/arc3/venv/bin/python scripts/arc3/test_worker.py
npm run test:e2e -- tests/end-to-end/arcade.spec.js tests/end-to-end/journey.spec.js tests/end-to-end/corridor.spec.js tests/end-to-end/fieldwork.spec.js tests/end-to-end/echo-hunt.spec.js tests/end-to-end/voyage.spec.js
```

原生 ARC 浏览器测试仅在安装了官方环境时运行，未安装时会明确标记 skip。主线前置、凭据校验和界面测试不依赖安装；解锁、重置后保留检查点、存档兼容和奖励状态另有 Rust 测试。测试覆盖全部已安装环境的初始加载与动作，以及主线流程，不宣称已解出所有游戏关卡。

上游：[官方 Toolkit](https://github.com/arcprize/ARC-AGI)、[ARC-AGI-3](https://arcprize.org/arc-agi/3)。原始环境保存在用户本地；仓库不重新分发环境源码。

## 真实源任务

全量准备项目中各 Benchmark 可公开获取的题目，保留来源版本、切分和校验记录：

```sh
npm run setup:benchmarks
npm run dev
```

在「远征地图 → 全部源任务」或各区域的「源任务目录」中，按 Benchmark、切分和题干搜索，每页显示 24 题，可以翻页访问完整目录。支持本地验证的题目可开始真人或模型挑战；需要隔离环境的题目可阅读题干与公开上下文。MATH 按 hendrycks/math 的字符串归一化比较最终答案，不声称数学等价验证。

数据保存在本地 `data/`，不会提交到 Git；导入后重启服务加载。下载脚本会报告每个来源的实际导入数、不可访问的数据及原因，记录在 `data/benchmark-import-report.json`；GAIA 等受限数据需使用已有访问权限另行导入。题目加载与 CLI 导入不再有 10,000 题的隐含截断。原来的 `fetch-sample-data.py --verify` 仍可用于五道小样本的快速工程检查。完整格式、协议差异、来源和命令见 [静态任务说明](docs/STATIC_TASKS.md)。

## 怎么玩

- **开始冒险**：WASD / 方向键按当前视角方向移动，靠近终端或机关后用 E / 空格交互；点击画面里可见的终端会自动走近。移动端的方向按钮同样按当前视角移动，并提供交互键。
- **第一人称视角**：点击「进入视角」锁定鼠标，移动鼠标观察环境；Esc 释放鼠标后打开暂停视角菜单，点击「RESUME」继续。未锁定且未暂停时用右键拖动观察，手机可单指拖动观察。点击地面可自动寻路。「朝向复位」恢复初始朝向，「全屏」进入或退出全屏场景。移动与碰撞仍由 Rust 判定，已有任务、存档与回放继续使用原有规则。
- 与公会导师交谈，完成补给算术、镜像网格、依赖开关三个挑战，返回北侧传送门通关。
- **观看 Agent**：默认使用免费的演示基线。支持暂停、继续、单步和速度调整；挑战之外的检查点可由真人接管。
- **远征地图**：选择十个区域之一，开启独立运行。每个区域是一个 Benchmark 的三关，完成前一关才能解锁后一关；点击任务列表可自动走近站点。开始新远征会结束当前活动运行，并保留记录。
- **继续上次远征**：刷新页面后恢复地图、挑战、进度和预算。恢复 Agent 不会自动开始模型调用。
- **运行记录**：搜索记录、查看只读回放或导出 JSON。回放支持暂停、单步和变速。
- Adventure 允许重试、离开挑战和全运行共 3 次提示；Challenge 全运行只允许 3 次提交，不能提示或重置挑战。三阶段远征需要每关一次通过；每关奖励 100 XP / 25 金币，传送门额外奖励 150 XP / 50 金币。

首章的三个教学挑战仍由规则基线按公开观察解出；区域关卡由演示基线回放参考解。用户操作与 Agent 操作走同一 Rust 状态机与验证器。

新建区域远征使用地图版本 `0.5.0`，地图、任务顺序和关卡定义随会话持久化。升级前的存档保留原地图、原来的练习题与单关流程（旧题定义保存在 `packs/legacy.json`）；首章和导入源任务沿用原有布局。结果与回放记录本次运行的实际地图版本。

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
apps/web/              TypeScript、Three.js 3D 渲染、输入与界面；src/bench/ 为关卡工作台
apps/server/           Axum REST / WebSocket、凭据、预算、SQLite 会话
apps/cli/              无 GUI 运行、GSM8K / ARC / Bundle 导入
apps/worker/           固定静态验证器的独立进程
crates/geb-protocol/   版本化 Observation / Action / Replay 数据结构
crates/geb-core/       碰撞、距离、任务、预算、奖励、控制权状态机
crates/geb-challenge/  关卡引擎（每个 Benchmark 协议一个）、评分规则移植、旧练习题兼容
crates/geb-agent/      地图行走的规则基线与模型连接器
crates/geb-eval/       游戏奖励和任务结果的独立表示
crates/geb-replay/     SQLite 事务、事件存储及 SHA-256 链
crates/geb-runner/     任务目录、来源 Schema、导入器、Worker 客户端、代码执行沙箱
packs/                十个 Pack 的元数据与协议说明；levels/ 为三十个关卡，legacy.json 为旧练习题
worlds/guild/         首章 / 源任务营地 Tile Map
worlds/regions.json   十个区域的 16 × 12 地形与站点
scripts/              隔离的本地 QA 服务启动脚本
tests/end-to-end/      浏览器全流程、API 和模型连接器契约测试
```

场景建筑、地形与交互装置为代码生成的原创 Three.js 几何模型，无外部图片、模型或字体依赖；不渲染人物模型。浏览器需支持 WebGL 2；无法建立 3D 上下文时会显示提示。真实 ARC-AGI-3 环境和底片仍使用原始像素画面，3D 镜头不改变其坐标或操作协议。十个区域目前共用公会营地地图模板，尚未制作规格中的每区域教学房、挑战房和 Boss 房。随机种子保存在运行配置中；当前关卡与地图是固定内容，不随种子抽题。数学题面由内置的小型 LaTeX 渲染器显示，只覆盖分数、上下标、根式和常用符号。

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

测试覆盖首章键鼠通关、390px 触控通关、Agent 自动通关、100 次确定性重置；三十个关卡的参考解经公开动作接口逐关回放、确定性重置、私有数据不进入 Observation 与回放；各评分规则移植的正反例；WebArena 与 OSWorld 模拟器的页面、终端与评测器；代码沙箱的超时、逐测试隔离与（macOS 上的）禁网禁写；十个区域的真人/演示基线等价通关、顺序锁定、三关共享预算、跨关存档恢复；每个 Benchmark 区域经可见界面通关的浏览器测试；以及原有的状态原子性、预算、非法工具、会话凭据、幂等、WebSocket 重连、回放完整性、刷新恢复、模型费用熔断、非法模型输出与取消并发、真实 Worker 的协议校验与证据脱敏。截图在忽略版本控制的 `test-results/` 中。需要 Python 的测试在找不到 `python3` 时会注明跳过。

3D 场景在 Playwright 的 headless shell 里渲染过慢，界面测试可能超时；这种情况下用 `GEB_CHROMIUM` 指向完整的 Chromium 可执行文件。

无界面运行首章或某一区域：

```sh
cargo run -p geb-cli
cargo run -p geb-cli -- bfcl
```

## 规格进度与剩余工作

| 规格范围 | 当前状态 |
| --- | --- |
| M1 · Playable Core | 首章可通关，碰撞/交互/奖励由 Rust 判定；已有地图、终端对话、挑战、背包和结果 |
| M2 · Agent Runtime | 演示基线可通关（区域关卡为参考解回放）；模型连接、预算和错误计费有模拟服务测试；真实模型通关尚未验证 |
| 十个 Benchmark 区域 | 十张独立地形、三十个关卡，各按其 Benchmark 的交互协议与判定规则运行；四个区域用公开原题，六个用同协议的原创任务；真人与演示基线通关、移动端验证 |
| M3 · Static / Grid | 全量公开题库下载与分页目录；GSM8K / MATH / ARC 本地验证、地图挑战与证据已接通；需专用环境的真实源题可阅读，受限来源报告缺口；本地验证均为 UNVERIFIED |
| M4 · 外部环境 | ARC-AGI-3 已接官方 SDK 与真实离线环境；代码类关卡在本机进程沙箱真实执行；桌面与网站为本地模拟器；官方 Docker 镜像、桌面虚拟机与网站集群尚未接入，AC-05 / AC-06 尚未达标 |
| M5 · Release Hardening | 已有本地鉴权、持久化、回放和移动端测试；云端多租户、资源队列、容器级沙箱、运营治理尚未实现 |
| 可扩展性 | 现有验证类型可增加数据定义；全新任务语义仍需新增 Rust 验证器与对应 UI |

要达到原规格的 v1.0，还需要完成剩余 Pack 的数据与原生验证协议，部署并接入 OSWorld / WebArena / SWE-bench / LiveCodeBench 等隔离环境，添加真实样例测试与证据采集，并完善区域剧情及正式评测配置。

后端默认只监听 `127.0.0.1`，按单用户本地工具设计。浏览器保存的是本地会话凭据；清理站点存储后仍保留服务端历史，但该浏览器不再能读取旧会话的私有回放。数据库含验证答案与会话凭据，不作为公开下载文件提供。事件哈希链用于发现日志损坏，不等同于独立签发的官方评测证书。

本轮玩法设计参考 [GameAnything 的玩法流程](https://github.com/AetherLabsAI/GameAnything/blob/main/skills/gameanything/references/gameplay-flow.md) 与 [PhD 案例](https://github.com/AetherLabsAI/GameAnything/blob/main/docs/examples/phd_zh.md) 中「把主题落到操作与后果」的思路。GEB 实现与画面为原创，未引入其运行器或商业游戏素材。自动测试验证状态、输入与证据一致性；玩家是否愿意重试、理解目标、完成后继续探索，仍需真人试玩反馈。
