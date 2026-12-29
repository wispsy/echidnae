"""Accept ordinary source programs through an installed offline console."""

import argparse
from functools import partial
import hashlib
import json
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile
from threading import Thread

from playwright.sync_api import sync_playwright
import echidnae.python
from echidnae.python.interpreter import build_interpreter, read_interpreter
from interpreter_browser_smoke import EXAMPLE, Handler, Server

ROOT = Path(__file__).resolve().parents[1]


def smoke(require_installed=False, aggregations=False, traversals=False, ordering=False, frame_locals=False):
    package = Path(echidnae.python.__file__).resolve()
    if require_installed:
        assert not package.is_relative_to(ROOT), 'Requires an isolated installed distribution.'
    assert platform.python_version() == '3.14.7'
    feature = 'ordering' if ordering else 'traversals' if traversals else 'aggregations' if aggregations else 'display'
    if frame_locals:
        feature = 'frame-locals'
    corpus_name = {'frame-locals': 'generator-frames', 'ordering': 'ordering-traversals',
                   'display': 'formatting'}.get(feature, feature)
    corpus_path = ROOT / f'tests/fixtures/interpreter/{corpus_name}.json'
    corpus = json.loads(corpus_path.read_bytes())
    example_name = 'ordering_traversals' if ordering else feature
    if frame_locals:
        example = next(case['source'] for case in corpus['cases'] if case['id'] == 'frame-mapping-composed-installed-report')
        patterns = json.loads((ROOT / 'tests/fixtures/interpreter/pattern-matching.json').read_bytes())
        pattern_ids = ('mapping-pattern-composed-installed-report', 'pattern-eligibility-composed-installed-report')
        pattern_cases = [next(case for case in patterns['cases'] if case['id'] == identifier)
                         for identifier in pattern_ids]
    else:
        example = (ROOT / f'examples/interpreter_{example_name}.py').read_text(encoding='utf-8')
    expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', example], text=True, timeout=10)
    if frame_locals:
        stages = {'LA275', 'LA276', 'LA277', 'LA278', 'LA279', 'LA280', 'LA282'}
        frame = 'fail at frame-mapping-original.py:2'
        restart_source = 'print(list({"before": 1, **{"after": 2}}))\n'
        restart_stdout = "['before', 'after']\n"
        callbacks = [('frame-mapping-hash', (
            'def record(title): yield title\n'
            'p=record("Draft").gi_frame.f_locals\n'
            'class Key:\n armed=False\n def __hash__(self):\n'
            '  if self.armed:\n   print("entered")\n   while True: pass\n  return 23\n'
            'k=Key()\np[k]=7\nk.armed=True\ndict(p,review="ready")\n'
        ))]
    elif ordering:
        stages = {'LA204', 'LA207', 'LA210', 'LA270'}
        frame = 'key at ordering-original.py:2'
        restart_source = ('print(sorted(map(abs,reversed([-3,1,-2]))),list(zip([1,2],[3,4],strict=True)))\n'
                          'items=[2,1,3]\nitems.sort(reverse=True)\nprint(items)\n')
        restart_stdout = '[1, 2, 3] [(1, 3), (2, 4)]\n[3, 2, 1]\n'
        callbacks = [
            ('reverse-length', 'class S:\n def __len__(self):\n  print("entered")\n  while True: pass\n def __getitem__(self,i): return i\nreversed(S())\n'),
            ('reverse-pull', 'class S:\n def __len__(self): return 1\n def __getitem__(self,i):\n  print("entered")\n  while True: pass\nnext(reversed(S()))\n'),
            ('hint', 'class S:\n def __iter__(self): return iter([])\n def __length_hint__(self):\n  print("entered")\n  while True: pass\nlist(S())\n'),
            ('call-hint', 'class S:\n def __iter__(self): return iter([])\n def __length_hint__(self):\n  print("entered")\n  while True: pass\ndef f(*args): pass\nf(0,*S())\n'),
            ('unpack-hint', 'class S:\n def __iter__(self): return self\n def __next__(self): return 1\n def __length_hint__(self):\n  print("entered")\n  while True: pass\na,*b=S()\n'),
            ('sort-key', 'def key(x):\n print("entered")\n while True: pass\nsorted([1],key=key)\n'),
            ('sort-comparison', 'class S:\n def __lt__(self,other):\n  print("entered")\n  while True: pass\nsorted([S(),S()])\n'),
            ('sort-truth', 'class T:\n def __bool__(self):\n  print("entered")\n  while True: pass\nclass S:\n def __lt__(self,other): return T()\nsorted([S(),S()])\n'),
            ('sort-reverse', 'class R:\n def __bool__(self):\n  print("entered")\n  while True: pass\nsorted([1],reverse=R())\n'),
            ('in-place-sort-key', 'items=[2,1]\ndef key(x):\n print("entered")\n while True: pass\nitems.sort(key=key)\n'),
        ]
    elif traversals:
        stages = {'LA198', 'LA201'}
        frame = 'apply at traversal-original.py:2'
        restart_source = 'print(list(enumerate(map(abs,filter(None,[-2,0,3])),1)),list(zip([1,2],[3,4],strict=True)))\n'
        restart_stdout = '[(1, 2), (2, 3)] [(1, 3), (2, 4)]\n'
        callbacks = [
            ('map', 'def apply(x):\n print("entered")\n while True: pass\nnext(map(apply,[1]))\n'),
            ('filter', 'def accept(x):\n print("entered")\n while True: pass\nnext(filter(accept,[1]))\n'),
            ('filter-truth', 'class Slow:\n def __bool__(self):\n  print("entered")\n  while True: pass\nnext(filter(None,[Slow()]))\n'),
            ('acquisition', 'class Slow:\n def __iter__(self):\n  print("entered")\n  while True: pass\nmap(abs,Slow())\n'),
            ('enumerate-index', 'class Slow:\n def __index__(self):\n  print("entered")\n  while True: pass\nenumerate([],Slow())\n'),
            ('zip-pull', 'class Slow:\n def __iter__(self): return self\n def __next__(self):\n  print("entered")\n  while True: pass\nnext(zip([1],Slow()))\n'),
            ('zip-strict', 'class Slow:\n def __bool__(self):\n  print("entered")\n  while True: pass\nzip(strict=Slow())\n'),
        ]
    elif aggregations:
        stage = 'LA195'
        frame = 'key at aggregation-original.py:2'
        restart_source = 'print(min([2,1]),max([2,1]),sum([1e16,1.,-1e16]))\n'
        restart_stdout = '1 2 1.0\n'
        callbacks = [
            ('key', 'def key(value):\n print("entered")\n while True: pass\nmin([1],key=key)\n'),
            ('comparison', 'class Slow:\n def __lt__(self,other):\n  print("entered")\n  while True: pass\nmin([Slow(),Slow()])\n'),
            ('addition', 'class Slow:\n def __add__(self,other):\n  print("entered")\n  while True: pass\nsum([1],Slow())\n'),
        ]
    else:
        stages = {'LA192', 'LA316', 'LA319', 'LA322', 'LA325', 'LA328', 'LA331', 'LA334', 'LA337', 'LA340', 'LA349', 'LA358', 'LA394', 'LA403'}
        frame = '__repr__ at display-original.py:2'
        restart_source = ('print([1.5],-0.0,{"ready":True})\n'
                          'print(ascii("é"),format("Ω","·^4s"),format(-1234,"012,d"))\n'
                          'print(format(2.625,".2f"),format(0.125,".1%"))\n'
                          'print(format(999.9,".3g"),format(999.9,".2E"))\n')
        restart_stdout = "[1.5] -0.0 {'ready': True}\n'\\xe9' ·Ω·· -000,001,234\n2.62 12.5%\n1e+03 1.00E+03\n"
        restart_source += 'width=5\nprint(f"{chr(937)!s:·^{width}}")\n'
        restart_stdout += '··Ω··\n'
        restart_source += 'print("{x:·^{w}}".format_map({"x": "Ω", "w": 5}))\n'
        restart_stdout += '··Ω··\n'
        restart_source += 'print("{x!a}".format_map({"x": ValueError("é")}))\n'
        restart_stdout += "ValueError('\\xe9')\n"
        callbacks = [(name, 'class Slow:\n def __repr__(self):\n  print("entered")\n  while True: pass\nprint(' + expression + ')\n')
                     for name, expression in [('list-repr', '[Slow()]'), ('dict-key-repr', '{Slow(): [1.5]}'),
                                              ('ascii-repr', 'ascii([Slow()])')]]
        callbacks.append(('format-slot', 'class Slow:\n def __format__(self,spec):\n  print("entered")\n  while True: pass\nformat(Slow(),"s")\n'))
        callbacks.append(('format-float-conversion', 'class Slow(int):\n def __float__(self):\n  print("entered")\n  while True: pass\nformat(Slow(1),".2f")\n'))
        callbacks.append(('fstring-inner-format', (
            'class Slow:\n def __format__(self, spec):\n  print("entered")\n  while True: pass\n'
            'print(f"prefix {42:{Slow()}}")\n'
        )))
        callbacks.append(('format-map-inner-lookup', (
            'class Fields:\n def __getitem__(self, key):\n'
            '  if key == "width":\n   print("entered")\n   while True: pass\n'
            '  return "é"\n'
            'print("prefix {name:·^{width}}".format_map(Fields()))\n'
        )))
        callbacks.append(('format-exception-argument', (
            'class Slow:\n def __repr__(self):\n  print("entered")\n  while True: pass\n'
            'print("{0!r}".format(ValueError(Slow())))\n'
        )))
        callbacks.append(('format-exception-tuple-argument', (
            'class Slow:\n def __repr__(self):\n  print("entered")\n  while True: pass\n'
            'print("{0!s}".format(ValueError(Slow(), "tail")))\n'
        )))
    if aggregations:
        stages = {stage}
    checks = []
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        engine = read_interpreter(ROOT / 'runtime')
        selected = build_interpreter(EXAMPLE.write_source(root / 'source', source=example), engine,
                                     root / 'site/console', language_profile='classes-source/1')
        reduced = build_interpreter(EXAMPLE.write_source(root / 'core-source', source=restart_source),
                                    engine, root / 'reduced')
        server = Server(('127.0.0.1', 0), partial(Handler, directory=str(root / 'site')))
        server.paths = []
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        url = f'http://127.0.0.1:{server.server_port}/console/'
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch()
                try:
                    context = browser.new_context()
                    page = context.new_page()
                    errors = []
                    page.on('pageerror', lambda error: errors.append(str(error)))

                    def ready():
                        page.wait_for_function("()=>document.querySelector('#status').textContent==='Ready'")

                    def run(source, stdout, error=None):
                        page.fill('#input', source)
                        page.click('#run')
                        page.wait_for_function("()=>document.querySelector('#status').textContent!=='Running…'")
                        status = page.locator('#status').inner_text()
                        assert status.startswith(error + ':') if error else status == 'Completed', (status, source)
                        assert page.locator('#result').inner_text() == stdout, source

                    page.goto(url)
                    ready()
                    page.wait_for_function("()=>document.querySelector('#offline').textContent==='Offline ready on this device'")
                    context.set_offline(True)
                    page.reload()
                    ready()
                    run(example, expected)
                    checks.append('report-example-after-offline-reload')
                    if frame_locals:
                        for case in pattern_cases:
                            run(case['source'], case['stdout'])
                            checks.append(case['id'])
                    for case in corpus['cases']:
                        if case['stage'] not in stages or case.get('modules') or (frame_locals and case['source'] == example):
                            continue
                        run(case['source'], case['stdout'], case.get('error_type'))
                        if case['id'].endswith('original-dynamic-frame'):
                            assert frame in page.locator('#diagnostic').inner_text()
                        checks.append(case['id'])
                    for name, source in callbacks:
                        page.fill('#input', source)
                        page.click('#run')
                        page.wait_for_function("()=>document.querySelector('#result').textContent==='entered\\n'")
                        page.click('#stop')
                        page.wait_for_function("()=>document.querySelector('#status').textContent==='Stopped'")
                        page.click('#restart')
                        ready()
                        run(restart_source, restart_stdout)
                        checks.append('stop-' + name + '-callback-and-fresh-restart')
                    context.set_offline(False)
                    shutil.rmtree(root / 'site/console')
                    shutil.copytree(root / 'reduced', root / 'site/console')
                    page.evaluate('async()=>{await(await navigator.serviceWorker.getRegistration()).update()}')
                    page.wait_for_function("()=>document.querySelector('#offline').textContent.startsWith('Update ready.')")
                    run(example, expected)
                    page.close()
                    probe = context.new_page()
                    old = 'pocket-python:' + url + ':' + selected['cache_version']
                    new = 'pocket-python:' + url + ':' + reduced['cache_version']
                    probe.goto(url.replace('/console/', '/missing'))
                    probe.wait_for_function('async({old,next})=>{const keys=await caches.keys();return !keys.includes(old)&&keys.includes(next)}',
                                            arg={'old': old, 'next': new})
                    probe.close()
                    context.set_offline(True)
                    page = context.new_page()
                    page.goto(url)
                    ready()
                    run(restart_source, restart_stdout)
                    checks.append('core-profile-update-offline-' + feature + '-and-old-cache-removal')
                    assert not errors, errors
                finally:
                    browser.close()
        finally:
            server.shutdown()
            thread.join()
            server.server_close()
    return {'schema_version': 1, 'suite': f'interpreter-ordinary-{feature}-offline/1',
            'installed_distribution_required': require_installed, 'package_origin': str(package),
            'corpus_sha256': hashlib.sha256(corpus_path.read_bytes()).hexdigest(),
            'engine_fingerprint': selected['engine']['fingerprint'], 'checks': checks,
            'summary': {'pass': len(checks), 'fail': 0}}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--require-installed', action='store_true')
    parser.add_argument('--aggregations', action='store_true', help='Accept selection and accumulation programs.')
    parser.add_argument('--traversals', action='store_true', help='Accept lazy transformations and traversal reports.')
    parser.add_argument('--ordering', action='store_true', help='Accept reverse traversal, hints and stable reports.')
    parser.add_argument('--frame-locals', action='store_true', help='Accept frame-local mapping construction, expansion and matching.')
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    if sum((args.aggregations, args.traversals, args.ordering, args.frame_locals)) > 1:
        parser.error('Select one ordinary source feature.')
    report = smoke(args.require_installed, args.aggregations, args.traversals, args.ordering, args.frame_locals)
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report['summary']))
