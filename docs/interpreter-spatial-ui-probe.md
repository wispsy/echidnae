# Spatial UI renderer prerequisites

The selected downstream workload is `spatial_ui.html` plus
`spatial_ui.render` at [Spatial UI 0.2.1](https://github.com/wispsy/spatial-ui/tree/c9145b1bf3ba5556c91633f76e55ab7b74cfa386).
The pinned upstream `tests/test_templates.py` passed all ten tests on
CPython 3.14.7 from a freshly built, isolated wheel. It exercises nested
templates, escaping and attributes, grid placement and failure paths.
The wheel has no declared runtime dependencies. The fixture remains in
the upstream checkout with its MIT notice.

| Pinned input | SHA-256 |
| --- | --- |
| `LICENSE` | `4395db4fa2baa1f061d6f9f47ae36cdeafca8d76ffd6a341e24bb3abb5f66720` |
| `src/spatial_ui/templates.py` | `c73ddb12bd785e0a1852df980723ee5348ea1cc3a9daec5d20c3a465bea13dd0` |
| `tests/test_templates.py` | `eb620aef240cca8f47e3878a97af4e2e3f7098f460f482ed783b0d5cf9195448` |

The Node and Chromium probes take source bytes directly from that Git object
and agree on all 16 outcomes. The package entry compiles and first stops at
`importlib.metadata.version` on line 3. With deferred annotations and Ellipsis
admitted, `rendering.py` compiles and first stops at its `secrets` import
on line 3. Selected generic aliases, unions and lazy `type`
declarations now admit the alias sites in `templates.py:100` and
`layout.py:84`. The template module first stops at its explicit `re` import
on line 3. The original geometry and motion modules run in
`spatial-ui-records/1` with selected dataclass construction. Independent
module-only probes stop at undeclared imports. Layout reaches `math`, forms
reaches `collections.abc`, and live bindings require the REST and JSON
closure. The import probes retain the boundaries for regular expressions,
HTML parsing and escaping, URL parsing, UUIDs, package metadata and
`collections.abc.Callable`.

| Order | Required slice | Concrete use |
| --- | --- | --- |
| 1 | Selected dataclass and collection contracts. | `dataclass-records/1` selects ordinary direct-base records with ordered fields, defaults and factories, frozen writes and deletes, slots and explicit `__post_init__` calls. `spatial-ui-records/1` exercises original geometry and motion with the upstream MIT notice. Live binding and callable annotation dependencies remain under [#126](https://github.com/wispsy/echidnae/issues/126). |
| 2 | Selected text and parser APIs. | `renderer-text/1` selects the measured allowlists and marker expressions, HTML fragment callbacks with selected character references and escaping, and string URL splitting with component access and failures. It runs composed text checks independently of the package closure. [#126](https://github.com/wispsy/echidnae/issues/126) |
| 3 | Explicit package closure and token sources. | `importlib.metadata.version("spatial-ui")`, `uuid.uuid4().hex` and `secrets.token_urlsafe(24)` require explicit reviewed inputs or host contracts. Map the package entry's server, ASGI, table and binding imports when selecting the original and reduced workloads. [#128](https://github.com/wispsy/echidnae/issues/128) |

The closure inspection follows the original package initializer as well as the
template and renderer modules. It finds 14 local modules and records the
lexical imports, source hashes, package files and MIT notice. The package
initializer reaches server and ASGI code even for a renderer-only entry point.
Both server integrations load `static/runtime.js` and `static/live.js` at
startup. `demo.css` and `py.typed` are separately listed package files. The
`spatial-ui-metadata/1` profile supplies `spatial-ui` version `0.2.1` under its
normalized distribution names and reports missing distributions explicitly.
The metadata cases match the pinned wheel under CPython 3.14.7.

The original-wheel workload compares grid CSS, escaped markup, motion
attributes and callback identity. It supplies explicit fixture UUID and token
sequences, verifies missing-input errors and checks that the scoped inputs are
restored after rendering. It also checks the original live configuration
constructor and retry-bound failure under CPython.

The pinned Shimify source-closure attempt reports `SHIM101` for
`collections.abc` and `SHIM113` for the server/ASGI resource reads. The
package metadata request is declared in the reduction command. The two
resource reads use computed `.js` names and `read_bytes()`, while Shimify's
current resource profile admits literal `.txt` paths and `read_text()`.
The linked whole-class attempt also refuses the graph with `SHIM420`.
Original and reduced interpreter execution, including the installed offline
renderer, remains open under [LA-446](https://github.com/wispsy/echidnae/issues/1497).

The renderer reads `Template.values`, `strings` and `interpolations`, checks
`conversion` and `format_spec`, and compares Template identity through
`isinstance`. The [template profile](interpreter-templates.md) qualifies
these prerequisites. The [annotation example](../examples/interpreter_annotation_report.py)
qualifies a class decorator reading ordered deferred fields, a method
reading its late-bound signature and composed type aliases with forward
references and unions. The downstream workload is still blocked by
the prerequisites above. The
[type parameter report](../examples/interpreter_type_parameter_report.py)
qualifies bounds, constraints and defaults independently of Spatial UI.
Full HTML parsing, browser adapters, package
initialization and original/reduced workload acceptance retain their separate
checks.

The text profile admits the exact Spatial UI key, data/ARIA, form and REST
allowlist patterns through `fullmatch`. Slot markers also use `search`,
`finditer` and numbered group access. The HTML parser covers start, end and
self-closing tags, ordered attributes, data, comments and declarations in the
measured fragments with `convert_charrefs=True`. The selected entity set is
the common markup characters, nonbreaking space, copyright, selected URL
separators and numeric references. Raw-text elements, other entity families,
malformed HTML recovery and the complete `HTMLParser` API retain their library
scope. `urlsplit` covers string components, optional fragment splitting,
host/user information, bracketed hosts and port failures. [#126](https://github.com/wispsy/echidnae/issues/126)

```sh
python scripts/probe_spatial_ui.py /path/to/spatial-ui --report build/spatial-ui-node.json
python scripts/probe_spatial_ui.py /path/to/spatial-ui --target browser --report build/spatial-ui-browser.json
python scripts/probe_spatial_ui.py /path/to/spatial-ui --closure --report build/spatial-ui-closure.json
python scripts/qualify_spatial_ui_renderer.py /path/to/spatial-ui /path/to/installed-wheel /path/to/shimify --report build/spatial-ui-renderer.json
```


### Offline live record

The `spatial-ui-live/1` profile adapts the pinned live declarations with
a count-only UTF-8 size check. It uses the same strict encoding validation
as `str.encode` and can reject an oversized declaration before allocating a
binary value. It provides selected REST and form declarations, the existing
bounded path regex, and compact UTF-8 JSON output.
The [live record corpus](../tests/fixtures/interpreter/spatial-ui-live.json)
compares construction and retry-limit rejection with the original Spatial UI
0.2.1 wheel. It also checks the finite JSON output independently.

The [composed declaration fixture](../tests/fixtures/interpreter/spatial_ui_live_declaration.py)
runs against the original Spatial UI 0.2.1 wheel on CPython 3.14.7. It
projects Unicode text and a boolean in declared order, drops an undeclared
field, and verifies the duplicate-field and invalid-checkbox diagnostics.
The size fixture returns a 65,536-byte declaration containing multibyte
text and rejects the same input with one additional ASCII character.

At the LA-471 baseline, the three-field declaration spent all 100,000,000
value-work units in `FormSchema.__post_init__` before projection began.
The Node and Chromium corpus runs projection and field errors separately
from the exact size-boundary cases. Those cases use compact JSON control
escapes to reach the byte limit with three bounded text fields and one
multibyte field. HTTP transport, form-event admission, and renderer acceptance
have separate qualification.

### Renderer resource qualification

The renderer comparison pins Shimify 0.3.2 and checks the digest and size of
`static/runtime.js` and `static/live.js` against the original Spatial UI wheel.
Shimify resolves the CPython `collections.abc` alias and admits the ASGI and
development server's finite `joinpath("static", name).read_bytes()` expressions
under two explicit binary grants.

On CPython 3.14.7, the original and reduced runs match markup, CSS, event
bindings, callback execution, live configuration and fixture failure messages.
The comparison runs the reduced entry point in isolation and verifies both
copied assets before executing it.

Both source variants also run selected renderer methods in Node, Chromium,
and the installed offline console. The stage fixtures supply layout records,
template nodes, and the same deterministic token and UUID inputs. Checks cover
grid CSS, escaped text, keyed button markup, callback identity and dispatch,
UUID marker interpolation, and the missing-input or invalid-attribute
diagnostics. With fixture layout and template records, the composed grid
stage reproduces the complete markup and stylesheet from the original wheel. The reported resource digests come from the original wheel and
the verified reduction manifest.

The full renderer still requires an interpreter library profile that can load
the original package closure with all of its imports and initializers.
[#1497](https://github.com/wispsy/echidnae/issues/1497) tracks that integration.

### Complete package import and selected constructors

The complete package probe verifies the module set and bytes of the pinned
original wheel and the reduced bundle before submitting both registries to the
interpreter. Each variant includes 14 Spatial UI modules and reports the first
source boundary at the same `async def` in `spatial_ui.asgi`. The package
initializer imports the ASGI and HTTP server surfaces. Full package execution
needs the asynchronous source work in [#34](https://github.com/wispsy/echidnae/issues/34)
and the outstanding imports tracked in [#1497](https://github.com/wispsy/echidnae/issues/1497).

The constructor stage independently compares both variants against the full
CPython workload. It joins the exact `Grid.__post_init__` and `at()` bodies to
the existing `spatial-ui-records/1` geometry profile. Type-only generic field
annotations are stringified in this constructor excerpt. The cases cover
positive placements, invalid dimensions and mode, and boolean validation.
Node, Chromium, and the offline console replay the two cases with the selected
library profile. The full template and layout composition is still tracked
under #1497.

### Selected layout ordering

`spatial-ui-layout/1` selects the graph sorter, record and mapping proxy
dependencies. The graph contract is `TopologicalSorter(graph).static_order()`
for dictionaries with exact string nodes and lists or tuples of predecessor
names. It preserves ready-group ordering and reports the first cycle witness
before yielding. The profile leaves incremental sorter methods and arbitrary
node key protocols outside the selected surface.

The pinned original-wheel and verified reduction comparison includes
`Grid.resolve()` record order, relative placement, unknown and cyclic targets,
bounds, and overlap. The in-engine excerpt selects default-width layout and
keeps the method bodies. The composed probe reports host budget exhaustion
separately from equivalence. Installed graph replay covers ordering and cycle
errors through offline reload, stop and restart.

### Renderer-only import

The renderer-only registry uses an empty package parent and the exact
transitive source modules for layout, motion, templates and rendering. Its
inventory records source digests and external import edges. The registry
supplies neither host library imports nor binary resources for this probe.

CPython runs the four entry modules with the original wheel files and again
with the verified reduced files. The comparison covers complete `html()` and
`render()` output, callback identity, invalid placement and missing fixture
UUID and token diagnostics. The report records which modules actually loaded.
The interpreter registry reaches the ungranted `math` import in
`spatial_ui.layout`. The whole-package registry still reaches the ASGI
async-definition boundary. Full renderer execution in the interpreter remains
under #1497.

The staged default-width layout comparison runs the selected, unmodified
methods from original and verified reduced sources. Both Node and Chromium
match CPython on seven observations, including the unknown-target and cycle
witnesses, collision, bounds and enabled overlap. The module initialization
uses about 90 million work units. Each of the seven calls fits independently
within the existing limit, including replay after parked cancellation. The
ordinary console run reaches 100 million units before producing its first
record on the source hosts. Collection traversal contributes about 99.66
million of those units. The installed console can reach its ten-second host
deadline first, as observed on Windows.
The installed npm and offline wheel probes replay the staged activations.
[LA-503](https://github.com/wispsy/echidnae/issues/1615) owns the ordinary
console gate.

The renderer-only registry now qualifies the selected numeric
`math.isfinite()` calls and the two string-valued `typing.Literal` class
annotations against CPython. The `math` grant advances the unchanged layout
import to `collections.abc`. The registry records the additional `typing`
grant and the same import boundary. It still uses the empty package parent
and no binary resource grants. The complete package keeps the ASGI boundary,
and [#1497](https://github.com/wispsy/echidnae/issues/1497) owns original and
reduced renderer composition.

The ordinary default-width layout now completes in one execution. The
original and verified reduced methods match all seven CPython observations.
The measured source runs used 77.6 million of the 100 million work units.
The offline console uses its existing ten-second deadline, and packed npm
and offline wheel checks require complete output from both variants.

The renderer-only comparison runs the verified original and reduced
template, rendering, layout and record sources in one activation. Its
declared library closure includes the reviewed ABC, template, parser,
annotation and offline record modules. The fixture grants the existing
offline REST record module for type declarations and supplies UUIDs
and tokens explicitly. It exercises complete markup, CSS, callback
identity and dispatch, invalid placement, and missing input errors.
The packed npm client and the wheel's cached Chromium assets replay
the same cases without network access.

The renderer fixture uses the default module-session allowance of 4,096
accounted objects. At the former 8,192-object allowance, a local Node trace
measured 4,645 retained objects in each variant. After sharing synthetic
namespace keys within the arena, both variants reach 3,971 objects at a
successful trace and use about 27.1 million work units. Reports include the
module and kind of directly identifiable retained owners, with separate
counts for shared and unattributed owners. They also record the zero-owner
state after close. The following sections cover the later table and ASGI workloads.

### Responsive placement and detached tables

The responsive workload compares widths 399, 400, 799 and 800, including
exact breakpoint equality, ordered container CSS, nested grid markup and an
out-of-bounds placement diagnostic. Both pinned variants use the renderer
session's default limits.

The detached table workload grants `spatial_ui.table` to the renderer
explicitly. It compares the original and reduced table sources against CPython
for HTML, emitted CSS, sort and cell callbacks, event order and rejected
selection. Its registry supplies a declaration-only component base, four
SHA-256 results for fixed table keys, and unavailable form, live and layout
constructors. That scope keeps each activation within the same limits at the
default 4,096 objects. Installation replay covers initialization, preparation,
rendering, cancellation and complete ownership release.

In npm, use `verifyLibraries` and `compileSelectedModules` from
`@echidnae/python` to compose an explicit registry with a verified profile.
Declare imports in each source record and close the resulting session and
registry after use.

### Whole-package ASGI lifespan checkpoint

The CPython 3.14.7 oracle opens and closes the real pinned package's ASGI
adapter without a listening server. Original and reduced runs agree on
startup, shutdown, restart, rejection of invalid event order, release of
the worker and loop, and both resource digests.

Both complete pinned package variants now run the same startup, shutdown,
invalid event order and restart observations in the interpreter. The
qualification supplies a deterministic in-process loop and single-worker
adapter, explicit metadata, and the two verified static resources.
Server imports are explicit. The fixture's HTTP and socket constructors
reject use, and the lifespan never opens a connection or creates a user
session.

The whole package uses an explicit 8,192-instruction compile allowance
for `spatial_ui.table_binding` (4,930 instructions per variant) and an
8,192-object session allowance. Both variants peak at 6,245 tracked objects
in the Node measurement and release all owners on close. The default source
compile and renderer session limits remain 4,096. Saved qualification
inputs replay all four runs from packed npm and the offline wheel.

An isolated resource fixture exercises the exact `files(...).joinpath(...).read_bytes()`
expression in Node and Chromium. Its two explicit byte grants are built only
after verifying the pinned original and reduced files. Both exports match
the reference digests. Requests for another package, a parent directory or an
unlisted asset fail, and session teardown releases all accounted state. The
fixture supplies a finite resource module to the probe.
