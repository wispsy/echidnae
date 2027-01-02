"""Record the reviewed optional library sources without importing their code."""

import argparse
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]


def encoded(value):
    return (json.dumps(value, indent=2, sort_keys=True) + '\n').encode()


def descriptor(path):
    data = (ROOT / 'runtime' / path).read_bytes().replace(b'\r\n', b'\n')
    return {'path': path, 'size_bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}


def catalog():
    notice = descriptor('licenses/POCKET-PYTHON.txt')
    profiles = [
        {'id': 'core-only/1', 'modules': []},
        {'id': 'operator/1', 'modules': [
            {'name': 'operator', 'package': False, 'imports': [],
             'source': descriptor('library/operator.py'), 'notice': notice},
        ]},
        {'id': 'record-tools/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': 'collections', 'package': True, 'imports': [],
             'source': descriptor('library/collections/records.py'), 'notice': notice},
            {'name': 'functools', 'package': False, 'imports': [],
             'source': descriptor('library/functools-records.py'), 'notice': notice},
            {'name': 'operator', 'package': False, 'imports': [],
             'source': descriptor('library/operator-records.py'), 'notice': notice},
        ]},
        {'id': 'bisect-search/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': 'bisect', 'package': False, 'imports': [],
             'source': descriptor('library/bisect.py'), 'notice': notice},
        ]},
        {'id': 'itertools-recipes/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': 'itertools', 'package': False, 'imports': [],
             'source': descriptor('library/itertools-recipes.py'), 'notice': notice},
        ]},
        {'id': 'math-real/1', 'modules': [
            {'name': 'math', 'package': False, 'imports': [],
             'source': descriptor('library/math-real.py'), 'notice': notice},
        ]},
        {'id': 'json-basic/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': 'json', 'package': False, 'imports': [],
             'source': descriptor('library/json-basic.py'), 'notice': notice},
        ]},
        {'id': 'random-seeded/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': 'random', 'package': False, 'imports': [],
             'source': descriptor('library/random-seeded.py'), 'notice': descriptor('licenses/MT19937.txt')},
        ]},
        {'id': 'coroutine-origin/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': 'sys', 'package': False, 'imports': [],
             'source': descriptor('library/sys.py'), 'notice': notice},
        ]},
        {'id': 'annotationlib/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': 'annotationlib', 'package': False, 'imports': [],
             'source': descriptor('library/annotationlib.py'), 'notice': notice},
        ]},
        {'id': 'colorsys-hsv/1', 'modules': [
            {'name': 'colorsys', 'package': False, 'imports': [],
             'source': descriptor('library/colorsys.py'), 'notice': descriptor('licenses/CPYTHON.txt')},
        ]},
        {'id': 'dataclass-records/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': 'dataclasses', 'package': False, 'imports': [],
             'source': descriptor('library/dataclasses.py'), 'notice': notice},
        ]},
        {'id': 'record-reflection/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': name, 'package': False, 'imports': [],
             'source': descriptor(f'library/{name}.py'), 'notice': notice}
            for name in ('inspect', 'types', 'typing')
        ]},
        {'id': 'renderer-text/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': 're', 'package': False, 'imports': [],
             'source': descriptor('library/re.py'), 'notice': notice},
            {'name': 'html', 'package': True, 'imports': [],
             'source': descriptor('library/html/__init__.py'), 'notice': notice},
            {'name': 'html.parser', 'package': False, 'imports': [],
             'source': descriptor('library/html/parser.py'), 'notice': notice},
            {'name': 'urllib', 'package': True, 'imports': [],
             'source': descriptor('library/urllib/__init__.py'), 'notice': notice},
            {'name': 'urllib.parse', 'package': False, 'imports': [],
             'source': descriptor('library/urllib/parse.py'), 'notice': notice},
        ]},
        {'id': 'spatial-ui-metadata/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': 'importlib', 'package': True, 'imports': [],
             'source': descriptor('library/importlib/__init__.py'), 'notice': notice},
            {'name': 'importlib.metadata', 'package': False, 'imports': [],
             'source': descriptor('library/importlib/metadata.py'), 'notice': notice},
        ]},
        {'id': 'spatial-ui-live/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': 'dataclasses', 'package': False, 'imports': [],
             'source': descriptor('library/dataclasses.py'), 'notice': notice},
            {'name': 'json', 'package': False, 'imports': [],
             'source': descriptor('library/json.py'), 'notice': notice},
            {'name': 're', 'package': False, 'imports': [],
             'source': descriptor('library/re.py'), 'notice': notice},
            {'name': 'types', 'package': False, 'imports': [],
             'source': descriptor('library/types.py'), 'notice': notice},
            {'name': 'spatial_ui', 'package': True, 'imports': [],
             'source': descriptor('library/spatial_ui/__init__.py'), 'notice': notice},
            {'name': 'spatial_ui.forms', 'package': False, 'imports': ['dataclasses', 're'],
             'source': descriptor('library/spatial_ui/forms.py'), 'notice': descriptor('licenses/SPATIAL-UI.txt')},
            {'name': 'spatial_ui.rest', 'package': False, 'imports': ['dataclasses', 're', 'spatial_ui.forms', 'types'],
             'source': descriptor('library/spatial_ui/rest.py'), 'notice': descriptor('licenses/SPATIAL-UI.txt')},
            {'name': 'spatial_ui.live', 'package': False, 'imports': ['dataclasses', 'json', 'spatial_ui.rest'],
             'source': descriptor('library/spatial_ui/live.py'), 'notice': descriptor('licenses/SPATIAL-UI.txt')},
        ]},
        {'id': 'spatial-ui-records/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': 'dataclasses', 'package': False, 'imports': [],
             'source': descriptor('library/dataclasses.py'), 'notice': notice},
            {'name': 'spatial_ui', 'package': True, 'imports': [],
             'source': descriptor('library/spatial_ui/__init__.py'), 'notice': notice},
            {'name': 'spatial_ui.geometry', 'package': False, 'imports': ['dataclasses'],
             'source': descriptor('library/spatial_ui/geometry.py'), 'notice': descriptor('licenses/SPATIAL-UI.txt')},
            {'name': 'spatial_ui.motion', 'package': False, 'imports': ['dataclasses', 'spatial_ui.geometry'],
             'source': descriptor('library/spatial_ui/motion.py'), 'notice': descriptor('licenses/SPATIAL-UI.txt')},
        ]},
        {'id': 'spatial-ui-layout/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': 'dataclasses', 'package': False, 'imports': [],
             'source': descriptor('library/dataclasses.py'), 'notice': notice},
            {'name': 'spatial_ui', 'package': True, 'imports': [],
             'source': descriptor('library/spatial_ui/__init__.py'), 'notice': notice},
            {'name': 'spatial_ui.geometry', 'package': False, 'imports': ['dataclasses'],
             'source': descriptor('library/spatial_ui/geometry.py'), 'notice': descriptor('licenses/SPATIAL-UI.txt')},
            {'name': 'graphlib', 'package': False, 'imports': [],
             'source': descriptor('library/graphlib.py'), 'notice': notice},
            {'name': 'types', 'package': False, 'imports': [],
             'source': descriptor('library/types.py'), 'notice': notice},
        ]},
        {'id': 'templatelib/1', 'modules': [
            {'name': 'string', 'package': True, 'imports': [],
             'source': descriptor('library/string/__init__.py'), 'notice': notice},
            {'name': 'string.templatelib', 'package': False, 'imports': [],
             'source': descriptor('library/string/templatelib.py'), 'notice': descriptor('licenses/CPYTHON.txt')},
        ]},
        {'id': 'pattern-abcs/1', 'language_profile': 'classes-source/1', 'modules': [
            {'name': 'abc', 'package': False, 'imports': [],
             'source': descriptor('library/abc.py'), 'notice': notice},
            {'name': 'collections', 'package': True, 'imports': [],
             'source': descriptor('library/collections/__init__.py'), 'notice': notice},
            {'name': 'collections.abc', 'package': False, 'imports': ['abc'],
             'source': descriptor('library/collections/abc.py'), 'notice': notice},
        ]},
    ]
    by_id = {profile['id']: profile for profile in profiles}
    by_id['record-reflection/1']['modules'].extend(
        module for profile in ('dataclass-records/1', 'json-basic/1') for module in by_id[profile]['modules'])
    renderer_text = by_id['renderer-text/1']['modules']
    terminal_modules = [
        {'name': name, 'package': False, 'imports': [],
         'source': descriptor(f'library/{name}-output.py'), 'notice': notice}
        for name in ('os', 'sys', 'ctypes')
    ]
    terminal_modules.extend(module for module in renderer_text if module['name'] == 're')
    terminal_modules.extend(module for module in by_id['record-reflection/1']['modules'] if module['name'] == 'typing')
    profiles.append({'id': 'terminal-text/1', 'language_profile': 'classes-source/1', 'modules': terminal_modules})
    html_records = [*renderer_text, *by_id['dataclass-records/1']['modules'], *by_id['bisect-search/1']['modules']]
    profiles.append({'id': 'html-records/1', 'language_profile': 'classes-source/1', 'modules': html_records})
    renderer_sources = ('pattern-abcs/1', 'renderer-text/1', 'spatial-ui-layout/1', 'templatelib/1', 'annotationlib/1')
    renderer = [module for name in renderer_sources for module in by_id[name]['modules']
                if not module['name'].startswith('spatial_ui')]
    renderer = [{**module, 'imports': ['annotationlib']} if module['name'] == 'dataclasses' else module
                for module in renderer]
    renderer.extend({'name': name, 'package': False, 'imports': [],
                     'source': descriptor(f'library/{name}.py'), 'notice': notice}
                    for name in ('json', 'math', 'typing'))
    profiles.append({'id': 'spatial-ui-renderer/1', 'language_profile': 'classes-source/1', 'modules': renderer})
    return {value['id']: {**value, 'fingerprint': hashlib.sha256(encoded(value)).hexdigest()}
            for value in profiles}


def outputs():
    profiles = catalog()
    return {
        ROOT / 'runtime/library-catalog.mjs': '// Reviewed source/notice identities; generated by scripts/lock_library_profiles.py.\nexport const LIBRARY_CATALOG = ' + json.dumps(profiles, indent=2, sort_keys=True) + ';\n',
        ROOT / 'packages/python/echidnae-python/src/echidnae/python/_library_lock.py': '"""Reviewed optional library identities; generated without executing library code."""\n\nLIBRARY_PROFILES = ' + repr(profiles) + '\n'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true', help='Refresh reviewed library source/notice identities.')
    args = parser.parse_args()
    for path, text in outputs().items():
        if args.write:
            path.write_text(text, encoding='utf-8', newline='\n')
        elif not path.is_file() or path.read_text(encoding='utf-8') != text:
            sys.exit('Library catalog differs; review the sources before refreshing it.')
    print('Optional library catalog verified')
