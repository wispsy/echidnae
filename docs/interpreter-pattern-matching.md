# Structural pattern matching

The [CPython 3.14.7 corpus](../tests/fixtures/interpreter/pattern-matching.json)
tracks the pattern contract under [#121](https://github.com/wispsy/echidnae/issues/121).
The independent interpreter exercises admitted cases and explicit refusals in
Node and Chromium with drain, stepped and parked drivers.

LA-217 adopts literal and dotted value comparisons, wildcard and capture
patterns, OR alternatives, as patterns and guards in classes-source/1.
`match` and `case` remain ordinary names outside their statement positions.
The subject evaluates once. Singleton patterns compare identity. Other literal
and value patterns use owned equality and truth conversion.

Captures become visible after a complete pattern and before its guard runs.
A false guard continues to the next case with those bindings still visible.
Alternatives try left to right and must bind the same names. An irrefutable
alternative or unguarded case cannot make a later alternative or case
unreachable. The compiler clears private subject and candidate cells on
normal and exceptional transfer. Hard interruption releases them through
ordinary execution teardown.

Sequence, mapping and class patterns have separate admission slices under #121.
Core-source/1 retains its explicit match refusal.
