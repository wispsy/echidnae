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
            result = changes.selection([path])
            self.assertEqual(result["runtime"], "true")
            self.assertEqual(result["python"], "true")
            self.assertEqual(len(json.loads(result["browser-matrix"])["include"]), 11)

    def test_assembly_changes_keep_python_and_browser_integration(self):
        result = changes.selection(["packages/python/echidnae-python/src/echidnae/python/interpreter.py"])
        self.assertEqual(result["python"], "true")
        self.assertEqual(result["runtime"], "false")
        rows = json.loads(result["browser-matrix"])["include"]
        self.assertEqual(len(rows), 3)
        self.assertEqual({row["suite"] for row in rows}, {"browser-integration"})

    def test_docs_and_npm_changes_do_not_repeat_unchanged_runtime(self):
        result = changes.selection(["README.md", "packages/javascript/echidnae-python/index.mjs"])
        self.assertEqual(result["runtime"], "false")
        self.assertEqual(result["browser"], "false")
        self.assertEqual(changes.selection([], exhaustive=True)["runtime"], "true")
