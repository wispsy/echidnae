"""Accept fresh composed source through an offline installed console."""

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

from playwright.sync_api import sync_playwright
import echidnae.python
from echidnae.python.interpreter import build_interpreter, read_interpreter
from interpreter_browser_smoke import EXAMPLE, Handler, Server

ROOT = Path(__file__).resolve().parents[1]


def smoke(require_installed=False, containers=False, exceptions=False, syntax_errors=False, tracebacks=False,
          traceback_descriptors=False, traceback_chains=False, *, async_iteration=False, delegated_throw=False,
          exception_groups=False, coroutine_origins=False, traceback_construction=False, bytearray_mutations=False,
          set_mutations=False):
    package = Path(echidnae.python.__file__).resolve()
    if require_installed:
        assert not package.is_relative_to(ROOT), 'This check requires an isolated installed distribution.'
    exceptions = exceptions or tracebacks or traceback_descriptors or traceback_chains or traceback_construction
    feature = 'syntax-errors' if syntax_errors else 'exceptions' if exceptions else 'practical-containers' if containers else 'object-integration'
    if traceback_chains:
        feature = 'traceback-chains'
    if async_iteration:
        feature = 'coroutines'
    if coroutine_origins:
        feature = 'coroutine-origins'
    if delegated_throw:
        feature = 'generators'
    if exception_groups:
        feature = 'exception-groups'
    if traceback_construction:
        feature = 'traceback-construction'
    if bytearray_mutations or set_mutations:
        feature = 'value-families'
    corpus_path = ROOT / f'tests/fixtures/interpreter/{feature}.json'
    corpus = json.loads(corpus_path.read_bytes())
    example = (ROOT / ('examples/interpreter_generated_syntax.py' if syntax_errors else 'examples/interpreter_native_exceptions.py' if exceptions else 'examples/interpreter_containers.py' if containers else 'examples/interpreter_object_integration.py')).read_text(encoding='utf-8')
    library = {} if containers or exceptions or syntax_errors else {'library_profile': 'operator/1'}
    if coroutine_origins:
        example = corpus['cases'][0]['source']
        library = {'library_profile': corpus['library_profile']}
    if bytearray_mutations:
        example = next(case['source'] for case in corpus['cases'] if case['id'] == 'bytearray-composed-installed-report')
        library = {}
    if set_mutations:
        example = next(case['source'] for case in corpus['cases'] if case['id'] == 'set-update-installed-report')
        library = {}
    records = []
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        selected = build_interpreter(EXAMPLE.write_source(root / 'source', source=example),
                                     read_interpreter(ROOT / 'runtime', **library),
                                     root / 'site/console', language_profile='classes-source/1')
        reduced = build_interpreter(EXAMPLE.write_source(root / 'reduced-source', source='print(42)\n'),
                                    read_interpreter(ROOT / 'runtime'), root / 'reduced')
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
                    def run(source, expected, error=None):
                        page.fill('#input', source)
                        page.click('#run')
                        page.wait_for_function("()=>document.querySelector('#status').textContent!=='Running…'")
                        status = page.locator('#status').inner_text()
                        assert status.startswith(error + ':') if error else status == 'Completed', (status, source)
                        assert page.locator('#result').inner_text() == expected, source
                    page.goto(url)
                    ready()
                    page.wait_for_function("()=>document.querySelector('#offline').textContent==='Offline ready on this device'")
                    context.set_offline(True)
                    page.reload()
                    ready()
                    if async_iteration or delegated_throw or exception_groups or coroutine_origins or traceback_construction or bytearray_mutations or set_mutations:
                        prefixes = ('delegated-user-class-',) if delegated_throw else (
                            'async-for-', 'async-builtins-', 'async-comprehension-', 'async-generator-', 'async-coroutine-',
                        )
                        if bytearray_mutations:
                            prefixes = ('bytearray-append-pop-', 'bytearray-clear-reverse-',
                                        'bytearray-index-callback-', 'bytearray-composed-installed-',
                                        'bytearray-repr-', 'bytearray-display-', 'bytearray-resize-',
                                        'bytearray-insert-remove-', 'bytearray-copy-', 'bytearray-extend-',
                                        'bytearray-slice-', 'bytearray-delete-', 'bytearray-inplace-', 'view-slice-write-',
                                        'view-context-', 'binary-hex-', 'view-hex-', 'binary-fromhex-', 'binary-translation-', 'binary-join-',
                                        'binary-affix-', 'binary-trim-', 'binary-partition-', 'binary-split-', 'binary-ascii-',
                                        'binary-case-', 'binary-padding-', 'binary-lines-', 'binary-search-', 'binary-replace-',
                                        'binary-decode-policy-', 'binary-encode-policy-')
                        if set_mutations:
                            prefixes = ('set-update-', 'set-union-', 'set-isdisjoint-', 'set-containment-',
                                        'set-intersection-', 'set-difference-', 'set-symmetric-difference-', 'set-pop-')
                        selected_cases = [case for case in corpus['cases'] if case['stage'] in corpus['implemented_stages']
                                          and (exception_groups or coroutine_origins or traceback_construction or case['id'].startswith(prefixes))]
                        assert selected_cases, f'Missing {feature} fixtures.'
                        for case in selected_cases:
                            run(case['source'], case['stdout'], case.get('error_type'))
                            if 'error_frames' in case:
                                expected = [f"{frame['function']} at sources/app.py:{frame['line']}"
                                            for frame in case['error_frames']]
                                diagnostic = page.locator('#diagnostic').inner_text().splitlines()
                                if traceback_construction:
                                    assert all(line in diagnostic for line in expected), diagnostic
                                    assert diagnostic[-len(case['expected_notes']):] == case['expected_notes'], diagnostic
                                else:
                                    assert diagnostic == expected, case['id']
                            records.append({'id': case['id'], 'status': 'pass'})
                        if exception_groups:
                            suspended = next(case for case in selected_cases
                                             if case['id'] == 'multiple-star-reraised-shape-and-new-order')
                            marker, preceding = 'later group handler active', ''
                            busy = suspended['source'].replace(
                                '    except* KeyError:\n        raise',
                                f"    except* KeyError:\n        print('{marker}')\n        while True: pass",
                            )
                            checkpoint = 'exception-groups'
                        elif bytearray_mutations:
                            suspended = next(case for case in selected_cases
                                             if case['id'] == 'bytearray-index-callback-rechecks-live-exports')
                            marker, preceding = 'index with live export', ''
                            busy = suspended['source'].replace(
                                '        return 1',
                                f"        print('{marker}')\n        while True: pass\n        return 1",
                            )
                            checkpoint = 'bytearray-index'
                        elif set_mutations:
                            suspended = next(case for case in selected_cases if case['id'] == 'set-update-installed-report')
                            marker, preceding = 'set update retained earlier insertions', ''
                            busy = suspended['source'].replace(
                                '    yield 7',
                                f"    print('{marker}')\n    while True: pass\n    yield 7",
                            )
                            checkpoint = 'set-update'
                        elif traceback_construction:
                            suspended = next(case for case in selected_cases
                                             if case['id'] == 'traceback-constructed-frame-and-explicit-fields')
                            marker, preceding = 'traceback index conversion active', ''
                            busy = (f"class Busy:\n    def __index__(self):\n        print('{marker}')\n"
                                    "        while True: pass\n" + suspended['source'].replace('tb_lasti=24', 'tb_lasti=Busy()'))
                            checkpoint = 'traceback-construction'
                        elif coroutine_origins:
                            suspended = next(case for case in selected_cases
                                             if case['id'] == 'coroutine-origin-inline-await-and-depth-bound')
                            marker = 'coroutine origin retained'
                            busy = suspended['source'].replace(
                                'sys.set_coroutine_origin_tracking_depth(1)',
                                f"print('{marker}')\nwhile True: pass",
                            )
                            preceding = ''.join(suspended['stdout'].splitlines(keepends=True)[:2])
                            checkpoint = 'coroutine-origins'
                        elif delegated_throw:
                            suspended = next(case for case in selected_cases if case['id'] == 'delegated-user-class-reentrant-normalization')
                            marker, preceding = 'constructor active', '1\n'
                            busy = suspended['source'].replace("print('resumed', next(active))", f"print('{marker}')\n        while True: pass")
                            checkpoint = 'delegated-generator-throw'
                        else:
                            suspended = next(case for case in selected_cases if case['id'] == 'async-for-suspended-next-close')
                            marker, preceding = 'next active', ''
                            busy = suspended['source'].replace("return (yield 'paused')", f"print('{marker}')\n            while True: pass")
                            checkpoint = 'async-iteration'
                        def stop_restart(case, busy, marker, preceding, check_id):
                            assert busy != case['source']
                            page.fill('#input', busy)
                            page.evaluate('''marker => {
                                const result = document.querySelector('#result');
                                const observer = new MutationObserver(() => {
                                    if (!result.textContent.includes(marker)) return;
                                    observer.disconnect();
                                    document.querySelector('#stop').click();
                                });
                                observer.observe(result, {childList: true, characterData: true, subtree: true});
                            }''', marker)
                            page.click('#run')
                            page.wait_for_function("()=>document.querySelector('#status').textContent==='Stopped'")
                            assert page.locator('#result').inner_text() == preceding + marker + '\n'
                            page.click('#restart')
                            ready()
                            run(case['source'], case['stdout'], case.get('error_type'))
                            assert not errors, errors
                            records.append({'id': check_id, 'status': 'pass'})

                        stop_restart(suspended, busy, marker, preceding, checkpoint + '-offline-stop-restart')
                        if set_mutations:
                            union = next(case for case in selected_cases if case['id'] == 'set-union-installed-report')
                            marker = 'set union retaining its independent result'
                            busy = union['source'].replace(
                                '    yield 4',
                                f"    print('{marker}')\n    while True: pass\n    yield 4",
                            )
                            stop_restart(union, busy, marker, '', 'set-union-offline-stop-restart')
                            disjoint = next(case for case in selected_cases if case['id'] == 'set-isdisjoint-installed-report')
                            marker = 'set disjointness between owned iterator items'
                            busy = disjoint['source'].replace(
                                '        yield 2',
                                f"        print('{marker}')\n        while True: pass\n        yield 2",
                            )
                            stop_restart(disjoint, busy, marker, '', 'set-isdisjoint-offline-stop-restart')
                            containment = next(case for case in selected_cases if case['id'] == 'set-containment-installed-report')
                            marker = 'set subset check retaining distinct matches'
                            busy = containment['source'].replace(
                                '        yield item',
                                f"        if item == 2:\n            print('{marker}')\n"
                                '            while True: pass\n        yield item',
                            )
                            stop_restart(containment, busy, marker, '', 'set-containment-offline-stop-restart')
                            intersection = next(case for case in selected_cases if case['id'] == 'set-intersection-installed-report')
                            marker = 'set intersection retaining partial matches'
                            busy = intersection['source'].replace(
                                '    yield 2',
                                f"    print('{marker}')\n    while True: pass\n    yield 2",
                            )
                            stop_restart(intersection, busy, marker, '', 'set-intersection-offline-stop-restart')
                            difference = next(case for case in selected_cases if case['id'] == 'set-difference-installed-report')
                            for phase, line, preceding in (
                                ('copy', '    yield 3', ''),
                                ('update', "    raise ValueError('owned stop')", "[1, 2, 3, 4] []\n[1, 4]\n"),
                            ):
                                marker = f'set difference {phase} between removals'
                                busy = difference['source'].replace(
                                    line, f"    print('{marker}')\n    while True: pass\n" + line,
                                )
                                stop_restart(difference, busy, marker, preceding, f'set-difference-{phase}-offline-stop-restart')
                            symmetric = next(case for case in selected_cases if case['id'] == 'set-symmetric-difference-installed-report')
                            marker = 'set symmetric difference staging distinct keys'
                            busy = symmetric['source'].replace(
                                '    yield 3',
                                f"    print('{marker}')\n    while True: pass\n    yield 3",
                            )
                            stop_restart(symmetric, busy, marker, '', 'set-symmetric-difference-offline-stop-restart')
                            pop = next(case for case in selected_cases if case['id'] == 'set-pop-installed-report')
                            marker = 'set pop after removing one key'
                            busy = pop['source'].replace(
                                '    result.append(alias.pop())',
                                f"    result.append(alias.pop())\n    print('{marker}')\n    while True: pass",
                            )
                            stop_restart(pop, busy, marker, '', 'set-pop-offline-stop-restart')
                        if bytearray_mutations:
                            resize = next(case for case in selected_cases
                                          if case['id'] == 'bytearray-resize-uses-state-after-owned-index')
                            marker = 'resize retaining a view'
                            busy = resize['source'].replace(
                                '        return 3',
                                f"        print('{marker}')\n        while True: pass\n        return 3",
                            )
                            stop_restart(resize, busy, marker, '', 'bytearray-resize-offline-stop-restart')
                            sliced = next(case for case in selected_cases if case['id'] == 'bytearray-slice-installed-report')
                            marker = 'slice bound with a live export'
                            busy = sliced['source'].replace(
                                '        return 1',
                                f"        print('{marker}')\n        while True: pass\n        return 1",
                            )
                            stop_restart(sliced, busy, marker, '', 'bytearray-slice-offline-stop-restart')
                            for prefix, marker in (
                                ('bytearray-extend', 'bytearray extension with a staged byte'),
                                ('bytearray-slice', 'bytearray slice replacement with a staged byte'),
                            ):
                                case = next(case for case in selected_cases
                                            if case['id'] == prefix + '-general-installed-report')
                                busy = case['source'].replace(
                                    '    yield 89',
                                    f"    print('{marker}')\n    while True: pass\n    yield 89",
                                )
                                check_id = (prefix + '-offline-stop-restart' if prefix == 'bytearray-extend'
                                            else prefix + '-iterable-offline-stop-restart')
                                stop_restart(case, busy, marker, '', check_id)
                            deleted = next(case for case in selected_cases if case['id'] == 'bytearray-delete-installed-report')
                            marker = 'bytearray deletion with a live export'
                            busy = deleted['source'].replace(
                                '        return -2',
                                f"        print('{marker}')\n        while True: pass\n        return -2",
                            )
                            stop_restart(deleted, busy, marker, '', 'bytearray-delete-offline-stop-restart')
                            view_write = next(case for case in selected_cases if case['id'] == 'view-slice-write-installed-report')
                            marker = 'memoryview slice write with a borrowed source'
                            busy = view_write['source'].replace(
                                '        return 0',
                                f"        print('{marker}')\n        while True: pass\n        return 0",
                            )
                            stop_restart(view_write, busy, marker, '', 'view-slice-write-offline-stop-restart')
                            repeated = next(case for case in selected_cases if case['id'] == 'bytearray-inplace-installed-report')
                            marker = 'bytearray repetition with a live export'
                            busy = repeated['source'].replace(
                                '        return 2',
                                f"        print('{marker}')\n        while True: pass\n        return 2",
                            )
                            stop_restart(repeated, busy, marker, '', 'bytearray-inplace-offline-stop-restart')
                            hex_output = next(case for case in selected_cases if case['id'] == 'binary-hex-installed-report')
                            marker = 'hex group conversion with live logical view'
                            busy = hex_output['source'].replace(
                                '        return -2',
                                f"        print('{marker}')\n        while True: pass\n        return -2",
                            )
                            stop_restart(hex_output, busy, marker, '', 'binary-hex-offline-stop-restart')
                            fromhex = next(case for case in selected_cases if case['id'] == 'binary-fromhex-installed-report')
                            marker = 'binary fromhex with a derived constructor active'
                            busy = fromhex['source'].replace(
                                '        super().__init__(decoded)',
                                f"        print('{marker}')\n        while True: pass\n        super().__init__(decoded)",
                            )
                            stop_restart(fromhex, busy, marker, '', 'binary-fromhex-offline-stop-restart')
                            translated = next(case for case in selected_cases if case['id'] == 'binary-translation-installed-report')
                            marker = 'binary translation with a live input view'
                            busy = translated['source'].replace(
                                'second = first.translate',
                                f"print('{marker}')\nwhile True: pass\nsecond = first.translate",
                            )
                            preceding = translated['stdout'].splitlines(keepends=True)[0]
                            stop_restart(translated, busy, marker, preceding, 'binary-translation-offline-stop-restart')
                            joined = next(case for case in selected_cases if case['id'] == 'binary-join-installed-report')
                            marker = 'binary join retaining a mutable separator export'
                            busy = joined['source'].replace(
                                "    yield b'd'",
                                f"    print('{marker}')\n    while True: pass\n    yield b'd'",
                            )
                            preceding = joined['stdout'].splitlines(keepends=True)[0]
                            stop_restart(joined, busy, marker, preceding, 'binary-join-offline-stop-restart')
                            affix = next(case for case in selected_cases if case['id'] == 'binary-affix-installed-report')
                            marker = 'binary affix bound conversion with a retained operand'
                            busy = affix['source'].replace(
                                '        return 1',
                                f"        print('{marker}')\n        while True: pass\n        return 1",
                            )
                            stop_restart(affix, busy, marker, '', 'binary-affix-offline-stop-restart')
                            trimmed = next(case for case in selected_cases if case['id'] == 'binary-trim-installed-report')
                            marker = 'binary trimming retaining a result and input view'
                            busy = trimmed['source'].replace(
                                'left = raw.lstrip()',
                                f"print('{marker}')\nwhile True: pass\nleft = raw.lstrip()",
                            )
                            preceding = trimmed['stdout'].splitlines(keepends=True)[0]
                            stop_restart(trimmed, busy, marker, preceding, 'binary-trim-offline-stop-restart')
                            split = next(case for case in selected_cases if case['id'] == 'binary-split-installed-report')
                            marker = 'binary split retaining an owned maxsplit callback'
                            busy = split['source'].replace(
                                '        return 1',
                                f"        print('{marker}')\n        while True: pass\n        return 1",
                            )
                            stop_restart(split, busy, marker, '', 'binary-split-offline-stop-restart')
                            padded = next(case for case in selected_cases if case['id'] == 'binary-padding-installed-report')
                            marker = 'binary padding retaining width receiver and fill byte'
                            busy = padded['source'].replace(
                                '        return 6',
                                f"        print('{marker}')\n        while True: pass\n        return 6",
                            )
                            stop_restart(padded, busy, marker, 'width\n', 'binary-padding-offline-stop-restart')
                            lines = next(case for case in selected_cases if case['id'] == 'binary-lines-installed-report')
                            marker = 'binary splitlines retaining a live buffer and tab result'
                            busy = lines['source'].replace(
                                '        return True',
                                f"        print('{marker}')\n        while True: pass\n        return True",
                            )
                            stop_restart(lines, busy, marker, 'tabsize\nkeepends\n', 'binary-lines-offline-stop-restart')
                            searched = next(case for case in selected_cases if case['id'] == 'binary-search-installed-report')
                            marker = 'binary search retaining bounds and own buffer'
                            busy = searched['source'].replace(
                                '        return 99',
                                f"        print('{marker}')\n        while True: pass\n        return 99",
                            )
                            stop_restart(searched, busy, marker, 'start\nstop\nneedle\n', 'binary-search-offline-stop-restart')
                            replaced = next(case for case in selected_cases if case['id'] == 'binary-replace-installed-report')
                            marker = 'binary replacement retaining both buffer exports'
                            busy = replaced['source'].replace(
                                '        return 1',
                                f"        print('{marker}')\n        while True: pass\n        return 1",
                            )
                            preceding = ''.join(replaced['stdout'].splitlines(keepends=True)[:3])
                            stop_restart(replaced, busy, marker, preceding, 'binary-replace-offline-stop-restart')
                            view_context = next(case for case in selected_cases if case['id'] == 'view-context-installed-report')
                            marker = 'memoryview context retaining parent and child exports'
                            busy = view_context['source'].replace(
                                '    view[0] = 88',
                                f"    print('{marker}')\n    while True: pass\n    view[0] = 88",
                            )
                            stop_restart(view_context, busy, marker, '', 'view-context-offline-stop-restart')
                        if exception_groups:
                            predicate = next(case for case in selected_cases
                                             if case['id'] == 'native-group-predicate-later-callback')
                            marker = 'later group predicate active'
                            busy = predicate['source'].replace(
                                '    return isinstance(error, ValueError)',
                                f"    if error is third:\n        print('{marker}')\n        while True: pass\n"
                                '    return isinstance(error, ValueError)',
                            )
                            stop_restart(predicate, busy, marker, '', 'group-predicate-offline-stop-restart')
                            subclass = next(case for case in selected_cases
                                            if case['id'] == 'group-subclass-owned-constructor')
                            marker = 'group subclass initializer active'
                            busy = subclass['source'].replace(
                                '        self.initialized = self.exceptions[0]',
                                f"        self.initialized = self.exceptions[0]\n        print('{marker}')\n"
                                '        while True: pass',
                            )
                            stop_restart(subclass, busy, marker, '', 'group-subclass-offline-stop-restart')
                            derivation = next(case for case in selected_cases
                                              if case['id'] == 'group-derive-types-and-shortcut')
                            marker = 'remainder derive active'
                            busy = derivation['source'].replace(
                                "        print('derive', self.message, type(children).__name__)",
                                f"        if isinstance(children[0], TypeError):\n            print('{marker}')\n"
                                '            while True: pass\n'
                                "        print('derive', self.message, type(children).__name__)",
                            )
                            stop_restart(derivation, busy, marker, 'True\nderive tracked list\n',
                                         'group-derive-offline-stop-restart')
                            projection = next(case for case in selected_cases
                                              if case['id'] == 'star-subclass-projection-order')
                            marker = 'starred subclass projection active'
                            busy = projection['source'].replace(
                                "        print('derive', self.message, len(children))",
                                "        if self.message == 'outer' and len(children) == 2 and "
                                'isinstance(children[0].exceptions[0], ValueError):\n'
                                f"            print('{marker}')\n            while True: pass\n"
                                "        print('derive', self.message, len(children))",
                            )
                            preceding = ('derive inner 1\nderive inner 1\nderive outer 1\nderive outer 2\nfirst True\n'
                                         'derive inner 1\nderive outer 1\nderive outer 1\nsecond True\nderive inner 1\n')
                            stop_restart(projection, busy, marker, preceding, 'star-subclass-offline-stop-restart')
                        if coroutine_origins:
                            run('import sys\nprint(sys.get_coroutine_origin_tracking_depth())', '0\n')
                            records.append({'id': 'coroutine-origin-restart-depth', 'status': 'pass'})
                        if async_iteration:
                            defaulted = next(case for case in selected_cases
                                             if case['id'] == 'async-builtins-anext-default-suspended')
                            marker = 'default-bearing anext active'
                            busy = defaulted['source'].replace(
                                "        try: return (yield 'waiting')",
                                f"        try:\n            print('{marker}')\n            while True: pass\n"
                                "            return (yield 'waiting')",
                            )
                            stop_restart(defaulted, busy, marker, '', 'anext-default-offline-stop-restart')
                            custom = next(case for case in selected_cases
                                          if case['id'] == 'async-builtins-anext-default-custom-awaitable')
                            marker = 'anext iterator reacquisition active'
                            busy = custom['source'].replace(
                                "        print('await lookup')",
                                "        self.calls = getattr(self, 'calls', 0) + 1\n"
                                f"        if self.calls == 2:\n            print('{marker}')\n            while True: pass\n"
                                "        print('await lookup')",
                            )
                            stop_restart(custom, busy, marker, 'await lookup\n1\n',
                                         'anext-reacquisition-offline-stop-restart')
                            direct = next(case for case in selected_cases
                                          if case['id'] == 'async-builtins-anext-direct-throw-and-close')
                            marker = 'direct anext send active'
                            busy = direct['source'].replace(
                                "        yield 'pause'",
                                f"        print('{marker}')\n        while True: pass\n        yield 'pause'",
                            )
                            stop_restart(direct, busy, marker, 'True True\n', 'anext-direct-offline-stop-restart')
                            acquisition = next(case for case in selected_cases
                                               if case['id'] == 'async-for-await-hook-cause-unhandled')
                            marker = 'async-for await hook active'
                            busy = acquisition['source'].replace(
                                "        print('await hook')",
                                f"        print('{marker}')\n        while True: pass",
                            )
                            stop_restart(acquisition, busy, marker, '', 'async-for-await-hook-offline-stop-restart')
                            diagnostic = page.locator('#diagnostic').inner_text().splitlines()
                            assert 'ValueError: hook acquisition' in diagnostic, diagnostic
                            assert 'The above exception was the direct cause of the following exception:' in diagnostic, diagnostic
                            delegated = next(case for case in selected_cases
                                             if case['id'] == 'async-builtins-coroutine-throw-native')
                            marker = 'coroutine exception constructor active'
                            busy = delegated['source'].replace(
                                "        print('normalize')",
                                f"        print('{marker}')\n        while True: pass",
                            )
                            stop_restart(delegated, busy, marker, 'paused\n', 'coroutine-class-throw-offline-stop-restart')
                            comprehension = next(case for case in selected_cases
                                                 if case['id'] == 'async-comprehension-await-suspended-close')
                            marker = 'comprehension await active'
                            busy = comprehension['source'].replace(
                                "            return (yield 'pause')",
                                f"            print('{marker}')\n            while True: pass",
                            )
                            stop_restart(comprehension, busy, marker, 'item 1\nitem 2\n', 'await-comprehension-offline-stop-restart')
                            async_clause = next(case for case in selected_cases
                                                if case['id'] == 'async-comprehension-for-suspended-next')
                            marker = 'comprehension next active'
                            busy = async_clause['source'].replace(
                                "            return (yield 'waiting for next')",
                                f"            print('{marker}')\n            while True: pass",
                            )
                            stop_restart(async_clause, busy, marker, 'item 10\n', 'async-clause-offline-stop-restart')
                            async_generator = next(case for case in selected_cases
                                                   if case['id'] == 'async-generator-parked-step')
                            marker = 'async generator await active'
                            busy = async_generator['source'].replace(
                                "            return (yield 'waiting')",
                                f"            print('{marker}')\n            while True: pass",
                            )
                            stop_restart(async_generator, busy, marker, '', 'async-generator-offline-stop-restart')
                            generator_expr = next(case for case in selected_cases
                                                  if case['id'] == 'async-generator-expression-suspended-item')
                            marker = 'async generator expression await active'
                            busy = generator_expr['source'].replace(
                                "            return (yield 'need item')",
                                f"            print('{marker}')\n            while True: pass",
                            )
                            stop_restart(generator_expr, busy, marker, '', 'async-genexpr-offline-stop-restart')
                            asend = next(case for case in selected_cases if case['id'] == 'async-generator-asend-pending-value')
                            marker = 'async generator send active'
                            busy = asend['source'].replace(
                                '            received = yield self.payload',
                                f"            print('{marker}')\n            while True: pass",
                            )
                            stop_restart(asend, busy, marker, 'ready\n', 'async-generator-asend-offline-stop-restart')
                            athrow = next(case for case in selected_cases if case['id'] == 'async-generator-athrow-class-constructor')
                            marker = 'async generator exception constructor active'
                            busy = athrow['source'].replace(
                                "        print('construct')",
                                f"        print('{marker}')\n        while True: pass",
                            )
                            stop_restart(athrow, busy, marker, 'ready\nstep created\n', 'async-generator-athrow-offline-stop-restart')
                            step_throw = next(case for case in selected_cases
                                              if case['id'] == 'async-generator-step-throw-delegates')
                            marker = 'async iterator throw active'
                            busy = step_throw['source'].replace(
                                "        print('delegate class', error is Chosen)",
                                f"        print('{marker}')\n        while True: pass",
                            )
                            stop_restart(step_throw, busy, marker, 'pending\n', 'async-generator-step-throw-offline-stop-restart')
                            reflected = next(case for case in selected_cases
                                             if case['id'] == 'async-generator-reflection-frame-lifecycle')
                            marker = 'reflected async generator active'
                            busy = reflected['source'].replace(
                                '    value = await Pause()',
                                f"    print('{marker}')\n    while True: pass",
                            )
                            preceding = 'fresh sample sample sample True True True 4\nrunning True False True True\n'
                            stop_restart(reflected, busy, marker, preceding, 'async-generator-reflection-offline-stop-restart')
                            reflected_coro = next(case for case in selected_cases if case['id'] == 'async-coroutine-reflection-lifecycle')
                            marker = 'reflected coroutine awaiting child'
                            busy = reflected_coro['source'].replace(
                                "        return (yield 'parked')",
                                f"        print('{marker}')\n        while True: pass",
                            )
                            preceding = 'fresh outer outer outer True True False False True\nrunning True False True\n'
                            stop_restart(reflected_coro, busy, marker, preceding, 'coroutine-reflection-offline-stop-restart')
                            await_iterator = next(case for case in selected_cases if case['id'] == 'async-coroutine-wrapper-custom-await')
                            marker = 'native coroutine iterator active'
                            busy = await_iterator['source'].replace(
                                "            return (yield 'waiting')",
                                f"            print('{marker}')\n            while True: pass",
                            )
                            stop_restart(await_iterator, busy, marker, '', 'coroutine-await-iterator-offline-stop-restart')
                            parked_frame = next(case for case in selected_cases
                                                if case['id'] == 'async-coroutine-frame-parked-comprehension-locals')
                            marker = 'reflected comprehension parked'
                            busy = parked_frame['source'].replace(
                                'try: job.send(4)',
                                f"print('{marker}')\nwhile True: pass\ntry: job.send(4)",
                            )
                            preceding = 'fresh 40 False\nparked\nparked True True 2 3 6 False\n'
                            stop_restart(parked_frame, busy, marker, preceding,
                                         'parked-coroutine-frame-offline-stop-restart')
                            async_descriptor = next(case for case in selected_cases
                                                     if case['id'] == 'async-coroutine-type-method-descriptors')
                            marker = 'native coroutine descriptor handler active'
                            busy = async_descriptor['source'].replace(
                                "            print('caught', str(error))",
                                f"            print('{marker}')\n            while True: pass",
                            )
                            preceding, _, _ = async_descriptor['stdout'].partition('caught via descriptor\n')
                            stop_restart(async_descriptor, busy, marker, preceding,
                                         'native-coroutine-descriptor-offline-stop-restart')
                            malformed_throw = next(case for case in selected_cases
                                                   if case['id'] == 'async-generator-step-malformed-throw-custom-delegate')
                            marker = 'malformed throw delegate active'
                            busy = malformed_throw['source'].replace(
                                "        print('async delegate operand', value is token, gen.ag_running)",
                                f"        print('{marker}')\n        while True: pass",
                            )
                            stop_restart(malformed_throw, busy, marker, 'pending\n',
                                         'malformed-async-throw-offline-stop-restart')
                            legacy_throw = next(case for case in selected_cases
                                                if case['id'] == 'async-coroutine-legacy-delegated-throw-packet')
                            marker = 'legacy throw delegate active'
                            busy = legacy_throw['source'].replace(
                                "        print('legacy packet', len(args), args[0] is first, args[1] is second, args[2] is third)",
                                f"        print('{marker}')\n        while True: pass",
                            )
                            stop_restart(legacy_throw, busy, marker, 'pending\n',
                                         'legacy-delegated-throw-offline-stop-restart')
                            anext_throw = next(case for case in selected_cases
                                               if case['id'] == 'async-builtins-anext-legacy-custom-throw-arity')
                            marker = 'legacy anext throw active'
                            busy = anext_throw['source'].replace(
                                "        print('delegate', self.count, len(args), all(arg is token for arg in args))",
                                f"        print('{marker}')\n        while True: pass",
                            )
                            stop_restart(anext_throw, busy, marker, 'acquire 1\n',
                                         'legacy-anext-throw-offline-stop-restart')
                        return {'schema_version': 1, 'suite': f'interpreter-{checkpoint}-offline/1',
                                'installed_distribution_required': require_installed, 'package_origin': str(package),
                                'corpus_sha256': hashlib.sha256(corpus_path.read_bytes()).hexdigest(),
                                'engine_fingerprint': selected['engine']['fingerprint'], 'cases': records,
                                'summary': {'pass': len(records), 'fail': 0}}
                    if traceback_chains:
                        for case in corpus['cases']:
                            run(case['source'], case['stdout'], case['error_type'])
                            expected = []
                            for prior in reversed(case['chain']):
                                expected.extend(f"{frame['function']} at sources/app.py:{frame['line']}"
                                                for frame in prior['frames'])
                                relation = ('The above exception was the direct cause of the following exception:'
                                            if prior['kind'] == 'cause' else
                                            'During handling of the above exception, another exception occurred:')
                                expected.extend([f"{prior['type']}: {prior['message']}", *prior['notes'], '', relation, ''])
                            expected.extend(f"{frame['function']} at sources/app.py:{frame['line']}"
                                            for frame in case['error_frames'])
                            expected.extend(case['notes'])
                            actual = page.locator('#diagnostic').inner_text()
                            assert actual.splitlines() == expected, (case['id'], actual, expected)
                            records.append({'id': case['id'], 'status': 'pass'})
                        page.click('#stop')
                        page.click('#restart')
                        ready()
                        run('print("ready again")\n', 'ready again\n')
                        assert not errors, errors
                        records.append({'id': 'traceback-chain-offline-restart', 'status': 'pass'})
                        context.close()
                        return {'schema_version': 1, 'suite': 'interpreter-traceback-chains-offline/1',
                                'installed_distribution_required': require_installed, 'package_origin': str(package),
                                'corpus_sha256': hashlib.sha256(corpus_path.read_bytes()).hexdigest(),
                                'engine_fingerprint': selected['engine']['fingerprint'], 'cases': records,
                                'summary': {'pass': len(records), 'fail': 0}}
                    if tracebacks or traceback_descriptors:
                        stages = {'LA510', 'LA511', 'LA512'} if traceback_descriptors else {'LA498', 'LA499', 'LA500'}
                        for case in corpus['cases']:
                            if case['stage'] in stages:
                                run(case['source'], case['stdout'], case.get('error_type'))
                                records.append({'id': case['id'], 'status': 'pass'})
                        if traceback_descriptors:
                            diagnostic = page.locator('#diagnostic').inner_text()
                            assert 'retained at sources/app.py:2' in diagnostic and 'discarded at' not in diagnostic
                            assert diagnostic.endswith('\nafter replacement')
                            records.append({'id': 'traceback-descriptor-offline-diagnostic', 'status': 'pass'})
                        else:
                            boundary = next(case for case in corpus['reference_boundaries']
                                            if case['id'] == 'native-key-rejected-sparse-probe')
                            run(boundary['source'], boundary['interpreter_stdout'], boundary['interpreter_error_type'])
                            records.append({'id': boundary['id'], 'status': 'pass', 'classification': boundary['classification']})
                            run("e = ValueError('source failure')\ne.add_note('stored note é')\nraise e\n", '', 'ValueError')
                            assert page.locator('#diagnostic').inner_text().endswith('\nstored note é')
                            records.append({'id': 'traceback-offline-note-export', 'status': 'pass'})
                        assert not errors, errors
                        context.close()
                        return {'schema_version': 1, 'suite': 'interpreter-tracebacks-offline/1',
                                'installed_distribution_required': require_installed, 'package_origin': str(package),
                                'corpus_sha256': hashlib.sha256(corpus_path.read_bytes()).hexdigest(),
                                'engine_fingerprint': selected['engine']['fingerprint'], 'cases': records,
                                'summary': {'pass': len(records), 'fail': 0}}
                    for case in corpus['cases']:
                        if (case.get('modules') or
                            syntax_errors and case['stage'] not in {'LA66', 'LA69', 'LA72', 'LA75', 'LA75A', 'LA78', 'LA81', 'LA84', 'LA87', 'LA90', 'LA93', 'LA96', 'LA99', 'LA99A', 'LA102', 'LA105', 'LA108', 'LA111', 'LA114', 'LA117', 'LA120', 'LA123', 'LA126', 'LA129', 'LA132', 'LA135', 'LA138', 'LA141', 'LA144', 'LA147', 'LA143A', 'LA150', 'LA153', 'LA153A', 'LA156', 'LA159', 'LA162', 'LA165', 'LA168', 'LA171', 'LA174', 'LA177', 'LA180', 'LA183', 'LA186', 'LA189', 'LA367', 'LA376', 'LA385'} or
                            containers and case['stage'] not in {'LA-7', 'LA-6A'} or
                            exceptions and case['stage'] not in {'LA13', 'LA16', 'LA19', 'LA22', 'LA25', 'LA28', 'LA31', 'LA34', 'LA37', 'LA40', 'LA43', 'LA46', 'LA49', 'LA52', 'LA55', 'LA58', 'LA61', 'LA62C'}):
                            continue
                        run(case['source'], case['stdout'], case.get('error_type'))
                        if case['id'] == 'dynamic-original-source-failure':
                            assert 'fail at composed-original.py:4' in page.locator('#diagnostic').inner_text(), page.locator('#diagnostic').inner_text()
                        if case['id'] == 'exception-dynamic-source-failure':
                            assert 'fail at exception-original.py:4' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'handler-notes-dynamic-failure':
                            assert 'fail at handler-notes-original.py:5' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'native-fields-dynamic-failure':
                            assert 'fail at native-fields-original.py:5' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'native-exceptions-dynamic-failure':
                            assert 'fail at native-exceptions-original.py:5' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'runtime-metadata-dynamic-failure':
                            assert 'fail at metadata-original.py:3' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'syntax-exceptions-dynamic-failure':
                            assert 'fail at syntax-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'translate-composed-dynamic-failure':
                            assert 'fail at translation-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'encode-composed-dynamic-failure':
                            assert 'fail at encoding-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'decode-composed-dynamic-failure':
                            assert 'fail at decoding-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'runtime-encoding-dynamic-failure':
                            assert 'fail at runtime-encoding-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'runtime-decoding-dynamic-failure':
                            assert 'fail at runtime-decoding-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'attribute-mutations-dynamic-write-failure':
                            assert 'fail at mutation-write-original.py:3' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'attribute-mutations-dynamic-delete-failure':
                            assert 'fail at mutation-delete-original.py:3' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'namespace-mutations-class-dynamic-failure':
                            assert 'fail at class-mutation-original.py:3' in page.locator('#diagnostic').inner_text()
                        if case['id'] in {'callable-views-native-dynamic-failure', 'callable-views-view-dynamic-failure'}:
                            filename = 'callable' if 'native' in case['id'] else 'view'
                            assert f'fail at {filename}-mutation-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] in {'values-scalar-dynamic-failure', 'values-buffer-dynamic-failure'}:
                            filename = 'scalar' if 'scalar' in case['id'] else 'buffer'
                            assert f'fail at {filename}-value-original.py:3' in page.locator('#diagnostic').inner_text()
                        if case['id'] in {'iterators-generator-dynamic-failure', 'iterators-iterator-dynamic-failure'}:
                            filename = 'generator' if 'generator' in case['id'] else 'iterator'
                            assert f'fail at {filename}-failure-original.py:3' in page.locator('#diagnostic').inner_text()
                        if case['id'].startswith('reflective-composed-') and case['id'].endswith('-dynamic-failure'):
                            filename = case['id'].replace('reflective-composed-', 'reflective-').replace('-dynamic-failure', '-original.py')
                            assert f'fail at {filename}:' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'native-key-composed-dynamic-failure':
                            assert 'fail at native-key-original.py:4' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'generated-syntax-original-dynamic-failure':
                            assert 'fail at syntax-payload-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'generated-flow-original-dynamic-failure':
                            assert 'fail at control-payload-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'generated-binding-original-dynamic-failure':
                            assert 'fail at binding-payload-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'generated-target-original-dynamic-failure':
                            assert 'fail at target-payload-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'generated-unpacking-original-dynamic-failure':
                            assert 'fail at unpacking-payload-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'generated-signature-original-dynamic-failure':
                            assert 'fail at signature-payload-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] in {'generated-compelements-original-dynamic-failure', 'generated-compunpack-original-dynamic-failure',
                                          'generated-dictmissing-original-dynamic-failure', 'generated-dictstarred-original-dynamic-failure',
                                          'generated-compin-original-dynamic-failure', 'generated-compclause-original-dynamic-failure',
                                          'generated-mixeddisplay-original-dynamic-failure', 'generated-dictentries-original-dynamic-failure',
                                          'generated-forheader-original-dynamic-failure', 'generated-headeroperand-original-dynamic-failure',
                                          'generated-conditionalelse-original-dynamic-failure', 'generated-conditionalalternative-original-dynamic-failure',
                                          'generated-headerstart-original-dynamic-failure', 'generated-conditionaltest-original-dynamic-failure',
                                          'generated-lambdabody-original-dynamic-failure', 'generated-lambdaseparator-original-dynamic-failure',
                                          'generated-unaryoperand-original-dynamic-failure', 'generated-booleanoperand-original-dynamic-failure',
                                          'generated-arithmeticoperand-original-dynamic-failure', 'generated-comparisonoperand-original-dynamic-failure',
                                          'generated-attributeidentifier-original-dynamic-failure', 'generated-subscriptionoperand-original-dynamic-failure',
                                          'generated-iterableoperand-original-dynamic-failure', 'generated-mappingoperand-original-dynamic-failure',
                                          'generated-assignmentvalue-original-dynamic-failure', 'generated-keywordvalue-original-dynamic-failure',
                                          'generated-assertoperand-original-dynamic-failure', 'generated-raiseoperand-original-dynamic-failure',
                                          'generated-returnoperand-original-dynamic-failure', 'generated-deletetarget-original-dynamic-failure',
                                          'generated-globalname-original-dynamic-failure', 'generated-nonlocalname-original-dynamic-failure',
                                          'generated-functionname-original-dynamic-failure', 'generated-classname-original-dynamic-failure',
                                          'generated-functionopener-original-dynamic-failure', 'generated-parametername-original-dynamic-failure',
                                          'generated-parameterseparator-original-dynamic-failure', 'generated-starparameter-original-dynamic-failure',
                                          'generated-functioncolon-original-dynamic-failure', 'generated-classcolon-original-dynamic-failure',
                                          'generated-lambdaparameter-original-dynamic-failure', 'generated-lambdastar-original-dynamic-failure',
                                          'generated-functiondefault-original-dynamic-failure', 'generated-lambdadefault-original-dynamic-failure',
                                          'generated-functionslash-original-dynamic-failure', 'generated-lambdaslash-original-dynamic-failure',
                                          'generated-functiondefaulttail-original-dynamic-failure', 'generated-lambdadefaulttail-original-dynamic-failure',
                                          'generated-functionparen-original-dynamic-failure', 'generated-requiredtail-original-dynamic-failure',
                                          'generated-repeatedstar-original-dynamic-failure', 'generated-keywordtail-original-dynamic-failure',
                                          'generated-defaultseparator-original-dynamic-failure', 'generated-defaultnegation-original-dynamic-failure',
                                          'generated-parameterannotation-original-dynamic-failure', 'generated-returnannotation-original-dynamic-failure',
                                          'generated-decoratorstart-original-dynamic-failure', 'generated-decoratortarget-original-dynamic-failure',
                                          'generated-importmodule-original-dynamic-failure', 'generated-importname-original-dynamic-failure'}:
                            name = case['id'].split('-')[1]
                            assert f'fail at {name}-payload-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] == 'generated-callgrammar-original-dynamic-failure':
                            assert 'fail at callgrammar-payload-original.py:2' in page.locator('#diagnostic').inner_text()
                        if case['id'] in {'generated-keyword-original-dynamic-failure', 'generated-interactive-original-dynamic-failure',
                                          'generated-mixedcall-original-dynamic-failure', 'generated-keywordgenerator-original-dynamic-failure',
                                          'generated-classgrammar-original-dynamic-failure', 'generated-classkeyword-original-dynamic-failure'}:
                            filename = case['id'].split('-')[1] + '-payload-original.py'
                            assert f'fail at {filename}:2' in page.locator('#diagnostic').inner_text()
                        records.append({'id': case['id'], 'status': 'pass'})
                    if exceptions:
                        for case in corpus.get('reference_boundaries', []):
                            run(case['source'], case['interpreter_stdout'], case.get('interpreter_error_type'))
                            records.append({'id': case['id'], 'status': 'pass', 'classification': case['classification']})
                        ordinary = (ROOT / 'examples/interpreter_exceptions.py').read_text(encoding='utf-8')
                        ordinary_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', ordinary], text=True, encoding='utf-8')
                        run(ordinary, ordinary_expected)
                        records.append({'id': 'ordinary-exception-example', 'status': 'pass'})
                        metadata = (ROOT / 'examples/interpreter_error_metadata.py').read_text(encoding='utf-8')
                        metadata_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', metadata], text=True, encoding='utf-8')
                        run(metadata, metadata_expected)
                        records.append({'id': 'runtime-error-metadata-example', 'status': 'pass'})
                        syntax = (ROOT / 'examples/interpreter_syntax_exceptions.py').read_text(encoding='utf-8')
                        syntax_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', syntax], text=True, encoding='utf-8')
                        run(syntax, syntax_expected)
                        records.append({'id': 'structured-syntax-exception-example', 'status': 'pass'})
                        translation = (ROOT / 'examples/interpreter_translation_exceptions.py').read_text(encoding='utf-8')
                        translation_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', translation], text=True, encoding='utf-8')
                        run(translation, translation_expected)
                        records.append({'id': 'translation-exception-example', 'status': 'pass'})
                        encoding = (ROOT / 'examples/interpreter_encoding_exceptions.py').read_text(encoding='utf-8')
                        encoding_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', encoding], text=True, encoding='utf-8')
                        run(encoding, encoding_expected)
                        records.append({'id': 'encoding-exception-example', 'status': 'pass'})
                        decoding = (ROOT / 'examples/interpreter_decoding_exceptions.py').read_text(encoding='utf-8')
                        decoding_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', decoding], text=True, encoding='utf-8')
                        run(decoding, decoding_expected)
                        records.append({'id': 'decoding-exception-example', 'status': 'pass'})
                        runtime_encoding = (ROOT / 'examples/interpreter_runtime_encoding.py').read_text(encoding='utf-8')
                        runtime_encoding_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', runtime_encoding], text=True, encoding='utf-8')
                        run(runtime_encoding, runtime_encoding_expected)
                        records.append({'id': 'runtime-encoding-example', 'status': 'pass'})
                        runtime_decoding = (ROOT / 'examples/interpreter_runtime_decoding.py').read_text(encoding='utf-8')
                        runtime_decoding_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', runtime_decoding], text=True, encoding='utf-8')
                        run(runtime_decoding, runtime_decoding_expected)
                        records.append({'id': 'runtime-decoding-example', 'status': 'pass'})
                        namespaces = (ROOT / 'examples/interpreter_namespace_failures.py').read_text(encoding='utf-8')
                        namespaces_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', namespaces], text=True, encoding='utf-8')
                        run(namespaces, namespaces_expected)
                        records.append({'id': 'namespace-mutation-example', 'status': 'pass'})
                        callable_views = (ROOT / 'examples/interpreter_callable_view_failures.py').read_text(encoding='utf-8')
                        callable_views_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', callable_views], text=True, encoding='utf-8')
                        run(callable_views, callable_views_expected)
                        records.append({'id': 'callable-view-mutation-example', 'status': 'pass'})
                        value_failures = (ROOT / 'examples/interpreter_value_failures.py').read_text(encoding='utf-8')
                        value_failures_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', value_failures], text=True, encoding='utf-8')
                        run(value_failures, value_failures_expected)
                        records.append({'id': 'value-mutation-example', 'status': 'pass'})
                        iterator_failures = (ROOT / 'examples/interpreter_iterator_failures.py').read_text(encoding='utf-8')
                        iterator_failures_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', iterator_failures], text=True, encoding='utf-8')
                        run(iterator_failures, iterator_failures_expected)
                        records.append({'id': 'iterator-mutation-example', 'status': 'pass'})
                        reflective_failures = (ROOT / 'examples/interpreter_reflective_failures.py').read_text(encoding='utf-8')
                        reflective_failures_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', reflective_failures], text=True, encoding='utf-8')
                        run(reflective_failures, reflective_failures_expected)
                        records.append({'id': 'reflective-mutation-example', 'status': 'pass'})
                        native_keys = (ROOT / 'examples/interpreter_native_keys.py').read_text(encoding='utf-8')
                        native_keys_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', native_keys], text=True, encoding='utf-8')
                        run(native_keys, native_keys_expected)
                        records.append({'id': 'native-key-mutation-example', 'status': 'pass'})
                        mutations = (ROOT / 'examples/interpreter_attribute_mutations.py').read_text(encoding='utf-8')
                        mutations_expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', mutations], text=True, encoding='utf-8')
                        run(mutations, mutations_expected)
                        records.append({'id': 'attribute-mutations-example', 'status': 'pass'})
                    if containers:
                        text_cases = [case for case in corpus['cases']
                                      if case['id'].startswith('text-') and case['id'].endswith('-installed-report')]
                        assert text_cases, 'Missing text method fixtures.'
                        mapping_cases = [case for case in corpus['cases'] if case['stage'] in {'LA-774', 'LA-775', 'LA-776'}]
                        values_path = ROOT / 'tests/fixtures/interpreter/value-families.json'
                        hash_cases = [case for case in json.loads(values_path.read_bytes())['cases'] if case['stage'] == 'LA-777']
                        for case in [*text_cases, *mapping_cases, *hash_cases]:
                            run(case['source'], case['stdout'])
                            records.append({'id': case['id'], 'status': 'pass'})
                        codecs = [case for case in json.loads(values_path.read_bytes())['cases']
                                  if case['stage'] in {'LA-786', 'LA-787'} and 'example' in case]
                        for case in codecs:
                            source = (ROOT / 'examples' / case['example']).read_text(encoding='utf-8')
                            run(source, case['stdout'])
                            records.append({'id': case['id'], 'status': 'pass'})
                        curriculum_path = ROOT / 'tests/fixtures/interpreter/intermediate-curriculum.json'
                        for case in json.loads(curriculum_path.read_bytes())['cases']:
                            if case['stage'] not in {'LA-780', 'LA-785'}:
                                continue
                            source = ((ROOT / 'examples' / case['example']).read_text(encoding='utf-8')
                                      if 'example' in case else case['source'])
                            run(source, case['stdout'])
                            records.append({'id': case['id'], 'status': 'pass'})
                        for chapter in ('expressions', 'calls', 'classes'):
                            path = ROOT / 'examples' / f'interpreter_intermediate_{chapter}.py'
                            curriculum = path.read_text(encoding='utf-8')
                            curriculum_expected = subprocess.check_output(
                                [sys.executable, '-I', '-S', str(path)], text=True, encoding='utf-8')
                            run(curriculum, curriculum_expected)
                            records.append({'id': f'intermediate-{chapter}-example', 'status': 'pass'})
                    expected = subprocess.check_output([sys.executable, '-I', '-S', '-c', example], text=True, encoding='utf-8')
                    run(example, expected)
                    busy = 'import operator\nnamespace={"add":operator.add}\nexec("class Box:\\n __slots__=(\'value\',)\\n def __init__(self): self.value=7\\n @property\\n def field(self):\\n  print(\'entered\')\\n  while True: self.value=add(self.value,1)\\nbox=Box()\\nbox.field",namespace)\n'
                    if containers:
                        busy = 'class Key:\n def __hash__(self):\n  print("entered")\n  while True: pass\n{}.setdefault(Key(),[])\n'
                    if exceptions:
                        busy = 'class BusyError(Exception):\n def __init__(self):\n  print("entered")\n  while True: pass\nraise BusyError from None\n'
                    if syntax_errors:
                        busy = 'try: compile("if","retained.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e._metadata[2]\n'
                    busy_sources = [busy]
                    if containers:
                        busy_sources.extend([
                            'class Table:\n def __getitem__(self, key):\n'
                            '  if key == 97: return "prefix"\n'
                            '  print("entered")\n  while True: pass\n"aé".translate(Table())\n',
                            'class Truth:\n def __bool__(self):\n'
                            '  table.clear()\n  print("entered")\n  while True: pass\n'
                            'class Key:\n def __hash__(self): return 23\n'
                            ' def __eq__(self, other): return Truth()\n'
                            'table={Key():1}\n23 in table\n',
                        ])
                        for fixture_id, entry in (
                            ('text-search-installed-report', "print('bound', self.value)"),
                            ('text-rsplit-installed-report', "print('maxsplit')"),
                            ('text-splitlines-installed-report', "print('keepends')"),
                            ('text-expandtabs-installed-report', "print('tabsize')"),
                            ('text-padding-installed-report', "print('width')"),
                        ):
                            case = next(case for case in text_cases if case['id'] == fixture_id)
                            busy_sources.append(case['source'].replace(
                                '        ' + entry,
                                '        print("entered")\n        while True: pass',
                            ))
                    if syntax_errors:
                        busy_sources += [
                            "try: compile('f(*else)','iterable-operand.py','exec')\nexcept SyntaxError as e:\n e.args=()\n print('entered')\n while True: e._metadata[2]\n",
                            "def work():\n try: compile('f(**else)','mapping-operand.py','exec')\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print('entered')\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n",
                            "try: compile('雪.else','attribute-identifier.py','exec')\nexcept SyntaxError as e:\n e.args=()\n print('entered')\n while True: e._metadata[2]\n",
                            "def work():\n try: compile('雪[]','subscription-operand.py','exec')\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print('entered')\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n",
                            "try: compile('雪 + else','arithmetic-operand.py','exec')\nexcept SyntaxError as e:\n e.args=()\n print('entered')\n while True: e._metadata[2]\n",
                            "def work():\n try: compile('雪 is not else','comparison-operand.py','exec')\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print('entered')\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n",
                            "try: compile('~else','unary-operand.py','exec')\nexcept SyntaxError as e:\n e.args=()\n print('entered')\n while True: e._metadata[2]\n",
                            "def work():\n try: compile('雪 and else','boolean-operand.py','exec')\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print('entered')\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n",
                            "try: compile('lambda 雪: else','lambda-body.py','exec')\nexcept SyntaxError as e:\n e.args=()\n print('entered')\n while True: e._metadata[2]\n",
                            "def work():\n try: compile('lambda 雪 鳥: 1','lambda-separator.py','exec')\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print('entered')\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n",
                            "try: compile('if else: pass','header-start.py','exec')\nexcept SyntaxError as e:\n e.args=()\n print('entered')\n while True: e._metadata[2]\n",
                            "def work():\n try: compile('雪 if else 鳥','conditional-test.py','exec')\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print('entered')\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n",
                            "try: compile('雪 if 鳥','conditional-else.py','exec')\nexcept SyntaxError as e:\n e.args=()\n print('entered')\n while True: e._metadata[2]\n",
                            "def work():\n try: compile('雪 if 鳥 else','conditional-alternative.py','exec')\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print('entered')\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n",
                            "try: compile('for 雪 鳥: pass','for-header.py','exec')\nexcept SyntaxError as e:\n e.args=()\n print('entered')\n while True: e._metadata[2]\n",
                            "def work():\n try: compile('for 雪 in : pass','header-operand.py','exec')\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print('entered')\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n",
                            "try: compile('{雪,**鳥}','mixed-display.py','exec')\nexcept SyntaxError as e:\n e.args=()\n print('entered')\n while True: e._metadata[2]\n",
                            "def work():\n try: compile('{雪:鳥,羽:空 for 海 in 山}','dictionary-entries.py','exec')\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print('entered')\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n",
                            "try: compile('[雪 for 鳥 羽]','comprehension-in.py','exec')\nexcept SyntaxError as e:\n e.args=()\n print('entered')\n while True: e._metadata[2]\n",
                            "def work():\n try: compile('{雪:鳥 for 羽 in 空 if}','comprehension-clause.py','exec')\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print('entered')\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n",
                            'try: compile("{雪:鳥,羽}","dictionary-missing.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e._metadata[2]\n',
                            'def work():\n try: compile("{雪:*鳥}","dictionary-starred.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                            'try: compile("[雪,鳥 for 羽 in 空]","comprehension-elements.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e._metadata[2]\n',
                            'def work():\n try: compile("{**雪 for 羽 in 空}","comprehension-unpacking.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                            'try: compile("from 雪 import 鳥,","import-grammar.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e._metadata[2]\n',
                            'def work():\n try: compile("import 雪 as 鳥.羽","import-alias.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                            'try: compile("try: pass","try-grammar.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e._metadata[2]\n',
                            'def work():\n try: compile("try: pass\\nexcept: pass\\nexcept E: pass","handler-order.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                            'try: compile("class C(a=1,B): pass","class-grammar.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e._metadata[2]\n',
                            'def work():\n try: compile("class C(a=1,a=2): pass","class-keyword.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                            'try: compile("f(a=1,2,**d,*x)","mixed.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e._metadata[2]\n',
                            'def work():\n try: compile("f(a=x for x in y)","keyword-generator.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                            'try: compile("f(a=1,a=2)","keyword.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e.filename\n',
                            'def work():\n try: compile("x=1\\nx=2","interactive.py","single")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                            'try: compile("f(a=1,2)","call-order.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e._metadata[2]\n',
                            'def work():\n try: compile("f(x for x in y,1)","generator-call.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                            'try: compile("def f(a=1,b): pass","default.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e._metadata[2]\n',
                            'def work():\n try: compile("lambda *,**a: 1","separator.py","eval")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                            'try: compile("[a,1]=value","nested-target.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e._metadata[2]\n',
                            'def work():\n try: compile("[雪,*b,*c]=value","starred-target.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                            'try: compile("if True","colon.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e._metadata[2]\n',
                            'def work():\n try: compile("del f()","target.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.filename\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("nonlocal x","binding.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e.filename\n',
                            'def work():\n try: compile("def f(x,x): pass","parameters.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += ['def work():\n try: compile("value=[","cleanup.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.filename\ng=work()\ne=next(g)\ne.args=()\ng.close()\n']
                        busy_sources += [
                            'class Name(str): pass\nfilename=Name("indent.py")\ntry: compile("if True:\\nvalue=7",filename,"exec")\nexcept IndentationError as e:\n filename.error=e\n e.args=()\n print("entered")\n while True: e.filename.error\n',
                            'def work():\n try: compile("return 7","control.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if exceptions:
                        busy_sources += [
                            'def handlers():\n print("entered")\n while True: pass\ntry: raise ValueError()\nexcept handlers(): pass\n',
                            'class E(Exception):\n def __setattr__(self,name,value):\n  print("entered")\n  while True: pass\nE().add_note("detail")\n',
                            'class E(AttributeError):\n def __init__(self):\n  super().__init__(name=[7],obj=[8])\n  print("entered")\n  while True: pass\nE()\n',
                            'class E(StopIteration):\n def __init__(self):\n  super().__init__([7])\n  print("entered")\n  while True: pass\nE()\n',
                            'class E(AttributeError):\n def __setattr__(self,name,value):\n  print("entered")\n  while True: pass\nclass Record:\n def __getattr__(self,name): raise E()\nRecord().missing\n',
                            'class Info:\n def __iter__(self):\n  print("entered")\n  while True: pass\n  yield None\nSyntaxError("bad",Info())\n',
                            'class Message:\n def __str__(self):\n  print("entered")\n  while True: pass\nprint(str(SyntaxError(Message(),("records.py",7,2,"text"))))\n',
                            'class Index:\n def __index__(self):\n  print("entered")\n  while True: pass\nUnicodeTranslateError("record",Index(),1,"rejected")\n',
                            'class Reason:\n def __str__(self):\n  print("entered")\n  while True: pass\ne=UnicodeTranslateError("record",0,1,"rejected")\ne.reason=Reason()\nprint(str(e))\n',
                            'class Index:\n def __index__(self):\n  print("entered")\n  while True: pass\nUnicodeEncodeError("ascii","record",Index(),1,"rejected")\n',
                            'class Reason:\n def __str__(self):\n  print("entered")\n  while True: pass\ne=UnicodeEncodeError("ascii","record",0,1,"rejected")\ne.reason=Reason()\nprint(str(e))\n',
                            'class Encoding:\n def __str__(self):\n  print("entered")\n  while True: pass\ne=UnicodeEncodeError("ascii","record",0,1,"rejected")\ne.encoding=Encoding()\nprint(str(e))\n',
                            'class Index:\n def __index__(self):\n  print("entered")\n  while True: pass\nUnicodeDecodeError("ascii",bytearray(b"record"),Index(),1,"rejected")\n',
                            'class Reason:\n def __str__(self):\n  print("entered")\n  while True: pass\ne=UnicodeDecodeError("ascii",b"record",0,1,"rejected")\ne.reason=Reason()\nprint(str(e))\n',
                            'class Encoding:\n def __str__(self):\n  print("entered")\n  while True: pass\ne=UnicodeDecodeError("ascii",b"record",0,1,"rejected")\ne.encoding=Encoding()\nprint(str(e))\n',
                            'try: "雪".encode("ascii")\nexcept UnicodeEncodeError as error: e=error\nclass Reason:\n def __str__(self):\n  print("entered")\n  while True: pass\ne.reason=Reason()\nprint(str(e))\n',
                            'try: b"A\\xe1\\x80".decode()\nexcept UnicodeDecodeError as error: e=error\nclass Reason:\n def __str__(self):\n  print("entered")\n  while True: pass\ne.reason=Reason()\nprint(str(e))\n',
                            'class Record:\n __slots__=()\n def __setattr__(self,key,value):\n  print("entered")\n  while True: pass\nRecord().field=7\n',
                            'class Meta(type):\n def __delattr__(self,key):\n  print("entered")\n  while True: pass\nclass Record(metaclass=Meta): pass\ndel Record.field\n',
                            'def f(): pass\nclass Key:\n def __hash__(self): return hash("field")\n def __eq__(self,other):\n  print("entered")\n  while True: pass\nf.__dict__[Key()]=7\nf.field=8\n',
                            'def work():\n try: {}.keys().missing=7\n except AttributeError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: pass\ni=work()\ne=next(i)\ni.close()\n',
                            'class Key:\n def __hash__(self): return hash("field")\n def __eq__(self,other):\n  print("entered")\n  while True: pass\nclass Record: pass\nr=Record()\nr.__dict__[Key()]=7\ndel r.field\n',
                        ]
                    if exceptions:
                        busy_sources += [
                            'try: (1.25).missing=7\nexcept AttributeError as e:\n e.args=()\n print("entered")\n while True: e.obj\n',
                            'def work():\n try: memoryview(bytearray(b"abc")).missing=7\n except AttributeError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.obj[0]\ni=work()\ne=next(i)\ne.args=()\ni.close()\n',
                            'def target(): yield [7]\ndef work():\n try: target().missing=7\n except AttributeError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.obj\ni=work()\ne=next(i)\ne.args=()\ni.close()\n',
                            'class Source:\n def __getitem__(self,index):\n  print("entered")\n  while True: pass\ntry: iter(Source()).missing=7\nexcept AttributeError as e:\n e.args=()\n next(e.obj)\n',
                            'def target(value): yield value\ng=target([7])\ndef work():\n try: g.gi_frame.missing=7\n except AttributeError as e:\n  e.obj.f_locals["error"]=e\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.obj.f_locals["error"]\ni=work()\ne=next(i)\ne.args=()\ni.close()\n',
                            'def make():\n value=[]\n return lambda:value\nf=make()\ntry: f.__closure__[0].missing=7\nexcept AttributeError as e:\n e.obj.cell_contents.append(e)\n e.args=()\n print("entered")\n while True: e.obj.cell_contents[0]\n',
                            'class Key(str):\n def __hash__(self):\n  print("entered")\n  while True: pass\nsetattr(memoryview(bytearray(b"ab")),Key("missing"),[9])\n',
                            'class Key(str):\n def __hash__(self): return hash("__doc__")\n def __eq__(self,other):\n  print("entered")\n  while True: pass\nsetattr([7],Key("__doc__"),[9])\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("雪=else","assignment.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e.filename\n',
                            'def work():\n try: compile("f(雪=else)","keyword-value.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                            'try: compile("assert 雪,else","assert.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e.filename\n',
                            'def work():\n try: compile("raise 雪 from else","raise.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("return else","return.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e.filename\n',
                            'def work():\n try: compile("del else","delete.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                            'try: compile("global 雪,else","global.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e.filename\n',
                            'def work():\n try: compile("nonlocal 雪,else","nonlocal.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("def else(): pass","function-name.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e.filename\n',
                            'def work():\n try: compile("class else: pass","class-name.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("def 雪: pass","function-opener.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e.filename\n',
                            'def work():\n try: compile("def 雪(else): pass","parameter-name.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("def 雪(鳥 羽): pass","parameter-separator.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e.filename\n',
                            'def work():\n try: compile("def 雪(*else): pass","star-parameter.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("def 雪() pass","function-colon.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e.filename\n',
                            'def work():\n try: compile("class 雪 pass","class-colon.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("lambda **+: 1","lambda-parameter.py","eval")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e.filename\n',
                            'def work():\n try: compile("lambda *else: 1","lambda-star.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("def 雪(鳥=else): pass","function-default.py","exec")\nexcept SyntaxError as e:\n e.args=()\n print("entered")\n while True: e.filename\n',
                            'def work():\n try: compile("lambda 雪=else: 1","lambda-default.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("def 雪(/鳥): pass","function-slash.py","exec")\nexcept SyntaxError as e: saved=e\nsaved.args=()\nprint("entered")\nwhile True: saved.offset\n',
                            'def work():\n try: compile("lambda 雪,/*鳥: 1","lambda-slash.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("def 雪(鳥=1 羽): pass","function-default-tail.py","exec")\nexcept SyntaxError as e: saved=e\nsaved.args=()\nprint("entered")\nwhile True: saved.offset\n',
                            'def work():\n try: compile("lambda 雪=1 鳥: 1","lambda-default-tail.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("def 雪((鳥,羽)): pass","parenthesized-parameters.py","exec")\nexcept SyntaxError as e: saved=e\nsaved.args=()\nprint("entered")\nwhile True: saved.offset\n',
                            'def work():\n try: compile("def 雪(鳥=1,羽+空): pass","required-tail.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("def 雪(*鳥,*else): pass","repeated-star.py","exec")\nexcept SyntaxError as e: saved=e\nsaved.args=()\nprint("entered")\nwhile True: saved.offset\n',
                            'def work():\n try: compile("def 雪(**鳥,1): pass","keyword-tail.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("def 雪(鳥=1;): pass","default-separator.py","exec")\nexcept SyntaxError as e: saved=e\nsaved.args=()\nprint("entered")\nwhile True: saved.offset\n',
                            'def work():\n try: compile("def 雪(鳥=1 not 羽): pass","default-negation.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("def 雪(鳥:else): pass","parameter-annotation.py","exec")\nexcept SyntaxError as e: saved=e\nsaved.args=()\nprint("entered")\nwhile True: saved.offset\n',
                            'def work():\n try: compile("def 雪()->else: pass","return-annotation.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        decorator_start = '@else\ndef 雪(): pass'
                        decorator_target = '@飾\npass'
                        busy_sources += [
                            f'try: compile({decorator_start!r},"decorator-start.py","exec")\nexcept SyntaxError as e: saved=e\nsaved.args=()\nprint("entered")\nwhile True: saved.offset\n',
                            f'def work():\n try: compile({decorator_target!r},"decorator-target.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    if syntax_errors:
                        busy_sources += [
                            'try: compile("from 雪.else import 鳥","import-module.py","exec")\nexcept SyntaxError as e: saved=e\nsaved.args=()\nprint("entered")\nwhile True: saved.offset\n',
                            'def work():\n try: compile("import 雪.else","import-name.py","exec")\n except SyntaxError as e:\n  try: yield e\n  finally:\n   print("entered")\n   while True: e.offset\ng=work()\ne=next(g)\ne.args=()\ng.close()\n',
                        ]
                    for source in busy_sources:
                        page.fill('#input', source)
                        page.click('#run')
                        page.wait_for_function("()=>document.querySelector('#result').textContent==='entered\\n'")
                        page.click('#stop')
                        page.wait_for_function("()=>document.querySelector('#status').textContent==='Stopped'")
                        output = page.locator('#result').inner_text()
                        page.wait_for_timeout(50)
                        assert page.locator('#result').inner_text() == output
                        page.click('#restart')
                        ready()
                        run(example, expected)
                        if containers:
                            for case in text_cases:
                                run(case['source'], case['stdout'])
                        if exceptions:
                            run(callable_views, callable_views_expected)
                            run(value_failures, value_failures_expected)
                            run(iterator_failures, iterator_failures_expected)
                            run(reflective_failures, reflective_failures_expected)
                            run(native_keys, native_keys_expected)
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
                    probe.wait_for_function('async({old,next})=>{const keys=await caches.keys();return !keys.includes(old)&&keys.includes(next)}', arg={'old': old, 'next': new})
                    probe.close()
                    context.set_offline(True)
                    page = context.new_page()
                    page.goto(url)
                    ready()
                    run('print(42)\n', '42\n')
                    if syntax_errors:
                        run('compile("if","core.py","exec")\n', '', 'NameError')
                    if containers:
                        run('d={}\nd.setdefault(1,[]).extend([7])\nprint(list(d.values())[0].pop())\n', '7\n')
                    if exceptions:
                        run('key="missing"\ntry: {}[key]\nexcept KeyError as e: print(e.args[0] is key)\n', 'True\n')
                        run('e=ImportError("missing",name="config",path="local")\nprint(e.name,e.path,str(e))\n', 'config local missing\n')
                        run('print(str(SyntaxError("bad",("records.py",7,2,"text"))))\n', 'bad (records.py, line 7)\n')
                        translation_core = next(case for case in corpus['cases'] if case['id'] == 'translate-composed-core-program')
                        run(translation_core['source'], translation_core['stdout'])
                        encoding_core = next(case for case in corpus['cases'] if case['id'] == 'encode-composed-core-program')
                        run(encoding_core['source'], encoding_core['stdout'])
                        decoding_core = next(case for case in corpus['cases'] if case['id'] == 'decode-composed-core-program')
                        run(decoding_core['source'], decoding_core['stdout'])
                        runtime_encoding_core = next(case for case in corpus['cases'] if case['id'] == 'runtime-encoding-core-program')
                        run(runtime_encoding_core['source'], runtime_encoding_core['stdout'])
                        runtime_decoding_core = next(case for case in corpus['cases'] if case['id'] == 'runtime-decoding-core-program')
                        run(runtime_decoding_core['source'], runtime_decoding_core['stdout'])
                        run('setattr(None,"field",7)\n', '', 'NameError')
                        run('delattr(None,"field")\n', '', 'NameError')
                    run('compile("class C: pass","removed.py","exec")\n', '', 'NameError')
                    assert not errors, errors
                    context.close()
                finally:
                    browser.close()
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)
    checks = ['fresh-offline-composed-source', 'original-dynamic-diagnostics', 'runnable-example',
              'stop-after-dynamic-descriptor-entry', 'restart-fresh-owner',
              'reduced-profile-update', 'old-cache-removed', 'core-source-boundary']
    if containers:
        checks = ['fresh-offline-container-source', 'container-callback-errors', 'runnable-example',
                  'stop-after-container-hash-entry', 'stop-during-text-search-bound', 'stop-during-text-split-count', 'stop-during-text-line-truth', 'stop-during-text-tab-size',
                  'stop-during-text-padding-width', 'stop-during-owned-translation',
                  'stop-during-reentrant-dictionary-truth', 'restart-fresh-owner', 'reduced-profile-update',
                  'old-cache-removed', 'core-container-apis', 'core-source-boundary']
    if exceptions:
        checks = ['fresh-offline-exception-source', 'original-dynamic-diagnostics', 'runnable-example',
                  'stop-during-exception-normalization', 'stop-during-handler-expression', 'stop-during-note-setter',
                  'stop-during-native-field-initialization',
                  'stop-during-stop-iteration-initialization', 'core-native-error-fields',
                  'stop-during-attribute-enrichment',
                  'stop-during-syntax-details', 'stop-during-native-syntax-message', 'core-syntax-native-fields',
                  'stop-during-translation-index', 'stop-during-translation-reason', 'core-translation-native-fields',
                  'stop-during-encoding-index', 'stop-during-encoding-reason', 'stop-during-encoding-name', 'core-encoding-native-fields',
                  'stop-during-decoding-index', 'stop-during-decoding-reason', 'stop-during-decoding-name', 'core-decoding-native-fields',
                  'stop-during-runtime-encoding-reason', 'core-runtime-encoding-fields',
                  'stop-during-runtime-decoding-reason', 'core-runtime-decoding-fields',
                  'stop-during-generic-setter', 'stop-during-delete-comparison', 'core-attribute-mutation-boundary',
                  'stop-during-metaclass-deletion', 'class-mutation-original-diagnostics',
                  'stop-during-function-dictionary-comparison', 'stop-during-view-cleanup',
                  'callable-view-original-diagnostics', 'callable-view-fresh-restart',
                  'stop-during-scalar-error-retention', 'stop-during-buffer-error-cleanup',
                  'value-mutation-original-diagnostics', 'value-mutation-fresh-restart',
                  'stop-during-generator-error-cleanup', 'stop-during-retained-iterator-callback',
                  'iterator-mutation-original-diagnostics', 'iterator-mutation-fresh-restart',
                  'stop-during-reflective-frame-cleanup', 'stop-during-retained-cell-cycle',
                  'reflective-mutation-original-diagnostics', 'reflective-mutation-fresh-restart',
                  'stop-during-native-key-hash', 'stop-during-native-key-equality',
                  'native-key-original-diagnostics', 'native-key-fresh-restart',
                  'restart-fresh-owner', 'reduced-profile-update',
                  'old-cache-removed', 'core-error-arguments', 'core-source-boundary']
    if syntax_errors:
        checks = ['fresh-offline-generated-syntax-source', 'original-dynamic-diagnostics', 'runnable-example',
                  'stop-during-function-name-retention', 'stop-during-class-name-cleanup',
                  'stop-during-lambda-parameter-retention', 'stop-during-lambda-star-cleanup',
                  'stop-during-function-default-retention', 'stop-during-lambda-default-cleanup',
                  'stop-during-function-slash-retention', 'stop-during-lambda-slash-cleanup',
                  'stop-during-function-default-tail-retention', 'stop-during-lambda-default-tail-cleanup',
                  'stop-during-parenthesized-parameter-retention', 'stop-during-required-tail-cleanup',
                  'stop-during-repeated-star-retention', 'stop-during-keyword-tail-cleanup',
                  'stop-during-default-separator-retention', 'stop-during-default-negation-cleanup',
                  'stop-during-parameter-annotation-retention', 'stop-during-return-annotation-cleanup',
                  'stop-during-decorator-start-retention', 'stop-during-decorator-target-cleanup',
                  'stop-during-import-module-retention', 'stop-during-import-name-cleanup',
                  'stop-during-function-opener-retention', 'stop-during-parameter-name-cleanup',
                  'stop-during-assignment-value-retention', 'stop-during-keyword-value-cleanup',
                  'stop-during-assert-operand-retention', 'stop-during-raise-operand-cleanup',
                  'stop-during-iterable-operand-retention', 'stop-during-mapping-operand-cleanup',
                  'stop-during-attribute-identifier-retention', 'stop-during-subscription-operand-cleanup',
                  'stop-during-arithmetic-operand-retention', 'stop-during-comparison-operand-cleanup',
                  'stop-during-unary-operand-retention', 'stop-during-boolean-operand-cleanup',
                  'stop-during-lambda-body-retention', 'stop-during-lambda-separator-cleanup',
                  'stop-during-header-start-retention', 'stop-during-conditional-test-cleanup',
                  'stop-during-retained-payload', 'stop-during-generator-cleanup', 'restart-fresh-source',
                  'stop-during-indentation-owner', 'stop-during-control-cleanup',
                  'stop-during-nested-target-retention', 'stop-during-starred-target-cleanup',
                  'stop-during-parameter-default-retention', 'stop-during-parameter-separator-cleanup',
                  'stop-during-call-order-retention', 'stop-during-generator-call-cleanup',
                  'stop-during-keyword-retention', 'stop-during-interactive-cleanup',
                  'stop-during-mixed-call-retention', 'stop-during-keyword-generator-cleanup',
                  'stop-during-class-grammar-retention', 'stop-during-class-keyword-cleanup',
                  'stop-during-comprehension-in-retention', 'stop-during-comprehension-clause-cleanup',
                  'stop-during-mixed-display-retention', 'stop-during-dictionary-entries-cleanup',
                  'stop-during-for-header-retention', 'stop-during-header-operand-cleanup',
                  'stop-during-conditional-else-retention', 'stop-during-conditional-alternative-cleanup',
                  'reduced-profile-update', 'old-cache-removed', 'core-dynamic-source-boundary']
    return {'schema_version': 1, 'suite': 'interpreter-syntax-errors-offline/1' if syntax_errors else 'interpreter-exceptions-offline/1' if exceptions else 'interpreter-containers-offline/1' if containers else 'interpreter-object-offline/1',
            'installed_distribution_required': require_installed, 'package_origin': str(package),
            'corpus_sha256': hashlib.sha256(corpus_path.read_bytes()).hexdigest(),
            'engine_fingerprint': selected['engine']['fingerprint'], 'cases': records,
            'checks': checks, 'summary': {'pass': len(records) + len(checks), 'fail': 0}}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--require-installed', action='store_true')
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument('--containers', action='store_true', help='Accept the LA-7 practical-container composition slice.')
    selection.add_argument('--exceptions', action='store_true', help='Accept the ordinary and native-field exception composition slices.')
    selection.add_argument('--syntax-errors', action='store_true', help='Accept generated syntax failure composition slices.')
    selection.add_argument('--traceback-chains', action='store_true', help='Accept visible exception predecessors offline.')
    selection.add_argument('--traceback-construction', action='store_true', help='Accept constructed tracebacks offline.')
    selection.add_argument('--traceback-descriptors', action='store_true', help='Accept selected native traceback descriptors.')
    selection.add_argument('--tracebacks', action='store_true', help='Accept selected ordinary traceback metadata and note export.')
    selection.add_argument('--async-iteration', action='store_true', help='Accept owned async iteration and stop/restart offline.')
    selection.add_argument('--coroutine-origins', action='store_true', help='Accept coroutine origin tracking and session restart offline.')
    selection.add_argument('--delegated-throw', action='store_true', help='Accept delegated generator throws and stop/restart offline.')
    selection.add_argument('--exception-groups', action='store_true', help='Accept native exception groups and stop/restart offline.')
    selection.add_argument('--bytearray-mutations', action='store_true', help='Accept selected bytearray methods and live buffer exports offline.')
    selection.add_argument('--set-mutations', action='store_true', help='Accept set mutations and stop/restart offline.')
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    report = smoke(args.require_installed, args.containers, args.exceptions, args.syntax_errors, args.tracebacks,
                   args.traceback_descriptors, args.traceback_chains, async_iteration=args.async_iteration,
                   delegated_throw=args.delegated_throw, exception_groups=args.exception_groups,
                   coroutine_origins=args.coroutine_origins, traceback_construction=args.traceback_construction,
                   bytearray_mutations=args.bytearray_mutations, set_mutations=args.set_mutations)
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report['summary']))
