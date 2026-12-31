# Frozen CPython 3.14.7 reference

The [frozen inventory](cpython-3.14.7-reference.json) identifies the reference
surfaces by upstream revision and input hashes. It contains grammar rules
(including diagnostic `invalid_*` rules), documented signatures for all
builtin names, special methods and attributes documented in the data model,
and Python-domain declarations in the standard library reference.

Each library declaration includes its source page, directive line, kind and
signature. This counts documented declarations. An API documented in more than
one place can occur more than once. The inventory excludes C-domain
declarations, APIs described only in prose, and undocumented implementation
details. Add a new frozen revision for a scope or patch-version change.

The separate [compatibility inventory](interpreter-compatibility.json) and
[representative probes](../tests/fixtures/interpreter/compatibility.json) own
current implementation claims. A frozen row has no coverage status until
qualified evidence links to it. Keep runtime, reference and host-restricted
observations distinct when adding those links.

To verify byte-for-byte reproduction, extract upstream CPython 3.14.7 at the
revision recorded in the JSON and run:

```sh
python scripts/freeze_compatibility_reference.py /path/to/cpython --check
```
