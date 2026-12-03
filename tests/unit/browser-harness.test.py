"""Exercise real bundled code levels against the browser harness semantics."""
import importlib.util
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("browser_harness", ROOT / "apps/web/src/browser-harness.py")
harness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(harness)


def levels(pack):
    return json.loads((ROOT / f"packs/levels/{pack}.json").read_text())


def program_request(level, corrected):
    source = level["data"]["starter_code"]
    if corrected:
        source = next(item["args"]["code"] for item in level["reference"] if item.get("act") == "write")
    tests = [*level["data"]["public_tests"], *level["private"]["tests"]]
    return {"mode": level["data"]["io"], "entry": level["data"].get("entry"), "source": source,
            "tests": [{**test, "name": f"case {index}"} for index, test in enumerate(tests)]}


def repo_request(level, corrected):
    files = dict(level["private"]["files"])
    if corrected:
        for action in level["reference"]:
            if action.get("act") == "replace":
                args = action["args"]
                files[args["path"]] = files[args["path"]].replace(args["old"], args["new"])
    return {"mode": "repo", "files": files, "overlay": level["private"]["test_patch"],
            "tests": level["private"]["FAIL_TO_PASS"] + level["private"]["PASS_TO_PASS"]}


class BrowserHarnessTests(unittest.TestCase):
    def test_five_execution_levels_accept_real_reference_solutions(self):
        for level in levels("livecodebench")[1:] + levels("swebench"):
            with self.subTest(level=level["id"]):
                request = program_request(level, True) if level["kind"] == "code" else repo_request(level, True)
                report = harness.run(request)
                self.assertTrue(report["ok"], report)
                self.assertTrue(report["tests"])
                self.assertTrue(all(case["status"] == "pass" for case in report["tests"]), report)

    def test_five_execution_levels_reject_unfixed_initial_source(self):
        for level in levels("livecodebench")[1:] + levels("swebench"):
            with self.subTest(level=level["id"]):
                request = program_request(level, False) if level["kind"] == "code" else repo_request(level, False)
                report = harness.run(request)
                self.assertTrue(report["ok"], report)
                self.assertTrue(any(case["status"] != "pass" for case in report["tests"]), report)

    def test_visible_repo_discovery_and_independent_imports(self):
        request = repo_request(levels("swebench")[0], True)
        request.update(overlay={}, tests=None, target="tests/")
        report = harness.run(request)
        self.assertGreater(len(report["tests"]), 10)
        self.assertTrue(all(case["status"] == "pass" for case in report["tests"]), report)

    def test_script_uses_virtual_repo_and_captures_exceptions(self):
        report = harness.run({"mode": "script", "path": "repro.py", "files": {
            "helper.py": "value = 42", "repro.py": "from helper import value\nprint(value)\nraise ValueError('repro failure')"}})
        self.assertEqual(report["stdout"], "42\n")
        self.assertNotEqual(report["exit"], 0)
        self.assertIn("repro failure", report["stderr"])

    def test_each_case_gets_fresh_files_and_stdin_buffer(self):
        source = "import os, sys\nassert not os.path.exists('written.txt')\nopen('written.txt','w').write('x')\nprint(int(sys.stdin.buffer.read()) + 1)"
        report = harness.run({"mode": "stdin", "source": source, "tests": [
            {"name": "first", "input": "1", "output": "2"}, {"name": "second", "input": "2", "output": "3"}]})
        self.assertEqual([case["status"] for case in report["tests"]], ["pass", "pass"])

    def test_output_is_bounded_and_directory_escape_rejected(self):
        report = harness.run({"mode": "script", "path": "main.py", "files": {"main.py": "print('x' * 100000)"}})
        self.assertLess(len(report["stdout"]), 4100)
        self.assertIn("截断", report["stdout"])
        report = harness.run({"mode": "script", "path": "main.py", "files": {"../../escape.py": "print('bad')"}})
        self.assertFalse(report["ok"])
        self.assertIn("escapes", report["error"])


if __name__ == "__main__":
    unittest.main()
