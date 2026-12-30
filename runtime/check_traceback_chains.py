"""Compare selected traceback chains and parked cancellation with CPython."""

import argparse
import json
from pathlib import Path
import subprocess
import sys

from check_classes import check
from check_conformance import run_browser


ROOT = Path(__file__).resolve().parent
CORPUS = ROOT.parent / 'tests/fixtures/interpreter/traceback-chains.json'
OWNERS = ('bytes', 'objects', 'roots', 'frames', 'external')


def reference_predecessor(source):
    script = """
import json
import traceback

namespace = {}
try:
    exec(compile(json.loads(input()), 'sources/app.py', 'exec'), namespace)
except BaseException as error:
    result = traceback.TracebackException.from_exception(error)
    kind = 'cause' if result.__cause__ else 'context'
    prior = result.__cause__ or (None if result.__suppress_context__ else result.__context__)
    summary = {'kind': kind, 'type': prior.exc_type_str, 'message': str(prior)} if prior else None
    print(json.dumps({'predecessor': summary, 'notes': result.__notes__ or []}))
"""
    lines = subprocess.check_output([sys.executable, '-I', '-S', '-X', 'utf8', '-c', script],
                                    input=json.dumps(source), text=True, encoding='utf-8', timeout=5).splitlines()
    return json.loads(lines[-1])


def qualify(target, channel=None):
    cases = {case['id']: case for case in json.loads(CORPUS.read_bytes())['cases']}
    report = check(target, channel, CORPUS, parked=True)
    for observation in report['cases']:
        case = cases[observation['id']]
        expected = {key: case[key] for key in ('predecessor', 'notes')}
        assert reference_predecessor(case['source']) == expected, case['id']
        result = observation['actual']
        observed = {'predecessor': result['error'].get('predecessor'), 'notes': result['error'].get('notes', [])}
        assert observed == expected and not any(result['closed'][key] for key in OWNERS), observation
    # The generator holds the replacement link and active exception when its
    # yield returns. Cancel at the next value-work boundary before it closes.
    case = cases['traceback-chain-explicit']
    source = case['source'].replace('failure = next(iterator)\n', 'failure = next(iterator)\nprint("parked")\n')
    cutoff = 'True\nparked\n'
    request = {'id': 'parked-traceback-chain-cancellation', 'parked': True, 'cancelAfter': cutoff,
               'compileOptions': {'languageProfile': 'classes-source/1'},
               'modules': [{'name': 'app', 'package': False, 'imports': [],
                            'notice': 'Synthetic traceback chain fixture.', 'source': source}]}
    if target == 'node':
        results = json.loads(subprocess.check_output(['node', str(ROOT / 'execution-runner.mjs')],
                             input=json.dumps([request]), text=True, encoding='utf-8', timeout=30))['results']
    else:
        _, results = run_browser({'worker': 'execution-worker.mjs'}, [request], channel)
    result, = results
    assert result['stdout'] == cutoff and result['error']['code'] == 'CANCELLED', result
    assert result.get('boundaries', 0) > 1 and not any(result['closed'][key] for key in OWNERS), result
    report['cancellation'] = result
    report['summary']['pass'] += 1
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target', choices=('node', 'browser'), required=True)
    parser.add_argument('--channel')
    parser.add_argument('--report', type=Path, required=True)
    args = parser.parse_args()
    report = qualify(args.target, args.channel)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report['summary']))
    raise SystemExit(report['summary']['fail'] != 0)
