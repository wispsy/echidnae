# Releasing

All packages are maintained in `wispsy/echidnae` and released independently.
Advance the owning distribution's version; do not reset its version line during
a rename. Keep runtime compatibility scope and notices explicit in its README.

| Distribution | Metadata | Immutable tag | Environment |
| --- | --- | --- | --- |
| echidnae | packages/python/echidnae/pyproject.toml | `echidnae/vVERSION` | `pypi` |
| echidnae-javascript | packages/python/echidnae-javascript/pyproject.toml | `echidnae-javascript/vVERSION` | `pypi-javascript` |
| echidnae-json | packages/python/echidnae-json/pyproject.toml | `echidnae-json/vVERSION` | `pypi-json` |
| echidnae-fetch | packages/python/echidnae-fetch/pyproject.toml | `echidnae-fetch/vVERSION` | `pypi-fetch` |
| echidnae-python | packages/python/echidnae-python/pyproject.toml | `echidnae-python/vVERSION` | `pypi-python` |
| @echidnae/python | packages/javascript/echidnae-python/package.json | `npm-python/vVERSION` | `npm` |

Every PyPI Trusted Publisher uses repository `wispsy/echidnae`, workflow
`release.yaml`, and the corresponding environment above. Individual components
must not depend on the umbrella or install an `echidnae/__init__.py` file.

1. Update metadata, dependency bounds, documentation and tests on a focused PR.
   Update `uv.lock`. Review compiler changes and refresh
   `scripts/lock_compiler.py --write`; interpreter/library asset changes have
   their own explicit lock refresh scripts.
2. Run affected tests and package checks. Python releases retain exhaustive
   Node/Chromium, reference, measurement and platform qualification. Runtime
   source changes require the corresponding full PR CI; npm releases verify
   the exported API, exact tarball contents and an isolated installation.
   Metadata-only npm releases reuse passed runtime evidence. Release artifact
   hashes always require explicit verification.
3. Merge accepted changes and create the package-qualified tag on that reviewed
   commit. Push without moving or replacing an existing tag. The tag and
   owning metadata must agree exactly.
4. Publish its GitHub Release, or dispatch `release.yaml` at that exact commit
   with the owning package selected. `all-python` qualifies and publishes the
   five Python distributions together and requires all five matching tags.
   Each distribution still uses its own PyPI environment and publisher.
5. Verify actual registry artifact hashes and isolated installations. Existing
   versions are rebuilt and hash-compared; conflicting files abort instead of
   being silently skipped. Record release evidence on the owning issue/Project.
   Registry processing can lag an accepted upload; verification waits for up
   to two minutes and interrupted verification jobs can be resumed afterward.

```sh
uv sync --locked --all-packages --group browser-tests --group compiled-build
uv build --all-packages --out-dir dist/python
uv run --no-sync python scripts/check_distributions.py
npm --prefix packages/javascript/echidnae-python test
node scripts/check_npm.mjs
```

The first npm upload uses a maintainer-supplied token outside the repository and
interactive browser/passkey approval from a real terminal:

```sh
npm publish dist/npm/*.tgz --access public --tag alpha --auth-type=web
```

After that package exists, configure its npm trusted publisher for
`wispsy/echidnae`, `release.yaml`, environment `npm`, with publish permission:

```sh
npm trust github @echidnae/python --repo wispsy/echidnae --file release.yaml --env npm --allow-publish --yes
```

The trusted-publisher command also requires the maintainer's authentication.
Validate it with a subsequent version published by the GitHub workflow. Future
npm releases use OIDC; no npm token is committed or required as a repository
secret. Alpha npm versions use the `alpha` dist-tag; stable versions use `latest`.
On an explicitly approved alpha promotion, set `npm_latest=true` when
dispatching the release workflow. Promotion requires the trusted publisher's
dist-tag permission. The workflow verifies the published README and tags
against the qualified package.

Original component repositories and `history/` branches preserve source
history. The maintainer handles old PyPI project deletion manually after the
replacement releases have been verified. Release workflows never delete them.
