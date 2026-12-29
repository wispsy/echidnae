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
`importlib.metadata.version` on line 3. The original renderer now passes the
first parameter, field and local annotation sites. The current first refusals
are the ellipsis in `templates.py:89` and `rendering.py:31`, both inside
`tuple[T, ...]` annotations. Forms and layout also reach ellipsis. Geometry,
live bindings and motion reach the finite special-method policy at classes
with `__post_init__`. The import probes retain the boundaries for dataclasses,
regular expressions, HTML parsing and escaping, URL parsing, UUIDs, package
metadata and `collections.abc.Callable`.

| Order | Required slice | Concrete use |
| --- | --- | --- |
| 1 | Ellipsis, selected built-in generic aliases and unions, and non-parameterized lazy type aliases. | `tuple[Node, ...]`, `str \| None` and `type Node = Text \| Element`. [#125](https://github.com/wispsy/echidnae/issues/125) |
| 2 | Selected dataclass and collection contracts. | Frozen and slotted records, default factories, field order, callable annotations and the `__post_init__` methods on geometry, live and motion records. [#126](https://github.com/wispsy/echidnae/issues/126) |
| 3 | Selected text and parser APIs. | `re.compile`, `escape`, `fullmatch`, `finditer` and match access for slot markers and allowlists. Measure `html.parser.HTMLParser` callbacks, `html.escape` and the `urllib.parse.urlsplit` component and failure surface from the original renderer. [#126](https://github.com/wispsy/echidnae/issues/126) |
| 4 | Explicit package closure and token sources. | `importlib.metadata.version("spatial-ui")`, `uuid.uuid4().hex` and `secrets.token_urlsafe(24)` require explicit reviewed inputs or host contracts. Map the package entry's server, ASGI, table and binding imports when selecting the original and reduced workloads. [#128](https://github.com/wispsy/echidnae/issues/128) |

The renderer reads `Template.values`, `strings` and `interpolations`, checks
`conversion` and `format_spec`, and compares Template identity through
`isinstance`. The [template profile](interpreter-templates.md) qualifies
these prerequisites. The [annotation example](../examples/interpreter_annotation_report.py)
qualifies a class decorator reading ordered deferred fields and a method
reading its late-bound signature. The downstream workload is still blocked by
the prerequisites above. Full HTML parsing, browser adapters, package
initialization and original/reduced workload acceptance retain their separate
checks.

```sh
python scripts/probe_spatial_ui.py /path/to/spatial-ui --report build/spatial-ui-node.json
python scripts/probe_spatial_ui.py /path/to/spatial-ui --target browser --report build/spatial-ui-browser.json
```
