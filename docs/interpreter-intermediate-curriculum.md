# Intermediate Python curriculum

Run each example with CPython 3.14.7 or paste it into a console configured
for the corresponding interpreter profile. Each example prints results that
make evaluation order and state visible.

| Example | Profile | Observations |
| --- | --- | --- |
| [Inventory expressions](../examples/interpreter_intermediate_expressions.py) | Core and classes | Chained comparisons, short-circuit operand values, dictionary expansion and comprehensions, extended unpacking, slicing, assignment expressions. |
| [Recurring schedule keys](../examples/interpreter_range_keys.py) | Core and classes | Structurally equal ranges in dictionaries, tuples and frozen sets, including huge ranges. |
| [Recurring departures](../examples/interpreter_range_search.py) | Core and classes | Range count and index on signed strides and huge bounds, plus a missing departure. |
| [Order calls and closures](../examples/interpreter_intermediate_calls.py) | Core and classes | Left-to-right operand evaluation, positional-only and keyword-only binding, starred arguments, duplicate-key failure, default arguments and independent closure cells. |
| [Cooperative classes](../examples/interpreter_intermediate_classes.py) | Classes | Descriptor `__set_name__`, class keywords and `__init_subclass__`, C3 diamond order, cooperative `super()`, property lookup, class method binding and inconsistent MRO rejection. |

Use the same runnable files for the pinned CPython comparison and the
independent engine. Pass `--target browser` to replay in Chromium. Use
`--stepped` or `--parked` to check instruction-boundary execution.

```sh
python3.14 runtime/check_classes.py \
  --corpus tests/fixtures/interpreter/intermediate-curriculum.json \
  --target node
python3.14 runtime/check_classes.py \
  --corpus tests/fixtures/interpreter/intermediate-curriculum.json \
  --profile core-source/1 --target node
```

The [curriculum corpus](../tests/fixtures/interpreter/intermediate-curriculum.json)
also captures an explicit classes-profile boundary. Equal-size set mutation
during iteration needs set-table cursor semantics under
[#117](https://github.com/wispsy/echidnae/issues/117). This case executes on
the pinned reference and currently refuses in the independent engine. The
[container contract](interpreter-practical-containers.md) and
[owned hashing contract](interpreter-object-hashing.md) track related adopted
primitives. The [compatibility inventory](interpreter-compatibility.md) tracks
the broader source and value families.

## Lazy sensor uploads

Select `itertools-recipes/1` with `classes-source/1` to run the
[sensor example](../examples/interpreter_iterator_recipes.py). It flattens
multiple readings with `chain.from_iterable`, sends fixed-size batches with
`batched`, and compares adjacent readings with `pairwise`. The example shows
when each source is read and how strict batching handles a partial upload.

The profile supplies `chain` (including `from_iterable`), `pairwise` and
`batched` as owned Python iterators. Reading, index conversion and truth
conversion run under the session budgets. The supported workload covers
single-pass sources and ordinary exhaustion. The rest of itertools, native
introspection and serialization, reentry into the same iterator, and exact
constructor argument diagnostics are outside this profile.

```sh
python3.14 runtime/check_library_profiles.py --itertools-recipes --target node
python3.14 runtime/check_library_profiles.py --itertools-recipes --target browser
```

## Grouped orders and reusable callbacks

Select `record-tools/1` with `classes-source/1` for the
[order example](../examples/interpreter_record_tools.py). Use
`collections.defaultdict` to group lines by customer, `functools.reduce` to
fold an iterator, `functools.partial` to set default pricing arguments, and
`operator.itemgetter`, `attrgetter` and `methodcaller` for selectors.

The profile supports an ordinary missing-key factory and shallow copying with
`defaultdict.copy()`, positional argument prefixes and keyword overrides
in `partial`, and single or multiple attribute/item selections. Dotted
attributes and method calls use the engine's ordinary descriptor and argument
dispatch. The profile covers these exports only. It excludes placeholder
binding, partial flattening and descriptors, native metadata and
serialization, and specialized defaultdict representation and union behavior.

```sh
python3.14 runtime/check_library_profiles.py --record-tools --target node
python3.14 runtime/check_library_profiles.py --record-tools --target browser
```
