"""Explicit test authorities for the pinned Spatial UI lifespan."""

from pathlib import Path

_ROOT = Path(__file__).resolve().parents[1]
_NOTICE = 'Synthetic in-process ASGI lifespan fixture.'


def unit(name, source='', package=False, imports=(), notice=_NOTICE):
    return {'name': name, 'source': source, 'package': package, 'imports': list(imports), 'notice': notice}


def lifespan_modules(resource_loader):
    """Supply lifecycle-only authorities, including a deterministic worker."""
    return [
        unit('importlib', package=True),
        unit('importlib.metadata', (_ROOT / 'runtime/library/importlib/metadata.py').read_text(encoding='utf-8')),
        resource_loader,
        unit('inspect'),
        unit('uuid'),
        unit('threading'),
        unit('copy', "def deepcopy(value): raise RuntimeError('Copy unavailable in lifespan fixture')\n"),
        unit('hmac'),
        unit('ipaddress'),
        unit('os', 'def getpid(): return 1\n'),
        unit('secrets', "def token_hex(size):\n    assert size == 8\n    return '0123456789abcdef'\n"),
        unit('time', 'def monotonic(): return 0\n'),
        unit('hashlib'),
        unit('http', package=True),
        unit('http.client'),
        unit('http.cookies', 'class CookieError(ValueError): pass\nclass SimpleCookie: pass\n'),
        unit('http.server', """class BaseHTTPRequestHandler:
    def __init__(self, *args, **kwargs):
        raise RuntimeError('HTTP is outside the lifespan fixture')

class HTTPServer(BaseHTTPRequestHandler):
    pass
"""),
        unit('socketserver', "class TCPServer:\n    def __init__(self, *args, **kwargs):\n        raise RuntimeError('Sockets are outside the lifespan fixture')\n"),
        unit('concurrent', package=True),
        unit('concurrent.futures', """
class Future:
    def __init__(self, callback):
        self.callback = callback
    def result(self):
        return self.callback()

class ThreadPoolExecutor:
    def __init__(self, *, max_workers, thread_name_prefix):
        assert max_workers == 1
        assert thread_name_prefix == 'spatial-ui'
        self.closed = False
        self.used = False
    def submit(self, callback):
        assert not self.closed and not self.used
        self.used = True
        return Future(callback)
    def shutdown(self, *, wait, cancel_futures):
        assert not self.closed and wait and cancel_futures
        self.closed = True
"""),
        unit('asyncio', """
class CancelledError(BaseException):
    pass

_loop = object()

def get_running_loop():
    return _loop

class Event:
    def __init__(self):
        self.set_flag = False
    def set(self):
        self.set_flag = True
    async def wait(self):
        assert self.set_flag
        return True

class Task:
    def __init__(self, coroutine):
        self.coroutine = coroutine
        self.finished = False
        self.value = None
    def done(self):
        return self.finished
    def result(self):
        assert self.finished
        return self.value

def create_task(coroutine):
    return Task(coroutine)

async def shield(task):
    assert not task.finished
    try:
        task.value = await task.coroutine
    finally:
        task.finished = True
    return task.value

async def wrap_future(future):
    return future.result()
"""),
    ]


def lifespan_source(expected_assets):
    return f"""
import json
from importlib.resources import files
from spatial_ui import ASGIApp, App, __version__


def reject_session():
    raise RuntimeError('A lifespan event must not open user sessions.')


def closed(app):
    return (app._executor is None and app._loop is None and app._pid is None
            and not app._tickets and not app._app._sessions)


async def drive(app, inputs):
    events = iter(inputs)
    messages = []
    owners = []
    assets = {{}}
    error = None

    async def receive():
        return {{'type': next(events)}}

    async def send(message):
        messages.append(message)
        owners.append(app._executor is not None)
        if message['type'] == 'lifespan.startup.complete':
            expected = {expected_assets!r}
            assert set(app._assets) == {{'runtime.js', 'live.js'}}
            for name in app._assets:
                assert app._assets[name] == files('spatial_ui').joinpath('static', name).read_bytes()
                key = 'static/' + name
                assert len(app._assets[name]) == expected[key]['size_bytes']
                assets[key] = expected[key]

    try:
        await app({{'type': 'lifespan'}}, receive, send)
    except RuntimeError as failure:
        error = str(failure)
    assert closed(app)
    return {{'messages': messages, 'owner_states': owners, 'assets': assets, 'error': error, 'closed': True}}


async def observe():
    app = ASGIApp(App(reject_session), origin='https://example.test')
    normal = ('lifespan.startup', 'lifespan.shutdown')
    return {{
        'success': await drive(app, normal),
        'wrong_first_event': await drive(app, ('lifespan.shutdown',)),
        'wrong_second_event': await drive(app, ('lifespan.startup', 'lifespan.startup')),
        'restart': await drive(app, normal),
    }}


assert __version__ == '0.2.1'
coro = observe()
try:
    coro.send(None)
except StopIteration as complete:
    print(json.dumps(complete.args[0], ensure_ascii=False, allow_nan=False, separators=(',', ':')))
else:
    coro.close()
    raise AssertionError('The deterministic lifespan worker left unfinished work.')
"""
