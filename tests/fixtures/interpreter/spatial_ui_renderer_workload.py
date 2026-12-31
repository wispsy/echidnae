"""Pinned renderer workload shared by the original and reduced CPython runs."""

import json
from contextlib import redirect_stdout
from io import StringIO
from unittest.mock import patch

from spatial_ui import templates, rendering
from spatial_ui.layout import Grid, LayoutError, at, center_in, right_of
from spatial_ui.motion import Transition
from spatial_ui.rendering import render
from spatial_ui.templates import html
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


def layout_case(index):
    grid = Grid(8, 5)
    if index == 0:
        layout = grid.resolve({
            'child': right_of('anchor', width=2, height=1, gap=1),
            'anchor': at(1, 0, 2, 1),
            'center': center_in(width=2, height=1),
        })
        for name, rect in layout.rects.items():
            print(name, rect.x, rect.y, rect.width, rect.height)
        print(layout.columns, layout.rows)
        return
    if index == 6:
        overlapping = Grid(2, 2, allow_overlap=True).resolve(
            {'first': at(0, 0, 1, 1), 'second': at(0, 0, 1, 1)})
        print(tuple(overlapping.rects), overlapping.rects['second'].x)
        return
    if index == 1:
        placements = {'first': right_of('missing', width=1, height=1)}
    elif index == 2:
        placements = {'first': right_of('second', width=1, height=1),
                      'second': right_of('first', width=1, height=1)}
    elif index == 3:
        placements = {'first': right_of('first', width=1, height=1)}
    elif index == 4:
        placements = {'first': at(0, 0, 2, 2), 'second': at(1, 0, 2, 2)}
    else:
        placements = {'first': at(7, 0, 2, 1)}
    try:
        grid.resolve(placements)
    except LayoutError as error:
        print(type(error).__name__, str(error))
    else:
        raise AssertionError('Invalid layout resolved.')


def layout_observations():
    for index in range(7):
        layout_case(index)


def renderer_observations():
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

    with patch.object(templates, 'uuid', FixtureInputs((marker,), ())):
        try:
            render(html(t'<div layout={Grid(2, 2)}><span key="bad" place={at(2, 0, 1, 1)}>bad</span></div>'))
        except LayoutError as error:
            invalid_placement = [type(error).__name__, str(error)]
        else:
            raise AssertionError('Expected out-of-bounds placement.')
    return {'markup': rendered.markup, 'css': rendered.css, 'events': list(rendered.events),
            'calls': calls, 'failures': failures, 'invalid_placement': invalid_placement}



def asgi_lifespan_observations():
    """Drive the real package entry without opening a server or a connection."""
    import asyncio
    from hashlib import sha256
    from spatial_ui import ASGIApp, App

    def factory():
        raise AssertionError('A lifespan event must not create a user session.')

    async def observe():
        app = ASGIApp(App(factory), origin='https://example.test')

        def closed():
            return (app._executor is None and app._loop is None and app._pid is None
                    and not app._tickets and not app._app._sessions)

        async def run(events):
            received = iter(events)
            messages = []
            assets = {}
            owner_states = []

            async def receive():
                return {'type': next(received)}

            async def send(message):
                messages.append(message)
                owner_states.append(app._executor is not None)
                if message['type'] == 'lifespan.startup.complete':
                    assets.update({'static/' + name: {'sha256': sha256(data).hexdigest(), 'size_bytes': len(data)}
                                   for name, data in sorted(app._assets.items())})

            error = None
            try:
                await app({'type': 'lifespan'}, receive, send)
            except RuntimeError as failure:
                error = str(failure)
            if not closed():
                raise AssertionError('The lifespan retained its process, loop, worker, ticket or sessions.')
            return {'messages': messages, 'owner_states': owner_states, 'assets': assets,
                    'error': error, 'closed': True}

        normal = ('lifespan.startup', 'lifespan.shutdown')
        return {
            'success': await run(normal),
            'wrong_first_event': await run(('lifespan.shutdown',)),
            'wrong_second_event': await run(('lifespan.startup', 'lifespan.startup')),
            'restart': await run(normal),
        }

    return asyncio.run(observe())


def main():
    from spatial_ui import __version__

    observations = renderer_observations()
    live = LiveConfig('/records')
    try:
        LiveConfig('/records', retry_limit=9)
    except ValueError as error:
        observations['failures'].append(str(error))
    else:
        raise AssertionError('Expected invalid live configuration to fail.')
    with redirect_stdout(constructors := StringIO()):
        constructor_observations()
    with redirect_stdout(layout := StringIO()):
        layout_observations()
    observations.update(constructors=constructors.getvalue(), layout=layout.getvalue(), version=__version__,
                        live_configuration=[live.path, live.retry_limit], asgi_lifespan=asgi_lifespan_observations())
    print(json.dumps(observations, sort_keys=True))


if __name__ == '__main__':
    main()
