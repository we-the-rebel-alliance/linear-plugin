# CI

Every check runs on the organisation's own runners: the `boxd-public` scale set for this public repository. No job uses
a GitHub-hosted runner, and every action is pinned by commit.

## The required check

`ci` is the one required check, and it fails closed. The `plugin` job calls the organisation's reusable plugin CI, and
`pack` runs the one step of the local gate it does not. `ci` needs both, runs with `if: always()`, and fails unless each
one succeeded. A failed or skipped job therefore fails `ci`, instead of skipping it green.

| Job | Runs |
| --- | --- |
| `plugin` | the reusable plugin CI: `check` (lint, typecheck, the committed bundle, tests, `plugin-kit check` and `plugin-kit docs --check`), `docs` (`mkdocs build --strict`), `actionlint`, `install` (the pushed commit in OpenCode 2.4.1) and its own aggregate |
| `pack` | `npm run pack`, which checks the files a consumer receives in the tarball |
| `ci` | the aggregate required check; it fails unless `plugin` and `pack` both succeeded |

The reusable's checks report as `plugin / check`, `plugin / docs`, `plugin / actionlint`, `plugin / install` and
`plugin / ci`. The workflow is pinned to the reviewed commit of `we-the-rebel-alliance/.github`.

The local gate is `npm ci --ignore-scripts && npm run check`; see [Testing](testing.md).

## The other workflows

- `release` runs on a tag `v*` and calls the organisation's reusable plugin release. It checks that the tag is on
  `master` and names `package.json`'s version, runs plugin-kit's conformance check against the committed `dist/`, packs
  the tarball with the conformance report and `SHA256SUMS`, and creates a non-draft GitHub Release. See
  [Release](release.md).
- `docs` runs on a push to `master`. It calls the organisation's reusable docs publisher, which builds the site
  strictly and publishes it to GitHub Pages. The master turns Pages on; until then the site is not served.

## Pull requests

A pull request from a fork waits for approval before its jobs run. CI checks `master` and every pull request; it never
pushes to a branch.
