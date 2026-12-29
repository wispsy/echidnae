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

The independent Node and Chromium probes take source bytes directly from that
Git object. The package entry compiles and first stops at
`importlib.metadata.version` on line 3. The isolated renderer source stops
at parameter annotations in `templates.py:57` and field annotations in
`rendering.py:20`. Geometry, forms, live bindings, layout and motion have
annotation refusals of their own. The probes also verify the boundary on
ambient imports for dataclasses, regular expressions, HTML parsing, escaping,
URL parsing, UUIDs, package metadata and `collections.abc.Callable`.

| Order | Required slice | Concrete use |
| --- | --- | --- |
| 1 | Deferred function, class and variable annotations, type aliases and the generic expressions this workload needs. | `validate_tag`, annotated fields on `Element` and `Rendered`, and `type Node = Text \| Element`. [#125](https://github.com/wispsy/echidnae/issues/125) |
| 2 | Selected dataclass and collection contracts. | Frozen and slotted records, default factories, field order and callable annotations. [#126](https://github.com/wispsy/echidnae/issues/126) |
| 3 | Selected text and parser APIs. | `re.compile`, `escape`, `fullmatch`, `finditer` and match access for slot markers and allowlists. Measure `html.parser.HTMLParser` callbacks, `html.escape` and the `urllib.parse.urlsplit` component and failure surface from the original renderer. [#126](https://github.com/wispsy/echidnae/issues/126) |
| 4 | Explicit package closure and token sources. | `importlib.metadata.version("spatial-ui")` and `uuid.uuid4().hex` require explicit reviewed inputs or host contracts. Map the package entry's server, ASGI, table and binding imports when selecting the original and reduced workloads. [#128](https://github.com/wispsy/echidnae/issues/128) |

The renderer reads `Template.values`, `strings` and `interpolations`, checks
`conversion` and `format_spec`, and compares Template identity through
`isinstance`. The [template profile](interpreter-templates.md) qualifies
these prerequisites. The downstream workload is still blocked by the
prerequisites above. Full HTML parsing, browser adapters, package
initialization and original/reduced workload acceptance retain their separate
checks.

```sh
python scripts/probe_spatial_ui.py /path/to/spatial-ui --report build/spatial-ui-node.json
python scripts/probe_spatial_ui.py /path/to/spatial-ui --target browser --report build/spatial-ui-browser.json
```
