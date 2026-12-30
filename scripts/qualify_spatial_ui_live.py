"""Compare the live declaration corpus with the pinned Spatial UI wheel."""

import argparse
from importlib.metadata import distributions
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
CORPUS = ROOT / 'tests/fixtures/interpreter/spatial-ui-live.json'


def qualify(installed):
    if sys.version_info[:3] != (3, 14, 7):
        raise ValueError('The live declaration reference requires CPython 3.14.7.')
    distribution, = (item for item in distributions(path=[installed]) if item.metadata['Name'] == 'spatial-ui')
    if distribution.version != '0.2.1':
        raise ValueError('Use the pinned Spatial UI 0.2.1 wheel installation.')

    cases = json.loads(CORPUS.read_bytes())['cases']
    checks = []
    for case in cases:
        if case['stage'] not in ('LA472', 'LA473'):
            continue
        launcher = 'import sys; sys.path.insert(0, sys.argv[1]); exec(sys.argv[2])'
        result = subprocess.run([sys.executable, '-I', '-S', '-X', 'utf8', '-c',
                                 launcher, str(installed), case['source']], check=True,
                                capture_output=True, encoding='utf-8', timeout=5)
        if result.stdout != case['stdout'] or result.stderr:
            raise ValueError(f"Original Spatial UI result differs for {case['id']}.")
        checks.append({'id': case['id'], 'stdout': result.stdout})
    return {'python': '3.14.7', 'spatial_ui': distribution.version,
            'checks': checks, 'summary': {'pass': len(checks), 'fail': 0}}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('installed', type=lambda path: Path(path).resolve())
    parser.add_argument('--report', type=Path, required=True)
    args = parser.parse_args()
    report = qualify(args.installed)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report['summary']))
