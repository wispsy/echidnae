import test from 'node:test';
import assert from 'node:assert/strict';
import {runSourceRequest} from './source-request.mjs';
import {compileSourceModules} from './source-modules.mjs';
import {ModuleSession} from './module-session.mjs';
import {Execution} from './functions.mjs';
import {ValueRuntime} from './values.mjs';
import {reprReal} from './numeric.mjs';

const unit = source => ({name: 'app', source, imports: [], package: false, notice: 'Synthetic formatting notice'});
const profile = {languageProfile: 'classes-source/1'};
const run = (source, options = {}, memoryLimits = undefined) => runSourceRequest({modules: [unit(source)], compileOptions: profile, options, memoryLimits});
const closed = result => { for (const key of ['bytes','objects','roots','frames','external']) assert.equal(result.closed[key], 0); };

test('float display preserves shortest digits, Python thresholds and signed special values', async () => {
  for (const [value, expected] of [[-0, '-0.0'], [1e-5, '1e-05'], [1e-4, '0.0001'],
    [1e15, '1000000000000000.0'], [1e16, '1e+16'], [1e23, '1e+23'],
    [Number.MIN_VALUE, '5e-324'], [Number.MAX_VALUE, '1.7976931348623157e+308'],
    [Infinity, 'inf'], [-Infinity, '-inf'], [NaN, 'nan']]) assert.equal(reprReal(value), expected);
  for (const languageProfile of ['core-source/1', 'classes-source/1']) {
    const result = await runSourceRequest({modules: [unit('print(1.5,-0.0,repr(1e-5),str(1e16))\n')], compileOptions: {languageProfile}});
    assert.equal(result.stdout, '1.5 -0.0 1e-05 1e+16\n'); assert.equal(result.error, undefined); closed(result);
  }
  let polls = 0;
  assert.throws(() => reprReal(1.7976931348623157e308, () => { if (++polls > 2) throw Error('cancelled'); }), /cancelled/);
});

test('recursive containers use owned repr callbacks and preserve aliases', async () => {
  const result = await run('class A:\n def __repr__(self): return "item"\nx=[A(),1.5]\nx.append(x)\nprint(x,(x,),{"x":x})\n');
  assert.equal(result.error, undefined, JSON.stringify(result.error));
  assert.equal(result.stdout, "[item, 1.5, [...]] ([item, 1.5, [...]],) {'x': [item, 1.5, [...]]}\n"); closed(result);
  const reentrant = await run('x=[]\nclass A:\n def __repr__(self): return repr(x)\nx.append(A())\nprint(x)\n');
  assert.equal(reentrant.stdout, '[[...]]\n'); closed(reentrant);
});

test('container repr releases recursion guards after callback errors', async () => {
  const result = await run('class A:\n def __repr__(self): raise ValueError("failed")\nx=[A()]\ntry: repr(x)\nexcept ValueError: pass\nx.clear()\nx.append(7)\nprint(x)\n');
  assert.equal(result.error, undefined, JSON.stringify(result.error)); assert.equal(result.stdout, '[7]\n'); closed(result);
});

test('container representation limits charge output and release failed allocation', async () => {
  const source = 'x=["a"*40000,"b"*40000]\nprint("prefix",x)\n';
  const limited = await run(source, {maxWork: 20000000});
  assert.equal(limited.error.code, 'BUDGET'); assert.equal(limited.stdout, 'prefix '); closed(limited);
  const oom = await run('x=["a"*3000]*8\nprint(x)\n', {maxWork: 20000000}, {maxBytes: 48000});
  assert.equal(oom.error.code, 'OOM'); closed(oom);
});

test('parked container repr owns captured dictionary values and closes suspended callbacks', async () => {
  const source = 'class A:\n def __repr__(self):\n  print("entered")\n  held=[1,2]\n  return "key"\nx={A():[1.5]}\nprint("prefix",x)\n';
  const {registry} = await compileSourceModules([unit(source)], profile);
  try {
    for (const mode of ['finish','close','cancel']) {
      const session = new ModuleSession(registry); let cancelled = false, output = '', pauses = 0;
      session.context.begin({maxWork: 20000000, shouldCancel: () => cancelled}, text => { output += text; });
      const execution = Execution.modules(session.context);
      try {
        while (execution.state !== 'completed') {
          const snapshot = execution.advance();
          if (execution.state === 'paused') { session.memory.collect([], {cleanup: true}); pauses++; }
          if (snapshot.frames.some(f => f.completion === 'format-result') && output === 'prefix entered\n' && mode !== 'finish') {
            if (mode === 'cancel') { cancelled = true; assert.throws(() => execution.advance(), {code: 'CANCELLED'}); }
            break;
          }
        }
        assert.ok(pauses > 10); assert.equal(output, mode === 'finish' ? 'prefix entered\n{key: [1.5]}\n' : 'prefix entered\n');
      } finally { execution.close(); session.context.finish(); session.close(); }
      closed({closed: session.stats()});
    }
  } finally { registry.close(); }
});

test('primitive repr stays in the core profile and expanded strings obey the value limit', async () => {
  const result = await runSourceRequest({modules: [unit('s="A😀"\nprint(repr(s),str(s) is s,len(str()),repr(-9007199254740993))\n')]});
  assert.equal(result.error, undefined, JSON.stringify(result.error));
  assert.equal(result.stdout, "'A😀' True 0 -9007199254740993\n"); closed(result);
  const values = new ValueRuntime();
  assert.throws(() => values.repr(values.string(Array(20000).fill(0))), {code: 'BUDGET'});
  assert.equal(values.text(values.repr(values.float(1.5))), '1.5');
});

test('callback and invalid-result errors retain their caller and Python source frames', async () => {
  const failed = await run('class A:\n def __str__(self):\n  return 1//0\nprint("start",A())\n');
  assert.equal(failed.error.type, 'ZeroDivisionError'); assert.equal(failed.stdout, 'start ');
  assert.deepEqual(failed.error.traceback.map(f => [f.function,f.location.span[0]]), [['<module>',4],['__str__',3]]); closed(failed);
  const invalid = await run('class A:\n def __repr__(self): return 7\nrepr(A())\n');
  assert.equal(invalid.error.type, 'TypeError');
  assert.deepEqual(invalid.error.traceback.map(f => [f.function,f.location.span[0]]), [['<module>',3]]); closed(invalid);
});

test('repr optional lookup is distinct from str binding and callback-body AttributeError', async () => {
  for (const slot of ['__repr__','__str__']) {
    const body = await run('class A:\n def '+slot+'(self): raise AttributeError("body")\n'+(slot==='__repr__'?'repr':'str')+'(A())\n');
    assert.equal(body.error.type, 'AttributeError'); assert.equal(body.error.message, 'body'); closed(body);
  }
  const fallback = await run('class A:\n @property\n def __repr__(self): raise AttributeError("binding")\nx=A()\nprint(repr(x)=="<A object at "+hex(id(x))+">")\n');
  assert.equal(fallback.error, undefined); assert.equal(fallback.stdout, 'True\n'); closed(fallback);
  const binding = await run('class A:\n def __repr__(self): return "unused"\n @property\n def __str__(self): raise AttributeError("binding")\nstr(A())\n');
  assert.equal(binding.error.type, 'AttributeError'); assert.equal(binding.error.message, 'binding'); closed(binding);
});

test('Python recursion and native formatting redirects remain depth-bounded', async () => {
  for (const source of [
    'class A:\n def __repr__(self): return repr(self)\nrepr(A())\n',
    'class A:\n def __str__(self): return str(self)\nstr(A())\n',
    'class A:\n __repr__=property(repr)\nrepr(A())\n',
    'class A:\n __str__=property(str)\nstr(A())\n',
    'class A:\n __str__=property(print)\nprint(A())\n'
  ]) {
    const result = await run(source, {maxDepth: 8, maxSteps: 100000, maxWork: 20000000});
    assert.equal(result.error.type, 'RecursionError', JSON.stringify(result.error)); closed(result);
  }
  const wrappers = await run('def render(): return "value"\nwrapped=render\ni=0\nwhile i<80:\n wrapped=staticmethod(wrapped)\n i+=1\nclass A:\n __repr__=wrapped\nprint(repr(A()))\n', {maxDepth: 8, maxWork: 20000000});
  assert.equal(wrappers.error, undefined, JSON.stringify(wrappers.error)); assert.equal(wrappers.stdout, 'value\n'); closed(wrappers);
});

test('formatting bindings and bodies obey work, instruction and cancellation limits', async () => {
  for (const declaration of ['def __str__(self):','@property\n def __str__(self):']) {
    const source = 'class A:\n '+declaration+'\n  print("entered")\n  while True: pass\nprint("prefix",A())\n';
    for (const options of [{maxSteps: 500}, {maxSteps: 100000, maxWork: 50000}]) {
      const result = await run(source, options); assert.equal(result.error.code, 'BUDGET'); assert.equal(result.stdout, 'prefix entered\n'); closed(result);
    }
    let polls = 0;
    const cancelled = await run(source, {shouldCancel: () => ++polls > 100000});
    assert.equal(cancelled.error.code, 'CANCELLED'); assert.equal(cancelled.stdout, 'prefix entered\n'); closed(cancelled);
  }
});

test('callback OOM and aggregate output limits release pending print arguments', async () => {
  const source = 'class A:\n @property\n def __str__(self):\n  print("entered")\n  held=[]\n  while True: held.append([1,2,3])\nprint("prefix",A(),[7])\n';
  const oom = await run(source, {maxSteps: 100000, maxWork: 20000000}, {maxBytes: 32000});
  assert.equal(oom.error.code, 'OOM'); assert.equal(oom.stdout, 'prefix entered\n'); closed(oom);
  const output = await run('class A:\n def __str__(self):\n  while True: print("1234567890")\nprint("prefix",A())\n', {maxSteps: 100000, maxWork: 20000000});
  assert.equal(output.error.code, 'BUDGET'); assert.match(output.error.message, /output/i); closed(output);
});

test('paused print bindings keep their graph rooted and support close or cancellation', async () => {
  const source = 'class A:\n def __init__(self): self.text="value"\n @property\n def __str__(self):\n  print("entered")\n  held=[self.text]\n  def render(): return held[0]\n  return render\nprint("prefix",A(),"last")\n';
  const {registry} = await compileSourceModules([unit(source)], profile);
  try {
    for (const mode of ['finish','close','cancel']) {
      const session = new ModuleSession(registry); let cancel = false, output = '', pauses = 0;
      session.context.begin({shouldCancel: () => cancel}, text => { output += text; });
      const execution = Execution.modules(session.context);
      try {
        while (execution.state !== 'completed') {
          const snapshot = execution.advance();
          if (execution.state === 'paused') { session.memory.collect([], {cleanup: true}); pauses++; }
          if (snapshot.frames.some(f => f.completion === 'invoke') && output === 'prefix entered\n' && mode !== 'finish') {
            if (mode === 'cancel') { cancel = true; assert.throws(() => execution.advance(), {code: 'CANCELLED'}); }
            break;
          }
        }
        assert.ok(pauses > 10);
        assert.equal(output, mode === 'finish' ? 'prefix entered\nvalue last\n' : 'prefix entered\n');
      } finally { execution.close(); execution.close(); session.context.finish(); session.close(); }
      closed({closed: session.stats()});
    }
  } finally { registry.close(); }
});

test('ASCII conversion bounds Unicode expansion and releases text on budget and memory failure', async () => {
  const source = 'class Render:\n def __repr__(self): return "😀"*SIZE\nlen(ascii(Render()))\n';
  const exact = await run(source.replace('SIZE', '6553'));
  assert.equal(exact.error, undefined, JSON.stringify(exact.error));
  closed(exact);
  const limited = await run(source.replace('SIZE', '6554'));
  assert.equal(limited.error.code, 'BUDGET');
  assert.match(limited.error.message, /ASCII representation/);
  closed(limited);
  const oom = await run(source.replace('SIZE', '5000'), {}, {maxBytes: 90000});
  assert.equal(oom.error.code, 'OOM');
  closed(oom);
});

test('ASCII conversion resumes or releases a parked repr callback', async () => {
  const source = 'class Render:\n def __repr__(self):\n  held=["Ω"]\n  print("entered")\n  return held[0]\nprint(ascii([Render(), "é"]))\n';
  const {registry} = await compileSourceModules([unit(source)], profile);
  try {
    for (const mode of ['finish', 'close', 'cancel']) {
      const session = new ModuleSession(registry);
      let cancelled = false, output = '';
      session.context.begin({shouldCancel: () => cancelled}, text => { output += text; });
      const execution = Execution.modules(session.context);
      let parked = false;
      try {
        while (execution.state !== 'completed') {
          const snapshot = execution.advance();
          if (execution.state === 'paused') session.memory.collect([], {cleanup: true});
          if (output === 'entered\n' && snapshot.frames.some(frame => frame.completion === 'format-result')) {
            parked = true;
            if (mode === 'cancel') {
              cancelled = true;
              assert.throws(() => execution.advance(), {code: 'CANCELLED'});
            }
            if (mode !== 'finish') break;
          }
        }
        assert.ok(parked);
        assert.equal(output, mode === 'finish' ? "entered\n[\\u03a9, '\\xe9']\n" : 'entered\n');
      } finally { execution.close(); session.context.finish(); session.close(); }
      closed({closed: session.stats()});
    }
  } finally { registry.close(); }
});

test('string format width is bounded before allocation and large precision clamps to the input', async () => {
  const source = 'print(len(format("x", "WIDTHs")))\n';
  const max = await run(source.replace('WIDTH', '65536'));
  assert.equal(max.stdout, '65536\n');
  assert.equal(max.error, undefined, JSON.stringify(max.error));
  closed(max);
  const limited = await run(source.replace('WIDTH', '65537'));
  assert.equal(limited.error.code, 'BUDGET');
  assert.match(limited.error.message, /String format width/);
  closed(limited);
  const oom = await run(source.replace('WIDTH', '50000'), {}, {maxBytes: 90000});
  assert.equal(oom.error.code, 'OOM');
  closed(oom);
});

test('format owns an original spec across descriptor binding, parked execution and interruption', async () => {
  const source = `class Request(str): pass
class Record:
 @property
 def __format__(self):
  print("bind")
  return self.render
 def render(self, request):
  print("call", type(request) is Request)
  return format(request, "·^5s")
print(format(Record(), Request("é😀")))
`;
  const {registry} = await compileSourceModules([unit(source)], profile);
  try {
    for (const stopAt of [null, 'bind\n', 'bind\ncall True\n']) {
      const session = new ModuleSession(registry);
      let cancelled = false, output = '';
      session.context.begin({shouldCancel: () => cancelled}, text => { output += text; });
      const execution = Execution.modules(session.context);
      try {
        while (execution.state !== 'completed') {
          execution.advance();
          if (execution.state === 'paused') session.memory.collect([], {cleanup: true});
          if (stopAt && output === stopAt) {
            cancelled = true;
            assert.throws(() => execution.advance(), {code: 'CANCELLED'});
            break;
          }
        }
        assert.equal(output, stopAt ?? 'bind\ncall True\n·é😀··\n');
      } finally { execution.close(); session.context.finish(); session.close(); }
      closed({closed: session.stats()});
    }
  } finally { registry.close(); }
});

test('integer formatting bounds requested width and grouped output before allocation', async () => {
  for (const [spec, expected] of [['65537d', /Integer format width/], ['65537n', /Integer format width/], ['065536,d', /Integer format result length/]]) {
    const result = await run('format(0, "' + spec + '")\n');
    assert.equal(result.error.code, 'BUDGET');
    assert.match(result.error.message, expected);
    closed(result);
  }
  const oom = await run('format(0, "050000,d")\n', {}, {maxBytes: 90000});
  assert.equal(oom.error.code, 'OOM');
  closed(oom);
});

test('integer character formatting bounds code-point width and releases a failed allocation', async () => {
  const exact = await run('print(len(format(128512, "🦉^65536c")))\n');
  assert.equal(exact.error, undefined, JSON.stringify(exact.error));
  assert.equal(exact.stdout, '65536\n');
  closed(exact);
  const limited = await run('format(128512, "🦉^65537c")\n');
  assert.equal(limited.error.code, 'BUDGET');
  assert.match(limited.error.message, /Integer format width/);
  closed(limited);
  const oom = await run('format(65, "50000c")\n', {}, {maxBytes: 90000});
  assert.equal(oom.error.code, 'OOM');
  closed(oom);
});

test('fixed-point formatting bounds precision and grouped output and releases failed results', async () => {
  for (const [spec, expected] of [
    ['.65536f', /Float format precision/],
    ['.65535f', /Float format result length/],
    ['.50000_f', /Float format result length/],
    ['65537.2%', /Float format width/],
  ]) {
    const result = await run('format(0.0, "' + spec + '")\n');
    assert.equal(result.error.code, 'BUDGET');
    assert.match(result.error.message, expected);
    closed(result);
  }
  const exact = await run('print(len(format(0.0, ".65534f")))\n');
  assert.equal(exact.error, undefined, JSON.stringify(exact.error));
  assert.equal(exact.stdout, '65536\n');
  closed(exact);
  const oom = await run('format(0.0, ".50000f")\n', {}, {maxBytes: 90000});
  assert.equal(oom.error.code, 'OOM');
  closed(oom);
});

test('significant-digit formatting bounds precision, exponent text and grouped output', async () => {
  for (const [spec, expected] of [
    ['.65536g', /Float format precision/],
    ['.65536n', /Float format precision/],
    ['.65535e', /Float format result length/],
    ['#.65535g', /Float format result length/],
    ['#.50000_g', /Float format result length/],
  ]) {
    const result = await run('format(1.0e-100, "' + spec + '")\n');
    assert.equal(result.error.code, 'BUDGET');
    assert.match(result.error.message, expected);
    closed(result);
  }
  const exact = await run('print(len(format(1.0, ".65530e")),len(format(1.0, ".65535g")))\n');
  assert.equal(exact.error, undefined, JSON.stringify(exact.error));
  assert.equal(exact.stdout, '65536 1\n');
  closed(exact);
});

test('complex formatting bounds the complete field and releases a failed result', async () => {
  for (const [spec, expected] of [
    ['65537.2g', /Complex format width/],
    ['65537.2n', /Complex format width/],
    ['.32766f', /Complex format result length/],
    ['.50000_f', /Complex format result length/],
  ]) {
    const result = await run('format(1+2j, "' + spec + '")\n');
    assert.equal(result.error.code, 'BUDGET');
    assert.match(result.error.message, expected);
    closed(result);
  }
  const exact = await run('print(len(format(1+2j, ".32765f")))\n');
  assert.equal(exact.error, undefined, JSON.stringify(exact.error));
  assert.equal(exact.stdout, '65536\n');
  closed(exact);
  const oom = await run('format(1+2j, "50000.2g")\n', {}, {maxBytes: 90000});
  assert.equal(oom.error.code, 'OOM');
  closed(oom);
});

test('owned float conversion resumes or releases a parked numeric format', async () => {
  const source = `class Count(int):
 def __float__(self):
  print("convert")
  return 999.9
def render():
 return format(Count(5), "·" + "^11.3g")
print(render())
`;
  const {registry} = await compileSourceModules([unit(source)], profile);
  try {
    for (const mode of ['finish', 'close', 'cancel']) {
      const session = new ModuleSession(registry);
      let cancelled = false, output = '', parked = false;
      session.context.begin({shouldCancel: () => cancelled}, text => { output += text; });
      const execution = Execution.modules(session.context);
      try {
        while (execution.state !== 'completed') {
          const snapshot = execution.advance();
          if (execution.state === 'paused') session.memory.collect([], {cleanup: true});
          if (output === 'convert\n' && snapshot.frames.some(frame => frame.completion === 'numeric-result')) {
            parked = true;
            if (mode === 'cancel') {
              cancelled = true;
              assert.throws(() => execution.advance(), {code: 'CANCELLED'});
            }
            if (mode !== 'finish') break;
          }
        }
        assert.ok(parked);
        assert.equal(output, mode === 'finish' ? 'convert\n···1e+03···\n' : 'convert\n');
      } finally { execution.close(); session.context.finish(); session.close(); }
      closed({closed: session.stats()});
    }
  } finally { registry.close(); }
});

test('formatted strings bound aggregate output and preserve field callback source spans', async () => {
  const extra = await run('text="a"*40000\nprint(f"{text}{text}")\n', {maxWork: 10000000});
  assert.equal(extra.error.code, 'BUDGET');
  assert.equal(extra.stdout, '');
  closed(extra);

  const source = 'class Broken:\n def __repr__(self):\n  raise ValueError("broken")\nprint(f"é{Broken()!r}")\n';
  const broken = await run(source);
  assert.equal(broken.error.type, 'ValueError');
  assert.deepEqual(broken.error.traceback.map(frame => frame.function), ['<module>', '__repr__']);
  assert.deepEqual(broken.error.traceback[0].location.span, [4, 11, 4, 23]);
  closed(broken);
});

test('str.format bounds cumulative output and releases owned format arguments', async () => {
  const result = await run('text="x"*40000\n"{}{}".format(text,text)\n');
  assert.equal(result.error.code, 'BUDGET');
  assert.match(result.error.message, /String format result length/);
  closed(result);

  const oom = await run('text="x"*10000\n"{}{}".format(text,text)\n', {}, {maxBytes: 90000});
  assert.equal(oom.error.code, 'OOM');
  closed(oom);

  const composed = await run(`class Field:
 def __format__(self, spec): return "owned"
print("left={value};right={}".format(Field(),value=Field()))
`, {maxWork: 10000000});
  assert.equal(composed.error, undefined);
  assert.equal(composed.stdout, 'left=owned;right=owned\n');
  closed(composed);
});

test('nested format_map lookups keep the outer value and buffer live until completion or cancellation', async () => {
  const source = `class Fields:
 def __getitem__(self, name):
  if name == "width":
   print("entered")
   return 5
  return "é"
print("prefix {name:·^{width}}".format_map(Fields()))
`;
  const {registry} = await compileSourceModules([unit(source)], profile);
  try {
    for (const mode of ['finish', 'close', 'cancel']) {
      const session = new ModuleSession(registry);
      let cancelled = false, output = '', parked = false;
      session.context.begin({shouldCancel: () => cancelled}, text => { output += text; });
      const execution = Execution.modules(session.context);
      try {
        while (execution.state !== 'completed') {
          execution.advance();
          if (execution.state === 'paused') session.memory.collect([], {cleanup: true});
          if (output !== 'entered\n') continue;
          parked = true;
          if (mode === 'cancel') {
            cancelled = true;
            assert.throws(() => execution.advance(), {code: 'CANCELLED'});
          }
          if (mode !== 'finish') break;
        }
        assert.ok(parked);
        assert.equal(output, mode === 'finish' ? 'entered\nprefix ··é··\n' : 'entered\n');
      } finally {
        execution.close();
        session.context.finish();
        session.close();
      }
      closed({closed: session.stats()});
    }
  } finally { registry.close(); }
});

test('a format writer retains its first callback result across later fields', async () => {
  const source = `class Text(str): pass
class First:
 def __format__(self, spec): return Text("first")
class Last:
 def __format__(self, spec):
  print("entered")
  if spec == "fail": raise ValueError("later field")
  return ""
try: "{first}{last:fail}".format(first=First(),last=Last())
except ValueError as err: print(str(err))
out="{first}{last}".format_map({"first":First(),"last":Last()})
print(type(out) is str,out)
`;
  const {registry} = await compileSourceModules([unit(source)], profile);
  try {
    for (const mode of ['finish', 'close', 'cancel']) {
      const session = new ModuleSession(registry);
      let cancelled = false, output = '', parked = false;
      session.context.begin({shouldCancel: () => cancelled}, text => { output += text; });
      const execution = Execution.modules(session.context);
      try {
        while (execution.state !== 'completed') {
          execution.advance();
          if (execution.state === 'paused') session.memory.collect([], {cleanup: true});
          if (output !== 'entered\n') continue;
          parked = true;
          if (mode === 'cancel') {
            cancelled = true;
            assert.throws(() => execution.advance(), {code: 'CANCELLED'});
          }
          if (mode !== 'finish') break;
        }
        assert.ok(parked);
        assert.equal(output, mode === 'finish' ? 'entered\nlater field\nentered\nTrue first\n' : 'entered\n');
      } finally {
        execution.close();
        session.context.finish();
        session.close();
      }
      closed({closed: session.stats()});
    }
  } finally { registry.close(); }
});

test('exception arguments cannot overflow the formatted result budget', async () => {
  const result = await run(`class Argument:
 def __repr__(self): return "x"*65530
"{0!r}".format(ValueError(Argument()))
`, {maxWork: 10000000});
  assert.equal(result.error.code, 'BUDGET');
  assert.match(result.error.message, /Exception representation length/);
  assert.equal(result.stdout, '');
  closed(result);
});

test('exception str keeps its original argument tuple live across a parked repr', async () => {
  const source = `class Argument:
 def __repr__(self):
  err.args = ("replacement",)
  print("entered")
  return "argument"
err = ValueError(Argument(), "tail")
print("{!s}".format(err), str(err))
`;
  const {registry} = await compileSourceModules([unit(source)], profile);
  try {
    for (const mode of ['finish', 'close', 'cancel']) {
      const session = new ModuleSession(registry);
      let cancelled = false, output = '', parked = false;
      session.context.begin({shouldCancel: () => cancelled}, text => { output += text; });
      const execution = Execution.modules(session.context);
      try {
        while (execution.state !== 'completed') {
          execution.advance();
          if (execution.state === 'paused') session.memory.collect([], {cleanup: true});
          if (output !== 'entered\n') continue;
          parked = true;
          if (mode === 'cancel') {
            cancelled = true;
            assert.throws(() => execution.advance(), {code: 'CANCELLED'});
          }
          if (mode !== 'finish') break;
        }
        assert.ok(parked);
        assert.equal(output, mode === 'finish' ? "entered\n(argument, 'tail') replacement\n" : 'entered\n');
      } finally {
        execution.close();
        session.context.finish();
        session.close();
      }
      closed({closed: session.stats()});
    }
  } finally { registry.close(); }
});
