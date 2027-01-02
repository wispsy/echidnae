import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {libraryProfile, hostProfile, verifyLibraries, compileProfileSource} from "./library-profiles.mjs";
import {compileSelectedSource, registryLibraryProfile} from "./source-modules.mjs";
import {ModuleSession} from "./module-session.mjs";
import {ClassValue} from "./function-objects.mjs";
import {runSourceRequest} from "./source-request.mjs";
import {runLibraryProfileRequest} from "./library-profile-request.mjs";
import {MemoryArena} from "./memory.mjs";
import {SeededRandomState} from "./random-state.mjs";

const text = async name => (await readFile(new URL(name, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
const supplied = (id = "operator/1") => Promise.all(libraryProfile(id).modules.map(async ({name, package: package_, imports, source, notice}) =>
  ({name, package: package_, imports: [...imports], source: await text(source.path), notice: await text(notice.path)})));
async function run(source, options = {}) {
  const {registry, library} = await compileProfileSource(source, options);
  const session = new ModuleSession(registry); let stdout = "";
  try { session.run({maxSteps: 50000, maxWork: 20000000}, value => { stdout += value; }); return {stdout, library}; }
  finally { session.close(); registry.close(); assert.equal(session.stats().bytes, 0); assert.equal(session.stats().roots, 0); }
}

test("the pinned Spatial UI metadata profile resolves only its declared distribution", async () => {
  const profile = "spatial-ui-metadata/1";
  const source = `from importlib.metadata import version, PackageNotFoundError
print(version('spatial-ui'), version('Spatial_UI'), version('Spatial.UI'))
for name in ('unknown-render-fixture', ''):
    try:
        version(name)
    except (ValueError, PackageNotFoundError) as error:
        print(type(error).__name__, str(error))
`;
  const result = await run(source, {profile, libraries: await supplied(profile), languageProfile: "classes-source/1"});
  assert.equal(result.stdout, "0.2.1 0.2.1 0.2.1\nPackageNotFoundError No package metadata was found for unknown-render-fixture\nValueError A distribution name is required.\n");
});

test("offline renderer inputs consume declared values exactly and refuse missing values", async () => {
  const source = `from fixture_inputs import FixtureInputs, FixtureInputError
fixture = FixtureInputs(('0' * 32,), ('A' * 32,))
for operation in (fixture.require_exhausted, lambda: fixture.token_urlsafe(16)):
    try:
        operation()
    except FixtureInputError as error:
        print(str(error))
print(fixture.uuid4().hex, fixture.token_urlsafe(24))
fixture.require_exhausted()
for operation in (fixture.uuid4, lambda: fixture.token_urlsafe(24), lambda: FixtureInputs(('X' * 32,), ()), lambda: FixtureInputs((), ('A' * 32, 'A' * 32))):
    try:
        operation()
    except FixtureInputError as error:
        print(str(error))
`;
  const result = await runSourceRequest({
    modules: [
      {name: "app", package: false, imports: ["fixture_inputs"], source, notice: "Renderer acceptance fixture"},
      {name: "fixture_inputs", package: false, imports: [], notice: "Renderer acceptance fixture",
        source: await text("../tests/fixtures/interpreter/spatial_ui_fixture_inputs.py")},
    ], compileOptions: {languageProfile: "classes-source/1"}, options: {maxWork: 20000000},
  });
  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.stdout, "Unused renderer fixture inputs.\nExpected a 24-byte renderer fixture token request.\n" +
    `${"0".repeat(32)} ${"A".repeat(32)}\nMissing renderer fixture UUID.\nMissing renderer fixture token.\n` +
    "Invalid renderer fixture input.\nRenderer fixture inputs must be distinct within each sequence.\n");
  assert.equal(result.closed.objects, 0);
});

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
  await assert.rejects(run("import operator\noperator.length_hint([1,2])\n", {profile: "operator/1", libraries}), error => error.name === "AttributeError");
});

test("verified coroutine origin settings are owned by the module session", async () => {
  const profile = "coroutine-origin/1", libraries = await supplied(profile);
  const source = `import sys
print(sys.get_coroutine_origin_tracking_depth())
sys.set_coroutine_origin_tracking_depth(4)
print(sys.get_coroutine_origin_tracking_depth())
`;
  const compileOptions = {languageProfile: "classes-source/1"};
  const {registry} = await compileProfileSource(source, {profile, libraries, ...compileOptions});
  const sessions = [new ModuleSession(registry), new ModuleSession(registry)];
  try {
    for (const session of sessions) {
      let output = "";
      session.run({}, chunk => { output += chunk; });
      assert.equal(output, "0\n4\n");
    }
  } finally {
    for (const session of sessions) {
      session.close();
      for (const key of ["bytes", "objects", "roots", "frames", "external"]) assert.equal(session.stats()[key], 0, key);
    }
    registry.close();
  }
  const unverified = await runSourceRequest({
    modules: [{name: "app", package: false, imports: ["sys"], source, notice: "Origin settings fixture"}, ...libraries],
    compileOptions,
  });
  assert.equal(unverified.error.type, "NameError");
  assert.equal(unverified.stdout, "");
});

test("bounded JSON encoding and decoding release partial values after depth refusal", async () => {
  const profile = "json-basic/1";
  const base = {
    profile, libraries: await supplied(profile),
    compileOptions: {languageProfile: "classes-source/1"},
    options: {maxDepth: 128, maxSteps: 50000, maxWork: 20000000},
    memoryLimits: {maxFrames: 128}, quantum: 32,
  };
  for (const source of [
    "from json import loads\nloads('[' * 33 + '0' + ']' * 33)\n",
    "from json import dumps\nvalue = 0\nfor _ in range(33): value = [value]\ndumps(value)\n",
  ]) {
    const result = await runLibraryProfileRequest({...base, source});
    assert.equal(result.ok, false);
    assert.equal(result.error.type, "RecursionError");
    assert.equal(result.error.message, "JSON nesting exceeds the selected limit of 32");
    assert.ok(result.parked > 0);
    for (const key of ["bytes", "objects", "roots", "frames", "external"]) assert.equal(result.closed[key], 0, key);
  }
});

test("a seeded draw preserves its state after quota or result failure", () => {
  const arena = new MemoryArena({maxBytes: 8192});
  const charge = () => {};
  const generator = SeededRandomState.create(42n, arena, charge);
  const lease = arena.pin([generator]);
  try {
    const pressure = arena.external(4800);
    try {
      assert.throws(() => generator.draw(2, arena, charge, output => [...output]), {code: "OOM"});
    } finally {
      pressure();
    }
    assert.throws(() => generator.draw(2, arena, charge, () => { throw new Error("result allocation failed"); }),
      {message: "result allocation failed"});
    assert.equal(arena.stats().external, 0);
    assert.deepEqual(generator.draw(2, arena, charge, output => [...output]), [2746317213, 478163327]);
  } finally {
    lease.release();
    arena.close();
  }
  for (const key of ["bytes", "objects", "roots", "frames", "external"]) assert.equal(arena.stats()[key], 0, key);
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

test("ABC pattern rest owns partial captures through a parked mapping callback", async () => {
  const profile = "pattern-abcs/1";
  const {registry} = await compileProfileSource(`
from collections.abc import Mapping
class Record(Mapping):
    def __init__(self, data):
        self.data = data
    def __len__(self):
        return len(self.data)
    def __iter__(self):
        return iter(self.data)
    def __getitem__(self, key):
        if key == "tail":
            print("rest callback")
        return self.data[key]
def make():
    shared = []
    shared.append(shared)
    return Record({"main": shared, "tail": [shared]})
match make():
    case {"main": main, **rest}:
        print(main is main[0], main is rest["tail"][0])
`, {profile, libraries: await supplied(profile), languageProfile: "classes-source/1"});
  try {
    for (const mode of ["finish", "cancel", "close"]) {
      const session = new ModuleSession(registry);
      let stdout = "", cancelled = false;
      const activation = session.start({shouldCancel: () => cancelled, maxWork: 20000000}, value => { stdout += value; });
      try {
        while (activation.state !== "completed" && !stdout) activation.advance(1);
        assert.equal(stdout, "rest callback\n");
        assert.equal(activation.state, "parked");
        session.memory.collect([], {cleanup: true});
        if (mode === "cancel") {
          cancelled = true;
          assert.throws(() => activation.advance(1), {code: "CANCELLED"});
        } else if (mode === "finish") activation.drain();
        assert.equal(stdout, mode === "finish" ? "rest callback\nTrue True\n" : "rest callback\n");
      } finally { activation.close(); session.close(); }
      for (const key of ["bytes", "objects", "roots", "frames", "external"]) assert.equal(session.stats()[key], 0, key);
    }
  } finally { registry.close(); }
});

test("profile refusals are catchable RuntimeError descendants", async () => {
  const profile = "renderer-text/1";
  const source = `import re
for action in (lambda: re.compile("abc"), lambda: re.compile("abc", 1)):
    try:
        action()
    except Exception as error:
        print(type(error).__name__, isinstance(error, RuntimeError), isinstance(error, NotImplementedError))
`;
  const result = await run(source, {profile, libraries: await supplied(profile), languageProfile: "classes-source/1"});
  assert.equal(result.stdout, "NotImplementedError True True\n".repeat(2));
});


test("four frozen renderer records fit the default execution budgets", async () => {
  const corpus = JSON.parse(await text("../tests/fixtures/interpreter/dataclass-records.json"));
  const fixture = corpus.cases.find(item => item.id === "four-frozen-records");
  const profile = "spatial-ui-renderer/1";
  const result = await runLibraryProfileRequest({source: fixture.source, profile, libraries: await supplied(profile),
    compileOptions: {languageProfile: "classes-source/1"}, quantum: 16});
  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.stdout, fixture.stdout);
  for (const key of ["bytes", "roots", "frames", "external"]) assert.equal(result.closed[key], 0);
});

test("forward class hints resolve in each defining namespace across modules", async () => {
  const unit = (name, source, imports = []) => ({name, package: false, source, imports, notice: "Forward annotation fixture"});
  const profile = "record-reflection/1";
  const result = await runLibraryProfileRequest({profile, libraries: await supplied(profile), quantum: 8,
    compileOptions: {languageProfile: "classes-source/1"}, modules: [
      unit("app", `from typing import get_type_hints
from record_unit import Record
from base_unit import BaseName
print(get_type_hints(Record) == {'original': BaseName, 'own': Record})
Record.__module__ = 'base_unit'
print(get_type_hints(Record)['own'] is Record)
`, ["typing", "record_unit", "base_unit"]),
      unit("record_unit", `from __future__ import annotations
from base_unit import Base
class Record(Base):
    own: Record
`, ["base_unit"]),
      unit("base_unit", `from __future__ import annotations
class Base:
    original: BaseName
class BaseName:
    pass
`),
    ]});
  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.stdout, "True\nTrue\n");
  assert.equal(result.closed.objects, 0);
});
