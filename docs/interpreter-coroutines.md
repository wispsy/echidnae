# Source coroutine qualification

The CPython 3.14.7 reference corpus in
`tests/fixtures/interpreter/coroutines.json` records deferred body effects,
argument and closure identity, first resume, exception transport, explicit
close, and abandonment of a suspended owned awaitable. Run it against the
reference interpreter with:

```sh
python runtime/check_classes.py --reference-only --corpus tests/fixtures/interpreter/coroutines.json
```

CPython's `Lib/test/test_coroutines.py` is the upstream candidate inventory
(SHA-256
`e92e517fbc5da70f90e2455cfbe8546fa53405fb42362a91fffc8da4e6731164`
at the v3.14.7 tag). `CoroutineTest.test_await_7` covers a generator returned
by `__await__` that yields a value and then returns a result.
`test_func_1` additionally depends on `types.CoroutineType`, `inspect`
and native code flags. `test_cr_await` needs `types.coroutine`, coroutine
inspection and recursive `cr_await`. Those two tests remain outside this
slice. The local observations are independently written and reported
separately from upstream test adoption.
