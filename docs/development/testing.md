# Testing

You need Node 24.

```sh
npm ci --ignore-scripts
npm run check
```

`npm run check` is the whole gate:

| Step | What it proves |
| --- | --- |
| `npm run lint` | Biome's recommended lint rules pass |
| `npm run typecheck` | the sources and tests typecheck under strict settings |
| `npm run bundle` | `dist/index.js` is built from `src/index.ts` with esbuild, and CI fails when the committed file differs |
| `npm test` | the unit, host and fixture tests |
| `npm run pack` | the tarball holds the built server, skills, assets, README and licence, and nothing else |
| `npx plugin-kit check` | conformance T0 and T1, the doc file set, the forbidden patterns and no bundled kit |
| `npx plugin-kit docs --check` | every generated doc section matches the manifest |

## The suites

| Suite | Proves |
| --- | --- |
| `test/accounts.test.ts` | one MCP server per alias, the default server and a bad-alias refusal |
| `test/oauth-redirect.test.ts` | the OAuth redirect precedence (alias, top-level, `LINEAR_OAUTH_*` environment pair), the URL and port refusals, the `callback_port` forwarding and the discovery preservation when no redirect is set |
| `test/brand.test.ts` | the brand guard catches a compound token, an underscored name, a plural, a path and an extensionless file, and the tree is clean |
| `test/provider.test.ts` | the pages, cursors, refusals, probe and snapshot mapping |
| `test/handlers.test.ts` | every handler's answer, checked with the contract's own consumer check |
| `test/sources-actions.test.ts` | the inbox, projects and cycles snapshots, the seven own-write actions' previews and commits through `register` and `act`, the contract's 500-character change limit and every commit's re-validation, their nudges and their refusals |
| `test/fixture.test.ts` | every recorded conformance answer replays through the handlers without drift |
| `test/manifest.test.ts` | the package name, the 178-method table, the five sources, the eight actions, the aliases and the handler table |
| `test/permissions.test.ts` | the generated rules fail closed, including the `mcp:*` wildcard before the 153 specifics |
| `test/tool-read.test.ts` | the host tool executor's mapping, its JSON content and its sign-in refusal |
| `test/host/tool-read.test.ts` | a tool's answer through the real OpenCode 2.6.4 host and a loopback MCP server |
| `test/skills.test.ts` | the two shipped skills, every YAML block form and a malformed file's refusal |
| `test/host/skills.test.ts` | every skill is registered on the real OpenCode 2.6.4 host with its YAML description |
| `test/account-telemetry.test.ts` | the account and status events status emits, against the fixture's catalogue |
| `test/lockfile.test.ts` | every `cross-spawn` the lockfile resolves is past GHSA-ghv9-86vm-4v8m |
| `test/unit/notice.test.ts` | every package the bundle inlines has its verbatim licence in `NOTICE` |
| `test/host/mcp.test.ts` | the real host registers one Linear MCP server per alias, each at Linear's endpoint |
| `test/host/permissions.test.ts` | the real host denies an undeclared Linear tool at `read-only` |
| `test/host/rpc-events-list.test.ts` | `events_list` answers a populated page over the real host's RPC door |
| `test/repository-style.test.ts` | the README's sections, contract and links, the docs site and its jobs, the brand and docs CI jobs, the self-hosted OpenMono and Inter faces and their pinned sums, no host-release drift and no legacy word |

## Fixtures

`fixtures/conformance.json` is the plugin's evidence to the conformance kit. `npm run fixtures` rebuilds it from the
deterministic fake Linear MCP executor in `test/support/handlers.ts`, and `test/fixture.test.ts` replays every recorded
answer through the handlers so the fixture cannot drift.

The plugin has no test Linear workspace. Once one exists, record from two real accounts with
`npx plugin-kit record --account work` and `--account personal`, and delete `scripts/record-fixture.mjs`.
`plugin-kit record` redacts credentials, emails, phone numbers and home directories before it writes.

## The contract pin

`package.json` pins the contract to the release tag
`git+https://github.com/we-the-rebel-alliance/plugin-contract.git#v0.0.0-beta`, and moves the pin with the contract's release.
Never copy a contract module into this repository.

The committed `package-lock.json` records the contract's repository over `git+https`, so a fresh `npm ci` needs no SSH
key. Keep it that way.

## Contributing

[CONTRIBUTING.md](https://github.com/we-the-rebel-alliance/linear-plugin/blob/master/CONTRIBUTING.md) has the pull
request rules, the manifest-first order for a new capability and the release steps.
