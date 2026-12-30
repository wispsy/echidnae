"""Pinned renderer workload shared by the original and reduced CPython runs."""

import json
from contextlib import redirect_stdout
from io import StringIO
from unittest.mock import patch

from spatial_ui import Grid, Transition, __version__, at, html, render
from spatial_ui import templates, rendering
from spatial_ui.live import LiveConfig

from spatial_ui_fixture_inputs import FixtureInputError, FixtureInputs


def constructor_observations():
    grid = Grid(3, 2, mode='reflow', allow_overlap=True)
    placement = at(1, 0, 2, 1)
    print(grid.columns, grid.rows, grid.mode, grid.allow_overlap)
    print(placement.x, placement.y, placement.right, placement.bottom)
    checks = (
        lambda: Grid(0, 2),
        lambda: Grid(3, 2, mode='invalid'),
        lambda: Grid(3, 2, allow_overlap=1),
        lambda: at(False, 0, 2, 1),
        lambda: at(1, 0, 0, 1),
    )
    for construct in checks:
        try:
            construct()
        except (TypeError, ValueError) as error:
            print(error.__class__.__name__, str(error))
        else:
            raise AssertionError('Expected invalid renderer placement or grid.')


def main():
    marker = '0123456789abcdef0123456789abcdef'
    token = 'A' * 32
    fixture = FixtureInputs((marker,), (token,))
    calls = []

    def callback():
        calls.append('clicked')

    caption = 'tea & <milk>'
    motion = Transition(180, 'linear')
    with patch.object(templates, 'uuid', fixture), patch.object(rendering, 'secrets', fixture):
        fragment = html(t'<div layout={Grid(2, 2)}><button key="buy" place={at(0, 0, 1, 1)} '
                        t'on_click={callback} motion={motion} title={caption}>{caption}</button></div>')
        rendered = render(fragment)
        assert tuple(rendered.events) == (token,)
        assert rendered.events[token] is callback
        rendered.events[token]()
    fixture.require_exhausted()
    assert templates.uuid is not fixture and rendering.secrets is not fixture

    failures = []
    for uuids, tokens in (((), (token,)), ((marker,), ())):
        fixture = FixtureInputs(uuids, tokens)
        with patch.object(templates, 'uuid', fixture), patch.object(rendering, 'secrets', fixture):
            try:
                render(html(t'<button on_click={callback}>Go</button>'))
            except FixtureInputError as error:
                failures.append(str(error))
            else:
                raise AssertionError('Expected a missing renderer fixture input.')
    assert templates.uuid is not fixture and rendering.secrets is not fixture

    live = LiveConfig('/records')
    try:
        LiveConfig('/records', retry_limit=9)
    except ValueError as error:
        failures.append(str(error))
    else:
        raise AssertionError('Expected invalid live configuration to fail.')
    constructors = StringIO()
    with redirect_stdout(constructors):
        constructor_observations()
    print(json.dumps({'constructors': constructors.getvalue(), 'version': __version__, 'markup': rendered.markup, 'css': rendered.css,
                      'events': list(rendered.events), 'calls': calls,
                      'live_configuration': [live.path, live.retry_limit], 'failures': failures}, sort_keys=True))


if __name__ == '__main__':
    main()
