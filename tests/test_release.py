"""Release selection and immutable artifact conflict gates."""

import importlib.util
from pathlib import Path
import unittest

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
