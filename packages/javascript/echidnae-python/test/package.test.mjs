import assert from "node:assert/strict";
import test from "node:test";
import {compileSourceModules, ModuleSession, runSourceRequest} from "../index.mjs";

const module = source => ({name: "app", package: false, imports: [], source, notice: "Synthetic package fixture"});

test("the package runs new Python source in both explicit language profiles", async () => {
  for (const languageProfile of ["core-source/1", "classes-source/1"]) {
    const result = await runSourceRequest({modules: [module("print(sorted(reversed([3, 1, 2])))\n")],
      compileOptions: {languageProfile}});
    assert.equal(result.ok, true, JSON.stringify(result.error));
    assert.equal(result.stdout, "[1, 2, 3]\n");
    for (const name of ["bytes", "objects", "roots", "frames", "external"]) assert.equal(result.closed[name], 0);
  }
});

test("deferred source is refused before application effects", async () => {
  const result = await runSourceRequest({modules: [module("print('never')\nasync def task(): pass\n")]});
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "UNSUPPORTED");
  assert.equal(result.stdout, "");
  assert.equal(result.stats, null);
});

test("explicit sessions support parked execution and deterministic teardown", async () => {
  const {registry} = await compileSourceModules([module("print(sum(range(5)))\n")]);
  const session = new ModuleSession(registry);
  let stdout = "";
  try {
    const activation = session.start({}, text => { stdout += text; });
    do { activation.advance(1); } while (activation.state === "parked");
    assert.equal(activation.state, "completed");
    assert.equal(stdout, "10\n");
  } finally { session.close(); registry.close(); }
  for (const name of ["bytes", "objects", "roots", "frames", "external"]) assert.equal(session.stats()[name], 0);
});
