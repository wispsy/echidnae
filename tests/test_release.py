"""Release selection and immutable artifact conflict gates."""

import base64
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError

ROOT = Path(__file__).resolve().parents[1]


def script(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


plan, state = script("release_plan"), script("publication_state")


def npm_package(directory):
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
    version = {"name": receipt["name"], "version": receipt["version"],
               "dist": {"integrity": integrity,
                        "tarball": f'https://registry.npmjs.org/@echidnae/python/-/python-{receipt["version"]}.tgz'}}
    metadata = {"dist-tags": {"alpha": receipt["version"], "latest": receipt["version"]},
                "readme": readme.decode()}
    return archive, version, metadata


def json_response(data):
    return io.BytesIO(json.dumps(data).encode())


class FakeClock:
    def __init__(self, now=100):
        self.now = now
        self.sleeps = []

    def monotonic(self):
        return self.now

    def sleep(self, delay):
        self.sleeps.append(delay)
        self.now += delay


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
            _, version, metadata = npm_package(directory)
            for record, expected in [
                (metadata, True),
                ({**metadata, "readme": ""}, False),
                ({**metadata, "dist-tags": {"alpha": version["version"]}}, False),
            ]:
                with self.subTest(metadata=record), patch.object(state, "urlopen", side_effect=[
                    io.BytesIO(json.dumps(version).encode()), io.BytesIO(json.dumps(record).encode())
                ]):
                    self.assertEqual(
                        state.check("npm-python", directory, npm_readme=True, npm_tags=("alpha", "latest")), expected
                    )


    def test_npm_deployment_requires_bytes_and_tags_independent_of_storefront_readme(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            archive, version, metadata = npm_package(directory)
            metadata["readme"] = ""
            with patch.object(state, "time", FakeClock()), patch.object(state, "urlopen", side_effect=[
                json_response(version), json_response(metadata), io.BytesIO(archive.read_bytes()),
            ]):
                self.assertTrue(state.wait_for_npm(directory, 101, npm_tags=("alpha", "latest")))
            metadata["dist-tags"]["latest"] = "0.3.0-alpha.6"
            with patch.object(state, "time", FakeClock()), patch.object(state, "urlopen", side_effect=[
                json_response(version), json_response(metadata),
            ]):
                self.assertFalse(state.wait_for_npm(directory, 101, npm_tags=("alpha", "latest")))
            metadata["dist-tags"]["latest"] = version["version"]
            with patch.object(state, "time", FakeClock()), patch.object(state, "urlopen", side_effect=[
                json_response(version), json_response(metadata), io.BytesIO(b"corrupt"),
            ]), self.assertRaisesRegex(ValueError, "Downloaded npm tarball differs"):
                state.wait_for_npm(directory, 101, npm_tags=("alpha", "latest"))

    def test_npm_wait_backoff_uses_remaining_shared_deadline(self):
        clock = FakeClock()
        with patch.object(state, "time", clock), patch.object(state, "check", return_value=False) as check:
            self.assertFalse(state.wait_for_npm(Path("."), 180))
        self.assertEqual(clock.sleeps, [3, 6, 12, 24, 30, 5])
        self.assertEqual(clock.now, 180)
        self.assertEqual(check.call_count, 6)
        with patch.object(state, "time", clock), patch.object(state, "check") as check:
            self.assertFalse(state.wait_for_npm(Path("."), 180, npm_readme=True))
            check.assert_not_called()

    def test_npm_wait_retries_propagation_and_transport_failures(self):
        clock = FakeClock()
        errors = [HTTPError("https://registry.npmjs.org", code, "", {}, io.BytesIO()) for code in (404, 429, 503)]
        errors.extend([URLError("temporary DNS failure"), TimeoutError(), ConnectionResetError(), False, True])
        with patch.object(state, "time", clock), patch.object(state, "check", side_effect=errors) as check:
            self.assertTrue(state.wait_for_npm(Path("."), 700, True, ("latest",)))
        self.assertEqual(clock.sleeps, [3, 6, 12, 24, 30, 30, 30])
        self.assertEqual(check.call_count, 8)
        check.assert_called_with("npm-python", Path("."), npm_readme=True, npm_tags=("latest",), deadline=700)

    def test_npm_wait_refuses_permanent_http_or_integrity_conflict_immediately(self):
        for error in (HTTPError("https://registry.npmjs.org", 403, "", {}, io.BytesIO()), ValueError("integrity mismatch")):
            clock = FakeClock()
            with patch.object(state, "time", clock), patch.object(state, "check", side_effect=error) as check:
                with self.assertRaises(type(error)):
                    state.wait_for_npm(Path("."), 700)
            self.assertEqual(clock.sleeps, [])
            check.assert_called_once()
            if isinstance(error, HTTPError):
                error.close()

    def test_npm_wait_verifies_remote_tarball_bytes_and_retries_missing_blob(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            archive, version, _ = npm_package(directory)
            clock = FakeClock()
            with patch.object(state, "time", clock), patch.object(state, "urlopen", side_effect=[
                json_response(version), HTTPError(version["dist"]["tarball"], 404, "", {}, io.BytesIO()),
                json_response(version), io.BytesIO(archive.read_bytes()),
            ]) as open_url:
                self.assertTrue(state.wait_for_npm(directory, 104))
            self.assertEqual(clock.sleeps, [3])
            self.assertEqual([call.kwargs["timeout"] for call in open_url.call_args_list], [4, 4, 1, 1])
            self.assertEqual(open_url.call_args.args[0], version["dist"]["tarball"])

            with patch.object(state, "time", FakeClock()), patch.object(state, "urlopen", side_effect=[
                json_response(version), io.BytesIO(b"wrong bytes"),
            ]) as open_url, self.assertRaisesRegex(ValueError, "Downloaded npm tarball differs"):
                state.wait_for_npm(directory, 700)
            self.assertEqual(open_url.call_count, 2)

    def test_npm_metadata_conflict_fails_before_fetching_public_bytes(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            _, version, _ = npm_package(directory)
            version["dist"]["integrity"] = "sha512-wrong"
            with patch.object(state, "time", FakeClock()), patch.object(state, "urlopen", return_value=json_response(version)) as open_url:
                with self.assertRaisesRegex(ValueError, "Published npm tarball differs"):
                    state.wait_for_npm(directory, 700)
            open_url.assert_called_once()

    def test_npm_request_cannot_succeed_after_deadline(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            _, version, _ = npm_package(directory)
            clock = FakeClock()

            def late_response(*args, **kwargs):
                clock.now = 105
                return json_response(version)

            with patch.object(state, "time", clock), patch.object(state, "urlopen", side_effect=late_response) as open_url:
                self.assertFalse(state.wait_for_npm(directory, 105))
            open_url.assert_called_once()
            self.assertEqual(clock.sleeps, [])
            self.assertEqual(open_url.call_args.kwargs["timeout"], 5)

    def test_npm_legacy_preflight_has_no_byte_download_or_retry(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            _, version, _ = npm_package(directory)
            with patch.object(state, "urlopen", return_value=json_response(version)) as open_url:
                self.assertTrue(state.check("npm-python", directory))
            open_url.assert_called_once()
            with patch.object(state, "urlopen", side_effect=HTTPError("https://registry.npmjs.org", 404, "", {}, io.BytesIO())):
                self.assertFalse(state.check("npm-python", directory))
            error = HTTPError("https://registry.npmjs.org", 503, "", {}, io.BytesIO())
            with error, patch.object(state, "urlopen", side_effect=error), self.assertRaises(HTTPError):
                state.check("npm-python", directory)

    def test_pypi_legacy_verification_keeps_fixed_attempts(self):
        clock = FakeClock()
        args = ["publication_state.py", "--package", "echidnae", "--directory", ".", "--require-published", "--attempts", "3"]
        with patch.object(sys, "argv", args), patch.object(state, "time", clock), patch.object(
            state, "check", side_effect=[False, False, True]
        ) as check, patch.dict(sys.modules, {"release_plan": plan}):
            state.main()
        self.assertEqual(clock.sleeps, [3, 3])
        self.assertEqual(check.call_count, 3)
        check.assert_called_with("echidnae", Path("."), None, False, [])

    def test_npm_cli_passes_shared_deadline_through(self):
        args = ["publication_state.py", "--package", "npm-python", "--directory", ".", "--require-published",
                "--npm-deadline", "700", "--npm-readme", "--npm-tag", "latest"]
        with patch.object(sys, "argv", args), patch.object(state, "wait_for_npm", return_value=True) as wait, patch.dict(
            sys.modules, {"release_plan": plan}
        ):
            state.main()
        wait.assert_called_once_with(Path("."), 700, True, ["latest"])


    def test_npm_wait_honors_rate_limit_without_extending_deadline(self):
        clock = FakeClock()
        error = HTTPError("https://registry.npmjs.org", 429, "", {"Retry-After": "60"}, io.BytesIO())
        with patch.object(state, "time", clock), patch.object(state, "check", side_effect=[error, True]) as check:
            self.assertFalse(state.wait_for_npm(Path("."), 140))
        self.assertEqual(clock.sleeps, [40])
        check.assert_called_once()

    def test_npm_readme_tag_check_uses_remaining_budget_and_exact_public_bytes(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            archive, version, metadata = npm_package(directory)
            clock = FakeClock(698)
            with patch.object(state, "time", clock), patch.object(state, "urlopen", side_effect=[
                json_response(version), json_response(metadata), io.BytesIO(archive.read_bytes()),
            ]) as open_url:
                self.assertTrue(state.wait_for_npm(directory, 700, True, ("alpha", "latest")))
            self.assertEqual([call.kwargs["timeout"] for call in open_url.call_args_list], [2, 2, 2])

            with patch.object(state, "time", clock), patch.object(state, "urlopen", side_effect=[
                json_response(version), json_response({**metadata, "readme": ""}),
            ]) as open_url:
                self.assertFalse(state.wait_for_npm(directory, 700, True, ("alpha", "latest")))
            self.assertEqual(clock.sleeps, [2])
            self.assertEqual(open_url.call_count, 2)

    def test_npm_wrong_version_is_refused_before_readme_retry(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            _, version, _ = npm_package(directory)
            version["version"] = "wrong"
            with patch.object(state, "time", FakeClock()), patch.object(state, "urlopen", return_value=json_response(version)) as open_url:
                with self.assertRaisesRegex(ValueError, "Unexpected published npm version"):
                    state.wait_for_npm(directory, 700, True, ("latest",))
            open_url.assert_called_once()
