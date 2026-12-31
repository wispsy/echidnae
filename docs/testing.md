# Validation suites

Local work and CI use `scripts/test_manifest.py` through the same runner. Install
the declared tools with `uv sync --locked --group compiled-build --group browser-tests`.
Interpreter differential checks require the pinned CPython 3.14.7 oracle; use
`UV_PYTHON=3.14.7` on POSIX or set `$env:UV_PYTHON = "3.14.7"` in PowerShell.

Interpreter jobs have a finite 20-minute bound so completed checks can upload
reports and finish cache cleanup. Command selection, assertions and reference
pins remain the same.

CI-13 uses command timings from two successful Linux runs to balance
five interpreter shards, ten browser conformance shards, and three browser
integration shards. New checks use case-count estimates until successful
reports supply timings.
[First run](https://github.com/wispsy/echidnae/actions/runs/51995421200) ·
[Second run](https://github.com/wispsy/echidnae/actions/runs/52027274526)

The generated syntax corpus uses four deterministic case partitions for each
Node/Chromium drain, stepped and parked driver. Each command validates its same
partition against CPython and the independent engine; together the four cover
every case exactly once per driver. This keeps a cold syntax oracle from occupying
an entire browser job. Reference caches retain separate partition identities,
and reports record the selected and total counts. Standalone reference validation
still covers the complete corpus by default. To inspect a single partition:

```sh
uv run --no-sync python runtime/check_classes.py --corpus tests/fixtures/interpreter/syntax-errors.json --parked --case-shard 1 --case-shards 4
```

```sh
# Preview and run only a feature's Node units and differential drivers.
uv run --no-sync python scripts/run_tests.py focused --feature native-descriptors --list
uv run --no-sync python scripts/run_tests.py focused --feature native-descriptors

# The same suites and shard assignments used in CI.
uv run --no-sync python scripts/run_tests.py interpreter --shard 1 --shards 5
uv run --no-sync python scripts/run_tests.py prepare-browser
uv run --no-sync python scripts/run_tests.py browser-conformance --shard 1 --shards 10
uv run --no-sync python scripts/run_tests.py browser-integration --shard 1 --shards 3
uv run --no-sync python scripts/run_tests.py python
uv run --no-sync python scripts/ordinary_browser_smoke.py
uv run --no-sync python scripts/ordinary_browser_smoke.py --aggregations
```

`python` prepares the supplied runtime, checks generated locks, runs Python tests,
builds distributions and checks isolated installations. `interpreter` combines
Node unit and differential checks. `browser` combines browser conformance and
integration checks. `reference` contains standalone CPython reference runs;
`measurements` contains the repeated diagnostic workloads. `full` runs all of
these, including preparation and the short `smoke` suite, in dependency order.
`pr` runs the regression suites without standalone references or measurements.
For application measurements,
place the echidnae-javascript checkout at `build/compiler-reference`, at revision
`804a70fa37ef4ca126519c7222d1862966a63d0c`; CI supplies that reference automatically.

Repeat `--feature` to select multiple check ID substrings. `--list` (or `--dry-run`)
previews commands without executing them. Independent checks use deterministic
weighted shards; packaging and preparation retain their required order. New
`runtime/*.test.mjs` files are included automatically. Add a corpus or a new
driver/profile combination to the manifest alongside its implementation.

The aggregation corpus runs both source profiles in Node and Chromium through
drain, stepped and parked drivers. The ordinary browser acceptance command runs
composed reports after an offline reload, verifies original dynamic callback
frames, interrupts key/comparison/addition callbacks, restarts fresh and accepts
a core-profile update after the old service-worker cache is removed. Pass
`--require-installed` from an isolated wheel environment to verify packaging.

Each invocation writes a JSON report and command logs under `build/test-results/`.
Reports include the tested Git revision, whether the checkout was modified,
selected suites/features, command results and durations. Use `--report PATH` for
a separate report location. Failures print the end of their log and return a
nonzero exit status after the remaining selected checks finish.

Class-corpus differential checks reuse validated CPython reports under
`build/reference-cache` (override with `POCKET_PYTHON_REFERENCE_CACHE`). Cache
identity includes the complete corpus, Python build/host and both reference
drivers; failed or damaged entries are recomputed. Reports record cache hits.
CI looks up reference caches by shard layout and can restore earlier shard
caches when the layout changes. Standalone `--reference-only` checks execute
CPython again to verify the recorded expectations independently. Remove the
directory to benchmark a cold run.

Browser differential requests use two concurrent fresh workers, with the same
10-second per-case deadline and results retained in input order. A failure
terminates the active pool before the browser closes. Set
`POCKET_PYTHON_BROWSER_WORKERS=1` for a serial comparison (accepted range: 1–8).
The loopback fixture server keeps HTTP connections open and buffers the burst
of module imports when fresh workers start. This applies to the local
conformance transport while each case still creates and closes its own worker.
`scripts/benchmark_browser_workers.py --repeats 3` compares 1/2/4/8 workers on
the complete exceptions corpus and requires identical ordered results, including
resource/teardown observations. Use `--corpus PATH` for another corpus. It writes
timings and host/corpus identities to `build/browser-worker-benchmark.json`.
Oracle validation/cache warming runs once before the timed samples and appears
separately as `reference_setup`, so a cold cache cannot bias the serial sample.

The classes console compares its bulk successful language programs through two
installed console host/worker sessions. Each run still creates its own module
session with the shipped profile, libraries, output grant and resource limits.
Corpus stdout comes from the same committed expectations checked independently
by the differential matrix; standalone examples still run isolated CPython.
Representative form submissions, all source-error/diagnostic checks, offline
reloads, service-worker/profile updates and every Stop/Restart cycle retain
their UI paths. The console report records UI/worker counts and elapsed time.

Shard weights prefer the checked-in `scripts/test_costs.json` inventory of
successful command timings. New checks retain the manifest's fallback estimate;
costs affect assignments only, never selection or preparation/packaging order.
To refresh from a passing Linux CI run, download its `interpreter-*`,
`browser-conformance-*` and `browser-integration-*` artifacts under one directory,
then run:

```sh
uv run --no-sync python scripts/update_test_costs.py build/ci-timings \
  --source https://github.com/wispsy/echidnae/actions/runs/RUN_ID
```

The importer records report hashes/revisions, ignores removed IDs, deduplicates
reports and takes the median for repeated samples. Failed, incomplete or invalid
timings are rejected. Review the generated inventory before committing it; do
not mix different platforms or worker configurations. Runner reports now record
the host and worker configuration. The inventory is a scheduling estimate,
never a performance assertion or a substitute for running the complete gate.

## Fast development and merge policy

Use the smallest meaningful local checks for a Track A task. Run its affected
CPython, Node and Chromium comparisons, with installed checks for packaging
and console changes.

Qualify the integrated batch on Ubuntu x64, macOS arm64 and Windows x64 with
the [private reviewed workflow](https://github.com/wispsy/runner-pilot/actions/workflows/toolchain-reviewed.yml).
Supply the PR number, original main, head and tree, plus the preceding branch
head for a stack. Use the receipt to check which affected groups, dependent
consumers and startup, memory and lock smokes ran on each platform.

Select `checkpoint` for cumulative regressions and distribution qualification.
The path selector also escalates shared interpreter, fixture and uncertain
packaging changes. For verified documentation-only metadata changes the
batch rebuilds and installs the distributions, verifies their documentation
URLs and builds the Sphinx site. Reused tool archives must match their
pinned digests. Each receipt records fresh results and omitted groups.

Manual CI dispatch defaults to regression coverage. It runs every Node test,
core and classes source drivers with parked execution where adopted, browser
conformance, offline console and Stop/Restart acceptance, and packaging on
Linux, macOS, and Windows. Select `exhaustive` to add standalone CPython
reference runs, measurements, and installed smoke checks. The release workflow
requests that exhaustive profile whenever its release plan requires full
source qualification.

```sh
gh workflow run ci.yml --ref BRANCH
gh workflow run ci.yml --ref BRANCH -f exhaustive=true
```

For a Track A stack, squash the child into its immediate parent, working back
to the PR targeting main. Check each squash head and verify that the root PR
has the qualified tree and the expected main base before merging it. Qualify
any changed tree before merging. Passing descendant evidence covers its
ancestors at the same tree and base. Verify exact final main once through the
private workflow using the exact main commit. For a batch that produced
artifacts, compare each platform’s new hashes with its reviewed receipt. Reserve additional runs for changed trees, failed lanes
and release qualification.

Re-run affected checks when implementation changes, conflicts require edits,
checks fail, or overlapping changes create a concrete integration concern.
For other ordinary squash merges, reuse successful checks for that review
tree and verify the merged main. Test reports and run links identify the
scope and revision of the evidence.
