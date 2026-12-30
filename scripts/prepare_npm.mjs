// Stage the reviewed runtime closure without a bundler or external dependencies.
import {readFile, mkdir, rm, copyFile} from "node:fs/promises";
import {dirname, resolve} from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const target = resolve(root, "packages/javascript/echidnae-python");
const names = JSON.parse(await readFile(resolve(target, "runtime-files.json"), "utf8"));
if (!Array.isArray(names) || !names.length || new Set(names).size !== names.length ||
    names.some(name => typeof name !== "string" || !/^(?:licenses\/|library\/(?:(?:collections|html|importlib|spatial_ui|string|urllib)\/)?)?[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(name))) {
  throw new Error("Invalid runtime publication allowlist");
}
for (const name of names.filter(name => name.endsWith(".mjs"))) {
  const source = await readFile(resolve(root, "runtime", name), "utf8");
  for (const match of source.matchAll(/\bfrom\s+["']\.\/([^"']+)["']/g)) {
    if (!names.includes(match[1])) throw new Error("Unrecorded runtime import: " + match[1]);
  }
}
await rm(resolve(target, "lib"), {recursive: true, force: true});
for (const name of names) {
  const path = resolve(target, "lib", name);
  await mkdir(dirname(path), {recursive: true});
  await copyFile(resolve(root, "runtime", name), path);
}
console.error(`Prepared ${names.length} runtime files for @echidnae/python`);
