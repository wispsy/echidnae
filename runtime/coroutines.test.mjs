import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {compileSource} from './source-compiler.mjs';
import {ModuleSession} from './module-session.mjs';
import {compileSourceModules} from './source-modules.mjs';
import {verifyFunctions} from './function-bytecode.mjs';
import {runExecutionRequest} from './execution_checks.mjs';

const languageProfile = 'classes-source/1';

test('verified coroutine metadata cannot mark a class, module, or generator', () => {
  for (const source of ['pass', 'class Body: pass', 'def generator(): yield 1']) {
    const program = structuredClone(compileSource(source, {languageProfile}).program);
    program.functions.at(-1).coroutine = true;
    assert.throws(() => verifyFunctions(program), {name: 'BytecodeError'});
  }
  const program = compileSource('async def coroutine(): pass', {languageProfile}).program;
  assert.equal(verifyFunctions(program).code.functions[1].coroutine, true);
});

test('async for bytecode requires a coroutine owner', () => {
  for (const [body, owner] of [
    ['async for item in items:\n        pass', 'consume'],
    ['return [item async for item in items]', '<listcomp>'],
  ]) {
    const source = 'async def consume(items):\n    ' + body + '\n';
    const program = structuredClone(compileSource(source, {languageProfile}).program);
    delete program.functions.find(fn => fn.name === owner).coroutine;
    assert.throws(() => verifyFunctions(program), {message: 'Async for requires coroutine bytecode.'});
  }
});

test('async generator expressions retain a core-profile source boundary', () => {
  for (const source of ['(item async for item in items)', '([item async for item in items] for items in batches)']) {
    assert.throws(() => compileSource(source, {languageProfile: 'core-source/1'}), {code: 'UNSUPPORTED'});
  }
});

test('coroutine allocation and execution use the owning arena and work budget', async () => {
  const source = `
async def leaf(value):
    print('entered')
    while True:
        value.append(value)

job = leaf([])
print('created')
job.send(None)
`;
  const {registry} = await compileSourceModules([
    {name: 'app', package: false, imports: [], notice: 'Coroutine resource fixture', source},
  ], {languageProfile});
  try {
    for (const [code, options, memoryLimits] of [
      ['OOM', {}, {maxObjects: 20}],
      ['BUDGET', {maxWork: 200}, {}],
      ['CANCELLED', {}, {}],
    ]) {
      const session = new ModuleSession(registry, {memoryLimits});
      let output = '';
      try {
        assert.throws(() => session.run({
          ...options, shouldCancel: () => code === 'CANCELLED' && output.includes('entered'),
        }, chunk => { output += chunk; }), {code});
        if (code === 'OOM') assert.equal(output, '');
        if (code === 'CANCELLED') assert.equal(output, 'created\nentered\n');
      } finally {
        session.close();
        for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(session.stats()[key], 0, key);
      }
    }
  } finally {
    registry.close();
  }
});

const corpus = JSON.parse(readFileSync(new URL('../tests/fixtures/interpreter/coroutines.json', import.meta.url)));
test('a detached async generator step retains a cyclic value through a parked await', async () => {
  const source = `
class Pause:
    def __await__(self):
        print('running')
        yield 'paused'

async def source(value):
    await Pause()
    yield value

def step():
    value = []
    value.append(value)
    return anext(source(value))

pending = step()
print(next(pending))
try: next(pending)
except StopIteration as result:
    print(result.value[0] is result.value)
`;
  for (const cancelAfter of [undefined, 'running\n']) {
    const result = await runExecutionRequest({
      modules: [{name: 'app', package: false, imports: [], source, notice: 'Native async generator owner fixture'}],
      compileOptions: {languageProfile}, parked: true, cancelAfter,
    });
    assert.equal(result.stdout, cancelAfter ?? 'running\npaused\nTrue\n');
    assert.equal(result.error?.code, cancelAfter ? 'CANCELLED' : undefined);
    assert.ok(result.boundaries > 1);
    for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(result.closed[key], 0, key);
  }
});

test('parked comprehension cancellation releases its partial result and active await', async () => {
  const fixture = corpus.cases.find(item => item.id === 'async-comprehension-await-suspended-close');
  const source = fixture.source.replace("return (yield 'pause')", "print('comprehension await active')\n            return (yield 'pause')");
  const output = 'item 1\nitem 2\ncomprehension await active\n';
  const result = await runExecutionRequest({
    modules: [{name: 'app', package: false, imports: [], source, notice: 'Awaited comprehension cancellation fixture'}],
    compileOptions: {languageProfile}, parked: true, cancelAfter: output,
  });
  assert.equal(result.stdout, output);
  assert.equal(result.error?.code, 'CANCELLED');
  assert.ok(result.boundaries > 1);
  for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(result.closed[key], 0, key);
});

test('cancelling a reflected comprehension after resumption drops its parked roots', async () => {
  const fixture = corpus.cases.find(item => item.id === 'async-coroutine-frame-parked-comprehension-locals');
  const source = fixture.source.replace("return (yield 'parked')",
    "result = yield 'parked'; print('resumed await'); return result");
  const stopped = "fresh 40 False\nparked\nparked True True 2 3 6 False\nresumed await\n";
  const result = await runExecutionRequest({
    modules: [{name: 'app', package: false, imports: [], source, notice: 'Reflected coroutine cancellation fixture'}],
    compileOptions: {languageProfile}, parked: true, collectAtPark: true, cancelAfter: stopped,
  });
  assert.equal(result.stdout, stopped);
  assert.equal(result.error?.code, 'CANCELLED');
  assert.ok(result.boundaries > 1);
  for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(result.closed[key], 0, key);
});

test('parked async for cancellation releases the iterator and pending next coroutine', async () => {
  const fixture = corpus.cases.find(item => item.id === 'async-for-suspended-next-close');
  const source = fixture.source.replace("return (yield 'paused')", "print('waiting for next')\n            return (yield 'paused')");
  const result = await runExecutionRequest({
    modules: [{name: 'app', package: false, imports: [], source, notice: 'Async iteration cancellation fixture'}],
    compileOptions: {languageProfile}, parked: true, cancelAfter: 'waiting for next\n',
  });
  assert.equal(result.stdout, 'waiting for next\n');
  assert.equal(result.error?.code, 'CANCELLED');
  assert.ok(result.boundaries > 1);
  for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(result.closed[key], 0, key);
});

test('parked anext retains an otherwise detached cyclic fallback', async () => {
  const source = `
class Empty:
    async def __anext__(self):
        print('waiting')
        raise StopAsyncIteration

def pending():
    fallback = []
    fallback.append(fallback)
    return anext(Empty(), fallback)

async def read():
    return await pending()

try:
    read().send(None)
except StopIteration as done:
    print(done.value[0] is done.value)
`;
  const modules = [{name: 'app', package: false, imports: [], source, notice: 'Async default ownership fixture'}];
  for (const cancel of [false, true]) {
    const result = await runExecutionRequest({
      modules, compileOptions: {languageProfile}, parked: true, collectAtPark: true,
      ...(cancel ? {cancelAfter: 'waiting\n'} : {}),
    });
    assert.equal(result.stdout, cancel ? 'waiting\n' : 'waiting\nTrue\n');
    assert.equal(result.error?.code, cancel ? 'CANCELLED' : undefined);
    for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(result.closed[key], 0, key);
  }
});

test('parked anext reacquisition retains an otherwise detached fallback on the second call', async () => {
  const source = `
class Step:
    def __next__(self):
        return 'first'
    def send(self, value):
        raise StopAsyncIteration

class Awaitable:
    def __init__(self):
        self.calls = 0
    def __await__(self):
        self.calls += 1
        if self.calls == 2:
            print('waiting again')
        return Step()

class Stream:
    def __anext__(self):
        return Awaitable()

def pending():
    fallback = []
    fallback.append(fallback)
    return anext(Stream(), fallback)

async def read():
    return await pending()

coroutine = read()
print(coroutine.send(None))
try:
    coroutine.send('resume')
except StopIteration as done:
    print(done.value[0] is done.value)
`;
  const modules = [{name: 'app', package: false, imports: [], source, notice: 'Async iterator reacquisition fixture'}];
  for (const cancel of [false, true]) {
    const result = await runExecutionRequest({
      modules, compileOptions: {languageProfile}, parked: true, collectAtPark: true,
      ...(cancel ? {cancelAfter: 'first\nwaiting again\n'} : {}),
    });
    assert.equal(result.stdout, cancel ? 'first\nwaiting again\n' : 'first\nwaiting again\nTrue\n');
    assert.equal(result.error?.code, cancel ? 'CANCELLED' : undefined);
    for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(result.closed[key], 0, key);
  }
});

test('direct anext send retains a detached fallback until StopIteration owns it', async () => {
  const source = `
class Stream:
    async def __anext__(self):
        print('driving')
        raise StopAsyncIteration

def pending():
    fallback = []
    fallback.append(fallback)
    return anext(Stream(), fallback)

try:
    pending().send(None)
except StopIteration as done:
    print(done.args[0] is done.value, done.value[0] is done.value)
`;
  const modules = [{name: 'app', package: false, imports: [], source, notice: 'Direct async wrapper lifetime fixture'}];
  for (const cancel of [false, true]) {
    const result = await runExecutionRequest({
      modules, compileOptions: {languageProfile}, parked: true, collectAtPark: true,
      ...(cancel ? {cancelAfter: 'driving\n'} : {}),
    });
    assert.equal(result.stdout, cancel ? 'driving\n' : 'driving\nTrue True\n');
    assert.equal(result.error?.code, cancel ? 'CANCELLED' : undefined);
    for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(result.closed[key], 0, key);
  }
});

test('async-for await-hook failure preserves its cause and releases on parked cancellation', async () => {
  const fixture = corpus.cases.find(item => item.id === 'async-for-await-hook-cause-unhandled');
  const modules = [{name: 'app', package: false, imports: [], source: fixture.source, notice: 'Async iterator diagnostic fixture'}];
  for (const cancel of [false, true]) {
    const result = await runExecutionRequest({
      modules, compileOptions: {languageProfile}, parked: true, collectAtPark: true,
      ...(cancel ? {cancelAfter: 'await hook\n'} : {}),
    });
    assert.equal(result.stdout, 'await hook\n');
    if (cancel) assert.equal(result.error?.code, 'CANCELLED');
    else {
      assert.equal(result.error?.type, 'TypeError');
      assert.deepEqual(result.error.predecessor, {kind: 'cause', type: 'ValueError', message: 'hook acquisition'});
    }
    for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(result.closed[key], 0, key);
  }
});

test('delegated coroutine class normalization retains a detached coroutine across cancellation', async () => {
  const fixture = corpus.cases.find(item => item.id === 'async-builtins-coroutine-throw-native');
  const modules = [{name: 'app', package: false, imports: [], source: fixture.source, notice: 'Coroutine class throw lifetime fixture'}];
  const result = await runExecutionRequest({
    modules, compileOptions: {languageProfile}, parked: true, collectAtPark: true, cancelAfter: 'paused\nnormalize\n',
  });
  assert.equal(result.stdout, 'paused\nnormalize\n');
  assert.equal(result.error?.code, 'CANCELLED');
  for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(result.closed[key], 0, key);
});

for (const fixture of corpus.cases) {
  test('coroutine reference across parked execution: ' + fixture.id, async () => {
    const modules = [{name: 'app', package: false, imports: fixture.imports ?? [], source: fixture.source},
      ...(fixture.modules ?? [])].map(module => ({...module, notice: 'Coroutine qualification fixture'}));
    for (const quantum of [1, 1000]) {
      const result = await runExecutionRequest({modules, compileOptions: {languageProfile}, quantum, collectAtPark: true});
      if (corpus.implemented_stages.includes(fixture.stage)) {
        assert.equal(result.error?.type, fixture.error_type, JSON.stringify(result.error));
        assert.equal(result.stdout, fixture.stdout);
      } else {
        assert.equal(result.error?.code, 'UNSUPPORTED', JSON.stringify(result));
      }
      for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(result.closed[key], 0, key);
    }
  });
}
