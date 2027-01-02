import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {compileSourceModules, compileSelectedModules, libraryProfile, verifyLibraries, ModuleSession, runSourceRequest} from "../index.mjs";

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

test("the package composes explicit imports with a verified library selection", async () => {
  const profile = "colorsys-hsv/1";
  const assets = libraryProfile(profile).modules;
  const read = record => readFile(new URL("../lib/" + record.path, import.meta.url), "utf8");
  const libraries = await Promise.all(assets.map(async ({name, package: isPackage, imports, source, notice}) =>
    ({name, package: isPackage, imports, source: await read(source), notice: await read(notice)})));
  const selection = await verifyLibraries(profile, libraries);
  const source = "from colorsys import hsv_to_rgb\nprint(hsv_to_rgb(0, 1, 1))\n";
  const app = {...module(source), imports: ["colorsys"]};
  const options = {languageProfile: "classes-source/1"};
  await assert.rejects(compileSelectedModules([app], {...selection}, options), {code: "LIBRARY_PROFILE"});
  const altered = [{...libraries[0], source: "#" + libraries[0].source.slice(1)}];
  assert.notEqual(altered[0].source, libraries[0].source);
  await assert.rejects(verifyLibraries(profile, altered), {code: "LIBRARY_INTEGRITY"});
  const {registry} = await compileSelectedModules([app], selection, options);
  const session = new ModuleSession(registry);
  let stdout = "";
  try {
    session.run({}, chunk => { stdout += chunk; });
    assert.equal(stdout, "(1, 0.0, 0.0)\n");
  } finally { session.close(); registry.close(); }
  for (const key of ["bytes", "objects", "roots", "frames", "external"]) assert.equal(session.stats()[key], 0, key);

  const {registry: deniedRegistry} = await compileSelectedModules([module(source)], selection, options);
  const denied = new ModuleSession(deniedRegistry);
  try {
    assert.throws(() => denied.run(), {name: "ImportError", message: "Import is not declared for app: colorsys"});
  } finally { denied.close(); deniedRegistry.close(); }
});

test("NotImplementedError is caught through RuntimeError in both packaged profiles", async () => {
  for (const languageProfile of ["core-source/1", "classes-source/1"]) {
    const result = await runSourceRequest({
      modules: [module("try: raise NotImplementedError('todo')\nexcept RuntimeError as error: print(str(error))\ntry: raise NotImplementedError('again')\nexcept Exception as error: print(str(error))\n")],
      compileOptions: {languageProfile},
    });
    assert.equal(result.ok, true, JSON.stringify(result.error));
    assert.equal(result.stdout, "todo\nagain\n");
    for (const name of ["bytes", "objects", "roots", "frames", "external"]) assert.equal(result.closed[name], 0);
  }
});
