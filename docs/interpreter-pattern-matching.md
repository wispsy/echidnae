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

LA-218 adopts bracketed, parenthesized and open sequence patterns with
nested patterns and one optional star. Lists, tuples, ranges and memoryviews
qualify. Text and bytes-like scalars and ordinary objects with indexing
methods fail the sequence test. The verified extraction selects a length-only
check, indexed reads for a discarded star, or the owned unpack path for
ordinary and captured-star patterns. A captured star produces a fresh list.
Pattern failure keeps the subject and candidate work private until another
case is selected.

LA-219 adopts mapping patterns for dictionaries and dictionary subclasses.
The shape test runs before key expressions. All requested values are found
before nested patterns run. A subclass can supply its usual `get` callback,
which receives the same private default on each lookup. A miss leaves
captures untouched, and duplicate keys fail at compilation for equal literals
or during lookup for equal dotted values. Successful rest capture creates
an ordered shallow dictionary copy after the other patterns match.

LA-220 adopts class patterns. The owned instance check precedes attribute
extraction. Positional attributes come from `__match_args__` or the native
self-match rule. Positional and keyword attributes use ordinary descriptor
lookup in order. An AttributeError makes the pattern fail, while another
exception propagates. Captures remain private until all nested patterns
succeed, including when descriptor execution parks or is interrupted.

LA-221 admits live class namespace and dictionary-backed mapping proxies.
Keyed patterns use the proxy's owned `get` lookup, preserving stored object
identity and ordinary hash and equality callbacks. Shape failure skips key
expressions. Captures remain visible after a false guard, and later cases
read the proxy again.

LA-222 adds `**rest` for the same proxies. Once the nested patterns succeed,
the interpreter snapshots the live key order, reads and reinserts each
entry into a fresh plain dictionary, then removes the matched keys. This
preserves shallow identity and CPython's callback order. Errors during
copying or removal occur before any captures are published.

LA-223 verifies proxy capture through imported modules, dynamic source and
suspended guards. It also checks collection, cancellation and teardown
during proxy rest reinsertion, and runs the public npm entry point from an
isolated tarball installation.

LA-224 builds the rest dictionary directly from native storage for proxies
whose integer, boolean or string keys cannot invoke Python during the copy.
The pinned suite includes a 256-entry proxy within the ordinary conformance
work budget. LA-225 copies these entries in bulk into compact plain
dictionary storage. The runtime boundary check exercises the 1,024-entry
container limit within the maximum work budget.

The adopted proxies wrap class namespaces, native dictionaries or other
adopted proxies. General user-defined mapping proxy construction is tracked
under #116.

Core-source/1 retains its explicit match refusal.
