"""Verify selected and reduced library console artifacts, including offline removal."""

import argparse
from functools import partial
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from threading import Thread

from playwright.sync_api import TimeoutError as PlaywrightTimeoutError, sync_playwright

from interpreter_browser_smoke import EXAMPLE, Handler, Server
import echidnae.python
from echidnae.python.interpreter import build_interpreter, read_interpreter

ROOT = Path(__file__).resolve().parents[1]


def qualify_offline_layout(page, receipt, programs):
    helper = (ROOT / 'runtime/layout-qualification.mjs').read_text(encoding='utf-8').removeprefix('export ')
    return page.evaluate("""async ({receipt, programs}) => {
      """ + helper + """
      const base = new URL(receipt.engine.entrypoint, location.href);
      const {compileSelectedSource} = await import(new URL('./source-modules.mjs', base));
      const {verifyLibraries} = await import(new URL('./library-selection.mjs', base));
      const {ModuleSession} = await import(new URL('./module-session.mjs', base));
      const read = async record => {
        const response = await fetch(new URL(record.path, location.href));
        if (!response.ok) throw new Error('Missing offline library asset: ' + record.path);
        return response.text();
      };
      const libraries = await Promise.all(receipt.libraries.map(async ({
        name, package: isPackage, imports, source, notice
      }) => ({name, package: isPackage, imports, source: await read(source), notice: await read(notice)})));
      const profile = await verifyLibraries(receipt.library_profile.id, libraries);
      const results = [];
      for (const program of programs) {
        const {registry} = await compileSelectedSource(program.source, profile, {languageProfile: 'classes-source/1'});
        try {
          const session = new ModuleSession(registry);
          const result = await qualifyLayout(session, program.layout_entries, {
            maxSteps: 100000, maxWork: 100000000
          });
          const closed = session.stats();
          if (result.stdout !== program.stdout || !result.cancelled ||
              result.measurements.length !== program.layout_entries + 1 ||
              ['bytes', 'objects', 'roots', 'frames', 'external'].some(key => closed[key] !== 0)) {
            throw new Error('Installed layout observation differs: ' + program.id);
          }
          results.push({id: program.id, measurements: result.measurements, closed});
        } finally {
          registry.close();
        }
      }
      return results;
    }""", {'receipt': receipt, 'programs': programs})


def qualify_offline_renderer(page, receipt, manifests):
    helper = (ROOT / 'runtime/renderer-qualification.mjs').read_text(encoding='utf-8').removeprefix('export ')
    staged = (ROOT / 'runtime/layout-qualification.mjs').read_text(encoding='utf-8').removeprefix('export ')
    results = page.evaluate("""async ({receipt, manifests}) => {
      """ + helper + staged + """
      const base = new URL(receipt.engine.entrypoint, location.href);
      const {compileSelectedModules} = await import(new URL('./source-modules.mjs', base));
      const {verifyLibraries} = await import(new URL('./library-selection.mjs', base));
      const {ModuleSession} = await import(new URL('./module-session.mjs', base));
      const read = async record => {
        const response = await fetch(new URL(record.path, location.href));
        if (!response.ok) throw new Error('Missing offline renderer library: ' + record.path);
        return response.text();
      };
      const libraries = await Promise.all(receipt.libraries.map(async ({
        name, package: isPackage, imports, source, notice
      }) => ({name, package: isPackage, imports, source: await read(source), notice: await read(notice)})));
      return replayRenderers(manifests, libraries, {verifyLibraries, compileSelectedModules, ModuleSession, qualifyLayout});
    }""", {'receipt': receipt, 'manifests': manifests})
    expected = {case['id']: workload['expected'] for workload in manifests for case in workload['cases']}
    assert sorted(case['id'] for case in results) == sorted(expected)
    for case in results:
        assert case['output'] == expected[case['id']], case
    return results


def observe_ordinary_layout(page, program):
    page.fill('#input', program['source'] + 'layout_observations()\n')
    page.click('#run')
    page.wait_for_function("()=>document.querySelector('#status').textContent!=='Running…'")
    status = page.locator('#status').inner_text()
    output = page.locator('#result').inner_text()
    if status == 'Completed':
        assert output == program['stdout'], (program['id'], output)
        outcome = 'complete'
    elif status.startswith('ExecutionLimitError: Value work budget exceeded.'):
        outcome = 'value-work'
    elif status in ('HostError: Source execution deadline expired.', 'HostError: Source execution interrupted.'):
        outcome = 'console-deadline'
    else:
        raise AssertionError((program['id'], status, page.locator('#diagnostic').inner_text()))
    assert program['stdout'].startswith(output), (program['id'], output)
    return {'id': program['id'], 'outcome': outcome, 'status': status, 'stdout': output}


def smoke(channel=None, *, pattern_abcs=False, colorsys=False, math_real=False, json_basic=False, random_seeded=False,
          templatelib=False, annotations=False, annotationlib=False,
          spatial_records=False, spatial_live=False, spatial_live_case=None, spatial_layout=False, renderer_text=False, variadic_forwarding=False,
          renderer_stage=None, layout_programs=None, paramspec_class=False, require_installed=False, recipe_profile=None):
    if require_installed:
        assert not Path(echidnae.python.__file__).resolve().is_relative_to(ROOT)
    profile = 'pattern-abcs/1' if pattern_abcs else 'operator/1'
    language = {'language_profile': 'classes-source/1'} if (pattern_abcs or recipe_profile or math_real or json_basic or random_seeded or annotations or annotationlib or
                spatial_records or spatial_live or spatial_layout or renderer_text or variadic_forwarding or paramspec_class) else {}
    templates = templatelib or annotations or variadic_forwarding or paramspec_class
    missing = 'from collections.abc import Mapping' if pattern_abcs else 'import operator'
    program = None
    offline_examples = {}
    live_case = None
    if annotations:
        for example in ('type_parameter_report', 'generic_class_report', 'variadic_type_parameter_report'):
            source = (ROOT / f'examples/interpreter_{example}.py').read_text(encoding='utf-8')
            expected = subprocess.check_output([sys.executable, '-I', '-X', 'utf8', '-c', source],
                                               text=True, encoding='utf-8', timeout=5)
            offline_examples[example] = (source, expected)
    if annotationlib:
        assert sys.version_info[:3] == (3, 14, 7)
        profile, missing = 'annotationlib/1', 'from annotationlib import get_annotations'
        corpus = json.loads((ROOT / 'tests/fixtures/interpreter/annotationlib.json').read_bytes())
        case = next(case for case in corpus['cases'] if case['id'] == 'installed-annotation-formats')
        program, expected = case['source'], case['stdout']
        assert subprocess.check_output([sys.executable, '-I', '-X', 'utf8', '-c', program],
                                       text=True, encoding='utf-8', timeout=5) == expected
        for case in corpus['cases']:
            if case['id'].startswith('installed-forwardref-'):
                source, stdout = case['source'], case['stdout']
                assert subprocess.check_output([sys.executable, '-I', '-X', 'utf8', '-c', source],
                                               text=True, encoding='utf-8', timeout=5) == stdout
                offline_examples[case['id'].removeprefix('installed-')] = (source, stdout)
    elif recipe_profile:
        missing, identity = {
            'itertools-recipes': ('from itertools import batched', 'sensor-uploads'),
            'record-tools': ('from functools import partial', 'order-groups'),
            'operator-practical': ('from operator import truediv', 'operator-report'),
        }[recipe_profile]
        corpus = json.loads((ROOT / 'tests/fixtures/interpreter' / (recipe_profile + '.json')).read_bytes())
        profile = corpus['suite']
        case = next(case for case in corpus['cases'] if case['id'] == identity)
        program = (ROOT / 'examples' / case['example']).read_text(encoding='utf-8')
        expected = case['stdout']
        assert subprocess.check_output([sys.executable, '-I', '-X', 'utf8', '-c', program],
                                       text=True, encoding='utf-8', timeout=5) == expected
    elif math_real or json_basic or random_seeded:
        assert sys.version_info[:3] == (3, 14, 7)
        suite, missing = (('math-real', 'from math import sqrt') if math_real else
                          ('json-basic', 'from json import loads') if json_basic else
                          ('random-seeded', 'from random import Random'))
        profile = suite + '/1'
        corpus = json.loads((ROOT / 'tests/fixtures/interpreter' / (suite + '.json')).read_bytes())
        case = next(case for case in corpus['cases'] if case['id'] == f'installed-{suite}-report')
        program, expected = case['source'], case['stdout']
        assert subprocess.check_output([sys.executable, '-I', '-X', 'utf8', '-c', program],
                                       text=True, encoding='utf-8', timeout=5) == expected
        if math_real or json_basic:
            example_id = 'installed-math-real-screening' if math_real else 'installed-json-decoder-hooks'
            example = next(case for case in corpus['cases'] if case['id'] == example_id)
            source = (ROOT / 'examples' / example['example']).read_text(encoding='utf-8')
            offline_examples[example_id] = (source, example['stdout'])
    elif pattern_abcs:
        assert sys.version_info[:3] == (3, 14, 7)
        corpus = json.loads((ROOT / 'tests/fixtures/interpreter/pattern-abcs.json').read_bytes())
        case = next(case for case in corpus['cases'] if case['id'] == 'abc-pattern-composed-installed-report')
        program, expected = case['source'], case['stdout']
        assert subprocess.check_output([sys.executable, '-I', '-c', program], text=True, timeout=5) == expected
    elif spatial_live:
        assert sys.version_info[:3] == (3, 14, 7)
        profile, missing = 'spatial-ui-live/1', 'from spatial_ui.live import LiveConfig'
        corpus = json.loads((ROOT / 'tests/fixtures/interpreter/spatial-ui-live.json').read_bytes())
        case = next(case for case in corpus['cases'] if case['id'] == 'spatial-ui-original-live-record')
        if spatial_live_case:
            live_case = next(case for case in corpus['cases'] if case['id'] == spatial_live_case)
        program, expected = case['source'], case['stdout']
    elif spatial_layout:
        assert sys.version_info[:3] == (3, 14, 7)
        profile, missing = 'spatial-ui-layout/1', 'from graphlib import TopologicalSorter'
        fixture = ROOT / 'tests/fixtures/interpreter/spatial_ui_layout_graph.py'
        program = fixture.read_text(encoding='utf-8')
        expected = subprocess.check_output([sys.executable, '-I', '-S', '-X', 'utf8', fixture],
                                           text=True, encoding='utf-8', timeout=5)
    elif spatial_records:
        assert sys.version_info[:3] == (3, 14, 7)
        profile, missing = 'spatial-ui-records/1', 'from spatial_ui.motion import Transition'
        corpus = json.loads((ROOT / 'tests/fixtures/interpreter/records.json').read_bytes())
        case = next(case for case in corpus['cases'] if case['id'] == 'spatial-ui-original-motion-installed')
        program, expected = case['source'], case['stdout']
    elif renderer_text:
        assert sys.version_info[:3] == (3, 14, 7)
        profile, missing = 'renderer-text/1', 'import re'
        corpus = json.loads((ROOT / 'tests/fixtures/interpreter/renderer-text.json').read_bytes())
        case = next(case for case in corpus['cases'] if case['id'] == 'renderer-text-composed-installed')
        program, expected = case['source'], case['stdout']
        assert subprocess.check_output([sys.executable, '-I', '-X', 'utf8', '-c', program],
                                       text=True, encoding='utf-8', timeout=5) == expected
    elif colorsys:
        assert sys.version_info[:3] == (3, 14, 7)
        profile, missing = 'colorsys-hsv/1', 'from colorsys import rgb_to_hsv'
        program = (ROOT / 'examples/interpreter_colorsys.py').read_text(encoding='utf-8')
        expected = subprocess.check_output([sys.executable, '-I', '-c', program], text=True, timeout=5)
    elif variadic_forwarding or paramspec_class:
        assert sys.version_info[:3] == (3, 14, 7)
        profile, missing = 'templatelib/1', 'from string.templatelib import Template'
        corpus = json.loads((ROOT / 'tests/fixtures/interpreter/annotations.json').read_bytes())
        case_id = 'installed-paramspec-class' if paramspec_class else 'installed-variadic-alias-forwarding'
        case = next(case for case in corpus['cases'] if case['id'] == case_id)
        program, expected = case['source'], case['stdout']
        if paramspec_class:
            offline_examples.update((case['id'], (case['source'], case['stdout'])) for case in corpus['cases']
                                    if case['id'] == 'installed-typevartuple-class' or
                                    case['id'].startswith('mixed-typevartuple-class-'))
        assert subprocess.check_output([sys.executable, '-I', '-X', 'utf8', '-c', program],
                                       text=True, encoding='utf-8', timeout=5) == expected
    elif templates:
        assert sys.version_info[:3] == (3, 14, 7)
        profile, missing = 'templatelib/1', 'from string.templatelib import Template'
        filename = 'interpreter_annotation_report.py' if annotations else 'interpreter_template_report.py'
        program = (ROOT / 'examples' / filename).read_text(encoding='utf-8')
        expected = subprocess.check_output([sys.executable, '-I', '-X', 'utf8', '-c', program],
                                           text=True, encoding='utf-8', timeout=5)
    if renderer_stage:
        path, stage = renderer_stage
        stage_manifest = json.loads(Path(path).read_bytes())
        selected = [case for case in stage_manifest['programs']
                    if stage == 'all' or case['id'].startswith(stage + ':')]
        names = {case['id'].partition(':')[0] for case in selected}
        expected_ids = sorted(f'{name}:{variant}' for name in names for variant in ('original', 'reduced'))
        if not names or sorted(case['id'] for case in selected) != expected_ids:
            raise ValueError('Expected one original and one reduced program for each renderer stage.')
        offline_examples.update((case['id'], (case['source'], case['stdout'])) for case in selected)
    checks, common, layout, ordinary_layout, renderer = [], [], [], [], []
    renderer_manifest = json.loads(layout_programs.with_suffix('.renderer.json').read_bytes()) if layout_programs else None
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        source = EXAMPLE.write_source(root / 'input')
        core_engine = read_interpreter(ROOT / 'runtime')
        full_engine = read_interpreter(ROOT / 'runtime', library_profile=profile)
        core = build_interpreter(source, core_engine, root / 'site/core', title='Core library profile', **language)
        full = build_interpreter(source, full_engine, root / 'site/nested/full', title=f'{profile} library profile', **language)
        renderer_receipt = None
        if renderer_manifest:
            renderer_engine = read_interpreter(ROOT / 'runtime', library_profile='spatial-ui-renderer/1')
            renderer_receipt = build_interpreter(source, renderer_engine, root / 'site/renderer',
                                                title='Spatial UI renderer', **language)
        if colorsys:
            record, = full['libraries']
            assert record['name'] == 'colorsys' and record['imports'] == []
            license_path = root / 'site/nested/full' / record['notice']['path']
            assert license_path.read_bytes() == (ROOT / 'runtime/licenses/CPYTHON.txt').read_text(encoding='utf-8').encode()
        if templates:
            package, module = full['libraries']
            assert package['name'] == 'string' and package['package']
            assert module['name'] == 'string.templatelib' and not module['package']
            assert not package['imports'] and not module['imports']
            notice_path = root / 'site/nested/full' / module['notice']['path']
            assert notice_path.read_bytes() == (ROOT / 'runtime/licenses/CPYTHON.txt').read_text(encoding='utf-8').encode()
        if spatial_records or spatial_live:
            for record in full['libraries']:
                if record['name'] in ('spatial_ui.geometry', 'spatial_ui.motion', 'spatial_ui.live', 'spatial_ui.rest', 'spatial_ui.forms'):
                    notice_path = root / 'site/nested/full' / record['notice']['path']
                    assert notice_path.read_bytes() == (ROOT / 'runtime/licenses/SPATIAL-UI.txt').read_text(encoding='utf-8').encode()
        reduced = build_interpreter(source, core_engine, root / 'reduced', title='Reduced library profile', **language)
        bad = build_interpreter(source, full_engine, root / 'site/bad', title='Changed library', **language)
        damaged_record = bad['libraries'][-1] if templates else bad['libraries'][0]
        (root / 'site/bad' / damaged_record['source']['path']).write_bytes(b'changed library source')
        server = Server(('127.0.0.1', 0), partial(Handler, directory=str(root / 'site')))
        server.paths = []
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        origin = f'http://127.0.0.1:{server.server_port}'
        errors, requests = [], []
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(channel=channel)
                try:
                    context = browser.new_context()
                    context.on('page', lambda page: page.on('pageerror', lambda error: errors.append(str(error))))
                    context.on('request', lambda request: requests.append((request.method, request.url)))

                    def ready(page):
                        page.wait_for_function("()=>document.querySelector('#status').textContent==='Ready'")
                        page.wait_for_function("()=>document.querySelector('#offline').textContent==='Offline ready on this device'")
                        page.wait_for_function('()=>navigator.serviceWorker.controller!==null')

                    def run(page, source, expected):
                        page.fill('#input', source)
                        page.click('#run')
                        try:
                            page.wait_for_function("()=>document.querySelector('#status').textContent==='Completed'")
                        except PlaywrightTimeoutError as error:
                            raise AssertionError((page.locator('#status').inner_text(),
                                                  page.locator('#diagnostic').inner_text())) from error
                        assert page.locator('#result').inner_text() == expected

                    def refused(page, source, prefix):
                        page.fill('#input', source)
                        page.click('#run')
                        page.wait_for_function("prefix=>document.querySelector('#status').textContent.startsWith(prefix)", arg=prefix)

                    core_page, full_page = context.new_page(), context.new_page()
                    renderer_page = context.new_page() if renderer_receipt else None
                    if renderer_page:
                        renderer_page.goto(origin + '/renderer/')
                        ready(renderer_page)
                    core_page.goto(origin + '/core/')
                    full_page.goto(origin + '/nested/full/')
                    ready(core_page)
                    ready(full_page)
                    assert 'core-only/1' in core_page.locator('#libraries').inner_text()
                    assert profile in full_page.locator('#libraries').inner_text()
                    for text in ['', 'A😀 é\nline two', 'a\u00a0b']:
                        common_program = EXAMPLE.COMPUTATION + '\nvalue=metrics(' + repr(text) + ')\nprint(value[0],value[1],value[2])\n'
                        common_stdout = subprocess.check_output([sys.executable, '-I', '-S', '-X', 'utf8', '-c', common_program], text=True, encoding='utf-8', timeout=5)
                        for page in [core_page, full_page]:
                            run(page, common_program, common_stdout)
                        common.append({'source_sha256': hashlib.sha256(common_program.encode()).hexdigest(), 'stdout': common_stdout, 'status': 'pass'})
                    checks.append('full-reduced-cpython-source-equivalence')
                    refused(core_page, missing, 'ImportError:')
                    if program is not None:
                        run(full_page, program, expected)
                        selected_check = {
                            'templatelib/1': ('installed-paramspec-class' if paramspec_class else
                                             'installed-variadic-alias-forwarding' if variadic_forwarding else
                                             'installed-annotation-report' if annotations else 'installed-template-report'),
                            'colorsys-hsv/1': 'installed-colorsys-palette',
                            'itertools-recipes/1': 'installed-iterator-recipes',
                            'record-tools/1': 'installed-record-tools',
                            'operator/1': 'installed-practical-operator',
                            'math-real/1': 'installed-math-real-report',
                            'json-basic/1': 'installed-json-basic-report',
                            'random-seeded/1': 'installed-random-seeded-report',
                            'annotationlib/1': 'installed-annotation-formats',
                            'pattern-abcs/1': 'installed-abc-eligibility-report',
                            'spatial-ui-layout/1': 'installed-layout-graph',
                            'spatial-ui-records/1': 'installed-original-spatial-ui-records',
                            'spatial-ui-live/1': 'installed-original-spatial-ui-live-record',
                            'renderer-text/1': 'installed-renderer-text',
                        }[profile]
                        checks.append(selected_check)
                    else:
                        run(full_page, 'import operator\nprint(operator.add(9007199254740993,1))', '9007199254740994\n')
                        refused(full_page, 'import operator\noperator.floordiv(1,0)', 'ZeroDivisionError:')
                        assert 'sources/operator.py:' in full_page.locator('#status').inner_text()
                        assert 'sources/operator.py:' in full_page.locator('#diagnostic').inner_text()
                    if colorsys:
                        refused(full_page, 'from colorsys import rgb_to_hls', 'ImportError:')
                        refused(full_page, missing + '\nrgb_to_hsv(0.0, -0.5, -1.0)', 'ZeroDivisionError:')
                        assert 'sources/colorsys.py:' in full_page.locator('#diagnostic').inner_text()
                        checks.append('selected-colorsys-api-and-source-failure')
                    if math_real:
                        refused(full_page, 'from math import sin', 'ImportError:')
                        refused(full_page, missing + '\nsqrt(-1)', 'ValueError: expected a nonnegative input, got -1.0')
                        checks.append('selected-math-api-and-domain-failure')
                    if json_basic:
                        refused(full_page, 'from json import JSONEncoder', 'ImportError:')
                        refused(full_page, missing + "\nloads('[1,]')",
                                'JSONDecodeError: Illegal trailing comma before end of array: line 1 column 3 (char 2)')
                        checks.append('selected-json-api-and-position-diagnostics')
                    if random_seeded:
                        refused(full_page, 'from random import SystemRandom', 'ImportError:')
                        refused(full_page, missing + '\nRandom()', 'NotImplementedError: The selected random profile requires an explicit integer seed')
                        checks.append('selected-random-api-and-explicit-seed')
                    if templates:
                        refused(full_page, 'from string import capwords', 'ImportError:')
                        refused(full_page, missing + '\nTemplate(1)', 'TypeError:')
                        checks.append('templatelib-selected-api-and-constructor-failure')
                    refused(full_page, 'import browser', 'ImportError:')
                    checks.append('selected-library-import-diagnostics-and-unchanged-host-authority')
                    context.set_offline(True)
                    full_page.reload()
                    ready(full_page)
                    if program is not None:
                        run(full_page, program, expected)
                    else:
                        run(full_page, 'from operator import mul\nprint(mul(6,7))', '42\n')
                    if math_real or json_basic or random_seeded:
                        if math_real:
                            marker = 'converting'
                            busy = """from math import sqrt
class Parked:
    def __float__(self):
        print('converting')
        while True:
            pass
sqrt(Parked())
"""
                        elif json_basic:
                            marker = 'decoding'
                            busy = """from json import loads
def read_pairs(pairs):
    if len(pairs) == 2:
        print('decoding')
        while True:
            pass
    return pairs
loads('[{"a":1},{"b":2,"c":3}]', object_pairs_hook=read_pairs)
"""
                        else:
                            marker = 'choosing'
                            busy = """from random import Random
class Parked:
    def __len__(self):
        return 3
    def __getitem__(self, index):
        print('choosing')
        while True:
            pass
Random(42).choice(Parked())
"""
                        full_page.fill('#input', busy)
                        full_page.evaluate("""marker => {
                          const result = document.querySelector('#result');
                          const observer = new MutationObserver(() => {
                            if (!result.textContent.includes(marker)) return;
                            observer.disconnect();
                            document.querySelector('#stop').click();
                          });
                          observer.observe(result, {childList: true, characterData: true, subtree: true});
                        }""", marker)
                        full_page.click('#run')
                        full_page.wait_for_function("()=>document.querySelector('#status').textContent==='Stopped'")
                        assert full_page.locator('#result').inner_text() == marker + '\n'
                        checks.append(f'installed-{suite}-cancelled-offline')
                    else:
                        full_page.click('#stop')
                    full_page.click('#restart')
                    ready(full_page)
                    if program is not None:
                        run(full_page, program, expected)
                    else:
                        run(full_page, 'import operator\nprint(operator.getitem([3,8],1))', '8\n')
                    checks.append('selected-library-offline-reload-stop-and-restart')
                    if live_case:
                        run(full_page, live_case['source'], live_case['stdout'])
                        checks.append(live_case['id'] + '-offline')
                    if layout_programs:
                        programs = json.loads(layout_programs.read_bytes())
                        assert sorted(case['id'] for case in programs) == ['grid-layout:original', 'grid-layout:reduced']
                        layout = qualify_offline_layout(full_page, full, programs)
                        checks.append('installed-staged-layout-with-cancellation')
                        for case in programs:
                            observation = observe_ordinary_layout(full_page, case)
                            if observation['outcome'] != 'complete':
                                raise AssertionError(f"Ordinary installed layout did not complete: {observation}")
                            ordinary_layout.append(observation)
                            full_page.click('#restart')
                            ready(full_page)
                        checks.append('installed-ordinary-layout-cpython-parity')
                        renderer_page.reload()
                        ready(renderer_page)
                        renderer = qualify_offline_renderer(renderer_page, renderer_receipt, renderer_manifest)
                        renderer_page.close()
                        checks.append('installed-ordinary-renderer-cpython-parity')
                    for example, (example_source, example_stdout) in offline_examples.items():
                        run(full_page, example_source, example_stdout)
                        checks.append('installed-' + example.replace('_', '-') + '-offline')
                    context.set_offline(False)
                    damaged = context.new_page()
                    damaged.goto(origin + '/bad/')
                    damaged.wait_for_function("()=>document.querySelector('#status').textContent.includes('Application asset hash differs:')")
                    damaged.wait_for_function("()=>document.querySelector('#offline').textContent.startsWith('Offline unavailable:')")
                    assert len(damaged.workers) == 0
                    damaged.close()
                    checks.append('changed-library-refused-before-worker-ready-and-cache-install')
                    shutil.rmtree(root / 'site/nested/full')
                    shutil.copytree(root / 'reduced', root / 'site/nested/full')
                    full_page.evaluate('async()=>{await(await navigator.serviceWorker.getRegistration()).update()}')
                    full_page.wait_for_function("()=>document.querySelector('#offline').textContent.startsWith('Update ready.')")
                    if program is not None:
                        run(full_page, program, expected)
                    else:
                        run(full_page, 'import operator\nprint(operator.add(1,2))', '3\n')
                    full_page.close()
                    old_cache = 'pocket-python:' + origin + '/nested/full/:' + full['cache_version']
                    new_cache = 'pocket-python:' + origin + '/nested/full/:' + reduced['cache_version']
                    core_page.wait_for_function('''async({oldCache,newCache})=>{
                      const keys=await caches.keys();return !keys.includes(oldCache)&&keys.includes(newCache);
                    }''', arg={'oldCache': old_cache, 'newCache': new_cache})
                    context.set_offline(True)
                    full_page = context.new_page()
                    full_page.goto(origin + '/nested/full/')
                    ready(full_page)
                    assert full_page.title() == 'Reduced library profile'
                    refused(full_page, missing, 'ImportError:')
                    for record in full['libraries']:
                        assert full_page.evaluate("async path=>(await fetch('./'+path)).status", record['source']['path']) == 404
                    checks.append('full-to-reduced-update-removes-library-grants-and-cached-source')
                    assert not errors, errors
                    assert all(method == 'GET' and url.startswith(origin + '/') for method, url in requests)
                    version = browser.version
                finally:
                    browser.close()
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)
    return {'schema_version': 1, 'suite': 'library-profile-console/1', 'browser': version, 'source_execution': True,
            'engine': core['engine'], 'profiles': [core['library_profile'], full['library_profile']],
            'payload_bytes': {'core': core['size'], profile.split('/')[0]: full['size']}, 'common_cases': common,
            **({'layout': layout, 'ordinary_layout': ordinary_layout, 'renderer': renderer} if layout else {}),
            'checks': [{'id': item, 'status': 'pass'} for item in checks],
            'script_sha256': hashlib.sha256(Path(__file__).read_bytes().replace(b'\r\n', b'\n')).hexdigest(),
            'summary': {'pass': len(checks) + len(common), 'fail': 0}}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--channel')
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument('--pattern-abcs', action='store_true')
    selection.add_argument('--colorsys', action='store_true')
    for profile in ('itertools-recipes', 'record-tools', 'operator-practical'):
        selection.add_argument('--' + profile, action='store_const', dest='recipe_profile', const=profile)
    selection.add_argument('--math-real', action='store_true')
    selection.add_argument('--json-basic', action='store_true')
    selection.add_argument('--random-seeded', action='store_true')
    selection.add_argument('--templatelib', action='store_true')
    selection.add_argument('--paramspec-class', action='store_true')
    selection.add_argument('--variadic-forwarding', action='store_true')
    selection.add_argument('--annotations', action='store_true')
    selection.add_argument('--annotationlib', action='store_true')
    selection.add_argument('--spatial-records', action='store_true')
    selection.add_argument('--spatial-layout', action='store_true')
    selection.add_argument('--spatial-live', action='store_true')
    selection.add_argument('--renderer-text', action='store_true')
    parser.add_argument('--spatial-live-case', help='Also run the named live declaration case offline.')
    parser.add_argument('--renderer-stage', nargs=2, metavar=('PROGRAMS', 'STAGE'),
                        help='Replay both variants of one renderer stage, or all stages, offline.')
    parser.add_argument('--layout-programs', type=Path, help='Replay both staged layouts and the ordinary console boundary.')
    parser.add_argument('--require-installed', action='store_true')
    parser.add_argument('--report', type=Path, default=Path('build/library-console-browser-report.json'))
    args = parser.parse_args()
    if args.spatial_live_case and not args.spatial_live:
        parser.error('--spatial-live-case requires --spatial-live')
    if args.renderer_stage and not (args.renderer_text or args.spatial_records):
        parser.error('--renderer-stage requires --renderer-text or --spatial-records')
    if args.layout_programs and not args.spatial_layout:
        parser.error('--layout-programs requires --spatial-layout')
    report = smoke(args.channel, pattern_abcs=args.pattern_abcs, colorsys=args.colorsys, math_real=args.math_real,
                   json_basic=args.json_basic, random_seeded=args.random_seeded, templatelib=args.templatelib,
                   annotations=args.annotations, annotationlib=args.annotationlib, spatial_records=args.spatial_records,
                   spatial_live=args.spatial_live, spatial_live_case=args.spatial_live_case, spatial_layout=args.spatial_layout,
                   renderer_text=args.renderer_text, renderer_stage=args.renderer_stage, variadic_forwarding=args.variadic_forwarding,
                   layout_programs=args.layout_programs, paramspec_class=args.paramspec_class, require_installed=args.require_installed,
                   recipe_profile=args.recipe_profile)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report['summary']))
