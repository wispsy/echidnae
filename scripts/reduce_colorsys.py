"""Reproduce the RGB/HSV source profile with CPython 3.14.7 and Shimify 0.3.1."""

import argparse
import ast
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
ORIGINAL = ROOT / 'tests/fixtures/interpreter/colorsys/original.py'
REDUCED = ROOT / 'runtime/library/colorsys.py'
ORIGINAL_SHA256 = '65e3dfbf7bad61d4d7d7731a69dd7e75a347fd350d91327a51010a94e6fd2f1d'
EXPORTS = ('rgb_to_hsv', 'hsv_to_rgb')
OMITTED_GLOBALS = {'__all__', 'ONE_THIRD', 'ONE_SIXTH', 'TWO_THIRD'}


def reduced_source():
    if sys.version_info[:3] != (3, 14, 7):
        raise ValueError('Use CPython 3.14.7 to reproduce this profile')
    original = ORIGINAL.read_text(encoding='utf-8')
    if hashlib.sha256(original.encode()).hexdigest() != ORIGINAL_SHA256:
        raise ValueError('The original colorsys source differs from CPython 3.14.7')
    lines = original.splitlines(keepends=True)
    functions = {node.name: node for node in ast.parse(original).body if isinstance(node, ast.FunctionDef)}
    for node in ast.parse(original).body:
        # Shimify 0.3.1 requires literal immutable globals in its input.
        # These four assignments belong to module metadata and the omitted HLS APIs.
        if isinstance(node, ast.Assign) and len(node.targets) == 1:
            target = node.targets[0]
            if isinstance(target, ast.Name) and target.id in OMITTED_GLOBALS:
                lines[node.lineno - 1:node.end_lineno] = ['\n'] * (node.end_lineno - node.lineno + 1)
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        (root / 'input').mkdir()
        candidate = root / 'input/colorsys.py'
        candidate.write_text(''.join(lines), encoding='utf-8', newline='\n')
        extracted = []
        for name in EXPORTS:
            output = root / name
            subprocess.run([sys.executable, '-m', 'shimify', 'extract', f'{candidate}:{name}',
                            '--output', str(output)], check=True)
            report = json.loads((output / 'SHIMIFY-EXTRACT.json').read_bytes())
            if report['shimify_version'] != '0.3.1' or report['retained'] != [name] or report['edges']:
                raise ValueError(f'Unexpected Shimify closure for {name}')
            source = (output / 'extracted.py').read_text(encoding='utf-8')
            _, function = ast.parse(source).body
            if ast.get_source_segment(source, function) != ast.get_source_segment(original, functions[name]):
                raise ValueError(f'Shimify changed the original {name} definition')
            extracted.append(ast.get_source_segment(source, function))
    return ('"""RGB/HSV conversions from CPython 3.14.7 colorsys."""\n'
            '# CPython license and notices: ../licenses/CPYTHON.txt\n\n\n'
            + '\n\n\n'.join(extracted) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true', help='Regenerate the reviewed RGB/HSV source.')
    args = parser.parse_args()
    source = reduced_source()
    if args.write:
        REDUCED.write_text(source, encoding='utf-8', newline='\n')
    elif REDUCED.read_text(encoding='utf-8') != source:
        sys.exit('The RGB/HSV source does not match the Shimify extraction')
