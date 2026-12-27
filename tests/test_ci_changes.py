"""Check selection must retain changed runtime and assembly coverage."""

import importlib.util
import json
from pathlib import Path
import unittest

SPEC = importlib.util.spec_from_file_location("ci_changes", Path(__file__).resolve().parents[1] / "scripts/ci_changes.py")
changes = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(changes)


class ChangeSelectionTests(unittest.TestCase):
    def test_runtime_and_reference_changes_keep_all_execution_shards(self):
        for path in ["runtime/functions.mjs", "library/operator.py", "tests/fixtures/interpreter/sequences.json"]:
            with self.subTest(path=path):
                result = changes.selection([path])
                self.assert_full_matrix(result)

    def test_manual_and_reusable_workflows_keep_the_full_regression_matrix(self):
        self.assert_full_matrix(changes.selection([], exhaustive=True))

    def assert_full_matrix(self, result):
        for flag in ["runtime", "python", "browser"]:
            self.assertEqual(result[flag], "true")
        node = json.loads(result["interpreter-matrix"])["include"]
        browser = json.loads(result["browser-matrix"])["include"]
        self.assertEqual([(row["suite"], row["shard"], row["shards"]) for row in node],
                         [("interpreter", shard, 5) for shard in range(1, 6)])
        self.assertEqual([(row["suite"], row["shard"], row["shards"]) for row in browser],
                         [("browser-conformance", shard, 10) for shard in range(1, 11)]
                         + [("browser-integration", shard, 3) for shard in range(1, 4)])

    def test_assembly_changes_keep_python_and_browser_integration(self):
        result = changes.selection(["packages/python/echidnae-python/src/echidnae/python/interpreter.py"])
        self.assertEqual(result["python"], "true")
        self.assertEqual(result["runtime"], "false")
        self.assertEqual(json.loads(result["interpreter-matrix"])["include"], [])
        rows = json.loads(result["browser-matrix"])["include"]
        self.assertEqual(len(rows), 3)
        self.assertEqual({row["suite"] for row in rows}, {"browser-integration"})

    def test_docs_and_npm_changes_do_not_repeat_unchanged_runtime(self):
        result = changes.selection(["README.md", "packages/javascript/echidnae-python/index.mjs"])
        self.assertEqual(result["runtime"], "false")
        self.assertEqual(result["browser"], "false")
        self.assertEqual(json.loads(result["interpreter-matrix"])["include"], [])
        self.assertEqual(json.loads(result["browser-matrix"])["include"], [])
