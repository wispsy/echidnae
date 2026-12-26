import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSource} from './source-compiler.mjs';
import {compileSourceModules} from './source-modules.mjs';
import {ModuleSession} from './module-session.mjs';
import {Execution} from './functions.mjs';

const profile = {languageProfile: 'classes-source/1'};

test('match is a soft keyword and source admission is explicit', () => {
  assert.doesNotThrow(() => compileSource('match=7\ncase=match\n'));
  assert.throws(() => compileSource('match 7:\n case _: pass\n'), {code: 'UNSUPPORTED'});
  assert.throws(() => compileSource('match 7:\n case _ as _: pass\n', profile), {code: 'SYNTAX'});
});

test('owned subject and bindings survive collection during a guard and release on interruption', async () => {
  const source = `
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
`;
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
          if (output === 'guard\n') {
            if (mode === 'cancel') {
              cancelled = true;
              assert.throws(() => execution.advance(), {code: 'CANCELLED'});
              break;
            }
            if (mode === 'close') break;
          }
        }
        assert.equal(output, mode === 'finish' ? 'guard\nTrue\n' : 'guard\n');
      } finally {
        execution.close();
        execution.close();
        session.context.finish();
        session.close();
      }
      for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(session.stats()[key], 0, key);
    }
  } finally { registry.close(); }
});
