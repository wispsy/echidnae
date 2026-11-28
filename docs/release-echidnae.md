# Echidnae migration release

The former Pocket Python, Python-JavaScript, JavaScript-JSON and
JavaScript-Fetch-API implementations are consolidated in `wispsy/echidnae`.
Existing repository and Project history is retained; the imported component
commits and preserved history branches are recorded in [migration notes](migration.md).

| Distribution | Migration version | Interface |
| --- | --- | --- |
| echidnae | 0.1.0 | Metadata-only Python umbrella |
| echidnae-javascript | 0.3.0 | echidnae.javascript |
| echidnae-json | 0.1.1 | echidnae.json |
| echidnae-fetch | 0.2.1 | echidnae.fetch |
| echidnae-python | 0.3.0 | echidnae.python and echidnae-python CLI |
| @echidnae/python | 0.3.0-alpha.2 | JavaScript ESM Python interpreter |

Python distributions contribute disjoint subpackages to an implicit `echidnae`
namespace. The umbrella has no implementation files. JavaScript/JSON/Fetch
remain independently installable, and the Python application tooling is separate.
The npm runtime remains an alpha implementation with bounded source profiles;
the migration does not widen its language, library or package compatibility claims.

The migrated compiler accepts `from echidnae.javascript import Array` and
`import echidnae.javascript` with normal Python binding and alias behavior.
`echidnae.json.JSON` is a static facade over the existing standalone functions;
`echidnae.javascript.JSON` retains its separate JavaScript-value semantics.
Current command/import spellings change; existing artifact, bytecode and worker
protocol identifiers retain their versioned historical spellings.

Qualification covers component tests, reference-backed compiler execution,
isolated wheels/source installations, namespace ownership and component
uninstall isolation, npm tarball allowlists and installed source execution,
and npm asset compatibility with the Python offline tooling. Release CI adds
the established exhaustive cross-platform, Node/Chromium, source and offline gates.
Immutable package-qualified tags and per-distribution publishers support
independent future releases. Conflicting registry artifacts are refused.

The npm bootstrap is `0.3.0-alpha.1`, published with interactive maintainer
approval. The metadata-only `0.3.0-alpha.2` verifies the approved GitHub trusted
publisher with the same runtime implementation and an independently checked
tarball. Initial npm publication and trusted-publisher setup require interactive
authentication; subsequent workflow publication uses OIDC.

All five Python migration versions and both npm alpha versions are published.
[Python publication](https://github.com/wispsy/echidnae/actions/runs/46107445008)
and [npm OIDC publication](https://github.com/wispsy/echidnae/actions/runs/46108912116)
completed successfully. Published wheel/sdist SHA256 digests and npm tarball
integrity match the qualified workflow artifacts. Fresh public-registry installs
passed the shared namespace, compiler, CLI and offline application assembly
checks, and npm source execution in both supported profiles. Per-package
[GitHub releases](https://github.com/wispsy/echidnae/releases) retain immutable
source tags, downloadable artifacts and hash receipts.

See [release instructions](../RELEASING.md). The old PyPI projects remain under
maintainer control for manual deletion after replacement publication verification.
