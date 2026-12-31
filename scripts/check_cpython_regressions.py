"""Qualify pinned upstream CPython tests against the selected colorsys profile."""

import argparse
import ast
import hashlib
import json
from pathlib import Path
import platform
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runtime"))

from check_library_profiles import run_requests

FIXTURES = ROOT / "tests/fixtures/cpython/3.14.7"
ASSERTIONS = """
class TestCase:
    def assertEqual(self, first, second):
        if first != second:
            raise AssertionError((first, second))

    def assertAlmostEqual(self, first, second):
        if first != second and round(abs(second - first), 7) != 0:
            raise AssertionError((first, second))
"""


def module(name, source, notice, imports=()):
    return {"name": name, "package": False, "source": source, "notice": notice, "imports": list(imports)}


def check(target, channel):
    manifest = json.loads((FIXTURES / "manifest.json").read_bytes())
    if platform.python_implementation() != "CPython" or platform.python_version() != manifest["reference"]:
        raise ValueError("The upstream tests require pinned CPython 3.14.7.")
    files = {name: (FIXTURES / name).read_text(encoding="utf-8") for name in manifest["sha256"]}
    for name, source in files.items():
        if hashlib.sha256(source.encode()).hexdigest() != manifest["sha256"][name]:
            raise ValueError(f"Unexpected upstream bytes for {name}.")
    test_source = files["test_colorsys.py"]
    test_class, = (node for node in ast.parse(test_source).body if isinstance(node, ast.ClassDef))
    upstream_methods = {node.name for node in test_class.body if
                        isinstance(node, ast.FunctionDef) and node.name.startswith("test_")}
    selected, excluded = set(manifest["selected"]), manifest["exclusions"]
    if selected & excluded.keys() or selected | excluded.keys() != upstream_methods:
        raise ValueError("Every upstream test must be selected or have an explicit exclusion.")
    subprocess.run(
        [sys.executable, "-I", "-S", str(FIXTURES / "test_colorsys.py")],
        check=True, capture_output=True, timeout=20,
    )

    notice = files["LICENSE"]
    sources = {
        "original": ROOT / "tests/fixtures/interpreter/colorsys/original.py",
        "reduced": ROOT / "runtime/library/colorsys.py",
    }
    requests = []
    for name in sorted(selected):
        # Appending a driver leaves the upstream test and assertion calls intact.
        app = module("app", test_source + f"\nColorsysTest().{name}()\nprint('passed')\n", notice,
                     ("unittest", "colorsys"))
        for variant, path in sources.items():
            library = module("colorsys", path.read_text(encoding="utf-8"), notice)
            request = {
                "id": f"{name}:{variant}",
                "modules": [app, module("unittest", ASSERTIONS, "Finite assertion adapter."), library],
                "compileOptions": {"languageProfile": "classes-source/1"},
                "options": {"maxSteps": 200000, "maxWork": 30000000},
            }
            if variant == "reduced":
                request["modules"].pop()
                request.update(profile="colorsys-hsv/1", libraries=[library])
            requests.append(request)

    host, observed = run_requests(target, channel, requests)
    if sorted(item["id"] for item in observed) != sorted(item["id"] for item in requests):
        raise ValueError("Upstream comparison omitted or duplicated a case.")
    cases = []
    for item in observed:
        closed = item.get("closed") or {}
        passed = item["ok"] and item["stdout"] == "passed\n" and all(
            closed.get(key) == 0 for key in ("bytes", "objects", "roots", "frames", "external"))
        cases.append({"id": item["id"], "pass": passed, "error": item.get("error"), "closed": closed})
    return {**manifest, "target": target, "host": host, "cpython_tests_passed": len(upstream_methods), "cases": cases}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", choices=("node", "browser"), default="node")
    parser.add_argument("--channel")
    parser.add_argument("--report", required=True, type=Path)
    args = parser.parse_args()
    report = check(args.target, args.channel)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    sys.exit(0 if all(case["pass"] for case in report["cases"]) else 1)
