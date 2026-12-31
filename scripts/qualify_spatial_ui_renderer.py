"""Compare an isolated original Spatial UI installation and its Shimify reduction."""

import argparse
import ast
import hashlib
from importlib.metadata import distributions
import json
import runpy
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import tomllib

from probe_spatial_ui import ROOT, renderer_closure, request, run_browser
from spatial_ui_lifespan import lifespan_modules, lifespan_source, unit


WORKLOAD = ROOT / 'tests/fixtures/interpreter/spatial_ui_renderer_workload.py'
INPUTS = WORKLOAD.with_name('spatial_ui_fixture_inputs.py')
STAGES = WORKLOAD.with_name('spatial_ui_renderer_stages.py')
LAYOUT_GRAPH = WORKLOAD.with_name('spatial_ui_layout_graph.py')
PREREQUISITES = WORKLOAD.with_name('spatial_ui_renderer_prerequisites.py')
SHIMIFY_REVISION = '915bb463bbf804c5171e551deebd3effa9a78e90'
SHIMIFY_VERSION = '0.3.2'
RENDERER_RESOURCES = ('static/runtime.js', 'static/live.js')
INTERPRETER_MODULES = ('spatial_ui.templates', 'spatial_ui.rendering', 'spatial_ui.layout', 'spatial_ui.motion')
RENDERER_ENTRY_MODULES = ('spatial_ui.layout', 'spatial_ui.motion', 'spatial_ui.rendering', 'spatial_ui.templates')


def verify_install(root, closure):
    matched = [item for item in distributions(path=[root]) if item.metadata['Name'] == 'spatial-ui']
    distribution, = matched
    if distribution.version != closure['distribution']['version']:
        raise ValueError('The installation differs from the pinned Spatial UI version.')
    for record in closure['modules'].values():
        content = (root / record['path'].removeprefix('src/')).read_bytes()
        if hashlib.sha256(content).hexdigest() != record['sha256']:
            raise ValueError(f"Installed source bytes differ for {record['path']}.")
    for filename, record in closure['package_files'].items():
        if filename == 'LICENSE':
            path, = (path for path in distribution.files if path.name == filename and path.parent.name == 'licenses')
            content = distribution.locate_file(path).read_bytes()
        else:
            content = (root / filename.removeprefix('src/')).read_bytes()
        if hashlib.sha256(content).hexdigest() != record['sha256']:
            raise ValueError(f'Installed package bytes differ for {filename}.')


def process(*args):
    return subprocess.run([sys.executable, '-I', '-S', '-X', 'utf8', *args],
                          capture_output=True, text=True, encoding='utf-8', timeout=30)


def completed_output(result):
    if result.returncode:
        raise RuntimeError(result.stderr.strip())
    return json.loads(result.stdout)


def verify_reduced_resources(root, manifest, expected):
    mapped = {item['path']: item for item in manifest['resources'] if item['package'] == 'spatial_ui'}
    if len(manifest['resources']) != len(expected) or set(mapped) != set(expected):
        raise ValueError('Reduced renderer resource scope differs from the pinned requirements.')
    for name, identity in expected.items():
        record = mapped[name]
        path = '_sources/spatial_ui/' + name
        if record['output'] != path or any(record[key] != identity[key] for key in ('sha256', 'size_bytes')):
            raise ValueError(f'Reduced renderer resource identity differs for {name}.')
        content = (root / path).read_bytes()
        if len(content) != identity['size_bytes'] or hashlib.sha256(content).hexdigest() != identity['sha256']:
            raise ValueError(f'Reduced renderer resource bytes differ for {name}.')


def lifespan_resource_module(root, expected):
    data = {name: (root / 'spatial_ui' / name).read_bytes() for name in expected}
    for name, content in data.items():
        if len(content) != expected[name]['size_bytes'] or hashlib.sha256(content).hexdigest() != expected[name]['sha256']:
            raise ValueError('The renderer resource differs from its pinned identity: ' + name)
    return unit('importlib.resources', f"""
_ASSETS = {data!r}

class Resource:
    def __init__(self, path):
        self.path = path

    def read_bytes(self):
        return _ASSETS[self.path]


class Package:
    def joinpath(self, directory, filename):
        path = directory + '/' + filename
        if path not in _ASSETS:
            raise ValueError('Resource is outside the lifespan grant.')
        return Resource(path)


def files(package):
    if package != 'spatial_ui':
        raise ValueError('Package is outside the lifespan grant.')
    return Package()
""")


def interpreter_lifespan_resources(installed, reduced, expected, target, channel):
    """Qualify the finite resource expression without an ambient loader."""
    entry = {
        'name': 'app', 'package': False, 'imports': ['importlib.resources'],
        'notice': 'Spatial UI lifecycle resource qualification fixture.',
        'source': """
from importlib.resources import files

runtime = files('spatial_ui').joinpath('static', 'runtime.js').read_bytes()
live = files('spatial_ui').joinpath('static', 'live.js').read_bytes()
for package, directory, name in (('other', 'static', 'runtime.js'),
                                 ('spatial_ui', '..', 'runtime.js'),
                                 ('spatial_ui', 'static', 'demo.css')):
    try:
        files(package).joinpath(directory, name).read_bytes()
    except ValueError as error:
        print(str(error))
    else:
        raise AssertionError('An undeclared resource was returned.')
""",
    }
    parent = {**entry, 'name': 'importlib', 'package': True, 'imports': [], 'source': ''}
    cases = []
    for variant, root in (('original', installed), ('reduced', reduced)):
        loader = lifespan_resource_module(root, expected)
        cases.append({'id': variant, 'modules': [entry, parent, loader],
                      'compileOptions': {'languageProfile': 'classes-source/1'}, 'exports': ['runtime', 'live'],
                      'options': {'maxSteps': 10000, 'maxWork': 20000000}})
    if target == 'node':
        response = subprocess.run(['node', str(ROOT / 'runtime/source-runner.mjs')],
                                  input=json.dumps(cases), capture_output=True, text=True,
                                  encoding='utf-8', check=True, timeout=30)
        report = json.loads(response.stdout)
        host, results = report['host'], report['results']
    else:
        host, results = run_browser({'worker': 'source-worker.mjs'}, cases, channel)
    if sorted(result['id'] for result in results) != sorted(case['id'] for case in cases):
        raise ValueError('A lifespan resource variant is missing.')
    reports = {}
    for result in results:
        variant = result['id']
        if not result['ok']:
            raise ValueError(f'Spatial UI lifespan resource replay {variant} failed: {result["error"]}')
        refusals = result['stdout'].splitlines()
        resources = {}
        for name in RENDERER_RESOURCES:
            value = result['exports'][Path(name).stem]
            if value['type'] != 'bytes':
                raise ValueError('A lifespan resource must be immutable bytes: ' + name)
            content = bytes(value['bytes'])
            resources[name] = {'sha256': hashlib.sha256(content).hexdigest(), 'size_bytes': len(content)}
        if resources != expected or refusals != ['Package is outside the lifespan grant.',
                                                  'Resource is outside the lifespan grant.',
                                                  'Resource is outside the lifespan grant.']:
            raise ValueError('The lifespan resource response exceeded the selected scope.')
        closed = result['closed']
        if any(closed[key] for key in ('bytes', 'objects', 'roots', 'frames', 'external')):
            raise ValueError('The lifespan resource replay retained state.')
        reports[variant] = {'assets': resources, 'refusals': refusals, 'closed': closed}
    return {'host': host, 'variants': reports}


def explain_reduction(shimify, workload, installed, resources):
    explicit_policy = (
        'import json, sys; from pathlib import Path; sys.path.insert(0, sys.argv[1]); '
        'from shimify.analyzer import analyze; from shimify.resources import BinaryResource, ResourcePolicy; '
        'grants = tuple(BinaryResource("spatial_ui", path, identity["sha256"]) '
        'for path, identity in json.loads(sys.argv[4]).items()); '
        'policy = ResourcePolicy(versions=("spatial-ui",), binary_resources=grants); '
        'graph = analyze(Path(sys.argv[2]), search_paths=(Path(sys.argv[3]),), resource_policy=policy); '
        'print(json.dumps(graph.to_dict()["diagnostics"]))'
    )
    return completed_output(process('-c', explicit_policy, str(shimify / 'src'), str(workload),
                                    str(installed), json.dumps(resources)))


def renderer_sources(installed, reduced, manifest):
    entries = {record['module']: record for record in manifest['sources']}
    sources = {}
    for module in INTERPRETER_MODULES:
        path = Path(*module.split('.')).with_suffix('.py')
        record = entries[module]
        relative = path.as_posix()
        expected_path = '_sources/' + relative
        if record['output'] != expected_path:
            raise ValueError(f'Unexpected reduced path for {module}.')
        original_bytes = (installed / path).read_bytes()
        reduced_bytes = (reduced / expected_path).read_bytes()
        if hashlib.sha256(reduced_bytes).hexdigest() != record['sha256'] or len(reduced_bytes) != record['size_bytes']:
            raise ValueError(f'Reduced source bytes differ from the manifest for {module}.')
        sources[module] = {
            'original': original_bytes.decode('utf-8'),
            'reduced': reduced_bytes.decode('utf-8'),
        }
    return sources



def renderer_package_sources(installed, reduced, manifest, closure):
    entries = {record['module']: record for record in manifest['sources']
               if record['module'] == 'spatial_ui' or record['module'].startswith('spatial_ui.')}
    if entries.keys() != closure['modules'].keys():
        raise ValueError('Reduced package module set differs from the original closure.')
    notice = next(path for path in (reduced / 'LICENSES').rglob('*') if path.is_file()
                  and hashlib.sha256(path.read_bytes()).hexdigest() == closure['package_files']['LICENSE']['sha256'])
    modules = {'original': [], 'reduced': []}
    external = set()
    for name, item in closure['modules'].items():
        relative = item['path'].removeprefix('src/')
        reduced_record = entries[name]
        expected_path = '_sources/' + relative
        content = (reduced / expected_path).read_bytes()
        if (reduced_record['output'] != expected_path or len(content) != reduced_record['size_bytes'] or
                hashlib.sha256(content).hexdigest() != reduced_record['sha256']):
            raise ValueError(f'Reduced source bytes differ from the manifest for {name}.')
        imports = {record['module'] for record in item['imports']}
        external.update(imports - entries.keys())
        record = {'name': name, 'package': relative.endswith('/__init__.py'),
                  'imports': sorted(imports & entries.keys()), 'notice': notice.read_text(encoding='utf-8')}
        for variant, source in (('original', (installed / relative).read_bytes()), ('reduced', content)):
            modules[variant].append({**record, 'source': source.decode('utf-8')})
    return modules, sorted(external)


def renderer_entry_inventory(closure):
    """Select exact renderer modules behind an explicit empty package parent."""
    pending = list(RENDERER_ENTRY_MODULES)
    selected = {}
    package_modules = closure['modules']
    while pending:
        name = pending.pop()
        if name in selected:
            continue
        selected[name] = package_modules[name]
        pending.extend(item['module'] for item in package_modules[name]['imports']
                       if item['module'] in package_modules and item['module'] != 'spatial_ui')
    external = sorted({item['module'] for record in selected.values() for item in record['imports']
                       if item['module'] not in selected and item['module'] != 'spatial_ui'})
    return {'entry_modules': RENDERER_ENTRY_MODULES, 'package_parent': 'empty',
            'modules': dict(sorted(selected.items())), 'external_imports': external,
            'resource_grants': []}


def interpreter_package_closure(variants, external_imports, target, channel):
    entry = {'name': 'app', 'package': False, 'imports': ['spatial_ui'],
             'notice': 'Spatial UI renderer package import probe.',
             'source': 'from spatial_ui import Grid, at, html, render\nprint("renderer imports ready")\n'}
    notice = (ROOT / 'runtime/licenses/POCKET-PYTHON.txt').read_text(encoding='utf-8')
    metadata = [{'name': name, 'package': not name.endswith('.metadata'), 'imports': [],
                 'notice': notice, 'source': (ROOT / path).read_text(encoding='utf-8')}
                for name, path in (('importlib', 'runtime/library/importlib/__init__.py'),
                                   ('importlib.metadata', 'runtime/library/importlib/metadata.py'))]
    cases = [
        {'id': variant, 'modules': [entry, *metadata, *[
            {**module, 'imports': [*module['imports'], 'importlib.metadata']}
            if module['name'] == 'spatial_ui' else module for module in modules]],
         'compileOptions': {'languageProfile': 'classes-source/1',
                            'moduleInstructionLimits': {'spatial_ui.table_binding': 8192}}}
        for variant, modules in variants.items()
    ]
    host, observations = run_interpreter_cases(cases, target, channel)
    results = {}
    for variant, result in observations.items():
        error = result.get('error') or {}
        results[variant] = {'ok': result['ok'], 'stdout': result['stdout'],
                            'error': {name: error.get(name) for name in ('code', 'type', 'phase', 'message', 'location')}}
    if results['original'] != results['reduced']:
        raise ValueError(f'Original and reduced package import observations differ: {results}')
    return {'host': host, 'external_imports': external_imports, 'variants': results,
            'modules': sorted(item['name'] for item in variants['original'])}


def composed_lifespan_cases(variants, closure, installed, reduced, assets, expected):
    profile = 'spatial-ui-renderer/1'
    libraries = profile_libraries(profile)
    entry = unit('app', lifespan_source(assets), imports=('json', 'importlib.resources', 'spatial_ui'))
    cases = []
    for variant, root in (('original', installed), ('reduced', reduced)):
        external = lifespan_modules(lifespan_resource_module(root, assets))
        granted = {module['name'] for module in (*external, *libraries)} | closure['modules'].keys()
        modules = []
        for module in variants[variant]:
            imports = closure['modules'][module['name']]['imports']
            modules.append({**module, 'imports': sorted({item['module'] for item in imports} & granted)})
        cases.append({
            'id': f'asgi-lifespan:{variant}', 'modules': [entry, *modules, *external], 'profile': profile,
            'libraries': libraries, 'compileOptions': {'languageProfile': 'classes-source/1',
                'moduleInstructionLimits': {'spatial_ui.table_binding': 8192}},
            'options': {'maxSteps': 100000, 'maxWork': 100000000}, 'memoryLimits': {'maxObjects': 8192},
            'measureWork': True, 'measureOwners': True,
        })
    return {'cases': cases, 'expected': expected}


def cpython_renderer_entry(root, app, workload, inventory):
    launch = (
        'import json, runpy, sys, types; '
        'package = types.ModuleType("spatial_ui"); '
        'package.__path__ = [sys.argv[1]]; sys.modules["spatial_ui"] = package; '
        'sys.path.insert(0, sys.argv[2]); '
        'result = runpy.run_path(sys.argv[3])["renderer_observations"](); '
        'modules = sorted(name for name in sys.modules if name.startswith("spatial_ui.")); '
        'print(json.dumps({"result": result, "modules": modules}, sort_keys=True))'
    )
    report = completed_output(process('-c', launch, str(root / 'spatial_ui'), str(app), str(workload)))
    outside = set(report['modules']) - inventory['modules'].keys()
    missing = set(RENDERER_ENTRY_MODULES) - set(report['modules'])
    if outside or missing:
        raise ValueError(f'Renderer-only CPython execution loaded unexpected modules {sorted(outside)} or missed {sorted(missing)}.')
    return report


def renderer_prerequisite_modules():
    notice = (ROOT / 'runtime/licenses/POCKET-PYTHON.txt').read_text(encoding='utf-8')
    return {name: {'name': name, 'package': False, 'imports': [], 'notice': notice,
                   'source': (ROOT / f'runtime/library/{name}.py').read_text(encoding='utf-8')}
            for name in ('math', 'typing')}


def interpreter_renderer_prerequisites(modules, target, channel):
    source = PREREQUISITES.read_text(encoding='utf-8') + '\nobserve()\n'
    expected = completed_text(process(str(PREREQUISITES)))
    entry = {'name': 'app', 'package': False, 'imports': list(modules),
             'notice': 'Spatial UI renderer prerequisite observations.', 'source': source}
    case = {'id': 'renderer-prerequisites', 'modules': [entry, *modules.values()],
            'compileOptions': {'languageProfile': 'classes-source/1'},
            'options': {'maxSteps': 100000, 'maxWork': 100000000}}
    host, results = run_interpreter_cases([case], target, channel)
    result = results[case['id']]
    if not result['ok'] or result['stdout'] != expected:
        raise ValueError(f'Renderer prerequisite observations differ from CPython: {result}')
    if any(result['closed'][key] for key in ('bytes', 'objects', 'roots', 'frames', 'external')):
        raise ValueError('Renderer prerequisite probe retained interpreter state.')
    return {'host': host, 'stdout': result['stdout'],
            'sources': {name: hashlib.sha256(module['source'].encode()).hexdigest()
                        for name, module in modules.items()},
            'closed': result['closed']}


def mapping_fixture(target, channel):
    path = WORKLOAD.with_name('spatial_ui_renderer_mapping.py')
    entry = {'name': 'app', 'package': False, 'imports': ['collections.abc', 'types'],
             'source': path.read_text(encoding='utf-8'), 'notice': 'Spatial UI Mapping observations.'}
    types = {'name': 'types', 'package': False, 'imports': [],
             'source': (ROOT / 'runtime/library/types.py').read_text(encoding='utf-8'),
             'notice': (ROOT / 'runtime/licenses/POCKET-PYTHON.txt').read_text(encoding='utf-8')}
    case = {'id': 'renderer-mapping', 'modules': [entry, types],
            'compileOptions': {'languageProfile': 'classes-source/1'},
            'options': {'maxSteps': 100000, 'maxWork': 100000000},
            'profile': 'pattern-abcs/1', 'libraries': profile_libraries('pattern-abcs/1')}
    host, observations = run_interpreter_cases([case], target, channel)
    result = observations[case['id']]
    expected = completed_text(process(str(path)))
    if not result['ok'] or result['stdout'] != expected:
        raise ValueError(f"Renderer Mapping differs from CPython: {result.get('error') or result['stdout']}")
    if any(result['closed'][key] for key in ('bytes', 'objects', 'roots', 'frames', 'external')):
        raise ValueError('Renderer Mapping probe retained interpreter state.')
    return {'host': host, 'stdout': expected, 'closed': result['closed']}


def interpreter_renderer_entry(variants, inventory, prerequisites, target, channel):
    allowed = set(inventory['modules']) | {'spatial_ui'}
    source = ('from spatial_ui.layout import Grid, at\n'
              'from spatial_ui.motion import Transition\n'
              'from spatial_ui.templates import html\n'
              'from spatial_ui.rendering import render\n'
              'print("renderer entry ready")\n')
    entry = {'name': 'app', 'package': False, 'imports': list(RENDERER_ENTRY_MODULES),
             'notice': 'Spatial UI renderer-only entry probe.', 'source': source}
    stages = (
        ('original-grants', (), 'math'),
        ('math', ('math',), 'collections.abc'),
        ('math-and-literal', ('math', 'typing'), 'collections.abc'),
        ('mapping', ('math', 'typing', 'collections.abc'), 'dataclasses'),
    )
    cases = []
    for stage, grants, _ in stages:
        profile = 'pattern-abcs/1' if 'collections.abc' in grants else None
        if not set(grants) <= set(inventory['external_imports']):
            raise ValueError(f'Unexpected external renderer grant in {stage}.')
        for variant, modules in variants.items():
            selected = []
            for module in modules:
                name = module['name']
                if name not in allowed:
                    continue
                if name == 'spatial_ui':
                    selected.append({**module, 'imports': [], 'source': ''})
                    continue
                lexical = {item['module'] for item in inventory['modules'][name]['imports']}
                imports = sorted(lexical & (allowed | set(grants)))
                selected.append({**module, 'imports': imports})
            cases.append({'id': f'{stage}:{variant}',
                          'modules': [entry, *selected, *(prerequisites[name] for name in grants if name in prerequisites)],
                          'compileOptions': {'languageProfile': 'classes-source/1'},
                          'options': {'maxSteps': 100000, 'maxWork': 100000000},
                          **({'profile': profile, 'libraries': profile_libraries(profile)} if profile else {})})
    host, observations = run_interpreter_cases(cases, target, channel)
    comparisons = {}
    for stage, grants, next_import in stages:
        results = {}
        for variant in variants:
            result = observations[f'{stage}:{variant}']
            error = result.get('error') or {}
            results[variant] = {'ok': result['ok'], 'stdout': result['stdout'],
                                'error': {key: error.get(key) for key in ('code', 'type', 'phase', 'message', 'location')}}
            if any(result['closed'][key] for key in ('bytes', 'objects', 'roots', 'frames', 'external')):
                raise ValueError('Renderer entry probe retained interpreter state.')
            if (result['ok'] or result['stdout'] or error.get('type') != 'ImportError' or
                    error.get('message') != f'Import is not declared for spatial_ui.layout: {next_import}'):
                raise ValueError(f'Unexpected boundary at {stage}:{variant}: {results[variant]}')
        if results['original'] != results['reduced']:
            raise ValueError(f'Original and reduced renderer entry observations differ at {stage}: {results}')
        comparisons[stage] = {'variants': results, 'external_imports_granted': list(grants)}
    return {'host': host, **comparisons['mapping'], 'stages': comparisons}


RESPONSIVE_SOURCE = '''
from spatial_ui.layout import Breakpoint, Grid, LayoutError, at
from spatial_ui.rendering import render
from spatial_ui.templates import html


def observe_responsive():
    grid = Grid(4, 4, mode='reflow', breakpoints=(
        Breakpoint(400, 6, 4, {'card': at(1, 0, 3, 2)}),
        Breakpoint(800, 8, 3, {'card': at(4, 0, 4, 2)}),
    ))
    base = at(0, 0, 3, 2)
    widths = []
    for width in (399, 400, 799, 800):
        layout = grid.resolve({'card': base}, container_width=width)
        card = layout.rects['card']
        widths.append([width, layout.columns, layout.rows, card.x, card.width])

    result = render(html(t'<main layout={grid}>'
                         t'<section key="card" place={base} layout={Grid(2, 2)}>'
                         t'<p key="child" place={at(0, 0, 2, 2)}>Nested</p>'
                         t'</section></main>'))
    invalid = Grid(4, 4, mode='reflow', breakpoints=(Breakpoint(400, 1, 1),))
    try:
        invalid.resolve({'card': base}, container_width=400)
    except LayoutError as error:
        rejected = [type(error).__name__, str(error)]
    else:
        raise AssertionError('The breakpoint allowed an out-of-bounds placement.')
    return {'widths': widths, 'markup': result.markup, 'css': result.css, 'rejected': rejected}
'''


def cpython_responsive(root, app):
    launch = (
        'import json, sys, types; '
        'from unittest.mock import patch; '
        'package = types.ModuleType("spatial_ui"); '
        'package.__path__ = [sys.argv[1]]; sys.modules["spatial_ui"] = package; '
        'sys.path.insert(0, sys.argv[2]); '
        'from spatial_ui import templates; from spatial_ui_fixture_inputs import FixtureInputs; '
        'inputs = FixtureInputs(("0123456789abcdef0123456789abcdef",), ())\n'
        'with patch.object(templates, "uuid", inputs):\n'
        ' namespace = {}; exec(sys.argv[3], namespace)\n'
        ' result = namespace["observe_responsive"]()\n'
        'inputs.require_exhausted(); print(json.dumps(result))'
    )
    return completed_output(process('-c', launch, str(root / 'spatial_ui'), str(app), RESPONSIVE_SOURCE))


TABLE_SOURCE = r'''
import json
import renderer_inputs
from spatial_ui import table
from spatial_ui.rendering import render

def layout_case(index):
    global view, calls
    if index == 0:
        column = table.TableColumn('name', 'Display & name', True)
        page = table.TablePage('products', '1', (column,), (table.TableRow('r1', ('tea <milk>',)),))
        view = table.TableView(page, title='Inventory', order=(('name', True),))
        calls = []
        view.on_sort = lambda name: calls.append(name)
        renderer_inputs.configure(tuple(str(i) * 32 for i in range(1, 6)), ('A' * 32, 'B' * 32))
        return

    observed = render(view.render())
    for callback in observed.events.values():
        callback()
    renderer_inputs.require_exhausted()
    try:
        view.select('missing', 'name')
    except table.TableError as error:
        rejected = str(error)
    print(json.dumps({'markup': observed.markup, 'css': observed.css, 'table_css': table.TABLE_CSS,
                      'events': list(observed.events), 'calls': calls, 'selected': list(view.selected),
                      'rejected': rejected}, ensure_ascii=False, allow_nan=False, separators=(',', ':')))
'''


def cpython_table(root, app):
    launch = '''
import sys, types
from unittest.mock import patch

package = types.ModuleType("spatial_ui")
package.__path__ = [sys.argv[1]]
sys.modules["spatial_ui"] = package
sys.path.insert(0, sys.argv[2])
from spatial_ui import rendering, templates
from spatial_ui_fixture_inputs import FixtureInputs

inputs = types.ModuleType("renderer_inputs")
sys.modules["renderer_inputs"] = inputs

def configure(markers, tokens):
    inputs.active = FixtureInputs(markers, tokens)
    templates.uuid = rendering.secrets = inputs.active

inputs.configure = configure
inputs.require_exhausted = lambda: inputs.active.require_exhausted()
namespace = {}
with patch.object(templates, "uuid", None), patch.object(rendering, "secrets", None):
    exec(sys.argv[3], namespace)
    for index in range(2):
        namespace["layout_case"](index)
'''
    return completed_output(process('-c', launch, str(root / 'spatial_ui'), str(app), TABLE_SOURCE))


def table_renderer_cases(variants, inventory, expected):
    manifest = composed_renderer_cases(variants, inventory, expected)
    # The detached table uses four deterministic cell keys. Grant only these
    # input bytes, with their CPython hashlib results. Other calls fail lookup.
    values = ('name', 'r1', 'r1\0name', 'r1\0name\0button')
    digests = {value.encode(): hashlib.sha256(value.encode()).hexdigest() for value in values}
    digest_source = f'''
class Digest:
    def __init__(self, value):
        self.value = value

    def hexdigest(self):
        return self.value


_DIGESTS = {digests!r}


def sha256(data, /):
    return Digest(_DIGESTS[data])
'''
    for case, (variant, modules) in zip(manifest['cases'], variants.items(), strict=True):
        by_name = {module['name']: module for module in modules}
        entry, *grants = case['modules']
        entry.update(source=TABLE_SOURCE, imports=['json', 'renderer_inputs', 'spatial_ui',
                                                  'spatial_ui.table', 'spatial_ui.rendering'])
        # Forms, live and layout declarations are unused in a detached table. Retain
        # only their annotation types, with construction explicitly refused.
        grants = [module for module in grants if module['name'] != 'spatial_ui.rest']
        for name, bindings in (
                ('forms', ('FormBinding',)), ('live', ('LiveBinding',)),
                ('layout', ('Centered', 'Grid', 'Placement', 'Relative', 'Layout'))):
            module = next(module for module in grants if module['name'] == f'spatial_ui.{name}')
            module.update(imports=[], source='\n'.join(f'''class {binding}:
    def __init__(self, *args, **kwargs):
        raise RuntimeError("This dependency is outside the detached table fixture.")
''' for binding in bindings))
        rendering = next(module for module in grants if module['name'] == 'spatial_ui.rendering')
        rendering['imports'].append('spatial_ui.table')
        component = by_name['spatial_ui.components']
        cls, = (node for node in ast.parse(component['source']).body
                if isinstance(node, ast.ClassDef) and node.name == 'Component')
        if ast.unparse(cls.bases[0]) != 'Renderable' or cls.decorator_list or cls.keywords or len(cls.bases) != 1 or len(cls.body) != 1 or not ast.get_docstring(cls):
            raise ValueError('The table renderer requires the pinned declaration-only Component base.')
        component_source = 'from spatial_ui.templates import Renderable\n\n' + ast.get_source_segment(component['source'], cls)
        case.update(id=f'table-renderer:{variant}', layoutEntries=2, measureWork=False, measureOwners=False,
                    modules=[entry, *grants,
                             {**component, 'source': component_source, 'imports': ['spatial_ui.templates']},
                             {**by_name['spatial_ui.table'], 'imports': ['dataclasses', 'hashlib', 're',
                                                                       'spatial_ui.components', 'spatial_ui.templates']},
                             {**entry, 'name': 'hashlib', 'source': digest_source, 'imports': []}])
    return manifest


def composed_renderer_cases(variants, inventory, expected, *, responsive=False):
    profile = 'spatial-ui-renderer/1'
    libraries = profile_libraries(profile)
    admitted_libraries = {module['name'] for module in libraries}
    notice = (ROOT / 'runtime/licenses/POCKET-PYTHON.txt').read_text(encoding='utf-8')

    def record(name, source, imports=()):
        return {'name': name, 'source': source, 'imports': list(imports), 'package': False, 'notice': notice}

    fixtures = INPUTS.read_text(encoding='utf-8') + '''

_active = FixtureInputs((), ())


def configure(uuids, tokens):
    global _active
    _active = FixtureInputs(uuids, tokens)


def require_exhausted():
    _active.require_exhausted()


def uuid4():
    return _active.uuid4()


def token_urlsafe(size):
    return _active.token_urlsafe(size)
'''
    inputs = [record('renderer_inputs', fixtures),
              record('uuid', 'from renderer_inputs import uuid4\n', ('renderer_inputs',)),
              record('secrets', 'from renderer_inputs import token_urlsafe\n', ('renderer_inputs',))]
    selected = {*RENDERER_ENTRY_MODULES, 'spatial_ui.geometry', 'spatial_ui.forms', 'spatial_ui.live'}
    allowed = selected | admitted_libraries | {'spatial_ui.rest', 'spatial_ui', 'uuid', 'secrets'}
    if not selected <= inventory['modules'].keys():
        raise ValueError('The pinned renderer dependency inventory changed.')
    if responsive:
        source = RESPONSIVE_SOURCE + '''

import json
import renderer_inputs

renderer_inputs.configure(('0123456789abcdef0123456789abcdef',), ())
print(json.dumps(observe_responsive(), ensure_ascii=False, allow_nan=False, separators=(',', ':')))
renderer_inputs.require_exhausted()
'''
    else:
        source = WORKLOAD.with_name('spatial_ui_renderer_console.py').read_text(encoding='utf-8')
    entry = record('app', source, ['json', 'renderer_inputs', *RENDERER_ENTRY_MODULES])
    rest = (ROOT / 'runtime/library/spatial_ui/rest.py').read_text(encoding='utf-8')
    cases = []
    for variant, modules in variants.items():
        by_name = {module['name']: module for module in modules}
        parent = {**by_name['spatial_ui'], 'source': '', 'imports': []}
        offline_rest = {**by_name['spatial_ui.rest'], 'source': rest,
                        'imports': ['dataclasses', 're', 'types']}
        closure = [parent, offline_rest]
        for name in sorted(selected):
            lexical = {item['module'] for item in inventory['modules'][name]['imports']}
            closure.append({**by_name[name], 'imports': sorted(lexical & allowed)})
        workload = 'responsive-renderer' if responsive else 'ordinary-renderer'
        cases.append({'id': f'{workload}:{variant}', 'modules': [entry, *closure, *inputs],
                      'compileOptions': {'languageProfile': 'classes-source/1'},
                      'profile': profile, 'libraries': libraries,
                      'options': {'maxSteps': 100000, 'maxWork': 100000000},
                      'measureWork': True, 'measureOwners': True})
    return {'cases': cases, 'expected': expected}


def interpreter_composed_renderer(manifest, target, channel):
    cases = manifest['cases']
    host, observations = run_interpreter_cases(cases, target, channel, worker_timeout=60_000, node_timeout=120)
    results = {}
    for case in cases:
        result = observations[case['id']]
        if not result['ok']:
            raise ValueError(f"Spatial UI workload {case['id']} did not complete: {result['error']}")
        if json.loads(result['stdout']) != manifest['expected']:
            raise ValueError(f"Spatial UI workload {case['id']} differs from CPython: {result['stdout']}")
        if any(result['closed'][key] for key in ('bytes', 'objects', 'roots', 'frames', 'external')):
            raise ValueError(f"Spatial UI workload {case['id']} retained interpreter state.")
        if 'layoutEntries' in case:
            if not result['cancelled'] or len(result['measurements']) != case['layoutEntries'] + 1:
                raise ValueError(f"Table renderer {case['id']} did not replay each staged activation.")
            results[case['id']] = {'measurements': result['measurements'], 'closed': result['closed']}
        else:
            results[case['id']] = {'measurement': result['measurement'], 'closed': result['closed'],
                                   'retained_owners': result['retainedOwners']}
    return {'host': host, 'equal': True, 'variants': results}


def run_interpreter_cases(cases, target, channel=None, *, worker_timeout=10_000, node_timeout=30):
    if target == 'node':
        result = subprocess.check_output(['node', str(ROOT / 'runtime/source-runner.mjs')],
                                         input=json.dumps(cases), text=True, encoding='utf-8', timeout=node_timeout)
        response = json.loads(result)
        host, observations = response['host'], response['results']
    else:
        host, observations = run_browser({'worker': 'source-worker.mjs'}, cases, channel, worker_timeout=worker_timeout)
    if sorted(item['id'] for item in observations) != sorted(item['id'] for item in cases):
        raise ValueError('The interpreter omitted or duplicated a renderer case.')
    return host, {item['id']: item for item in observations}


def interpreter_closure(sources, target, channel):
    cases = [request(f'{module}:{variant}', text)
             for module, variants in sources.items() for variant, text in variants.items()]
    host, observations = run_interpreter_cases(cases, target, channel)
    modules = {}
    for module in sources:
        def observation(variant):
            result = observations[f'{module}:{variant}']
            error = result.get('error') or {}
            return {'ok': result['ok'], 'code': error.get('code'), 'type': error.get('type'),
                    'message': error.get('message'), 'phase': error.get('phase')}
        original, reduced = observation('original'), observation('reduced')
        if original != reduced:
            raise ValueError(f'Interpreter closure differs between original and reduced {module}.')
        modules[module] = original
    return {'target': target, 'host': host, 'modules': modules}


def renderer_stage_programs(sources, reference):
    variants = ('original', 'reduced')
    programs = []
    for variant in variants:
        rendering = sources['spatial_ui.rendering'][variant]
        templates = sources['spatial_ui.templates'][variant]
        renderer, = (node for node in ast.parse(rendering).body
                     if isinstance(node, ast.ClassDef) and node.name == '_Renderer')
        template_tree = ast.parse(templates)
        definitions = {node.name: ast.get_source_segment(templates, node) for node in template_tree.body
                       if isinstance(node, (ast.ClassDef, ast.FunctionDef))}
        constants = {node.targets[0].id: ast.get_source_segment(templates, node) for node in template_tree.body
                     if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name)}
        lines = rendering.splitlines(keepends=True)
        methods = {node.name: ''.join(lines[node.lineno - 1:node.end_lineno])
                   for node in renderer.body if isinstance(node, ast.FunctionDef)}
        fixture = STAGES.read_text(encoding='utf-8')
        inputs = INPUTS.read_text(encoding='utf-8')
        compiler, = (node for node in template_tree.body if isinstance(node, ast.ClassDef) and node.name == '_Compiler')
        template_lines = templates.splitlines(keepends=True)
        compiler_source = 'class _Compiler(HTMLParser):\n' + '\n'.join(
            ''.join(template_lines[node.lineno - 1:node.end_lineno]) for node in compiler.body
            if isinstance(node, ast.FunctionDef) and node.name in ('__init__', 'value', 'parts'))
        css = reference['css'].split('\n', 1)[1] + '\n'
        markup = reference['markup']
        button = markup[markup.index('<button'):markup.index('</button>') + len('</button>')]
        template_helpers = '\n'.join([
            *(constants[item] for item in ('VOID', 'TAGS', 'BOOLEAN', 'ATTRS', 'URLS', 'KEY', 'DATA')),
            definitions['validate_tag'], definitions['validate_attribute'], inputs,
        ])
        for name, members, setup, expected in (
            ('layout_rules', ['rules'], '', css),
            ('escaped_text', ['node'], '', 'tea &amp; &lt;milk&gt;\ngrid children must be keyed elements with placements\n'),
            ('button_callback', ['__init__', 'children', 'node'],
             template_helpers,
             button + '\nTrue\n' + repr(reference['calls']) + '\n' + reference['failures'][1] + '\n'
             + "unsupported or reserved attribute 'data-sui-fixture'\n"),
            ('template_marker', [], '\n'.join([inputs, compiler_source]),
             "sui0123456789abcdef0123456789abcdefx\n['<b>', 'tea & <milk>', '</b>']\n"
             + reference['failures'][0] + '\n'),
            ('composed_grid', ['__init__', 'children', 'rules', 'node'], template_helpers,
             '\n'.join([markup, reference['css'], 'True', repr(reference['calls']), ''])),
        ):
            renderer_source = 'class _Renderer:\n' + '\n'.join(methods[item] for item in members) if members else ''
            source = ('from html import escape\nfrom html.parser import HTMLParser\nimport re\n'
                      + definitions['TemplateError'] + '\n\n' + setup + '\n\n'
                      + renderer_source + '\n' + fixture + f'\n{name}()\n')
            programs.append({'id': f'{name}:{variant}', 'source': source, 'stdout': expected})
    return programs


def renderer_constructor_programs(sources, expected):
    programs = []
    workload = WORKLOAD.read_text(encoding='utf-8')
    observation = next(node for node in ast.parse(workload).body
                       if isinstance(node, ast.FunctionDef) and node.name == 'constructor_observations')
    for variant, layout in sources['spatial_ui.layout'].items():
        definitions = {node.name: node for node in ast.parse(layout).body
                       if isinstance(node, (ast.ClassDef, ast.FunctionDef))}
        grid = definitions['Grid']
        members = [node for node in grid.body if isinstance(node, ast.AnnAssign) or
                   (isinstance(node, ast.FunctionDef) and node.name == '__post_init__')]
        lines = layout.splitlines(keepends=True)
        constructor = ''.join(lines[grid.decorator_list[0].lineno - 1:grid.lineno])
        for member in members:
            text = ''.join(lines[member.lineno - 1:member.end_lineno])
            if isinstance(member, ast.AnnAssign) and isinstance(member.annotation, ast.Subscript):
                # Construction needs only the field and its default. Keep type-only
                # expressions as strings in this isolated excerpt.
                annotation = ast.get_source_segment(layout, member.annotation)
                text = text.replace(annotation, repr(annotation), 1)
            constructor += text
        source = ('from dataclasses import dataclass\nfrom spatial_ui.geometry import Rect, Size\n'
                  + constructor + '\n' + ast.get_source_segment(layout, definitions['at']) + '\n\n'
                  + ast.get_source_segment(workload, observation) + '\nconstructor_observations()\n')
        programs.append({'id': f'grid_constructor:{variant}', 'source': source, 'stdout': expected})
    return programs


def renderer_layout_programs(sources, expected):
    workload = WORKLOAD.read_text(encoding='utf-8')
    observation = [ast.get_source_segment(workload, node) for node in ast.parse(workload).body
                   if isinstance(node, ast.FunctionDef) and node.name in ('layout_case', 'layout_observations')]
    programs = []
    for variant, layout in sources['spatial_ui.layout'].items():
        lines = layout.splitlines(keepends=True)
        sections = []
        for node in ast.parse(layout).body:
            # These declarations are outside the selected default-width workload.
            if getattr(node, 'name', None) in {'Breakpoint', '_dimension', 'left_of', 'above', 'below'}:
                continue
            if isinstance(node, (ast.Expr, ast.Import)):
                continue
            if isinstance(node, ast.ImportFrom) and node.module in ('collections.abc', 'typing'):
                continue
            decorators = getattr(node, 'decorator_list', ())
            start = decorators[0].lineno if decorators else node.lineno
            section = list(lines[start - 1:node.end_lineno])
            if isinstance(node, ast.ClassDef):
                for field in node.body:
                    if isinstance(field, ast.AnnAssign) and isinstance(field.annotation, ast.Subscript):
                        annotation = ast.get_source_segment(layout, field.annotation)
                        offset = field.lineno - start
                        section[offset] = section[offset].replace(annotation, repr(annotation), 1)
            sections.append(''.join(section))
        # The excerpt selects default-width layout. It stitches the pinned
        # definitions together while leaving their method bodies intact.
        source = '\n'.join(sections + observation) + '\n'
        programs.append({'id': f'grid-layout:{variant}', 'source': source, 'stdout': expected, 'layout_entries': 7})
    return programs


def interpreter_layout(sources, expected, target, channel):
    programs = renderer_layout_programs(sources, expected)
    host, observations = stage_observations(programs, target, channel, 'spatial-ui-layout/1',
                                           worker_timeout=45_000, node_timeout=120)
    staged = {}
    for program in programs:
        result = observations[program['id']]
        if (not result['ok'] or result['stdout'] != expected or not result['cancelled'] or
                len(result['measurements']) != 8):
            raise ValueError(f"Unexpected staged layout observation: {result}")
        if any(result['closed'][key] for key in ('bytes', 'objects', 'roots', 'frames', 'external')):
            raise ValueError('Staged layout probe retained interpreter state.')
        staged[program['id']] = result['measurements']

    complete = [{key: value for key, value in program.items() if key != 'layout_entries'} for program in programs]
    for program in complete:
        program['source'] += 'layout_observations()\n'
        program['measure_work'] = True
    _, observations = stage_observations(complete, target, channel, 'spatial-ui-layout/1',
                                        worker_timeout=25_000, node_timeout=120)
    variants = {}
    for program in programs:
        result = observations[program['id']]
        error = result.get('error') or {}
        if any(result['closed'][key] for key in ('bytes', 'objects', 'roots', 'frames', 'external')):
            raise ValueError('Layout probe retained interpreter state.')
        comparison = result['ok'] and result['stdout'] == program['stdout']
        variants[program['id']] = {'equal': comparison, 'ok': result['ok'], 'stdout': result['stdout'],
                                   'error': {key: error.get(key) for key in ('type', 'code', 'message', 'location')},
                                   'measurement': result['measurement']}
        if not comparison:
            raise ValueError(f'Ordinary layout differs from CPython: {variants[program["id"]]}')
    original, reduced = variants.values()
    if original != reduced:
        raise ValueError('Layout variants reached different boundaries.')
    return {'host': host, 'equal': original['equal'], 'variants': variants, 'staged': staged}


def layout_graph_program():
    source = LAYOUT_GRAPH.read_text(encoding='utf-8')
    return {'id': 'layout-graph', 'source': source, 'stdout': completed_text(process(str(LAYOUT_GRAPH)))}


def completed_text(result):
    if result.returncode:
        raise RuntimeError(result.stderr.strip())
    return result.stdout


def profile_libraries(profile_id):
    lock = ROOT / 'packages/python/echidnae-python/src/echidnae/python/_library_lock.py'
    profile = runpy.run_path(str(lock))['LIBRARY_PROFILES'][profile_id]
    return [{**{key: item[key] for key in ('name', 'package', 'imports')},
                  **{key: (ROOT / 'runtime' / item[key]['path']).read_text(encoding='utf-8') for key in ('source', 'notice')}}
                 for item in profile['modules']]

def stage_observations(programs, target, channel, profile_id, *, worker_timeout=10_000, node_timeout=30):
    libraries = profile_libraries(profile_id)
    cases = [{'id': item['id'], 'source': item['source'], 'profile': profile_id,
              'libraries': libraries, 'compileOptions': {'languageProfile': 'classes-source/1'},
              'options': {'maxSteps': 100000, 'maxWork': 100000000},
              **({'layoutEntries': item['layout_entries']} if 'layout_entries' in item else {}),
              **({'measureWork': True} if item.get('measure_work') else {})}
             for item in programs]
    return run_interpreter_cases(cases, target, channel, worker_timeout=worker_timeout, node_timeout=node_timeout)


def interpreter_stages(programs, target, channel, profile_id='renderer-text/1'):
    host, observations = stage_observations(programs, target, channel, profile_id)
    checks = []
    for program in programs:
        result = observations[program['id']]
        if not result['ok'] or result['stdout'] != program['stdout']:
            raise ValueError(f"Renderer stage {program['id']} differs: {result.get('error') or result['stdout']}")
        if any(result['closed'][key] for key in ('bytes', 'objects', 'roots', 'frames', 'external')):
            raise ValueError(f"Renderer stage {program['id']} retained interpreter state.")
        checks.append({'id': program['id'], 'stdout': result['stdout'], 'closed': result['closed'],
                       'source_sha256': hashlib.sha256(program['source'].encode()).hexdigest()})
    return {'host': host, 'checks': checks, 'summary': {'pass': len(checks), 'fail': 0}}


def qualify(checkout, installed, shimify, *, interpreter_target=None, channel=None, stage_programs=None, constructor_programs=None, layout=False, layout_programs=None, renderer_programs=None):
    if sys.version_info[:3] != (3, 14, 7):
        raise ValueError('This workload requires CPython 3.14.7.')
    closure = renderer_closure(checkout)
    verify_install(installed, closure)
    resource_policy = {resource: closure['package_files']['src/spatial_ui/' + resource]
                       for resource in RENDERER_RESOURCES}
    status = subprocess.check_output(['git', '-C', str(shimify), 'status', '--porcelain'], text=True)
    revision = subprocess.check_output(['git', '-C', str(shimify), 'rev-parse', 'HEAD'], text=True).strip()
    version = tomllib.loads((shimify / 'pyproject.toml').read_text(encoding='utf-8'))['project']['version']
    if status or revision != SHIMIFY_REVISION or version != SHIMIFY_VERSION:
        raise ValueError('Use the clean pinned Shimify source revision for this comparison.')
    report = {'spatial_ui_revision': closure['revision'], 'shimify_revision': revision, 'shimify_version': version,
              'workload_sha256': hashlib.sha256(WORKLOAD.read_bytes()).hexdigest(),
              'fixture_inputs_sha256': hashlib.sha256(INPUTS.read_bytes()).hexdigest(),
              'resource_policy': resource_policy, 'renderer_entry_inventory': renderer_entry_inventory(closure)}
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        app = root / 'app'
        app.mkdir()
        workload = app / WORKLOAD.name
        shutil.copyfile(WORKLOAD, workload)
        shutil.copyfile(INPUTS, app / INPUTS.name)
        launch = ('import runpy, sys; sys.path[:0] = sys.argv[1:3]; '
                  'runpy.run_path(sys.argv[3], run_name="__main__")')
        original = process('-c', launch, str(installed), str(app), str(workload))
        report['original'] = completed_output(original)
        lifespan = report['original']['asgi_lifespan']
        successful = [{'type': 'lifespan.startup.complete'}, {'type': 'lifespan.shutdown.complete'}]
        for name in ('success', 'restart'):
            observed = lifespan[name]
            if (observed['messages'] != successful or observed['owner_states'] != [True, False]
                    or observed['assets'] != resource_policy or observed['error'] is not None or not observed['closed']):
                raise ValueError(f'The isolated ASGI {name} observation differs from its lifecycle contract.')
        for name, messages, owners, assets, error in (
            ('wrong_first_event', [], [], {}, 'Expected lifespan.startup'),
            ('wrong_second_event', successful[:1], [True], resource_policy, 'Expected lifespan.shutdown'),
        ):
            expected = {'messages': messages, 'owner_states': owners, 'assets': assets, 'error': error, 'closed': True}
            if lifespan[name] != expected:
                raise ValueError(f'The isolated ASGI {name} failure differs from its lifecycle contract.')

        shimify_cli = ('import runpy, sys; sys.path[:0] = sys.argv[1:3]; del sys.argv[1:3]; '
                       'runpy.run_module("shimify", run_name="__main__")')
        shimify_args = ('-c', shimify_cli, str(shimify / 'src'), str(installed))
        reduced_root = root / 'reduced'
        command = (*shimify_args, 'resources', str(workload), '--search-path', str(installed),
                   '--distribution-version', 'spatial-ui')
        grants = [argument for path, identity in resource_policy.items()
                  for argument in ('--binary-resource', f'spatial_ui:{path}:{identity["sha256"]}')]
        reduced = process(*command, *grants, '--output', str(reduced_root))
        if reduced.returncode:
            report['reduction_refusal'] = {'status': reduced.returncode, 'message': reduced.stderr.strip(),
                                          'diagnostics': explain_reduction(shimify, workload, installed, resource_policy)}
            return report
        manifest = (reduced_root / 'SHIMIFY-MANIFEST.json').read_bytes()
        report['reduced_manifest_sha256'] = hashlib.sha256(manifest).hexdigest()
        records = json.loads(manifest)
        verify_reduced_resources(reduced_root, records, resource_policy)
        report['reduced'] = completed_output(process(str(reduced_root / 'run.py')))
        if interpreter_target:
            report['lifespan_resource_fixture'] = interpreter_lifespan_resources(
                installed, reduced_root / '_sources', resource_policy, interpreter_target, channel)

        inventory = report['renderer_entry_inventory']
        original_entry = cpython_renderer_entry(installed, app, workload, inventory)
        reduced_entry = cpython_renderer_entry(reduced_root / '_sources', app, workload, inventory)
        report['renderer_entry_cpython'] = {'equal': original_entry == reduced_entry,
                                          'original': original_entry, 'reduced': reduced_entry}
        report['equal'] = report['original'] == report['reduced'] and original_entry == reduced_entry
        if report['equal'] and (interpreter_target or stage_programs or constructor_programs or layout_programs):
            sources = renderer_sources(installed, reduced_root, records)
            programs = renderer_stage_programs(sources, report['original'])
            if interpreter_target:
                variants, external = renderer_package_sources(installed, reduced_root, records, closure)
                report['package_closure'] = interpreter_package_closure(variants, external, interpreter_target, channel)
                prerequisites = renderer_prerequisite_modules()
                report['renderer_prerequisites'] = interpreter_renderer_prerequisites(
                    prerequisites, interpreter_target, channel)
                report['renderer_mapping'] = mapping_fixture(interpreter_target, channel)
                report['renderer_entry'] = interpreter_renderer_entry(
                    variants, report['renderer_entry_inventory'], prerequisites, interpreter_target, channel)
                composed = composed_renderer_cases(variants, inventory, original_entry['result'])
                report['ordinary_renderer'] = interpreter_composed_renderer(composed, interpreter_target, channel)
                responsive = cpython_responsive(installed, app)
                if responsive != cpython_responsive(reduced_root / '_sources', app):
                    raise ValueError('Original and reduced responsive observations differ.')
                responsive_cases = composed_renderer_cases(variants, inventory, responsive, responsive=True)
                report['responsive_renderer'] = {
                    'reference': responsive,
                    **interpreter_composed_renderer(responsive_cases, interpreter_target, channel),
                }
                table = cpython_table(installed, app)
                if table != cpython_table(reduced_root / '_sources', app):
                    raise ValueError('Original and reduced table observations differ.')
                table_cases = table_renderer_cases(variants, inventory, table)
                report['table_renderer'] = {
                    'reference': table,
                    **interpreter_composed_renderer(table_cases, interpreter_target, channel),
                }
                asgi_cases = composed_lifespan_cases(
                    variants, closure, installed, reduced_root / '_sources', resource_policy, lifespan)
                report['asgi_lifespan'] = interpreter_composed_renderer(asgi_cases, interpreter_target, channel)
                output_path = renderer_programs or (layout_programs.with_suffix('.renderer.json') if layout_programs else None)
                if output_path:
                    manifests = [
                        {'expected': workload['expected'], 'cases': [
                            {key: value for key, value in case.items() if key not in (
                                'libraries', 'profile', 'measureWork', 'measureOwners')}
                            for case in workload['cases']]}
                        for workload in (composed, responsive_cases, table_cases, asgi_cases)
                    ]
                    output_path.write_text(json.dumps(manifests, indent=2) + '\n', encoding='utf-8')
                report['interpreter_closure'] = interpreter_closure(sources, interpreter_target, channel)
                report['interpreter_stages'] = interpreter_stages(programs, interpreter_target, channel)
            if layout_programs:
                programs_for_layout = renderer_layout_programs(sources, report['original']['layout'])
                layout_programs.write_text(json.dumps(programs_for_layout, indent=2) + '\n', encoding='utf-8')
            if layout and interpreter_target:
                report['interpreter_layout'] = interpreter_layout(sources, report['original']['layout'], interpreter_target, channel)
                graph = layout_graph_program()
                report['interpreter_layout_graph'] = interpreter_stages([graph], interpreter_target, channel, 'spatial-ui-layout/1')
            constructors = renderer_constructor_programs(sources, report['original']['constructors'])
            if interpreter_target:
                report['interpreter_constructors'] = interpreter_stages(
                    constructors, interpreter_target, channel, 'spatial-ui-records/1')
            for path, selected in ((stage_programs, programs), (constructor_programs, constructors)):
                if path:
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_text(json.dumps({'programs': selected, 'resources': resource_policy}, indent=2) + '\n',
                                    encoding='utf-8')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('checkout', type=lambda path: Path(path).resolve())
    parser.add_argument('installed', type=lambda path: Path(path).resolve())
    parser.add_argument('shimify', type=lambda path: Path(path).resolve())
    parser.add_argument('--report', type=Path, required=True)
    parser.add_argument('--interpreter-target', choices=('node', 'browser'))
    parser.add_argument('--channel')
    parser.add_argument('--stage-programs', type=Path, help='Save the verified original and reduced stage programs for offline replay.')
    parser.add_argument('--constructor-programs', type=Path, help='Save both pinned constructor cases for offline replay.')
    parser.add_argument('--renderer-programs', type=Path, help='Save the verified ordinary renderer inputs.')
    parser.add_argument('--layout-programs', type=Path, help='Save the verified staged layout inputs.')
    parser.add_argument('--layout', action='store_true', help='Compare selected graph paths and the composed layout boundary.')
    args = parser.parse_args()
    report = qualify(args.checkout, args.installed, args.shimify,
                     interpreter_target=args.interpreter_target, channel=args.channel, stage_programs=args.stage_programs,
                     constructor_programs=args.constructor_programs, layout=args.layout,
                     layout_programs=args.layout_programs, renderer_programs=args.renderer_programs)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    if report.get('equal') is not True:
        raise SystemExit(1)
