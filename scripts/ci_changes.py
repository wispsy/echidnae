"""Select affected validation jobs and partition the full regression matrix."""

import json
import os
import subprocess


def shard_rows(suite, count):
    return [{"suite": suite, "shard": shard, "shards": count} for shard in range(1, count + 1)]


def selection(paths, exhaustive=False):
    runtime = exhaustive or any(path.startswith(("runtime/", "library/", "tests/fixtures/interpreter/")) for path in paths)
    browser = runtime or any(path.startswith(("packages/python/echidnae-python/src/", "packages/python/echidnae-javascript/src/")) or
                             path.startswith("examples/") or
                             path.startswith("scripts/") and "browser" in path for path in paths)
    python = runtime or any(path.endswith(".py") or path.startswith(("packages/python/", ".github/workflows/")) or
                               path in {"pyproject.toml", "uv.lock"} for path in paths)
    interpreter_matrix = shard_rows("interpreter", 5) if runtime else []
    browser_matrix = shard_rows("browser-conformance", 10) if runtime else []
    if browser:
        browser_matrix.extend(shard_rows("browser-integration", 3))
    return {"python": str(python).lower(), "runtime": str(runtime).lower(), "browser": str(browser).lower(),
            "interpreter-matrix": json.dumps({"include": interpreter_matrix}),
            "browser-matrix": json.dumps({"include": browser_matrix})}


if __name__ == "__main__":
    exhaustive = os.environ["EVENT_NAME"] != "pull_request"
    paths = [] if exhaustive else subprocess.check_output(
        ["git", "diff", "--name-only", os.environ["BASE_SHA"] + "..." + os.environ["HEAD_SHA"]], text=True).splitlines()
    outputs = selection(paths, exhaustive)
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        for key, value in outputs.items():
            output.write(f"{key}={value}\n")
    print(json.dumps({"paths": paths, **outputs}))
