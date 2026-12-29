"""Exercise installed offline application tooling outside the checkout."""

import importlib.metadata as metadata
import json
from pathlib import Path
import sys
from echidnae.python import __version__
from echidnae.python.assets import file_record, json_bytes, read_runtime, runtime_lock
from echidnae.python.bundles import read_bundle
from echidnae.python.cli import main
from echidnae.python.web import build_web
assert __version__ == metadata.version("echidnae-python") == sys.argv[1]
assert metadata.metadata("echidnae-python")["License-Expression"] == "MIT"
assert not metadata.requires("echidnae-python")
root = Path.cwd()
runtime = root / "runtime"
runtime.mkdir()
for name, data in {"micropython.mjs": b"// synthetic smoke fixture", "micropython.wasm": b"fixture", "LICENSE": b"Synthetic test license"}.items():
    (runtime / name).write_bytes(data)
assert main(["lock-runtime", str(runtime), "--runtime-version", "test", "--source-url", "https://example.test/runtime", "--file", "micropython.mjs", "--file", "micropython.wasm", "--license-file", "LICENSE", "--output", str(root / "lock.json")]) == 0
bundle = root / "bundle"
(bundle / "_sources").mkdir(parents=True)
files = {"_sources/app.py": b"print('installed smoke')", "run.py": b"# fixture"}
for name, data in files.items():
    (bundle / name).write_bytes(data)
source = file_record("_sources/app.py", files["_sources/app.py"])
manifest = {"schema_version": 1, "mode": "modules", "entrypoint": "_sources/app.py", "launcher": "run.py", "stdlib_modules": [], "distributions": [], "sources": [{"module": "__main__", "output": "_sources/app.py", "sha256": source["sha256"], "size_bytes": source["size_bytes"], "distribution": None}], "files": [file_record(name, data) for name,data in files.items()]}
(bundle / "SHIMIFY-MANIFEST.json").write_bytes(json_bytes(manifest))
assert main(["inspect", str(bundle)]) == 0
assert main(["web", str(bundle), "--runtime", str(runtime), "--runtime-lock", str(root / "lock.json"), "--output", str(root / "web")]) == 0
artifact = json.loads((root / "web/POCKET-PYTHON.json").read_bytes())
assert artifact["pocket_python_version"] == __version__
assert (root / "web/runtime/LICENSE").read_bytes() == b"Synthetic test license"
if sys.argv[2] == "compiled":
    from echidnae.python._compiler_lock import COMPILER_VERSION, COMPILER_FINGERPRINT
    from echidnae.python.compiled import build_compiled, read_client
    assert metadata.version("echidnae-javascript") == COMPILER_VERSION
    client = root / "client"
    client.mkdir()
    source = b"from echidnae.javascript.browser import on_click\nasync def show(text):\n    print(len(text))\nasync def main():\n    await on_click('run', show)\n"
    (client / "app.py").write_bytes(source)
    (client / "LICENSES").mkdir()
    notice = b"Synthetic installed-artifact fixture notice"
    (client / "LICENSES/test.txt").write_bytes(notice)
    manifest = {"kind": "pocket-python-client", "schema_version": 1, "target": "client", "entrypoint": "app", "source_map": True,
        "sources": [{**file_record("app.py", source), "module": "app", "is_package": False, "role": "client-source"}],
        "notices": [{**file_record("LICENSES/test.txt", notice), "role": "notice"}], "fetch_urls": []}
    (client / "CLIENT-SOURCES.json").write_bytes(json_bytes(manifest))
    receipt = build_compiled(read_client(client / "CLIENT-SOURCES.json"), root / "compiled-web")
    assert receipt["schema_version"] == 2 and receipt["profile"] == "compiled-javascript" and receipt["engine"] is None
    assert receipt["pocket_python_version"] == __version__
    assert receipt["producer"]["source_fingerprint"] == COMPILER_FINGERPRINT
    assert receipt["size"]["artifact_bytes"] == sum(p.stat().st_size for p in (root / "compiled-web").rglob("*") if p.is_file())
    assert not any(p.suffix == ".wasm" for p in (root / "compiled-web").rglob("*"))
else:
    from echidnae.python.assets import ArtifactError
    from echidnae.python.compiled import _compiler
    try:
        _compiler()
    except ArtifactError:
        pass
    else:
        raise AssertionError("A default installation unexpectedly supplied compiler tooling")
print("Installed distribution verified", __version__, sys.argv[2])
from echidnae.python.interpreter import build_interpreter, read_console_source, read_interpreter
client = root / "console-source"
(client / "LICENSES").mkdir(parents=True)
source, notice = b"print('installed console')", b"Synthetic supplied-source notice"
(client / "app.py").write_bytes(source)
(client / "LICENSES/source.txt").write_bytes(notice)
manifest = {"kind": "pocket-python-console-source", "schema_version": 1, "target": "client",
    "source": {**file_record("app.py", source), "role": "client-source"},
    "notice": {**file_record("LICENSES/source.txt", notice), "role": "notice"}}
(client / "CONSOLE-SOURCE.json").write_bytes(json_bytes(manifest))
for library_profile in ["core-only/1", "operator/1", "colorsys-hsv/1", "templatelib/1"]:
    for language_profile in ["core-source/1", "classes-source/1"]:
        output = root / ("console-" + library_profile.split("/")[0] + "-" + language_profile.split("/")[0])
        receipt = build_interpreter(read_console_source(client / "CONSOLE-SOURCE.json"), read_interpreter(sys.argv[3], library_profile=library_profile), output, language_profile=language_profile)
        assert receipt["profile"] == "in-house-interpreter" and receipt["source_execution"]
        assert receipt["library_profile"]["id"] == library_profile
        assert receipt["engine"]["language_profile"] == language_profile
        assert receipt["engine"]["bytecode_version"] == (5 if language_profile == "classes-source/1" else 4)
        assert receipt["size"]["artifact_bytes"] == sum(path.stat().st_size for path in output.rglob("*") if path.is_file())
        assert not any(path.suffix == ".wasm" for path in output.rglob("*"))
        if library_profile == "colorsys-hsv/1":
            colorsys, = receipt["libraries"]
            assert colorsys["name"] == "colorsys" and colorsys["imports"] == []
            for kind, path in [("source", "library/colorsys.py"), ("notice", "licenses/CPYTHON.txt")]:
                expected = (Path(sys.argv[3]) / path).read_text(encoding="utf-8").encode()
                assert (output / colorsys[kind]["path"]).read_bytes() == expected
        if library_profile == "templatelib/1":
            package, module = receipt["libraries"]
            assert package["name"] == "string" and package["package"] and not package["imports"]
            assert module["name"] == "string.templatelib" and not module["package"] and not module["imports"]
            for kind, path in [("source", "library/string/templatelib.py"), ("notice", "licenses/CPYTHON.txt")]:
                expected = (Path(sys.argv[3]) / path).read_text(encoding="utf-8").encode()
                assert (output / module[kind]["path"]).read_bytes() == expected
print("Installed source-console assembly verified with explicitly supplied engine and library assets")
