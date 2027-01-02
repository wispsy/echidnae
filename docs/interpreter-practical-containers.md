# Practical container APIs

Track A [#600](https://github.com/wispsy/echidnae/issues/600) adopts
focused language slices under [#116](https://github.com/wispsy/echidnae/issues/116).
The independent source corpus uses CPython 3.14.7, with separate observations
for classes-source/1 and explicitly shared core-source/1 cases. Bytecode versions
4 and 5 retain their existing meanings. Native dictionary convenience methods
use their own lookup contracts. Subtype subscription has a separate missing-key hook.

| Stage | Exact API | Status and boundary |
| --- | --- | --- |
| LA-1 | `list.copy()`, `list.clear()`, `list.reverse()` | Implemented. No arguments or keywords. Copies are fresh shallow base lists; mutation keeps the original list identity and returns None. Native bound/unbound/rebound calls validate their receiver. |
| LA-2 | `list.insert(index, object, /)`, `list.pop(index=-1, /)` | Implemented. Signed-64-bit index conversion precedes current-length bounds/clipping; owned callbacks may mutate the receiver. Pop returns the original element. |
| LA-3 | `list.count(value, /)`, `tuple.count(value, /)`, list/tuple `index(value, start=0, stop=sys.maxsize, /)` | Implemented. Identity fast paths and owned equality/truth callbacks scan current contents; positional index bounds convert in order and saturate to signed-size limits. |
| LA-4 | `list.extend(iterable, /)` | Implemented for adopted iterables, including owned length hints after acquisition. Self-extension snapshots the native payload, including subclasses; iterator failures retain the appended prefix. User hints refuse before binding or consumption and remain under #116. |
| LA-5 | `dict.get(key, default=None, /)`, `dict.setdefault(key, default=None, /)`, `dict.pop(key[, default], /)` | Implemented. Owned hash/equality uses one hash per lookup, retains exact stored keys/defaults/values and restarts after key mutation. Empty pop bypasses hashing. LA-12A preserves original failed-key arguments; see the ordinary exception contract. |
| LA-6 | `dict.keys()`, `dict.values()`, `dict.items()` | Implemented. Fresh live ordered views support len/truth, iteration and owned membership; native subtype owners stay rooted. View `mapping` returns a fresh live read-only proxy; subtype proxy dispatch is covered by LA-251–LA-253. |
| LA-7 | Composed source/offline acceptance | Composed record queues, native subclasses, callbacks, suspended views, modules and dynamic source have reference cases. The offline console covers fresh source, callback errors, interruption/restart and profile updates. Integration does not imply the remaining #116 APIs. |
| LA-226–LA-228 | `str.strip(chars=None, /)`, `str.lstrip(chars=None, /)`, `str.rstrip(chars=None, /)` | Trim both, leading or trailing ends by Python whitespace or an explicit set of Unicode code points. Unchanged exact strings preserve identity. Native methods accept string subtypes and return base strings. |
| LA-229–LA-231 | `str.find(sub[, start[, end]], /)`, `str.replace(old, new, /, count=-1)` | Search uses Python code-point indices and optional slice bounds. Replacement uses non-overlapping matches, including boundaries between code points when the old text is empty. Bounds and count use owned index conversion in classes-source/1. Replacement obeys the shared text length limit. |
| LA-232–LA-234 | `str.split(sep=None, maxsplit=-1)`, `str.join(iterable, /)` | Split uses Python whitespace or a literal code-point separator, with owned maxsplit conversion in classes-source/1. Join collects adopted iterables before checking item types and preserves an exact string used as its sole item. Iterator callbacks and hints retain their order. The shared container and text quotas apply. |
| LA-492–LA-494 | `str.startswith(prefix, start=None, end=None, /)`, `str.endswith(suffix, start=None, end=None, /)` | Match by code point after positional bound conversion. Bounds accept None and owned index callbacks. Tuple elements are checked in order through the first match, including string and tuple subtypes. Bound and unbound methods share the native receiver check. |
| LA-758 | `str.find`, `str.rfind`, `str.index`, `str.rindex`, `str.count` | Positional start and end use Python code-point boundaries. Index methods raise `ValueError` on a missing substring. Counts use nonoverlapping matches. Empty substrings match code-point boundaries. The needle type is validated before bound callbacks. |
| LA-759 | `str.rsplit(sep=None, maxsplit=-1)` and `str.split` | Splitting takes literal Unicode separators or Python whitespace. Reverse splitting counts matches from the right while returning pieces in source order. The maxsplit callback runs before separator validation, and list results share the container limit. |
| LA-760 | `str.partition(sep, /)`, `str.rpartition(sep, /)` | Select the first or last literal separator by code point and return the original separator object. If the separator is missing, the applicable element is the original receiver, including subtypes. Empty separators raise `ValueError`. |
| LA-761 | `str.removeprefix(prefix, /)`, `str.removesuffix(suffix, /)` | Remove one complete nonempty affix. Unchanged exact strings preserve identity, and subtype results use the base string type. |
| LA-762 | `str.splitlines(keepends=False)` | Recognizes Python Unicode line boundaries and consumes CRLF as a single separator. The keepends option uses owned truth conversion. A final separator does not create an empty trailing result. |
| LA-763 | `str.expandtabs(tabsize=8)` | Expand tabs to the next code-point column stop. CR and LF reset the column. Nonpositive sizes remove tabs, and the result uses the shared string length limit. |
| LA-764 | `str.center`, `str.ljust`, `str.rjust`, `str.zfill` | Pad to a signed code-point width with an optional one-character fill. Centering follows Python's odd-width distribution and zero fill preserves a leading ASCII sign. Owned width conversion precedes fill validation. |
| LA-765 | `str.isascii`, `str.isspace`, `str.isprintable`, `str.isidentifier` | Reuse Python whitespace, printability and Unicode identifier characters. The identifier predicate uses the complete string and accepts valid identifiers regardless of normalization or keyword status. |
| LA-766 | `str.isalpha`, `str.isalnum`, `str.isdecimal`, `str.isdigit`, `str.isnumeric` | Use Unicode 16.0.0 data generated from CPython 3.14.7. Each method requires a nonempty string and tests all its code points against the corresponding reference property. |
| LA-767 | `str.islower`, `str.isupper`, `str.istitle` | Require at least one cased code point. Lowercase and uppercase ignore uncased code points. Title case requires upper- or titlecase at the start of each cased run and lowercase thereafter. |
| LA-768 | `str.upper()`, `str.casefold()` | Use Unicode 16.0.0 full code-point mappings generated from CPython 3.14.7. Mappings can expand one code point to several, and output stays within the shared string length limit. |
| LA-769 | `str.lower()` | Uses Unicode 16.0.0 full lowercase mappings. Greek capital sigma maps to final sigma only after a cased code point and before no cased code point, skipping case-ignorable characters on both sides. |
| LA-770 | `str.title()`, `str.capitalize()`, `str.swapcase()` | Use full title, upper and lower mappings. Title case starts a new cased run after an uncased code point. Capitalize titlecases the first code point and lowercases the rest. Swapcase leaves titlecase-only characters unchanged. Lowercase conversion uses the surrounding input for final sigma. |
| LA-771 | `str.maketrans(from_text, to_text, delete_text, /)` | Construct a bounded dictionary from equal-length source and replacement strings. Later occurrences overwrite duplicate code points. An optional third string marks those code points for deletion. |
| LA-772 | `str.maketrans(table, /)` | Accept an exact dictionary. A one-character string key becomes its code-point integer. Integer keys and values retain identity and dictionary insertion semantics. Owned key callbacks run through ordinary dictionary insertion. LA-776 qualifies live traversal when a callback mutates the source. |
| LA-773 | `str.translate(table, /)` | Look up each code-point integer in an exact dictionary, list or tuple. A missing entry retains the code point, None deletes it, and valid integers and strings replace it. The expansion limit is checked throughout. LA-774 extends lookup to owned subscriptions. Native Latin-1 single-character identity remains separate. |
| LA-774 | Owned `str.translate` lookup | Subscription uses the table type's ordinary descriptor and mapping rules. A `LookupError` subtype retains the code point, while other errors propagate. ASCII prefix caching, fallback to general Unicode lookup, and deletion runs preserve the callback sequence observed on CPython 3.14.7. Translation holds the table and bounded output across owned calls. |
| LA-775 | Reentrant owned dictionary probes | Lookup, membership, insertion, deletion, and key convenience methods revalidate the candidate after equality and truth conversion. An unchanged slot uses the current value, including after unrelated deletion. A replaced table or lost candidate restarts from the already computed query hash. |
| LA-776 | Live dictionary cursors | Forward keys, values, and items use the live dictionary slots and a remaining-count guard. Reverse traversal starts from the original high slot. Size changes invalidate the iterator and exhaustion releases its owner. Exact-dictionary `str.maketrans` uses the same slot walk without the iterator's size or remaining-count guards, matching its native entry cursor even when source callbacks replace entries. |
| LA-236–LA-238 | `dict.copy()`, `dict.clear()`, `dict.popitem()` | Copies are shallow base dictionaries. Dense native copies preserve stored hashes without callbacks. Sparse owned copies reinsert with stored hashes, and subtypes with a custom iterator use their mapping methods. Clear keeps the dictionary and its live views. Popitem removes and returns the most recently inserted surviving entry with its stored identities. |
| LA-239–LA-241 | `dict.__getitem__(key, /)` and subtype `__missing__` | An unsuccessful native subtype subscription dispatches to the current type's descriptor with the original key. It ignores instance attributes and retains owned hash, equality and hook failures. Convenience methods and exact dictionaries keep their ordinary lookup behavior. |
| LA-242–LA-244 | `dict.update([other], /, **kwargs)` | Native dictionaries use stored hashes. Other mappings use their `keys` and item protocol. Iterable sources materialize each pair before writing it. Positional entries precede keywords, failures retain the accepted prefix, and original equal keys keep their identity and position. |
| LA-245–LA-247 | `dict([source], /, **kwargs)`, `dict.__init__(self, [source], /, **kwargs)` | In classes-source/1, constructors populate a fresh dictionary and native initializers merge into existing storage. Both share dictionary update ordering, stored hashes, mapping probes and pair materialization. Initialization preserves aliasing and partial writes on errors. |
| LA-248–LA-250 | `dict.fromkeys(iterable, value=None, /)` | In classes-source/1, the bound class is called before iteration. All entries share one value; equal keys keep the first key and position. Exact native dictionary and set inputs reuse stored hashes when building an exact dictionary. Subtype outputs use owned item assignments. |
| LA-251–LA-253 | `dict_keys.mapping`, `dict_values.mapping`, `dict_items.mapping` on dictionary subtypes | Retain the actual subtype after the view is released. Reads, mapping methods, membership, length, iteration, display, hashing, comparison and union use its owned operations. The proxy stays read-only. Mapping-pattern rest copies through the backing subtype's keys and item protocol. |
| LA-254 | `list.remove(value, /)` | Removes the first identity or equality match from the live list and returns None. Owned equality and truth callbacks can mutate the list. A successful comparison removes the current item at the matching index if it still exists. |
| LA-255 | `dict_keys.isdisjoint(other, /)`, `dict_items.isdisjoint(other, /)` | Stream adopted iterables and stop at the first common element. Exact sets and set-like dictionary views use the shorter operand for iteration. Live item membership accepts native tuple subtypes and preserves owned key hashing, value comparison and truth conversion. |
| LA-256–LA-258 | `dict_keys` and `dict_items` rich comparisons | Compare against native sets, frozensets and set-like dictionary views. Cardinality determines when to check inclusion. Native descriptors return NotImplemented for other operands. Live item comparison supports unhashable values when neither side needs to hash the whole item. |
| LA-259–LA-261 | `&`, `\|` and `-` on `dict_keys` and `dict_items` | Produce fresh mutable sets from native views and adopted iterables. Intersection streams membership, union retains the first equal element, and difference streams removal from a private copy of the left operand. |
| LA-262–LA-264 | `^` on `dict_keys` and `dict_items` | Iterable operands contribute distinct elements. Two items views cancel equal pairs before hashing the surviving pairs, so equal unhashable values can cancel. Composed source and installed-package tests cover comparisons, algebra and live mutation in both profiles. |
| LA-266–LA-274 | `list.sort(*, key=None, reverse=False)` | Stable in-place ordering returns None. Reverse truth precedes detachment and key calls follow input order. Callback writes to the list are discarded when the items are restored. Growth raises ValueError after a successful sort. |
| LA-275–LA-283 | Frame-local sources for `dict`, native update and in-place union, dictionary displays and keyword calls | The mapping captures ordered keys and reads live values. Construction applies keywords last. Native update and in-place union preserve partial writes. See the [frame-locals contract](interpreter-generator-frames.md#frame-locals-as-a-construction-source). |
| LA-284–LA-286 | Large native keys and items views | A native keys view can initialize a result set in one allocation pass. Comparisons, disjointness and algebra between large native views of the same kind use charged, operation-local lookup indexes. Source mutations remain visible on later calls. |

LA-193–LA-195 separately adopt [min/max and sum](interpreter-aggregations.md),
including owned key/comparison/addition callbacks and composed offline reports.
LA-196–LA-201 add [lazy map/filter/enumerate/zip](interpreter-traversals.md)
with owned callbacks, strict traversal and composed reports.
LA-202–LA-210 adopt [reversed, construction/expansion hints and stable sorted](interpreter-ordering-traversals.md).
The ordering contract also covers in-place list sorting. The acceleration applies
to exact dictionaries with at least 32 entries per indexed operand, using integer,
boolean, string and None keys. Items views require values from those same families.
Hash collisions within an indexed operand, subtype owners and callback-bearing
operands use the existing owned operations. These paths still share the VM's
work and memory budgets. The existing container limit accepts a 1,024-element
result and raises the container budget error at 1,025.

`practical-containers.json` records exact source observations. The shared test
manifest runs the admitted profiles in Node and Chromium through draining,
instruction stepping and parked execution. Tests distinguish semantic successes
and errors from unsupported operations. Method-name availability alone is not
API support. Logical item/work/memory limits and cancellation continue to apply;
zero teardown observations measure logical owners rather than host RSS.

Run `examples/interpreter_containers.py` as ordinary Python for the grouped-record
and work-queue example. The offline acceptance driver builds an independent
console and executes the same source:

```sh
python scripts/run_tests.py focused --feature practical-containers --feature object-scope-inventory
python scripts/object_integration_browser_smoke.py --containers
```

The earlier extension-hint refusal is now adopted as LA-206. The differential
matrix records positive cases separately from explicit refusals.
Ordinary exception argument/chaining and generic subclass semantics are specified
in the [exception contract](interpreter-exceptions.md). No library, package,
host capability or release promise follows from this container slice.

The LA-6A ownership follow-up (#616) retains dictionary-subclass owners through
forward, reversed and explicit native view iterators after temporary views are
discarded. Exhaustion releases the extra owner edge. Exact-dictionary iterators
retain their existing layout and accounting.
