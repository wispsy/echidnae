import assert from "node:assert/strict";
import test from "node:test";
import {ModuleSession} from "./module-session.mjs";
import {compileSourceModules} from "./source-modules.mjs";

test("template repr retains its owned fields through parking, cancellation and close", async () => {
  const source = `
class Item:
    def __repr__(self):
        print("entered")
        held = [8]
        return str(held[0])
item = Item()
value = t"<{item} {1}>"
print(value)
`;
  const {registry} = await compileSourceModules([
    {name: "app", package: false, source, imports: [], notice: "Template ownership fixture"},
  ], {languageProfile: "classes-source/1"});
  try {
    for (const mode of ["finish", "cancel", "close"]) {
      const session = new ModuleSession(registry);
      let cancelled = false, output = "";
      const activation = session.start({shouldCancel: () => cancelled}, text => { output += text; });
      try {
        while (activation.advance(1).state === "parked") {
          session.memory.collect([], {cleanup: true});
          if (output === "entered\n" && mode !== "finish") {
            if (mode === "cancel") {
              cancelled = true;
              assert.throws(() => activation.advance(1), {code: "CANCELLED"});
            }
            break;
          }
        }
        assert.equal(output, mode === "finish"
          ? "entered\nTemplate(strings=('<', ' ', '>'), interpolations=(Interpolation(8, 'item', None, ''), Interpolation(1, '1', None, '')))\n"
          : "entered\n");
      } finally { session.close(); }
      const closed = session.stats();
      for (const key of ["bytes", "objects", "roots", "frames", "external"]) assert.equal(closed[key], 0, key);
    }
  } finally { registry.close(); }
});
