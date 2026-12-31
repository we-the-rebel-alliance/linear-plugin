# Architecture

## Layers

| Layer | Files | Does |
|---|---|---|
| Entry | `src/index.ts` | `Plugin.define({ id, setup })`, `assertHost`, the account wiring, the skills and one `register` call |
| Accounts | `src/accounts.ts` | one Linear MCP server per alias, through the contract's `accounts` module |
| Skills | `src/skills.ts` | reads every `skills/<name>/SKILL.md`, parses its YAML frontmatter (including `>` and `|` block scalars), checks it and registers it with `ctx.skill.transform` |
| Manifest | `src/manifest.ts` | reads `package.json` `capabilities` and checks it with the contract's validator |
| Handlers | `src/handlers/` | one handler per method: the input, the answer schema, the description and the work |
| Provider | `src/provider/client.ts` | Linear's MCP reads, normalised into the contract's page, probe and snapshot answers |

The entry is deliberately thin. `register` from the contract wires doors 1 to 3: one agent tool per method in the
`linear` namespace, the same tools in Code Mode, one RPC registration under `linear`, the permission assertions on
`<alias>:<operation>`, the access rules inserted into every agent, and the bus. This repository never calls `ctx.tool`,
`ctx.rpc`, `ctx.permission` or `ctx.agent` itself. The one exception is `ctx.skill.transform`: the contract's
`register` does not load skills, so `src/skills.ts` registers them directly.

## The call path

1. OpenCode loads `dist/index.js` through the package's `./server` export and calls `setup(ctx)`.
2. `assertHost` checks the required OpenCode APIs and refuses with `UNAVAILABLE` naming any missing one. Another OpenCode
   release than `2.6.7` is not refused: the plugin starts and `status` reports it as untested; `allowUntestedHost` is
   accepted and has no effect.
3. `src/skills.ts` checks every `skills/<name>/SKILL.md` before anything registers. A malformed file throws
   `SCHEMA_VIOLATION` and fails setup, so a broken package is visible immediately.
4. The account wiring adds one MCP server per alias through `ctx.mcp.transform`, named `linear` or `linear-<alias>`.
5. `register` checks the handler table against `capabilities.methods`, resolves the accounts from the options,
   generates the access rules into every agent, and registers the tools and the single RPC id.
6. `ctx.skill.transform` adds each loaded skill, with its id, name, description, path and content. Setup returns one
   cleanup that disposes the skill transform and the registration.
7. A call resolves the account, validates the input against the handler's schema, asserts the method's operations,
   runs the handler against the provider, checks the answer and maps a failure to the contract's error table.

## Skills

OpenCode discovers skills inside a project's own `skills/` folder. A plugin's `skills/` folder sits in the installed
package, outside that project, so it is never discovered on its own: the plugin must register it. `src/skills.ts` lists
every directory in the package's `skills/`, reads its `SKILL.md`, parses the `---` frontmatter with the `yaml` package
(so `>`, `|`, `>-`, `|-`, `>+` and `|+` register their real text) and validates that:

- the frontmatter `name` equals the folder name, which is the skill's id;
- a non-empty `description` exists, and it is not a bare block marker;
- the content after the frontmatter is not empty.

A file that fails a rule throws `SCHEMA_VIOLATION` with a next step, and setup fails: a package with a broken skill is
not loaded silently. The package ships `linear` and `linear-write`, and both are always registered; the `access`
option is enforced by the permission rules, not by hiding a skill. `test/skills.test.ts` also checks that every vendor
tool a skill names is in the reviewed concrete MCP expansion.

Both shipped descriptions are one quoted line, because they contain `: ` and an unquoted plain scalar would be read as
a nested mapping. `test/skills.test.ts` checks YAML's block forms, and `test/host/skills.test.ts` compares each
registered description with `YAML.parse` of the file, so a bare `>` or `|` marker can never be what an agent reads.
The `yaml` package is a devDependency and is bundled into `dist/index.js` by `npm run bundle`; the build banner gives
the CommonJS parser a real `require` in the ES module.

## The provider

`src/provider/client.ts` is the only source file that names Linear's MCP endpoint. It reads through the host's own MCP
tool executors, one server per alias: `linear_ListIssues` for `default`, `linear-work_ListIssues` for `work`. The
plugin holds no token and asserts no permission on the tool; the host checks the MCP tool's own rules when it runs it.

The provider builds every answer with the contract's own modules:

- `makeEvent` normalises an issue or notification into an event, labels issue actors as `linear:<id>` people with
  their role, and computes its hash;
- `screenEvents` refuses an item that holds a secret;
- `fitPage` keeps a page inside the source's `maxBytes`;
- `eventsListResult` and `probeResult` build the page and the probe answer; the probe owner is
  `linear:<exact GetCurrentUser.id>` with provider-reported workspace data, never an email identity or invented issuer;
- `encodeBoundCursor` / `decodeBoundCursor` bind a cursor to the plugin, source and account, and its state carries the
  exact owner/workspace observation, consent projection hash and host-asserted principal and grant context;
- the snapshot readers walk live list pages and set explicit `truncated` and `notice` markers when their output shape or
  byte cap cannot hold every row.

It carries a two-minute lookback: a write Linear shows after a listing read past its time is still listed once, by the
hashes the cursor keeps for that window. When more changed than one call reads, the page answers `gap` once and says
where it resumes. When one of the two feeds cannot be read, the page lists the other, names the failed feed in
`failed[]`, and keeps that feed's position and seen hashes in the cursor for the next read.

`UpdateIssue` label edits use the exact connected Linear MCP tool metadata subset pinned in
`test/fixtures/linear-update-issue-labels.json`: `labels` is an array with `minItems: 1`, each item is
`{ type: "add" | "remove", ids: UUID[] }`, and `ids` has at least one UUID. The metadata was inspected without a
provider operation; `test/issue-labels.test.ts` pins the fixture by digest and checks the emitted call against it.

The plugin does not invent grant authority: it holds no signing keys or durable grant store, and `src/index.ts` calls
`register` without grant wiring. The stock OpenCode 2.6.7 host provides no grant verifier, so action grants are
unavailable and RPC action grants fail closed with `GRANT_INVALID`. The guarded offline tests inject an ephemeral
verifier into `register`. Under `access: all` every method runs by default unless it carries `effect: deny`, while
`ask-changes` asks before every mutating method and `read-only` denies every mutating method; manifest `effect: "deny"`
entries and explicit user OpenCode rules always apply.

## OpenCode APIs

| API | Who calls it |
|---|---|
| `Plugin.define` | `src/index.ts` |
| `ctx.app.version` | `assertHost` and status |
| `ctx.mcp.transform` | `src/accounts.ts` |
| `ctx.mcp.list` | `status` |
| `ctx.skill.transform` | `src/skills.ts` |
| `ctx.tool.list`, tool `execute` | the provider, for Linear's reads |
| `ctx.agent.transform` | `register`'s rules |
| `ctx.agent.list` | the agent list `call.unguardedAgents()` reads for status |
| `ctx.tool.transform`, `ctx.rpc.register`, `ctx.permission.assert` | `register` only |

## State and caching

The plugin keeps no content cache and no credential. The consumer owns the cursor and stores it; the plugin binds the
cursor to the account, exact owner/workspace observation, consent projection and host-asserted principal and grant
context, and refuses one that another account, owner, workspace, consent or principal presents. `status` reads
OpenCode's MCP server list on demand and never calls Linear.

## Build

`scripts/bundle.mjs` bundles `src/index.ts` into `dist/index.js` with esbuild. `@opencode/*` stays external, because
OpenCode provides it; the contract modules are bundled, so an install needs no build. `dist/` is generated by
`npm run bundle` and is committed, so a git install never runs a lifecycle script. The bundle finds the skills at
`../skills/` from its own URL, which is the installed package's `skills/` folder; `package.json` `files` ships that
folder, and `test/host/skills.test.ts` proves the built file registers both skills on the 2.6.7 host.
