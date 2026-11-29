# CI

Every check runs on the organisation's own runners: the `boxd-public` scale set for this public repository. No job uses
a GitHub-hosted runner, and every action is pinned by commit.

## The required check

`ci` is the one required check, and it fails closed. The `docs` job builds the site and the `check` job runs the code
gate; `ci` needs both, runs with `if: always()`, and fails unless each one succeeded. A failed or skipped job therefore
fails `ci`, instead of skipping it green.

| Job | Runs |
| --- | --- |
| `docs` | `mkdocs build --strict` with the pinned requirements in `docs/requirements.txt` |
| `check` | the whole gate: lint, typecheck, bundle, the committed-dist freshness check, tests, the pack check, conformance, docs drift and the forbidden scan |
| `ci` | the aggregate required check; it fails unless both `docs` and `check` succeeded |

The gate is the same one a person runs locally with `npm ci --ignore-scripts && npm run check`; see
[Testing](testing.md).

## The other workflows

- `release` runs on a tag `v*`. It checks that the tag names `package.json`'s version, runs the gate, packs the tarball
  with the conformance report and `SHA256SUMS`, and creates the GitHub Release. See [Release](release.md).
- `docs` runs on a push to `master`. It builds the site strictly and publishes it to GitHub Pages. The master turns
  Pages on; until then the site is not served.

## Pull requests

A pull request from a fork waits for approval before its jobs run. CI checks `master` and every pull request; it never
pushes to a branch.
