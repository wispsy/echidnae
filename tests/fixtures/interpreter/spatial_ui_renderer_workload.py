"""Pinned renderer workload shared by the original and reduced CPython runs."""

import json
from unittest.mock import patch

from spatial_ui import Grid, Transition, __version__, at, html, render
from spatial_ui import templates, rendering
from spatial_ui.live import LiveConfig

from spatial_ui_fixture_inputs import FixtureInputError, FixtureInputs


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
    print(json.dumps({'version': __version__, 'markup': rendered.markup, 'css': rendered.css,
                      'events': list(rendered.events), 'calls': calls,
                      'live_configuration': [live.path, live.retry_limit], 'failures': failures}, sort_keys=True))


if __name__ == '__main__':
    main()
