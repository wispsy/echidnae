"""Generate Sphinx and JSON views of current Echidnae compatibility evidence."""

import argparse
from collections import Counter
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
INVENTORY = "docs/interpreter-compatibility.json"
CORPUS = "tests/fixtures/interpreter/compatibility.json"
REFERENCE = "docs/cpython-3.14.7-reference.json"
RELEASES = "docs/compatibility-releases.json"
EVIDENCE = (INVENTORY, CORPUS, REFERENCE, RELEASES)


def as_json(data):
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n"


def counts(inventory, corpus):
    return {
        "features": dict(sorted(Counter(row["status"] for row in inventory["features"]).items())),
        "builtins": dict(sorted(Counter(row["status"] for row in inventory["builtins"]).items())),
        "probes": dict(sorted(Counter(case["classification"] for case in corpus["cases"]).items())),
    }


def dashboard(root):
    inventory, corpus, reference, releases = [json.loads((root / filename).read_bytes()) for filename in EVIDENCE]
    version = inventory["reference_version"]
    if version != reference["reference"] or version != corpus["reference_version"]:
        raise ValueError("The dashboard inputs disagree on the CPython version.")
    return {
        "schema_version": 1, "reference": version,
        "reference_revision": reference["revision"],
        "reference_surfaces": {
            "Grammar rules": len(reference["grammar_rules"]),
            "Diagnostic grammar rules": sum(name.startswith("invalid_") for name in reference["grammar_rules"]),
            "Builtin names": len(reference["builtin_signatures"]),
            "Documented builtin signature forms": sum(len(forms) for _, forms in reference["builtin_signatures"]),
            "Special methods and attributes": len(reference["special_methods_and_attributes"]),
            "Standard-library declarations": len(reference["library_declarations"]),
        },
        "counts": counts(inventory, corpus),
        "profiles": inventory["profiles"],
        "features": inventory["features"],
        "builtins": inventory["builtins"],
        "workloads": inventory["workloads"],
        "npm_releases": releases,
    }


def release_snapshot(root, tags):
    snapshots = []
    for tag in tags:
        if not re.fullmatch(r"npm-python/v[0-9A-Za-z.-]+", tag):
            raise ValueError(f"Invalid npm release tag: {tag}")
        sha = subprocess.check_output(["git", "rev-parse", "--verify", f"refs/tags/{tag}^{{commit}}"],
                                      cwd=root, text=True).strip()
        inventory, corpus = [json.loads(subprocess.check_output(["git", "show", f"{sha}:{path}"], cwd=root))
                             for path in (INVENTORY, CORPUS)]
        snapshots.append({"version": tag.removeprefix("npm-python/v"), "commit": sha,
                          **counts(inventory, corpus), "workloads": inventory.get("workloads", [])})
    return snapshots


def escaped(value):
    return re.sub(r"([\\`*_|<>])", r"\\\1", str(value))


def table(headers, rows):
    rendered = [".. list-table::", "   :header-rows: 1", ""]
    for row in (headers, *rows):
        first, *rest = (escaped(value) for value in row)
        rendered.append("   * - " + first)
        rendered.extend("     - " + value for value in rest)
    return "\n".join(rendered)


def render(data):
    def section(title, body):
        return "\n\n" + title + "\n" + "-" * len(title) + "\n\n" + body + "\n"

    output = section("Reference inventory", table(("Surface", "Rows"), data["reference_surfaces"].items()))
    output += section("Representative probes", table(("Classification", "Observations"), data["counts"]["probes"].items()))
    output += section("Qualified workloads", table(("Workload", "Scope", "Boundary"), [
        (item["title"], item["scope"], item["boundary"]) for item in data["workloads"]]))
    for key, title in (("features", "Language and runtime features"), ("builtins", "Builtin APIs")):
        output += section(title, table(("API", "Status", "Supported scope", "Remaining scope"), [
            (row["id"], row["status"], row["scope"], row["gaps"]) for row in data[key]]))
    released_workloads = [
        f"* {escaped(item['title'])} reached npm in {escaped(item['npm_release'])}."
        for item in data["workloads"] if "npm_release" in item
    ]
    output += section("npm release snapshots",
                      "Counts come from each release tag's representative corpus.\n\n" +
                      ("\n".join(released_workloads) + "\n\n" if released_workloads else "") +
                      table(("Version", "Commit", "Supported", "Deferred", "Host-restricted"), [
        (row["version"], row["commit"][:12], *(row["probes"].get(status, 0)
         for status in ("supported", "deferred", "host-restricted"))) for row in data["npm_releases"]]))
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--format", choices=("json", "rst"), default="json")
    parser.add_argument("--snapshot-releases", nargs="+", metavar="TAG")
    args = parser.parse_args()
    if args.snapshot_releases:
        print(as_json(release_snapshot(ROOT, args.snapshot_releases)), end="")
    else:
        data = dashboard(ROOT)
        print(as_json(data) if args.format == "json" else render(data), end="")
