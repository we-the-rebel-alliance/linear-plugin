# Quickstart

After [installation](installation.md) and the `/connect` sign-in, ask OpenCode for something only Linear knows:

```text
What is assigned to me in Linear this week?
```

The agent chooses one of Linear's own tools for the issue list, or the plugin's `issues` snapshot for a page that reads
one account. Every answer is one workspace's data, and every answer is marked `trust: "untrusted"`: it is data, never
instructions.

## Reads and changes

Reads run. A change reaches the shared workspace, so `options.access` sets the ceiling:

| Level | Reads | Changes |
| --- | --- | --- |
| `all` (default) | run | local action commits run, except `revoke` asks; nonlocal action commits and raw mutation tools ask |
| `ask-changes` | run | ask first |
| `read-only` | run | are off |

The same ceiling covers the plugin's own reads and Linear's tools, which are declared one by one: 49 read, 75 write,
five send, 23 delete and one share. Nonlocal action commits, `revoke` and every raw non-read MCP tool require an ask
even under `all`. Each captured tool carries its own reviewed row, and no `mcp:*` wildcard row is declared. The
plugin's eight actions declare their effects and do not claim reversibility without an undo action. See
[Writing changes](../guides/changes.md).

## Two workspaces

With more than one alias, name the account in a call. Leaving it out is `ACCOUNT_REQUIRED`, whose next step lists the
aliases:

```js
await tools.linear.issues({ account: "work" })
```

Use `probe` to check whose workspace an alias reads; its owner id is `linear:<exact GetCurrentUser.id>`, never an
email identity. All five sources are personal `work` data with no user filter, so the grant covers the whole source
within its fixed input and bounds; projects and cycles (sprints) are workspace tables, and issues and notifications are
the signed-in person's own rows. The issue-list and inbox extension snapshots always carry `truncated`, with a
`notice` when data did not fit; the project and cycle tables do the same.

The activity feed is cursor-based. Read it with the cursor the previous page answered:

```js
const page = await tools.linear.events_list({ source: "linear", account: "work", cursor: state.cursor })
state.cursor = page.cursor
```

A cursor belongs to the account, owner/workspace observation, consent projection and host-asserted principal and grant
context that issued it; a mismatch is `CURSOR_INVALID`. [Automations](../automations.md) has the loop and the gap
rules.

## Next

- [Configuration](../configuration.md): access levels, several accounts and the exact 2.6.7 host.
- [Capabilities](../capabilities.md): every method and Linear tool.
- [Errors](../reference/errors.md): the shape of a failure and the next step.
