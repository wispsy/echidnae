# Manual verification

Hosted checks for this project run on demand.

Track A development checks run locally. Use the
[private milestone process](testing.md#fast-development-and-merge-policy)
for integrated qualification and exact final-main verification.

- **GitHub:** choose **Actions → CI → Run workflow** for the full runtime
  checks, or **Actions → npm package → Run workflow** for the npm tests,
  tarball audit and fresh-install smoke test. Select the intended ref;
  check the exact commit recorded in the run before relying on its status.
- **GitLab:** choose **Build → Pipelines → New pipeline** on the intended
  branch, then play **npm-package**. GitLab verifies the npm tarball only;
  it does not publish. The artifact includes its source commit.

Local npm verification needs Node.js 24 and runs from the repository root:

```sh
npm --prefix packages/javascript/echidnae-python test
node scripts/check_npm.mjs
```

A GitHub release record does not publish. Publishing requires an explicit
package selection in the **Independent package releases** workflow,
matching immutable package tags, and `publish: true` on the dispatched run.
The existing registry publishing environments and identity checks still apply.
Leave `publish` false for qualification without an upload.
