"""Compare an isolated original Spatial UI installation and its Shimify reduction."""

import argparse
import hashlib
from importlib.metadata import distributions
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from probe_spatial_ui import ROOT, renderer_closure


WORKLOAD = ROOT / 'tests/fixtures/interpreter/spatial_ui_renderer_workload.py'
INPUTS = WORKLOAD.with_name('spatial_ui_fixture_inputs.py')
SHIMIFY_REVISION = '26e7c4af0ed0993e74c29360b93ff0fbcac43f47'
RENDERER_RESOURCES = ('static/runtime.js', 'static/live.js')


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


def explain_reduction(shimify, workload, installed, resources):
    explicit_policy = (
        'import json, sys; from pathlib import Path; sys.path.insert(0, sys.argv[1]); '
        'from shimify.analyzer import analyze; from shimify.resources import ResourcePolicy, TextResource; '
        'policy = ResourcePolicy(tuple(TextResource("spatial_ui", path) for path in sys.argv[4:]), ("spatial-ui",)); '
        'graph = analyze(Path(sys.argv[2]), search_paths=(Path(sys.argv[3]),), resource_policy=policy); '
        'print(json.dumps(graph.to_dict()["diagnostics"]))'
    )
    return completed_output(process('-c', explicit_policy, str(shimify / 'src'), str(workload),
                                    str(installed), *resources))


def qualify(checkout, installed, shimify):
    if sys.version_info[:3] != (3, 14, 7):
        raise ValueError('This workload requires CPython 3.14.7.')
    closure = renderer_closure(checkout)
    verify_install(installed, closure)
    resource_policy = {resource: closure['package_files']['src/spatial_ui/' + resource]
                       for resource in RENDERER_RESOURCES}
    status = subprocess.check_output(['git', '-C', str(shimify), 'status', '--porcelain'], text=True)
    revision = subprocess.check_output(['git', '-C', str(shimify), 'rev-parse', 'HEAD'], text=True).strip()
    if status or revision != SHIMIFY_REVISION:
        raise ValueError('Use the clean pinned Shimify source revision for this comparison.')
    report = {'spatial_ui_revision': closure['revision'], 'shimify_revision': revision,
              'workload_sha256': hashlib.sha256(WORKLOAD.read_bytes()).hexdigest(),
              'fixture_inputs_sha256': hashlib.sha256(INPUTS.read_bytes()).hexdigest(),
              'resource_policy': resource_policy}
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

        shimify_cli = ('import runpy, sys; sys.path[:0] = sys.argv[1:3]; del sys.argv[1:3]; '
                       'runpy.run_module("shimify", run_name="__main__")')
        shimify_args = ('-c', shimify_cli, str(shimify / 'src'), str(installed))
        reduced_root = root / 'reduced'
        command = (*shimify_args, 'resources', str(workload), '--search-path', str(installed),
                   '--distribution-version', 'spatial-ui')
        grants = [argument for resource in resource_policy for argument in ('--resource', 'spatial_ui:' + resource)]
        with_assets = process(*command, *grants, '--output', str(reduced_root))
        active_resources = tuple(resource_policy)
        if with_assets.returncode == 2:
            report['resource_policy_refusal'] = {'status': with_assets.returncode, 'message': with_assets.stderr.strip()}
            active_resources = ()
            reduced = process(*command, '--output', str(reduced_root))
        else:
            reduced = with_assets
        if reduced.returncode == 0:
            manifest = (reduced_root / 'SHIMIFY-MANIFEST.json').read_bytes()
            report['reduced_manifest_sha256'] = hashlib.sha256(manifest).hexdigest()
            if active_resources:
                verify_reduced_resources(reduced_root, json.loads(manifest), resource_policy)
                result = process(str(reduced_root / 'run.py'))
                report['reduced'] = completed_output(result)
                report['equal'] = report['original'] == report['reduced']
        else:
            report['reduction_refusal'] = {'status': reduced.returncode, 'message': reduced.stderr.strip(),
                                          'diagnostics': explain_reduction(shimify, workload, installed, active_resources)}
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('checkout', type=lambda path: Path(path).resolve())
    parser.add_argument('installed', type=lambda path: Path(path).resolve())
    parser.add_argument('shimify', type=lambda path: Path(path).resolve())
    parser.add_argument('--report', type=Path, required=True)
    args = parser.parse_args()
    report = qualify(args.checkout, args.installed, args.shimify)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    if report.get('equal') is not True:
        raise SystemExit(1)
