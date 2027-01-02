import test from 'node:test';
import assert from 'node:assert/strict';
import {ValueRuntime, valueLayout} from './values.mjs';
import {runSourceRequest} from './source-request.mjs';
import {compileSourceModules} from './source-modules.mjs';
import {ModuleSession} from './module-session.mjs';
import {Execution} from './functions.mjs';

const profile = {languageProfile: 'classes-source/1'};
const unit = source => ({name: 'app', source, imports: [], package: false, notice: 'Synthetic value-family notice'});
const run = (source, options = {}, memoryLimits) => runSourceRequest({modules: [unit(source)], compileOptions: profile, options, memoryLimits});
const closed = result => {
  for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(result.closed[key], 0, key);
};

test('set algebra and frozen hashes preserve membership across primitive subsets', () => {
  const values = new ValueRuntime({numeric: true});
  const make = (mask, frozen) => {
    const value = values.newSet(frozen);
    for (let i = 0; i < 4; i++) if (mask & (1 << i)) values.commitDictionary(value.storage, BigInt(i), null, values.pythonHash(BigInt(i)), -1);
    return value;
  };
  for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) {
    const left = make(a, true), right = make(b, false);
    for (const [name, mask] of [['bit-or', a | b], ['bit-and', a & b], ['bit-xor', a ^ b], ['subtract', a & ~b]]) {
      const result = values.binary(name, left, right);
      assert.equal(values.equal(result, make(mask, true)), true);
      assert.equal(values.pythonHash(result), values.pythonHash(make(mask, true)));
      assert.equal(result.frozen, true);
    }
    assert.equal(values.binary('less-equal', left, right), (a & b) === a);
    assert.equal(valueLayout(left).children[0], left.storage);
  }
});

test('set operations preserve aliases and avoid rebinding existing equal elements', async () => {
  const result = await run('a={1,2}; b=a; a|={2,3}; a&={2,3}; a^={3,4}; a-={4}\nprint(a is b,len(b),2 in b)\n' +
    'class K:\n def __hash__(self): return 1\n def __eq__(self,o): return True\nx=K(); y=K(); s={x}; s.add(y); print(next(iter(s)) is x,len(s.copy()))\n');
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, 'True 1 True\nTrue 1\n'); closed(result);
});

test('set acquisition and key callback exhaustion propagate instead of finishing construction', async () => {
  for (const source of [
    'class K:\n def __hash__(self): raise StopIteration("hash")\nset([K()])\n',
    'class K:\n def __hash__(self): return 1\n def __eq__(self,o): raise StopIteration("equal")\nset([K(),K()])\n',
    'class I:\n def __iter__(self): raise StopIteration("iter")\nset(I())\n'
  ]) {
    const result = await run(source); assert.equal(result.error.type, 'StopIteration'); closed(result);
  }
});

test('set copy constructors reuse cached key hashes without invoking user code', async () => {
  const result = await run('class K:\n def __hash__(self): print("hash"); return 1\ns={K()}; a=set(s); b=frozenset(s); c=set(b); d=s.copy()\nprint(len(a),len(b),len(c),len(d))\n');
  assert.equal(result.ok, true, JSON.stringify(result.error)); assert.equal(result.stdout, 'hash\n1 1 1 1\n'); closed(result);
});

test('set callbacks retain partial results through stepping, collection, cancellation and close', async () => {
  const sources = [
    'class K:\n def __hash__(self):\n  print("entered")\n  return 1\ns=set([K(),K()]); print(len(s))\n',
    'class K:\n def __hash__(self): return 1\n def __eq__(self,o):\n  print("entered")\n  return True\ns={K(),K()}; print(len(s))\n',
    'class I:\n def __iter__(self):\n  print("entered")\n  return iter([1,2])\ns={0,*I()}; print(len(s))\n'
  ];
  for (const source of sources) {
    const {registry} = await compileSourceModules([unit(source)], profile);
    try {
      for (const mode of ['finish', 'cancel', 'close']) {
        const session = new ModuleSession(registry); let output = '', cancel = false, reached = false;
        session.context.begin({shouldCancel: () => cancel}, text => { output += text; });
        const execution = Execution.modules(session.context);
        try {
          while (execution.state !== 'completed') {
            execution.advance(); session.memory.collect([], {cleanup: true});
            if (output.includes('entered\n') && !reached) {
              reached = true;
              if (mode === 'cancel') { cancel = true; assert.throws(() => execution.advance(), {code: 'CANCELLED'}); break; }
              if (mode === 'close') break;
            }
          }
          assert.equal(reached, true); if (mode === 'finish') assert.match(output, /[123]\n$/);
        } finally { execution.close(); execution.close(); session.context.finish(); session.close(); }
        closed({closed: session.stats()});
      }
    } finally { registry.close(); }
  }
});

test('set growth, work and allocation failures release every logical owner', async () => {
  for (const [source, options, limits, code] of [
    ['set(range(1025))\n', {maxSteps: 50000, maxWork: 20000000}, undefined, 'BUDGET'],
    ['set(range(100))\n', {maxWork: 500}, undefined, 'BUDGET'],
    ['set(range(100))\n', {maxWork: 20000000}, {maxBytes: 10000}, 'OOM']
  ]) {
    const result = await run(source, options, limits); assert.equal(result.error.code, code); closed(result);
  }
});

test('set algebra refusal and reentrant membership release callback owners', async () => {
  const algebra = await run('class K:\n def __hash__(self): print("hash"); return 1\na=K(); s={a}; print("ready"); s|set()\n');
  assert.equal(algebra.error.code, 'UNSUPPORTED'); assert.equal(algebra.stdout, 'hash\nready\n'); closed(algebra);
  const mutation = await run('class K:\n def __hash__(self): return 1\n def __eq__(self,o):\n  s.clear()\n  return True\ns={K()}; print(K() in s)\n');
  assert.equal(mutation.error, undefined);
  assert.equal(mutation.stdout, 'False\n');
  closed(mutation);
});

test('binary constants snapshot bytes, preserve scalar transport and reject malformed or mutable constants', () => {
  const values = new ValueRuntime({numeric: true}), bytes = [0, 97, 255];
  const immutable = values.decode({type: 'bytes', bytes}, {immutable: true}); bytes[0] = 9;
  assert.equal(values.index(immutable, 0n), 0n);
  assert.deepEqual(values.encode(immutable), {type: 'bytes', bytes: [0, 97, 255]});
  const mutable = values.decode({type: 'bytearray', bytes: [1, 2]});
  values.set(mutable, 1n, 255n); assert.equal(values.index(mutable, 1n), 255n);
  assert.equal(valueLayout(mutable).bytes, 66); assert.deepEqual(valueLayout(mutable).children, []);
  for (const record of [{type: 'bytes', bytes: [256]}, {type: 'bytes', bytes: [-1]}, {type: 'bytes', bytes: [1.5]},
    {type: 'bytes', bytes: [null]}, {type: 'bytes', bytes: [], extra: 0}, {type: 'bytearray', bytes: []}])
    assert.throws(() => values.decode(record, {immutable: true}), {name: 'TypeError'});
  assert.throws(() => new ValueRuntime().decode({type: 'bytes', bytes: []}), {name: 'TypeError'});
});

test('strict UTF-8 matches scalar encoding and rejects malformed input without replacement', () => {
  const values = new ValueRuntime({numeric: true});
  const points = [0, 127, 128, 2047, 2048, 0xd7ff, 0xe000, 0xffff, 0x10000, 0x10ffff, 0xfeff];
  for (let point = 0; point <= 0x10ffff; point += 251) if (point < 0xd800 || point > 0xdfff) points.push(point);
  const string = values.string(points), bytes = values.encodeText(string);
  assert.deepEqual(bytes.items, [...new TextEncoder().encode(String.fromCodePoint(...points))]);
  assert.equal(values.equal(values.decodeBinary(bytes), string), true);
  for (const invalid of [[128], [192, 175], [224, 128, 128], [237, 160, 128], [244, 144, 128, 128],
    [245, 128, 128, 128], [240, 159], [226, 40, 161], [255]])
    assert.throws(() => values.decodeBinary(values.binaryValue(invalid)), {name: 'UnicodeDecodeError'});
  for (const surrogate of [0xd800, 0xdbff, 0xdc00, 0xdfff])
    assert.throws(() => values.encodeText(values.string([surrogate])), {name: 'UnicodeEncodeError'});
});

test('binary growth limits are checked before repetition and count allocation', async () => {
  const values = new ValueRuntime({numeric: true});
  assert.throws(() => values.binaryCount(65537n), {code: 'BUDGET'});
  assert.throws(() => values.binary('multiply', values.binaryValue([1]), 65537n), {code: 'BUDGET'});
  assert.throws(() => values.binary('multiply', values.binaryValue([]), 10n ** 100n), {name: 'OverflowError'});
  assert.throws(() => values.binaryCount(-(10n ** 100n)), {name: 'OverflowError'});
  for (const [source, options, limits, code] of [
    ['bytes(range(256))\n', {maxWork: 500}, undefined, 'BUDGET'],
    ['bytes(65536)\n', {}, {maxBytes: 12000}, 'OOM'],
    ['a=bytearray(b"xy"); a*=40000\n', {}, undefined, 'BUDGET']
  ]) {
    const result = await run(source, options, limits); assert.equal(result.error.code, code); closed(result);
  }
});

test('binary type conversions retain operands across pause, collection, cancellation and close', async () => {
  for (const source of [
    'class I:\n def __index__(self): print("entered"); return 2\na=bytes([I()]); b=bytearray(b"abc"); b[I()]=I(); print(a[0],b[2])\n',
    'class B:\n @property\n def __bytes__(self):\n  print("entered")\n  return lambda: b"ok"\nprint(bytes(B())==b"ok")\n'
  ]) {
    const {registry} = await compileSourceModules([unit(source)], profile);
    try { for (const mode of ['finish', 'cancel', 'close']) {
      const session = new ModuleSession(registry); let output = '', cancel = false, reached = false;
      session.context.begin({shouldCancel: () => cancel}, text => { output += text; }); const execution = Execution.modules(session.context);
      try {
        while (execution.state !== 'completed') {
          execution.advance(); session.memory.collect([], {cleanup: true});
          if (output.includes('entered\n') && !reached) {
            reached = true;
            if (mode === 'cancel') { cancel = true; assert.throws(() => execution.advance(), {code: 'CANCELLED'}); break; }
            if (mode === 'close') break;
          }
        }
        assert.equal(reached, true); if (mode === 'finish') assert.match(output, /(2 2|True)\n$/);
      } finally { execution.close(); execution.close(); session.context.finish(); session.close(); }
      closed({closed: session.stats()});
    } } finally { registry.close(); }
  }
});

test('bytes user length hints refuse before hooks while bytearray ignores them', async () => {
  const source = 'class I:\n def __iter__(self): print("iter"); return iter([1])\n def __len__(self): print("hint"); return 1\n';
  const bytes = await run(source + 'bytes(I())\n');
  assert.equal(bytes.error.code, 'UNSUPPORTED'); assert.equal(bytes.stdout, ''); closed(bytes);
  const bytearray = await run(source + 'print(len(bytearray(I())))\n');
  assert.equal(bytearray.ok, true, JSON.stringify(bytearray.error)); assert.equal(bytearray.stdout, 'iter\n1\n'); closed(bytearray);
});

test('bytearray slices resize, snapshot aliases and write through live views', async () => {
  const result = await run('a=bytearray(b"abcd"); a[2:1]=b"xy"; a[:1]=a; del a[::-3]\n' +
    'v=memoryview(a); a[::2]=v[::2]; a[::-2]=(88, 89, 90, 87); print(bytes(v))\n' +
    'try: del a[0:0:2]\nexcept BufferError: print("exported")\n');
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, "b'WxZdYyX'\nexported\n"); closed(result);
});

test('bytearray extension stages owned iteration before mutation', async () => {
  const result = await run('a=bytearray(b"ab"); v=memoryview(a)\n' +
    'def source():\n print("started"); yield 88\n print("finished")\n' +
    'try: a.extend(source())\nexcept BufferError: print(bytes(v))\n' +
    'v.release(); a.extend(source()); print(a)\n' +
    'try: a.extend(iter((89, 256)))\nexcept ValueError: print(a)\n');
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, "started\nfinished\nb'ab'\nstarted\nfinished\nbytearray(b'abX')\nbytearray(b'abX')\n");
  closed(result);
});

test('bytearray slice replacement commits only after general iteration and bound replay', async () => {
  const result = await run('a=bytearray(b"abc")\n' +
    'class Key:\n def __index__(self): print("key"); return 1\n' +
    'def source():\n print("started"); yield 88; a.append(100); yield 89\n' +
    'a[Key():]=source(); print(a)\n' +
    'try: a[Key():]=iter((89, 256))\nexcept ValueError: print(a)\n');
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, "key\nstarted\nkey\nbytearray(b'aXY')\nkey\nbytearray(b'aXY')\n");
  closed(result);
});

test('logical views keep one buffer edge and slices match signed sequence selection', () => {
  const values = new ValueRuntime({numeric: true}), owner = values.binaryValue([0, 1, 2, 3, 4, 5, 6, 7], true), view = values.view(owner);
  assert.equal(valueLayout(view).bytes, 112); assert.deepEqual(valueLayout(view).children, [owner]);
  for (const start of [null, -100n, -3n, -1n, 0n, 3n, 100n])
    for (const stop of [null, -100n, -3n, -1n, 0n, 3n, 100n]) for (const step of [-4n, -1n, 1n, 3n]) {
      const sliced = values.slice(view, start, stop, step), expected = values.slice(owner, start, stop, step);
      assert.deepEqual(values.viewItems(sliced), expected.items);
      assert.equal(valueLayout(sliced).bytes, 112); assert.deepEqual(valueLayout(sliced).children, [owner]);
    }
  const child = values.slice(view, 1n, null, 2n); values.releaseView(view); values.set(child, 0n, 99n);
  assert.equal(values.index(owner, 1n), 99n); assert.deepEqual(valueLayout(view).children, []);
  assert.throws(() => values.unary('len', view), {name: 'ValueError'});
});

test('view owners, child aliases and cached hashes survive instruction-boundary collection', async () => {
  const source = 'b=bytearray(b"abcd"); a=memoryview(b); c=a[::-1]; del b\na.release(); c[0]=90; print(c.tobytes()==b"Zcba")\n' +
    'r=memoryview(b"hash"); h=hash(r); r.release(); print(hash(r)==h,r==r,r==b"hash")\n';
  const {registry} = await compileSourceModules([unit(source)], profile), session = new ModuleSession(registry); let output = '';
  session.context.begin({}, text => { output += text; }); const execution = Execution.modules(session.context);
  try {
    while (execution.state !== 'completed') { execution.advance(); session.memory.collect([], {cleanup: true}); }
    assert.equal(output, 'True\nTrue True False\n');
  } finally { execution.close(); session.context.finish(); session.close(); registry.close(); }
  closed({closed: session.stats()});
});

test('view writes preserve conversion operands through callback pause, cancellation and close', async () => {
  const source = 'b=bytearray(b"abc"); v=memoryview(b)[::-1]\nclass I:\n def __index__(self): print("entered"); return 0\nv[I()]=I(); print(b[2])\n';
  const {registry} = await compileSourceModules([unit(source)], profile);
  try { for (const mode of ['finish', 'cancel', 'close']) {
    const session = new ModuleSession(registry); let output = '', cancel = false, reached = false;
    session.context.begin({shouldCancel: () => cancel}, text => { output += text; }); const execution = Execution.modules(session.context);
    try {
      while (execution.state !== 'completed') {
        execution.advance(); session.memory.collect([], {cleanup: true});
        if (output.includes('entered\n') && !reached) {
          reached = true;
          if (mode === 'cancel') { cancel = true; assert.throws(() => execution.advance(), {code: 'CANCELLED'}); break; }
          if (mode === 'close') break;
        }
      }
      assert.equal(reached, true); if (mode === 'finish') assert.equal(output, 'entered\nentered\n0\n');
    } finally { execution.close(); execution.close(); session.context.finish(); session.close(); }
    closed({closed: session.stats()});
  } } finally { registry.close(); }
});

test('readonly view writes refuse before binding index callbacks and released views retain no data authority', async () => {
  const result = await run('class I:\n def __index__(self): print("bad"); return 0\nmemoryview(b"a")[I()]=I()\n');
  assert.equal(result.error.type, 'TypeError'); assert.equal(result.stdout, ''); closed(result);
  const released = await run('v=memoryview(b"a"); v.release()\nclass I:\n def __index__(self): print("bad"); return 0\nv[I()]\n');
  assert.equal(released.error.type, 'ValueError'); assert.equal(released.stdout, ''); closed(released);
});

test('view conversions enforce list, allocation and work bounds without retaining buffers', async () => {
  for (const [source, options, limits, code] of [
    ['memoryview(bytes(1025)).tolist()\n', {maxWork: 20000000}, undefined, 'BUDGET'],
    ['v=memoryview(bytes(5000)); v.tobytes()\n', {maxWork: 20000000}, {maxBytes: 11000}, 'OOM'],
    ['v=memoryview(bytes(1000)); v.tobytes()\n', {maxWork: 2000}, undefined, 'BUDGET']
  ]) {
    const result = await run(source, options, limits); assert.equal(result.error.code, code); closed(result);
  }
});

test('starred set displays evaluate the initial group before hashing its elements', async () => {
  const source = 'class K:\n def __init__(self,n): self.n=n\n def __hash__(self): print("hash",self.n); return self.n\n' +
    'def value(n): print("value",n); return K(n)\ns={value(1),value(2),*[value(3)],value(4),value(5)}\nprint(len(s))\n';
  const result = await run(source);
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, 'value 1\nvalue 2\nhash 1\nhash 2\nvalue 3\nhash 3\nvalue 4\nhash 4\nvalue 5\nhash 5\n5\n'); closed(result);
  const walrus = await run('s={n:=1,2,*[3]}; print(n,len(s))\n');
  assert.equal(walrus.ok, true, JSON.stringify(walrus.error)); assert.equal(walrus.stdout, '1 3\n'); closed(walrus);
});

test('named set difference keeps a detached receiver snapshot through callbacks', async () => {
  const source = 's={1,2}; f=frozenset(s)\n' +
    'def keys():\n s.add(3); yield 2\n print("entered"); yield 1\n' +
    'd=set.difference(s,keys()); print(sorted(s),sorted(d),f.difference() is f)\n';
  const {registry} = await compileSourceModules([unit(source)], profile);
  try {
    for (const mode of ['finish', 'cancel', 'close']) {
      const session = new ModuleSession(registry);
      let output = '', cancel = false, reached = false;
      session.context.begin({shouldCancel: () => cancel}, text => { output += text; });
      const execution = Execution.modules(session.context);
      try {
        while (execution.state !== 'completed') {
          execution.advance();
          session.memory.collect([], {cleanup: true});
          if (output.includes('entered\n') && !reached) {
            reached = true;
            if (mode === 'cancel') {
              cancel = true;
              assert.throws(() => execution.advance(), {code: 'CANCELLED'});
            }
            if (mode !== 'finish') break;
          }
        }
        assert.equal(reached, true);
        if (mode === 'finish') assert.equal(output, 'entered\n[1, 2, 3] [] False\n');
      } finally { execution.close(); session.context.finish(); session.close(); }
      closed({closed: session.stats()});
    }
  } finally { registry.close(); }
});

test('set difference update preserves partial removals and cleans up after errors', async () => {
  const result = await run('s={1,2,3}; alias=s\n' +
    'def keys():\n yield 2; raise ValueError("failed")\n' +
    'try: set.difference_update(s,[1],keys(),[3])\nexcept ValueError: print(s is alias,sorted(s))\n' +
    'try: s.difference_update(3)\nexcept TypeError as e: print(str(e))\n' +
    's.difference_update(s,[]); print(len(s))\n');
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, "True [3]\n'int' object is not iterable\n0\n");
  closed(result);
});

test('symmetric difference stages distinct operand keys before updating a receiver', async () => {
  const source = 'data={1,2}; alias=data\n' +
    'def keys():\n data.add(4); yield 2; yield 2\n print(sorted(data)); yield 3\n' +
    'print(data.symmetric_difference_update(keys()),data is alias,sorted(alias))\n' +
    'def broken():\n yield 1; raise ValueError("failed")\n' +
    'try: data.symmetric_difference_update(broken())\nexcept ValueError: print(sorted(data))\n' +
    'print(sorted(data.symmetric_difference([3,3,7])),sorted(data))\n';
  const result = await run(source);
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, '[1, 2, 4]\nNone True [1, 3, 4]\n[1, 3, 4]\n[1, 4, 7] [1, 3, 4]\n');
  closed(result);
});

test('staged symmetric difference survives collection and releases an interrupted operand', async () => {
  const source = 'data={1,2}\ndef keys():\n yield 2\n print("entered"); yield 3\n' +
    'print(sorted(data.symmetric_difference(keys())))\n';
  const {registry} = await compileSourceModules([unit(source)], profile);
  try {
    for (const cancel of [false, true]) {
      const session = new ModuleSession(registry);
      let output = '', cancelled = false;
      session.context.begin({shouldCancel: () => cancelled}, text => { output += text; });
      const execution = Execution.modules(session.context);
      try {
        while (execution.state !== 'completed') {
          execution.advance();
          session.memory.collect([], {cleanup: true});
          if (cancel && output === 'entered\n') {
            cancelled = true;
            assert.throws(() => execution.advance(), {code: 'CANCELLED'});
            break;
          }
        }
        assert.equal(output, cancel ? 'entered\n' : 'entered\n[1, 3]\n');
      } finally { execution.close(); session.context.finish(); session.close(); }
      closed({closed: session.stats()});
    }
  } finally { registry.close(); }
});

test('set.pop returns the stored key without hashing or equality and invalidates iterators', async () => {
  const result = await run('class K:\n def __hash__(self): print("hash"); return 1\n' +
    ' def __eq__(self,other): raise AssertionError("equality callback")\n' +
    'k=K(); s={k}; active=iter(s); print(set.pop(s) is k,len(s))\n' +
    'try: next(active)\nexcept RuntimeError as e: print(str(e))\n' +
    'try: s.pop()\nexcept KeyError as e: print(e.args[0])\n');
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, 'hash\nTrue 0\nSet changed size during iteration\npop from an empty set\n');
  closed(result);
});

test('binary hex groups the live bytes after index conversion and releases separator exports', async () => {
  const result = await run('data=bytearray(b"abc")\n' +
    'class Group:\n def __index__(self):\n  data.append(100); print("index"); return -2\n' +
    'class Separator(str):\n def __len__(self):\n  try: data.clear()\n  except BufferError: print("pinned")\n  return 1\n' +
    'print(data.hex(Separator("-"),Group()))\n' +
    'print(memoryview(data)[::-2].hex(sep=b"/"))\n' +
    'class Failed(str):\n def __len__(self): raise ValueError("separator failed")\n' +
    'try: data.hex(Failed("-"))\nexcept ValueError as e: print(str(e))\n' +
    'data.clear(); print(len(data))\n');
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, 'index\npinned\n6162-6364\n64/62\nseparator failed\n0\n');
  closed(result);
});

test('hex output checks the text limit before allocating grouped digits', async () => {
  const result = await run('bytearray(22000).hex(":")\n', {maxWork: 20000000});
  assert.equal(result.error.code, 'BUDGET');
  assert.equal(result.error.message, 'String length budget exceeded.');
  closed(result);
});

test('binary fromhex reads only the selected contiguous byte window and retains its subtype result', async () => {
  const result = await run('data=bytearray(b"! 00 aB 7F ?"); view=memoryview(data)[1:-1]\n' +
    'class Derived(bytearray):\n def __init__(self,value):\n  print(type(value).__name__); super().__init__(value)\n' +
    'parsed=Derived.fromhex(view); view.release(); data.clear()\n' +
    'print(type(parsed).__name__,parsed.hex(),len(data))\n' +
    'try: bytes.fromhex(memoryview(b"012345")[::2])\nexcept BufferError as e: print(str(e))\n');
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, 'bytes\nDerived 00ab7f 0\nmemoryview: underlying buffer is not C-contiguous\n');
  closed(result);
});

test('binary fromhex distinguishes odd digits and non-ASCII text from binary input', async () => {
  const result = await run('for text in ("a b","F", "!é", b"!\\xff"):\n' +
    ' try: print(bytes.fromhex(text))\n except ValueError as e: print(str(e))\n');
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, 'non-hexadecimal number found in fromhex() arg at position 1\n' +
    'fromhex() arg must contain an even number of hexadecimal digits\n' +
    'non-hexadecimal number found in fromhex() arg at position 1\n' +
    'non-hexadecimal number found in fromhex() arg at position 0\n');
  closed(result);
});

test('binary maketrans keeps the last duplicate mapping and returns a detached bytes table', async () => {
  const result = await run('source=bytearray(b"!aab?"); destinations=bytearray(b"xyz")\n' +
    'view=memoryview(source)[1:-1]; table=bytearray.maketrans(view,destinations)\n' +
    'view.release(); source.clear(); destinations.clear()\n' +
    'print(type(table).__name__,len(table),table[97],table[98],table[99])\n' +
    'try: bytes.maketrans(b"a",b"ab")\nexcept ValueError as e: print(str(e))\n');
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, 'bytes 256 121 122 99\nmaketrans arguments must have same length\n');
  closed(result);
});

test('binary translation deletes original bytes and preserves exact unchanged immutable receivers', async () => {
  const result = await run('table=bytes.maketrans(b"ab",b"ba"); fixed=b"abc"\n' +
    'print(fixed.translate(None) is fixed,fixed.translate(table,delete=b"b"))\n' +
    'owned=bytearray(fixed); view=memoryview(owned); result=owned.translate(table,view[1:2])\n' +
    'print(result,bytes(view),owned.translate(None) is owned)\n' +
    'view.release(); owned.clear(); print(result)\n');
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, "True b'bc'\nbytearray(b'bc') b'abc' False\nbytearray(b'bc')\n");
  closed(result);
});

test('binary join materializes sources before validation and releases mutable separator exports', async () => {
  const source = 'sep=bytearray(b".")\n' +
    'def parts():\n try: sep.append(33)\n except BufferError: print("pinned")\n' +
    ' sep[0]=45\n yield b"a"\n print("tail"); yield memoryview(b"!b")[1:]\n' +
    'print(sep.join(parts()),sep)\n' +
    'def broken():\n yield 2; print("consumed"); yield b"b"\n' +
    'try: sep.join(broken())\nexcept TypeError as e: print(str(e))\n' +
    'sep.clear(); print(len(sep))\n';
  const result = await run(source);
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, "pinned\ntail\nbytearray(b'a-b') bytearray(b'-')\nconsumed\n" +
    'sequence item 0: expected a bytes-like object, int found\n0\n');
  closed(result);
});

test('binary join enforces the combined length including separators', async () => {
  const result = await run('sep=bytes(20000); sep.join([bytes(12000)]*3)\n', {maxWork: 20000000});
  assert.equal(result.error.code, 'BUDGET');
  assert.equal(result.error.message, 'Binary length budget exceeded.');
  closed(result);
});

test('binary affix tests observe converted bounds and short-circuit candidate tuples', async () => {
  const source = 'data=bytearray(b"abc")\n' +
    'class Start:\n def __index__(self): data.append(100); print("start"); return -2\n' +
    'class Stop:\n def __index__(self): print("stop"); return 100\n' +
    'print(bytearray.startswith(data,(b"cd",None),Start(),Stop()))\n' +
    'print(data.endswith(memoryview(b"!cd?")[1:-1]),b"abc".startswith(b"",4))\n' +
    'try: data.endswith((None,b"d"))\nexcept TypeError as e: print(str(e))\n';
  const result = await run(source);
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, "start\nstop\nTrue\nTrue False\na bytes-like object is required, not 'NoneType'\n");
  closed(result);
});

test('binary affix removal consumes whole matches and preserves no-op bytes identity', async () => {
  const source = 'data=bytearray(b"abcabc"); view=memoryview(data)\n' +
    'prefix=memoryview(b"!ab?")[1:-1]\n' +
    'first=bytearray.removeprefix(data,prefix); second=data.removesuffix(view[-3:])\n' +
    'fixed=b"abc"; print(first,second,fixed.removesuffix(b"x") is fixed,fixed.removeprefix(b"") is fixed)\n' +
    'view.release(); data.clear(); print(first,second,len(data))\n';
  const result = await run(source);
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, "bytearray(b'cabc') bytearray(b'abc') True True\nbytearray(b'cabc') bytearray(b'abc') 0\n");
  closed(result);
});

test('binary trimming uses ASCII whitespace or the selected bytes and copies mutable results', async () => {
  const source = 'data=bytearray(b"xxabcxy"); buffer=memoryview(data)\n' +
    'chars=memoryview(b"!xy?")[1:-1]; print(data.strip(chars),data.lstrip(chars),data.rstrip(chars))\n' +
    'copy=data.strip(b""); buffer.release(); data.clear(); print(copy,len(data))\n' +
    'original=b"abc"; print(original.strip() is original,b"\\x1c abc ".strip().hex(),b"\\t abc \\r".strip())\n';
  const result = await run(source);
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, "bytearray(b'abc') bytearray(b'abcxy') bytearray(b'xxabc')\n" +
    "bytearray(b'xxabcxy') 0\nTrue 1c20616263 b'abc'\n");
  closed(result);
});

test('binary partition selects directional overlaps and preserves the proper separator identity', async () => {
  const source = 'fixed=b"aaaaa"; delim=memoryview(b"!aa?")[1:3]\n' +
    'left,sep,right=fixed.partition(delim); print(left,sep is delim,right)\n' +
    'left,sep,right=fixed.rpartition(delim); print(left,sep is delim,right)\n' +
    'value=bytearray(fixed); strided=memoryview(b"a?a?")[::2]\n' +
    'left,sep,right=value.rpartition(strided); print(left,sep,right)\n' +
    'value.clear(); print(left,sep,right)\n';
  const result = await run(source);
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, "b'' True b'aaa'\nb'aaa' True b''\n" +
    "bytearray(b'aaa') bytearray(b'aa') bytearray(b'')\nbytearray(b'aaa') bytearray(b'aa') bytearray(b'')\n");
  closed(result);
});

test('binary split consumes directional non-overlapping separators and preserves the unsplit side', async () => {
  const result = await run('print(b"aaaaa".split(b"aa"),b"aaaaa".rsplit(b"aa"))\n' +
    'data=bytearray(b"  a b  "); v=memoryview(data)\n' +
    'class Limit:\n def __index__(self): data[2]=88; return 1\n' +
    'print(data.rsplit(maxsplit=Limit()),bytes(v)); v.release()\n' +
    'fixed=b"abc"; print(fixed.split(b"x")[0] is fixed, fixed.rsplit(None,0)[0] is fixed)\n');
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.stdout, "[b'', b'', b'a'] [b'a', b'', b'']\n" +
    "[bytearray(b'  X'), bytearray(b'b')] b'  X b  '\nTrue False\n");
  closed(result);
});

test('binary padding rejects oversized output before allocation', async () => {
  const result = await run('data = bytearray(b"abc"); live = memoryview(data)\n' +
    'data.center(1000000000)\n');
  assert.equal(result.ok, false);
  assert.equal(result.error.message, 'Binary length budget exceeded.');
  closed(result);
});

test('binary line methods bound expanded bytes and the number of split lines', async () => {
  for (const [source, message] of [
    ['bytearray(b"\\t").expandtabs(2147483647)\n', 'Binary length budget exceeded.'],
    ['(b"\\n" * 1025).splitlines()\n', 'Container length budget exceeded.'],
  ]) {
    const result = await run(source);
    assert.equal(result.ok, false);
    assert.equal(result.error.message, message);
    closed(result);
  }
});

test('binary replacement bounds output growth and tears down borrowed operands', async () => {
  const result = await run('old = bytearray(b"a"); new = memoryview(b"x" * 256)\n' +
    '(b"a" * 512).replace(old, new, 512)\n');
  assert.equal(result.ok, false);
  assert.equal(result.error.message, 'Binary length budget exceeded.');
  closed(result);
});

test('binary encoding error policies preserve the UTF-8 output limit', async () => {
  const result = await run('("\\u2600" * 23000).encode("utf8", errors="replace")\n');
  assert.equal(result.ok, false);
  assert.equal(result.error.message, 'Binary length budget exceeded.');
  closed(result);
});

test('codec escape policies bound expansion on both sides of the text boundary', async () => {
  for (const [source, message] of [
    ['("\\u2600" * 12000).encode("ascii", "backslashreplace")\n', 'Binary length budget exceeded.'],
    ['(b"\\xff" * 17000).decode("ascii", "backslashreplace")\n', 'String length budget exceeded.'],
  ]) {
    const result = await run(source);
    assert.equal(result.error.code, 'BUDGET');
    assert.equal(result.error.message, message);
    closed(result);
  }
});

test('text padding and tab expansion enforce the shared string length limit', async () => {
  for (const source of ['"x".center(1000000000)\n', '"\\t".expandtabs(2147483647)\n']) {
    const result = await run(source);
    assert.equal(result.ok, false);
    assert.equal(result.error.message, 'String length budget exceeded.');
    closed(result);
  }
});

test('Unicode case mappings bound multi-code-point expansion', async () => {
  const result = await run('("\\ufb03" * 23000).casefold()\n');
  assert.equal(result.ok, false);
  assert.equal(result.error.message, 'String length budget exceeded.');
  closed(result);
});

test('string translation checks expansion before allocating an oversized result', async () => {
  const result = await run('("a" * 512).translate({97:"b" * 256})\n');
  assert.equal(result.ok, false);
  assert.equal(result.error.message, 'String length budget exceeded.');
  closed(result);
});
