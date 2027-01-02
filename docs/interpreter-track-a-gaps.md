# Track A acceptance and remaining work

The [Track A gates](https://github.com/wispsy/echidnae/issues/600) use pinned
CPython 3.14.7 and independent Node and Chromium execution. The
[compatibility inventory](interpreter-compatibility.md) records exact language
and builtin scope. Its source audit has 139 owned refusal sites and 22 boundary
fixtures across 73 corpora. A refusal site can cover several cases, and several
sites can protect the same contract. Use the versioned corpus results, exact API
coverage, qualified workloads and candidate gates as distinct measurements.

## A+ RGB and HSV workload

Select `colorsys-hsv/1` to use `colorsys.rgb_to_hsv(r, g, b)` and
`colorsys.hsv_to_rgb(h, s, v)` in either source profile. The module uses no
imports or host capabilities. The shipped profile contains the two original
CPython 3.14.7 function definitions and the complete CPython notice. The pinned
original source, Shimify reduction and provenance are in the
[fixture guide](../tests/fixtures/interpreter/colorsys/README.md).

The [palette workload](../examples/interpreter_colorsys.py) runs unchanged
with both original and reduced modules. The corpus compares exact output,
RGB ties and zero, wrapped hues, keyword binding, and failure classes. It also
compares the missing-argument and division-by-zero messages. Other diagnostic
wording and arbitrary numeric inputs are outside the measured workload.
Tests exercise both source profiles using drain and parked collection on
Node and Chromium, the installed npm tarball, and the wheel-built offline
console. The reduced module supplies neither RGB/HLS nor RGB/YIQ exports.

On the Python side, select `--library-profile colorsys-hsv/1` on the
`echidnae-python interpreter-web` command with the reviewed engine assets.
For JavaScript, pass the profile and verified source and notice records to
`compileProfileSource`. Reproduce the local comparisons and console checks
with the shared runner.

```sh
uv run --no-sync python scripts/run_tests.py focused browser --feature colorsys
```

## A4 real-number math profile

Select `math-real/1` in either source profile to import `math.sqrt(x, /)`,
`math.isfinite(x, /)`, `math.isinf(x, /)`, `math.isnan(x, /)`,
`math.fabs(x, /)`, `math.floor(x, /)`, `math.ceil(x, /)` and
`math.trunc(x, /)`. The
[sensor-screening example](../examples/interpreter_real_screening.py)
distinguishes missing and saturated readings from measurements.

Classification, magnitude and square root accept owned `__float__` and
`__index__` conversions in classes-source/1. Floor and ceiling preserve
exact integers and honor owned type-level hooks before real conversion.
Truncation preserves exact integers and uses the type-level `__trunc__`
slot. The rest of the math module, including transcendental functions,
remains outside this profile.
The CPython 3.14.7 corpus checks signed zero, subnormal and large values,
NaN, infinity, integer conversion overflow, and positional diagnostics.
The selected module has no imports or host capabilities.

For an offline console, select `--library-profile math-real/1` with
`echidnae-python interpreter-web`. The npm installation supplies the
same reviewed module and notice to `compileProfileSource`. The installed
checks replay finite and exceptional values and stop the offline console during an
owned number conversion before restarting it.

## A4 basic JSON profile

Select `json-basic/1` with classes-source/1 for `json.dumps` and
`json.loads`. The encoder accepts exact strings, integers, floats,
booleans, None, lists, tuples, and dictionaries. It supports the default
separators, explicit separator pairs, ASCII escaping, scalar dictionary
keys, key skipping and sorting, circular reference checks, and the
non-finite float policy.

The decoder accepts exact Python strings and produces owned values.
Integer tokens retain precision, duplicate keys keep their first
insertion position and last value, and escaped surrogate pairs become
one code point. `JSONDecodeError` retains the input and reports the
message, zero-based character position, and one-based line and column.
The [decoder-hooks example](../examples/interpreter_json_hooks.py) preserves
numeric lexemes with `parse_int` and `parse_float`, handles non-finite tokens
with `parse_constant`, and sees duplicate keys through `object_pairs_hook`.
Object callbacks run as each object closes, from the innermost object outward.
When both object hooks are supplied, the pairs hook takes precedence and sees
keys in input order, including duplicates.

Both operations apply the existing session budgets and a 32-level nesting
limit. Binary input, custom decoder and encoder classes, encoder callbacks,
and indentation remain under #126.

The npm package supplies the selected JSON module and notice for
`compileProfileSource`. An offline console selects it with
`--language-profile classes-source/1 --library-profile json-basic/1`.

## A4 seeded random profile

Select `random-seeded/1` with classes-source/1 for explicit integer
seeds, reseeding, and the `Random` methods `random`, `getrandbits`,
`randrange`, and `choice`. The profile follows the CPython 3.14.7
draw sequence across independent instances and state rollover.
`getrandbits` accepts zero through 4,096 bits. Range selection preserves
integer strides and uses rejection sampling. Choice uses the owned
sequence length and index protocols. Generator state and temporary
buffers are charged to the session arena. The profile serves deterministic
workloads with explicit inputs and supplies the MT19937 notice.

Select `--language-profile classes-source/1 --library-profile random-seeded/1`
for the offline console. The npm check loads the same reviewed module and
notice. Both installed drivers replay a mixed draw sequence after reseeding.

## A2 exceptions and formatting

| Area | Next bounded acceptance | Owner |
| --- | --- | --- |
| Ordinary exceptions | Qualify traceback objects and mutation, note export and residual native metadata against named source and lifecycle cases. Keep sparse type-key traces in their own fixture. | [#124](https://github.com/wispsy/echidnae/issues/124), [#759](https://github.com/wispsy/echidnae/issues/759) |
| Exception groups | Native construction and partitions, ordered starred clauses, and owned subclass derivation are implemented. Broader child and note sequences retain their own gates. | [#124](https://github.com/wispsy/echidnae/issues/124) |
| Text rendering | Define a measured set of specialized native representations and locale cases. Keep other locales explicit and capture residual malformed f-string messages separately from valid execution. | [#127](https://github.com/wispsy/echidnae/issues/127) |
| Template strings | Valid literals, native values and the selected library profile are qualified. Remaining diagnostic and reflection boundaries are documented. | [#127](https://github.com/wispsy/echidnae/issues/127) |

The [template milestone](interpreter-templates.md) covers independent
execution and installed artifacts. The
[pinned Spatial UI probe](interpreter-spatial-ui-probe.md) tracks progress beyond
the adopted annotation sites. The renderer reaches its `secrets` import,
the template module reaches its `re` import, and layout reaches the class
special-method policy.

Subscriptions of the admitted `list`, `tuple`, `set` and `frozenset`
builtins build generic aliases in both profiles. The classes profile also
qualifies `dict` and `type`. Supported arguments include adopted types,
nested aliases, forward-reference strings, `None` and Ellipsis. The
[installed annotation report](../examples/interpreter_annotation_report.py)
exercises a deferred `tuple[int, ...]` annotation and its origin. Type
parameters, generic bases and the broader `types` module are tracked by
[#125](https://github.com/wispsy/echidnae/issues/125).

Union expressions compose admitted types, generic aliases and `None`.
Their argument tuples flatten nested unions and retain the first occurrence
of each member. Equality and hashing ignore that order. Instance and
subclass checks try the members in order and raise the reference error if
they reach a parameterized generic. The installed annotation report also
evaluates an optional tuple annotation.

Both profiles adopt `type` declarations with zero or more ordinary type
parameters. Reading
`__value__` evaluates the expression in its defining scope and caches a
successful result. Each declaration creates its own TypeVars, which can
appear in nested generic aliases and unions. The classes profile also
qualifies private alias binding and late class namespace resolution.
Applications such as `Series[int]` produce a generic alias without
evaluating the declaration. A generic alias or union containing TypeVars
can be specialized with an explicit argument for each distinct TypeVar.
Bounds, tuple constraints and defaults evaluate lazily in the declaration
scope and cache successful reads. Specialization uses trailing defaults in
parameter order when arguments are omitted. Subscription of the declared
alias itself preserves the original argument tuple. The
[type parameter report](../examples/interpreter_type_parameter_report.py)
exercises these behaviors in the installed packages.
Variadic parameters, generic class and function declarations, forward
references created by substitution, and alternate evaluation formats remain under
[#125](https://github.com/wispsy/echidnae/issues/125).

## A3–A5 compatibility gates

| Gate | Remaining work | Acceptance |
| --- | --- | --- |
| A3 language and builtins | Remaining ordered containers, binary/set/buffer APIs, delegated generator protocol forms, and deferred annotations and generics. | Expand exact language and API cases with ownership, comparison and refusal evidence. [#116](https://github.com/wispsy/echidnae/issues/116), [#117](https://github.com/wispsy/echidnae/issues/117), [#120](https://github.com/wispsy/echidnae/issues/120), [#125](https://github.com/wispsy/echidnae/issues/125) |
| A3 async language | Coroutines, native await, async iteration and context managers, and cancellation. | Qualify language semantics on the owned execution machine. Keep scheduling, device capabilities and application acceptance under the shared host contract. [#34](https://github.com/wispsy/echidnae/issues/34), [#601](https://github.com/wispsy/echidnae/issues/601) |
| A4 standard library | Measure further JSON options and select later collection, iteration, typing and random APIs from real workloads. | Keep a per-module API register with exact signatures, import/resource closure, diagnostics, notices and target results. [#126](https://github.com/wispsy/echidnae/issues/126) |
| A4 packages | Probe a pinned downstream pure-Python use distinct from the standard-library palette. | Record original and reduced source, exact entry points, independent execution, offline behavior and omitted dependencies. [#128](https://github.com/wispsy/echidnae/issues/128) |
| A5 support claim | Reconcile the full declared Python 3.14 scope, with browser host restrictions and native extension ABI recorded explicitly. | Account for supported, refused, divergent and untested cases in a versioned inventory. Evaluate release readiness against its installed-artifact and host gates. [#600](https://github.com/wispsy/echidnae/issues/600), [#36](https://github.com/wispsy/echidnae/issues/36) |


Ordinary generic functions in both profiles bind fresh type parameters for
each declaration. The body and deferred signature capture their declaration
scope. Argument defaults and decorators evaluate in the surrounding scope.
Decorators receive the completed function with its ordered
`__type_params__` tuple. The
[installed type-parameter report](../examples/interpreter_type_parameter_report.py)
covers bounds, constraints, defaults and a deferred generic signature.
Selected `*Ts` and `**P` declarations bind fresh values in functions, classes
and aliases. Ordered metadata, lexical identity and ordinary lazy defaults are
covered by the [variadic report](../examples/interpreter_variadic_type_parameter_report.py).
Starred defaults of built-in tuple aliases are evaluated lazily. The
unpacked alias preserves the origin and argument identities and caches a
successful result. Selected built-in tuple aliases can specialize one
unpacked TypeVarTuple between ordinary parameters, or normalize a sole
ParamSpec from direct type arguments or an explicit tuple or list. Selected
declared aliases forward a single pack into an alias with one TypeVarTuple.
Direct subscriptions retain their arguments. Specializing the alias value uses
the measured arity and retries and caches the declaration default. One
ParamSpec on a generic class accepts concrete types, explicit empty tuples
or lists, ellipsis and a lazy default from an omitted pack. A failed default
lookup can be retried. The finite class cache keys the original hashable
argument shape and keeps list subscriptions uncached. The cache retains up
to 128 entries per class under the normal arena limits. A sole TypeVarTuple
class accepts concrete and explicit empty packs, including a nested empty
tuple argument, and retries a missing lookup before caching an unpacked
tuple default. A required leading TypeVar can precede a TypeVarTuple,
which can either take a lazy unpacked tuple default or be followed by one
required TypeVar. Subscriptions preserve the argument order and raw cache
keys for empty and populated packs. Fresh npm and offline wheel checks
replay argument order, alias construction and lazy default retry.
Broader mixes and unpacked alias
arguments remain under [#125](https://github.com/wispsy/echidnae/issues/125).

Ordinary generic classes use a declaration scope for their bases, body and
methods in classes-source. Their original bases retain the admitted aliases
and the implicit Generic base. Cooperative subclass initializers run in
method resolution order. The [generic class report](../examples/interpreter_generic_class_report.py)
compares a list-derived class, deferred field annotations and original
base identity in fresh installed runtimes.

The optional `annotationlib/1` profile exposes `get_annotations` with VALUE,
STRING and FORWARDREF for ordinary functions and classes. STRING covers
names, dotted names, integers, None, Ellipsis, tuples, subscriptions and
unions in the selected combinations. FORWARDREF retries after NameError
for bare names, tuples and selected builtin alias arguments. Direct reference
evaluation uses explicit locals and globals or the selected defining owner.
Each evaluation can see newly bound names. Successful VALUE reads use the
normal annotation cache. Arbitrary forward expressions, closure-cell
resolution and enum reflection remain under [#125](https://github.com/wispsy/echidnae/issues/125).

Subscriptions of ordinary generic classes expose the selected origin,
arguments and free type parameters. Specialization supports trailing type
parameter defaults, remaining parameters inherited through a specialized
base, and construction through an alias with ordinary `__orig_class__`
assignment. String argument conversion and broader typing alias reflection
remain under [#125](https://github.com/wispsy/echidnae/issues/125).
