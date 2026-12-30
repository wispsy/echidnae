import assert from "node:assert/strict";
import test from "node:test";
import {ModuleSession} from "./module-session.mjs";
import {compileSourceModules} from "./source-modules.mjs";
import {parseSource} from "./source-parser.mjs";

test("variadic type parameter errors select the declaration diagnostic", () => {
  const malformed = [
    ["def f[*Ts: int](): pass", "cannot use bound with TypeVarTuple"],
    ["def f[**P: int](): pass", "cannot use bound with ParamSpec"],
    ["type A[T, *T] = T", "duplicate type parameter 'T'"],
    ["type A[*Ts = *tuple[int] if True else tuple[str]] = Ts", "Expected ']'."],
    ["def f[*Ts = *tuple[int], T](): pass", "non-default type parameter 'T' follows default type parameter"],
  ];
  for (const languageProfile of ["core-source/1", "classes-source/1"]) {
    for (const [source, message] of malformed)
      assert.throws(() => parseSource(source, {languageProfile}), {code: "SYNTAX", message});
  }
});

const cases = [
  {name: "starred tuple default", result: "*tuple[int]", source: `
def compute():
    print("evaluating")
    return tuple[int]
type Alias[*Ts = *compute()] = Ts
parameter = Alias.__type_params__[0]
print(parameter.__default__)
print(parameter.__default__)
`},
  {name: "variadic type parameter default", result: "7", source: `
def compute():
    print("evaluating")
    return [7]
def read[**P = compute()]():
    return P
parameter = read()
print(parameter.__default__[0])
print(parameter.__default__[0])
`},
  {name: "class annotation", result: "{'row': [7]}", source: `
def compute():
    print("evaluating")
    return [7]
class Record:
    row: compute()
print(Record.__annotations__)
print(Record.__annotations__)
`},
  {name: "type alias", result: "[7]", source: `
def compute():
    print("evaluating")
    return [7]
class Record:
    type Row = compute()
print(Record.Row.__value__)
print(Record.Row.__value__)
`},
  {name: "generic alias using a lazy default", result: "list[int]", source: `
def compute():
    print("evaluating")
    return int
type Alias[T = compute()] = list[T]
print(Alias.__value__[()])
print(Alias.__value__[()])
`},
  {name: "parameterized type alias", result: "(T, [7])", source: `
def compute():
    print("evaluating")
    return [7]
class Record:
    type Row[T] = (T, compute())
print(Record.Row.__value__)
print(Record.Row.__value__)
`},
];

for (const {name, result, source} of cases) test(`a parked ${name} can finish, cancel or close without retaining roots`, async () => {
  const {registry} = await compileSourceModules([
    {name: "app", package: false, source, imports: [], notice: "Annotation ownership fixture"},
  ], {languageProfile: "classes-source/1"});
  try {
    for (const mode of ["finish", "cancel", "close"]) {
      const session = new ModuleSession(registry);
      let cancelled = false, output = "";
      const activation = session.start({shouldCancel: () => cancelled}, text => { output += text; });
      try {
        while (activation.advance(1).state === "parked") {
          session.memory.collect([], {cleanup: true});
          if (output === "evaluating\n" && mode !== "finish") {
            if (mode === "cancel") {
              cancelled = true;
              assert.throws(() => activation.advance(1), {code: "CANCELLED"});
            }
            break;
          }
        }
        assert.equal(output, mode === "finish" ? `evaluating\n${result}\n${result}\n` : "evaluating\n");
      } finally { session.close(); }
      const closed = session.stats();
      for (const key of ["bytes", "objects", "roots", "frames", "external"]) assert.equal(closed[key], 0, key);
    }
  } finally { registry.close(); }
});
