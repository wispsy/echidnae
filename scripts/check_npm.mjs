// Verify the exact public tarball and import it from an independent installation.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname, resolve} from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const packageRoot = resolve(root, "packages/javascript/echidnae-python");
const directory = resolve(root, "dist/npm");
mkdirSync(directory, {recursive: true});
function runNpm(args, options) {
  if (process.platform === "win32") {
    const cli = resolve(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js");
    return execFileSync(process.execPath, [cli, ...args], options);
  }
  return execFileSync("npm", args, options);
}
const [packed] = JSON.parse(runNpm(["pack", "--json", "--pack-destination", directory],
  {cwd: packageRoot, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"]}));
assert.equal(packed.name, "@echidnae/python");
const files = JSON.parse(readFileSync(resolve(packageRoot, "runtime-files.json"), "utf8"));
assert.deepEqual(packed.files.map(file => file.path).sort(),
  ["package.json", "index.mjs", "README.md", "LICENSE", ...files.map(name => "lib/" + name)].sort());
const temporary = mkdtempSync(resolve(tmpdir(), "echidnae-npm-"));
try {
  runNpm(["install", "--ignore-scripts", "--no-audit", "--no-fund", "--package-lock=false", resolve(directory, packed.filename)],
    {cwd: temporary, stdio: "inherit"});
  for (const name of files) {
    assert.deepEqual(readFileSync(resolve(temporary, "node_modules/@echidnae/python/lib", name)),
      readFileSync(resolve(root, "runtime", name)), name);
  }
  const proxySource = `
class Backing(dict):
    def get(self, key, default):
        return dict.get(self, key, default)
backing = Backing({"value": [7], "extra": [8]})
view = dict.keys(backing).mapping
match view:
    case {"value": [value], **rest} if value == 7:
        print(type(rest) is dict, list(rest), rest["extra"] is backing["extra"])
`;
  const dictionarySource = `
class Records(dict):
    def __missing__(self, key):
        self[key] = []
        return self[key]
records = Records.fromkeys(["work"], [])
records = Records(dict(records))
records["work"].append(7)
view = records.items()
copy = records.copy()
key, value = records.popitem()
records["extra"].append(8)
records.clear()
dict.__init__(copy, [("pair", 8)], keyword=9)
print(type(copy) is dict, key, copy[key] is value, value[0], len(view), copy["pair"], copy["keyword"])
`;
  const containersSource = `
work=["pending","retry","pending"]
records={"pending": 1,"retry": 2}
items=records.items()
print(work.remove("pending") is None, work)
print(records.keys().isdisjoint(work), items.isdisjoint([("retry", 3)]))
records["retry"]=3
print(items.isdisjoint([("retry", 3)]))
keys=records.keys()
expected={"retry":3,"done":4}
print(keys>={"retry"}, items==expected.items())
print(sorted(keys&expected), sorted(keys|expected), sorted(keys-expected))
print(sorted(items^expected.items()))
records["done"]=4
print(items>expected.items(), sorted(items^expected.items()))
alias=work
print(work.sort(key=lambda name: records[name], reverse=True) is None, alias is work, alias)
`;
  const frameCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/generator-frames.json"), "utf8"));
  const frameCase = frameCorpus.cases.find(item => item.id === "frame-mapping-composed-installed-report");
  assert.ok(frameCase, "Installed frame-local mapping fixture is missing");
  const patternCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/pattern-matching.json"), "utf8"));
  const patternCases = ["mapping-pattern-composed-installed-report", "pattern-eligibility-composed-installed-report"].map(id => {
    const item = patternCorpus.cases.find(candidate => candidate.id === id);
    assert.ok(item, "Installed pattern fixture is missing: " + id);
    return item;
  });
  const formattingCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/formatting.json"), "utf8"));
  const formattingCases = [
    "ascii-composed-installed-report",
    "format-composed-installed-report",
    "format-integer-composed-installed-report",
    "format-character-composed-installed-report",
    "format-fixed-core-installed-report",
    "format-fixed-composed-installed-report",
    "format-general-core-installed-report",
    "format-general-composed-installed-report",
    "format-implicit-float-installed-report",
    "complex-display-installed-report",
    "format-complex-installed-report",
    "fstring-core-installed-report",
    "fstring-owned-installed-report",
    "str-format-core-installed-report",
    "str-format-owned-installed-report",
    "str-format-refinements-core-installed-report",
    "str-format-refinements-owned-installed-report",
    "display-formats-core-installed-report",
    "display-formats-owned-installed-report",
  ].map(id => {
    const item = formattingCorpus.cases.find(candidate => candidate.id === id);
    assert.ok(item, "Installed formatting fixture is missing: " + id);
    return item;
  });
  const syntaxCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/syntax-errors.json"), "utf8"));
  const constructedTracebacks = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/traceback-construction.json"), "utf8")).cases;
  const tracebackCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/traceback-chains.json"), "utf8"));
  const tracebackMessages = tracebackCorpus.cases.filter(item => item.stage === "LA552");
  assert.ok(tracebackMessages.length, "Installed native traceback chain fixtures are missing");
  const coroutineCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/coroutines.json"), "utf8"));
  const asyncIteration = coroutineCorpus.cases.filter(item =>
    coroutineCorpus.implemented_stages.includes(item.stage) &&
    ["async-for-", "async-builtins-", "async-comprehension-", "async-generator-", "async-coroutine-"].some(prefix => item.id.startsWith(prefix)));
  assert.ok(asyncIteration.length, "Installed async iteration fixtures are missing");
  const originCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/coroutine-origins.json"), "utf8"));
  const originCases = originCorpus.cases.filter(item => originCorpus.implemented_stages.includes(item.stage));
  assert.ok(originCases.length, "Installed coroutine origin fixtures are missing");
  const generatorCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/generators.json"), "utf8"));
  const delegatedThrows = generatorCorpus.cases.filter(item => item.stage === "LA564");
  assert.ok(delegatedThrows.length, "Installed delegated throw fixtures are missing");
  const groupCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/exception-groups.json"), "utf8"));
  const exceptionGroups = groupCorpus.cases.filter(item => groupCorpus.implemented_stages.includes(item.stage));
  assert.ok(exceptionGroups.length, "Installed exception group fixtures are missing");
  const syntaxCases = [
    "fstring-diagnostic-installed-report",
    "fstring-diagnostic-grammar-installed-report",
    "fstring-diagnostic-unicode-installed-report",
    "fstring-diagnostic-lexer-installed-report",
    "fstring-diagnostic-literals-installed-report",
    "fstring-diagnostic-grouped-installed-report",
    "fstring-diagnostic-conditional-installed-report",
    "fstring-diagnostic-precedence-installed-report",
  ].map(id => {
    const item = syntaxCorpus.cases.find(candidate => candidate.id === id);
    assert.ok(item, "Installed formatted-string diagnostic fixture is missing: " + id);
    return item;
  });
  const abcCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/pattern-abcs.json"), "utf8"));
  const abcCase = abcCorpus.cases.find(item => item.id === "abc-pattern-composed-installed-report");
  assert.ok(abcCase, "Installed pattern ABC fixture is missing");
  const rgbSource = "from colorsys import hsv_to_rgb, rgb_to_hsv\n"
    + "print(rgb_to_hsv(0.125, 0.375, 0.75), hsv_to_rgb(0.75, 0.5, 1.0))\n";
  const templateSource = readFileSync(resolve(root, "examples/interpreter_template_report.py"), "utf8");
  const templateOutput = "Inventory\n'caf\\xe9': 0007 (total=7)\n";
  const annotationSource = readFileSync(resolve(root, "examples/interpreter_annotation_report.py"), "utf8");
  const annotationOutput = "[('total', 7), ('unit', 'ms')]\n0007 ms\nTrue True\nTrue ['field']\n"
    + "tuple[int, ...] (7, 11) True\nSampleRow | None True\ntuple[T, ...] | None True\nSeries[int] tuple[int, ...] | None\n";
  const typeParameterSource = readFileSync(resolve(root, "examples/interpreter_type_parameter_report.py"), "utf8");
  const typeParameterOutput = "True True True\nSeries[int] tuple[int, str, ...] tuple[bool, str, ...]\n(7, 'ms') True\nTrue True\n";
  const genericClassSource = readFileSync(resolve(root, "examples/interpreter_generic_class_report.py"), "utf8");
  const genericClassOutput = "[7, 11] True\nTrue\nTrue\n[2, 4] True\nTrue True\n";
  const variadicSource = readFileSync(resolve(root, "examples/interpreter_variadic_type_parameter_report.py"), "utf8");
  const annotationCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/annotations.json"), "utf8"));
  const nestedVariadic = annotationCorpus.cases.find(item => item.id === "installed-nested-variadic-defaults");
  assert.ok(nestedVariadic, "Installed nested variadic fixture is missing");
  const forwardedVariadic = annotationCorpus.cases.find(item => item.id === "installed-variadic-alias-forwarding");
  assert.ok(forwardedVariadic, "Installed variadic forwarding fixture is missing");
  const paramSpecClass = annotationCorpus.cases.find(item => item.id === "installed-paramspec-class");
  assert.ok(paramSpecClass, "Installed ParamSpec class fixture is missing");
  const tuplePackClass = annotationCorpus.cases.find(item => item.id === "installed-typevartuple-class");
  assert.ok(tuplePackClass, "Installed TypeVarTuple class fixture is missing");
  const mixedClassPacks = annotationCorpus.cases.filter(item => item.id.startsWith("mixed-typevartuple-class-"));
  assert.ok(mixedClassPacks.length, "Installed mixed TypeVarTuple class fixtures are missing");
  const variadicOutput = "7 True\nTrue True\nFalse ['Items', 'Signature']\nTrue True\ntuple[int] True\n"
    + "P.args P.kwargs\nTrue True\nTrue False False\n" + "*tuple[int, str] True True\nTrue\n"
    + "tuple[int, bool, str] True\nTrue True\n" + nestedVariadic.stdout;
  const annotationlibCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/annotationlib.json"), "utf8"));
  const annotationlibCases = annotationlibCorpus.cases.filter(item => item.id.startsWith("installed-"));
  assert.ok(annotationlibCases.length, "Installed annotation fixtures are missing");
  const recipeReports = ["itertools-recipes", "record-tools", "operator-practical"].map(name => {
    const {suite, cases} = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter", name + ".json"), "utf8"));
    return [suite, cases.map(item => item.example ?
      {...item, source: readFileSync(resolve(root, "examples", item.example), "utf8")} : item)];
  });
  const mathCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/math-real.json"), "utf8"));
  const mathCases = ["sqrt-finite-and-negative-zero", "floor-ceil-finite-and-exact-integers",
    "installed-math-real-report", "installed-math-real-screening", "sqrt-negative-input", "ceil-nan"].map(id => {
    const fixture = mathCorpus.cases.find(item => item.id === id);
    assert.ok(fixture, "Installed math fixture is missing: " + id);
    return fixture.example ? {...fixture, source: readFileSync(resolve(root, "examples", fixture.example), "utf8")} : fixture;
  });
  const jsonCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/json-basic.json"), "utf8"));
  const jsonCases = ["installed-json-basic-report", "installed-json-decoder-hooks", "loads-trailing-comma-array"].map(id => {
    const fixture = jsonCorpus.cases.find(item => item.id === id);
    assert.ok(fixture, "Installed JSON fixture is missing: " + id);
    return fixture.example ? {...fixture, source: readFileSync(resolve(root, "examples", fixture.example), "utf8")} : fixture;
  });
  const randomCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/random-seeded.json"), "utf8"));
  const randomCase = randomCorpus.cases.find(item => item.id === "installed-random-seeded-report");
  assert.ok(randomCase, "Installed seeded random fixture is missing");
  const valueCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/value-families.json"), "utf8"));
  const curriculum = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/intermediate-curriculum.json"), "utf8"));
  const rangeCases = curriculum.cases.filter(item => ["LA-780", "LA-785"].includes(item.stage)).map(item =>
    item.example ? {...item, source: readFileSync(resolve(root, "examples", item.example), "utf8")} : item);
  const valueFamilyCases = ["bytearray-composed-installed-report", "bytearray-resize-installed-report",
    "bytearray-copy-live-export-and-independent-storage", "bytearray-extend-view-and-export-guards",
    "bytearray-slice-installed-report", "bytearray-extend-general-installed-report",
    "bytearray-slice-general-installed-report", "bytearray-delete-installed-report",
    "view-slice-write-installed-report", "set-update-installed-report", "set-union-installed-report",
    "set-isdisjoint-installed-report", "set-containment-installed-report", "set-intersection-installed-report",
    "set-difference-installed-report", "set-symmetric-difference-installed-report", "set-pop-installed-report",
    "bytearray-inplace-installed-report", "view-context-installed-report",
    "binary-hex-installed-report", "binary-fromhex-installed-report", "binary-translation-installed-report",
    "binary-join-installed-report", "binary-affix-installed-report", "binary-trim-installed-report",
    "binary-split-installed-report", "binary-ascii-classification-installed-report",
    "binary-case-installed-report",
    "binary-padding-installed-report",
    "binary-lines-installed-report",
    "binary-search-installed-report",
    "binary-replace-installed-report",
    "binary-decode-policy-installed-report",
    "binary-encode-policy-installed-report", "codec-escapes-installed-report", "decode-text-buffer-installed-report"].map(id => {
    const fixture = valueCorpus.cases.find(item => item.id === id);
    assert.ok(fixture, "Installed value-family fixture is missing: " + id);
    return fixture.example ? {...fixture, source: readFileSync(resolve(root, "examples", fixture.example), "utf8")} : fixture;
  });
  const containersCorpus = JSON.parse(readFileSync(resolve(root, "tests/fixtures/interpreter/practical-containers.json"), "utf8"));
  const textCases = containersCorpus.cases.filter(({id}) => id.startsWith("text-") && id.endsWith("-installed-report"));
  assert.ok(textCases.length, "Installed text fixtures are missing");
  const nativeViewCase = containersCorpus.cases.find(item => item.id === "dict-view-large-live-native");
  assert.ok(nativeViewCase, "Installed native view fixture is missing");
  const layoutPath = process.argv[2];
  const layoutPrograms = layoutPath ? JSON.parse(readFileSync(layoutPath, "utf8")) : null;
  if (layoutPrograms) assert.deepEqual(layoutPrograms.map(item => item.id).sort(),
    ["grid-layout:original", "grid-layout:reduced"]);
  const layoutHelper = layoutPrograms
    ? readFileSync(resolve(root, "runtime/layout-qualification.mjs"), "utf8") : "";
  const renderer = layoutPath ? JSON.parse(readFileSync(layoutPath.replace(/\.json$/, ".renderer.json"), "utf8")) : null;
  const rendererHelper = renderer
    ? readFileSync(resolve(root, "runtime/renderer-qualification.mjs"), "utf8") : "";
  writeFileSync(resolve(temporary, "check.mjs"), `
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compileProfileSource, compileSelectedModules, libraryProfile, verifyLibraries, ModuleSession, runSourceRequest} from '@echidnae/python';
${layoutHelper}
for (const item of ${JSON.stringify(layoutPrograms ?? [])}) {
  const profile = 'spatial-ui-layout/1';
  const libraries = libraryProfile(profile).modules.map(({name, package: isPackage, imports, source, notice}) => ({
    name, package: isPackage, imports,
    source: readFileSync(new URL('./node_modules/@echidnae/python/lib/' + source.path, import.meta.url), 'utf8'),
    notice: readFileSync(new URL('./node_modules/@echidnae/python/lib/' + notice.path, import.meta.url), 'utf8'),
  }));
  const {registry} = await compileProfileSource(item.source, {languageProfile: 'classes-source/1', profile, libraries});
  try {
    const session = new ModuleSession(registry);
    const layout = await qualifyLayout(session, item.layout_entries, {maxSteps: 100000, maxWork: 100000000});
    assert.equal(layout.stdout, item.stdout, item.id);
    assert.equal(layout.cancelled, true);
    assert.equal(layout.measurements.length, item.layout_entries + 1);
    const closed = session.stats();
    for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(closed[key], 0, key);
  } finally {
    registry.close();
  }
  const ordinary = await compileProfileSource(item.source + 'layout_observations()\\n',
    {languageProfile: 'classes-source/1', profile, libraries});
  const ordinarySession = new ModuleSession(ordinary.registry);
  let output = '';
  try {
    ordinarySession.run({maxSteps: 100000, maxWork: 100000000}, text => { output += text; });
    assert.equal(output, item.stdout, item.id);
  } finally {
    ordinarySession.close();
    ordinary.registry.close();
    for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(ordinarySession.stats()[key], 0, key);
  }
}
${rendererHelper}
const renderer = ${JSON.stringify(renderer)};
if (renderer) {
  const base = new URL('./node_modules/@echidnae/python/lib/', import.meta.url);
  const libraries = libraryProfile('spatial-ui-renderer/1').modules.map(({name, package: isPackage, imports, source, notice}) => ({
    name, package: isPackage, imports, source: readFileSync(new URL(source.path, base), 'utf8'),
    notice: readFileSync(new URL(notice.path, base), 'utf8'),
  }));
  const reports = await replayRenderers(renderer, libraries, {verifyLibraries, compileSelectedModules, ModuleSession, qualifyLayout});
  const expected = new Map(renderer.flatMap(workload => workload.cases.map(item => [item.id, workload.expected])));
  assert.deepEqual(reports.map(item => item.id).sort(), [...expected.keys()].sort());
  for (const item of reports) assert.deepEqual(item.output, expected.get(item.id), item.id);
  console.log('Installed npm ordinary, responsive, table and ASGI lifespan workloads matched CPython for both variants');
}
const result = await runSourceRequest({modules: [{name:'app', package:false, imports:[], notice:'Installed package fixture', source:'print(sorted([3, 1, 2]))\\n'}]});
assert.equal(result.ok, true, JSON.stringify(result.error));
assert.equal(result.stdout, '[1, 2, 3]\\n');
assert.equal(result.closed.bytes, 0);
const text = await runSourceRequest({modules: [{
  name: 'app', package: false, imports: [], notice: 'Installed text pipeline fixture',
  source: 'line="!😀:old,old!!".lstrip("!").rstrip("!").strip()\\n'
    + 'start=line.find(":")\\n'
    + 'print(start, " / ".join(line[start+1:].replace("old","new",count=1).split(",")))\\n'
}]});
assert.equal(text.ok, true, JSON.stringify(text.error));
assert.equal(text.stdout, '1 new / old\\n');
for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(text.closed[key], 0, key);
const proxy = await runSourceRequest({
  modules: [{name:'app', package:false, imports:[], notice:'Installed package fixture', source:${JSON.stringify(proxySource)}}],
  compileOptions: {languageProfile: 'classes-source/1'}
});
assert.equal(proxy.ok, true, JSON.stringify(proxy.error));
assert.equal(proxy.stdout, "True ['extra'] True\\n");
for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(proxy.closed[key], 0, key);
const dictionary = await runSourceRequest({
  modules: [{name:'app', package:false, imports:[], notice:'Installed dictionary fixture', source:${JSON.stringify(dictionarySource)}}],
  compileOptions: {languageProfile: 'classes-source/1'}
});
assert.equal(dictionary.ok, true, JSON.stringify(dictionary.error));
assert.equal(dictionary.stdout, 'True work True 7 0 8 9\\n');
for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(dictionary.closed[key], 0, key);
for (const languageProfile of ['core-source/1', 'classes-source/1']) {
  const containers = await runSourceRequest({
    modules: [{name:'app', package:false, imports:[], notice:'Installed container fixture', source:${JSON.stringify(containersSource)}}],
    compileOptions: {languageProfile}
  });
  assert.equal(containers.ok, true, JSON.stringify(containers.error));
  assert.equal(containers.stdout, "True ['retry', 'pending']\\nFalse True\\nFalse\\n"
    + "True False\\n['retry'] ['done', 'pending', 'retry'] ['pending']\\n"
    + "[('done', 4), ('pending', 1)]\\nTrue [('pending', 1)]\\nTrue True ['retry', 'pending']\\n");
  for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(containers.closed[key], 0, key);
  const nativeViews = await runSourceRequest({
    modules: [{name:'app', package:false, imports:[], notice:'Installed native views fixture', source:${JSON.stringify(nativeViewCase.source)}}],
    compileOptions: {languageProfile},
    options: {maxWork: 4000000}
  });
  assert.equal(nativeViews.ok, true, JSON.stringify(nativeViews.error));
  assert.equal(nativeViews.stdout, ${JSON.stringify(nativeViewCase.stdout)});
  for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(nativeViews.closed[key], 0, key);
}
for (const {id, source, stdout, error_type, error_frames, expected_notes, profiles = ['classes-source/1']} of ${JSON.stringify([frameCase, ...textCases, ...patternCases, ...formattingCases, ...syntaxCases, ...constructedTracebacks, ...asyncIteration, ...delegatedThrows, ...exceptionGroups])}) {
  for (const languageProfile of profiles) {
    const observation = await runSourceRequest({
      modules: [{name:'app', package:false, imports:[], notice:'Installed source fixture', source}],
      compileOptions: {languageProfile}
    });
    const label = id + ' (' + languageProfile + ')';
    assert.equal(observation.ok, !error_type, label + ': ' + JSON.stringify(observation.error));
    assert.equal(observation.stdout, stdout, label);
    if (error_type) assert.equal(observation.error.type, error_type, label);
    if (expected_notes) assert.deepEqual(observation.error.notes, expected_notes, label);
    if (error_frames) assert.deepEqual(observation.error.traceback.map(frame =>
      ({function: frame.function, line: frame.location.span[0]})), error_frames, label);
    for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(observation.closed[key], 0, label + ': ' + key);
  }
}
for (const fixture of ${JSON.stringify(tracebackMessages)}) {
  const result = await runSourceRequest({
    modules: [{name: 'app', package: false, imports: [], notice: 'Installed traceback fixture', source: fixture.source}],
    compileOptions: {languageProfile: 'classes-source/1'}
  });
  assert.equal(result.ok, false, fixture.id);
  assert.equal(result.error.type, fixture.error_type, fixture.id);
  assert.equal(result.stdout, fixture.stdout, fixture.id);
  assert.deepEqual(result.error.predecessor, fixture.predecessor, fixture.id);
  const frames = trace => trace.map(frame => ({function: frame.function, line: frame.location.span[0]}));
  assert.deepEqual(frames(result.error.traceback), fixture.error_frames, fixture.id);
  assert.deepEqual(result.error.chain.map(prior => ({...prior, frames: frames(prior.frames)})), fixture.chain, fixture.id);
  for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(result.closed[key], 0, fixture.id + ': ' + key);
}
const abcProfile = 'pattern-abcs/1';
const libraryAsset = path => readFileSync(new URL('lib/' + path, import.meta.resolve('@echidnae/python')), 'utf8');
const loadLibraries = profile => libraryProfile(profile).modules.map(({name, package: package_, imports, source, notice}) =>
  ({name, package: package_, imports, source: libraryAsset(source.path), notice: libraryAsset(notice.path)}));
const selectedReports = ${JSON.stringify([...recipeReports, ["math-real/1", mathCases], ["json-basic/1", jsonCases],
  ["random-seeded/1", [randomCase]], ["core-only/1", [...valueFamilyCases, ...rangeCases]]])};
for (const [profile, fixtures] of selectedReports) {
  const libraries = loadLibraries(profile);
  for (const fixture of fixtures) {
    for (const languageProfile of fixture.profiles ?? ['classes-source/1']) {
      const {registry} = await compileProfileSource(fixture.source, {languageProfile, profile, libraries});
      const session = new ModuleSession(registry);
      let output = '';
      const limits = fixture.id === 'installed-json-basic-report' ? {maxSteps: 15000, maxWork: 2500000} : {};
      const run = () => session.run(limits, text => { output += text; });
      try {
        if (fixture.error_type) assert.throws(run, {name: fixture.error_type, message: fixture.error_message}, fixture.id);
        else run();
        assert.equal(output, fixture.stdout, fixture.id);
      } finally { session.close(); registry.close(); }
      for (const key of ['bytes', 'objects', 'roots', 'frames', 'external'])
        assert.equal(session.stats()[key], 0, fixture.id + ': ' + key);
    }
  }
}
const originProfile = ${JSON.stringify(originCorpus.library_profile)};
const originLibraries = loadLibraries(originProfile);
for (const {id, source, stdout} of ${JSON.stringify(originCases)}) {
  const {registry} = await compileProfileSource(source, {
    languageProfile: 'classes-source/1', profile: originProfile, libraries: originLibraries
  });
  const session = new ModuleSession(registry);
  let output = '';
  try { session.run({}, text => { output += text; }); }
  finally { session.close(); registry.close(); }
  assert.equal(output, stdout, id);
  for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(session.stats()[key], 0, id + ': ' + key);
}
const abcOptions = {languageProfile: 'classes-source/1'};
const abc = await compileProfileSource(${JSON.stringify(abcCase.source)}, {...abcOptions, profile: abcProfile,
  libraries: loadLibraries(abcProfile)});
const abcSession = new ModuleSession(abc.registry);
let abcOutput = '';
try {
  abcSession.run({maxWork: 10000000}, text => { abcOutput += text; });
  assert.equal(abcOutput, ${JSON.stringify(abcCase.stdout)});
} finally { abcSession.close(); abc.registry.close(); }
for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(abcSession.stats()[key], 0, key);
const reduced = await compileProfileSource('from collections.abc import Mapping', abcOptions);
const reducedSession = new ModuleSession(reduced.registry);
try { assert.throws(() => reducedSession.run(), {name: 'ImportError'}); }
finally { reducedSession.close(); reduced.registry.close(); }
for (const {id, source, stdout} of ${JSON.stringify(annotationlibCases)}) {
  const annotationlib = await compileProfileSource(source, {
    ...abcOptions, profile: 'annotationlib/1', libraries: loadLibraries('annotationlib/1')
  });
  const session = new ModuleSession(annotationlib.registry);
  let output = '';
  try { session.run({}, text => { output += text; }); }
  finally { session.close(); annotationlib.registry.close(); }
  assert.equal(output, stdout, id);
  for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(session.stats()[key], 0, key);
}
for (const languageProfile of ['core-source/1', 'classes-source/1']) {
  const profile = 'colorsys-hsv/1', libraries = loadLibraries(profile);
  const options = {languageProfile, profile, libraries};
  const rgb = await compileProfileSource(${JSON.stringify(rgbSource)}, options);
  const session = new ModuleSession(rgb.registry);
  let stdout = '';
  try {
    session.run({}, text => { stdout += text; });
    assert.equal(stdout, '(0.6, 0.8333333333333334, 0.75) (0.75, 0.5, 1.0)\\n');
  } finally { session.close(); rgb.registry.close(); }
  for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(session.stats()[key], 0, key);
  const omitted = await compileProfileSource('from colorsys import rgb_to_hls', options);
  const omittedSession = new ModuleSession(omitted.registry);
  try { assert.throws(() => omittedSession.run(), {name: 'ImportError'}); }
  finally { omittedSession.close(); omitted.registry.close(); }
  const [record] = libraries;
  await assert.rejects(compileProfileSource('print(1)', {...options, libraries: [{...record, source: record.source.slice(1)}]}),
    {code: 'LIBRARY_INTEGRITY'});
  const templateProfile = 'templatelib/1';
  const reports = [[${JSON.stringify(templateSource)}, ${JSON.stringify(templateOutput)}],
    [${JSON.stringify(typeParameterSource)}, ${JSON.stringify(typeParameterOutput)}],
    [${JSON.stringify(forwardedVariadic.source)}, ${JSON.stringify(forwardedVariadic.stdout)}]];
  if (languageProfile === 'classes-source/1')
    reports.push([${JSON.stringify(annotationSource)}, ${JSON.stringify(annotationOutput)}],
      [${JSON.stringify(genericClassSource)}, ${JSON.stringify(genericClassOutput)}],
      [${JSON.stringify(variadicSource)}, ${JSON.stringify(variadicOutput)}],
      [${JSON.stringify(paramSpecClass.source)}, ${JSON.stringify(paramSpecClass.stdout)}],
      [${JSON.stringify(tuplePackClass.source)}, ${JSON.stringify(tuplePackClass.stdout)}],
      ...${JSON.stringify(mixedClassPacks.map(({source, stdout}) => [source, stdout]))});
  for (const [source, expected] of reports) {
    const compiled = await compileProfileSource(source, {
      languageProfile, profile: templateProfile, libraries: loadLibraries(templateProfile)
    });
    const reportSession = new ModuleSession(compiled.registry);
    let report = '';
    try {
      reportSession.run({}, text => { report += text; });
      assert.equal(report, expected);
    } finally { reportSession.close(); compiled.registry.close(); }
    for (const key of ['bytes', 'objects', 'roots', 'frames', 'external']) assert.equal(reportSession.stats()[key], 0, key);
  }
}
console.log('Installed @echidnae/python executed new Python source');
`);
  execFileSync(process.execPath, [resolve(temporary, "check.mjs")], {cwd: temporary, stdio: "inherit"});
} finally { rmSync(temporary, {recursive: true, force: true}); }
writeFileSync(resolve(directory, "package-receipt.json"), JSON.stringify(packed, null, 2) + "\n");
console.log(`Verified ${packed.files.length} tarball files, ${packed.integrity}`);
