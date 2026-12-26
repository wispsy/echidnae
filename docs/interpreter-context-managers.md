# Synchronous context manager reference

The [CPython 3.14.7 corpus](../tests/fixtures/interpreter/context-managers.json)
is the reference for synchronous `with` under [#121](https://github.com/wispsy/echidnae/issues/121).
It records eight observations and checks the current source refusal in Node
and Chromium. The observations are prerequisites for admitting the syntax.

| Transition | Reference behavior |
| --- | --- |
| Acquire | Evaluate the manager expression once. The pinned interpreter resolves the type's exit descriptor before its enter descriptor, bypassing the instance's attribute hook. It captures the exit callable before invoking enter. |
| Bind | A failed enter registers no cleanup. After enter returns, assignment to the `as` target is within the cleanup region. |
| Nest | Evaluate the next manager only after the previous target is bound. Already-entered managers exit in reverse order if a later acquisition fails. |
| Leave normally | Fallthrough, return, break and continue pass three `None` values. The return value of exit is discarded without truth conversion. |
| Leave exceptionally | Exit receives the active type, instance and traceback. Truth conversion can suppress the exception or raise a replacement with the original as context. Outer managers see normal completion after suppression. |
| Suspend | A yield retains the active manager. Explicit generator close delivers `GeneratorExit` to exit at the suspension site. |

The first runtime slice can admit a single manager with an optional name
target, using the existing owned special-method binding and call
continuations. Keep the captured exit callable, bound result, pending control
transfer and active exception rooted across callback frames and parked
execution. The installed cleanup region begins after enter returns, before
target assignment. Qualify fallthrough, exceptional exit, truth conversion,
return and loop control before adding multi-item lowering or general targets.

Generator suspension and close need explicit tests for collection in the body
and during exit. Cancellation, limits and session teardown use the existing
hard interruption path, releasing roots without calling Python exit hooks.
Pattern matching and asynchronous context managers have separate acceptance
criteria in #121 and #34.
