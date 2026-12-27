import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runSourceRequest} from './source-request.mjs';
import {compileSourceModules} from './source-modules.mjs';
import {ModuleSession} from './module-session.mjs';
import {Execution} from './functions.mjs';

const corpus = JSON.parse(readFileSync(new URL('../tests/fixtures/interpreter/practical-containers.json', import.meta.url)));
const unit = source => ({name: 'app', source, imports: [], package: false, notice: 'Synthetic practical container fixture'});
const closed = stats => { for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(stats[key], 0, key); };

test('large string trimming charges the shared work budget and tears down on interruption', async () => {
  const source = 'line=" "*16384+"field"\nprint("ready")\nwhile True: line.strip()\n';
  const result = await runSourceRequest({modules: [unit(source)], options: {maxWork: 200000}});
  assert.equal(result.stdout, 'ready\n');
  assert.equal(result.error?.type, 'ExecutionLimitError', JSON.stringify(result.error));
  closed(result.closed);
});
for (const item of corpus.cases.filter(item => corpus.implemented_stages.includes(item.stage))) {
  for (const languageProfile of item.profiles ?? [corpus.profile]) test(languageProfile + ': ' + item.id, async () => {
    const modules = [{...unit(item.source), imports: item.imports ?? []},
      ...(item.modules ?? []).map(module => ({...module, notice: 'Synthetic practical container helper'}))];
    const result = await runSourceRequest({modules, compileOptions: {languageProfile},
      options: {maxSteps: 50000, maxWork: 20000000}});
    assert.equal(result.stdout, item.stdout, JSON.stringify(result.error));
    assert.equal(result.error?.type, item.error_type, JSON.stringify(result.error));
    assert.ok(result.closed); closed(result.closed);
  });
}

test('detached list mutation methods retain cyclic receivers through parked collection', async () => {
  const source = 'a=[7]\na.append(a)\nr=a.reverse\nc=a.copy\nd=a.clear\ndel a\nprint("ready")\nr()\nb=c()\nprint(b[0][0] is b[0],b[1])\nd()\nprint(len(b[0]),b[1])\n';
  const {registry} = await compileSourceModules([unit(source)], {languageProfile: corpus.profile});
  try {
    const session = new ModuleSession(registry); let output = '';
    session.context.begin({}, text => { output += text; });
    const execution = Execution.modules(session.context);
    try {
      while (execution.state !== 'completed') {
        execution.advance();
        if (execution.state === 'paused') execution.park();
        session.memory.collect([], {cleanup: true});
      }
      assert.equal(output, 'ready\nTrue 7\n0 7\n');
    } finally { execution.close(); execution.close(); session.context.finish(); session.close(); }
    closed(session.stats());
  } finally { registry.close(); }
});

test('list copies share ordinary work and allocation limits', async () => {
  for (const [options, memoryLimits, expected] of [
    [{maxWork: 12000}, undefined, 'ExecutionLimitError'],
    [{maxWork: 20000000}, {maxBytes: 24000}, 'MemoryError'],
  ]) {
    const result = await runSourceRequest({modules: [unit('a=[7]*32\nheld=[]\nprint("ready")\nwhile True: held.append(a.copy())\n')],
      compileOptions: {languageProfile: corpus.profile}, options, memoryLimits});
    assert.equal(result.stdout, 'ready\n'); assert.equal(result.error?.type, expected, JSON.stringify(result.error)); closed(result.closed);
  }
});

async function callbackLifetime(source, expected) {
  const {registry} = await compileSourceModules([unit(source)], {languageProfile: corpus.profile});
  try { for (const mode of ['finish', 'cancel', 'close']) {
    const session = new ModuleSession(registry); let output = '', cancel = false, reached = false;
    session.context.begin({maxWork: 20000000, shouldCancel: () => cancel}, text => { output += text; });
    const execution = Execution.modules(session.context);
    try {
      while (execution.state !== 'completed') {
        execution.advance(); if (execution.state === 'paused') execution.park();
        session.memory.collect([], {cleanup: true});
        if (!reached && output === 'entered\n' && execution.state === 'parked') {
          reached = true;
          if (mode === 'cancel') { cancel = true; assert.throws(() => execution.advance(), {code: 'CANCELLED'}); break; }
          if (mode === 'close') break;
        }
      }
      assert.ok(reached); if (mode === 'finish') assert.equal(output, expected);
    } finally { execution.close(); execution.close(); session.context.finish(); session.close(); }
    closed(session.stats());
  } } finally { registry.close(); }
}

test('list.remove retains a detached receiver and truth result across collection', async () => {
  const source = `
class Truth:
 def __init__(self, owner): self.owner=owner
 def __bool__(self):
  print("entered")
  print(self.owner[0].owner is self.owner)
  return True
class Item:
 def __init__(self, owner): self.owner=owner
 def __eq__(self, other): return Truth(self.owner)
def make():
 result=[]
 result.append(Item(result))
 return result.remove
print(make()(7))
`;
  await callbackLifetime(source, 'entered\nTrue\nNone\n');
});

test('view comparison retains detached dictionary owners and owned truth across collection', async () => {
  const source = `
class Truth:
 def __init__(self, owner): self.owner=owner
 def __bool__(self):
  print("entered")
  print(self.owner[1].owner is self.owner)
  return True
class Item:
 def __init__(self, owner): self.owner=owner
 def __eq__(self, other): return Truth(self.owner)
class Items(dict): pass
def make(extra):
 mapping=Items()
 mapping[1]=Item(mapping)
 if extra: mapping[2]=extra
 return mapping.items()
print(make(0)<make(1))
`;
  await callbackLifetime(source, 'entered\nTrue\nTrue\n');
});

test('view algebra roots partial sets and callback values through parking and teardown', async () => {
  const source = `
class Key:
 def __init__(self): self.link=self
 def __hash__(self):
  print("entered")
  print(self.link is self)
  return 9
def source():
 yield 3
 yield Key()
print(len({1:7}.keys() | source()))
`;
  await callbackLifetime(source, 'entered\nTrue\n3\n');
});

test('item symmetric difference roots private storage through owned truth and teardown', async () => {
  const source = `
class Truth:
 def __bool__(self):
  print("entered")
  return True
class Value:
 def __eq__(self, other): return Truth()
 def __hash__(self): raise AssertionError("common item was hashed")
def items(key):
 return {1:Value(),key:key}.items()
print(sorted(items(2) ^ items(3)))
`;
  await callbackLifetime(source, 'entered\n[(2, 2), (3, 3)]\n');
});

test('view isdisjoint retains a detached dictionary and generator across collection', async () => {
  const source = `
class Items(dict): pass
def make():
 result=Items()
 result[7]=result
 return result.keys().isdisjoint
def feed():
 yield 6
 print("entered")
 yield 7
 raise AssertionError("read past the overlap")
print(make()(feed()))
`;
  await callbackLifetime(source, 'entered\nFalse\n');
});

test('view isdisjoint streams beyond the container limit within the shared work budget', async () => {
  const source = 'keys={-1:7}.keys()\nprint(keys.isdisjoint(range(4096)))\n';
  const result = await runSourceRequest({modules: [unit(source)], options: {maxWork: 20000000}});
  assert.equal(result.stdout, 'True\n', JSON.stringify(result.error));
  assert.equal(result.ok, true);
  closed(result.closed);

  const bounded = await runSourceRequest({modules: [unit(source)], options: {maxWork: 100000}});
  assert.equal(bounded.error?.type, 'ExecutionLimitError', JSON.stringify(bounded.error));
  closed(bounded.closed);
});

test('large exact keys views bulk-copy sparse keys within a separate work budget', async () => {
  const source = `
mapping={True: 1}
for key in range(2, 258): mapping[key]=key
del mapping[2]
def copy_keys():
 result=mapping.keys() | []
 result.clear()
 print(len(result), len(mapping))
def copy_size():
 print(len(mapping.keys() | []))
`;
  const {registry} = await compileSourceModules([unit(source)], {languageProfile: corpus.profile});
  const session = new ModuleSession(registry);
  try {
    session.run({maxWork: 20000000});
    let output = '';
    for (const name of ['copy_size', 'copy_keys']) {
      const event = session.enqueue(session.register(name), [], {}, text => { output += text; });
      while (session.pending) session.pump();
      await event.result;
    }
    assert.equal(output, '256\n0 256\n');
  } finally { session.close(); registry.close(); }
  closed(session.stats());
});

test('large native keys-view pairs use the default work budget for comparisons and algebra', async () => {
  const source = `
a={True: 1}
b={1: 1}
for key in range(2, 256): a[key]=key
for key in range(128, 383): b[key]=key
a["left"]=0
b["right"]=0
left=a.keys()
right=b.keys()
def compare():
 print(left == right, left <= right, left.isdisjoint(right))
def unite(): print(len(left | right))
def intersect(): print(len(left & right))
def subtract(): print(len(left - right))
def symmetric(): print(len(left ^ right))
def mutate():
 b["latest"]=0
 print(len(left | right), right >= b.keys())
`;
  const {registry} = await compileSourceModules([unit(source)], {languageProfile: corpus.profile});
  const session = new ModuleSession(registry);
  try {
    session.run({maxWork: 30000000});
    let output = '';
    for (const name of ['compare', 'unite', 'intersect', 'subtract', 'symmetric', 'mutate']) {
      const event = session.enqueue(session.register(name), [], {}, text => { output += text; });
      while (session.pending) session.pump();
      await event.result;
    }
    assert.equal(output, 'False False False\n384\n129\n127\n255\n385 True\n');
  } finally { session.close(); registry.close(); }
  closed(session.stats());
});

test('native items-view algebra releases scratch space on cancellation and at the container limit', async () => {
  const source = `
a=dict.fromkeys(range(512), 1)
b=dict.fromkeys(range(512, 1024), 2)
def capacity(): return len(a.items() | b.items())
def overflow():
 b[1024]=2
 return len(a.items() | b.items())
`;
  const {registry} = await compileSourceModules([unit(source)], {languageProfile: corpus.profile});
  const session = new ModuleSession(registry);
  try {
    session.run({maxWork: 100000000});
    const capacity = session.register('capacity');
    const baseline = session.stats().external;
    const cancelled = session.enqueue(capacity, [], {shouldCancel: () => session.stats().external > baseline + 1});
    while (session.pending) session.pump(3);
    await assert.rejects(cancelled.result, {code: 'CANCELLED'});
    assert.equal(session.stats().external, baseline);
    const accepted = session.enqueue(capacity);
    while (session.pending) {
      session.pump(3);
      session.memory.collect([], {cleanup: true});
    }
    assert.deepEqual(await accepted.result, {type: 'int', value: '1024'});
    const overflow = session.enqueue(session.register('overflow'));
    while (session.pending) session.pump(3);
    await assert.rejects(overflow.result, {code: 'BUDGET', message: 'Container length budget exceeded.'});
    assert.equal(session.stats().external, baseline + 1);
  } finally { session.close(); registry.close(); }
  closed(session.stats());
});

test('dictionary missing-key descriptors retain an unnamed owner through parking and teardown', async () => {
  const source = `
class Hook:
 def __get__(self, receiver, owner):
  print("entered")
  return lambda key: key == "lookup" and receiver.saved[0] is receiver.saved
class Dictionary(dict):
 __missing__=Hook()
def make():
 value=Dictionary()
 value.saved=[]
 value.saved.append(value.saved)
 return value
print(make()["lookup"])
`;
  await callbackLifetime(source, 'entered\nTrue\n');
});

test('sparse dict.copy owns the original and partial copy across an equality callback', async () => {
  const source = `
armed=False
class Key:
 def __hash__(self): return 7
 def __eq__(self, other):
  if armed: print("entered")
  return self is other
def make():
 global armed
 result={Key():[1], Key():[2], 3:3, 4:4, 5:5, 6:6}
 for key in (3,4,5,6): del result[key]
 armed=True
 return result
print(list(make().copy().values()))
`;
  await callbackLifetime(source, 'entered\n[[1], [2]]\n');
});

test('dictionary update owns the partial dictionary across parked pair iteration', async () => {
  const source = `
def pair():
 print("entered")
 yield "second"
 yield [8]
def rows():
 yield ("first",[7])
 yield pair()
result={}
result.update(rows(),last=9)
print(list(result.items()))
`;
  await callbackLifetime(source, "entered\n[('first', [7]), ('second', [8]), ('last', 9)]\n");
});

test('dictionary construction owns the in-progress result and pending keywords during callbacks', async () => {
  const source = `
def rows():
 yield ("first",[7])
 print("entered")
 yield ("second",[8])
print(dict(rows(),tail=[9]))
`;
  await callbackLifetime(source, "entered\n{'first': [7], 'second': [8], 'tail': [9]}\n");
});

test('dictionary fromkeys retains an unnamed subtype, iterator and shared value across suspension', async () => {
  const source = `
class D(dict):
 def __setitem__(self,key,value):
  if key=="second": print("entered")
  super().__setitem__(key,value)
def keys():
 yield "first"
 yield "second"
result=D.fromkeys(keys(), [7])
print(type(result) is D, list(result), result["first"] is result["second"])
`;
  await callbackLifetime(source, "entered\nTrue ['first', 'second'] True\n");
});

test('detached subtype view proxies own the backing graph during delegated callbacks', async () => {
  const source = `
class D(dict):
 def get(self,key,default):
  print("entered")
  return self.saved if key=="found" else default
def make():
 owner=D()
 owner.saved=[7]
 owner.saved.append(owner)
 return dict.values(owner).mapping.get
get=make()
items=get("found")
print(items[0], items[1].saved is items)
`;
  await callbackLifetime(source, "entered\n7 True\n");
});

test('search bounds and replacement counts own their operands through parked callbacks', async () => {
  const setup = 'class I:\n def __index__(self):\n  print("entered")\n  return 1\n';
  await callbackLifetime(setup + 'def text(): return "😀ab"+str(7)\nprint(text().find("ab",I(),3))\n', 'entered\n1\n');
  await callbackLifetime(setup + 'def text(): return "😀ab"+str(7)\nprint(text().replace("a","z"+str(8),count=I()))\n', 'entered\n😀z8b7\n');
});

test('text matching stays bounded on repetitive input and replacement respects the string limit', async () => {
  const source = 's="a"*32768+"b"\nprint(s.find("a"*4096+"b"))\ns.replace("a","abc")\n';
  const result = await runSourceRequest({modules: [unit(source)], options: {maxWork: 1000000}});
  assert.equal(result.stdout, '28672\n');
  assert.equal(result.error?.code, 'BUDGET', JSON.stringify(result.error));
  assert.match(result.error.message, /String length budget/);
  closed(result.closed);
});

test('join owns already collected text while the iterator is parked, cancelled or closed', async () => {
  const source = 'def words():\n yield "first"+str(7)\n print("entered")\n yield "last"\nprint((":"+str(8)).join(words()))\n';
  await callbackLifetime(source, 'entered\nfirst7:8last\n');
});

test('split and join obey the shared container and string quotas', async () => {
  for (const [source, message] of [
    ['line="x,"*1023+"last"\nprint(len(line.split(",")))\n(line+",x").split(",")\n', /Container length budget/],
    ['part="x"*32768\nprint(len("".join([part,part])))\n"x".join([part,part])\n', /String length budget/],
  ]) {
    const result = await runSourceRequest({modules: [unit(source)], options: {maxWork: 2000000}});
    assert.match(result.stdout, /^(1024|65536)\n$/);
    assert.equal(result.error?.code, 'BUDGET', JSON.stringify(result.error));
    assert.match(result.error.message, message);
    closed(result.closed);
  }
});

for (const [name, tail, expected] of [
  ['insert', 'a.insert(I(),a)\nprint(a[0] is a)\n', 'entered\nTrue\n'],
  ['pop', 'b=a.pop(I())\ndel a\nb.append(7)\nprint(b[0])\n', 'entered\n7\n'],
]) test('owned list ' + name + ' index callback survives parking, cancellation and close', async () => {
  await callbackLifetime('a=[[]]\nclass I:\n def __index__(self):\n  print("entered")\n  return 0\n' + tail, expected);
});

for (const marker of ['equal', 'truth']) test('sequence scan owns ' + marker + ' callback state through park/cancel/close', async () => {
  const source = 'class T:\n def __bool__(self):\n  ' + (marker === 'truth' ? 'print("entered")\n  ' : '') + 'return True\n' +
    'class A:\n def __eq__(self,other):\n  ' + (marker === 'equal' ? 'print("entered")\n  ' : '') + 'a.clear()\n  return T()\na=[A()]\nprint(a.count(7),len(a))\n';
  await callbackLifetime(source, 'entered\n1 0\n');
});

test('sequence index owns the search value and bounds during conversion callbacks', async () => {
  await callbackLifetime('key=[]\na=[key]\nclass I:\n def __index__(self):\n  print("entered")\n  return 0\nprint(a.index(key,I()))\n', 'entered\n0\n');
});

test('extension retains its iterator and partial results during park/cancel/close', async () => {
  await callbackLifetime('class A:\n def __iter__(self): return self\n def __next__(self):\n  self.n+=1\n  if self.n>1: raise StopIteration\n  print("entered")\n  return [7]\ni=A()\ni.n=0\na=[]\na.extend(i)\nprint(a[0][0])\n', 'entered\n7\n');
});

test('extension validates acquisition before calling length hints', async () => {
  for (const slot of ['__len__', '__length_hint__']) {
    const source = 'class A:\n @property\n def __iter__(self):\n  print("bad iter")\n  return str\n def ' + slot + '(self):\n  print("bad hint")\n  return 1\n[].extend(A())\n';
    const result = await runSourceRequest({modules: [unit(source)], compileOptions: {languageProfile: corpus.profile}});
    assert.equal(result.error?.type, 'TypeError'); assert.equal(result.stdout, 'bad iter\n'); closed(result.closed);
  }
});

test('extension enforces the shared item quota and tears down partial results', async () => {
  const result = await runSourceRequest({modules: [unit('a=[7]*1023\nprint("ready")\na.extend([8,9])\n')],
    compileOptions: {languageProfile: corpus.profile}, options: {maxWork: 20000000}});
  assert.equal(result.stdout, 'ready\n'); assert.equal(result.error?.code, 'BUDGET'); closed(result.closed);
});

for (const name of ['get', 'setdefault', 'pop']) test('dictionary ' + name + ' owns keys/defaults during parked hash callbacks', async () => {
  const source = 'class K:\n def __hash__(self):\n  print("entered")\n  return 7\nk=K()\nf=[]\nd=' + (name === 'pop' ? '{1:7}' : '{}') + '\nr=d.' + name + '(k,f)\nprint(r is f)\n';
  await callbackLifetime(source, 'entered\nTrue\n');
});

test('dictionary removal owns the detached result during parked equality/truth callbacks', async () => {
  await callbackLifetime('class T:\n def __bool__(self):\n  print("entered")\n  return True\nclass K:\n def __hash__(self): return 7\n def __eq__(self,other): return T()\na=K()\nb=K()\nd={a:[]}\nv=d.pop(b)\ndel d\nv.append(7)\nprint(v[0])\n', 'entered\n7\n');
});

test('live values membership owns its view and equality result through park/cancel/close', async () => {
  await callbackLifetime('class T:\n def __bool__(self):\n  print("entered")\n  return True\nclass A:\n def __eq__(self,other): return T()\nd={1:A()}\nv=d.values()\ndel d\nprint(7 in v)\n', 'entered\nTrue\n');
});

test('dictionary subtype views retain the complete original owner graph', async () => {
  const source = 'class D(dict): pass\nd=D()\nd.saved=[7]\nv=d.keys()\ndel d\n';
  const {registry} = await compileSourceModules([unit(source)], {languageProfile: corpus.profile});
  const session = new ModuleSession(registry);
  try {
    session.run(); session.memory.collect([], {cleanup: true});
    const view = session.context.module(registry.entry).environment.cells.get('v').value;
    assert.equal(view.owner.type.name, 'D');
    assert.ok(session.memory.identityHash(view.owner) > 0);
  } finally { session.close(); registry.close(); }
  closed(session.stats());
});

for (const expression of ['iter(d.keys())', 'reversed(d.items())', 'type(d.values()).__iter__(d.values())',
  'type(d.keys()).__reversed__(d.keys())']) test('subtype view iterators retain owners until exhaustion: ' + expression, async () => {
  const source = 'class D(dict): pass\nd=D()\nd.saved=[7]\nd[1]=9\ni=' + expression + '\nprint("made")\ndel d\nprint("detached")\nnext(i)\ntry: next(i)\nexcept StopIteration: print("empty")\n';
  const {registry} = await compileSourceModules([unit(source)], {languageProfile: corpus.profile});
  const session = new ModuleSession(registry); let output = '', owner, saved, checked = false;
  session.context.begin({}, text => { output += text; });
  const execution = Execution.modules(session.context);
  try {
    while (execution.state !== 'completed') {
      execution.advance(); if (execution.state === 'paused') execution.park();
      if (!owner && output === 'made\n') {
        owner = session.context.module(registry.entry).environment.cells.get('d').value;
        saved = owner.attributes.get('saved');
      }
      session.memory.collect([], {cleanup: true});
      if (!checked && output === 'made\ndetached\n') {
        assert.ok(session.memory.identityHash(owner) > 0);
        assert.ok(session.memory.identityHash(saved) > 0); checked = true;
      }
    }
    assert.ok(checked); assert.equal(output, 'made\ndetached\nempty\n');
    session.memory.collect([], {cleanup: true});
    assert.throws(() => session.memory.identityHash(owner), TypeError);
    assert.throws(() => session.memory.identityHash(saved), TypeError);
  } finally { execution.close(); execution.close(); session.context.finish(); session.close(); registry.close(); }
  closed(session.stats());
});
