import assert from 'node:assert/strict';
import test from 'node:test';
import {compileSource} from './source-compiler.mjs';
import {ModuleSession} from './module-session.mjs';
import {compileSourceModules} from './source-modules.mjs';
import {verifyFunctions} from './function-bytecode.mjs';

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
