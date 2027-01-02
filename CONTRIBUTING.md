# Contributing

This repository is an OpenCode plugin on [plugin-contract](https://github.com/we-the-rebel-alliance/plugin-contract) v0.
The contract is [docs/reference/contract.md](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/docs/reference/contract.md),
the bar for every plugin repository is
[docs/reference/plugin-standard.md](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/docs/reference/plugin-standard.md),
and [AGENTS.md](AGENTS.md) is the working guide.

## Set up and check

You need Node 24.

```sh
npm ci --ignore-scripts
npm run check
```

`npm run check` runs the whole gate:

| Step | What it proves |
|---|---|
| `npm run lint` | Biome's recommended lint rules pass |
| `npm run typecheck` | the sources and tests typecheck under strict settings |
| `npm run bundle` | `dist/index.js` is built from `src/index.ts` with esbuild |
| `npm test` | the account wiring, provider, handlers, manifest and fixture tests pass |
| `npm run pack` | the tarball holds the built server, skills, assets, README and licence, and nothing else |
| `plugin-kit check` | conformance T0 and T1, the doc file set, the forbidden patterns and no bundled kit |
| `plugin-kit docs --check` | every generated doc section matches the manifest |

CI runs the same steps across the reusable plugin CI's `plugin` job at `master`, the `pack` job, the `brand` job and
the `docs` job, and the `repo-check` job runs repository check v2 at commit
`1d5cdcc4ce63e6419b3a53ed2f0ce13aa1f173d1` with its scripts pinned to that commit and the local site asset and
`llms.txt` checks enabled. The reusable builds this site with `mkdocs build --strict` and runs actionlint on OpenCode
2.6.7; the `brand` job runs the brand guard and its self-test,
and the `docs` job builds the site strictly and proves its self-hosted faces. The required `ci` check needs all five
jobs and fails unless each succeeded. `dist/` is committed, and CI rebuilds it to prove the committed bundle is the one
the sources produce.

## The contract pin

`package.json` pins the contract to the release tag
`git+https://github.com/we-the-rebel-alliance/plugin-contract.git#v0.8.3`, and moves the pin with the contract's
release. Never copy a contract module into this repository.

The committed `package-lock.json` records the contract's repository over `git+https`, so a fresh `npm ci` needs no SSH
key. Keep it that way.

## Pull requests

One change per pull request, based on `master`, with a conventional commit (`feat:`, `fix:`, `docs:`, `chore:`). The
pull request says what changed and why, the contract section it implements, and the exact `npm run check` result.

A new method or source starts in `package.json` `capabilities`, then its handler in `src/handlers/`, then its tests,
then `npx plugin-kit docs`, then `npx plugin-kit check`. Every capability has tests, including its negative cases.

## Fixtures

`fixtures/conformance.json` is the plugin's evidence to the conformance kit. `npm run fixtures` rebuilds it from the
deterministic fake Linear MCP executor in `test/support/handlers.ts`, and `test/fixture.test.ts` replays every recorded
answer through the handlers so the fixture cannot drift. `test/fixtures/mcp-tools.json` pins the reviewed concrete MCP
expansion, and `test/fixtures/screens.json` holds synthetic connection screen cases.

The plugin has no test Linear workspace. Once one exists, record from two real accounts with
`npx plugin-kit record --account work` and `--account personal`, and delete `scripts/record-fixture.mjs`.
`plugin-kit record` redacts credentials, emails, phone numbers and home directories before it writes.

## Releases

Releases are tags, not npm packages. An annotated tag `v<version>` on a green commit of `master` starts
`.github/workflows/release.yml`, which calls the reusable plugin release workflow at
`676c58ee37ae4d3661ffca68150f37bfe84adabc`. A release is prepared in one pull request with the version in
`package.json` and `package-lock.json`, the `CHANGELOG.md` section and `npx plugin-kit docs` if the manifest changed.
