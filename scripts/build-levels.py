#!/usr/bin/env python3
"""Rebuild the level packs that use real upstream benchmark instances.

Reads the pinned local import (`npm run setup:benchmarks`) and writes
packs/levels/{gsm8k,math,arc12,bfcl}.json. The instances are quoted verbatim
with their source, split and licence; only the in-world briefing is GEB text.
BFCL reference answers come from the same pinned commit as the questions.
"""
import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
BFCL_COMMIT = "6ea57973c7a6097fd7c5915698c54c17c5b1b6c8"
BFCL_DATA = DATA / "benchmark-upstream/bfcl" / BFCL_COMMIT / "berkeley-function-call-leaderboard/bfcl_eval/data"
BFCL_RAW = f"https://raw.githubusercontent.com/ShishirPatil/gorilla/{BFCL_COMMIT}/berkeley-function-call-leaderboard/bfcl_eval/data"


def bundle(pack):
    path = DATA / "benchmark-bundles" / f"{pack}.jsonl"
    if not path.exists():
        sys.exit(f"missing {path}; run `npm run setup:benchmarks -- --packs {pack}` first")
    return {row["upstream_task_id"]: row for row in map(json.loads, path.open())}


def source(row, benchmark, task_id=None):
    p = row["provenance"]
    return {"benchmark": benchmark, "task_id": task_id or row["upstream_task_id"], "split": p["split"],
            "url": p["source_url"], "license": p["license"], "version": p["upstream_version"], "origin": "upstream"}


def write(pack, levels):
    path = ROOT / "packs/levels" / f"{pack}.json"
    path.write_text(json.dumps(levels, ensure_ascii=False, indent=1) + "\n")
    print(f"{path.relative_to(ROOT)}: {len(levels)} levels")


def gsm8k():
    rows = bundle("gsm8k")
    scoring = "官方规则：取解答中 #### 之后的数字，去掉千位分隔符后与参考答案逐字符比较。"
    actions = [{"name": "calc", "args": {"expr": "算式，如 (16-3-4)*2"}, "description": "在账页上记一步计算，对应数据集里的 <<算式=结果>> 标注"},
               {"name": "clear", "args": {}, "description": "清空账页"}]
    picks = [
        ("test:0", "鸭蛋摊的进账", "2 步推理", "米洛", "集市补给官",
         "农妇珍妮特每天来集市卖鸭蛋。商会要核她一天的进账，这是她自己报上来的话，一字没改。"),
        ("test:11", "糕饼铺的订单", "4 步推理", "米洛", "集市补给官",
         "远征队的庆功宴要订糕点。图拉把糕饼铺的报价抄了回来，你把总价算清楚再签字。"),
        ("test:63", "信鸽驿站的年费", "6 步推理", "米洛", "集市补给官",
         "阿莉娜给公会订了信鸽驿站，下半年有折扣。账房要一个全年总数，差一枚铜币都不行。"),
    ]
    levels = []
    for i, (task, title, tier, who, role, brief) in enumerate(picks, 1):
        row = rows[task]
        steps = re.findall(r"<<([^=>]+)=[^>]*>>", row["expected"])
        lines = [re.sub(r"<<[^>]*>>", "", line).strip() for line in row["expected"].split("\n") if not line.startswith("####")]
        final = row["expected"].split("#### ")[-1].strip()
        levels.append({
            "id": f"gsm8k-s{i}", "title": title, "pack": "gsm8k", "kind": "ledger", "prompt": row["prompt"],
            "data": {"brief": {"from": who, "role": role, "text": brief}, "tier": tier, "source": source(row, "GSM8K"),
                     "scoring": scoring, "actions": actions, "submit": "最终数字"},
            "answer": row["expected"],
            "hints": [f"参考解的第 {n + 1} 步：{line}" for n, line in enumerate(lines[:-1][:3])] or ["先列出题目给出的每个数量。"],
            "reference": [{"act": "calc", "args": {"expr": s}} for s in steps] + [{"submit": final}],
        })
    write("gsm8k", levels)


def math():
    rows = bundle("math")
    scoring = "官方规则：取最后一个 \\boxed{} 里的答案，按 hendrycks/math 的 is_equiv 做 LaTeX 归一化（统一 \\frac 写法、去掉 \\left \\right、单位与空格）后逐字符比较。它不是符号等价：2/4 不会被当成 1/2。"
    picks = [
        ("5604", "塔底的封印", "Level 1", "Prealgebra", "塔底的门只认一个数。导师把课堂上那道题原样刻在了门上。",
         ["先算括号里的平方差。", "25 − 16 = 9，再求立方。"]),
        ("2636", "回廊的直角", "Level 3", "Geometry", "第二层回廊按一个直角三角形排布。星图抄本上留着这道题，答案要写成分数。",
         ["sin E = 1 说明 E 是直角。", "D 与 F 互余，所以 sin F = cos D。", "用 sin²D + cos²D = 1 求 cos D。"]),
        ("1766", "塔顶的签筒", "Level 5", "Counting & Probability", "塔顶的签筒里有一百支签。守塔人只问一个概率，并且要最简分数。",
         ["用容斥原理数出 2、3、5 的倍数。", "50 + 33 + 20 − 16 − 10 − 6 + 3。", "把 74/100 约到最简。"]),
    ]
    levels = []
    for i, (task, title, tier, subject, brief, hints) in enumerate(picks, 1):
        row = rows[task]
        levels.append({
            "id": f"math-s{i}", "title": title, "pack": "math", "kind": "math", "prompt": row["prompt"],
            "data": {"brief": {"from": "塔灵", "role": "魔法塔的守门者", "text": brief}, "tier": f"{tier} · {subject}",
                     "source": source(row, "MATH"), "scoring": scoring, "actions": [], "submit": "最终答案（LaTeX）"},
            "answer": row["expected"], "hints": hints, "reference": [{"submit": row["expected"]}],
        })
    write("math", levels)


def arc12():
    rows = {(r["upstream_task_id"], r["provenance"]["split"]): r for r in bundle_all("arc12")}
    scoring = "官方规则：每个测试输出必须与参考网格逐格相同（尺寸与颜色都一致）才算对；每个测试输入有两次尝试。"
    picks = [
        ("d037b0a7", "training", "第一段拓印", "ARC-AGI-1 · training", "这块石板保存着旧航路的第一段拓印。石上只有几组刻痕，没有任何文字说明。",
         ["每个有颜色的格子都影响它所在的那一列。", "颜色从原位置一直向下延伸到底。"]),
        ("ca8de6ea", "evaluation", "第二段拓印", "ARC-AGI-1 · evaluation", "第二段拓印的石板更大，回应它的石板却更小。先调好输出的尺寸。",
         ["输出是 3×3，输入是 5×5。", "输入里的非零格子按从上到下、从左到右的顺序读出来。"]),
        ("arc2-28a6681f", "evaluation", "镜殿核心", "ARC-AGI-2 · evaluation", "最后一段拓印来自更新的一代石碑。规则不止一条，三组刻痕要对照着看。",
         ["先看哪种颜色的格子在输出里消失了，数一数消失了多少。", "消失的颜色被重新填进了两道“墙”之间的空隙。", "空隙从下往上填，直到用完。"]),
    ]
    levels = []
    for i, (task, split, title, tier, brief, hints) in enumerate(picks, 1):
        row = rows[(task, split)]
        levels.append({
            "id": f"arc12-s{i}", "title": title, "pack": "arc12", "kind": "arc",
            "prompt": "没有文字规则。观察示例里输入到输出的变化，为测试输入画出输出。",
            "data": {"brief": {"from": "艾琳", "role": "公会导师", "text": brief}, "tier": tier,
                     "source": source(row, "ARC-AGI", task.replace("arc2-", "")), "scoring": scoring, "actions": [],
                     "submit": "每个测试输入的输出网格", "examples": row["public_data"]["examples"], "inputs": row["public_data"]["inputs"]},
            "answer": row["expected"], "hints": hints, "reference": [{"submit": row["expected"]}],
        })
    write("arc12", levels)


def bundle_all(pack):
    return map(json.loads, (DATA / "benchmark-bundles" / f"{pack}.jsonl").open())


def bfcl_file(name, answers=False):
    path = BFCL_DATA / ("possible_answer" if answers else "") / f"BFCL_v4_{name}.json"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        url = f"{BFCL_RAW}/{'possible_answer/' if answers else ''}BFCL_v4_{name}.json"
        with urllib.request.urlopen(url, timeout=60) as response:
            path.write_bytes(response.read())
    return {row["id"]: row for row in map(json.loads, filter(str.strip, path.open()))}


def bfcl():
    scoring = "官方规则（AST 检查）：函数名必须一致；必填参数齐全且没有多余参数；参数类型与函数文档相符；取值落在可接受范围内（字符串忽略大小写与标点）。parallel 类别不要求调用顺序。"
    picks = [
        ("simple_python", "simple_python_2", "量尺的咒文", "simple", "一位学徒在神殿门口问了个问题。祭坛上只有一条咒文，按它的文档把调用写对。",
         ["函数只有一个，注意哪些参数是必填的。", "题目没提到的可选参数可以不填。"]),
        ("multiple", "multiple_18", "史官的三座祭坛", "multiple", "史官的问题只需要一次调用，但面前有三座长得很像的祭坛。读清每座的文档再选。",
         ["三座祭坛分别查战争、领袖和战役。", "问题问的是一场战役的参与者与地点。"]),
        ("parallel_multiple", "parallel_multiple_10", "旅人的两张票", "parallel_multiple", "一位旅人一口气提了两件事。两座祭坛都要用到，日期要按文档规定的格式写。",
         ["一句话里有两个独立的请求，各对应一次调用。", "两次调用的日期是同一天，格式见参数说明。"]),
    ]
    levels = []
    for i, (category, task, title, tier, brief, hints) in enumerate(picks, 1):
        question, truth = bfcl_file(category)[task], bfcl_file(category, True)[task]["ground_truth"]
        calls = [{"name": name, "arguments": {k: v[0] for k, v in params.items() if "" not in v}}
                 for call in truth for name, params in call.items()]
        levels.append({
            "id": f"bfcl-s{i}", "title": title, "pack": "bfcl", "kind": "tools",
            "prompt": question["question"][0][-1]["content"],
            "data": {"brief": {"from": "访客", "role": "来到工具神殿的人", "text": brief}, "tier": tier,
                     "source": {"benchmark": "BFCL v4", "task_id": task, "split": "test", "license": "Apache-2.0", "version": BFCL_COMMIT,
                                "url": f"https://github.com/ShishirPatil/gorilla/blob/{BFCL_COMMIT}/berkeley-function-call-leaderboard/bfcl_eval/data/BFCL_v4_{category}.json",
                                "origin": "upstream"},
                     "scoring": scoring, "actions": [], "submit": "函数调用列表 [{name, arguments}]",
                     "category": category, "question": question["question"], "functions": question["function"]},
            "answer": truth, "hints": hints, "reference": [{"submit": calls}],
        })
    write("bfcl", levels)


if __name__ == "__main__":
    gsm8k()
    math()
    arc12()
    bfcl()
