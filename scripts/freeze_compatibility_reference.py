"""Freeze the documented CPython 3.14.7 reference surfaces from a verified source tree."""

import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "docs/cpython-3.14.7-reference.json"
REVISION = "823f0323ee6ec1402088b73bce1a38473cac36dc"
DECLARATION = re.compile(
    r"^(?P<indent> *)\.\. (?:py:)?(?P<kind>module|function|awaitablefunction|class|exception|method|"
    r"classmethod|staticmethod|attribute|property|data|type|decorator|decoratormethod):: +(?P<signature>\S.*)$"
)
GRAMMAR = re.compile(r"^([a-z][a-z_0-9]*)(?:\[[^\n]+?\])?(?:\s*\(memo\))?\s*:", re.MULTILINE)


def declarations(text):
    lines = text.splitlines()
    for offset, line in enumerate(lines):
        match = DECLARATION.fullmatch(line)
        if not match:
            continue
        preceding = match.start("signature")
        yield offset + 1, match["kind"], match["signature"].strip()
        for continuation in lines[offset + 1:]:
            if not continuation.startswith(" " * preceding):
                break
            continuation = continuation.strip()
            if not re.match(r"^[\w~][\w.~]*(?:\[.*?\])?(?:\s*\(|$)", continuation):
                break
            yield offset + 1, match["kind"], continuation


def compact_json(inventory):
    lines = ["{"]
    for name, value in inventory.items():
        key = json.dumps(name)
        if isinstance(value, list):
            rows = ",\n".join("    " + json.dumps(row, ensure_ascii=False) for row in value)
            lines.append(f"  {key}: [\n{rows}\n  ],")
        else:
            lines.append(f"  {key}: {json.dumps(value, ensure_ascii=False)},")
    return "\n".join(lines[:-1] + [lines[-1].removesuffix(","), "}", ""])


def freeze(source, builtin_names):
    inputs = {}
    def read(relative):
        content = (source / relative).read_text(encoding="utf-8")
        inputs[relative] = hashlib.sha256(content.encode()).hexdigest()
        return content

    grammar = GRAMMAR.findall(read("Grammar/python.gram"))
    if len(grammar) != len(set(grammar)) or not {"file", "eval", "interactive"} <= set(grammar):
        raise ValueError("Unexpected CPython grammar rules.")
    data_model = read("Doc/reference/datamodel.rst")
    special_methods = sorted({
        (name, kind)
        for _, kind, signature in declarations(data_model)
        for name in re.findall(r"\b__[a-z0-9_]+__\b", signature.split("(")[0])
    })
    builtins = defaultdict(set)
    for _, _, signature in declarations(read("Doc/library/functions.rst")):
        name = signature.split("(")[0].strip()
        if name in builtin_names:
            builtins[name].add(signature)
    if missing := builtin_names - builtins.keys():
        raise ValueError(f"Missing documented signatures: {sorted(missing)}.")
    library = []
    for page in sorted((source / "Doc/library").rglob("*.rst")):
        relative = page.relative_to(source).as_posix()
        if relative == "Doc/library/functions.rst":
            continue
        library.extend((relative.removeprefix("Doc/library/"), line, kind, signature)
                       for line, kind, signature in declarations(read(relative)))
    return {
        "schema_version": 1,
        "reference": "3.14.7",
        "revision": REVISION,
        "input_sha256": dict(sorted(inputs.items())),
        "grammar_rules": grammar,
        "builtin_signatures": [[name, sorted(forms)] for name, forms in sorted(builtins.items())],
        "special_methods_and_attributes": special_methods,
        "library_declarations": library,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Extracted source of the recorded CPython revision.")
    parser.add_argument("--check", action="store_true", help="Compare with the committed inventory.")
    args = parser.parse_args()
    names = json.loads((ROOT / "docs/interpreter-compatibility.json").read_bytes())["builtin_reference_names"]
    expected = compact_json(freeze(args.source, set(names)))
    if args.check:
        if OUTPUT.read_text(encoding="utf-8") != expected:
            raise SystemExit("Reference inventory differs from the frozen snapshot.")
    else:
        OUTPUT.write_text(expected, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
