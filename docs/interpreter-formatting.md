# Bounded repr and str protocols

INT-REPR-01 adopts the next C3 protocol contract. The reference matrix in
`tests/fixtures/interpreter/formatting.json` pins CPython 3.14.7. Reference-only
success does not execute or certify the independent engine. INT-REPR-02 implements
the 58 adopted source cases and nine explicit future refusals. INT-REPR-03
delivers offline-console acceptance. The class console now has 38 source comparisons,
13 acceptance groups and nine Stop/Restart cycles. Its
[payload evidence](measurements/2026-10-22-formatting.json) records the complete
application and unchanged historical resource baselines.

The subsequent [t-string milestone](interpreter-templates.md) qualifies valid
structured literals and the selected `string.templatelib` API with installed
npm and offline Chromium evidence. The sections below retain their individual
checkpoint context.

## Exact surface

The adopted R1 stage adds repr(x) for None, bool, arbitrary integers, strings and
user instances with an adopted __repr__ slot. repr takes exactly one positional
argument. Primitive repr is available in core-source/1 and classes-source/1;
class source and custom slots still require the explicit class profile.

str() returns an empty string. str(x) retains the current None/bool/int/string/
exception-message forms and adds user __str__ dispatch. Existing strings and
strings returned by an adopted hook retain their identity. This stage adopts
zero or one positional argument, without encoding/errors or object= keyword
forms. Invalid call signatures raise Python TypeError. Deferred signature forms
earn no compatibility credit.

print retains its positional-only interface and default space/newline behavior,
adding these instance string conversions. Arguments are evaluated once, left to
right, before print begins converting them. A caller can retain a builtin in a
variable or pass it through an adopted callback; formatting must use the same
operation path in each case.

Default address-bearing object/class/function/module
displays, exception repr, further numeric format specifications, f-strings and
t-strings remain explicit future work in INT-TEXT-01.
An instance with no adopted representation must fail UNSUPPORTED rather than
receive an invented default display. Primitive value support does not imply its
full display API. Direct attribute access to a missing root object method retains
the current profile boundary.

## Slot selection and validation

Implicit repr selects __repr__ through the instance type's current C3 MRO.
Implicit str selects __str__, falling back to __repr__ only when the type has no
str slot. Instance fields affect explicit attribute access, while implicit
formatting bypasses them. Replacement/deletion affects later operations; a
retained bound method keeps its original callable.

Use the existing descriptor rules for functions, retained methods, static/class
methods, properties, custom __get__ and callable slot objects. Bind once and then
invoke once through ordinary VM frames. A present None or non-callable slot
raises TypeError. A failing __str__ binding propagates, including AttributeError, and must not
fall back to __repr__. Repr has a distinct optional-lookup rule: binding
AttributeError selects the default object display, which this slice explicitly
defers with UNSUPPORTED. Other repr binding errors, callback-body exceptions and
invalid results propagate. This rule also applies when str selected repr because
the str slot was absent. The optional truth-binding recovery rule remains separate.

An implicit hook must return an actual adopted Python string. A None, bool,
integer, container or user instance result raises TypeError; do not stringify or
recursively reinterpret it. Explicit obj.__str__()/obj.__repr__() remains an
ordinary call and returns its raw result without this protocol validation.
Errors keep the original caller source and any entered Python callback frames.
Nested repr/str, active exceptions, return/finally and constructor behavior use
the common unwinder.

## String representation

Quote selection and escaping follow the pinned reference: prefer single quotes,
use double quotes when that avoids escaping a single quote, escape the selected
quote and backslash, and use the reference control-character/hex escapes. Preserve
printable Unicode code points, including astral characters and combining marks.
Escape nonprintable/unassigned/private/surrogate/separator code points according
to the pinned Unicode 16.0.0 printability classification. Do not rely on a host
JavaScript engine's potentially different Unicode database.

Commit reproducible generated classification data, its generator and the Unicode
notice in the engine's complete asset closure. Bound each output append and charge
classification/escaping work. The existing 65,536-code-point string limit still
applies to the expanded representation, with a hard budget error before an
unbounded host allocation. Unicode classification changes require an explicit
version decision and new evidence.

## Print sequencing and output ownership

CPython writes an earlier argument and the separator before invoking a later
argument's __str__. Preserve this ordering when a binding/body itself prints or
raises. For example, a hook that prints "inner" and returns "outer" makes
`print("start", instance, "end")` produce `start inner\nouter end\n`.
A failing hook leaves the earlier prefix visible and adds no trailing newline;
the caller's exception handler can continue output from that point.

Keep the existing primitive-only print path and its single output write. Before
entering a user formatting callback, flush the already converted prefix and its
separator, then retain the original arguments and next position in a bounded
owned continuation. Resume with the validated returned string and convert the
remaining arguments in order. Do not hold an unaccounted text buffer across a
pause. Output writes retain their existing logical external leases and aggregate
output limit; extra segments on the new callback path have their own explicit
lease costs. This does not promise CPython file-write granularity or file objects.

## Execution and resource rules

Use owned unary/format phases and exhaustive immutable completion roots on the
existing Execution machine. Primitive formatting stays synchronous; user code
enters ordinary frames without a nested evaluator, recursive drain or Promise
per primitive operation. Pending print arguments, receiver, descriptor/callable,
outer operands and returned strings stay rooted until the new owner is installed.
Retain before release, including exception and allocation-failure paths.

Instruction pauses must match draining for stdout, side effects, exceptions and
teardown. Closing a paused operation abandons pending output/conversions without
running Python cleanup, as for existing hard cancellation. Retain bounded Python
frame/implicit-dispatch depth, work, memory and total-output accounting; native
wrapper unwrapping remains work-bounded without consuming Python-frame depth.
Cover recursive hooks, descriptor/builtin redirect cycles, real callback OOM,
work/output limits, cancellation and zero logical bytes/objects/roots/frames/
external owners after close. Existing composed baselines must stay unchanged for
programs that do not use the new formatting surface.

Additive admission keeps bytecode 4/core-source/1 and bytecode 5/classes-source/1;
the engine fingerprint identifies the changed implementation. Refresh engine and
library/application locks and retain exact-revision source and browser reports.
The independent engine remains outside released Python distributions until its
release gate. The parent class milestone stays open for indexing, iteration and
equality/hash, with async applications and the later Wasm backend separate.

References: [repr/str data model](https://docs.python.org/3.14/reference/datamodel.html#object.__repr__),
[repr()](https://docs.python.org/3.14/builtins/functions.html#repr),
[str()](https://docs.python.org/3.14/builtins/functions.html#func-str), and
[implicit lookup](https://docs.python.org/3.14/reference/datamodel.html#special-method-lookup), and
[pinned CPython repr slot](https://github.com/python/cpython/blob/v3.14.7/Objects/typeobject.c).
The live documentation may describe a later maintenance version; executable
expectations remain pinned to 3.14.7.

## Float representations

LA-190 adopts binary64 `repr`, `str` and positional `print` in both source
profiles, including native descriptors and compatible float subclasses. Finite
values select the shortest decimal that round trips, then the closest decimal
and even ties, using exact integer ratios. Python fixed/scientific thresholds,
exponent padding, `.0`, signed zero, `inf` and `nan` spellings are explicit.
This is independent of JavaScript number display. The bounded conversion charges
work before exact arithmetic and creates an owned string through the usual value
limits. Existing profile and bytecode versions retain their meaning.

The pinned corpus includes exponent boundaries and adjacent floats, subnormal and
maximum finite values, deterministic binary64 samples and explicit native calls.
Format specifications and other display families are tracked under #127 and #184.

## Recursive container representations

LA-191 adds native list, tuple and dict `repr`, `str` and positional `print`,
including compatible native subclasses. Nested values call their Python `repr`
slots on the owned execution machine. Shared aliases display independently;
active recursive lists, tuples and dictionaries use `[...]`, `(...)` and `{...}`.
Traversal reads live list lengths and dictionary positions; each dictionary
key/value pair is retained before its key callback. Existing mutation APIs keep
their own admission boundaries.

Representation state lives in immutable continuations with exhaustive roots for
the receiver, captured item, key text and an arena-owned list of rendered pieces.
The recursion guard follows active continuations and frames, so exceptions,
collection, interruption and close naturally release it. Text, item, work and
depth limits remain bounded. Primitive-only printing retains its original path.
Callback-bearing property-name diagnostics now use the same container renderer;
their original assertions and source frames are retained in the adopted cases.
Set, view, range and default address-bearing displays remain separate.

LA-192 composes report records, retained callback fields, generator cleanup,
registry modules and dynamic source. The runnable `examples/interpreter_display.py`
is accepted through an installed offline console. The dedicated ordinary-display
browser check covers fresh source, original dynamic frames, Stop/Restart during
list and dictionary key callbacks, waiting updates and a core-profile offline
reload. Node/Chromium differential checks retain drain, stepped and parked
execution, including zero logical teardown. These observations do not adopt
format specifications, f/t-strings, additional libraries or DOM capabilities.

LA-192A keeps the legacy bytecode-3 display boundary; expanded float/container
display belongs to source bytecode 4/5. It also reconciles three earlier syntax
cases whose qualified metadata tuples can now be displayed, retaining their
original assertions and adding full native-field/argument observations. The
independent prior-compound metadata boundary remains explicit at field access.

## ASCII representations

`ascii(object, /)` applies the adopted `repr` operation once, then escapes each
non-ASCII code point in the result with lowercase hexadecimal digits and the
Python `\x`, `\u` or `\U` width. Existing ASCII characters, including
backslashes from `repr`, pass through. An already ASCII result retains its
identity and any string subtype. Escaping produces an exact string and is
subject to the same work, text and allocation limits as other displays.

Both source profiles admit the builtin. Classes-source/1 uses the same
type-level descriptor binding, callback ordering, error propagation and owned
continuations as `repr`. The formatting corpus and installed console exercise
nested values, interruption during a representation callback, and fresh offline
execution. Availability is bounded by the representation types above.

## The format builtin and string specifications

`format(value, format_spec="", /)` accepts a positional value and an optional
string specification. Both profiles admit empty specifications for adopted
native displays and the string mini-language below. Classes-source/1 also
admits `object.__format__` and `str.__format__` descriptors and owned
`__format__` methods. Owned lookup uses the actual type or metaclass, binds
once, passes the original specification object and requires a string result.
The callback may return a subtype, which retains its identity. The default
object descriptor delegates an empty specification to the existing `str`
operation and raises `TypeError` for a nonempty specification.

Native string formatting supports a one-code-point fill, left (`<`), right
(`>`) and center (`^`) alignment, decimal width, decimal precision and
optional `s` presentation. A leading ASCII zero supplies the zero fill when
the specification omits a fill. Width, precision and padding count Unicode
code points. Shortening applies before padding, and odd center padding adds
the extra position on the right. For a nonempty specification that leaves
the value unchanged, the result retains the original string or subtype.
An empty specification on an exact string also retains identity. String
subtypes use the existing `str` operation for the empty specification.

Precision is clamped to the input length. Width and allocated output use the
65,536-code-point text limit. Invalid specifications raise Python errors
before output allocation. The pinned corpus checks layout, diagnostic order,
descriptor behavior and suspended callbacks. Installed npm and wheel checks
exercise composed report formatting, with browser Stop/Restart and fresh
offline source execution.

Locale-aware specifications, broader default representations, t-strings and
broader malformed f-string diagnostic parity remain under #127.

## Native integer specifications

Both source profiles admit native integer decimal (`d`, also the default
presentation for a nonempty specification), binary (`b`), octal (`o`),
and hexadecimal (`x` and `X`). The same grammar applies to booleans with
a nonempty specification. An empty specification uses the existing display,
including `True` and `False`. Classes-source/1 supports the reflected
`int.__format__` descriptor, inherited integer slots and owned overrides.

The specification accepts signs, radix prefixes, Unicode fill, alignment
including `=`, and decimal width. Commas group decimal digits by threes.
Underscores group decimal digits by threes and binary, octal and hexadecimal
digits by fours. Sign-aware zero padding participates in digit grouping, so
a separator can take the output past the requested minimum width. The hard
65,536-code-point text limit applies to both requested width and the actual
result. Integer precision and negative zero coercion raise `ValueError` for
the adopted presentations.

Locale-aware presentations, other float presentations and nonempty complex
format specifications remain under #127.

## Integer character presentation

The `c` presentation converts integer and boolean payloads into a single
Unicode code point in either source profile. The original payload supplies the
ordinal, including for inherited `int.__format__`. The accepted range is
U+0000 through U+10FFFF, including surrogate code points. Width, fill and
alignment count code points. The usual 65,536-code-point text limit applies.

Signs, alternate form, grouping, explicit precision and negative zero
coercion raise `ValueError`. Out-of-range integers raise `OverflowError`.
The native-long diagnostic uses the interpreter's signed 64-bit boundary.

[Pinned CPython formatter](https://github.com/python/cpython/blob/v3.14.7/Python/formatter_unicode.c)

## Native fixed-point specifications

Both source profiles admit `f` and `F` for native floats. Exact binary64
ratios determine the rounded value with ties to even. The default precision
is six decimal places. The alternate form retains a decimal point at zero
precision, and `z` clears the sign of a rounded negative zero before sign
selection. `F` capitalizes infinity and NaN.

The layout uses the integer sign, fill and alignment rules with separate
comma or underscore grouping for integral and fractional digits. Fractional
groups count from the decimal point. Sign-aware zero padding participates in
integral grouping. Precision and output length are bounded before large
allocations. Classes-source/1 exposes the native descriptor and preserves
owned overrides.

Percentage presentation scales by 100 in binary64 before fixed-point rounding
and appends `%`, including for infinity and NaN. Integers and booleans also
admit `f`, `F` and `%`. Native integer conversion rounds the payload to binary64 and raises
`OverflowError` when it cannot produce a finite value. Integer subtypes
can supply `__float__` through the existing owned numeric protocol. Spec
parsing precedes the callback and rendering follows its result.

## Native scientific specifications

The `e` and `E` presentations round to the requested number of fractional
digits before rendering one leading digit and a signed decimal exponent. A
rounding carry adjusts the exponent. Exponents have at least two digits.
The default precision is six. Signs, alternate form, fractional grouping
and bounded field layout follow the fixed-point rules. Integer subtypes
use the same owned float conversion as for `f` and `%`.

## Native general specifications

The `g` and `G` presentations round to a number of significant digits.
Precision defaults to six and an explicit zero means one significant digit.
After rounding, exponents below −4 or at least the precision use scientific
notation. The fixed layout applies at other exponents. Trailing fractional
zeros and a bare decimal point are omitted unless the alternate form is set.
The capitalized form uses `E`, `INF` and `NAN`.

The general presentation uses the same sign, signed-zero, grouping,
alignment and integer conversion rules as the other adopted real
presentations. The C-locale `n` presentation uses these general-format rules.

## Implicit float presentation

Both source profiles accept a nonempty float specification with the
presentation omitted. Without precision the formatter uses the same
shortest decimal and exponent thresholds as `repr`. An explicit precision
counts significant digits, with zero treated as one. Scientific notation
starts at the rounded exponent `precision - 1` or below exponent −4.
Fixed output always includes a decimal point and at least one fractional
digit. The shared numeric layout handles signs, `z`, alternate form,
Unicode fill, and integral and fractional grouping.

## Native complex representations

Both source profiles use shortest round-trip decimals for the real and
imaginary components. A positive-zero real component uses pure imaginary
shorthand, such as `2j`. A negative-zero real component remains visible,
as in `(-0+2j)`. Components omit the extra fractional zero used by float
display, retain the sign of zero and infinity, and spell NaN as `nan`.

The same representation is available through `repr`, `str`, `ascii`,
positional `print`, an empty `format` specification, and nested native
containers. Classes-source/1 preserves owned representation overrides and
exposes the native descriptor through `complex.__repr__`. The inherited
`object.__str__` still dispatches to the receiver's actual repr slot.

## Native complex specifications

Both source profiles admit nonempty specifications for complex values.
Explicit `e/E/f/F/g/G` formats both components with the selected real
presentation, inserts the imaginary sign and appends `j`. With no presentation
code, the native complex layout uses parentheses and omits a positive-zero
real component. Without precision it uses shortest decimals. With precision
it uses significant-digit rounding and the general presentation threshold.
Integral and fractional digit grouping apply to each component. Sign and
`z` affect signed zero independently for both components.

Width and fill align the complete value by Unicode code point. Zero fill
and `=` alignment raise `ValueError`. The total result must fit the
65,536-code-point budget. Owned `__format__` overrides and direct native
descriptor calls use the existing classes-source/1 paths. Complex `n`
uses the C-locale general format for each component.

## Basic formatted string literals

Both source profiles admit `f` and `rf` literals, including triple quotes,
ordinary escapes, doubled braces and implicit concatenation with adjacent
text literals. The compiler keeps f-strings as expressions even when they
contain only text. They never become docstrings.

Replacement expressions run left to right in their enclosing Python scope.
Each result uses the adopted empty-specification format protocol before the
next field is evaluated. An owned `__format__` may pause or raise at the
field. The remaining parts stay on the owned execution stack. String
assembly checks the aggregate code-point budget before allocating the result.

[Python 3.14 formatted string grammar](https://docs.python.org/3.14/reference/lexical_analysis.html#f-strings)

## Formatted string conversions, specifications and debug fields

`!s`, `!r` and `!a` call the adopted string, representation and ASCII
protocols before formatting. The literal syntax resolves these operations
independently of Python bindings with those names. A literal format
specification uses the same grammar and owned dispatch as `format()`.

Debug fields include the expression's original source and whitespace
through the debug equals sign and up to the next field delimiter. A debug
field defaults to `!r` when it has neither an explicit conversion nor a
format specification. An explicit empty specification still uses the
normal empty-specification format protocol.

## Nested specifications and multiline expressions

Nested fields build the outer format specification. The outer value and its
conversion run before the nested fields. The outer format call runs after
the completed specification is available. The admitted depth is two nested
specification fields, as in the pinned CPython release. A nested f-string
literal has its own specification depth and still counts toward the overall
source nesting budget.

Embedded expressions use the surrounding Python scope and admit reused
quotes, comments, physical continuations and multiline expressions. A debug
label omits comments belonging to its own replacement field and preserves
the source of nested quoted literals. Format callbacks retain the field and
callback spans, and may pause or raise through the normal execution machine.

The pinned corpus covers both source profiles. Isolated npm installation
and the offline wheel console exercise composed reports, and the wheel
console exercises stopping inside a nested format callback and restarting
with fresh source. The [native syntax contract](interpreter-syntax-errors.md)
records the qualified malformed f-string diagnostics. Broader embedded
expression diagnostics, named Unicode escapes, t-strings and structured
template APIs remain open.

## String format fields

`str.format(*args, **kwargs)` renders escaped braces, automatic and explicit
decimal positional fields, and named fields. Decimal position digits follow
Python's Unicode decimal table. Named fields use exact keyword spellings
and can appear alongside either positional numbering mode. Fields execute
left to right through the adopted empty-specification format protocol.
Classes-source/1 also admits the unbound descriptor and owned callbacks.
A nonempty brace-free string is returned by identity. Empty input returns
an exact empty string, including when the receiver is a string subtype.

A field can follow its argument with dotted attributes and bracketed
subscriptions. Decimal bracket contents select integer indices. All other
nonempty bracket contents select the exact string key, including literal
punctuation. Each attribute or item lookup runs before the next component
is read. Owned descriptors and subscription methods run in the ordinary
classes-source/1 frames.

`str.format_map(mapping, /)` retrieves named fields directly by
subscription. Repeated fields repeat the lookup and can observe mutations.
Dictionary subtype `__missing__` and owned `__getitem__` run through the
same path as explicit subscription. Positional fields raise `ValueError`.
Invalid native sequence keys and out-of-range positions retain the underlying
subscription error. A failed lookup ends the field before conversion or
nested specification evaluation and leaves subsequent fields unevaluated.

The first nonempty field can supply the result object directly, including a
string subtype returned by an owned `__format__`. A later field or nonempty
literal copies that result into an exact string. Nested specifications are
always assembled as exact strings.

Conversion flags `!s`, `!r` and `!a` run after field lookup. A literal or
nested specification then uses the same native and owned format machinery
as `format()`. One nested specification level is admitted. Nested fields
share argument numbering and mapping lookup with the enclosing string.
The outer conversion runs before the nested fields, and the outer format
callback runs after their specification is complete. The accumulated string
respects the engine's code-point and memory budgets across suspended callbacks.

Default exception `repr` uses the actual exception class name and the stored
arguments. A single argument is rendered without a tuple comma. Each
argument uses its own `__repr__` in order, including when `!r` or `!a` triggers
the conversion. Classes-source/1 admits inherited and explicit
`BaseException.__repr__` calls and preserves owned exception overrides.

Ordinary exception string display renders zero arguments as an empty string,
one through its string conversion, and multiple through the representation of
the stored tuple. KeyError's inherited string descriptor uses the argument's
representation for the single-argument case. Explicit BaseException
descriptor calls use its own conversion rules even for a KeyError receiver.
A tuple conversion keeps its original arguments through suspension or
mutation of the exception's `args`, and a failed callback stops the display.

## Default object representations

Ordinary instances in classes-source/1 use the actual type for
`<module.qualified_name object at 0x…>`. The hexadecimal number is the
runtime identity returned by `id()`. Builtin modules and non-string module
metadata use the type's simple name alone.

`object.__repr__(value)` selects the default directly. The inherited
`object.__str__(value)` calls the actual type's representation slot, which
can invoke an owned method. Ordinary `str()` and `repr()` validate the
returned string. Empty formatting specifications, f-string debug fields,
conversion flags and container representations use these same protocols.

If binding an owned representation descriptor raises `AttributeError`,
the slot falls back to the simple type name. Errors from the method body
propagate.

## Numeric presentation in the C locale

Both source profiles admit `n` for integers, floats and complex numbers.
Integer `n` uses ungrouped decimal digits and keeps the full integer
payload. Float and complex `n` use general presentation with a decimal
point and no thousands separator. Width, precision, alignment, signs
and their ordinary validation and budgets apply. Explicit grouping
separators are invalid with `n`. Other locales remain under #127.
