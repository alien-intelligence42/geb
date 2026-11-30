#!/usr/bin/env python3
"""Import complete pinned public benchmark question sets into the local catalog.

Raw data and answers stay in gitignored data/. No upstream code is executed.
Environment benchmarks are readable catalog entries until their runner is installed.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import venv
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
PACKS = ["gsm8k", "math", "arc12", "arc3", "osworld", "swebench", "webarena", "bfcl", "gaia", "livecodebench"]
PINS = {
    "gsm8k": ("openai/grade-school-math", "3101c7d5072418e28b9008a6636bde82a006892c", "MIT"),
    "arc1": ("fchollet/ARC-AGI", "399030444e0ab0cc8b4e199870fb20b863846f34", "Apache-2.0"),
    "arc2": ("arcprize/ARC-AGI-2", "f3283f727488ad98fe575ea6a5ac981e4a188e49", "Apache-2.0"),
    "osworld": ("xlang-ai/OSWorld", "98c0c7082d428ab7c713446b7e740b9c502374d9", "Apache-2.0"),
    "webarena": ("web-arena-x/webarena", "dce04686a56253aefba7b18a4fa0937cf1dc987b", "Apache-2.0"),
    "bfcl": ("ShishirPatil/gorilla", "6ea57973c7a6097fd7c5915698c54c17c5b1b6c8", "Apache-2.0"),
    "math": ("qwedsacf/competition_math", "e839825f9ec5c6cfa585c654a59610969ec13993", "MIT"),
    "swebench": ("princeton-nlp/SWE-bench_Verified", "c104f840cc67f8b6eec6f759ebc8b2693d585d4a", "MIT"),
    "livecodebench": ("lighteval/code_generation_lite", "89e5fc5c2a8e748f50e95bc7235fab2372d49bfa", "See upstream dataset card"),
    "gaia": ("gaia-benchmark/GAIA", "682dd723ee1e1697e00360edccf2366dc8418dd9", "See gated dataset terms"),
}
ARC_PROMPT = "观察所有示例，为每个测试输入绘制输出。输出尺寸需要自行确定，颜色范围为 0–9。一次提交包含全部测试输出；本地协议采用最多 3 次完整提交，不宣称官方兼容成绩。"


def digest(value):
    if not isinstance(value, bytes):
        value = value.encode() if isinstance(value, str) else json.dumps(value, sort_keys=True, ensure_ascii=False).encode()
    return hashlib.sha256(value).hexdigest()


class SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        redirected = super().redirect_request(req, fp, code, msg, headers, newurl)
        destination = urllib.parse.urlsplit(newurl)
        if redirected is not None and not (destination.scheme == "https" and destination.hostname == "huggingface.co" and destination.port in (None, 443)):
            redirected.remove_header("Authorization")
        return redirected


OPENER = urllib.request.build_opener(SafeRedirect())


def request(url, headers=None):
    headers = {"User-Agent": "GEB-benchmark-importer/1", **(headers or {})}
    # Only send an explicitly supplied HF token to Hugging Face, never to GitHub.
    if url.startswith("https://huggingface.co/") and os.environ.get("HF_TOKEN"):
        headers["Authorization"] = "Bearer " + os.environ["HF_TOKEN"]
    for attempt in range(4):
        try:
            return OPENER.open(urllib.request.Request(url, headers=headers), timeout=90)
        except urllib.error.HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504) or attempt == 3:
                raise
            time.sleep(attempt + 1)


def fetch(url, path, maximum=256 * 1024 * 1024):
    """Atomic, bounded downloads; cached content must match its saved checksum."""
    path = Path(path)
    checksum = path.with_name(path.name + ".sha256")
    if path.exists():
        content = path.read_bytes()
        if not checksum.exists() or checksum.read_text().strip() != digest(content):
            raise ValueError(f"Cached source has no valid checksum: {path}")
        return content
    with request(url) as response:
        content = response.read(maximum + 1)
    if len(content) > maximum:
        raise ValueError(f"Source exceeds download limit: {url}")
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".download")
    temporary.write_bytes(content)
    temporary.replace(path)
    checksum.write_text(digest(content) + "\n")
    return content


def cache(pack):
    return DATA / "benchmark-upstream" / pack / PINS[pack][1]


def gh(pack, path):
    repo, revision, _ = PINS[pack]
    return fetch(f"https://raw.githubusercontent.com/{repo}/{revision}/{path}", cache(pack) / path)


def hf(pack, path):
    repo, revision, _ = PINS[pack]
    return fetch(f"https://huggingface.co/datasets/{repo}/resolve/{revision}/{path}", cache(pack) / path)


def provenance(pack, path, split, huggingface=False):
    repo, revision, license_name = PINS[pack]
    if huggingface:
        base = f"https://huggingface.co/datasets/{repo}/blob/{revision}"
        license_path = "README.md"
    else:
        base = f"https://github.com/{repo}/blob/{revision}"
        license_path = "LICENSE"
    return {"source_url": f"{base}/{path}", "upstream_version": revision,
            "license": license_name, "license_url": f"{base}/{license_path}",
            "split": split, "origin": "upstream"}


def task(pack, source_id, prompt, meta, raw, kind="catalog", expected=None, title=None, context=None, requirements=None, task_id=None):
    public = {}
    if context:
        public["context"] = context if isinstance(context, str) else json.dumps(context, ensure_ascii=False, indent=2)
    if requirements:
        public["requirements"] = requirements
    identifier = re.sub(r"[^A-Za-z0-9_-]", "-", str(source_id))
    return {"id": task_id or f"{pack}-{meta['split']}-{identifier[:75]}-{digest(raw)[:8]}",
            "pack": pack, "title": title or f"{pack.upper()} · {source_id}",
            "upstream_task_id": str(source_id), "provenance": meta,
            "source_sha256": digest(raw), "kind": kind, "prompt": prompt,
            "public_data": public, "expected": expected}


def tree(pack):
    repo, revision, _ = PINS[pack]
    data = json.loads(fetch(f"https://api.github.com/repos/{repo}/git/trees/{revision}?recursive=1", cache(pack) / "tree.json"))
    if data.get("truncated"):
        raise ValueError("Upstream tree was truncated")
    return [item["path"] for item in data["tree"] if item["type"] == "blob"]


def download_many(pack, paths):
    with ThreadPoolExecutor(max_workers=8) as pool:
        return list(pool.map(lambda path: (path, gh(pack, path)), paths))


def gsm8k():
    gh("gsm8k", "LICENSE")
    tasks = []
    for split, source_split in [("training", "train"), ("test", "test")]:
        path = f"grade_school_math/data/{source_split}.jsonl"
        for index, line in enumerate(gh("gsm8k", path).decode().splitlines()):
            if not line.strip():
                continue
            row = json.loads(line)
            tasks.append(task("gsm8k", f"{split}:{index}", row["question"], provenance("gsm8k", path, split), line,
                              kind="gsm8k", expected=row["answer"], title=f"GSM8K · {split} #{index}",
                              task_id=f"gsm8k-{split}-{index:05}-{digest(line)[:8]}"))
    return tasks, "全部公开 train/test；原训练样例 ID 保持不变。"


def arc12():
    tasks, covered = [], {}
    for edition in ["arc1", "arc2"]:
        repo, revision, _ = PINS[edition]
        archive = fetch(f"https://codeload.github.com/{repo}/zip/{revision}", cache(edition) / "source.zip")
        with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
            count = 0
            for name in sorted(bundle.namelist()):
                if name.count("/") == 1 and name.endswith("/LICENSE"):
                    (cache(edition) / "LICENSE").write_bytes(bundle.read(name))
                match = re.search(r"/data/(training|evaluation)/([a-f0-9]+)\.json$", name)
                if not match:
                    continue
                count += 1
                split, source_id = match.groups()
                raw = bundle.read(name)
                row = json.loads(raw)
                original = source_id if edition == "arc1" else "arc2-" + source_id
                entry = task("arc12", original, ARC_PROMPT, provenance(edition, f"data/{split}/{source_id}.json", split), raw,
                             kind="arc", expected=[x["output"] for x in row["test"]],
                             title=f"ARC · {source_id}" if edition == "arc1" else f"ARC-AGI-2 · {source_id}",
                             task_id=f"arc12-{split}-{original}-{digest(raw)[:8]}")
                entry["public_data"] = {"examples": row["train"], "inputs": [x["input"] for x in row["test"]]}
                tasks.append(entry)
            covered[edition] = {"source_tasks": count}
            if count != {"arc1": 800, "arc2": 1120}[edition]:
                raise ValueError(f"Incomplete pinned {edition} archive: {count} tasks")
    return tasks, f"ARC-AGI-1 全部 {covered['arc1']['source_tasks']} 题，ARC-AGI-2 全部 {covered['arc2']['source_tasks']} 题；保留每个上游题目 ID 和版本。"


def parquet_rows(pack, path, columns=None):
    import pyarrow.parquet as pq
    return pq.read_table(io.BytesIO(hf(pack, path)), columns=columns).to_pylist()


def boxed(solution):
    positions = [solution.rfind(marker) for marker in ("\\boxed{", "\\fbox{")]
    start = max(positions)
    if start < 0:
        return None
    start = solution.index("{", start) + 1
    depth = 1
    for index in range(start, len(solution)):
        backslashes = 0
        previous = index - 1
        while previous >= 0 and solution[previous] == "\\":
            backslashes += 1
            previous -= 1
        if backslashes % 2:
            continue
        if solution[index] == "{":
            depth += 1
        elif solution[index] == "}":
            depth -= 1
            if not depth:
                return solution[start:index].strip() or None
    return None


def math():
    hf("math", "README.md")
    path = "data/train-00000-of-00001-7320a6f3aba8ebd2.parquet"
    tasks = []
    for index, row in enumerate(parquet_rows("math", path)):
        answer = boxed(row["solution"])
        entry = task("math", str(index), row["problem"], provenance("math", path, "training", True), row,
                     kind="math" if answer else "catalog", expected=answer,
                     title=f"MATH · {row['type']} · {row['level']} · #{index}")
        if answer is None:
            entry["public_data"]["requirements"] = "原始解答缺少可提取的最终 boxed 答案；本题可阅读，尚无本地验证器。"
        tasks.append(entry)
    if len(tasks) != 12500:
        raise ValueError(f"Expected all 12500 MATH questions, received {len(tasks)}")
    return tasks, "官方 README 指向此公开数据源；12500 题在其 train 切分中合并发布，不冒充原始 train/test 划分。"


def osworld():
    gh("osworld", "LICENSE")
    paths = [p for p in tree("osworld") if p.startswith("evaluation_examples/examples/") and p.endswith(".json")]
    tasks = []
    for path, raw in download_many("osworld", paths):
        row = json.loads(raw)
        tasks.append(task("osworld", row["id"], row["instruction"], provenance("osworld", path, "test"), raw,
                          context={k: row[k] for k in ("snapshot", "related_apps", "source") if k in row},
                          requirements="需要 OSWorld 桌面镜像、应用和原生验证器；当前可阅读完整题目。"))
    return tasks, "全部公开 evaluation_examples/examples 任务；桌面执行环境尚未接入。"


def webarena():
    gh("webarena", "LICENSE")
    path = "config_files/test.raw.json"
    rows = json.loads(gh("webarena", path))
    return [task("webarena", str(row["task_id"]), row["intent"], provenance("webarena", path, "test"), row,
                 context={k: row[k] for k in ("sites", "start_url", "require_login") if k in row},
                 requirements="需要 WebArena 网站集群、账号和原生浏览器验证器；占位域名来自原始题库。") for row in rows], "全部公开 test.raw.json 任务；未将参考答案或评测目标发给浏览器。"


def swebench():
    hf("swebench", "README.md")
    path = "data/test-00000-of-00001.parquet"
    rows = parquet_rows("swebench", path)
    return [task("swebench", row["instance_id"], row["problem_statement"], provenance("swebench", path, "test", True), row,
                 title=f"SWE-bench Verified · {row['instance_id']}",
                 context={k: row[k] for k in ("repo", "base_commit", "version", "created_at") if k in row},
                 requirements="需要对应代码仓库、隔离容器和官方测试；当前可阅读 issue，参考 patch 不公开。") for row in rows], "SWE-bench Verified 全部 500 个实例；不混入完整版或 Lite 重复题。"


def bfcl():
    gh("bfcl", "LICENSE")
    paths = [p for p in tree("bfcl") if re.fullmatch(r"berkeley-function-call-leaderboard/bfcl_eval/data/BFCL_v4_[^/]+\.json", p)]
    if len(paths) != 20:
        raise ValueError(f"Expected 20 pinned BFCL data/index files, received {len(paths)}")
    tasks = []
    format_sensitivity = []
    for path, raw in download_many("bfcl", paths):
        if path.endswith("BFCL_v4_format_sensitivity.json"):
            format_sensitivity = [identifier for identifiers in json.loads(raw).values() for identifier in identifiers]
            continue
        for line in raw.decode().splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            questions = row.get("question", [])
            prompt = json.dumps(questions, ensure_ascii=False, indent=2)
            tasks.append(task("bfcl", row["id"], prompt, provenance("bfcl", path, "test"), line,
                              title=f"BFCL v4 · {row['id']}",
                              context={k: row[k] for k in ("function", "involved_classes", "scenario", "initial_config") if k in row},
                              requirements="需要 BFCL 官方 AST、执行或多轮工具环境验证器；当前展示原始问题与工具定义。"))
    identifiers = {entry["upstream_task_id"] for entry in tasks}
    if not set(format_sensitivity) <= identifiers:
        raise ValueError("BFCL format sensitivity index refers to missing questions")
    return tasks, f"BFCL v4 全部 {len(paths) - 1} 类别原始题库及 format sensitivity 的 {len(format_sensitivity)} 个引用，索引引用不重复计题。"


class HttpRangeFile(io.RawIOBase):
    """Read Parquet footer/selected public columns without downloading private tests."""
    def __init__(self, url):
        super().__init__()
        self.url, self.position = url, 0
        with request(url, {"Range": "bytes=0-0"}) as response:
            content_range = response.headers.get("Content-Range", "")
            if response.status != 206 or "/" not in content_range:
                raise ValueError("Source does not support bounded range reads")
            self.size = int(content_range.rsplit("/", 1)[1])

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.position

    def seek(self, offset, whence=0):
        self.position = offset if whence == 0 else self.position + offset if whence == 1 else self.size + offset
        return self.position

    def read(self, count=-1):
        count = self.size - self.position if count < 0 else min(count, self.size - self.position)
        if count <= 0:
            return b""
        if count > 16 * 1024 * 1024:
            raise ValueError("Refusing to fetch a large/private Parquet column")
        with request(self.url, {"Range": f"bytes={self.position}-{self.position + count - 1}"}) as response:
            if response.status != 206:
                raise ValueError("Range request unexpectedly returned full file")
            expected_range = f"bytes {self.position}-{self.position + count - 1}/{self.size}"
            if response.headers.get("Content-Range") != expected_range:
                raise ValueError("Parquet response did not match the requested byte range")
            data = response.read(count + 1)
        if len(data) != count:
            raise ValueError("Incomplete Parquet range response")
        self.position += count
        return data


def livecodebench():
    import pyarrow.parquet as pq
    hf("livecodebench", "README.md")
    repo, revision, _ = PINS["livecodebench"]
    columns = ["question_title", "question_content", "platform", "question_id", "contest_id", "contest_date", "starter_code", "difficulty", "public_test_cases"]
    tasks = []
    for index in range(9):
        path = f"release_latest/test-{index:05}-of-00009.parquet"
        prepared = cache("livecodebench") / f"public-{index}.json"
        if prepared.exists():
            rows = json.loads(fetch("", prepared))
        else:
            url = f"https://huggingface.co/datasets/{repo}/resolve/{revision}/{path}"
            with HttpRangeFile(url) as stream:
                rows = pq.ParquetFile(stream).read(columns=columns, use_threads=False).to_pylist()
            content = json.dumps(rows, ensure_ascii=False).encode()
            prepared.parent.mkdir(parents=True, exist_ok=True)
            prepared.write_bytes(content)
            prepared.with_name(prepared.name + ".sha256").write_text(digest(content) + "\n")
        for row in rows:
            source_id = f"{row['platform']}-{row['question_id']}"
            tasks.append(task("livecodebench", source_id, row["question_content"], provenance("livecodebench", path, "test", True), row,
                              title=f"LiveCodeBench · {row['question_title']}",
                              context={key: row[key] for key in columns if key not in ("question_content", "question_title")},
                              requirements="需要隔离代码执行器和官方测试；当前仅取公开题干列，未下载私有测试列。"))
    if len(tasks) != 1055:
        raise ValueError(f"Expected all 1055 release_v6 questions, received {len(tasks)}")
    return tasks, "release_v6 共 1055 题，使用 Hugging Face lighteval 的固定 Parquet 转存，保留其来源信息；仅下载公开列。"


def gaia():
    tasks = []
    for split in ["validation", "test"]:
        path = f"2023/{split}/metadata.parquet"
        rows = parquet_rows("gaia", path)
        for row in rows:
            tasks.append(task("gaia", row["task_id"], row["Question"], provenance("gaia", path, split, True), row,
                              context={k: row[k] for k in ("Level", "file_name", "file_path") if k in row},
                              requirements="需要 GAIA 附件和研究工具；目录不公开参考答案。"))
    return tasks, "已使用用户授权访问 GAIA 完整题目元数据；附件需由授权数据源获取。"


def arc3():
    manifest = DATA / "arc3/manifest.json"
    if not manifest.exists():
        return [], "尚未安装 ARC-AGI-3 原生交互环境。"
    lock = json.loads(manifest.read_text())
    discovery = lock.get("discovery", {})
    detail = f"已发现 {discovery['public_count']} 个公开环境。" if discovery.get("public_count") is not None else ""
    if discovery.get("status") == "partial":
        detail += " 部分环境尚未完成下载或离线验证；详见 ARC-AGI-3 环境目录。"
    return [], f"{len(lock['games'])} 个已锁定原生环境在 ARC-AGI-3 专用入口；每个环境的关卡由官方引擎提供。{detail}"


def write_report(report):
    path = DATA / "benchmark-import-report.json"
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    temporary.replace(path)


def ensure_parquet_reader():
    try:
        import pyarrow
        if pyarrow.__version__ == "19.0.1":
            return
    except ImportError:
        pass
    environment = DATA / "benchmark-importer"
    python = environment / "bin/python"
    if not python.exists():
        print("Installing the project-local benchmark reader...", flush=True)
        venv.EnvBuilder(with_pip=True).create(environment)
    subprocess.run([str(python), "-m", "pip", "install", "--disable-pip-version-check", "-r", str(ROOT / "scripts/benchmark-requirements.txt")], check=True)
    os.execv(str(python), [str(python), str(Path(__file__).resolve()), *sys.argv[1:]])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--packs", nargs="+", choices=PACKS, default=PACKS)
    parser.add_argument("--prepare-only", action="store_true", help="prepare complete JSONL bundles without invoking the Rust importer")
    parser.add_argument("--verify", action="store_true", help="verify one correct/incorrect submission per playable kind using the Worker")
    args = parser.parse_args()
    DATA.mkdir(exist_ok=True)
    if set(args.packs) & {"math", "swebench", "gaia", "livecodebench"}:
        ensure_parquet_reader()
    report_path = DATA / "benchmark-import-report.json"
    report = json.loads(report_path.read_text()) if report_path.exists() else {"schema_version": 1, "sources": []}
    sources = {entry["pack"]: entry for entry in report["sources"]}
    if not args.prepare_only:
        subprocess.run(["cargo", "build", "-q", "-p", "geb-cli"], cwd=ROOT, check=True)
    failures = []
    for pack in args.packs:
        print(f"Preparing complete {pack} catalog...", flush=True)
        revision = PINS.get(pack, (None, None, None))[1]
        entry = {"pack": pack, "status": "failed", "imported": 0, "playable": 0, "reason": "", "revisions": [revision] if revision else [], "splits": {},
                 "source_url": (f"https://huggingface.co/datasets/{PINS[pack][0]}" if pack in ("math", "swebench", "gaia", "livecodebench") else f"https://github.com/{PINS[pack][0]}") if pack in PINS else "https://arcprize.org/"}
        try:
            tasks, reason = globals()[pack]()
            if pack != "arc3" and not tasks:
                raise ValueError("No source questions found; refusing to report an empty catalog as complete")
            if len({item["id"] for item in tasks}) != len(tasks):
                raise ValueError("Source adapter produced duplicate task IDs; refusing to overcount the catalog")
            expected_count = {"gsm8k": 8792, "math": 12500, "arc12": 1920, "osworld": 368, "swebench": 500, "webarena": 812, "bfcl": 4696, "livecodebench": 1055}.get(pack)
            if expected_count is not None and len(tasks) != expected_count:
                raise ValueError(f"Expected {expected_count} pinned {pack} questions, received {len(tasks)}")
            if pack == "arc12":
                entry["revisions"] = [PINS["arc1"][1], PINS["arc2"][1]]
            bundle = DATA / "benchmark-bundles" / f"{pack}.jsonl"
            bundle.parent.mkdir(parents=True, exist_ok=True)
            bundle.write_text("".join(json.dumps(t, ensure_ascii=False) + "\n" for t in tasks))
            if tasks and not args.prepare_only:
                subprocess.run([str(ROOT / "target/debug/geb-cli"), "import", "bundle", str(bundle), "--output", str(DATA / "tasks")], cwd=ROOT, check=True)
            for item in tasks:
                split = item["provenance"]["split"]
                entry["splits"][split] = entry["splits"].get(split, 0) + 1
            entry.update(status="prepared" if args.prepare_only else "complete", imported=len(tasks), playable=sum(t["kind"] != "catalog" for t in tasks), reason=reason)
            if pack == "arc3":
                manifest = DATA / "arc3/manifest.json"
                entry["status"] = "native" if manifest.exists() else "blocked"
                if manifest.exists():
                    lock = json.loads(manifest.read_text())
                    entry["native_environments"] = len(lock["games"])
                    entry["public_environments"] = lock.get("discovery", {}).get("public_count")
                    if lock.get("discovery", {}).get("status") == "partial":
                        entry["status"] = "partial"
            print(f"{pack}: {entry['imported']} questions, {entry['playable']} playable. {reason}", flush=True)
        except Exception as error:
            entry["reason"] = str(error)
            if pack == "gaia" and isinstance(error, urllib.error.HTTPError) and error.code in (401, 403):
                entry.update(status="blocked", reason="GAIA 官方数据集需要用户接受访问条款并授权访问；当前尚未导入。")
            else:
                failures.append(pack)
            print(f"{pack}: {entry['status']}: {entry['reason']}", file=sys.stderr, flush=True)
        sources[pack] = entry
        report["sources"] = [sources[p] for p in PACKS if p in sources]
        write_report(report)
    if args.verify and not args.prepare_only:
        subprocess.run(["cargo", "build", "-q", "-p", "geb-worker"], cwd=ROOT, check=True)
        seen = set()
        for path in sorted((DATA / "tasks").glob("*.json")):
            item = json.loads(path.read_text())
            if item["kind"] == "catalog" or item["kind"] in seen:
                continue
            for answer, success in [(item["expected"], True), ("deliberately incorrect", False)]:
                result = subprocess.run([str(ROOT / "target/debug/geb-worker"), "evaluate"], input=json.dumps({"protocol_version": "1", "task": item, "answer": answer}), capture_output=True, text=True, check=True, timeout=5)
                assert json.loads(result.stdout)["success"] == success
            seen.add(item["kind"])
        print("Worker verified kinds: " + ", ".join(sorted(seen)), flush=True)
    if failures:
        raise SystemExit("Incomplete downloads/imports: " + ", ".join(failures))
    print("Catalog ready. Restart the server to load all questions.")


if __name__ == "__main__":
    main()
