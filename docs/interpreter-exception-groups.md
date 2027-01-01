# Exception group reference

The [CPython 3.14.7 corpus](../tests/fixtures/interpreter/exception-groups.json)
records observations for [#124](https://github.com/wispsy/echidnae/issues/124).
The corpus distinguishes adopted native APIs and handler stages from reference
cases that still require explicit source refusal in Node and Chromium.

| Behavior | Reference observation |
| --- | --- |
| Construction | Group children form an immutable tuple. `BaseExceptionGroup` selects `ExceptionGroup` when every child is an `Exception`. Empty child sequences, non-exception children and base exceptions in `ExceptionGroup` have separate errors. |
| Partition | Split and subgroup preserve the original shape, leaf identities, traceback and chaining metadata. A predicate tests groups before descendants. Subgroup reconstruction can call a subclass's `derive` for both halves. |
| Handler selection | Selectors run in source order, even after every leaf has matched. Handler bodies receive only matched leaves from the remainder. A selector failure propagates immediately with the current active exception as context. A matched ordinary exception appears in a temporary group. An unmatched ordinary exception escapes with its identity intact. Group classes cannot be selectors in `except*`. |
| Merge | A bare reraise with unchanged traceback, cause and context rejoins surviving leaves in the original tree order. Newly raised errors keep their matched context and stay outside later clauses' input. The outward exception combines new failures and surviving original leaves when both are present. |
| Unwind | Finally runs once after clause processing. Suspending inside a handler preserves the selected subgroup and the pending remainder across resume. |

Adopt construction and native storage before exposing recursive partition
operations and overridable derive. Partition state must own its pending
subgroups, callable and partial results, charge work for each visited node
and preserve callback-visible metadata. Shared subtrees may occur at multiple
positions, so repeated leaf identity does not make those occurrences
interchangeable.

Implement clause selection and outward merge on the same owned execution
machine. Root the original exception, matched subgroup, remainder, handler
state and newly raised errors until the final transfer. Qualify selector
failure, exceptions during derive, metadata changes before reraise, generator
suspension, cancellation and cleanup before admitting the syntax. Report
reference behavior, independent-runtime matches and intentional refusals
separately.
