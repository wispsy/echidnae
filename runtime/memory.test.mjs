import assert from "node:assert/strict";
import {MemoryArena} from "./memory.mjs";
import {ValueRuntime} from "./values.mjs";
import {test} from "node:test";
import {memoryChecks} from "./memory_checks.mjs";

for (const [name, run] of memoryChecks) test(name, run);

test("synthetic namespace keys share one live owner without pinning it", () => {
  const memory = new MemoryArena({maxObjects: 1}), roots = [];
  const leave = memory.enter(() => roots);
  try {
    const values = new ValueRuntime({memory});
    const first = values.namespaceName("field");
    roots.push(first);
    assert.equal(values.namespaceName("field"), first);
    assert.throws(() => values.namespaceName("other"), {code: "OOM"});
    assert.throws(() => values.string([102, 105, 101, 108, 100]), {code: "OOM"});
    assert.equal(memory.stats().objects, 1);
    roots.pop();
    memory.collect();
    assert.equal(memory.stats().objects, 0);
    assert.notEqual(values.namespaceName("field"), first);
  } finally {
    leave();
    memory.close();
  }
});


test('read-only live-limit validation checks roots without changing collection observations', () => {
  const memory = new MemoryArena({maxBytes: 1000}), roots = [];
  const leave = memory.enter(() => roots);
  try {
    const values = new ValueRuntime({memory}), value = values.list([]); roots.push(value);
    memory.collect([], {cleanup: true}); const before = memory.stats();
    memory.collect([], {cleanup: true, validateOnly: true}); assert.deepEqual(memory.stats(), before);
    const large = new ValueRuntime().list(new Array(1000).fill(7n)); roots.push(large);
    assert.throws(() => memory.collect([], {cleanup: true, validateOnly: true}));
    roots.pop(); assert.deepEqual(memory.stats(), before);
  } finally { leave(); memory.close(); }
});

test("integer headroom falls back to exact accounting at the live byte limit", () => {
  const memory = new MemoryArena({maxBytes: 700}), roots = [];
  const leave = memory.enter(() => roots);
  const values = new ValueRuntime({memory});
  const integer = BigInt("9".repeat(220));
  try {
    const before = memory.stats().collections;
    roots.push(values.int(integer));
    assert.equal(memory.stats().collections, before);
    assert.throws(() => values.int(integer), {code: "OOM"});
    roots.pop();
    assert.equal(values.int(integer), integer);
    assert.ok(memory.stats().collections > before);
  } finally {
    leave();
    assert.equal(memory.stats().bytes, 0);
    memory.close();
  }
});

test("external reservations check the live byte cap before publishing a lease", () => {
  const memory = new MemoryArena({maxBytes: 512}), leave = memory.enter(() => []);
  try {
    const before = memory.stats().collections;
    const release = memory.external(200);
    assert.equal(memory.stats().collections, before);
    assert.throws(() => memory.external(200), {code: "OOM"});
    assert.equal(memory.stats().external, 1);
    release();
    assert.equal(memory.stats().external, 0);
  } finally {
    leave();
    assert.equal(memory.stats().bytes, 0);
    memory.close();
  }
});
