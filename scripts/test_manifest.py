"""Shared validation inventory; commands run from the repository root."""

from dataclasses import dataclass, replace
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


@dataclass(frozen=True)
class Check:
    id: str
    suite: str
    command: tuple[str, ...]
    seconds: float = 1


# Aliases compose the same checks used by the individual CI jobs.
SUITES = {
    'python': ('python',),
    'prepare-browser': ('prepare-browser',),
    'node-unit': ('node-unit',),
    'node-conformance': ('node-conformance',),
    'reference': ('reference',),
    'browser-conformance': ('browser-conformance',),
    'browser-integration': ('browser-integration',),
    'measurements': ('measurements',),
    'smoke': ('smoke',),
    'focused': ('node-unit', 'node-conformance'),
    'interpreter': ('node-unit', 'node-conformance'),
    'browser': ('browser-conformance', 'browser-integration'),
    'pr': ('python', 'prepare-browser', 'node-unit', 'node-conformance',
           'browser-conformance', 'browser-integration'),
    'full': ('python', 'prepare-browser', 'node-unit', 'node-conformance',
             'reference', 'browser-conformance', 'browser-integration', 'measurements', 'smoke'),
}

CORPORA = (
    'ordering-traversals',
    'traversals',
    'exception-groups',
    'aggregations',
    'syntax-errors',
    'exceptions',
    'practical-containers',
    'object-integration',
    'context-managers',
    'pattern-matching',
    'pattern-abcs',
    'dynamic-imports', 'dynamic-exec', 'dynamic-eval', 'dynamic-compile',
    'property-diagnostics',
    'native-attributes', 'native-protocols',
    'arithmetic-dispatch',
    'reassignment',
    'native-object-subclasses',
    'mutable-subclasses',
    'immutable-subclasses',
    'slots',
    'metaclass-protocols',
    'custom-mro',
    'metaclass-factories',
    'prepared-class-namespaces',
    'expanded-class-bases',
    'native-directory-closure',
    'wrapper-super-directories',
    'advertised-directories',
    'integer-identity',
    'generator-frames',
    'code-cells',
    'function-state',
    'wrapper-metadata',
    'class-mapping-proxies',
    'native-namespaces',
    'class-body-namespaces',
    'module-namespaces',
    'iterator-type-directories',
    'callable-type-directories',
    'container-type-directories',
    'numeric-type-directories',
    'classes', 'private-names', 'descriptors', 'special-calls', 'length-truth',
    'formatting', 'templates', 'annotations', 'indexing', 'iteration', 'equality', 'numeric', 'sequences',
    'function-binding', 'function-dictionaries', 'instance-dictionaries', 'class-namespaces', 'function-directories', 'method-directories', 'namespace-view-directories', 'property-directories', 'native-callable-directories', 'generator-directories', 'iterator-directories', 'numeric-directories', 'sequence-directories', 'container-directories', 'buffer-directories', 'instance-directories', 'class-directories', 'ordinary-syntax', 'value-families', 'generators', 'coroutines', 'coroutine-origins', 'traceback-construction',
    'construction', 'attribute-hooks', 'type-checks', 'reflection', 'repetition',
    'subclass-initialization', 'metaclass-attributes', 'nested-descriptors',
    'native-descriptors', 'descriptor-binding', 'native-rebinding', 'property-names', 'abstract-flags', 'documentation', 'function-metadata', 'type-reflection', 'execution', 'object-hashing', 'ordering', 'object-protocols',
)
CORE_CORPORA = {'ordering-traversals', 'traversals', 'aggregations', 'formatting', 'exceptions', 'practical-containers', 'sequences', 'function-binding', 'ordinary-syntax', 'value-families',
                'generators', 'repetition', 'ordering', 'templates', 'annotations'}
PARKED_CORPORA = {'exception-groups', 'ordering-traversals', 'traversals', 'aggregations', 'syntax-errors', 'exceptions', 'practical-containers', 'object-integration','dynamic-imports', 'dynamic-exec', 'dynamic-eval', 'dynamic-compile','property-diagnostics','native-attributes', 'native-protocols','arithmetic-dispatch','reassignment','native-object-subclasses','mutable-subclasses','immutable-subclasses','slots','metaclass-protocols','custom-mro','metaclass-factories','prepared-class-namespaces','expanded-class-bases','native-directory-closure','wrapper-super-directories','advertised-directories','integer-identity','generator-frames','code-cells','function-state','wrapper-metadata','class-mapping-proxies', 'native-namespaces', 'class-body-namespaces', 'module-namespaces', 'iterator-type-directories', 'callable-type-directories', 'container-type-directories', 'numeric-type-directories', 'instance-directories', 'class-directories', 'namespace-view-directories', 'property-directories', 'native-callable-directories', 'generator-directories', 'iterator-directories', 'numeric-directories', 'sequence-directories', 'container-directories', 'buffer-directories', 'instance-directories', 'class-directories', 'method-directories', 'function-directories', 'class-namespaces', 'instance-dictionaries', 'function-dictionaries', 'metaclass-attributes', 'nested-descriptors', 'native-descriptors', 'descriptor-binding', 'native-rebinding', 'property-names', 'abstract-flags', 'documentation', 'function-metadata', 'type-reflection',
                  'execution', 'object-hashing', 'context-managers', 'pattern-matching', 'pattern-abcs', 'templates', 'annotations', 'coroutines', 'coroutine-origins', 'traceback-construction', 'generators'}
REFERENCE_CORPORA = {
    'coroutines',
    'coroutine-origins',
    'traceback-construction',
    'ordering-traversals',
    'traversals',
    'exception-groups',
    'aggregations',
    'syntax-errors',
    'exceptions',
    'practical-containers',
    'object-integration',
    'context-managers',
    'pattern-matching',
    'pattern-abcs',
    'dynamic-imports', 'dynamic-exec', 'dynamic-eval', 'dynamic-compile',
    'property-diagnostics',
    'native-attributes', 'native-protocols',
    'arithmetic-dispatch',
    'reassignment',
    'native-object-subclasses',
    'mutable-subclasses',
    'immutable-subclasses',
    'slots',
    'metaclass-protocols',
    'custom-mro',
    'metaclass-factories',
    'prepared-class-namespaces',
    'expanded-class-bases',
    'native-directory-closure',
    'wrapper-super-directories',
    'advertised-directories',
    'integer-identity',
    'generator-frames',
    'code-cells',
    'function-state',
    'wrapper-metadata',
    'class-mapping-proxies',
    'native-namespaces',
    'class-body-namespaces',
    'module-namespaces',
    'iterator-type-directories',
    'callable-type-directories',
    'container-type-directories',
    'numeric-type-directories',
    'instance-directories', 'class-directories', 'classes', 'ordering', 'subclass-initialization', 'metaclass-attributes',
    'function-binding', 'function-dictionaries', 'instance-dictionaries', 'class-namespaces', 'function-directories', 'method-directories', 'namespace-view-directories', 'property-directories', 'native-callable-directories', 'generator-directories', 'iterator-directories', 'numeric-directories', 'sequence-directories', 'container-directories', 'buffer-directories', 'instance-directories', 'class-directories', 'ordinary-syntax', 'value-families', 'iteration', 'equality',
    'indexing', 'private-names', 'descriptors', 'nested-descriptors',
    'native-descriptors', 'descriptor-binding', 'native-rebinding', 'property-names', 'abstract-flags', 'documentation', 'function-metadata', 'type-reflection', 'special-calls', 'length-truth', 'execution', 'formatting',
    'numeric',
}
STAGES = {'numeric': ('N1', 'N2', 'N3', 'N4', 'N5', 'Future'),
          'sequences': ('Q1', 'Q2', 'Q3', 'LA205')}


def measured_costs(path):
    if not path.exists():
        return {}
    inventory = json.loads(path.read_bytes())
    costs = inventory['seconds']
    if (inventory['schema_version'] != 1 or not isinstance(costs, dict) or
            any(isinstance(value, bool) or not isinstance(value, (int, float)) or
                not math.isfinite(value) or value <= 0 for value in costs.values())):
        raise ValueError('Invalid measured validation costs')
    return costs


def checks(costs_path=None):
    """Expand profile/driver matrices once for local and CI callers."""
    result = []

    def add(id, suite, *command, seconds=1):
        result.append(Check(id, suite, tuple(command), seconds))

    for name, command in (
        ('prepare-runtime', ('python', 'scripts/prepare_runtime.py')),
        ('lock-interpreter', ('python', 'scripts/lock_interpreter.py')),
        ('lock-library-profiles', ('python', 'scripts/lock_library_profiles.py')),
        ('lock-compiler', ('python', 'scripts/lock_compiler.py')),
        ('python-unit', ('python', '-m', 'unittest', 'discover', '-s', 'tests', '-v')),
        ('build-distributions', ('uv', 'build', '--all-packages', '--out-dir', 'dist/python')),
        ('check-distributions', ('python', 'scripts/check_distributions.py')),
    ):
        add(name, 'python', *command)
    add('prepare-browser', 'prepare-browser', 'python', 'scripts/prepare_browser.py')

    for path in sorted((ROOT / 'runtime').glob('*.test.mjs')):
        add('node-unit-' + path.name.removesuffix('.test.mjs'), 'node-unit',
            'node', '--test', path.relative_to(ROOT).as_posix())
    add('object-scope-inventory', 'node-conformance', 'python', 'runtime/check_object_scope.py',
        '--report', 'build/object-scope-report.json')
    add('generate-native-namespaces', 'node-conformance', 'python', 'scripts/generate_native_namespaces.py')
    for name in ('identifiers', 'printability'):
        add('generate-' + name, 'node-conformance', 'python',
            f'runtime/generate_{name}.py', '--check')

    for target in ('node', 'browser'):
        suite = target + '-conformance'
        for corpus in CORPORA:
            path = f'tests/fixtures/interpreter/{corpus}.json'
            # Case counts are stable cost estimates, not timing assertions.
            weight = max(1, len(json.loads((ROOT / path).read_bytes())['cases']) / 10)
            profiles = ('classes', 'core') if corpus in CORE_CORPORA else ('classes',)
            for profile in profiles:
                modes = ('drain', 'stepped', 'parked') if corpus in PARKED_CORPORA else ('drain', 'stepped')
                for mode in modes:
                    partitions = 4 if corpus == 'syntax-errors' else 1
                    for part in range(1, partitions + 1):
                        id = f'{corpus}-{profile}-{mode}-{target}'
                        args = ['--target', target, '--corpus', path]
                        if partitions > 1:
                            id += f'-part-{part}-of-{partitions}'
                            args += ['--case-shard', str(part), '--case-shards', str(partitions)]
                        if profile == 'core':
                            args += ['--profile', 'core-source/1']
                        elif corpus in STAGES:
                            args += ['--stages', *STAGES[corpus]]
                        if mode != 'drain':
                            args += ['--' + mode]
                        # A cold syntax oracle launches one isolated Python per
                        # case. Leave headroom until a successful job supplies
                        # this partition's measured cost.
                        estimate = weight / partitions * (1.5 if corpus == 'syntax-errors' and target == 'browser' else 1)
                        add(id, suite, 'python', 'runtime/check_classes.py', *args,
                            '--report', f'build/{id}-report.json', seconds=estimate)
            if target == 'node' and corpus in REFERENCE_CORPORA:
                id = corpus + '-reference'
                add(id, 'reference', 'python', 'runtime/check_classes.py',
                    '--reference-only', '--corpus', path,
                    '--report', f'build/{id}-report.json', seconds=weight)

        for engine, name in (('prototype', 'interpreter'), ('vm1', 'vm1'),
                             ('vm2', 'vm2'), ('vm3', 'vm3'), ('vm4', 'modules'),
                             ('source', 'source')):
            args = [] if engine == 'prototype' else ['--engine', engine]
            add(f'{name}-{target}', suite, 'python', 'runtime/check_conformance.py',
                *args, '--target', target, '--report', f'build/{name}-{target}-report.json', seconds=5)
        for name in ('source_tokens', 'functions', 'memory', 'compatibility', 'library_profiles', 'callbacks'):
            id = name.replace('_', '-') + '-' + target
            add(id, suite, 'python', f'runtime/check_{name}.py', '--target', target,
                '--report', f'build/{id}-report.json', seconds=10)
        add(f'colorsys-{target}', suite, 'python', 'runtime/check_library_profiles.py',
            '--colorsys', '--target', target, '--report', f'build/colorsys-{target}-report.json', seconds=10)
        add(f'templatelib-{target}', suite, 'python', 'runtime/check_library_profiles.py',
            '--templatelib', '--target', target, '--report', f'build/templatelib-{target}-report.json', seconds=10)
        add(f'annotationlib-{target}', suite, 'python', 'runtime/check_library_profiles.py',
            '--annotationlib', '--target', target, '--report', f'build/annotationlib-{target}-report.json', seconds=10)
        for profile in ('classes', 'core'):
            identifier = f'codec-text-{profile}-{target}'
            add(identifier, suite, 'python', 'runtime/check_classes.py',
                '--corpus', 'tests/fixtures/interpreter/value-families.json', '--stages', 'LA-786', 'LA-787',
                '--profile', f'{profile}-source/1', '--target', target, '--parked',
                '--report', f'build/{identifier}-report.json', seconds=10)
        for profile in ('classes', 'core'):
            identifier = f'intermediate-curriculum-{profile}-{target}'
            add(identifier, suite, 'python', 'runtime/check_classes.py',
                '--corpus', 'tests/fixtures/interpreter/intermediate-curriculum.json',
                '--profile', f'{profile}-source/1', '--target', target, '--parked',
                '--report', f'build/{identifier}-report.json', seconds=10)
        for profile in ('itertools-recipes', 'record-tools', 'operator-practical'):
            add(f'{profile}-{target}', suite, 'python', 'runtime/check_library_profiles.py',
                '--' + profile, '--target', target, '--report', f'build/{profile}-{target}-report.json', seconds=10)
        add(f'math-real-{target}', suite, 'python', 'runtime/check_library_profiles.py',
            '--math-real', '--target', target, '--report', f'build/math-real-{target}-report.json', seconds=10)
        add(f'json-basic-{target}', suite, 'python', 'runtime/check_library_profiles.py',
            '--json-basic', '--target', target, '--report', f'build/json-basic-{target}-report.json', seconds=10)
        add(f'random-seeded-{target}', suite, 'python', 'runtime/check_library_profiles.py',
            '--random-seeded', '--target', target, '--report', f'build/random-seeded-{target}-report.json', seconds=10)
        add(f'spatial-ui-live-{target}', suite, 'python', 'runtime/check_classes.py', '--target', target,
            '--corpus', 'tests/fixtures/interpreter/spatial-ui-live.json',
            '--report', f'build/spatial-ui-live-{target}-report.json', seconds=15)
    add('browser-worker-startup', 'browser-conformance', 'python', 'runtime/browser_smoke.py')

    for name, script, weight in (
        ('compiled', 'compiled_browser_smoke', 30),
        ('shared-application', 'shared_application_smoke', 30),
        ('interpreter-console', 'interpreter_browser_smoke', 45),
        ('library-console', 'library_profiles_browser_smoke', 30),
        ('classes-console', 'classes_console_browser_smoke', 300),
        ('object-console', 'object_integration_browser_smoke', 15),
    ):
        add(name + '-browser', 'browser-integration', 'python', f'scripts/{script}.py',
            '--report', f'build/{name}-browser-report.json', seconds=weight)
    add('pattern-abc-console-browser', 'browser-integration', 'python', 'scripts/library_profiles_browser_smoke.py',
        '--pattern-abcs', '--report', 'build/pattern-abc-console-browser-report.json', seconds=30)
    add('colorsys-console-browser', 'browser-integration', 'python', 'scripts/library_profiles_browser_smoke.py',
        '--colorsys', '--report', 'build/colorsys-console-browser-report.json', seconds=30)
    for profile in ('itertools-recipes', 'record-tools', 'operator-practical'):
        add(f'{profile}-console-browser', 'browser-integration', 'python', 'scripts/library_profiles_browser_smoke.py',
            '--' + profile, '--report', f'build/{profile}-console-browser-report.json', seconds=30)
    add('math-real-console-browser', 'browser-integration', 'python', 'scripts/library_profiles_browser_smoke.py',
        '--math-real', '--report', 'build/math-real-console-browser-report.json', seconds=30)
    add('json-basic-console-browser', 'browser-integration', 'python', 'scripts/library_profiles_browser_smoke.py',
        '--json-basic', '--report', 'build/json-basic-console-browser-report.json', seconds=30)
    add('random-seeded-console-browser', 'browser-integration', 'python', 'scripts/library_profiles_browser_smoke.py',
        '--random-seeded', '--report', 'build/random-seeded-console-browser-report.json', seconds=30)
    add('templatelib-console-browser', 'browser-integration', 'python', 'scripts/library_profiles_browser_smoke.py',
        '--templatelib', '--report', 'build/templatelib-console-browser-report.json', seconds=30)
    add('annotations-console-browser', 'browser-integration', 'python', 'scripts/library_profiles_browser_smoke.py',
        '--annotations', '--report', 'build/annotations-console-browser-report.json', seconds=30)
    add('annotationlib-console-browser', 'browser-integration', 'python', 'scripts/library_profiles_browser_smoke.py',
        '--annotationlib', '--report', 'build/annotationlib-console-browser-report.json', seconds=30)
    add('spatial-ui-live-console-browser', 'browser-integration', 'python', 'scripts/library_profiles_browser_smoke.py',
        '--spatial-live', '--report', 'build/spatial-ui-live-console-browser-report.json', seconds=40)
    add('micropython-browser', 'browser-integration', 'python', 'scripts/browser_smoke.py', seconds=30)
    add('containers-browser', 'browser-integration', 'python', 'scripts/object_integration_browser_smoke.py',
        '--containers', '--report', 'build/containers-browser-report.json', seconds=20)
    add('bytearray-mutations-browser', 'browser-integration', 'python', 'scripts/object_integration_browser_smoke.py',
        '--bytearray-mutations', '--report', 'build/bytearray-mutations-browser-report.json', seconds=20)
    add('set-mutations-browser', 'browser-integration', 'python', 'scripts/object_integration_browser_smoke.py',
        '--set-mutations', '--report', 'build/set-mutations-browser-report.json', seconds=20)
    add('exceptions-browser', 'browser-integration', 'python', 'scripts/object_integration_browser_smoke.py',
        '--exceptions', '--report', 'build/exceptions-browser-report.json', seconds=20)
    add('syntax-errors-browser', 'browser-integration', 'python', 'scripts/object_integration_browser_smoke.py',
        '--syntax-errors', '--report', 'build/syntax-errors-browser-report.json', seconds=20)
    add('async-iteration-browser', 'browser-integration', 'python', 'scripts/object_integration_browser_smoke.py',
        '--async-iteration', '--report', 'build/async-iteration-browser-report.json', seconds=10)
    add('traceback-construction-browser-console', 'browser-integration', 'python', 'scripts/object_integration_browser_smoke.py',
        '--traceback-construction', '--report', 'build/traceback-construction-browser-console-report.json', seconds=10)
    add('coroutine-origins-browser-console', 'browser-integration', 'python', 'scripts/object_integration_browser_smoke.py',
        '--coroutine-origins', '--report', 'build/coroutine-origins-browser-console-report.json', seconds=10)
    add('delegated-generator-throw-browser', 'browser-integration', 'python', 'scripts/object_integration_browser_smoke.py',
        '--delegated-throw', '--report', 'build/delegated-generator-throw-browser-report.json', seconds=10)
    add('exception-groups-console-browser', 'browser-integration', 'python', 'scripts/object_integration_browser_smoke.py',
        '--exception-groups', '--report', 'build/exception-groups-console-browser-report.json', seconds=10)
    add('ordinary-display-browser', 'browser-integration', 'python', 'scripts/ordinary_browser_smoke.py',
        '--report', 'build/ordinary-display-browser-report.json', seconds=30)
    add('ordinary-aggregations-browser', 'browser-integration', 'python', 'scripts/ordinary_browser_smoke.py',
        '--aggregations', '--report', 'build/ordinary-aggregations-browser-report.json', seconds=30)
    add('ordinary-traversals-browser', 'browser-integration', 'python', 'scripts/ordinary_browser_smoke.py',
        '--traversals', '--report', 'build/ordinary-traversals-browser-report.json', seconds=30)
    add('ordinary-ordering-browser', 'browser-integration', 'python', 'scripts/ordinary_browser_smoke.py',
        '--ordering', '--report', 'build/ordinary-ordering-browser-report.json', seconds=40)
    add('compiler-component-measurements', 'measurements', 'python',
        'packages/python/echidnae-javascript/scripts/measure_compiler.py',
        '--output', 'build/compiler-measurements', '--repeats', '3', '--browser', seconds=30)
    add('interpreter-node-measurements', 'measurements', 'python', 'scripts/interpreter_measurements.py',
        '--no-browser', '--repeats', '3', '--output', 'build/interpreter-node-measurements', seconds=10)
    add('interpreter-browser-measurements', 'measurements', 'python', 'scripts/interpreter_measurements.py',
        '--compiled', '--micropython-runtime', 'build/runtime', '--repeats', '3',
        '--output', 'build/interpreter-measurements', seconds=30)
    add('application-measurements', 'measurements', 'python', 'scripts/measure_applications.py',
        '--compiler-report', 'build/compiler-measurements/report.json',
        '--repeats', '3', '--output', 'build/application-measurements', seconds=30)
    add('smoke-build-wheel', 'smoke', 'uv', 'build', '--package', 'echidnae-python', '--wheel', '--out-dir', 'dist/python')
    add('smoke-installed-cli', 'smoke', 'python', 'scripts/smoke_install.py')
    add('smoke-interpreter-startup', 'smoke', 'node', 'scripts/startup_smoke.mjs')
    costs = measured_costs(costs_path or ROOT / 'scripts/test_costs.json')
    return [replace(check, seconds=costs.get(check.id, check.seconds)) for check in result]
