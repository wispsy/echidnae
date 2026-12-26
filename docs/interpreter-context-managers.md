# Synchronous context manager reference

The [CPython 3.14.7 corpus](../tests/fixtures/interpreter/context-managers.json)
is the reference for synchronous `with` under [#121](https://github.com/wispsy/echidnae/issues/121).
The corpus distinguishes admitted behavior from explicit source refusals in
Node and Chromium.

| Transition | Reference behavior |
| --- | --- |
| Acquire | Evaluate the manager expression once. The pinned interpreter resolves the type's exit descriptor before its enter descriptor, bypassing the instance's attribute hook. It captures the exit callable before invoking enter. |
| Bind | A failed enter registers no cleanup. After enter returns, assignment to the `as` target is within the cleanup region. |
| Nest | Evaluate the next manager only after the previous target is bound. Already-entered managers exit in reverse order if a later acquisition fails. |
| Leave normally | Fallthrough, return, break and continue pass three `None` values. The return value of exit is discarded without truth conversion. |
| Leave exceptionally | Exit receives the active type, instance and traceback. Truth conversion can suppress the exception or raise a replacement with the original as context. Outer managers see normal completion after suppression. |
| Suspend | A yield retains the active manager. Explicit generator close delivers `GeneratorExit` to exit at the suspension site. |

LA-214 admits a single manager with an optional name target in classes-source/1.
The verified `with` instruction consumes one manager and enters a statement
block in the same loop context. Owned descriptor binding captures exit before
enter, then installs the cleanup region before binding the name. Fallthrough,
return and loop control all invoke the captured exit with three `None` values.
LA-215 adds exceptional cleanup. Exit receives the actual exception type and
instance and the owned traceback chain. Its result undergoes normal Python
truth conversion while the original exception is active. A truthy result
suppresses it, and failure in exit or truth conversion replaces it with the
original as context. Explicit generator close takes the same path with
`GeneratorExit`.

The traceback argument is identical to `value.__traceback__` during cleanup.
Its read-only `tb_lineno` and `tb_next` fields expose the source chain without
retaining Python frames through the traceback object. Frame and instruction
reflection, construction and mutation retain their separate scope under #124.

Parked collection, cancellation, repeated close and hard limits are exercised
inside the body, exit and exit-result truth conversion. The machine releases
owned roots without invoking Python exit hooks during hard interruption.

LA-216 admits multiple items, including parenthesized lists, and general
assignment targets. Items lower to nested verified cleanup regions. Each
manager expression runs after the preceding target is assigned. Assignment
uses the ordinary unpacking, attribute and subscription operations inside the
cleanup region. Compiler-owned temporary cells used in assignment release
their values before exit, including when a setter raises.

The reference matrix includes all eight original cases. Native memoryview
context methods retain their own boundary under #117. Core-source/1 remains
outside synchronous context-manager admission, with pattern matching under
#121 and asynchronous context managers under #34.
