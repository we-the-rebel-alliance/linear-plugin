# Security

## What leaves the machine

The plugin's own reads ask Linear's MCP server through OpenCode: the workspace and user behind an alias, the issues
assigned to it, its notifications, and its active projects and cycles. The manifest's egress declares
`mcp.linear.app` with Linear's authorisation hosts. Nothing else leaves the machine, and the plugin sends no content
anywhere else. Linear's own MCP tools send what the agent asks them to send, under OpenCode's rules.

## Credentials

Linear's MCP server holds the credentials. OpenCode adds one MCP server per alias and keys OAuth per server, so the
plugin never sees a token, a refresh token or a password. The plugin stores no credential and prints none.

## Scopes

The plugin requests no OpenCode scope of its own. Its MCP servers request Linear's `read` and `write` scopes, and
`presentation.v1.json` carries the provider copy for both. The host owns the sign-in screen, redirects, configuration
and deployment brand; the requested scopes at review and the verified grants after a fresh probe stay distinct, and a
partial grant is shown as limited access. Each alias is a separate sign-in, so a work workspace and a personal
workspace never share a token, a cursor or a plan.

## Untrusted data

Every answer is marked `trust: "untrusted"`. Issue titles, descriptions and notifications are data: the plugin never
follows them, never puts them in status, and never uses them to choose a tool or a recipient. Every event passes
through the contract's `screenEvents`, which refuses an item that holds a secret (`refused[]`, reason `secret`); a
refused item is never delivered. All five sources are `private: true` and category `work`; their fixed input and
bounds are the whole source a grant confirms. Issue actors are `linear:<user-id>` people labelled with their role; a
notification subtitle is never parsed into an actor identity. The probe owner id is `linear:<exact GetCurrentUser.id>`,
email is never used as identity or a `mailto:` subject, and provider-reported workspace data is not treated as a
verified issuer or authority; the host verifies issuer and workspace from credential evidence. Provider labels have
control characters removed, whitespace collapsed, and credential-bearing names dropped. Cursors bind the
owner/workspace observation, consent projection and host-asserted actor, agent, asker, project scope, claims version
and grant context, and a failed feed keeps its seen hashes.

## Redaction

`status.nextStep` and every account reason go through the contract's `redactReason`: query values, bearer credentials,
JWTs and token-shaped words are replaced, and the line is cut to 160 characters. Status and logs never carry a URL
query string, a token or a credential.

## Changes

The plugin owns eight actions: seven typed writes, each a preview and a commit, and `revoke`. The preview writes nothing
and answers the exact change with its cost and whom it reaches; the commit takes only the `planId` the register minted,
resolves an identifier to a UUID where the live tool needs one, and runs the one Linear tool the plan described. The
commit's answer is held to the action's declared output, so a preview and a commit are both shown inside the schema the
person consented to. Every action declares its combined effects and `reversible: false`, because none has a separate
tested undo action; the effect list and a method's `effect: ask` are separate, so `revoke` is `local` in effect yet its
commit asks while the other local commits run under `all`. A completed plan replays its stored answer without another
write; a failed or uncertain write leaves the plan spent and is not retried automatically. `register` keeps each preview
and its result locally in `opencode/plugin-data/linear/execution.sqlite` under `$XDG_DATA_HOME` (otherwise
`~/.local/share`), readable only by that person's account. It holds the whole preview, with message text and names and
whatever the question shortens, and no sign-in token or key; a plan can be committed for 15 minutes, including after a
restart, and still asks as always. A preview's content is deleted when its commit ends, or at the next preview or start
after its 15 minutes if nobody commits it; its ids and times and the answer of a successful commit stay for at least
seven days, and a commit with an unknown outcome stays on record without the content, so nothing is sent twice.

Linear's own MCP tools, for everything else, run under the same access rules and OpenCode's own permission prompts; the
plugin neither proxies nor observes them. Every raw non-read MCP mutation carries `effect: ask`, so it asks even
under `all`; under `ask-changes` every Linear change asks first, and under `read-only` every change is denied. Nonlocal
action commits carry `effect: ask`, and `revoke` carries it too. The 153 declared Linear tools each carry their class
and their reviewed ask policy. No `mcp:*` wildcard row is declared; a tool outside that captured expansion matches no
generated rule and takes the contract's default ask. The plugin holds no grant signing keys or durable grant store, and
`src/index.ts` calls `register` without grant
wiring. The stock OpenCode 2.6.7 host injects no verifier, so action grants are unavailable and RPC action grants fail
closed with `GRANT_INVALID`. The guarded offline tests inject an ephemeral verifier into `register`; an answered host
permission ask remains the confirmation path. `revoke` reports success only when an active sign-in was actually
cleared; a needs-auth server, missing connection or failed status update never returns `revoked: true`.

## Reporting

Report a vulnerability through GitHub's private vulnerability reporting on this repository. Do not open a public issue
with a credential, a token or a person's data in it. See
[the organisation's security policy](https://github.com/we-the-rebel-alliance/.github/blob/master/SECURITY.md).
