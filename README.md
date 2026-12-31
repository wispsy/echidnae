<table>
  <tr>
    <td valign="middle">
      <img src="docs/assets/echidnae-avatar.png" width="75" alt="echidnae mark" />
    </td>
    <td valign="middle">
      <h1>echidnae</h1>
      <a href="docs/manual-verification.md"><img src="https://img.shields.io/badge/CI%20%F0%9F%8D%91-manual-737373" alt="CI: manual" /></a>
      <a href="https://pypi.org/project/echidnae/"><img src="https://img.shields.io/pypi/v/echidnae?label=pypi" alt="pypi" /></a>
      <a href="#quickstart"><img src="https://img.shields.io/badge/python-3.14%2B-blue" alt="python 3.14+" /></a>
    </td>
  </tr>
</table>

Independent language implementations and interoperability across Python and
JavaScript, maintained in one monorepo with independently installable packages.
The [documentation index](docs/index.rst) covers the Python and npm packages.

| Package | Registry | Interface |
| --- | --- | --- |
| `echidnae` | PyPI | Metadata-only umbrella for JavaScript, JSON and Fetch |
| `echidnae-javascript` | PyPI | `echidnae.javascript`: JavaScript values and bounded Python-to-JavaScript compilation |
| `echidnae-json` | PyPI | `echidnae.json`: JSON operations with Python values and object traversal |
| `echidnae-fetch` | PyPI | `echidnae.fetch`: standard-library HTTP Fetch and Promise APIs |
| `echidnae-python` | PyPI | `echidnae.python`: verified offline application tooling |
| `@echidnae/python` | npm | Independent Python interpreter implemented in JavaScript |

## Quickstart

### Python

Requires Python 3.14 or later. Install the suite or just the components you use:

```sh
python -m pip install echidnae
# Or: python -m pip install echidnae-javascript echidnae-json echidnae-fetch
```

```python
from echidnae.javascript import Array, Math, Object
from echidnae.json import JSON
from echidnae.fetch import fetch

people = JSON.parse('[{"name":"Ada","score":8},{"name":"Lin","score":6}]')
names = Array.of(*(person.name for person in people if person.score >= 7))
assert names.join(", ") == "Ada"
assert Math.round(2.5) == 3
```

The shared `echidnae` root is an implicit namespace. Each component owns only
its own subpackage; installing one never requires the umbrella. The standalone
JSON package preserves Python integers and containers. `echidnae.javascript.JSON`
provides the separate JavaScript-value adaptation and serialization semantics.
See the [JavaScript compatibility matrix](packages/python/echidnae-javascript/docs/compatibility.md).

### Python running in JavaScript

```sh
npm install @echidnae/python@alpha
```

```js
import {runSourceRequest} from '@echidnae/python';

const result = await runSourceRequest({modules: [{
  name: 'app', package: false, imports: [],
  notice: 'My application source', source: 'print(sorted([3, 1, 2]))\n',
}]});
if (!result.ok) throw new Error(result.error.message);
console.log(result.stdout);
```

The interpreter runs newly supplied source in Node.js 24+ and modern browsers
without CPython, WebAssembly or runtime npm dependencies. It remains an alpha
implementation with explicit language/library profiles, resource limits and
structured diagnostics. It does not imply unrestricted Python, standard-library
or third-party package compatibility. See the [npm API](packages/javascript/echidnae-python/README.md),
[source contract](docs/interpreter-source.md) and [compatibility plan](IMPLEMENTATION_PLAN_INTERPRETER.md).

## Offline applications

```sh
python -m pip install echidnae-python
echidnae-python --help
```

`echidnae.python` retains the verified application tooling formerly published
as Pocket Python. It assembles supplied interpreter assets, supplied MicroPython
WebAssembly assets, or output from the bounded JavaScript compiler. Install
`echidnae-javascript` explicitly for compilation. Assets, source grants and
licenses remain explicit; no runtime is downloaded automatically.
The npm runtime's `lib/` directory can be supplied to the Python interpreter
assembly interface. See [offline applications](docs/offline-applications.md),
[compiled applications](docs/compiled-applications.md) and the
[source console](docs/interpreter-console.md).

## Development

```sh
uv sync --locked --all-packages --group browser-tests --group compiled-build
uv run --no-sync python scripts/run_tests.py python
npm --prefix packages/javascript/echidnae-python test
node scripts/check_npm.mjs
```

Python implementations live under `packages/python/`; npm package assembly lives
under `packages/javascript/`. The shared interpreter source remains in `runtime/`,
with reference, source and browser regression coverage in `tests/` and `scripts/`.
All Python packages have their own metadata, source ownership and versions.

The [testing guide](docs/testing.md) describes focused checks and exhaustive
Node/Chromium conformance. See [release instructions](RELEASING.md),
[migration notes](docs/migration.md), [migration release scope](docs/release-echidnae.md)
and the [Echidnae Project](https://github.com/orgs/wispsy/projects/8).
Original component histories are preserved under `history/` branches and in
their former repositories. MIT license; preserve the bundled CPython and Unicode notices.

[Evok](https://github.com/wispsy/evok) can manage Python environments for the independently installed packages.

### Build the documentation

Install the documentation requirements in an isolated Python environment, then
build and preview the unified site from the repository root.

```sh
python -m pip install -r docs/requirements.txt
python -m sphinx -W -b html docs build/docs
```

Read the Docs uses the root configuration for one Echidnae project. The
package metadata targets `echidnae.readthedocs.io` and uses page anchors for
individual distributions. The build emits `compatibility.json` for the
dashboard and for reuse on wispsy.tech.
