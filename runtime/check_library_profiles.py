"""Compare explicit full/reduced source-library profiles in Node and Chromium."""

import argparse
import hashlib
import json
from pathlib import Path
import platform
import subprocess
import sys

from check_conformance import run_browser
from check_functions import reference
from check_modules import reference as reference_modules

ROOT = Path(__file__).resolve().parent
PROJECT = ROOT.parent


def run_requests(target, channel, requests):
    if target == 'node':
        response = json.loads(subprocess.check_output(['node', str(ROOT / 'library-profile-runner.mjs')],
                                                     input=json.dumps(requests), text=True, encoding='utf-8', timeout=30))
        return response['host'], response['results']
    return run_browser({'worker': 'library-profile-worker.mjs'}, requests, channel)


def check_inspection_library(target, channel, name):
    files, import_source = {
        'templatelib': ((
            ('string', True, 'library/string/__init__.py', 'licenses/POCKET-PYTHON.txt'),
            ('string.templatelib', False, 'library/string/templatelib.py', 'licenses/CPYTHON.txt'),
        ), 'from string.templatelib import Template'),
        'annotationlib': ((
            ('annotationlib', False, 'library/annotationlib.py', 'licenses/POCKET-PYTHON.txt'),
        ), 'from annotationlib import get_annotations'),
        'operator-practical': ((
            ('operator', False, 'library/operator.py', 'licenses/POCKET-PYTHON.txt'),
        ), 'from operator import truediv'),
        'record-tools': ((
            ('collections', True, 'library/collections/records.py', 'licenses/POCKET-PYTHON.txt'),
            ('functools', False, 'library/functools-records.py', 'licenses/POCKET-PYTHON.txt'),
            ('operator', False, 'library/operator-records.py', 'licenses/POCKET-PYTHON.txt'),
        ), 'from functools import partial'),
        'renderer-text': ((
            ('re', False, 'library/re.py', 'licenses/POCKET-PYTHON.txt'),
            ('html', True, 'library/html/__init__.py', 'licenses/POCKET-PYTHON.txt'),
            ('html.parser', False, 'library/html/parser.py', 'licenses/POCKET-PYTHON.txt'),
            ('urllib', True, 'library/urllib/__init__.py', 'licenses/POCKET-PYTHON.txt'),
            ('urllib.parse', False, 'library/urllib/parse.py', 'licenses/POCKET-PYTHON.txt'),
        ), 'import re'),
        'terminal-text': (tuple(
            (module, False, f'library/{module}-output.py', 'licenses/POCKET-PYTHON.txt')
            for module in ('os', 'sys', 'ctypes')
        ) + (
            ('re', False, 'library/re.py', 'licenses/POCKET-PYTHON.txt'),
            ('typing', False, 'library/typing.py', 'licenses/POCKET-PYTHON.txt'),
        ), 'import ctypes'),
        'record-reflection': (tuple(
            (module, False, f'library/{module}.py', 'licenses/POCKET-PYTHON.txt')
            for module in ('inspect', 'types', 'typing')
        ) + (
            ('dataclasses', False, 'library/dataclasses.py', 'licenses/POCKET-PYTHON.txt'),
            ('json', False, 'library/json-basic.py', 'licenses/POCKET-PYTHON.txt'),
        ), 'import inspect'),
        'dataclass-records': ((
            ('dataclasses', False, 'library/dataclasses.py', 'licenses/POCKET-PYTHON.txt'),
        ), 'from dataclasses import dataclass'),
        'bisect-search': ((
            ('bisect', False, 'library/bisect.py', 'licenses/POCKET-PYTHON.txt'),
        ), 'import bisect'),
        'itertools-recipes': ((
            ('itertools', False, 'library/itertools-recipes.py', 'licenses/POCKET-PYTHON.txt'),
        ), 'from itertools import batched'),
        'math-real': ((
            ('math', False, 'library/math-real.py', 'licenses/POCKET-PYTHON.txt'),
        ), 'from math import sqrt'),
        'json-basic': ((
            ('json', False, 'library/json-basic.py', 'licenses/POCKET-PYTHON.txt'),
        ), 'from json import dumps'),
        'random-seeded': ((
            ('random', False, 'library/random-seeded.py', 'licenses/MT19937.txt'),
        ), 'from random import Random'),
    }[name]
    raw = (PROJECT / 'tests/fixtures/interpreter' / f'{name}.json').read_bytes()
    corpus = json.loads(raw)
    profile = corpus.get('library_profile', corpus['suite'])
    if platform.python_implementation() != 'CPython' or platform.python_version() != corpus['reference_version']:
        raise ValueError(f'The {name} corpus requires pinned CPython 3.14.7')
    libraries = [
        {'name': module, 'package': package, 'imports': [], 'source': (ROOT / path).read_text(encoding='utf-8'),
         'notice': (ROOT / notice).read_text(encoding='utf-8')}
        for module, package, path, notice in files
    ]
    requests, expected = [], {}
    for case in corpus['cases']:
        source = ((PROJECT / 'examples' / case['example']).read_text(encoding='utf-8')
                  if 'example' in case else case['source'])
        oracle = reference(source, 'sources/app.py')
        outcome = (oracle['stdout'], oracle.get('error', {}).get('type'), oracle.get('error', {}).get('message'))
        if outcome != (case['stdout'], case.get('error_type'), case.get('error_message')):
            raise ValueError(f"CPython observation changed for {case['id']}: {outcome}")
        for language in case.get('profiles', ('classes-source/1',)):
            for mode, quantum in [('drain', None), ('parked', 8)]:
                identity = f"{case['id']}:{language}:{mode}"
                requests.append({'id': identity, 'source': source, 'profile': profile,
                                 'libraries': libraries, 'compileOptions': {'languageProfile': language},
                                 'options': case.get('options', {'maxSteps': 50000, 'maxWork': 20000000}), 'quantum': quantum})
                expected[identity] = outcome
    policies = {
        'unselected': ('core-only/1', [], 'ImportError'),
        'tampered-library': (profile, [*libraries[:-1], {**libraries[-1], 'source': libraries[-1]['source'][1:]}],
                                'LIBRARY_INTEGRITY'),
    }
    for identity, (profile, supplied, _) in policies.items():
        requests.append({'id': identity, 'source': import_source + '\n',
                         'profile': profile, 'libraries': supplied})
    version, results = run_requests(target, channel, requests)
    if len(results) != len(requests) or {item['id'] for item in results} != set(expected) | set(policies):
        raise ValueError(f'Incomplete or duplicate {name} conformance response')
    records = []
    for item in results:
        identity, error = item['id'], item.get('error', {})
        stats, closed = item.get('stats') or {}, item.get('closed') or {}
        if identity in policies:
            policy = policies[identity][2]
            passed = not item['ok'] and not item['stdout'] and policy in (error.get('type'), error.get('code'))
            if policy == 'LIBRARY_INTEGRITY':
                passed = passed and not stats
        else:
            outcome = (item['stdout'], error.get('type'), error.get('message'))
            passed = outcome == expected[identity] and item['ok'] == (expected[identity][1] is None)
            if identity.endswith(':parked'):
                passed = passed and item['parked'] > 0
        if identity != 'tampered-library':
            passed = passed and stats.get('frames') == 0 and all(closed.get(key) == 0 for key in
                ('bytes', 'objects', 'frames', 'roots', 'external'))
        records.append({'id': identity, 'status': 'pass' if passed else 'fail', 'expected': expected.get(identity), 'actual': item})
    return {'schema_version': 1, 'suite': corpus['suite'], 'source_execution': True, 'target': target,
            'host_version': version, 'reference': platform.python_version(),
            'corpus_sha256': hashlib.sha256(raw.replace(b'\r\n', b'\n')).hexdigest(), 'cases': records,
            'summary': {status: sum(item['status'] == status for item in records) for status in ('pass', 'fail')}}


def check_colorsys(target, channel):
    if platform.python_implementation() != 'CPython' or sys.version_info[:3] != (3, 14, 7):
        raise ValueError('The colorsys corpus requires pinned CPython 3.14.7')
    paths = {
        'original': PROJECT / 'tests/fixtures/interpreter/colorsys/original.py',
        'reduced': ROOT / 'library/colorsys.py',
        'notice': ROOT / 'licenses/CPYTHON.txt',
        'palette': PROJECT / 'examples/interpreter_colorsys.py',
    }
    assets = {name: path.read_text(encoding='utf-8') for name, path in paths.items()}
    hashes = {name: hashlib.sha256(source.encode()).hexdigest() for name, source in assets.items()}
    if hashes['original'] != '65e3dfbf7bad61d4d7d7731a69dd7e75a347fd350d91327a51010a94e6fd2f1d':
        raise ValueError('Original colorsys source does not match the reviewed CPython fixture')

    imports = 'from colorsys import rgb_to_hsv, hsv_to_rgb\n'
    cases = {
        'palette': assets['palette'],
        'ties-and-zero': imports + 'print(rgb_to_hsv(-0.0, 0.0, 0.0), rgb_to_hsv(0.75, 0.75, 0.5))\n',
        'wrapped-hue': imports + 'print(hsv_to_rgb(-0.25, 0.75, 0.5), hsv_to_rgb(1.0, 1.0, 1.0))\n',
        'keyword-arguments': imports + 'print(rgb_to_hsv(b=0.125, r=0.25, g=0.5), hsv_to_rgb(v=0.5, h=0.0, s=0.5))\n',
        'wrong-number-of-arguments': imports + 'hsv_to_rgb(0.5, 1.0)\n',
        'wrong-type': imports + "hsv_to_rgb('bad', 1.0, 1.0)\n",
        'zero-divisor': imports + 'rgb_to_hsv(0.0, -0.5, -1.0)\n',
        'omitted-api': 'from colorsys import rgb_to_hls\n',
        'unselected-module': imports,
    }
    requests, expected = [], {}
    for name, source in cases.items():
        variants = {'original': 'original', 'reduced': 'reduced'}
        if name == 'omitted-api':
            variants = {'reduced': 'reduced'}
        elif name == 'unselected-module':
            variants = {'unselected': None}
        common_outcome = None
        for variant, asset in variants.items():
            app = {'name': 'app', 'package': False, 'imports': ['colorsys'] if asset else [],
                   'source': source, 'notice': 'Echidnae conformance workload'}
            library = {'name': 'colorsys', 'package': False, 'imports': [],
                       'source': assets[asset], 'notice': assets['notice']} if asset else None
            oracle = reference_modules({'app': app, 'colorsys': library}, 'app') if library else {
                'ok': False, 'stdout': '', 'error': {'type': 'ImportError'},
            }
            outcome = {'ok': oracle['ok'], 'stdout': oracle['stdout'],
                       'type': oracle.get('error', {}).get('type')}
            if name in ('wrong-number-of-arguments', 'zero-divisor'):
                outcome['message'] = oracle['error']['message']
            if common_outcome is not None and outcome != common_outcome:
                raise ValueError(f'Shimify reduction changed CPython behavior for {name}')
            common_outcome = outcome
            for language in ('core-source/1', 'classes-source/1'):
                for mode in ('drain', 'parked'):
                    id_ = f'{name}:{variant}:{language}:{mode}'
                    request = {'id': id_, 'compileOptions': {'languageProfile': language},
                               'options': {'maxSteps': 50000, 'maxWork': 20000000}}
                    if mode == 'parked':
                        request['quantum'] = 8
                    if variant == 'original':
                        request['modules'] = [app, library]
                    else:
                        request.update(source=source, profile='colorsys-hsv/1' if library else 'core-only/1',
                                       libraries=[library] if library else [])
                    requests.append(request)
                    expected[id_] = outcome

    version, results = run_requests(target, channel, requests)
    if len(results) != len(expected) or {item['id'] for item in results} != expected.keys():
        raise ValueError('Incomplete or duplicate colorsys conformance response')
    observations = []
    for item in results:
        id_ = item['id']
        actual = {'ok': item['ok'], 'stdout': item['stdout'], 'type': item.get('error', {}).get('type')}
        if 'message' in expected[id_]:
            actual['message'] = item.get('error', {}).get('message')
        stats, closed = item.get('stats') or {}, item.get('closed') or {}
        passed = actual == expected[id_] and stats.get('frames') == 0 and closed.get('bytes') == closed.get('roots') == 0
        if id_.startswith('palette:') and id_.endswith(':parked'):
            passed = passed and item['parked'] > 0
        observations.append({'id': id_, 'status': 'pass' if passed else 'fail',
                             'expected': expected[id_], 'actual': item})
    return {'schema_version': 1, 'suite': 'colorsys-hsv/1', 'source_execution': True,
            'target': target, 'host_version': version, 'reference': platform.python_version(),
            'inputs_sha256': hashes, 'cases': observations,
            'summary': {status: sum(item['status'] == status for item in observations) for status in ('pass', 'fail')}}


def cases():
    computation = (ROOT.parent / 'examples/shared_text_metrics/computation.py').read_text(encoding='utf-8')
    common = [('empty', ''), ('unicode', 'A😀 é\nline two'), ('non-ascii-space', 'a\u00a0b')]
    result = [{'id': 'metrics-' + name, 'source': computation + '\nvalue=metrics(' + repr(text) + ')\nprint(value[0],value[1],value[2])\n'} for name, text in common]
    result += [{'id': 'closure', 'source': 'def outer(x):\n    def inner(y):\n        return x+y\n    return inner\nprint(outer(9007199254740993)(1))\n'},
               {'id': 'aliases', 'source': "a=[1]\nb=a\na+=[2]\nprint(a is b,len(b),b[1])\n"},
               {'id': 'caught-exception', 'source': "try:\n    1//0\nexcept ZeroDivisionError:\n    print('caught')\n"}]
    for name, expression in [
        ('add', 'operator.add(9007199254740993,1)'), ('sub', 'operator.sub(2,7)'),
        ('mul', 'operator.mul(7,-3)'), ('floordiv', 'operator.floordiv(-7,3)'), ('mod', 'operator.mod(-7,3)'),
        ('eq', 'operator.eq(True,1)'), ('lt', "operator.lt('A','😀')"), ('neg', 'operator.neg(5)'),
        ('not', 'operator.not_([])'), ('truth', "operator.truth('x')"), ('getitem', 'operator.getitem([4,5],-1)')]:
        result.append({'id': 'operator-' + name, 'source': 'import operator\nprint(' + expression + ')\n', 'operator': True})
    result.append({'id': 'operator-error', 'source': 'import operator\noperator.floordiv(1,0)\n', 'operator': True})
    return result


def check(target, channel=None):
    library = [{'name': 'operator', 'package': False, 'imports': [],
                'source': (ROOT / 'library/operator.py').read_text(encoding='utf-8'),
                'notice': (ROOT / 'licenses/POCKET-PYTHON.txt').read_text(encoding='utf-8')}]
    requests, expected, classification = [], {}, {}
    for case in cases():
        oracle = reference(case['source'], 'sources/app.py')
        for profile in ['core-only/1', 'operator/1']:
            identity = profile + ':' + case['id']
            requests.append({'id': identity, 'source': case['source'], 'profile': profile,
                             'libraries': library if profile == 'operator/1' else [],
                             'options': {'maxSteps': 50000, 'maxWork': 20000000}})
            expected[identity] = ({'ok': False, 'error': {'type': 'ImportError'}, 'stdout': ''}
                                  if case.get('operator') and profile == 'core-only/1' else oracle)
            classification[identity] = 'missing-library' if case.get('operator') and profile == 'core-only/1' else 'reference'
    for identity, options, code in [('unknown-profile', {'profile': 'os/1'}, 'LIBRARY_PROFILE'),
                                     ('missing-source', {'profile': 'operator/1'}, 'LIBRARY_PROFILE'),
                                     ('unavailable-host', {'host': 'fetch/1'}, 'UNAVAILABLE'),
                                     ('compile-budget', {'profile': 'operator/1', 'libraries': library, 'compileOptions': {'maxWork': 1}}, 'COMPILE_BUDGET')]:
        requests.append({'id': identity, 'source': "print('never')\n", **options})
        expected[identity] = {'ok': False, 'code': code, 'stdout': ''}; classification[identity] = 'policy'
    version, results = run_requests(target, channel, requests)
    assert len(results) == len(requests) and {item['id'] for item in results} == set(expected)
    records = []
    for item in results:
        wanted = expected[item['id']]
        passed = item['ok'] == wanted['ok'] and item['stdout'] == wanted['stdout']
        if not wanted['ok']:
            passed = passed and (item['error']['code'] == wanted['code'] if 'code' in wanted else item['error']['type'] == wanted['error']['type'])
        if item['stats'] is not None:
            passed = passed and item['stats']['frames'] == 0 and item['closed']['bytes'] == 0 and item['closed']['roots'] == 0
        records.append({'id': item['id'], 'classification': classification[item['id']], 'status': 'pass' if passed else 'fail', 'expected': wanted, 'actual': item})
    files = ['library-profiles.mjs', 'library-selection.mjs', 'library-catalog.mjs', 'library-profile-request.mjs', 'library/operator.py', 'licenses/POCKET-PYTHON.txt', 'check_library_profiles.py']
    return {'schema_version': 1, 'suite': 'interpreter-library-profiles/1', 'source_execution': True,
            'engine': 'pocket-python-source/1', 'language_profile': 'core-source/1', 'target': target,
            'host_version': version, 'reference': platform.python_version(),
            'inputs_sha256': {name: hashlib.sha256((ROOT / name).read_bytes().replace(b'\r\n', b'\n')).hexdigest() for name in files},
            'comparison': 'Common source compares stdout and error types with CPython. Missing-library cases intentionally refuse; wrapper traceback frames are retained, not equated to native stdlib frames.',
            'cases': records, 'summary': {status: sum(item['status'] == status for item in records) for status in ['pass', 'fail']}}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target', choices=['node', 'browser'], default='node')
    parser.add_argument('--channel')
    parser.add_argument('--report', type=Path)
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument('--colorsys', action='store_true')
    selection.add_argument('--templatelib', action='store_const', dest='inspection', const='templatelib')
    selection.add_argument('--annotationlib', action='store_const', dest='inspection', const='annotationlib')
    selection.add_argument('--operator-practical', action='store_const', dest='inspection', const='operator-practical')
    selection.add_argument('--record-tools', action='store_const', dest='inspection', const='record-tools')
    selection.add_argument('--renderer-text', action='store_const', dest='inspection', const='renderer-text')
    selection.add_argument('--terminal-text', action='store_const', dest='inspection', const='terminal-text')
    selection.add_argument('--record-reflection', action='store_const', dest='inspection', const='record-reflection')
    selection.add_argument('--dataclass-records', action='store_const', dest='inspection', const='dataclass-records')
    selection.add_argument('--bisect-search', action='store_const', dest='inspection', const='bisect-search')
    selection.add_argument('--itertools-recipes', action='store_const', dest='inspection', const='itertools-recipes')
    selection.add_argument('--math-real', action='store_const', dest='inspection', const='math-real')
    selection.add_argument('--json-basic', action='store_const', dest='inspection', const='json-basic')
    selection.add_argument('--random-seeded', action='store_const', dest='inspection', const='random-seeded')
    args = parser.parse_args()
    if args.inspection:
        report = check_inspection_library(args.target, args.channel, args.inspection)
    else:
        report = (check_colorsys if args.colorsys else check)(args.target, args.channel)
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report['summary']))
    for case in report['cases']:
        if case['status'] == 'fail':
            print(json.dumps(case))
    sys.exit(bool(report['summary']['fail']))
