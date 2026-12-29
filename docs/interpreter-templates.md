# Template strings and the selected library profile

Both source profiles compile valid t-strings in the adopted expression
grammar. Raw, triple-quoted and adjacent literals, escaped braces and
debug fields use the formatted-literal parser. Each interpolation evaluates
its operand and nested format specification in source order. The original
value, expression text, conversion marker and computed specification are
stored without calling the operand's conversion or formatting hooks.
Expression whitespace follows the pinned 3.14.7 behavior. The separate
[maintenance audit](version-audit/harness.md) retains the later-version
expectations for trailing expression whitespace and debug fields.

`Template` and `Interpolation` values are immutable and use identity
equality. `Template.strings` includes empty segments and always has one more
item than `Template.interpolations`. `Template.values` returns the operands
in order. Iteration yields nonempty strings and the original interpolation
objects. Concatenation combines templates and merges literal text at the
boundary. Both source profiles admit type checks against these template
types. The classes profile admits `Interpolation` positional patterns and
named `Template` patterns.

Select the explicit `templatelib/1` library profile to import
`string.templatelib.Template`, `Interpolation` and `convert`. The imported
types are the types returned by literals. The qualified constructors are
`Template(*args)` and
`Interpolation(value, expression='', conversion=None, format_spec='')`.
`convert(obj, /, conversion)` keeps the object when conversion is `None`
and invokes its ordinary `str`, `repr` or `ascii` protocol for the selected
conversion. It is the CPython 3.14.7 Python implementation and ships with
the complete CPython notice. [CPython source](https://github.com/python/cpython/blob/v3.14.7/Lib/string/templatelib.py)

The profile's `string` package exposes the selected submodule through
explicit registry grants. Other `string` APIs, unrestricted stdlib imports,
reflection on native descriptors, and exact parity for remaining malformed
t-string diagnostics are outside this contract. See the pinned
[literal corpus](../tests/fixtures/interpreter/templates.json) and
[library corpus](../tests/fixtures/interpreter/templatelib.json) for the
measured cases. Existing source, nesting and resource limits apply.
[PEP 750](https://peps.python.org/pep-0750/) · [Python library reference](https://docs.python.org/3.14/library/string.templatelib.html)

The [template report](../examples/interpreter_template_report.py) composes
raw values, nested templates, numeric format specifications, debug fields,
and custom conversion through the installed npm package and the offline
Chromium console built from a Python wheel. Select
`--library-profile templatelib/1` on `echidnae-python interpreter-web`, or
pass the profile and its verified source and notice records to
`compileProfileSource`.

```sh
uv run --no-sync python scripts/run_tests.py focused browser --feature templates --feature templatelib
```

The separate [Spatial UI probe](interpreter-spatial-ui-probe.md) measures
what the downstream renderer still needs.
