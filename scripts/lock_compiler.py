"""Check or refresh the compiler identity used by offline application tooling."""

import argparse
import ast
import hashlib
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "packages/python/echidnae-python/src/echidnae/python/_compiler_lock.py"


def generate():
    text = TARGET.read_text(encoding="utf-8")
    assignments = {node.targets[0].id: ast.literal_eval(node.value)
                   for node in ast.parse(text).body if isinstance(node, ast.Assign)}
    digest = hashlib.sha256()
    for name in assignments["COMPILER_FILES"]:
        path = ROOT / "packages/python/echidnae-javascript/src/echidnae/javascript" / name
        for data in [name.encode(), path.read_bytes().replace(b"\r\n", b"\n")]:
            digest.update(len(data).to_bytes(8, "big"))
            digest.update(data)
    return re.sub(r"COMPILER_FINGERPRINT = '[^']+'", f"COMPILER_FINGERPRINT = {digest.hexdigest()!r}", text)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    expected = generate()
    if args.write:
        TARGET.write_text(expected, encoding="utf-8", newline="\n")
    elif TARGET.read_text(encoding="utf-8") != expected:
        raise SystemExit("Compiler sources changed; review before refreshing the compiler lock")
    print("Compiler source lock verified")
