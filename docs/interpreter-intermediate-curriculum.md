# Intermediate Python curriculum

Run each example with CPython 3.14.7 or paste it into a console configured
for the corresponding interpreter profile. Each example prints results that
make evaluation order and state visible.

| Example | Profile | Observations |
| --- | --- | --- |
| [Inventory expressions](../examples/interpreter_intermediate_expressions.py) | Core and classes | Chained comparisons, short-circuit operand values, dictionary expansion and comprehensions, extended unpacking, slicing, assignment expressions. |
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
also captures two explicit classes-profile boundaries. Equal range keys need
structural range hashes under [#116](https://github.com/wispsy/echidnae/issues/116).
Equal-size set mutation during iteration needs set-table cursor semantics under
[#117](https://github.com/wispsy/echidnae/issues/117). Both cases execute on
the pinned reference and currently refuse in the independent engine. The
[container contract](interpreter-practical-containers.md) and
[owned hashing contract](interpreter-object-hashing.md) track related adopted
primitives. The [compatibility inventory](interpreter-compatibility.md) tracks
the broader source and value families.
