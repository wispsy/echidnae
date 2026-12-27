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

LA-287–LA-289 admit optimized frame locals as live mappings. Keyed patterns
read the live locals and extra keys through the owned lookup. Rest captures
copy the ordered keys and read their values after the nested patterns succeed.
The shallow result preserves object identity and stays separate from mutations
in a later guard. The parked tests interrupt a key hash during rest copying.

LA-290–LA-292 preserve direct rest copying for dictionary subtypes with
native iteration. With overridden iteration, rest copying calls `keys()`
and reads each key with the subtype's item protocol. An exact list returned
by `keys()` stays live during those reads. AttributeError during the copy
becomes a mapping TypeError, and missing keys during final removal raise
KeyError before any captures are published.

LA-293–LA-295 qualify duplicate dotted keys. A miss ends extraction before
subsequent keys are checked. A duplicate raises ValueError with the second
key's representation for exact booleans, integers, floats, strings, bytes,
None and admitted explicit `__repr__` methods. An exception from the
representation callback propagates. Other keys retain the generic ValueError
while broader representation remains under #127. The installed npm and
offline wheel checks compose frame locals, subtype rest and duplicate keys.

LA-296–LA-298 extend `mappingproxy` construction to the adopted owned
instances with an actual indexed lookup slot, dictionary subtypes, frame
locals, strings, bytes, bytearrays, ranges and memoryviews. The proxy is a
read-only, live mapping even when its backing object does not match a mapping
pattern directly. Keyed matches call the backing `get`. Rest extraction
uses its `keys()` and item lookup. Shape-only matching can succeed when these
methods are absent. Lists and tuples, including their subtypes, cannot back
a mapping proxy.

LA-299–LA-301 qualify the distinction between actual sequence layout and
an advertised `__class__`. Shape-only stars preserve a released view's
sequence identity. Length checks and extraction honor the released-buffer
error. When the iterator disagrees with the reported length, extraction
raises ValueError with the expected and observed counts where CPython
reports them. Discarded-star indexing reads the current suffix length.

LA-302–LA-304 qualify actual class targets and positional metadata. An
owned instance check runs before reading `__match_args__`. Keyword-only
patterns skip the metadata lookup. Positional patterns require an exact
tuple and validate the exact string type of each requested attribute name.
Native self matching applies when positional metadata is absent and the
native type supports it. The installed checks compose the three pattern
kinds.

LA-305–LA-313 add the optional [pattern ABC profile](interpreter-profiles.md).
Classes inherit the first eligible sequence or mapping flag from their actual
bases. Registration through the selected ABCs changes the flag on a registered
heap class and its current descendants. Later subclasses inherit the flag.
An actual base change preserves the flags already established for that class.
Registration of a native type updates virtual membership while preserving its
native shape. For example, `str` qualifies for the `Sequence()` class pattern
and skips sequence-shaped patterns.

Shape checks use the actual type's flag. The admitted sequence and mapping
protocols use the same owned extraction and capture paths as native subjects.
Changing the flag during dotted key evaluation affects the next shape check.
The current extraction finishes with the mapping protocol already selected.
Broader ABC APIs and unadopted collection types remain under #126.
Core-source/1 retains its explicit match refusal.
