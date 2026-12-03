"""The GEB harness adapted to Pyodide's disposable worker and virtual filesystem.

The parent JavaScript worker controller enforces a hard timeout per test. There
are no subprocesses, host files, packages fetched on demand or game storage here.
"""
import importlib
import importlib.util
import io
import json
import os
import re
import runpy
import shutil
import sys
import traceback
from decimal import Decimal, InvalidOperation

WORK = os.path.realpath("/tmp/geb-python")
ISOLATION = "browser-worker"
OUTPUT_CAP = 4000


def clip(text, cap=OUTPUT_CAP):
    return text if len(text) <= cap else text[:cap] + "\n…（输出已截断）"


class Output(io.TextIOBase):
    """Bound output while code is running, not only after it returns."""
    def __init__(self):
        self.parts = []
        self.count = 0
        self.truncated = False

    @property
    def encoding(self):
        return "utf-8"

    @property
    def buffer(self):
        return self

    def write(self, text):
        if isinstance(text, bytes):
            text = text.decode("utf-8", "replace")
        remaining = max(0, 16000 - self.count)
        self.parts.append(text[:remaining]) if remaining else None
        self.count += min(remaining, len(text))
        self.truncated |= len(text) > remaining
        return len(text)

    def value(self):
        return "".join(self.parts) + ("\n…（输出已截断）" if self.truncated else "")


def tail(text, lines=14):
    return clip("\n".join(text.strip().split("\n")[-lines:]), 1500)


def same_output(actual, expected):
    a = [line.strip() for line in actual.strip().split("\n")]
    b = [line.strip() for line in expected.strip().split("\n")]
    if len(a) != len(b):
        return False
    for x, y in zip(a, b):
        if x == y:
            continue
        try:
            if [Decimal(t) for t in x.split()] != [Decimal(t) for t in y.split()]:
                return False
        except InvalidOperation:
            return False
    return True


def safe(path):
    target = os.path.realpath(os.path.join(WORK, path))
    if not target.startswith(WORK + os.sep):
        raise ValueError("path escapes the work directory")
    return target


def write_tree(files):
    for path, content in files.items():
        target = safe(path)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target, "w", encoding="utf-8") as handle:
            handle.write(content)


def reset(files):
    os.chdir("/tmp")
    shutil.rmtree(WORK, ignore_errors=True)
    os.makedirs(WORK)
    write_tree(files)
    os.chdir(WORK)
    importlib.invalidate_caches()


def child(callback, stdin="", arguments=None):
    old_io = sys.stdin, sys.stdout, sys.stderr
    old_argv, old_path, old_modules = sys.argv[:], sys.path[:], set(sys.modules)
    output, errors = Output(), Output()
    sys.stdin = io.TextIOWrapper(io.BytesIO(stdin.encode("utf-8")), encoding="utf-8")
    sys.stdout, sys.stderr = output, errors
    sys.argv = arguments or ["solution.py"]
    sys.path.insert(0, WORK)
    sys.dont_write_bytecode = True
    code, value = 0, None
    try:
        value = callback()
    except SystemExit as error:
        code = error.code if isinstance(error.code, int) else 0 if error.code is None else 1
        if code and error.code is not None:
            errors.write(str(error.code))
    except AssertionError:
        code = 1
        traceback.print_exc()
    except BaseException:
        code = 2
        traceback.print_exc()
    finally:
        sys.stdin, sys.stdout, sys.stderr = old_io
        sys.argv, sys.path = old_argv, old_path
        # Match fresh-process imports for each case and prevent repo module state
        # leaking between tests. The entire worker is discarded after this run.
        for name in list(sys.modules):
            module = sys.modules.get(name)
            if name not in old_modules or str(getattr(module, "__file__", "")).startswith(WORK + "/"):
                sys.modules.pop(name, None)
    return code, output.value(), errors.value(), value


def program(source):
    namespace = {"__name__": "__main__", "__file__": "solution.py"}
    exec(compile(source, "solution.py", "exec"), namespace)
    return namespace


def functional(source, entry, args):
    # Match the local harness's standard imports and LeetCode-style annotations.
    namespace = {"__name__": "__main__", "__file__": "solution.py"}
    exec("from typing import *\nimport bisect, collections, functools, heapq, itertools, math, re, string", namespace)
    exec(compile(source, "solution.py", "exec"), namespace)
    holder = namespace.get("Solution")
    function = getattr(holder(), entry) if holder is not None else namespace[entry]
    return function(*args)


def discover(files, target):
    found = []
    for path, content in sorted(files.items()):
        if not re.fullmatch(r"(.*/)?test_\w+\.py", path) or (target and not path.startswith(target.split("::")[0])):
            continue
        for name in re.findall(r"^def (test_\w+)\(", content, re.M):
            identifier = f"{path}::{name}"
            if not target or "::" not in target or target == identifier:
                found.append(identifier)
    return found[:80]


def repo_test(identifier):
    path, _, name = identifier.partition("::")
    spec = importlib.util.spec_from_file_location("geb_test_module", safe(path))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    getattr(module, name)()


def run(request, notify=lambda event: None):
    def event(kind, **fields):
        notify(json.dumps({"type": kind, **fields}, ensure_ascii=False))

    try:
        mode = request["mode"]
        if mode == "script":
            reset(request["files"])
            path = safe(request["path"])
            event("start", index=0)
            code, out, err, _ = child(lambda: runpy.run_path(path, run_name="__main__"), arguments=[request["path"]])
            return {"ok": True, "isolation": ISOLATION, "exit": code, "status": "ok", "stdout": clip(out), "stderr": tail(err, 20)}
        if mode in ("stdin", "functional"):
            tests = request["tests"]
            names = [test["name"] for test in tests]
            files = {"solution.py": request["source"]}
        elif mode == "repo":
            files = {**request["files"], **(request.get("overlay") or {})}
            names = request.get("tests")
            if names is None:
                names = discover(files, request.get("target") or "")
            names = names[:80]
        else:
            raise ValueError("unknown mode")
        event("plan", names=names)
        results = []
        for index, name in enumerate(names):
            reset(files)
            event("start", index=index)
            if mode == "repo":
                code, out, err, _ = child(lambda: repo_test(name))
                result = {"name": name, "status": "pass" if code == 0 else "fail" if code == 1 else "error", "message": tail(err) if code else "", "stdout": clip(out, 800)}
            else:
                test = tests[index]
                if mode == "functional":
                    code, out, err, value = child(lambda: functional(request["source"], request["entry"], test["args"]))
                    shown_input = json.dumps(test["args"], ensure_ascii=False)
                    expected = json.dumps(test["output"], ensure_ascii=False)
                    # JSON conversion follows the local subprocess protocol.
                    try:
                        actual = json.dumps(value, ensure_ascii=False) if not code else out
                        passed = not code and json.loads(actual) == test["output"]
                    except (TypeError, ValueError):
                        passed, actual = False, out
                else:
                    code, out, err, _ = child(lambda: program(request["source"]), test["input"])
                    shown_input, expected, actual = test["input"], test["output"], out
                    passed = not code and same_output(out, test["output"])
                result = {"name": name, "status": "pass" if passed else "error" if code else "fail", "input": clip(shown_input, 1200), "expected": clip(expected, 1200), "actual": clip(actual, 1200), "message": tail(err) if code else ""}
            results.append(result)
            event("case", index=index, result=result)
        return {"ok": True, "isolation": ISOLATION, "tests": results}
    except Exception as error:
        return {"ok": False, "isolation": ISOLATION, "error": f"{type(error).__name__}: {error}"[:300]}
