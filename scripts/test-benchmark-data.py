#!/usr/bin/env python3
"""Offline regression tests for full-catalog adapters and import reporting.

Run: python3 -B scripts/test-benchmark-data.py
No network, credentials, benchmark downloads, or Rust processes are required.
"""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import patch
import urllib.request
import zipfile

sys.dont_write_bytecode = True
SPEC = importlib.util.spec_from_file_location("benchmark_importer", Path(__file__).with_name("fetch-benchmark-data.py"))
IMPORTER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(IMPORTER)
PRIVATE = "PRIVATE_REFERENCE_MUST_NOT_REACH_PLAYER"


def encoded(value):
    return json.dumps(value).encode()


class ImporterTestCase(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="geb-import-test-")
        self.addCleanup(self.temp.cleanup)
        self.data = Path(self.temp.name)
        self.data_patch = patch.object(IMPORTER, "DATA", self.data)
        self.data_patch.start()
        self.addCleanup(self.data_patch.stop)
        # An accidental unmocked network operation fails immediately.
        self.network = patch.object(IMPORTER.OPENER, "open", side_effect=AssertionError("Tests must not access the network"))
        self.network.start()
        self.addCleanup(self.network.stop)

    def assert_public(self, task, prompt=None):
        public = {key: task[key] for key in ("title", "prompt", "public_data", "provenance")}
        self.assertNotIn(PRIVATE, json.dumps(public))
        self.assertNotIn("expected", task["public_data"])
        if task["kind"] == "catalog":
            self.assertIsNone(task["expected"])
            self.assertLessEqual(set(task["public_data"]), {"context", "requirements"})
        if prompt is not None:
            self.assertEqual(task["prompt"], prompt)


class AdapterTests(ImporterTestCase):
    def test_environment_adapters_select_public_fields(self):
        os_row = {"id": "os-1", "instruction": "Open the report", "snapshot": "desktop", "related_apps": ["browser"], "source": "https://example.org/task", "evaluator": {"expected": PRIVATE}, "config": [{"answer": PRIVATE}]}
        os_path = "evaluation_examples/examples/browser/1.json"
        with patch.object(IMPORTER, "gh", return_value=b"license"), patch.object(IMPORTER, "tree", return_value=[os_path]), patch.object(IMPORTER, "download_many", return_value=[(os_path, encoded(os_row))]):
            tasks, _ = IMPORTER.osworld()
        self.assertEqual(len(tasks), 1)
        self.assert_public(tasks[0], os_row["instruction"])
        self.assertIn("desktop", tasks[0]["public_data"]["context"])

        web_row = {"task_id": 1, "intent": "Find the report", "sites": ["shopping"], "start_url": "http://site.local", "require_login": True, "eval": {"reference_answers": PRIVATE}}
        with patch.object(IMPORTER, "gh", side_effect=lambda pack, path: b"license" if path == "LICENSE" else encoded([web_row])):
            tasks, _ = IMPORTER.webarena()
        self.assert_public(tasks[0], web_row["intent"])

        swe_row = {"instance_id": "repo-1", "problem_statement": "Fix the report", "repo": "owner/repo", "base_commit": "abc", "patch": PRIVATE, "test_patch": PRIVATE, "FAIL_TO_PASS": [PRIVATE]}
        with patch.object(IMPORTER, "hf", return_value=b"card"), patch.object(IMPORTER, "parquet_rows", return_value=[swe_row]):
            tasks, _ = IMPORTER.swebench()
        self.assert_public(tasks[0], swe_row["problem_statement"])
        self.assertIn("owner/repo", tasks[0]["public_data"]["context"])

        gaia_row = {"task_id": "gaia-1", "Question": "Research the report", "Level": "2", "file_name": "report.pdf", "Final answer": PRIVATE, "Annotator Metadata": {"Steps": PRIVATE}}
        with patch.object(IMPORTER, "parquet_rows", return_value=[gaia_row]):
            tasks, _ = IMPORTER.gaia()
        self.assertEqual({t["provenance"]["split"] for t in tasks}, {"validation", "test"})
        for item in tasks:
            self.assert_public(item, gaia_row["Question"])

    def bfcl_files(self, reference="simple_0"):
        base = "berkeley-function-call-leaderboard/bfcl_eval/data/"
        row = {"id": "simple_0", "question": [[{"role": "user", "content": "Find a report"}]], "function": [{"name": "find", "description": "Find a public report"}], "initial_config": {"directory": "reports"}, "ground_truth": PRIVATE, "answer": PRIVATE, "evaluation": PRIVATE}
        return [(base + f"BFCL_v4_category_{i}.json", encoded({**row, "id": f"simple_{i}"}) + b"\n") for i in range(19)] + [(base + "BFCL_v4_format_sensitivity.json", encoded({"json": [reference]}))]

    def test_bfcl_index_is_not_an_extra_question_and_answers_stay_private(self):
        files = self.bfcl_files()
        with patch.object(IMPORTER, "gh", return_value=b"license"), patch.object(IMPORTER, "tree", return_value=[p for p, _ in files]), patch.object(IMPORTER, "download_many", return_value=files):
            tasks, _ = IMPORTER.bfcl()
        self.assertEqual(len(tasks), 19)
        for item in tasks:
            self.assert_public(item)
        self.assertIn("Find a report", tasks[0]["prompt"])
        self.assertIn('"name": "find"', tasks[0]["public_data"]["context"])
        missing = self.bfcl_files("missing_question")
        with patch.object(IMPORTER, "gh", return_value=b"license"), patch.object(IMPORTER, "tree", return_value=[p for p, _ in missing]), patch.object(IMPORTER, "download_many", return_value=missing):
            with self.assertRaisesRegex(ValueError, "missing questions"):
                IMPORTER.bfcl()

    def test_math_boxed_braces_and_unscorable_questions_are_preserved(self):
        self.assertEqual(IMPORTER.boxed(r"Work \boxed{3}; final \boxed{\frac{1}{2}}"), r"\frac{1}{2}")
        self.assertEqual(IMPORTER.boxed(r"\boxed{\left\{1,2\right.}"), r"\left\{1,2\right.")
        self.assertIsNone(IMPORTER.boxed(r"\boxed{ }"))
        self.assertIsNone(IMPORTER.boxed(r"\boxed{unfinished"))
        base = {"problem": "A synthetic math question", "type": "Algebra", "level": "Level 1", "solution": PRIVATE + r" \boxed{\frac{1}{2}}"}
        rows = [base, {**base, "solution": PRIVATE + r" \boxed{ }"}, {**base, "solution": PRIVATE}] + [base] * 12497
        with patch.object(IMPORTER, "hf", return_value=b"card"), patch.object(IMPORTER, "parquet_rows", return_value=rows):
            tasks, _ = IMPORTER.math()
        self.assertEqual(len(tasks), 12500)
        self.assertEqual(tasks[0]["expected"], r"\frac{1}{2}")
        for item in tasks[:3]:
            self.assert_public(item, base["problem"])
        for item in tasks[1:3]:
            self.assertEqual(item["kind"], "catalog")
            self.assertIsNone(item["expected"])

    def test_gsm8k_keeps_every_split_and_reference_only_in_expected(self):
        row = {"question": "A synthetic arithmetic question", "answer": PRIVATE + " #### 12"}
        with patch.object(IMPORTER, "gh", side_effect=lambda pack, path: b"license" if path == "LICENSE" else encoded(row) + b"\n"):
            tasks, _ = IMPORTER.gsm8k()
        self.assertEqual({t["provenance"]["split"] for t in tasks}, {"training", "test"})
        self.assertEqual(len({t["id"] for t in tasks}), 2)
        for item in tasks:
            self.assert_public(item, row["question"])
            self.assertEqual(item["expected"], row["answer"])

    def test_arc_preserves_every_upstream_id_even_when_content_matches(self):
        def archive(count):
            output = io.BytesIO()
            with zipfile.ZipFile(output, "w") as bundle:
                for index in range(count):
                    digits = [int(c) for c in f"{index:04}"]
                    row = {"train": [{"input": [[1]], "output": [[2]]}], "test": [{"input": [digits], "output": [[9, 8, 7]]}]}
                    bundle.writestr(f"repo/data/training/{index:08x}.json", encoded(row))
            return output.getvalue()
        archives = [archive(800), archive(1120)]
        with patch.object(IMPORTER, "fetch", side_effect=lambda url, path: archives[1] if "ARC-AGI-2" in url else archives[0]):
            tasks, _ = IMPORTER.arc12()
        self.assertEqual(len(tasks), 1920)
        self.assertEqual(len({t["id"] for t in tasks}), 1920)
        first = next(t for t in tasks if t["upstream_task_id"] == "00000000")
        second = next(t for t in tasks if t["upstream_task_id"] == "arc2-00000000")
        self.assertEqual(first["public_data"], second["public_data"])
        self.assertNotEqual(first["id"], second["id"])
        for item in tasks:
            self.assertEqual(item["expected"], [[[9, 8, 7]]])
            self.assertNotIn("[9, 8, 7]", json.dumps(item["public_data"]))
        with patch.object(IMPORTER, "fetch", return_value=archive(1)):
            with self.assertRaisesRegex(ValueError, "Incomplete"):
                IMPORTER.arc12()

    def test_livecodebench_requests_public_columns_and_excludes_private_tests(self):
        requested = []
        index = 0
        def read_columns(columns, use_threads):
            nonlocal index
            requested.append(columns)
            size = 118 if index < 2 else 117
            rows = [{"question_title": "Example", "question_content": "Write a function", "platform": "test", "question_id": str(index * 1000 + i), "contest_id": "contest", "contest_date": "2024-01-01", "starter_code": "def solve():", "difficulty": "easy", "public_test_cases": "public examples", "private_test_cases": PRIVATE, "solution": PRIVATE} for i in range(size)]
            index += 1
            return types.SimpleNamespace(to_pylist=lambda: rows)
        parquet = types.ModuleType("pyarrow.parquet")
        parquet.ParquetFile = lambda stream: types.SimpleNamespace(read=read_columns)
        arrow = types.ModuleType("pyarrow")
        arrow.parquet = parquet
        with patch.dict(sys.modules, {"pyarrow": arrow, "pyarrow.parquet": parquet}), patch.object(IMPORTER, "hf", return_value=b"card"), patch.object(IMPORTER, "HttpRangeFile", side_effect=lambda url: io.BytesIO()):
            tasks, _ = IMPORTER.livecodebench()
        self.assertEqual(len(tasks), 1055)
        self.assertEqual(len(requested), 9)
        for columns in requested:
            self.assertNotIn("private_test_cases", columns)
            self.assertNotIn("solution", columns)
        for item in tasks:
            self.assert_public(item, "Write a function")

    def test_hf_credentials_never_follow_cross_origin_or_http_redirects(self):
        original = urllib.request.Request("https://huggingface.co/datasets/test", headers={"Authorization": "Bearer synthetic-test-token"})
        for destination in ["https://cdn.example.org/file", "http://huggingface.co/file", "https://huggingface.co:444/file"]:
            with self.subTest(destination=destination):
                redirected = IMPORTER.SafeRedirect().redirect_request(original, None, 302, "Found", {}, destination)
                self.assertIsNone(redirected.get_header("Authorization"))
        same_origin = IMPORTER.SafeRedirect().redirect_request(original, None, 302, "Found", {}, "https://huggingface.co/file")
        self.assertEqual(same_origin.get_header("Authorization"), "Bearer synthetic-test-token")

    def test_cache_corruption_is_reported_without_redownloading(self):
        cached = self.data / "source.json"
        cached.write_bytes(b"changed")
        cached.with_name(cached.name + ".sha256").write_text(IMPORTER.digest(b"original"))
        with patch.object(IMPORTER, "request") as request:
            with self.assertRaisesRegex(ValueError, "checksum"):
                IMPORTER.fetch("https://example.org/source", cached)
            request.assert_not_called()

    def test_parquet_range_must_match_requested_offset(self):
        def response(content, content_range):
            stream = io.BytesIO(content)
            stream.status = 206
            stream.headers = {"Content-Range": content_range}
            return stream
        replies = [response(b"a", "bytes 0-0/10"), response(b"wrong", "bytes 3-5/10"), response(b"abc", "bytes 0-2/10")]
        with patch.object(IMPORTER, "request", side_effect=replies) as request:
            with IMPORTER.HttpRangeFile("https://example.org/source.parquet") as stream:
                with self.assertRaisesRegex(ValueError, "requested byte range"):
                    stream.read(3)
                self.assertEqual(stream.tell(), 0)
                self.assertEqual(stream.read(3), b"abc")
                self.assertEqual(stream.tell(), 3)
                self.assertEqual(request.call_args.args[1], {"Range": "bytes=0-2"})


class ReportTests(ImporterTestCase):
    # Main is driven with synthetic normalized tasks; subprocess/network calls
    # are forbidden, so a failed count cannot accidentally import a partial pack.
    def run_main(self, pack, tasks, prepare=True):
        argv = ["importer", "--packs", pack] + (["--prepare-only"] if prepare else [])
        with patch.object(sys, "argv", argv), patch.object(IMPORTER, pack, return_value=(tasks, "fixture source")), patch.object(IMPORTER, "ensure_parquet_reader"), patch.object(IMPORTER.subprocess, "run") as command, contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            error = None
            try:
                IMPORTER.main()
            except SystemExit as raised:
                error = raised
            return error, command

    def fixture(self, index):
        meta = IMPORTER.provenance("webarena", "config_files/test.raw.json", "test")
        return IMPORTER.task("webarena", str(index), "Public fixture", meta, str(index))

    def test_partial_or_duplicate_sources_cannot_be_reported_complete(self):
        for tasks in [[], [self.fixture(0)], [self.fixture(0)] * 812]:
            with self.subTest(size=len(tasks)):
                error, command = self.run_main("webarena", tasks)
                self.assertIsNotNone(error)
                command.assert_not_called()
                report = json.loads((self.data / "benchmark-import-report.json").read_text())
                self.assertEqual(report["sources"][0]["status"], "failed")
                self.assertEqual(report["sources"][0]["imported"], 0)
                self.assertFalse((self.data / "benchmark-bundles/webarena.jsonl").exists())

    def test_repeated_selected_pack_runs_preserve_other_source_reports(self):
        original = {"pack": "gsm8k", "status": "complete", "imported": 8792, "reason": "previous import"}
        report_path = self.data / "benchmark-import-report.json"
        report_path.write_text(json.dumps({"schema_version": 1, "sources": [original]}))
        tasks = [self.fixture(i) for i in range(812)]
        for _ in range(2):
            error, command = self.run_main("webarena", tasks)
            self.assertIsNone(error)
            command.assert_not_called()
        report = json.loads(report_path.read_text())
        self.assertEqual(len(report["sources"]), 2)
        self.assertEqual(report["sources"][0], original)
        prepared = report["sources"][1]
        self.assertEqual(prepared["status"], "prepared")
        self.assertEqual(prepared["imported"], 812)
        self.assertEqual(prepared["splits"], {"test": 812})
        self.assertEqual(len((self.data / "benchmark-bundles/webarena.jsonl").read_text().splitlines()), 812)

    def test_cli_import_failure_never_marks_the_pack_complete(self):
        import subprocess
        tasks = [self.fixture(i) for i in range(812)]
        def command(args, **kwargs):
            if args[0] == "cargo":
                return subprocess.CompletedProcess(args, 0)
            raise subprocess.CalledProcessError(1, args)
        with patch.object(sys, "argv", ["importer", "--packs", "webarena"]), patch.object(IMPORTER, "webarena", return_value=(tasks, "fixture source")), patch.object(IMPORTER.subprocess, "run", side_effect=command), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                IMPORTER.main()
        report = json.loads((self.data / "benchmark-import-report.json").read_text())
        self.assertEqual(report["sources"][0]["status"], "failed")
        self.assertEqual(report["sources"][0]["imported"], 0)


if __name__ == "__main__":
    unittest.main()
