"""Select versioned distributions and require their immutable tags at the release commit."""

import argparse
import json
import os
from pathlib import Path
import subprocess
import tomllib
from urllib.error import HTTPError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
ENVIRONMENTS = {"echidnae-json": "pypi-json", "echidnae-fetch": "pypi-fetch",
                "echidnae-javascript": "pypi-javascript", "echidnae-python": "pypi-python", "echidnae": "pypi"}


def versions():
    result = {name: tomllib.loads((ROOT / "packages/python" / name / "pyproject.toml").read_text(encoding="utf-8"))["project"]["version"]
              for name in ENVIRONMENTS}
    result["npm-python"] = json.loads((ROOT / "packages/javascript/echidnae-python/package.json").read_text(encoding="utf-8"))["version"]
    return result


def select(package, tag, available):
    if tag:
        if "/v" not in tag:
            raise ValueError("Use a package-qualified version tag")
        name, version = tag.rsplit("/v", 1)
        if name not in available or version != available[name]:
            raise ValueError("Release tag differs from distribution metadata")
        return [name]
    if package == "all-python":
        return list(ENVIRONMENTS)
    if package not in available:
        raise ValueError("Unknown release package")
    return [package]


def published(name, version):
    url = (f"https://registry.npmjs.org/@echidnae%2fpython/{version}" if name == "npm-python"
           else f"https://pypi.org/pypi/{name}/{version}/json")
    try:
        with urlopen(url, timeout=30) as response:
            json.load(response)
        return True
    except HTTPError as error:
        if error.code == 404:
            return False
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package", default="all-python")
    parser.add_argument("--tag", default="")
    parser.add_argument("--sha", required=True)
    args = parser.parse_args()
    available = versions()
    names = select(args.package, args.tag, available)
    for name in names:
        tag = name + "/v" + available[name]
        actual = subprocess.check_output(["git", "rev-parse", "refs/tags/" + tag + "^{commit}"], cwd=ROOT, text=True).strip()
        if actual != args.sha:
            raise ValueError("The immutable tag does not identify this release commit: " + tag)
    outputs = {
        "matrix": json.dumps({"include": [{"name": name, "environment": ENVIRONMENTS[name]} for name in names if name in ENVIRONMENTS]}),
        "python": str(any(name in ENVIRONMENTS for name in names)).lower(),
        "npm": str("npm-python" in names).lower(),
        "npm-tag": "alpha" if "-" in available["npm-python"] else "latest",
        # Existing versions still undergo build/hash verification below; only new
        # versions require repeating exhaustive source qualification.
        "validate": str(not all(published(name, available[name]) for name in names)).lower(),
    }
    print(json.dumps({"packages": names, "versions": {name: available[name] for name in names}, **outputs}, indent=2))
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            for key, value in outputs.items():
                output.write(f"{key}={value}\n")


if __name__ == "__main__":
    main()
