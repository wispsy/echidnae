"""Replay the same rendering observations with explicit input modules."""

import json
import renderer_inputs
from renderer_inputs import FixtureInputError, FixtureInputs
from spatial_ui.layout import Grid, LayoutError, at
from spatial_ui.motion import Transition
from spatial_ui.rendering import render
from spatial_ui.templates import html


def observe():
    marker = '0123456789abcdef0123456789abcdef'
    token = 'A' * 32
    renderer_inputs.configure((marker,), (token,))
    calls = []

    def callback():
        calls.append('clicked')

    caption = 'tea & <milk>'
    motion = Transition(180, 'linear')
    fragment = html(t'<div layout={Grid(2, 2)}><button key="buy" place={at(0, 0, 1, 1)} '
                    t'on_click={callback} motion={motion} title={caption}>{caption}</button></div>')
    rendered = render(fragment)
    assert tuple(rendered.events) == (token,)
    assert rendered.events[token] is callback
    rendered.events[token]()
    renderer_inputs.require_exhausted()

    failures = []
    for markers, tokens in (((), (token,)), ((marker,), ())):
        renderer_inputs.configure(markers, tokens)
        try:
            render(html(t'<button on_click={callback}>Go</button>'))
        except FixtureInputError as error:
            failures.append(str(error))
        else:
            raise AssertionError('Expected a missing renderer input.')

    renderer_inputs.configure((marker,), ())
    try:
        render(html(t'<div layout={Grid(2, 2)}><span key="bad" place={at(2, 0, 1, 1)}>bad</span></div>'))
    except LayoutError as error:
        invalid_placement = [type(error).__name__, str(error)]
    else:
        raise AssertionError('Expected out-of-bounds placement.')
    return {'markup': rendered.markup, 'css': rendered.css, 'events': list(rendered.events),
            'calls': calls, 'failures': failures, 'invalid_placement': invalid_placement}


print(json.dumps(observe(), ensure_ascii=False, allow_nan=False, separators=(',', ':')))
