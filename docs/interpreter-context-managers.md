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
Exceptional cleanup, wider forms and core-source admission are separate
boundaries.

Generator suspension and close need explicit tests for collection in the body
and during exit. Cancellation, limits and session teardown use the existing
hard interruption path, releasing roots without calling Python exit hooks.
Pattern matching and asynchronous context managers have separate acceptance
criteria in #121 and #34.
