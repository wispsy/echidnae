"""Record independent compiler and import boundaries for a pinned Spatial UI use."""

import argparse
import ast
import hashlib
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / 'runtime'
sys.path.insert(0, str(RUNTIME))
from check_conformance import run_browser

REVISION = 'c9145b1bf3ba5556c91633f76e55ab7b74cfa386'
MODULES = ('__init__', 'templates', 'rendering', 'geometry', 'forms', 'live', 'layout', 'motion')
IMPORTS = (
    'from importlib.metadata import version', 'from dataclasses import dataclass, field',
    'import re', 'from html.parser import HTMLParser', 'from html import escape',
    'from urllib.parse import urlsplit', 'from uuid import uuid4', 'from collections.abc import Callable',
)


def git_source(checkout, path):
    return subprocess.check_output(['git', '-C', str(checkout), 'show', f'{REVISION}:{path}'])


def request(identity, source):
    return {'id': identity, 'modules': [{'name': 'app', 'package': False, 'imports': [],
                                       'notice': 'Pinned Spatial UI prerequisite probe', 'source': source}],
            'compileOptions': {'languageProfile': 'classes-source/1'}}


def record_declarations(tree):
    records = {}
    for node in tree.body:
        if not isinstance(node, ast.ClassDef):
            continue
        decorators = [ast.unparse(decorator) for decorator in node.decorator_list]
        if not any(item == 'dataclass' or item.startswith('dataclass(') for item in decorators):
            continue
        records[node.name] = {
            'decorators': decorators,
            'fields': [ast.unparse(item) for item in node.body if isinstance(item, ast.AnnAssign)],
            'post_init_line': next((item.lineno for item in node.body
                                    if isinstance(item, ast.FunctionDef) and item.name == '__post_init__'), None),
        }
    return records


def probe(checkout, target, channel):
    requests, observations, hashes = [], {}, {}
    declarations = {}
    for path in ('LICENSE', 'tests/test_templates.py', *(f'src/spatial_ui/{module}.py' for module in MODULES)):
        raw = git_source(checkout, path)
        hashes[path] = hashlib.sha256(raw).hexdigest()
        if not path.startswith('src/'):
            continue
        source = raw.decode('utf-8')
        tree = ast.parse(source)
        observations[path] = [ast.unparse(node) for node in tree.body if isinstance(node, (ast.Import, ast.ImportFrom))]
        declarations[path] = record_declarations(tree)
        requests.append(request(path, source))
    requests.extend(request(source, source + '\n') for source in IMPORTS)
    if target == 'node':
        response = subprocess.check_output(['node', str(RUNTIME / 'source-runner.mjs')],
                                           input=json.dumps(requests), text=True, encoding='utf-8', timeout=30)
        response = json.loads(response)
        host, results = response['host'], response['results']
    else:
        host, results = run_browser({'worker': 'source-worker.mjs'}, requests, channel)
    if len(results) != len(requests) or {item['id'] for item in results} != {item['id'] for item in requests}:
        raise ValueError('Incomplete independent source probe')
    return {'revision': REVISION, 'target': target, 'host': host, 'source_sha256': hashes,
            'top_level_imports': observations, 'record_declarations': declarations,
            'results': [{'id': item['id'], 'ok': item['ok'], 'error': item.get('error')} for item in results]}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('checkout', type=Path)
    parser.add_argument('--target', choices=('node', 'browser'), default='node')
    parser.add_argument('--channel')
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    report = json.dumps(probe(args.checkout, args.target, args.channel), indent=2) + '\n'
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(report, encoding='utf-8')
    else:
        print(report, end='')
