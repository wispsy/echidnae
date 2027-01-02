# Sets, binary sequences and logical buffers

INT-VALUES-01 uses CPython 3.14.7 as the executable semantic reference.
The staged `value-families.json` corpus separates reference observations from
independent source execution. A reference-only result never establishes support.
Core-source/1 and classes-source/1 retain bytecode versions 4 and 5.

V1/V2/V3 are implemented; Future cases retain explicit refusals.

## Finite delivery contract

| Stage | Adopted surface |
| --- | --- |
| V1 | `set()` / `frozenset()` with zero or one positional iterable, set displays including starred expansion, length/truth/iteration/membership/equality, primitive subset ordering and `\| & ^ -` algebra. `add`, `discard`, `remove`, `pop`, `clear`, `copy`, `update`, `union`, `isdisjoint`, `issubset`, `issuperset`, `intersection`, `intersection_update`, `difference`, `difference_update`, `symmetric_difference`, `symmetric_difference_update`; frozen sets are immutable and hashable using the stored hashes of their admitted elements. |
| V2 | ASCII bytes literals including raw/adjacent literals and byte escapes; `bytes` / `bytearray` from no argument, a nonnegative integer, an adopted iterable of byte integers, another binary value, or text plus an explicit encoding. Integer iteration/indexing, slicing, membership, equality/order, concatenation/repetition, bytearray scalar assignment, append, pop, clear and reverse; `hex`, `fromhex`, `maketrans`, `translate`, `join`, `startswith`, `endswith`, `removeprefix`, `removesuffix`, `strip`, `lstrip`, `rstrip`, `partition`, `rpartition`, `split`, `rsplit`, `decode`, text `encode` and binary repr/str. |
| V3 | One-dimensional unsigned-byte `memoryview` over owned bytes/bytearray or another live view. Integer indexing/iteration, strided slicing, scalar and fixed-width slice writes through mutable aliases, equality, readonly hashing, synchronous context management, `release`, `tobytes`, `tolist`, `toreadonly`, `hex` and finite metadata (`obj`, `readonly`, `format`, `itemsize`, `ndim`, `nbytes`, `shape`, `strides`, `suboffsets`, contiguity flags). |
| Future | Set comprehensions, broader set methods, set-algebra callbacks, non-strict codec policies, additional codecs, buffer casts/formats/dimensions, native buffers remain separate slices. |

Construction, set membership and selected set mutations use the existing owned
iterator/hash/equality dispatch for user objects in classes-source/1. Byte
construction and indexing use type-level integer conversion; `bytes` additionally
adopts type-level `__bytes__` with a validated immutable bytes result. Callback exceptions
propagate through ordinary frames; only iterator advancement exhaustion completes
construction. Set and bytearray construction do not consult user length hints;
bytes construction with a user length hint explicitly refuses before callbacks.

`set.update(*sources)` accepts the adopted iterables in source order. Earlier
insertions survive a later error. Exact dictionaries and native sets supply
cached key hashes, and updating a set from itself leaves its storage intact.
`set.union(*sources)` and `frozenset.union(*sources)` use the same source order,
with fresh base-family results. Each union copies its receiver before
iterating additional sources, so callbacks can mutate the original independently.
`isdisjoint(other)` short-circuits at the first shared element. Exact native
sets and frozensets use cached key hashes; other inputs use the owned
iterator and hash protocols.
`issuperset(other)` stops at the first missing element. `issubset(other)`
tracks distinct receiver matches from an owned iterable and stops when
every receiver key has been seen. Native set storage supplies cached hashes
and permits a cardinality check before traversal.
`intersection(*sources)` returns a new base-family container and retains
the matched representatives from its native or iterable sources.
`set.intersection_update(*sources)` replaces the receiver contents only
after all sources succeed. If the same key objects survive, an existing
iterator remains valid.
`difference(*sources)` returns a fresh base-family result containing the receiver's
surviving representatives. The first native set or exact dictionary may be
probed with cached key hashes. General iterables are consumed against a copy.
`set.difference_update(*sources)` removes elements as each source is processed.
Earlier removals survive iterator and hashing failures, and passing the receiver
as a source clears it at that position in source order.
`symmetric_difference(other, /)` constructs the result from the operand before
comparing it with the receiver. `set.symmetric_difference_update(other, /)`
uses stored keys for native sets and exact dictionaries. Other iterables are
consumed and deduplicated before toggling membership. Iterator callbacks may
mutate their own aliases during acquisition. A failed acquisition leaves
membership changes from the method unapplied.
`set.pop()` removes an arbitrary stored key and returns that object without
hashing or equality callbacks. Empty receivers raise `KeyError`. A removal
invalidates existing iterators under the same size-change contract as other
set mutations.

Set order is deliberately unspecified; cases compare membership and counts rather
than CPython's incidental iteration order. Equal numeric keys retain one element.
Set size mutation invalidates a live iterator. Equal-size structural mutation and
mutation during key equality retain the dictionary machinery's explicit refusal.
Set algebra and subset ordering initially admit primitive keys; user-key forms
refuse before invoking callbacks. Hash values are private implementation values:
equality implies equal hashes, without promising CPython's salted hash numbers.

`hex(sep=..., bytes_per_sep=1)` emits lowercase ASCII digits for bytes,
bytearray and logical memoryviews. An ASCII string or byte separator is
optional. Positive group sizes count from the right and negative sizes count
from the left. Grouping uses a signed C-int index conversion before separator
length validation. Contiguous views and mutable buffers retain an export
through a separator length callback. Noncontiguous views snapshot their
logical byte order before that callback. The text allocation limit applies
to the complete result, including separators.

`bytes.fromhex(source, /)` and `bytearray.fromhex(source, /)` read ASCII
strings or contiguous owned bytes-like values. ASCII whitespace is allowed
between complete byte pairs. Non-ASCII text, invalid digits and a missing
final nibble retain their CPython diagnostics. Derived constructors receive
one immutable `bytes` argument after successful parsing. Strided sources
must be contiguous as logical views before they can be passed to these methods.

`bytes.maketrans(from, to, /)` and `bytearray.maketrans(from, to, /)` produce
an immutable 256-byte table from equal-length contiguous owned buffers. Later
pairs win for duplicate source bytes. `translate(table, /, delete=b'')` takes
a contiguous 256-byte table or `None` for identity. It checks deletion against
the source bytes before mapping. Unchanged exact bytes preserve identity.
Bytearray results are independent of the receiver and its live exports.

Binary `join(iterable, /)` accepts contiguous owned bytes-like items. Generic
sources are materialized before element validation. A live mutable separator
cannot resize during acquisition, and writes within its existing size are
visible in the joined result. A one-item bytes join returns the exact bytes
item when possible. Bytearray joins produce new storage.

Binary `startswith(affix, start=0, end=None, /)` and the matching `endswith`
accept a contiguous bytes-like operand or a tuple of operands. Positional bounds
convert through owned index callbacks before matching, and tuple checks stop at
the first match. `removeprefix(affix, /)` and `removesuffix(affix, /)` remove a
whole nonempty match. Exact bytes retain identity without a removal. Mutable
results have independent storage, including when no affix matches.

Binary `strip(chars=None, /)`, `lstrip` and `rstrip` remove only adjacent
selected bytes from the applicable ends. Without an explicit set they use ASCII
whitespace. A contiguous bytes-like operand supplies an unordered trim set.
Exact bytes retain identity for a no-op, and bytearray results have independent
storage even when the input still has a live view.

Binary `partition(sep, /)` and `rpartition(sep, /)` select the first and
last occurrence of a nonempty separator respectively. Bytes retains the matched
separator and preserves the original receiver on a miss. Bytearray also accepts
strided logical separator views and returns three independent mutable pieces.
`split(sep=None, maxsplit=-1)` and `rsplit` accept a contiguous explicit separator
or use ASCII whitespace. Both convert the owned maxsplit index before reading
buffers, enforce the result list limit, and preserve the unexamined remainder
on the side opposite the scan direction.

Bytes and bytearray `isascii`, `isalpha`, `isalnum`, `isdigit`, and `isspace`
classify ASCII byte values. `isascii()` is true for empty inputs. The other
predicates require at least one byte.

`lower`, `upper`, `capitalize`, `title` and `swapcase` map ASCII letters
and leave all other bytes unchanged. `islower`, `isupper` and `istitle`
require a cased byte and ignore uncased bytes when checking case. For title
case an uncased byte also starts a new group. Case mapping returns a base
binary value with independent storage for bytearray results, including
when the original has live logical views.

`center`, `ljust` and `rjust` accept a positional width and an optional
one-byte bytes or bytearray fill. Width conversion runs first and may invoke
an owned index method. `zfill` inserts zeros after a leading ASCII sign.
No-op padding retains exact bytes identity. Bytearray padding returns an
independent base value, and new output is bounded by the binary length limit.

`expandtabs(tabsize=8)` converts the tab size through the integer-index
protocol. CR and LF reset the byte column, and nonpositive sizes remove tabs.
`splitlines(keepends=False)` splits at CR, LF and CRLF, with no trailing
empty piece after a final separator. The keep-ends option uses owned truth
conversion before inspecting the input. Both methods return independent
bytearray storage and enforce the existing binary and container limits.

`find`, `rfind`, `index`, `rindex` and `count` accept a contiguous owned
binary operand or byte integer. Optional positional slice bounds convert
before an owned needle's index method. Searches honor directional overlaps,
while `count` advances by each complete match. Empty needles match byte
boundaries in the selected range. Missing index results raise `ValueError`.

`replace(old, new, count=-1, /)` uses nonoverlapping matches and accepts
contiguous owned binary buffers. It retains both operand exports while an
owned count index runs. Fixed-size writes during that callback affect the
replacement, and the exports are released on success or error. An empty old
operand matches byte boundaries. Unchanged exact bytes retain identity.
Bytearray produces independent storage.

UTF-8, ASCII and Latin-1 default to strict conversion with Python Unicode
error classes. Encoding and decoding also accept `ignore`, `replace` and
`backslashreplace`. Encoding accepts `xmlcharrefreplace` for decimal
references. The same policies apply to text input to bytes and bytearray.
The [codec logging example](../examples/interpreter_codec_escapes.py)
shows reversible escape sequences for malformed bytes and visible
diagnostics for unrepresentable Unicode scalars. Backslash decoding emits
one `\xNN` per byte of the invalid span. XML references apply to encoding
errors. An invalid byte with the XML handler raises TypeError.
UTF-8
recovery consumes the invalid prefix before the next byte or end of input.
ASCII recovery consumes one invalid byte at a time. Replacement emits U+FFFD
for each consumed span, and Latin-1 has no invalid byte sequences.
Lone surrogates must raise UnicodeEncodeError; a host encoder must not silently
replace them. Malformed UTF-8 raises UnicodeDecodeError. Codec names are normalized
for the finite adopted aliases; unknown encodings raise LookupError and recognized
unadopted policies/codecs refuse explicitly.

The [packet-header example](../examples/interpreter_decode_buffer.py) uses
`str(object, encoding, errors)` with bytes, bytearrays and contiguous logical
byte views. This form takes an explicit encoding or errors option and uses
the same bounded decoder as `bytes.decode()`. Released and noncontiguous
views fail. Without encoding or errors, `str(object=...)` retains ordinary
display dispatch. Custom buffer providers and wider codecs remain separate.

Binary values contain at most 65,536 bytes; sets retain the 1024-element container
limit. Work, logical allocation, recursion and cancellation budgets apply before
growth or callbacks. Frozen values and views retain explicit arena edges, paused
operations retain partial construction, and repeated close releases all owners.
These are logical quotas, not host RSS or native-memory measurements.

Views retain their underlying owned buffer and a bounded logical selection. Slices
alias that buffer and survive release of a parent view. Release is idempotent;
subsequent data operations on that view raise ValueError. Equality retains self identity and returns false against other values; a previously cached readonly hash remains available.
Readonly views over mutable bytearrays remain unhashable, matching the owner.
In classes-source/1, a writable view slice takes a bytes, bytearray, or live
view source of the same logical shape. Source acquisition precedes bound
conversion. A transient export retains the source across callbacks, and
overlapping aliases copy through a staged byte snapshot before writing.
A synchronous memoryview context returns the original view on entry and
releases that view on normal or exceptional exit. Separately held child
views remain live and keep their underlying export.

`bytearray.append(item, /)` and `pop(index=-1, /)` support owned index
conversion in classes-source/1. A length change requires every live
memoryview export, including child views, to be released or collected.
Argument conversion and range validation precede the resize guard.
`clear()` checks that same guard for a nonempty bytearray. `reverse()`
keeps the length fixed, so writable, readonly, and strided child views
observe the reordered bytes through the existing owner.
`resize(size, /)` accepts an owned index, fills newly grown bytes with
zero, and leaves equal-length buffers accessible through live exports.
`insert(index, item, /)` clamps the position after both owned conversions.
`remove(item, /)` removes the first matching byte. The shared export
guard runs after conversion and lookup succeed. Scalar deletion uses the same
guard after signed index conversion and bounds checking.
`copy()` returns independent mutable storage. `extend(source, /)`
accepts owned binary values, contiguous logical views, and adopted iterables
of byte integers, including class iteration and indexed fallback in
classes-source/1. Iterable acquisition precedes the source length hint.
Hints do not preallocate storage. All bytes are converted under the binary
budget before the destination changes, and any resize checks current exports.
`+=` concatenates adopted binary values and contiguous logical views in
place. A nonempty self-concatenation raises BufferError because the source
export protects the same bytearray. `*=` converts an owned index before
reading the current buffer length, checks signed count and binary growth
bounds, and retains the receiver and its aliases.

In classes-source/1, bytearray slice assignment and deletion support contiguous
and signed extended slices, with owned bytes, bytearrays, logical views, and
adopted iterables as replacement sources. Staging a general iterable does
not consult a length hint. Non-bytearray inputs and
self-assignment are staged before converting the original slice bounds again.
Equal-length writes stay visible through live views; length changes and
empty extended-slice assignments or deletions check the export guard.
Core-source/1 retains its existing target syntax limits.

## Verification

Run the reference with:

```sh
python runtime/check_classes.py --reference-only --corpus tests/fixtures/interpreter/value-families.json
```

Adopted stages must additionally pass Node and Chromium in draining and
instruction-boundary drivers, with explicit shared core cases, zero logical
teardown and offline console source/cancellation/update checks. Existing composed
resource baselines and package allowlists remain required.

LA-777 adopts hashes of frozen sets containing owned keys. The aggregate
uses each member's insertion-time hash, including through tuple, slice, and
nested frozen-set hashes. Equal frozen-set dictionary keys reach owned
comparison when their elements require it. The hash callback's result may be
an integer subtype, whose stored value is normalized without invoking its
conversion or hash methods.

References: [sets](https://docs.python.org/3.14/builtins/stdtypes.html#set-types-set-frozenset),
[binary sequences](https://docs.python.org/3.14/builtins/stdtypes.html#binary-sequence-types-bytes-bytearray-memoryview)
and [buffer views](https://docs.python.org/3.14/builtins/stdtypes.html#memoryview).

This batch does not complete all builtin methods, generators, object/exception
protocols, formatting, libraries or native-extension compatibility. Those remain
in their established issue families; publication and hosting retain separate gates.

## Accepted source and offline evidence

The complete matrix has 136 class observations: 122 CPython comparisons and 14
explicit future refusals. The 103 shared core observations contain 93 comparisons
and ten refusals. CI independently executes all eight Node/Chromium, class/core,
drain/step combinations, including source identities and zero logical teardown.

The integrated suite has 349 Node tests and 59 Python tests. The eight composed
execution resource baselines are unchanged. Offline console acceptance has 350
source comparisons, 39 acceptance groups and 84 Stop/Restart cycles. New source
uses sets, strict codecs, bytes hooks and aliasing views after an offline reload;
the waiting class-to-core update retains the primitive APIs.

The [payload record](measurements/2026-10-26-value-families.json) retains the same
699-byte application fixture and records 536,295 complete core payload bytes,
with exact file hashes, notices and compressed archives. It describes its measured
working-tree/revision state and logical/host-memory scopes; it makes no performance
or device-compatibility claim.

Build the composed example with `python -m examples.interpreter_values`, adding
`--core` for primitive keys. Remaining set methods/algebra callbacks, user bytes
length hints, memoryview casts/formats, non-strict
codecs and native buffers remain unfinished. INT-VALUES-01 stays open for these
continuing APIs; generators, object/exception protocols, formatting and libraries
retain their own established tasks.

Runtime strict encoding/decoding failures expose native exception fields and
arguments through LA-38–LA-43; see [the exception contract](interpreter-exceptions.md).
Decoder snapshots preserve exact bytes content after mutable-input changes.
The one-byte CPython bytes-cache identity difference is explicitly recorded
under #117, outside successful differential counts.

The installed npm and offline wheel checks exercise the selected
bytearray mutation methods with live child views. The offline console
stops during pop and resize index conversion while an export is live,
then restarts and replays the resize guard.

Native bytearray display uses the actual subclass name and the bytearray
quote-escaping rules. Bound and unbound native `__repr__` and `__str__`
agree for the selected layouts. Ordinary calls honor an owned override.
