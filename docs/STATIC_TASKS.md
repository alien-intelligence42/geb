# 源任务导入与独立静态 Worker

当前在原有首章之外实现了完整的本地源任务链路：CLI 导入 → 服务器读取目录 → 地图区域的挑战站 → Worker 子进程验证 → RPG 奖励、独立结果与回放。

这条链路支持真实源数据，但不等于已经满足某个 Benchmark 的全部官方协议。可答题任务标记 `UNVERIFIED`，`verified` 恒为 `false`；仅供阅读的题目标记 `NOT_CONFIGURED`，不产生评测结果。

## 全量题库

```sh
npm run setup:benchmarks -- --verify
npm run build
npm run dev
```

`scripts/fetch-benchmark-data.py` 默认导入所有已配置 Benchmark 的全部公开题目，没有样例数量上限。首次自动在 `data/benchmark-importer/` 创建项目专用 Python 环境并安装固定版本 `pyarrow==19.0.1`，用于读取 Parquet，不修改系统 Python。下载按固定提交与 SHA-256 缓存，可中断后重新运行。原始数据、完整答案、下载缓存和题库均留在被 Git 忽略的 `data/`。

| 题库 | 当前固定版本的范围 | 使用方式 |
| --- | --- | --- |
| GSM8K | 全部 7,473 道训练题 + 1,319 道公开测试题 | 可答题，数字验证；与区域关卡共用账页工作台 |
| MATH | 官方 README 指定来源的全部 12,500 题 | 有可提取最终答案的题可答题，其余保留题干 |
| ARC-AGI-1 / 2 | 两套公开训练、评估文件全部 1,920 题 | 可绘图答题 |
| OSWorld | 固定提交中的全部 368 份桌面任务文件 | 可读完整任务，待接入桌面执行器 |
| SWE-bench Verified | 全部 500 个实例 | 可读 issue，待接入仓库与测试容器 |
| WebArena | 全部 812 题 | 可读任务，待接入网站集群与浏览器执行器 |
| BFCL v4 | 全部 4,696 题，format sensitivity 的 200 个题目引用不重复计题 | 可读问题和工具定义，待接入原生工具验证器 |
| LiveCodeBench | release_v6 全部 1,055 题 | 可读题干、起始代码与公开示例，待接入代码执行器 |
| GAIA | 官方访问受限的 validation / test | 接受官方条款后，用 `HF_TOKEN` 授权导入 |
| ARC-AGI-3 | 当前公开目录中的全部 25 个原生交互环境 | 运行 `npm run setup:arc3`，在专用入口操作 |

MATH 的官方链接将原始题目合并发布在一个 `train` 切分；目录按该来源记录为 `training`，不会将它误称为原始 7,500/5,000 划分。LiveCodeBench 使用 Hugging Face `lighteval/code_generation_lite` 的固定 Parquet 转存，按列下载全部公开题干，避免下载数 GB 私有测试；来源保留为实际转存地址，不伪称原始仓库。ARC-AGI-1 保持原有任务 ID，ARC-AGI-2 使用独立前缀；同题的不同版本保持版本来源。

全量目录提供搜索、Benchmark / split 筛选及分页，显示实际总数。可以打开所有已导入题目的详情；可评测的题提供真人或模型挑战入口。目录题明确标记尚缺运行环境，不伪装成可运行的原生 Benchmark。

逐项覆盖状态、实际题数、可答题数、固定版本和失败原因保存在 `data/benchmark-import-report.json`。下载或验证失败不会报告完成；GAIA 未授权显示待授权。可单独补齐某些来源：

```sh
npm run setup:benchmarks -- --packs gsm8k arc12
# 在用户自行接受官方访问条款、为当前环境提供 HF_TOKEN 后：
npm run setup:benchmarks -- --packs gaia
```

`--verify` 对每种已导入、可答题的验证类型各取一题，运行独立 Worker 的正确和错误提交；它验证工程链路，不是官方模型评分。原有 `python3 scripts/fetch-sample-data.py --verify` 保留为仅下载、验证 5 个固定训练样例的快速 smoke 工具；全量导入后也只验证自己的 5 题。

来源：

- [GSM8K 固定版本](https://github.com/openai/grade-school-math/tree/3101c7d5072418e28b9008a6636bde82a006892c)，[答案抽取实现](https://github.com/openai/grade-school-math/blob/3101c7d5072418e28b9008a6636bde82a006892c/grade_school_math/dataset.py)。
- [ARC-AGI-1 固定版本](https://github.com/fchollet/ARC-AGI/tree/399030444e0ab0cc8b4e199870fb20b863846f34)，[网格与任务格式](https://github.com/fchollet/ARC-AGI/blob/399030444e0ab0cc8b4e199870fb20b863846f34/README.md)。
- [ARC-AGI-2](https://github.com/arcprize/ARC-AGI-2/tree/f3283f727488ad98fe575ea6a5ac981e4a188e49)、[MATH 官方数据入口](https://github.com/hendrycks/math)、[MATH 固定数据版本](https://huggingface.co/datasets/qwedsacf/competition_math/tree/e839825f9ec5c6cfa585c654a59610969ec13993)。
- [OSWorld](https://github.com/xlang-ai/OSWorld/tree/98c0c7082d428ab7c713446b7e740b9c502374d9)、[SWE-bench Verified](https://huggingface.co/datasets/princeton-nlp/SWE-bench_Verified/tree/c104f840cc67f8b6eec6f759ebc8b2693d585d4a)、[WebArena](https://github.com/web-arena-x/webarena/tree/dce04686a56253aefba7b18a4fa0937cf1dc987b)、[BFCL](https://github.com/ShishirPatil/gorilla/tree/6ea57973c7a6097fd7c5915698c54c17c5b1b6c8)。
- [LiveCodeBench 原始数据](https://huggingface.co/datasets/livecodebench/code_generation_lite)、[Hugging Face Parquet 转存](https://huggingface.co/datasets/lighteval/code_generation_lite/tree/89e5fc5c2a8e748f50e95bc7235fab2372d49bfa)、[GAIA 访问条款](https://huggingface.co/datasets/gaia-benchmark/GAIA)。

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

# 已按下方内部格式准备的单个任务、JSONL 或递归目录；默认不截断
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
| `math` / `math` | 问题、最终 `boxed` / `fbox` 内的答案 | hendrycks/math `is_equiv` 的字符串归一化（统一 `\frac` 写法、去掉 `\left` `\right`、单位与空格）后比较；不进行符号等价推断，未约分的分数不算对 |
| `arc12` / `arc` | `examples` 输入输出对、`inputs` 测试输入；答案是多个输出网格组成的数组 | 全部网格的尺寸、每格颜色精确匹配；网格为 1–30 行列、颜色 0–9 |
| `bfcl` / `tool` | `schema`；答案为调用 JSON 对象 | 精确 JSON 结构比较；不等同于 BFCL 原生 AST / 执行 / 多轮验证器 |
| `gaia` / `text` | 可选 `documents`；文本答案 | 去除首尾空白并统一大小写；不等同于完整 GAIA 工具环境与原生评分 |
| 所有 Pack / `catalog` | 原始题干、可选公开 `context`、所需环境 `requirements`，`expected` 必须为 `null` | 仅供阅读，不能创建答题会话，也不会返回成功评测 |

GSM8K、ARC、MATH 提供原始格式导入。批量脚本将其他题库的公开问题转成 `catalog` 条目，并通过 Rust 导入器完整校验。标准答案、解答、参考 patch、私有测试、评测配置均不会放进公开 context。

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
