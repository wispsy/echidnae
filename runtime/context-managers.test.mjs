import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSource} from './source-compiler.mjs';
import {verifyFunctions} from './function-bytecode.mjs';

const classes = {languageProfile: 'classes-source/1'};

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
