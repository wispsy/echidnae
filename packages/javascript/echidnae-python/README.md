<table>
  <tr>
    <td valign="middle">
      <img src="https://raw.githubusercontent.com/wispsy/echidnae/main/docs/assets/echidnae-python-npm-avatar.png" width="75" alt="@echidnae/python mark" />
    </td>
    <td valign="middle">
      <h1>@echidnae/python</h1>
      <a href="https://github.com/wispsy/echidnae/blob/main/docs/manual-verification.md"><img src="https://img.shields.io/badge/CI%20%F0%9F%8D%91-manual-737373" alt="CI: manual" /></a>
      <a href="https://www.npmjs.com/package/@echidnae/python"><img src="https://img.shields.io/npm/v/%40echidnae%2Fpython/alpha" alt="npm alpha version" /></a>
      <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-24%2B-339933" alt="Node.js 24+" /></a>
    </td>
  </tr>
</table>

An independent Python interpreter implemented in JavaScript, for Node.js 24+
and modern browsers. It compiles newly supplied Python source to its own
versioned bytecode and executes it with explicit resource limits and ownership.
It has no runtime npm dependencies and embeds no CPython or WebAssembly binary.

## Quickstart

```sh
npm install @echidnae/python@alpha
```

```js
import {runSourceRequest} from '@echidnae/python';

const result = await runSourceRequest({
  modules: [{
    name: 'app',
    package: false,
    imports: [],
    notice: 'My application source',
    source: 'print(sorted([3, 1, 2]))\n',
  }],
  compileOptions: {languageProfile: 'core-source/1'},
});

if (!result.ok) throw new Error(result.error.message);
console.log(result.stdout); // [1, 2, 3]
```

`runSourceRequest` closes its registry and session on success or failure. Results
contain source compilation receipts, structured diagnostics and measured
teardown counters. Imports require explicitly supplied modules and grants.
No package installation, standard-library loading or host access happens implicitly.

For persistent or stepped execution, use `compileSourceModules` and `ModuleSession`;
close both the session and registry in `finally`. The root also exports
`compileSource`, `parseSource`, `SourceError`, `SOURCE_LIMITS`, `MemoryArena`
and `ResourceError`. For an explicit module registry with a reviewed library
profile, pass its matching source, notices and import records to
`verifyLibraries(profileId, records)`, then pass the verified selection to
`compileSelectedModules(modules, selection, {languageProfile})`. Each module
declares its imports by name, including any imports from the profile. Use
`libraryProfile(profileId)` to discover the required records and asset paths
relative to the installed `lib/` directory.

Browser host/worker entry points are available as
`@echidnae/python/host` and `@echidnae/python/worker` for bundlers and explicit
worker assembly.

This is an **alpha runtime with bounded profiles**, not unrestricted Python
compatibility. `core-source/1` admits a selected scalar/container/function
profile; `classes-source/1` additionally admits the qualified class protocols.
The selected async scope includes owned coroutine creation, await, async
context management, asynchronous iteration, comprehensions, native async
generators and selected frame/type reflection and throw behavior. Native
exception groups, ordered except* clauses and constructed traceback fields
are supported within the documented profiles. See the
[async contract](https://github.com/wispsy/echidnae/blob/main/docs/interpreter-coroutines.md)
and [exception contract](https://github.com/wispsy/echidnae/blob/main/docs/interpreter-exceptions.md). Alpha.14 expands the practical playground profile with bounded binary and Unicode
operations, named set operations, owned mapping probes and translation, frozen
member hashing, range keys and searches, and an
[intermediate Python curriculum](https://github.com/wispsy/echidnae/blob/main/docs/interpreter-intermediate-curriculum.md).
Selected lazy iterator recipes, record callbacks, real-number screening, JSON
decoder hooks and operator adapters are qualified through explicit library
profiles. NotImplementedError follows RuntimeError ancestry for source-raised
and profile-refusal exceptions. Wider codecs, equal-size set iteration mutation,
general owned-key algebra, additional future compiler directives, unselected library APIs
and ambient host modules remain outside this bounded milestone.
The probe library profiles target selected portable workflows.

- `bisect-search/1` supplies left and right searches with integer bounds and
  optional key callbacks through explicit module grants.
- `record-reflection/1` supplies record inspection, Python-function
  signatures, native type exports and forward type hints resolved through
  owned namespaces. Member enumeration covers ordinary names outside the
  reserved double-underscore namespace.
- `html-records/1` combines bounded renderer text, HTML character references
  and parser positions with binary searches and ordinary dataclass records.
  Dataclass inheritance covers one non-slotted record base with matching
  frozen settings.
- `terminal-text/1` uses an interpreter-owned, noninteractive stdout,
  deterministic `os.name = 'posix'`, and session-local `os.environ`
  initialized empty. The portable `ctypes` import exposes no native calls.
  Regex matching and substitution cover reviewed patterns and literal or
  callable replacements.

`from __future__ import annotations` stores string annotations for supported
source expressions within the defining compilation unit. Explicit dynamic
compilation can inherit or select that flag.

`print()` accepts `sep`, `end`, `file`, and `flush`. Explicit streams use
their owned `write` and `flush` methods.

Native extensions and ambient browser or OS
capabilities remain outside the runtime. See the
[language scope](https://github.com/wispsy/echidnae/blob/main/docs/interpreter-source.md),
[compatibility inventory](https://github.com/wispsy/echidnae/blob/main/docs/interpreter-compatibility.md)
and [testing guide](https://github.com/wispsy/echidnae/blob/main/docs/testing.md).
The [practical container and text API contract](https://github.com/wispsy/echidnae/blob/main/docs/interpreter-practical-containers.md)
lists the adopted signatures, including trimming, searching, replacement, splitting and joining.
The [formatting contract](https://github.com/wispsy/echidnae/blob/main/docs/interpreter-formatting.md)
covers ASCII and complex representations, native string, integer, float and
complex specifications, and owned formatting hooks in `classes-source/1`.
The repository's [RGB/HSV profile](https://github.com/wispsy/echidnae/blob/main/docs/interpreter-track-a-gaps.md#a-rgb-and-hsv-workload)
uses `compileProfileSource` with the reviewed CPython source and notice for
`colorsys.rgb_to_hsv` and `colorsys.hsv_to_rgb`.
The [real-number math profile](https://github.com/wispsy/echidnae/blob/main/docs/interpreter-track-a-gaps.md#a4-real-number-math-profile)
selects `math.sqrt`, `math.isfinite`, `math.floor` and `math.ceil`.
The [basic JSON profile](https://github.com/wispsy/echidnae/blob/main/docs/interpreter-track-a-gaps.md#a4-basic-json-profile)
adds bounded `json.dumps` and text `json.loads` in `classes-source/1`.
The [seeded random profile](https://github.com/wispsy/echidnae/blob/main/docs/interpreter-track-a-gaps.md#a4-seeded-random-profile)
provides reproducible `Random` draws from explicit integer seeds.
The [template profile](https://github.com/wispsy/echidnae/blob/main/docs/interpreter-templates.md)
adds structured t-strings and an optional `templatelib/1` selection for
`Template`, `Interpolation` and `convert`.

The [Track A language notes](https://github.com/wispsy/echidnae/blob/main/docs/interpreter-track-a-gaps.md)
describe ordinary generic functions, generic class declarations and subscriptions
in `classes-source/1`, and the opt-in `annotationlib/1` inspection profile.

The pinned original and reduced Spatial UI renderer runs with explicitly
selected modules. The
[renderer profile](https://github.com/wispsy/echidnae/blob/main/docs/interpreter-spatial-ui-probe.md)
documents the module selections, explicit UUID and token inputs, and the
4,096-object default session limit. Packed npm and offline wheel checks compare
ordinary and responsive markup and CSS, plus a staged detached table with
explicit callback and digest inputs, against CPython. The same installed
checks qualify startup and shutdown through the pinned original and reduced
Spatial UI package using a deterministic in-process ASGI lifespan fixture.
That fixture uses a separate 8,192-object limit and exact grants for the two
static JavaScript resources.

The npm source is assembled from the monorepo's reviewed `runtime/` closure.
The tarball includes the original MIT, CPython and Unicode notices in
`lib/licenses/`. Preserve these notices when redistributing runtime assets.
Existing bytecode/protocol identifiers retain their versioned historical names.

For Python-side offline application assembly, install `echidnae-python` from
PyPI and import `echidnae.python`. The Python and npm packages have independent
release schedules. [Repository and issue tracker](https://github.com/wispsy/echidnae).
