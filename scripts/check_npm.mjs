// Verify the exact public tarball and import it from an independent installation.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const packageRoot = resolve(root, "packages/javascript/echidnae-python");
const directory = resolve(root, "dist/npm");
mkdirSync(directory, {recursive: true});
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const [packed] = JSON.parse(execFileSync(npm, ["pack", "--json", "--pack-destination", directory],
  {cwd: packageRoot, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"]}));
assert.equal(packed.name, "@echidnae/python");
const files = JSON.parse(readFileSync(resolve(packageRoot, "runtime-files.json"), "utf8"));
assert.deepEqual(packed.files.map(file => file.path).sort(),
  ["package.json", "index.mjs", "README.md", "LICENSE", ...files.map(name => "lib/" + name)].sort());
const temporary = mkdtempSync(resolve(tmpdir(), "echidnae-npm-"));
try {
  execFileSync(npm, ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--package-lock=false", resolve(directory, packed.filename)],
    {cwd: temporary, stdio: "inherit"});
  for (const name of files) {
    assert.deepEqual(readFileSync(resolve(temporary, "node_modules/@echidnae/python/lib", name)),
      readFileSync(resolve(root, "runtime", name)), name);
  }
  writeFileSync(resolve(temporary, "check.mjs"), `
import assert from 'node:assert/strict';
import {runSourceRequest} from '@echidnae/python';
const result = await runSourceRequest({modules: [{name:'app', package:false, imports:[], notice:'Installed package fixture', source:'print(sorted([3, 1, 2]))\\n'}]});
assert.equal(result.ok, true, JSON.stringify(result.error));
assert.equal(result.stdout, '[1, 2, 3]\\n');
assert.equal(result.closed.bytes, 0);
console.log('Installed @echidnae/python executed new Python source');
`);
  execFileSync(process.execPath, [resolve(temporary, "check.mjs")], {cwd: temporary, stdio: "inherit"});
} finally { rmSync(temporary, {recursive: true, force: true}); }
writeFileSync(resolve(directory, "package-receipt.json"), JSON.stringify(packed, null, 2) + "\n");
console.log(`Verified ${packed.files.length} tarball files, ${packed.integrity}`);
