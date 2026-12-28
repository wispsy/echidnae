"""Refuse conflicting published artifacts and verify exact registry hashes."""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import tarfile
import time
import tomllib
from urllib.error import HTTPError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]


def same_files(local, remote):
    if set(local) != set(remote) or any(local[name] != remote[name] for name in local):
        raise ValueError("Registry artifacts conflict with the locally qualified artifacts")


def check(name, directory, stage=None, npm_readme=False, npm_tags=()):
    if name == "npm-python":
        receipt = json.loads((directory / "package-receipt.json").read_text(encoding="utf-8"))
        if receipt["name"] != "@echidnae/python":
            raise ValueError("Unexpected npm package identity")
        archive = directory / receipt["filename"]
        integrity = "sha512-" + base64.b64encode(hashlib.sha512(archive.read_bytes()).digest()).decode()
        if integrity != receipt["integrity"]:
            raise ValueError("The local npm tarball changed after qualification")
        package_url = "https://registry.npmjs.org/@echidnae%2fpython"
        url = f'{package_url}/{receipt["version"]}'
    else:
        project = tomllib.loads((ROOT / "packages/python" / name / "pyproject.toml").read_text(encoding="utf-8"))["project"]
        prefix = name.replace("-", "_") + "-" + project["version"]
        artifacts = [directory / (prefix + "-py3-none-any.whl"), directory / (prefix + ".tar.gz")]
        local = {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in artifacts}
        if stage:
            stage.mkdir(parents=True, exist_ok=False)
            for path in artifacts:
                shutil.copyfile(path, stage / path.name)
        url = f'https://pypi.org/pypi/{name}/{project["version"]}/json'
    try:
        with urlopen(url, timeout=30) as response:
            remote = json.load(response)
    except HTTPError as error:
        if error.code == 404:
            return False
        raise
    if name == "npm-python":
        if remote["name"] != receipt["name"] or remote["dist"]["integrity"] != receipt["integrity"]:
            raise ValueError("Published npm tarball differs from the qualified tarball")
        if npm_readme or npm_tags:
            with urlopen(package_url, timeout=30) as response:
                metadata = json.load(response)
            if npm_readme:
                with tarfile.open(archive) as package, package.extractfile("package/README.md") as readme:
                    expected = readme.read().decode()
                published = remote.get("readme") or metadata.get("readme")
                if not expected or published != expected:
                    return False
            if any(metadata["dist-tags"].get(tag) != receipt["version"] for tag in npm_tags):
                return False
    else:
        same_files(local, {item["filename"]: item["digests"]["sha256"] for item in remote["urls"]})
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package", required=True)
    parser.add_argument("--directory", type=Path, required=True)
    parser.add_argument("--stage", type=Path)
    parser.add_argument("--require-published", action="store_true")
    parser.add_argument("--attempts", type=int, default=1)
    parser.add_argument("--npm-readme", action="store_true")
    parser.add_argument("--npm-tag", action="append", choices=("alpha", "latest"), default=[])
    args = parser.parse_args()
    from release_plan import ENVIRONMENTS
    if args.package not in {*ENVIRONMENTS, "npm-python"} or not 1 <= args.attempts <= 60:
        parser.error("Unknown package or invalid attempt count")
    if (args.npm_readme or args.npm_tag) and (args.package != "npm-python" or not args.require_published):
        parser.error("npm README and tag verification require --package npm-python --require-published")
    for attempt in range(args.attempts):
        present = check(args.package, args.directory, args.stage if attempt == 0 else None, args.npm_readme, args.npm_tag)
        if present or not args.require_published:
            break
        if attempt + 1 < args.attempts:
            time.sleep(3)
    if args.require_published and not present:
        if args.npm_readme or args.npm_tag:
            raise SystemExit("The qualified npm version, README, or requested tags are not visible in the registry")
        raise SystemExit("The qualified release is not present in the registry")
    print(args.package + (": exact registry artifacts verified" if present else ": ready for initial publication"))
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            output.write("publish=" + str(not present).lower() + "\n")


if __name__ == "__main__":
    main()
