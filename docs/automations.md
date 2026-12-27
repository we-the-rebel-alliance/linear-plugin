# Automations

The activity source is read on a timer with a cursor in the automation's state. The manifest suggests five minutes;
Linear's own rate limits are the floor.

<!-- generated:automations -->
| Source | Method | Provider floor | Suggested | Signals |
|---|---|---|---|---|
| `linear.activity` | `tools.linear.events_list` | none | 5 min | `bus` |
<!-- /generated:automations -->

## The recipe

1. Read `tools.linear.events_list` with the account and the cursor saved by the previous run.
2. Apply the page's events, then save the `cursor` it answers in the automation's state.
3. Save the returned cursor even when `failed` is not empty: it keeps a failed feed where it was while the other feed
   advances, so the next read asks for the failed feed again. A `refused` event may be skipped; the cursor already
   covers it. A feed that could not be read at all is named `feed:issues` or `feed:notifications`, and the page lists
   the other feed. When both feeds fail the call throws instead of answering an empty page.
4. If the page carries `gap`, history before `gap.since` was lost: apply the page, then tell the person the window was
   cut.
5. Read again on the suggested cadence. `more: true` means another page is ready now, not that the source is done.

```ts
// The automation's state holds one cursor per account.
const page = await tools.linear.events_list({
  source: "linear",
  account: "work",
  cursor: state.cursor,
})
state.cursor = page.cursor
```

A cursor is bound to its plugin, source, account, exact owner/workspace observation, consent projection and
host-asserted principal and grant context, and keeps the window it was issued with: pages after a `since` read never
list an event before that `since`. Do not share one between accounts or principal contexts: the plugin refuses it with
`CURSOR_INVALID`. A failed feed preserves its seen hashes in the new cursor, so a retry does not duplicate already
accounted events.

## No nudge from a read

`events_list` is a read, so it emits no bus event. An app that follows the source reads `events_list` on its own
timer; the cursor still decides what is new, so a read that lists nothing advances nothing.

## The `changed` nudge

A commit is the one thing that emits `rpc.linear.changed`: the typed writes in `capabilities.actions` each nudge the
sources their `appliesTo` declares, once per source, with `{ capability, account, reason }` and no content. An app
that holds a source listens for its capability and re-reads that source through the plugin's RPC methods.

The plugin also emits `rpc.linear.status` once at setup and `rpc.linear.account` when an alias needs a sign-in or
fails; both carry state, never Linear content. `linear.activity`, `linear.issues`, `linear.notifications` and
`linear.projects` advertise `bus` because an action commit nudges them; `linear.cycles` is pull only because no plugin
action writes a cycle.
