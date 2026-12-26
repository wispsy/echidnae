import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSource} from './source-compiler.mjs';
import {verifyFunctions} from './function-bytecode.mjs';
import {compileSourceModules} from './source-modules.mjs';
import {ModuleSession} from './module-session.mjs';
import {Execution} from './functions.mjs';
import {runSourceRequest} from './source-request.mjs';

const classes = {languageProfile: 'classes-source/1'};
const unit = source => ({name: 'app', package: false, imports: [], source, notice: 'Synthetic context manager fixture'});
const closed = stats => {
  for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(stats[key], 0, key);
};

test('with verifies its statement block, manager operand, binding and containing loop', () => {
  const program = compileSource('for item in [1]:\n with item as entered: break\n', classes).program;
  const mutate = callback => {
    const copy = structuredClone(program);
    const block = copy.functions[0].blocks.find(block => block.instructions.some(([op]) => op === 'with'));
    callback(copy, block, block.instructions.find(instruction => instruction[0] === 'with'));
    return copy;
  };
  assert.throws(() => verifyFunctions(mutate((_, block) => {
    block.instructions.shift();
    block.source.spans.shift();
  })),
    /stack underflow/);
  assert.throws(() => verifyFunctions(mutate((_, __, instruction) => { instruction[1] = 'missing'; })),
    /writable binding/);
  assert.throws(() => verifyFunctions(mutate((_, __, instruction) => { instruction[2] = 1024; })),
    /block/i);
  assert.throws(() => verifyFunctions(mutate((copy, block) => {
    copy.functions[0].body = copy.functions[0].blocks.indexOf(block);
  })), /Loop control/);
  assert.throws(() => compileSource('with manager: pass\n', {languageProfile: 'core-source/1'}),
    {code: 'UNSUPPORTED'});
  assert.throws(() => compileSource('with manager as __debug__: pass\n', classes), {code: 'SYNTAX'});
});

test('parked exceptional cleanup owns detached managers, tracebacks and replacement truth callbacks', async () => {
  const source = `
class Decision:
    def __init__(self, error, trace):
        self.error = error
        self.trace = trace
    def __bool__(self):
        print("truth")
        return self.trace is self.error.__traceback__
class Manager:
    def __enter__(self): pass
    def __exit__(self, typ, error, trace):
        self.cycle = [self, error, trace]
        print("exit")
        return Decision(error, trace)
def body():
    with Manager():
        yield 7
        raise ValueError("body")
generator = body()
next(generator)
print(next(generator, 9))
`;
  const {registry} = await compileSourceModules([unit(source)], classes);
  try {
    for (const mode of ['finish', 'cancel in exit', 'close in truth']) {
      const session = new ModuleSession(registry);
      let cancelled = false, output = '';
      session.context.begin({shouldCancel: () => cancelled}, text => { output += text; });
      const execution = Execution.modules(session.context);
      try {
        while (execution.state !== 'completed') {
          execution.advance();
          if (execution.state === 'paused') execution.park();
          session.memory.collect([], {cleanup: true});
          if (mode === 'cancel in exit' && output === 'exit\n') {
            cancelled = true;
            assert.throws(() => execution.advance(), {code: 'CANCELLED'});
            break;
          }
          if (mode === 'close in truth' && output === 'exit\ntruth\n') break;
        }
        assert.equal(output, {
          finish: 'exit\ntruth\n9\n',
          'cancel in exit': 'exit\n',
          'close in truth': 'exit\ntruth\n',
        }[mode]);
      } finally {
        execution.close();
        execution.close();
        session.context.finish();
        session.close();
      }
      closed(session.stats());
    }
  } finally { registry.close(); }
});

test('hard limits release managers without executing further Python cleanup', async () => {
  const body = await runSourceRequest({modules: [unit(`
class Manager:
    def __enter__(self): print("entered")
    def __exit__(self, *args): print("unexpected exit")
with Manager():
    while True: pass
`)], compileOptions: classes, options: {maxSteps: 100}});
  assert.equal(body.error?.code, 'BUDGET');
  assert.equal(body.stdout, 'entered\n');
  closed(body.closed);

  const exit = await runSourceRequest({modules: [unit(`
class Manager:
    def __enter__(self): pass
    def __exit__(self, *args):
        print("exit")
        held = []
        while True: held.append([7])
with Manager(): raise ValueError("body")
`)], compileOptions: classes, options: {maxSteps: 50000}, memoryLimits: {maxBytes: 24000}});
  assert.equal(exit.error?.code, 'OOM');
  assert.equal(exit.stdout, 'exit\n');
  closed(exit.closed);
});
