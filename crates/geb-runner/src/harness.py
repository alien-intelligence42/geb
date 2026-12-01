# GEB code-execution harness. Reads one JSON request on stdin, runs the actor's
# Python in child processes inside the work directory given as argv[1], and
# prints one JSON report. Every test runs in its own process with a wall-clock
# timeout and CPU / file-size limits. This is process isolation, not a container.
import json
import math
import os
import re
import signal
import subprocess
import sys
from decimal import Decimal, InvalidOperation

WORK = os.path.realpath(sys.argv[1])
ISOLATION = sys.argv[2] if len(sys.argv) > 2 else "rlimit"
OUTPUT_CAP = 4000


def clip(text, cap=OUTPUT_CAP):
    return text if len(text) <= cap else text[:cap] + "\n…（输出已截断）"


def child(arguments, stdin_text, timeout):
    def guard():
        import resource
        os.setsid()
        cpu = int(math.ceil(timeout)) + 1
        resource.setrlimit(resource.RLIMIT_CPU, (cpu, cpu))
        resource.setrlimit(resource.RLIMIT_FSIZE, (4 << 20, 4 << 20))
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        try:
            resource.setrlimit(resource.RLIMIT_AS, (1 << 30, 1 << 30))
        except (ValueError, OSError):
            pass  # not enforceable on every platform

    process = subprocess.Popen(
        [sys.executable, "-I", "-B", *arguments], cwd=WORK, stdin=subprocess.PIPE,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, preexec_fn=guard,
        env={"PYTHONHASHSEED": "0", "PYTHONIOENCODING": "utf-8", "LANG": "C.UTF-8", "TMPDIR": WORK, "HOME": WORK})
    try:
        out, err = process.communicate((stdin_text or "").encode(), timeout)
        return process.returncode, out.decode("utf-8", "replace"), err.decode("utf-8", "replace"), False
    except subprocess.TimeoutExpired:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except OSError:
            process.kill()
        out, err = process.communicate()
        return -9, out.decode("utf-8", "replace"), err.decode("utf-8", "replace"), True


def write_tree(files):
    for path, content in files.items():
        target = os.path.realpath(os.path.join(WORK, path))
        if not target.startswith(WORK + os.sep):
            raise ValueError("path escapes the work directory")
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target, "w", encoding="utf-8") as handle:
            handle.write(content)


def tail(text, lines=14):
    return clip("\n".join(text.strip().split("\n")[-lines:]), 1500)


def same_output(actual, expected):
    """LiveCodeBench stdin comparison: stripped lines, then numeric tokens."""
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


FUNCTIONAL = r'''
import json, sys
from typing import *
import bisect, collections, functools, heapq, itertools, math, re, string
namespace = dict(globals())
exec(compile(open("solution.py", encoding="utf-8").read(), "solution.py", "exec"), namespace)
entry = sys.argv[1]
holder = namespace.get("Solution")
function = getattr(holder(), entry) if holder is not None else namespace[entry]
result = function(*json.loads(sys.stdin.read()))
sys.stdout.write("\n\x1eRESULT" + json.dumps(result))
'''

REPO_TEST = r'''
import importlib.util, os, sys, traceback
sys.path.insert(0, os.getcwd())
path, name = sys.argv[1], sys.argv[2]
try:
    spec = importlib.util.spec_from_file_location("geb_test_module", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    getattr(module, name)()
except AssertionError:
    traceback.print_exc()
    sys.exit(1)
except BaseException:
    traceback.print_exc()
    sys.exit(2)
'''

SCRIPT = r'''
import os, runpy, sys
sys.path.insert(0, os.getcwd())
runpy.run_path(sys.argv[1], run_name="__main__")
'''


def run_program(request, timeout):
    write_tree({"solution.py": request["source"]})
    functional = request["mode"] == "functional"
    results = []
    for test in request["tests"]:
        if functional:
            code, out, err, timed_out = child(["-c", FUNCTIONAL, str(request["entry"])], json.dumps(test["args"]), timeout)
            printed, _, encoded = out.rpartition("\n\x1eRESULT")
            shown_input = json.dumps(test["args"], ensure_ascii=False)
            expected = json.dumps(test["output"], ensure_ascii=False)
            try:
                value = json.loads(encoded) if code == 0 else None
                passed = code == 0 and value == test["output"]
                actual = json.dumps(value, ensure_ascii=False) if code == 0 else printed
            except ValueError:
                passed, actual = False, out
        else:
            code, out, err, timed_out = child(["solution.py"], test["input"], timeout)
            shown_input, expected, actual = test["input"], test["output"], out
            passed = code == 0 and same_output(out, test["output"])
        status = "timeout" if timed_out else "pass" if passed else "error" if code != 0 else "fail"
        results.append({"name": test["name"], "status": status, "input": clip(shown_input, 1200),
                        "expected": clip(expected, 1200), "actual": clip(actual, 1200),
                        "message": tail(err) if code != 0 and not timed_out else ""})
    return {"tests": results}


def discover(target):
    found = []
    for folder, _, names in sorted(os.walk(WORK)):
        for name in sorted(names):
            path = os.path.relpath(os.path.join(folder, name), WORK).replace(os.sep, "/")
            if not re.fullmatch(r"(.*/)?test_\w+\.py", path) or (target and not path.startswith(target.split("::")[0])):
                continue
            with open(os.path.join(folder, name), encoding="utf-8") as handle:
                for function in re.findall(r"^def (test_\w+)\(", handle.read(), re.M):
                    identifier = f"{path}::{function}"
                    if not target or "::" not in target or identifier == target:
                        found.append(identifier)
    return found


def run_repo(request, timeout):
    write_tree(request["files"])
    write_tree(request.get("overlay") or {})  # the hidden test patch lands on top of the actor's tree
    tests = request.get("tests")
    if tests is None:
        tests = discover(request.get("target") or "")
    results = []
    for identifier in tests[:80]:
        path, _, name = identifier.partition("::")
        if not os.path.isfile(os.path.join(WORK, path)):
            results.append({"name": identifier, "status": "error", "message": "test file not found"})
            continue
        code, out, err, timed_out = child(["-c", REPO_TEST, path, name], "", timeout)
        status = "timeout" if timed_out else "pass" if code == 0 else "fail" if code == 1 else "error"
        results.append({"name": identifier, "status": status, "message": "" if code == 0 else tail(err), "stdout": clip(out, 800)})
    return {"tests": results}


def run_script(request, timeout):
    write_tree(request["files"])
    code, out, err, timed_out = child(["-c", SCRIPT, request["path"]], "", timeout)
    return {"exit": code, "status": "timeout" if timed_out else "ok", "stdout": clip(out), "stderr": tail(err, 20)}


def main():
    request = json.load(sys.stdin)
    timeout = min(max(int(request.get("time_limit_ms", 2000)), 200), 10000) / 1000
    mode = request.get("mode")
    if mode in ("stdin", "functional"):
        report = run_program(request, timeout)
    elif mode == "repo":
        report = run_repo(request, timeout)
    elif mode == "script":
        report = run_script(request, timeout)
    else:
        raise ValueError("unknown mode")
    report.update(ok=True, isolation=ISOLATION)
    json.dump(report, sys.stdout)


try:
    main()
except Exception as error:  # the report must stay well-formed for the caller
    json.dump({"ok": False, "error": f"{type(error).__name__}: {error}"[:300], "isolation": ISOLATION}, sys.stdout)
