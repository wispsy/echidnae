"""Release selection and immutable artifact conflict gates."""

import base64
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def script(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


plan, state = script("release_plan"), script("publication_state")


class ReleaseTests(unittest.TestCase):
    def test_qualified_tags_select_only_their_distribution(self):
        available = plan.versions()
        for name, version in available.items():
            self.assertEqual(plan.select("", name + "/v" + version, available), [name])
        self.assertEqual(set(plan.select("all-python", "", available)), set(plan.ENVIRONMENTS))

    def test_unknown_names_unqualified_tags_and_version_drift_are_refused(self):
        for package, tag in [("../../other", ""), ("", "v0.1.0"), ("", "echidnae/v999.0.0"), ("", "unknown/v0.1.0")]:
            with self.subTest(package=package, tag=tag), self.assertRaises(ValueError):
                plan.select(package, tag, plan.versions())

    def test_existing_registry_files_require_exact_names_and_digests(self):
        state.same_files({"one.whl": "a", "one.tar.gz": "b"}, {"one.tar.gz": "b", "one.whl": "a"})
        for remote in [{}, {"one.whl": "wrong"}, {"one.whl": "a", "extra.whl": "a"}]:
            with self.subTest(remote=remote), self.assertRaises(ValueError):
                state.same_files({"one.whl": "a"}, remote)

    def test_npm_verification_requires_the_qualified_readme_and_requested_tags(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            readme = b"# Qualified README\n"
            archive = directory / "package.tgz"
            with tarfile.open(archive, "w:gz") as package:
                member = tarfile.TarInfo("package/README.md")
                member.size = len(readme)
                package.addfile(member, io.BytesIO(readme))
            integrity = "sha512-" + base64.b64encode(hashlib.sha512(archive.read_bytes()).digest()).decode()
            receipt = {"name": "@echidnae/python", "version": "0.3.0-alpha.7", "filename": archive.name,
                       "integrity": integrity}
            (directory / "package-receipt.json").write_text(json.dumps(receipt), encoding="utf-8")
            version = {"name": receipt["name"], "dist": {"integrity": integrity}}
            metadata = {"dist-tags": {"alpha": receipt["version"], "latest": receipt["version"]},
                        "readme": readme.decode()}
            for record, expected in [
                (metadata, True),
                ({**metadata, "readme": ""}, False),
                ({**metadata, "dist-tags": {"alpha": receipt["version"]}}, False),
            ]:
                with self.subTest(metadata=record), patch.object(state, "urlopen", side_effect=[
                    io.BytesIO(json.dumps(version).encode()), io.BytesIO(json.dumps(record).encode())
                ]):
                    self.assertEqual(
                        state.check("npm-python", directory, npm_readme=True, npm_tags=("alpha", "latest")), expected
                    )
