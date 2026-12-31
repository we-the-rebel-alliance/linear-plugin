# Changelog

## Unreleased

- Lets `linear.issue-update` add and remove issue labels by UUID through `addLabels` and `removeLabels`, preserving the issue's other labels and keeping same-name labels across teams distinct.

## [0.0.14] - 2026-12-30

- Unifies README, docs and skills on the `plugin-contract` v0.8.3 allow-by-default permission model: under `options.access: "all"` every method runs by default unless its `effect` is `deny`; `ask-changes` asks before every mutating method; `read-only` denies every mutating method; manifest `effect: "deny"` entries and explicit user OpenCode rules always apply.
- Documents all seven sources in the skills, including `linear.activity`, `linear.documents` and `linear.initiatives`, and all fourteen actions, including `linear.project-create`, `linear.project-update`, `linear.milestone-create`, `linear.label-create`, `linear.reminder-set` and `linear.issue-delete`.
- Aligns the README with the canonical ten-section layout and pins the install snippet to `v0.0.14`.

## [0.0.13] - 2026-12-30

- Updates `@we-the-rebel-alliance/plugin-contract` to `v0.8.3` (`cccf84a31421717b335bde9f7d06bf86e5a863ec`) and rebuilds the bundle.
- Adopts the contract's allow-by-default permission rules: under `options.access: "all"` every method runs by default unless its `effect` is `deny`; `ask-changes` asks before every mutating method; `read-only` denies every mutating method; `effect: "deny"` and user OpenCode rules always apply.
- Sources and actions audit: adds the `linear.documents` and `linear.initiatives` table snapshots over `ListDocuments` and `ListInitiativesInView`.
- Adds preview-then-commit actions `linear.project-create`, `linear.project-update`, `linear.milestone-create`, `linear.label-create`, `linear.reminder-set` and `linear.issue-delete`, each over its declared Linear MCP tool (`CreateProject`, `UpdateProject`, `CreateProjectMilestone`, `CreateIssueLabel`, `SetReminder`, `DeleteIssue`), with schemas, handlers, raw-write routes, nudge bindings, tests and recorded fixtures.
- Audit note: customer and customer-request actions and snapshots are not added because the captured 153-tool Linear MCP catalogue exposes no customer tools; `linear.status-update` already covers posting a project status update from `CreateProjectUpdate`.

## 0.0.12 (2026-12-28)

- Updates `@we-the-rebel-alliance/plugin-contract` to `v0.8.1` (`ac7885054679c116c4df5633dfd6a258063fd324`) and rebuilds the bundle.
- Limits what an added account may set; OAuth settings stay in top-level `options.oauth`.

## 0.0.0-beta.8 (2026-12-28)

- Updates `@we-the-rebel-alliance/plugin-contract` to `v0.0.0-beta.8` (`e8a2dbce6b531a683e8015b1d7c0f1b91029b831`) and rebuilds the single-entry bundle.
- Marks every `failed[]` entry emitted by `events_list` with `kept: true`, because the returned cursor retains each failed feed's position and seen hashes so the source retries it on the next call while `more` reflects only remaining unread items.
- Persists minimal per-alias owner identity (`{ id, label }`, mode `0600`) under `$XDG_STATE_HOME/linear/owners/` so `status` reports connected owners across restarts without calling Linear; preserves the record when an account server is transiently pending or absent, and clears it on explicit `needs_auth`, `NEEDS_SIGN_IN`, `revoke` or `accounts_remove`.

## 0.0.0-beta.7 (2026-12-27)

- Updates `@we-the-rebel-alliance/plugin-contract` to `v0.0.0-beta.5` (runtime account guard and tool prompting updates) and rebuilds the bundle.
- Forwards `options.oauth.clientId` alongside `redirectUri` (as `client_id`) to OpenCode when configured, while keeping existing `callbackPort`, per-alias `accounts.<alias>.oauth` and `LINEAR_OAUTH_*` configurations compatible. Anyone who previously signed in through a dynamically registered client must sign in again once when `clientId` is set.

## 0.0.0-beta.6 (2026-12-27)

- **Contract:** moves to `plugin-contract` v0.0.0-beta.4, commit `df67af905f984eb7d88ec2eae63bedfa25e61bc2`.
- **OAuth (DCR-only with legacy compatibility):** passes only `redirectUri` to `plugin-contract`'s `oauthClientOptions` and `openCodeOAuthConfig` and ignores `options.oauth.clientId`, because Linear registers clients dynamically. Always refuses and omits `client_secret`. Keeps existing `callbackPort`, per-alias `accounts.<alias>.oauth` and `LINEAR_OAUTH_REDIRECT_URI` / `LINEAR_OAUTH_CALLBACK_PORT` configurations working without failing contract validation.
- **Quiet skills:** gates skill registration with `createQuietSurface` and `hasConnectedAccount`, keeping `linear` and `linear-write` unregistered until at least one account is ready, updating on status and account changes, and disposing on teardown.
- **Dynamic accounts:** manages runtime accounts with `createDynamicAccountsManager` backed by `ctx.storage` (`accounts.dynamic.v1`), syncs at startup, declares `accounts_add` and `accounts_remove` methods in the manifest and on the primary `linear` RPC door using `ACCOUNTS_ADD_SCHEMA` and `ACCOUNTS_REMOVE_SCHEMA`, passes `getAccounts: () => accounts.profiles()` to `register`, and keeps the MCP action allowance and handler account list aligned with live aliases without a restart. Removing a dynamic account removes only that alias's server entry and preserves sibling accounts.
- **Rate-limit metadata:** relies on `plugin-contract` `0.0.0-beta.4` to preserve `retryAfterSec` across `SourceError`, `parseSourceError`, `refusal`, `refusalOf` and RPC failures.

## 0.0.0-beta.5 (2026-12-27)

- **Action bindings and safety:** removes `promptField` from `linear.issue-update` so free-form text cannot overwrite an issue title, clarifies that `assignee` expects a user UUID (not a display name, email or `"me"`), binds `linear.issue-share` to `linear.activity` and `linear.issues` (`issue` events via `ids.issueId`), and scopes `linear.notification-mark` to `linear.notifications` with no event binding so it does not match plain issue events that lack `ids.notificationId`.
- **Action documentation:** records where each of the eight actions fits (its source, event binding and `promptField`, or one sentence explaining why it fits no event) in `docs/capabilities.md` and `docs/guides/changes.md`.
- **Release:** bumps version and install snippets to `0.0.0-beta.5` while keeping `@we-the-rebel-alliance/plugin-contract` pinned at `v0.0.0-beta.3`.

## 0.0.0-beta.4 (2026-12-27)

- **Linear activity pagination and backfill:** `events_list` requests `ListIssues` ordered ascending by `updatedAt` with verified same-UTC-day skip bookmarks, so paged 90-day catch-up scales linearly instead of re-fetching newer items on every call. A newest-first server falls back cleanly to a higher safety page cap without dropping items across feeds or emitting an inverted `gap.since`.
- **Broader personal activity:** `events_list` reads issues created by the signed-in user alongside assigned issues and inbox notifications, deduplicating by `external_id` and tagging issue labels with `assigned`, `created` or both.
- **Burst deduplication and cursor budget:** raises the per-feed seen-hash cap within the 1024-character cursor limit and records an exact overflow boundary when a burst exceeds cursor space, preventing duplicate loops on >24 updates at the same timestamp.
- **Rate limits and error isolation:** maps HTTP 429, `Retry-After`, Linear reset headers and complexity-limit errors (thrown or returned via MCP `isError: true`) to `SourceError` with `RATE_LIMITED` and `retryAfterSec`. Wraps unexpected per-feed errors into `failed[]` (preserving `retryAfterSec`) instead of aborting unaffected feeds.

## 0.0.0-beta.3 (2026-12-27)

- **Contract:** moves to `plugin-contract` v0.0.0-beta.3, commit `adf52f959f68bab604d8a28c457f7d60a1517986`.
- Moves the reusable release workflow pin to `676c58ee37ae4d3661ffca68150f37bfe84adabc`.
- Adds tests for `plan_issue_update` and `commit_issue_update`; label editing is not supported by `linear.issue-update`.

## 0.0.0-beta.2 (2026-12-27)

- Sign-in instructions name `/mcps` and `opencode mcp auth`.
- `status` reports `needs_auth` as "Linear needs a sign-in." and a `pending` server as `error` ("the server is still
  connecting", next step "Ask again in a few seconds.") without writing an account event.

## 0.0.0-beta.1 (2026-12-27)

- **Contract:** moves to `plugin-contract` v0.0.0-beta.2, commit `e6eb2d0715665d27fbe5f921171c5de224d2c3bd`.
- **Storage of previews:** the content of a preview is deleted from the local file when its commit ends, or at the next
  preview or start after its 15 minutes if nobody commits it. The answer of a successful commit stays for at least seven
  days, so a repeated commit gets the same answer and nothing runs twice.

## 0.0.0-beta (2026-12-27)

- **Contract:** moves to `plugin-contract` v0.0.0-beta.1, commit `db6f0b6c3d407022e0ec8527df9063589a33fc10`.
- Bump the OpenCode beta host baseline from `2.6.6` to `2.6.7`.

- Move the `@we-the-rebel-alliance/plugin-contract` pin from `v0.10.0` to `v0.0.0-beta`, at commit
  `06404083bb6a9f201e05c95410afefcbee0ca570`. The repository-style test accepts a prerelease tag, and the `NOTICE`,
  README, docs and `CONTRIBUTING.md` name the new pin.
- Release polish: every own tool description and the namespace summary state their inputs and Linear-only boundary
  within the 300 and 400 character limits; remove dead exports, an unused tool name and unreachable identifier branches;
  align the skills, docs, generated sections and changelog with the manifest.
- Prepare the v2 beta engineering: manifest wire version 2, exact OpenCode `2.6.6` support with `tested` empty,
  `@opencode/plugin` and `@opencode/sdk` `2.6.6`, and presentation v1.
- Classify all five sources as personal `work` data with backed `bus` signals (cycles pull only), add the `linear`
  identity service and person-labelled actors, and add a reviewed `mcp:*` deny policy pinning the 153-tool concrete
  expansion. Update action metadata with combined `effects`, `reversible: false`, titled inputs and effect-free
  previews, and add synthetic approval, decline, duplicate and uncertain-outcome tests plus neutral/alternate-brand
  screen fixtures.
- Review fixes: derive the probe owner from the exact `GetCurrentUser.id` as `linear:<id>` (no `mailto` or email
  identity), retain workspace only as provider-reported data, and document that the host verifies issuers; bind
  cursors to owner/workspace, consent projection and host principal/grant context while preserving seen hashes on feed
  failure; sanitize provider labels and mark a stuck count-0 page incomplete; paginate snapshots and mark incomplete
  shapes explicitly with `truncated` and a notice (`x-linear/issues` and `x-linear/inbox` extensions); require an ask
  even under `all` for nonlocal action commits, `revoke` and raw MCP mutations, with fail-closed grant verification and
  synthetic test verifier wiring; report revoke success only when an active connection was cleared; and restore the
  `v*` release workflow caller.

## 0.0.11 (2026-12-21)

Wave 4 (#86) adds three snapshot sources and eight actions, seven of them typed writes that each split into a planning
read and a commit.

- **Three new sources.** `linear.notifications` answers the inbox as a `snapshot` in the contract's `inbox` shape;
  `linear.projects` and `linear.cycles` answer active projects and cycles as `snapshot` tables. Each is a sample, is
  private and free, is 64 KB, and nudges a consumer with `changed`.
- **Eight actions: seven typed writes, each a preview and a commit, and `revoke`.** Each of the seven is a planning
  read and a commit over a live Linear MCP tool: `linear.comment`, `linear.issue-create`, `linear.issue-update`,
  `linear.status-update`, `linear.document-save`, `linear.notification-mark` and `linear.issue-share`. A
  preview writes nothing and answers the exact change with its cost and whom it reaches; a commit takes only the
  `planId` the register minted, resolves an identifier to a UUID where the live tool needs one, runs the one live Linear
  tool the plan described, and emits `changed` for each source its `appliesTo` declares. Each action's declared `output`
  accepts both the preview's plan and the commit's answer, so `act()` checks both against one schema.
- **`changed` is now a declared bus event,** emitted by every commit beside the existing `account` and `status`.
- **`probe` names the source it was asked about,** so a collector that binds `linear.projects` or `linear.cycles` sees
  its own source name.
- `test/sources-actions.test.ts` proves the three snapshots and all seven typed actions through `register` and `act`,
  and the fixture records each action's preview and commit and a valid grant with the four grant refusals.

## 0.0.10 (2026-12-20)

- Export `presentation.v1.json` and the SVG and PNG icons for neutral and branded hosts.
- Pin `plugin-contract` `v0.10.0`, commit `2b82d278d07186852382fba26b51f974f3529466`.
- Check the connection metadata and exported artwork in the packed plugin.

## 0.0.9 (2026-12-19)

- **OpenCode 2.6.4 and contract pin (`v0.9.0`):** upgrades `@opencode/plugin` and `@opencode/sdk` to `2.6.4`, sets `host.opencode` to `>=2.5.1 <2.7.0` (`tested: ["2.6.4", "2.5.1"]`), and pins `@we-the-rebel-alliance/plugin-contract` (`plugin-contract` v0.9.0) at commit `d4a0d0db5b48e06d883555ab9fb39ba94e6c692a` over `git+https://`.

## 0.0.8 (2026-12-18)

Sign-in behind an HTTPS reverse proxy that forwards to the local listener, with the redirect left out when nobody sets
one so Linear's own discovery still applies:

- **OAuth redirect options:** a new optional `oauth: { redirectUri, callbackPort }` at the top level and under
  `accounts.<alias>.oauth`, and `LINEAR_OAUTH_REDIRECT_URI` and `LINEAR_OAUTH_CALLBACK_PORT` for a managed deployment.
  Both variables must be set together. Precedence is the alias, then top-level `oauth`, then the environment pair.
- **Forwarding:** `redirect_uri` and `callback_port` reach `Mcp.RemoteConfig.oauth` beside the pinned
  `scope: "read write"` only when they were set, so a sign-in with no redirect keeps OpenCode's own loopback callback or
  Linear's client ID metadata document.
- **Refusals:** a redirect must be an `https:` URL or an `http:` loopback one, with no user name, password, query or
  fragment, and a half pair, a non-integer port or a port outside 1 to 65535 is `OPTIONS_INVALID`. A refused value
  registers no server, and a profile key the plugin does not read is refused rather than ignored.
- **Account registration:** `src/accounts.ts` reads the same resolution, so a hosted redirect and the environment pair
  reach every alias.
- **Contract pin and account tools:** `@we-the-rebel-alliance/plugin-contract` moves from `v0.6.0` to the released
  `v0.8.0` tag (#79), adding the new `linear.revoke` action and the `accounts_list`, `plan_revoke` and `revoke` tools
  alongside multi-account reconciliation and revoke output alignment (#80).
- `test/oauth-redirect.test.ts` proves the precedence, the refusals, the forwarding and the discovery preservation.
- `package.json`, `package-lock.json`, the built `dist/index.js`, `fixtures/conformance.json`, the install pins and this
  changelog name version `0.0.8`.

## 0.0.7 (2026-12-14)

Moves the plugin to OpenCode 2.5.1 and plugin-contract v0.6.0, and applies the repository standard in Decision 0058. No
method, schema or action changes: the reads, the 78 Linear MCP tools and the two skills are the same.

- **OpenCode 2.5.1:** `@opencode/plugin` and `@opencode/sdk` move from 2.4.5 to 2.5.1, and
  `capabilities.plugin.host.tested` names `2.5.1`. The host range becomes `>=2.4.5 <2.6.0`, so a 2.4.5 install still
  starts and a 2.6.0 host is `HOST_UNTESTED`. The host suites boot the real 2.5.1 host, the conformance fixture and the
  status assertions follow, and CI installs the pushed commit on 2.5.1.
- **plugin-contract v0.6.0:** the pin moves from `v0.5.0` to `v0.6.0`, commit
  `b3af392c48abf670a85706b13230af0db119d63e`, over `git+https://`. `register` receives `{ telemetry: { version } }`,
  and `dist/index.js` and `NOTICE` are rebuilt from the new release.
- **Traced account events:** `status` passes the call's `traceparent` and `tracestate` to
  `createAccountTelemetry().record`, so an `account.*@1` record continues the host's trace instead of starting a root
  one.
- **Decision 0058:** `LICENSE` names `we-the-rebel-alliance` as the copyright holder; the README carries the managed
  header; `AGENTS.md` carries the managed `## Organisation baseline` block within its 120-line budget; and the
  organisation's `CODEOWNERS` and `actionlint.yaml` replace the local copies. `ci.yml` calls the reusable plugin CI and
  the reusable repository check at `master`, with `opencode-version: "2.5.1"` and the `repo-check` job in `ci.needs`;
  `release.yml` pins the reusable plugin release to `df619fa03ec7fcd69cf0c415170edc204c6418b9`.
- **Version:** `package.json`, `package-lock.json`, the bundle, the conformance fixture and every install pin in the
  README and the docs name 0.0.7.

## [0.0.6] - 2026-12-08

Runs on OpenCode 2.4.5 and plugin-contract v0.4.3, on the reviewed organisation workflows.

- **OpenCode 2.4.5:** `@opencode/plugin`, `@opencode/client` and `@opencode/sdk` move to `2.4.5` in
  `devDependencies`, and the manifest keeps the range `>=2.4.1 <2.5.0` with `tested` now `["2.4.5"]`. The host tests,
  the conformance fixture and the status assertions follow.
- **Contract pin:** `plugin-contract` moves to `v0.4.3`, commit `a1c2ddc6f4337d061285081cb70a884ce8891f90`, over
  `git+https://`, with `dist/index.js` and the NOTICE rebuilt from it.
- **Organisation workflows:** `ci.yml`, `release.yml` and `docs.yml` call the reusable workflows at commit
  `9845d9676dc7424f09171cec82ebefa97e77b88a`, and the inline `pack` and `brand` jobs set
  `NODE_EXTRA_CA_CERTS: /etc/ssl/certs/ca-certificates.crt` so Node trusts the runner's intercepting CA.
- **Version:** prepared as `0.0.6`, one strict `0.0.1` increment above `0.0.5`, with `package.json`,
  `package-lock.json`, the bundle, the conformance fixture and the install pins moved together.

## [0.0.5] - 2026-12-07

The first release above the `v0.0.4` tag: the plugin keeps the `v0.0.0` wave's layout and ships it as `0.0.5`.

- **Reusable release:** a `v*` tag calls `reusable-plugin-release.yml` at the reviewed commit, with the public runner
  and `contents: write` on the job. It packs the committed `dist/`, writes bare-filename `SHA256SUMS`, checks it with
  `sha256sum -c SHA256SUMS` in the download folder, and creates a non-draft GitHub Release. Nothing publishes to npm.
- **Reusable CI:** `ci.yml` calls `reusable-plugin-ci.yml` for the code gate and keeps the `pack`, `brand` and `docs`
  jobs beside it; the required `ci` check needs all four, and `docs` builds the site strictly and proves its faces.
- **Docs typefaces:** every code block, inline code span, key, JSON or log snippet and API example is set in
  self-hosted OpenMono 1.001, and normal text in self-hosted Inter 4.1. The MkDocs theme's font loader is off, so the
  site asks no other host for a font. Each face is pinned by SHA-256 beside its OFL licence.
- **Brand-neutral text:** the repository-style test reads the contract's deny list instead of copying app names, and
  the forbidden allowlist holds no exception. The brand guard runs over the source, docs, skills, tests, scripts and
  changelog, in file names as well as text, and its self-test proves it refuses planted names.
- **Contract pin:** `plugin-contract` moves to `v0.4.1`, commit `ae5b758c92cc6652d8738ce130b766026cfbbabd`, over
  `git+https://`, with `dist/index.js` rebuilt from it. The plugin declares no action, so its manifest is unchanged.
- **Version:** prepared as `0.0.5`, the next `0.0.1` increment above the `v0.0.4` tag, with `package.json`,
  `package-lock.json`, the bundle, the conformance fixture and the install pins moved together.

## 0.0.0 (2026-12-06)

The plugin's clean first release on the organisation's plugin wave.

- Calls the organisation's reusable plugin release, which checks the tag and version, packs the committed `dist/`,
  writes bare-filename `SHA256SUMS` and creates a non-draft GitHub Release. The package is private; nothing publishes
  to npm.
- Keeps the plugin's writes as Linear's own MCP tools. `capabilities.actions` stays empty: the contract's rule for a
  pass-through MCP tool is that it declares no action, because the plugin has no preview or commit handler for an
  `mcp:` method. The plugin owns no write.
- Pins `@we-the-rebel-alliance/plugin-contract` at `v0.4.0`, commit
  `842ab9885458dc39c6264066802e19542062bbd2`, the wave release with the action metadata, event schemas and package
  rules, then moves the pin to `v0.4.1`, commit `ae5b758c92cc6652d8738ce130b766026cfbbabd`, which validates RPC output
  schemas with pattern keywords, removes the default sign-in brand and writes `none` for an empty generated cell.
- Sets code in OpenMono and normal text in Inter, self-hosted in `docs/fonts/` with their licences and pinned sums.
  The theme's font loader is off, so a page asks no font host.
- Adds a brand guard and a strict docs build to CI, so a product brand word in a path, a compound token, an
  extensionless file, the source, docs, skills, tests, scripts or changelog, or a missing face, fails the required
  `ci` check. The guard's `--self-test` proves those cases.
- Registers one Linear MCP server per account alias, reads the activity feed and the assigned-issues snapshot, and
  ships the `linear` and `linear-write` skills.
