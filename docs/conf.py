from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from compatibility_dashboard import EVIDENCE, as_json, dashboard, render

project = "Echidnae"
root_doc = "index"
source_suffix = {".rst": "restructuredtext"}
html_theme = "alabaster"
html_baseurl = "https://echidnae.readthedocs.io/en/latest/"


def populate_dashboard(app, docname, source):
    if docname == "compatibility-dashboard":
        for relative in EVIDENCE:
            app.env.note_dependency(Path(ROOT, relative))
        source[0] += render(dashboard(ROOT))


def write_data(app, error):
    if error is None and app.builder.format == "html":
        Path(app.outdir, "compatibility.json").write_text(as_json(dashboard(ROOT)), encoding="utf-8")


def setup(app):
    app.connect("source-read", populate_dashboard)
    app.connect("build-finished", write_data)
    return {"parallel_read_safe": True, "parallel_write_safe": True}
