import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {libraryProfile, hostProfile, verifyLibraries, compileProfileSource} from "./library-profiles.mjs";
import {compileSelectedSource, registryLibraryProfile} from "./library-selection.mjs";
import {ModuleSession} from "./module-session.mjs";
import {ClassValue} from "./function-objects.mjs";
import {runSourceRequest} from "./source-request.mjs";

const text = async name => (await readFile(new URL(name, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
const supplied = (id = "operator/1") => Promise.all(libraryProfile(id).modules.map(async ({name, package: package_, imports, source, notice}) =>
  ({name, package: package_, imports: [...imports], source: await text(source.path), notice: await text(notice.path)})));
async function run(source, options = {}) {
  const {registry, library} = await compileProfileSource(source, options);
  const session = new ModuleSession(registry); let stdout = "";
  try { session.run({maxSteps: 50000, maxWork: 20000000}, value => { stdout += value; }); return {stdout, library}; }
  finally { session.close(); registry.close(); assert.equal(session.stats().bytes, 0); assert.equal(session.stats().roots, 0); }
}

test("full and reduced library selections preserve common core computation", async () => {
  const libraries = await supplied();
  const source = "def count(text):\n    value=0\n    for char in text:\n        value+=1\n    return value\nprint(count('A😀 é'),9007199254740993+1)\n";
  const core = await run(source), full = await run(source, {profile: "operator/1", libraries});
  assert.equal(core.stdout, "5 9007199254740994\n"); assert.equal(full.stdout, core.stdout);
  assert.deepEqual(core.library.modules, []); assert.deepEqual(full.library.modules, ["operator"]);
  assert.notEqual(core.library.fingerprint, full.library.fingerprint);
  assert.ok(Object.isFrozen(libraryProfile("operator/1").modules[0].imports));
});

test("the selected operator source is ordinary verified Python with explicit grants", async () => {
  const libraries = await supplied();
  const result = await run("import operator\nprint(operator.add(9007199254740993,1),operator.floordiv(-7,3),operator.getitem([4,5],1),operator.truth([]))\n", {profile: "operator/1", libraries});
  assert.equal(result.stdout, "9007199254740994 -3 5 False\n");
  await assert.rejects(run("import operator\n"), error => error.name === "ImportError");
  await assert.rejects(run("import browser\n", {profile: "operator/1", libraries}), error => error.name === "ImportError");
  await assert.rejects(run("import operator\noperator.truediv(1,2)\n", {profile: "operator/1", libraries}), error => error.name === "AttributeError");
});

test("missing/extra/changed modules, import grants and notices fail before execution", async () => {
  await assert.rejects(verifyLibraries("operator/1", []), error => error.code === "LIBRARY_PROFILE");
  await assert.rejects(verifyLibraries("core-only/1", await supplied()), error => error.code === "LIBRARY_PROFILE");
  for (const change of [{source: "print('wrong')"}, {notice: "changed"}, {name: "os"}, {imports: ["os"]}, {package: true}]) {
    const libraries = await supplied(); Object.assign(libraries[0], change);
    await assert.rejects(verifyLibraries("operator/1", libraries), error => ["LIBRARY_PROFILE", "LIBRARY_INTEGRITY"].includes(error.code));
  }
  assert.throws(() => libraryProfile("__proto__"), error => error.code === "LIBRARY_PROFILE");
  assert.throws(() => hostProfile("fetch/1"), error => error.code === "UNAVAILABLE");
  assert.deepEqual(hostProfile().capabilities, [{id: "output/1"}]);
});

test("selection, source bytes and grants are snapshotted across hashing", async () => {
  const libraries = await supplied(), bytes = Buffer.from("import operator\nprint(operator.add(2,3))\n");
  const pending = compileProfileSource(bytes, {profile: "operator/1", libraries});
  bytes.fill(33); libraries[0].source = "changed"; libraries[0].imports.push("os");
  const {registry} = await pending, session = new ModuleSession(registry); let stdout = "";
  try { session.run({}, text => { stdout += text; }); assert.equal(stdout, "5\n"); }
  finally { session.close(); registry.close(); }
  await assert.rejects(compileProfileSource("pass", {profile: "operator/1", libraries: await supplied(), maxWork: 1}), error => error.code === "COMPILE_BUDGET");
  await assert.rejects(compileProfileSource("pass", {profile: "operator/1", libraries: await supplied(), shouldCancel: () => true}), error => error.code === "CANCELLED");
});

test("pattern ABCs require an intact opt-in classes source selection", async () => {
  const profile = "pattern-abcs/1", languageProfile = "classes-source/1";
  const libraries = await supplied(profile), selection = await verifyLibraries(profile, libraries);
  await assert.rejects(compileProfileSource("import abc", {profile, libraries}), {code: "LIBRARY_PROFILE"});
  await assert.rejects(compileSelectedSource("import abc", {...selection}, {languageProfile}), {code: "LIBRARY_PROFILE"});
  await assert.rejects(run("import abc", {languageProfile}), {name: "ImportError"});
  const {registry} = await compileSelectedSource("from abc import ABC\n", selection, {languageProfile});
  try { assert.equal(registryLibraryProfile(registry), profile); }
  finally { registry.close(); }
  libraries[0].source = libraries[0].source.replace("abstractmethod", "abstractmethoD");
  await assert.rejects(compileProfileSource("import abc", {profile, libraries, languageProfile}), {code: "LIBRARY_INTEGRITY"});
});

test("virtual ABC edges leave both sides eligible for logical collection", async () => {
  const profile = "pattern-abcs/1";
  const {registry} = await compileProfileSource(`
from abc import ABC
class Holder(ABC): pass
class Kept: pass
def register():
    class Temporary: pass
    class TransientABC(ABC): pass
    Holder.register(Temporary)
    TransientABC.register(Kept)
    print(issubclass(Temporary, Holder), issubclass(Kept, TransientABC))
register()
print(issubclass(Kept, Holder))
`, {profile, libraries: await supplied(profile), languageProfile: "classes-source/1"});
  const session = new ModuleSession(registry);
  let stdout = "";
  try {
    session.run({maxWork: 10000000}, value => { stdout += value; });
    assert.equal(stdout, "True True\nFalse\n");
    const names = session.memory.liveValues(ClassValue).map(value => value.name);
    assert.ok(names.includes("Holder") && names.includes("Kept"));
    assert.ok(!names.includes("Temporary") && !names.includes("TransientABC"));
  } finally { session.close(); registry.close(); }
  for (const key of ["bytes", "objects", "roots", "frames", "external"]) assert.equal(session.stats()[key], 0, key);
});

test("an ordinary module named abc has no private profile helpers", async () => {
  const result = await runSourceRequest({
    modules: [{
      name: "app", package: false, imports: ["abc"], source: "import abc", notice: "Test application",
    }, {
      name: "abc", package: false, imports: [], source: "_abc_subclass\n", notice: "Test module",
    }],
    compileOptions: {languageProfile: "classes-source/1"},
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.type, "NameError");
  assert.equal(result.closed.objects, 0);
});
