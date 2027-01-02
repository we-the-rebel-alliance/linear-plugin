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
| `test/dynamic-accounts.test.ts` | quiet skill gating transitions, dynamic `accounts_add` and `accounts_remove` handlers without restart while preserving sibling accounts, closed empty profile refusal with zero bait hits, stored legacy disallowed profile reporting without deletion, owner-swap and cross-account cursor refusals, and `retryAfterSec` preservation |
| `test/oauth-redirect.test.ts` | Forwarding validated top-level `redirectUri`, optional `clientId` and `callbackPort`, omission of `client_secret`, `"LINEAR_OAUTH_*"` environment compatibility, refusal of per-alias profile `oauth`, and rejection of secrets and invalid URLs |
| `test/brand.test.ts` | the brand guard catches a compound token, an underscored name, a plural, a path and an extensionless file, and the tree is clean |
| `test/provider.test.ts` | the pages, owner/workspace/consent-principal-bound cursors (with seen hashes preserved on failure), overlaps, refusals, exact-id labelled actors, sanitized provider labels, sparse-identity probe and paginated/truncated snapshots including a stuck count-0 page |
| `test/handlers.test.ts` | every handler's answer, checked with the contract's own consumer check |
| `test/sources-actions.test.ts` | the seven personal sources, whole-source scope, extension output schema match and snapshot parameter bounds, the fourteen actions' effect-free previews and commits through `register` and `act` with real synthetic host-signed grants (never stripped), fail-closed absent verifier, explicit approval and decline, duplicate replay and token refusal, uncertain failure, the contract's 500-character change limit, every commit's re-validation, their nudges and their refusals |
| `test/issue-labels.test.ts` | issue label edits through the real handlers and registered door over a stateful synthetic MCP executor: decline writes nothing, approval adds or removes one label and keeps the others, completed replay and lost-response refusal survive a host restart, concurrent unrelated labels survive, same-name labels across teams and account scope stay separate, the saved events cursor recovers the update, and read-only or ask-changes gate the commit |
| `test/fixture.test.ts` | every recorded conformance answer replays through the handlers without drift |
| `test/manifest.test.ts` | the package name and version, the 193-method table, the pinned 153-tool concrete expansion, the seven `work` sources and their categories, privacy, backed signals and extension output schemas, exact-id owner scheme, the fourteen actions' effects and reversibility declarations, the aliases and the handler table |
| `test/permissions.test.ts` | the generated rules are allow-by-default under `all`, ask before every mutating method at `ask-changes`, deny every mutating method at `read-only`, always deny `effect: deny`, leave user rules in charge, let unknown tools take the default ask, and keep declared reads allowed everywhere |
| `test/presentation.test.ts` | neutral and alternate-brand connection screens, requested versus limited scopes, escaped unknown scope text and a wrong-account refusal |
| `test/tool-read.test.ts` | the host tool executor's mapping, its JSON content and its sign-in refusal |
| `test/raw-writes.test.ts` | the shared raw-write allowance maps Linear mutations to their actions and allows a commit's own fresh inner call without a second question while direct vendor tool calls follow the access rules |
| `test/repairs.test.ts` | the 16 admin, merge-delete and Slack channel classes and their access levels, `UpdateDocument` workspace classification, signed-in user-id binding between preview and commit, and workspace document confirmation without asking more often for private documents |
| `test/host/tool-read.test.ts` | a tool's answer through the embedded OpenCode 2.6.7 host and a loopback MCP server |
| `test/skills.test.ts` | the two shipped skills, every YAML block form, a malformed file's refusal and freshness of every named tool |
| `test/host/skills.test.ts` | the embedded OpenCode 2.6.7 host keeps skills unregistered while disconnected and registers every skill with its YAML description once connected |
| `test/host/issue-labels.test.ts` | the embedded OpenCode 2.6.7 host activates the vended `dist/index.js` with `resume: false`, then plans and commits one label edit through its RPC door against a loopback stateful MCP server, keeping the issue's other two labels |
| `test/conformance/synthetic-fixture.test.ts` | `createFixture` builds one specification and passes it once to the matching public factory; disposable copies of the kit distribution prove public content, frozen descriptors, adapter identity, hidden substitutions, exact input and effect tables, ordered boundary attempts, account/cursor isolation, approval, refusal, replay, uncertainty, 104 raw MCP mutation transitions, local account persistence, and local revoke |
| `test/host/synthetic-fixture.test.ts` | the embedded OpenCode 2.6.7 host activates the vended `dist/index.js` model free with queued `resume: false`, proves no assistant turn started, propagates setup failure, and drives fixture-backed loopback MCP servers through real RPC doors for a read and a planned comment with replay |
| `test/account-telemetry.test.ts` | the account and status events status emits, against the fixture's catalogue |
| `test/lockfile.test.ts` | every `cross-spawn` the lockfile resolves is past GHSA-ghv9-86vm-4v8m |
| `test/unit/notice.test.ts` | every package the bundle inlines has its verbatim licence in `NOTICE` |
| `test/host/mcp.test.ts` | the real host registers one Linear MCP server per alias, each at Linear's endpoint |
| `test/host/permissions.test.ts` | the real host denies an undeclared Linear tool at `read-only` |
| `test/host/rpc-events-list.test.ts` | `events_list` answers a populated page over the real host's RPC door |
| `test/repository-style.test.ts` | the README's sections, contract and links, the docs site and its jobs, the brand and docs CI jobs, the self-hosted OpenMono and Inter faces and their pinned sums, no host-release drift and no legacy word |

## Fixtures

`test/conformance/synthetic-fixture.ts` exports `createFixture(factory = syntheticProviderFixture)`. It declares the two synthetic aliases `work` and `personal`, all 153 raw MCP tools with `mutating` derived from the manifest classes (49 read and 104 non-read tools), exact `inputs` for every read, plan and local account method, `expectedEffects` with operation, account, target and before/after state for all fourteen actions and the 104 raw mutating tools, an explicit `uncertain` focus, controlled `options` and `mcpStatus` values, and an opt-in `localAccountChanges` block for newer kits. The fixture validates every MCP server, account, tool and argument before changing state, records no effect for refused calls, and does not call a real provider.

The pinned contract `v0.8.3` accepts the core fixture but its public conformance API omits `options`, `mcpStatus`, `localAccountChanges` and the synthetic MCP tool bridge in `ctx.tool.list`; it also treats every commit and direct mutation as a provider effect. The newer kit branches add those hooks. Generic conformance cannot therefore prove this plugin's provider MCP-backed actions or local `revoke` and dynamic account effects with the pinned kit alone. The tests above measure the same callback, door and persistence boundaries directly, and the `revoke` expectation is declared as the local operation `local.revoke` over connection state rather than pretending a provider call happened. The `localAccountChanges` expected listings use each account's workspace field for the contract server name because `accounts_list` does not emit a server field. The synthetic host tool list also filters to the static fixture aliases, so the local account test measures the dynamic third alias persisted record and listing directly.

`fixtures/conformance.json` is the plugin's evidence to the conformance kit. `npm run fixtures` rebuilds it from the
deterministic fake Linear MCP executor in `test/support/handlers.ts`, and `test/fixture.test.ts` replays every recorded
answer through the handlers so the fixture cannot drift. `test/fixtures/mcp-tools.json` pins the reviewed 153-tool
concrete expansion by a digest in `test/manifest.test.ts`; `test/fixtures/screens.json` holds neutral, alternate-brand,
limited-scope and wrong-account connection screen inputs. `test/fixtures/linear-update-issue-labels.json` pins the
connected Linear MCP `UpdateIssue` label-delta schema subset, read from tool metadata only, by a digest in
`test/issue-labels.test.ts`, which also checks the emitted call against it. The stock OpenCode 2.6.7 host provides no
grant verifier and the plugin wires none; `test/support/registered-door.ts` injects a synthetic grant verifier into
`register`, captures emitted bus events and signs ephemeral test grants, with no real key, host, account or provider.

The plugin has no test Linear workspace. Once one exists, record from two real accounts with
`npx plugin-kit record --account work` and `--account personal`, and delete `scripts/record-fixture.mjs`.
`plugin-kit record` redacts credentials, emails, phone numbers and home directories before it writes.

## The contract pin

`package.json` pins the contract to the release tag
`git+https://github.com/we-the-rebel-alliance/plugin-contract.git#v0.8.3`, and moves the pin with the contract's
release. Never copy a contract module into this repository.

The committed `package-lock.json` records the contract's repository over `git+https`, so a fresh `npm ci` needs no SSH
key. Keep it that way.

## Contributing

[CONTRIBUTING.md](https://github.com/we-the-rebel-alliance/linear-plugin/blob/master/CONTRIBUTING.md) has the pull
request rules, the manifest-first order for a new capability and the release steps.
