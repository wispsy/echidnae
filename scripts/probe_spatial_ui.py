"""Record independent compiler and import boundaries for a pinned Spatial UI use."""

import argparse
import ast
import hashlib
from importlib.util import resolve_name
import json
from pathlib import Path
import subprocess
import sys
import tomllib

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
RENDERER_ENTRY = ('spatial_ui', 'spatial_ui.rendering', 'spatial_ui.templates')
PACKAGE_RESOURCES = ('static/runtime.js', 'static/live.js', 'static/demo.css', 'py.typed')


def git_source(checkout, path):
    return subprocess.check_output(['git', '-C', str(checkout), 'show', f'{REVISION}:{path}'])


def renderer_closure(checkout):
    paths = subprocess.check_output(['git', '-C', str(checkout), 'ls-tree', '-r', '--name-only',
                                     REVISION, '--', 'src/spatial_ui'], text=True, encoding='utf-8').splitlines()
    sources = {}
    for path in paths:
        if path.endswith('.py'):
            key = path.removeprefix('src/').removesuffix('.py').removesuffix('/__init__').replace('/', '.')
            sources[key] = path
    pending, modules = list(RENDERER_ENTRY), {}
    while pending:
        name = pending.pop()
        if name in modules:
            continue
        path = sources[name]
        raw = git_source(checkout, path)
        package = name if path.endswith('/__init__.py') else name.rpartition('.')[0]
        imports = []
        for node in ast.walk(ast.parse(raw)):
            if isinstance(node, ast.Import):
                targets = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                target = node.module or ''
                if node.level:
                    target = resolve_name('.' * node.level + target, package)
                targets = [target, *(f'{target}.{alias.name}' for alias in node.names
                                     if f'{target}.{alias.name}' in sources)]
            else:
                continue
            imports.extend({'line': node.lineno, 'module': target} for target in targets)
            pending.extend(target for target in targets if target in sources and target not in modules)
        modules[name] = {'path': path, 'sha256': hashlib.sha256(raw).hexdigest(),
                         'imports': sorted(imports, key=lambda item: (item['line'], item['module']))}
    metadata = git_source(checkout, 'pyproject.toml')
    project = tomllib.loads(metadata.decode('utf-8'))['project']
    resources = {}
    for path in (*('src/spatial_ui/' + item for item in PACKAGE_RESOURCES), 'LICENSE'):
        raw = git_source(checkout, path)
        resources[path] = {'sha256': hashlib.sha256(raw).hexdigest(), 'size_bytes': len(raw)}
    return {'revision': REVISION, 'entry_modules': RENDERER_ENTRY,
            'distribution': {key: project[key] for key in ('name', 'version', 'dependencies', 'license-files')},
            'pyproject_sha256': hashlib.sha256(metadata).hexdigest(),
            'modules': dict(sorted(modules.items())), 'package_files': resources}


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
    parser.add_argument('--closure', action='store_true', help='Record pinned renderer source and package files.')
    args = parser.parse_args()
    data = renderer_closure(args.checkout) if args.closure else probe(args.checkout, args.target, args.channel)
    report = json.dumps(data, indent=2) + '\n'
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(report, encoding='utf-8')
    else:
        print(report, end='')
