"""Check the unified documentation URLs in Python and npm release artifacts."""

import argparse
from email.parser import BytesParser
import json
from pathlib import Path
import tarfile
import tomllib
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://echidnae.readthedocs.io/en/latest/"


def metadata_urls(data):
    messages = BytesParser().parsebytes(data).get_all("Project-URL", ())
    urls = dict(tuple(part.strip() for part in header.split(",", 1)) for header in messages)
    if len(messages) != len(urls):
        raise ValueError("Duplicate Project-URL entry.")
    return urls


def check_python(dist):
    for source in sorted((ROOT / "packages/python").glob("*/pyproject.toml")):
        project = tomllib.loads(source.read_text(encoding="utf-8"))["project"]
        name, version = project["name"], project["version"]
        expected = SITE if name == "echidnae" else SITE + f"packages.html#{name}"
        prefix = name.replace("-", "_") + "-" + version
        with zipfile.ZipFile(dist / f"{prefix}-py3-none-any.whl") as archive:
            wheel = metadata_urls(archive.read(f"{prefix}.dist-info/METADATA"))
        with tarfile.open(dist / f"{prefix}.tar.gz") as archive:
            source_metadata = archive.extractfile(f"{prefix}/PKG-INFO")
            if source_metadata is None:
                raise ValueError(f"{name} has no sdist metadata.")
            with source_metadata:
                sdist = metadata_urls(source_metadata.read())
        if any(urls.get("Documentation") != expected for urls in (project["urls"], wheel, sdist)):
            raise ValueError(f"{name} documentation URL differs from {expected}.")


def check_npm(dist):
    source = ROOT / "packages/javascript/echidnae-python/package.json"
    package = json.loads(source.read_bytes())
    archive, = dist.glob("*.tgz")
    with tarfile.open(archive) as bundle:
        file = bundle.extractfile("package/package.json")
        if file is None:
            raise ValueError("The npm tarball has no package metadata.")
        with file:
            packed = json.load(file)
    expected = SITE + "packages.html#echidnae-python-npm"
    if package["homepage"] != expected or packed["homepage"] != expected:
        raise ValueError(f"The npm documentation URL differs from {expected}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("python_dist", type=Path)
    parser.add_argument("npm_dist", type=Path)
    args = parser.parse_args()
    check_python(args.python_dist)
    check_npm(args.npm_dist)
    print("Verified unified documentation URLs in five wheel/sdist pairs and the npm tarball.")
