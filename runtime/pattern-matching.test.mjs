import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSource} from './source-compiler.mjs';
import {compileSourceModules} from './source-modules.mjs';
import {ModuleSession} from './module-session.mjs';
import {Execution} from './functions.mjs';
import {verifyFunctions} from './function-bytecode.mjs';
import {runSourceRequest} from './source-request.mjs';

const profile = {languageProfile: 'classes-source/1'};

test('match is a soft keyword and source admission is explicit', () => {
  assert.doesNotThrow(() => compileSource('match=7\ncase=match\n'));
  assert.throws(() => compileSource('match 7:\n case _: pass\n'), {code: 'UNSUPPORTED'});
  assert.throws(() => compileSource('match 7:\n case _ as _: pass\n', profile), {code: 'SYNTAX'});
});

test('sequence extraction verifies its width, star index and extraction mode', () => {
  const source = 'match item:\n case [head, *rest]: pass\n';
  for (const [index, value] of [[1, 129], [2, 2], [3, 'unknown']]) {
    const code = structuredClone(compileSource(source, profile).program);
    const sequence = code.functions[0].blocks.flatMap(block => block.instructions)
      .find(([op]) => op === 'match-sequence');
    sequence[index] = value;
    assert.throws(() => verifyFunctions(code), /Invalid sequence pattern operands/);
  }
});

test('mapping and class extraction reject invalid bytecode operands', () => {
  for (const [source, opcode, index, value, message] of [
    ['match item:\n case {"key": value}: pass\n', 'match-mapping-shape', 1, 129, /mapping pattern key count/],
    ['match item:\n case int(value): pass\n', 'match-class', 1, 129, /class pattern operand count/],
    ['match item:\n case int(field=value): pass\n', 'match-class', 2, ['field', 'field'], /unique identifier array/],
  ]) {
    const code = structuredClone(compileSource(source, profile).program);
    code.functions[0].blocks.flatMap(block => block.instructions).find(([op]) => op === opcode)[index] = value;
    assert.throws(() => verifyFunctions(code), message);
  }
});

async function parkedMatch(source, paused, finished) {
  const {registry} = await compileSourceModules([
    {name: 'app', package: false, imports: [], source, notice: 'Synthetic match fixture'},
  ], profile);
  try {
    for (const mode of ['finish', 'cancel', 'close']) {
      const session = new ModuleSession(registry);
      let output = '', cancelled = false;
      session.context.begin({shouldCancel: () => cancelled}, text => { output += text; });
      const execution = Execution.modules(session.context);
      try {
        while (execution.state !== 'completed') {
          execution.advance();
          if (execution.state === 'paused') execution.park();
          session.memory.collect([], {cleanup: true});
          if (output === paused) {
            if (mode === 'cancel') {
              cancelled = true;
              assert.throws(() => execution.advance(), {code: 'CANCELLED'});
              break;
            }
            if (mode === 'close') break;
          }
        }
        assert.equal(output, mode === 'finish' ? finished : paused);
      } finally {
        execution.close();
        execution.close();
        session.context.finish();
        session.close();
      }
      for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(session.stats()[key], 0, key);
    }
  } finally { registry.close(); }
}

test('owned subject and bindings survive collection during a guard and release on interruption', async () => {
  await parkedMatch(`
class Decision:
    def __init__(self, value): self.value = value
    def __bool__(self):
        print("guard")
        return self.value[0] == 7
def make():
    value = [7]
    value.append(value)
    return value
match make():
    case captured if Decision(captured):
        print(captured[1] is captured)
`, 'guard\n', 'guard\nTrue\n');
});

test('nested mapping and class extraction retain partial results through a parked descriptor', async () => {
  await parkedMatch(`
class Record:
    __match_args__ = ("first", "second")
    @property
    def first(self):
        value = [self]
        return value
    @property
    def second(self):
        print("descriptor")
        return self
match {"item": Record(), "extra": 7}:
    case {"item": Record(first, second), **rest}:
        print(first[0] is second, rest["extra"])
`, 'descriptor\n', 'descriptor\nTrue 7\n');
});

test('proxy rest reinsertion retains temporary keys and values when parked and releases them on interruption', async () => {
  await parkedMatch(`
calls = 0
armed = False
class Key:
    def __hash__(self):
        global calls
        if armed:
            calls += 1
            if calls == 2: print("reinsert")
        return 7
def make_view():
    global armed
    shared = []
    shared.append(shared)
    view = {"take": shared, Key(): [shared]}.keys().mapping
    armed = True
    return view
match make_view():
    case {"take": captured, **rest}:
        key = next(iter(rest))
        print(captured is rest[key][0], captured is captured[0], len(rest))
`, 'reinsert\n', 'reinsert\nTrue True 1\n');
});

test('native proxy rest has room for the full dictionary container limit', async () => {
  const source = `
backing = {}
for index in range(1024):
    backing[index] = index
match backing.keys().mapping:
    case {0: first, **rest}:
        print(first, type(rest) is dict, len(rest), next(iter(rest)), rest[1023], len(backing))
`;
  const result = await runSourceRequest({
    modules: [{name: 'app', package: false, imports: [], source, notice: 'Synthetic match fixture'}],
    compileOptions: profile,
    options: {maxSteps: 100000, maxWork: 100000000},
  });
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, '0 True 1023 1 1023 1024\n');
  for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(result.closed[key], 0, key);
});

test('frame-local pattern rest retains its frame and partial copy through a parked key hash', async () => {
  await parkedMatch(`
class Key:
    armed = False
    announced = False
    def __hash__(self):
        if self.armed and not self.announced:
            self.announced = True
            print("frame hash")
        return 23
def record(shared):
    marker = shared
    yield marker
def make_proxy():
    shared = []
    shared.append(shared)
    g = record(shared)
    next(g)
    proxy = g.gi_frame.f_locals
    key = Key()
    proxy[key] = [shared]
    key.armed = True
    return proxy
match make_proxy():
    case {"marker": marker, **rest}:
        key = list(rest)[1]
        print(rest["shared"] is marker, rest[key][0] is marker[0])
`, 'frame hash\n', 'frame hash\nTrue True\n');
});

test('dictionary subtype rest retains the key list and partial result through a parked item lookup', async () => {
  await parkedMatch(`
class Subject(dict):
    def __iter__(self):
        return dict.__iter__(self)
    def keys(self):
        return ["main", "before", "after"]
    def __getitem__(self, key):
        if key == "after":
            print("rest item")
        return dict.__getitem__(self, key)
def make_subject():
    shared = []
    shared.append(shared)
    return Subject({"main": shared, "before": [shared], "after": shared})
match make_subject():
    case {"main": captured, **rest}:
        print(list(rest), rest["before"][0] is captured, rest["after"][0] is captured)
`, 'rest item\n', "rest item\n['before', 'after'] True True\n");
});

test('duplicate-key representation retains the callback receiver and releases it on interruption', async () => {
  await parkedMatch(`
class Key:
    def __init__(self):
        self.cycle = [self]
    def __hash__(self):
        return 23
    def __repr__(self):
        print("duplicate repr")
        return "live key" if self.cycle[0] is self else "lost"
class Dotted:
    key = Key()
value = "unbound"
try:
    match {Dotted.key: [7], "extra": [8]}:
        case {Dotted.key: value, Dotted.key: second}:
            print("unexpected")
except ValueError as error:
    print(str(error), value)
`, 'duplicate repr\n', 'duplicate repr\nmapping pattern checks duplicate key (live key) unbound\n');
});

test('nested mapping proxies retain their backing and captures while an item callback is parked', async () => {
  await parkedMatch(`
class Report:
    def __init__(self, data):
        self.data = data
    def __len__(self):
        return len(self.data)
    def __getitem__(self, name):
        if name == "tail":
            print("proxy item")
        return self.data[name]
    def get(self, name, default):
        return self.data.get(name, default)
    def keys(self):
        return ["main", "tail"]
Proxy = type(dict.__dict__)
def make():
    shared = []
    shared.append(shared)
    return Proxy(Proxy(Report({"main": shared, "tail": [shared]})))
match make():
    case {"main": first, **rest}:
        print(rest["tail"][0] is first, first[0] is first)
`, 'proxy item\n', 'proxy item\nTrue True\n');
});

test('starred sequence patterns retain earlier values during a parked iterator callback', async () => {
  await parkedMatch(`
class Rows(list):
    def __len__(self):
        return 2
    def __iter__(self):
        shared = []
        shared.append(shared)
        yield shared
        print("sequence pull")
        yield [shared]
match Rows():
    case [first, *middle, last]:
        print(len(middle), first is last[0], first is first[0])
`, 'sequence pull\n', 'sequence pull\n0 True True\n');
});

test('a starred pattern releases its partial result when owned iteration exceeds the budget', async () => {
  const source = `
class Rows(list):
    def __iter__(self):
        print("entered")
        while True:
            yield 7
match Rows():
    case [*parts]:
        print("unexpected", parts)
`;
  const result = await runSourceRequest({
    modules: [{name: 'app', package: false, imports: [], source, notice: 'Synthetic match fixture'}],
    compileOptions: profile,
    options: {maxSteps: 500},
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'BUDGET');
  assert.equal(result.stdout, 'entered\n');
  for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(result.closed[key], 0, key);
});

test('class patterns retain the subject through a parked metaclass metadata getter', async () => {
  await parkedMatch(`
class Meta(type):
    @property
    def __match_args__(self):
        print("match metadata")
        return ("value", None)
class Subject(metaclass=Meta):
    def __init__(self):
        self.value = [self]
def make():
    return Subject()
match make():
    case Subject(value) as subject:
        print(value[0] is subject)
`, 'match metadata\n', 'match metadata\nTrue\n');
});
