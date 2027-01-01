# Source coroutine qualification

The CPython 3.14.7 reference corpus in
`tests/fixtures/interpreter/coroutines.json` records deferred body effects,
argument and closure identity, first resume, exception transport, explicit
close, and abandonment of a suspended owned awaitable. Run it against the
reference interpreter with:

```sh
python runtime/check_classes.py --reference-only --corpus tests/fixtures/interpreter/coroutines.json
```

CPython's `Lib/test/test_coroutines.py` provides the upstream regression
(SHA-256
`e92e517fbc5da70f90e2455cfbe8546fa53405fb42362a91fffc8da4e6731164`
at the v3.14.7 tag). The unchanged body of `CoroutineTest.test_await_7`
and its `run_async` helper pass using finite assertion and type adapters.
The regression covers a generator returned by `__await__` that yields a
value and then returns a result.
`test_func_1` additionally depends on `types.CoroutineType`, `inspect`
and native code flags. `test_cr_await` needs `types.coroutine`, coroutine
inspection and recursive `cr_await`. Those two tests remain outside this
slice. The local observations are independently written and reported
separately from upstream test adoption.

In `classes-source/1`, coroutine calls bind arguments and retain closures
before entering the body. `send(None)` starts a coroutine, and subsequent
sends resume an owned await iterator. A completed coroutine cannot resume.
`close()` forwards cleanup to a suspended delegate. Run the same observations
with `--target node` or `--target browser`, each with `--parked` for forced
collection at execution boundaries.

Each native coroutine `__await__()` call creates a distinct iterator over the
same coroutine. It supports `next`, `send`, single-exception `throw`, and
`close`, and can be returned by a custom `__await__` or driven with `yield from`.
The wrapper implements the iterator protocol. The underlying coroutine owns
completion and reuse across all its wrappers.

Owned async iterators can drive an `async for` loop through type-level
`__aiter__` and `__anext__` lookup. The driver awaits each next result and
ends the loop normally when that operation raises `StopAsyncIteration`.
The reference cases cover target unpacking, break, continue, loop else,
protocol errors for missing hooks and non-awaitable results, and a suspended
next operation resumed or closed by its caller. Failure to acquire an await iterator is reported as an async-for TypeError
with the original error as its cause. Failures while driving an acquired
iterator retain their original exception type. Fresh npm replays these
cases. The installed offline console also stops during an active next
operation, restarts and runs the same iteration again. The same installed
checks cover one positional argument to `aiter` and `anext`. The former checks
the result of `__aiter__`. The latter returns the `__anext__` result intact, so
an owned coroutine remains pending until the caller advances it.

List, set and dictionary comprehensions inside an async function may await in
their elements, filters and iterables. The first iterable is evaluated in the
enclosing scope. Subsequent clauses and nested comprehensions preserve their
own iteration bindings and suspend on the same owned execution path. The
reference cases cover evaluation order, retained results, closing a suspended
await and the source coroutine's traceback and exception handlers. Eager
displays also accept `async for` clauses mixed with ordinary clauses. The first
iterator is acquired before entering the comprehension's iteration bindings.
Async clauses share the async-for protocol, including awaiting next results,
unpacking the target and ending on `StopAsyncIteration` from the next operation.
Generator expressions with `async for` clauses produce owned async generators.
The first iterator is acquired immediately and the body executes on the first
next operation. Await inside the body of a generator expression in an async
function also produces an async generator. When the only await is in the
first iterable, the expression produces a synchronous generator after that
iterable resolves. A nested eager async comprehension can make the enclosing
generator expression async. Explicit await in a generator expression parsed
outside an async function remains a source boundary.

An `async def` body containing `yield` creates an async generator. Its call
binds arguments without entering the body. `__aiter__()` returns the generator,
and `__anext__()` creates a one-use awaitable for the next item. Ordinary
`await` inside the generator can suspend that step before an item is yielded.
The generator rejects a second running step. Exhaustion raises
`StopAsyncIteration` from next, including through `anext` and `async for`.
`asend(value)` creates a one-use awaitable that supplies a value to the
suspended yield expression. An explicit non-None first send to the awaitable
overrides the captured value. `aclose()` drives `finally` suites and can await
their cleanup. Direct `close()` on a next or send awaitable also closes its
generator, including before the step first runs. The single-exception
`athrow(error)` accepts an exception instance or class. User exception
constructors run as owned calls, and constructor failures enter the
generator's exception handler. If that handler first suspends on await, later
sends to the athrow awaitable follow the reference continuation and exhaustion
behavior. Single-exception `throw(error)` on a step can forward through its
pending await or inject from an enclosing coroutine. A malformed single
operand reaches the suspended delegate's `throw` method unchanged. If the
delegate lacks `throw`, invalid operands raise `TypeError` at the driving
call and leave the generator suspended. An async-generator step that
rejects an operand becomes exhausted and clears its running flag.
The two- and three-argument forms of generator, coroutine, coroutine await
iterator and async-generator step `throw` preserve the original arguments
through delegation. Local normalization accepts an optional owned traceback
and calls exception constructors with the reference argument shape. A
delegated `GeneratorExit` closes the delegate before local normalization.
Async-generator `athrow` retains its arguments until driven, including
the arity check. Warning emission and abandonment finalization have
separate acceptance.

An async generator instance exposes `ag_running`, `ag_suspended`, `ag_await`,
`ag_frame` and `ag_code` from the owned execution. Native coroutine and
generator await delegates retain their identity while parked. A frame viewed
before execution keeps its identity and locals through suspension and close.
The generator releases its frame reference at close. `__name__` and
`__qualname__` accept strings, including string subclasses, and preserve their
identity.

Native coroutine instances expose `cr_code`, `cr_frame`, `cr_running`,
`cr_suspended`, `cr_await` and the default `cr_origin` of `None`, plus
writable names. The
await field preserves the source delegate through nested eager comprehensions
and preserves the original wrapper for nested default-bearing `anext` calls.
The read-only `cr_frame` exposes the same owned frame before entry, while
running and during suspension. It becomes `None` on completion or close.
A retained frame still exposes its locals and has no caller while parked.
Through the frame's live `f_locals` proxy, eager comprehension targets
remain visible and writable across await boundaries. The innermost target
shadows enclosing bindings until that comprehension exits. Closing a parked
coroutine unwinds the active scopes and restores the enclosing locals.
Select the `coroutine-origin/1` library profile to use
`sys.get_coroutine_origin_tracking_depth()` and
`sys.set_coroutine_origin_tracking_depth(depth)`. Each module session starts
at zero. A nonzero depth records the nearest visible source frames at
coroutine creation, innermost first, as `(filename, line, function_name)`
tuples. Eager comprehensions contribute their containing source frame and
the original call line. A coroutine keeps its original tuple through
suspension and close, even when the session depth changes. The profile
covers these two `sys` operations and captures frames from the active
source activation.

The native `coroutine` and `async_generator` types expose their ordered
namespaces and stored descriptors. Reading a state descriptor gives the
same value as instance access. Writable name descriptors preserve the
assigned string object. Binding or calling the supported driving methods
through their type descriptors uses the same owned execution and
one-exception throw paths as instance calls. Native finalizers, native
layout size queries and generic type subscription have separate gates.

The two-argument `anext(iterator, default)` calls `__anext__` immediately.
Awaiting its wrapper drives an owned native coroutine and returns the same
default object on `StopAsyncIteration`. Normal results and other exceptions
propagate. Nested default wrappers select the innermost default that handles
exhaustion. Single-exception coroutine `throw` and explicit `close` share the
owned unwind path. A single user exception class is forwarded through native
or custom await delegation. When the iterator lacks `throw`, normalization
uses an owned call before injecting the exception into the coroutine.

A custom default awaitable reacquires its supported iterator through
`__await__` on each send, throw and close. Exhaustion while operating the
iterator returns the default. Acquisition failures propagate with their
original exception type. Generator iterators can run cleanup on abandonment
and remain outside this slice, along with host scheduling.

The default wrapper exposes bound `__await__`, `__iter__`, `__next__`,
`send`, `throw` and `close`. Its iterator is itself. The wrapper forwards
the full `throw` argument list to the native coroutine or the reacquired
owned iterator. Native methods validate their own arity. Direct driving
converts exhaustion into `StopIteration` with the original fallback object.
The same wrapper works through `iter`, `next`, a `for` loop, and list or
tuple construction. Unbound method metadata remains separately scoped.

Owned async context managers are also covered in `classes-source/1`.
The driver resolves the exit method first, awaits entry and exit, and passes
the original exception and traceback to exit before applying suppression.
The reference corpus includes an entry and exit that both suspend, a missing
exit method, and a non-awaitable entry result.
