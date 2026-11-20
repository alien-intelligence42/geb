# 源任务导入与独立静态 Worker

当前在原有首章之外实现了完整的本地源任务链路：CLI 导入 → 服务器读取目录 → 地图区域的挑战站 → Worker 子进程验证 → RPG 奖励、独立结果与回放。

这条链路支持真实源数据，但不等于已经满足某个 Benchmark 的全部官方协议。所有导入任务均标记 `UNVERIFIED`，`verified` 恒为 `false`。

## 快速体验

```sh
python3 scripts/fetch-sample-data.py --verify
npm run build
npm run dev
```

在远征地图打开 GSM8K 或 ARC 的「源任务目录」，选择真人挑战。与导师交谈后，点击右侧挑战站；答对后激活北侧传送门。配置了模型连接器时也可使用模型挑战；固定题目的本地规则 Agent 不允许用于源任务。

样例脚本仅下载固定提交中的训练数据：GSM8K 前 3 题、ARC 两个训练任务；保留许可证、数据来源和切分，校验下载数据的固定 SHA-256，再运行真实 Worker 的正确/错误提交测试。不会下载隐藏测试池。文件保存在被 Git 忽略的 `data/upstream/` 与 `data/tasks/`，不是仓库内置数据。

来源：

- [GSM8K 固定版本](https://github.com/openai/grade-school-math/tree/3101c7d5072418e28b9008a6636bde82a006892c)，[答案抽取实现](https://github.com/openai/grade-school-math/blob/3101c7d5072418e28b9008a6636bde82a006892c/grade_school_math/dataset.py)。
- [ARC-AGI-1 固定版本](https://github.com/fchollet/ARC-AGI/tree/399030444e0ab0cc8b4e199870fb20b863846f34)，[网格与任务格式](https://github.com/fchollet/ARC-AGI/blob/399030444e0ab0cc8b4e199870fb20b863846f34/README.md)。

要复现真实源样例的浏览器通关验证（需要 Playwright Chromium；使用临时数据库，不影响正常存档）：

```sh
cargo build --workspace
npm run build
node scripts/smoke-upstream.mjs
```

该测试读取本地标准答案来驱动 UI，只验证工程链路，不衡量模型能力，也不生成官方分数。测试服务使用端口 `3002`，需要保持空闲；结束后自动回收。可用 `GEB_CHROMIUM` 指定已有浏览器可执行文件。

## 导入自己的已授权数据

服务启动时读取 `GEB_TASK_DIR`，默认 `<GEB_DATA_DIR>/tasks`。导入后重启服务；已有会话会保留创建时的任务和标准答案快照，不随目录修改而变化。

来源文件示例（字段必须填写实际值）：

```json
{
  "source_url": "https://example.org/dataset/pinned/data.jsonl",
  "upstream_version": "immutable-version-or-commit",
  "license": "actual-license-id",
  "license_url": "https://example.org/dataset/pinned/LICENSE",
  "split": "training",
  "origin": "authorized"
}
```

`origin` 可为 `upstream`、`authorized` 或仅用于测试的 `synthetic_fixture`。来源元数据是导入方的声明；导入器不把该声明自动认定为官方认证或授权审查结果。

```sh
# GSM8K 原始 JSONL，每行包含 question 与 answer
cargo run -p geb-cli -- import gsm8k /path/train.jsonl \
  --provenance /path/provenance.json --output data/tasks --limit 20

# ARC 原始 JSON 文件或目录，包含 train / test 的 input / output
cargo run -p geb-cli -- import arc12 /path/arc/training \
  --provenance /path/provenance.json --output data/tasks --limit 20

# 已按下方内部格式准备的单个任务
cargo run -p geb-cli -- import bundle /path/task.json --output data/tasks
```

GSM8K 来源定位保留原文件行号；ARC 保留源文件名、全部示例与全部测试输入。源内容校验值存储在任务中。相同 ID、相同内容可重复导入；相同 ID、不同内容会被拒绝。无效任务不会加入目录；服务器报告导入错误数量并在服务端输出文件名和原因。

## 内部静态任务格式

```json
{
  "id": "my-math-task-v1",
  "pack": "math",
  "title": "Authorized numeric task",
  "upstream_task_id": "original-id",
  "provenance": {
    "source_url": "https://example.org/tasks/version1/task",
    "upstream_version": "version1",
    "license": "actual-license-id",
    "license_url": "https://example.org/tasks/version1/LICENSE",
    "split": "training",
    "origin": "authorized"
  },
  "source_sha256": "64-hex-characters-of-the-original-source-content",
  "kind": "number",
  "prompt": "A question from your authorized dataset",
  "public_data": {},
  "expected": "123.45"
}
```

上例中的校验值占位文字必须替换成真实 SHA-256。任务 ID 只允许字母、数字、短横线、下划线。`expected` 与整个标准解不会发送给浏览器或模型；只有经过字段白名单过滤的公开数据进入 Observation。SHA-256 在此用于标识输入和结果，不是官方签名。

| Pack / kind | 输入与答案 | 实际验证范围 |
| --- | --- | --- |
| `gsm8k` / `gsm8k` | 原始题目；带 `#### ` 的标准答案 | 按源代码的数字标记抽取与字符串比较；另允许玩家提交纯数字字符串。`12.0` 不等于 `12` |
| `math` / `number` | 问题、十进制数字答案 | 使用字符串正规化，避免浮点精度损失；不支持符号等价、表达式求值或证明验证 |
| `arc12` / `arc` | `examples` 输入输出对、`inputs` 测试输入；答案是多个输出网格组成的数组 | 全部网格的尺寸、每格颜色精确匹配；网格为 1–30 行列、颜色 0–9 |
| `bfcl` / `tool` | `schema`；答案为调用 JSON 对象 | 精确 JSON 结构比较；不等同于 BFCL 原生 AST / 执行 / 多轮验证器 |
| `gaia` / `text` | 可选 `documents`；文本答案 | 去除首尾空白并统一大小写；不等同于完整 GAIA 工具环境与原生评分 |

只有 GSM8K 和 ARC 提供原始格式导入及真实上游样例验证；其余三种支持已规范化、已授权的本地任务包，没有声称已完成对应官方数据集集成。

ARC 画板支持十种颜色、调整输出尺寸、复制输入、清空及多个测试输入切换。一次提交包含全部测试输出，整场最多 3 次提交。该尝试规则与 ARC 文档按每个测试输入计次的规则不同，因此不会标记官方兼容。

## Worker 与信任边界

`apps/worker` 是单独编译的 Rust 进程。主服务使用绝对可执行路径和固定 `evaluate` 子命令；不调用 shell，不从任务接受可执行文件路径，不执行用户提交代码。任务与答案仅通过标准输入传输，Worker 不继承模型密钥等环境变量。

主服务限制最多 4 个 Worker 并行，队列等待最多 5 秒，单次判分最多 3 秒；超时会终止并等待回收子进程。请求上限 2 MiB、单任务上限 1 MiB、响应上限 64 KiB。主服务等待 Worker 时不持有游戏/数据库锁。

Worker 结果包含协议版本、任务 ID、任务校验值、提交校验值、验证器版本、通过数和总数。主服务核对这些字段后，才向 Rust 世界核心提交可信判定。浏览器传入 `success` / `verified` 字段不能直接完成挑战。

这属于固定静态验证器的进程隔离，不是 OS 沙箱，也不提供代码、桌面或浏览器执行能力。OSWorld / SWE-bench / WebArena / LiveCodeBench 的真实隔离环境仍待接入。

取消或暂停期间返回的过期结果不能更新世界。Worker 缺失、超时或响应不匹配记录为 `runner.error` / `INFRA_ERROR`，不会消耗一次答题提交；修复环境后可刷新 Observation 重试。

## API 与证据

- `GET /api/v1/tasks`：公开任务摘要、Worker 文件就绪状态和导入错误数量；不包含题目标准答案。
- `POST /api/v1/sessions`：增加 `task_id`；`world` 必须等于 Pack ID，`mode` 必须为 `challenge`。
- 其余移动、交互、`submit_answer`、`agent-step`、鉴权与幂等协议和原创任务相同。
- 源任务的 `Observation` 提供 `task` 摘要及 `evaluation_label: UNVERIFIED`。
- 结果的 `metrics.benchmark_success` 表示源任务是否验证成功；地图通关的 `native_success`、XP 和金币单独保留。
- 结果和回放包含 `runner.evaluated` 事件及每次已接受提交的验证证据、来源版本和校验值。

Worker 文件存在只表示可以尝试启动；权限、损坏或环境问题会在实际调用时产生基础设施错误。任务版本与模型配置绑定到会话，重启后可继续使用原快照。
