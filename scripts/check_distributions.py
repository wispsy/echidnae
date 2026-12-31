"""Verify namespace ownership, artifacts, independent installs and uninstall isolation."""

from email.parser import BytesParser
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import tomllib
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DIRECTORY = Path(sys.argv[1]).resolve() if sys.argv[1:] else ROOT / "dist/python"


def command(*args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


def check_project_urls(metadata, project):
    actual = dict(tuple(part.strip() for part in header.split(",", 1))
                  for header in metadata.get_all("Project-URL", ()))
    assert actual == project.get("urls", {}), (project["name"], "distribution Project-URL", actual)


def check_archives():
    owners, projects = set(), {}
    for package in sorted((ROOT / "packages/python").iterdir()):
        data = tomllib.loads((package / "pyproject.toml").read_text(encoding="utf-8"))
        project = data["project"]
        name, version = project["name"], project["version"]
        prefix = name.replace("-", "_") + "-" + version
        wheel, source = DIRECTORY / (prefix + "-py3-none-any.whl"), DIRECTORY / (prefix + ".tar.gz")
        info = prefix + ".dist-info/"
        modules = {p.relative_to(package / "src").as_posix(): p for p in (package / "src").rglob("*")
                   if p.is_file() and "__pycache__" not in p.parts}
        assert "echidnae/__init__.py" not in modules and not owners.intersection(modules)
        owners.update(modules)
        if name == "echidnae":
            assert not modules, "The umbrella must contain metadata only"
        else:
            namespace = name.removeprefix("echidnae-")
            assert modules and all(p.startswith(f"echidnae/{namespace}/") for p in modules)
        expected_readme = (package / project["readme"]).read_text(encoding="utf-8").strip()
        expected = set(modules) | {info + p for p in ["METADATA", "WHEEL", "RECORD"]}
        expected |= {info + "licenses/" + p for p in project["license-files"]}
        if project.get("scripts"):
            expected.add(info + "entry_points.txt")
        with zipfile.ZipFile(wheel) as archive:
            names = [p.filename for p in archive.infolist() if not p.is_dir()]
            assert len(names) == len(set(names)) and set(names) == expected, (name, "wheel contents")
            for path, local in modules.items():
                assert archive.read(path) == local.read_bytes(), path
            metadata = BytesParser().parsebytes(archive.read(info + "METADATA"))
            assert metadata["Name"] == name and metadata["Version"] == version
            assert metadata["License-Expression"] == "MIT"
            check_project_urls(metadata, project)
            assert metadata.get_payload(decode=True).decode("utf-8").strip() == expected_readme, (name, "wheel README")
            assert not any(p.lower().startswith(("pocket-python", "python-javascript", "javascript-json", "javascript-fetch-api"))
                           for p in metadata.get_all("Requires-Dist", []))
        allowed = {"pyproject.toml", "PKG-INFO", project["readme"], *project["license-files"]}
        allowed |= {"src/" + path for path in modules}
        for pattern in data["tool"]["evok-build"].get("source-include", []):
            allowed |= {p.relative_to(package).as_posix() for p in package.glob(pattern) if p.is_file()}
        with tarfile.open(source) as archive:
            names = [p.name for p in archive.getmembers() if p.isfile()]
            assert len(names) == len(set(names)) and all(p.isdir() or p.isfile() for p in archive.getmembers())
            assert set(names) == {prefix + "/" + p for p in allowed}, (name, "sdist contents")
            file = archive.extractfile(prefix + "/PKG-INFO")
            assert file is not None
            with file:
                metadata = BytesParser().parsebytes(file.read())
            check_project_urls(metadata, project)
            assert metadata.get_payload(decode=True).decode("utf-8").strip() == expected_readme, (name, "sdist README")
        projects[name] = (version, wheel, source)
    return projects


def installation_checks(projects):
    checks = {
        "echidnae-json": "from echidnae.json import JSON; assert JSON.parse('{\"x\":1}').x == 1",
        "echidnae-fetch": "from echidnae.fetch import Headers; assert Headers({'X-Test':'yes'}).get('x-test') == 'yes'",
        "echidnae-javascript": "from echidnae.javascript import Array, JSON; from echidnae.fetch import fetch; import echidnae.javascript; assert echidnae.javascript.fetch is fetch; assert Array.of(2,3).join(',') == '2,3'; assert JSON.parse('{\"x\":2}').x == 2",
        "echidnae-python": "from echidnae.python import __version__; assert __version__ == '" + projects["echidnae-python"][0] + "'",
    }
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        def install(label, names, *, source=False):
            env = root / label
            command("uv", "venv", "--python", sys.executable, str(env))
            python = env / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
            command("uv", "pip", "install", "--no-cache", *( [] if source else ["--no-index"]),
                    "--python", str(python), "--find-links", str(DIRECTORY),
                    *[str(projects[name][2 if source else 1]) for name in names])
            command(str(python), "-I", "-c", "import echidnae; assert echidnae.__file__ is None; import json; assert json.loads('1') == 1", cwd=root)
            return python
        def smoke(python, names):
            for name in names:
                command(str(python), "-I", "-c", checks[name], cwd=root)
        for name in checks:
            python = install(name, [name])
            smoke(python, [name])
            if name == "echidnae-python":
                work = root / "default-assembly"
                work.mkdir()
                command(str(python), "-I", str(ROOT / "scripts/installed_python_smoke.py"), projects[name][0], "default", str(ROOT / "runtime"), cwd=work)
        python = install("suite", ["echidnae", "echidnae-python"])
        smoke(python, checks)
        work = root / "compiled-assembly"
        work.mkdir()
        command(str(python), "-I", str(ROOT / "scripts/installed_python_smoke.py"), projects["echidnae-python"][0], "compiled", str(ROOT / "runtime"), cwd=work)
        command("uv", "pip", "uninstall", "--python", str(python), "echidnae", "echidnae-javascript")
        smoke(python, ["echidnae-json", "echidnae-fetch", "echidnae-python"])
        command("uv", "pip", "uninstall", "--python", str(python), "echidnae-fetch")
        smoke(python, ["echidnae-json", "echidnae-python"])
        python = install("sources", list(projects), source=True)
        smoke(python, checks)
    print("Verified five wheel/sdist distributions, independent and combined installs, and uninstall isolation")


if __name__ == "__main__":
    installation_checks(check_archives())
