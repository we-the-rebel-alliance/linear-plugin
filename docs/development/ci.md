# CI

Every check runs on the organisation's own runners: the `boxd-public` scale set for this public repository. No job uses
a GitHub-hosted runner, and every action is pinned by commit.

## The required check

`ci` is the one required check, and it fails closed. The `plugin` job calls the organisation's reusable plugin CI at
`master`, the `repo-check` job calls repository check v2 at commit
`1d5cdcc4ce63e6419b3a53ed2f0ce13aa1f173d1`, and the other jobs run the checks that need this checkout. `ci` needs all of
them, runs with `if: always()`, and fails unless each one succeeded. A failed or skipped job therefore fails `ci`,
instead of skipping it green.

| Job | Runs |
| --- | --- |
| `plugin` | the reusable plugin CI at `master`, with `opencode-version: "2.6.7"`: `check` (lint, typecheck, the committed bundle, tests, `plugin-kit check` and `plugin-kit docs --check`), `docs` (`mkdocs build --strict`), `actionlint`, `install` (the pushed commit in OpenCode) and its own aggregate |
| `pack` | `npm run pack`, which checks the files a consumer receives in the tarball |
| `brand` | `node scripts/brand-guard.mjs --self-test` and `node scripts/brand-guard.mjs`, which fail when a product brand appears in a path, a compound token, an extensionless file, the source, docs, skills, tests, scripts or changelog |
| `docs` | keeps the Inter face proof the reusable plugin CI does not run: `mkdocs build --strict`, then a check that the built site carries its OpenMono and Inter faces, reads code in OpenMono and asks no font host |
| `repo-check` | repository check v2 at commit `1d5cdcc4ce63e6419b3a53ed2f0ce13aa1f173d1`, with `scripts_ref` pinned to that commit, `kind: plugin`, `runner: boxd-public`, `check_site_assets: true` and `check_llms: true`: the README's managed header and sections, the `AGENTS.md` baseline and its 120-line budget, `CODEOWNERS`, the docs' OpenMono pins, the workflow pins, the house style, local built-site assets and the published `llms.txt` |
| `ci` | the aggregate required check; it fails unless `plugin`, `pack`, `brand`, `docs` and `repo-check` all succeeded |

The reusable plugin CI's checks report as `plugin / check`, `plugin / docs`, `plugin / actionlint`, `plugin / install`
and `plugin / ci`. The required check is the top-level `ci`, because a called workflow's jobs never report as `ci`.

The local gate is `npm ci --ignore-scripts && npm run check`; see [Testing](testing.md). The owner runs the same
repository standard locally with `repo-check --local`.

## The other workflows

- `release` runs on a `v*` tag and calls the organisation's reusable plugin release at
  `676c58ee37ae4d3661ffca68150f37bfe84adabc`. It checks that the tag is on `master` and names `package.json`'s
  version, runs plugin-kit's conformance check against the committed `dist/`, packs the tarball with the conformance
  report and `SHA256SUMS`, and creates a non-draft GitHub Release. See [Release](release.md).
- `docs` runs on a push to `master`. It calls the organisation's reusable docs publisher at the reviewed commit, which
  builds the site strictly and publishes it to GitHub Pages. The master turns Pages on; until then the site is not
  served.

## Pull requests

A pull request from a fork waits for approval before its jobs run. CI checks `master` and every pull request; it never
pushes to a branch.
