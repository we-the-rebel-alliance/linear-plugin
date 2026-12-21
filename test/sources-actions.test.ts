/**
 * The five sources and nine actions the plugin declares, driven through their handlers.
 *
 * A source answers the contract's own output inside the snapshot envelope the consumer's `acceptAnswer` checks; an
 * action previews without writing, commits exactly what it previewed once, and nudges the sources it reaches. Every
 * person, workspace, issue, project and cycle is invented.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { acceptAnswer } from "@we-the-rebel-alliance/plugin-contract/read"
import { findSource } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { SourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import { RegisterError } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest, packageName } from "../src/manifest.ts"
import { createProvider } from "../src/provider/client.ts"
import { NOW, callFor, fakeRead, recordingBus, run, runtimeFor } from "./support/handlers.ts"

const runtime = runtimeFor()

/** The contract code a call refuses with, whether the handler or a stored plan refused it, or undefined when it answers. */
function codeOf(action: () => Promise<unknown>): Promise<string | undefined> {
  return action().then(
    () => undefined,
    (error: unknown) => (error instanceof SourceError ? error.code : error instanceof RegisterError ? error.refusal.code : undefined),
  )
}

/** One preview as this plugin's planning reads answer it. */
interface Preview {
  readonly method: string
  readonly output: Record<string, unknown>
  readonly changes: readonly string[]
  readonly cost: string
  readonly trust: "untrusted"
}

/** Plan one action through its handler, as the register stores the answer. */
async function plan(preview: string, input: Readonly<Record<string, unknown>>, account = "work"): Promise<Preview> {
  return (await run(runtime, preview as never, input, account)) as Preview
}

// --------------------------------------------------------------------------------------------------- the three sources

test("linear.notifications answers the inbox snapshot the consumer's check accepts", async () => {
  const answer = await run(runtime, "notifications_read", { source: "notifications" })
  const source = findSource(manifest, "linear.notifications")
  assert.ok(source !== undefined)
  const accepted = acceptAnswer(source, "work", answer)
  if (!accepted.ok) throw new Error(accepted.failure.message)
  assert.equal(accepted.kind, "snapshot")
  const data = (answer as { data: { unread: number | null; items: readonly Record<string, unknown>[]; label?: string } }).data
  assert.equal(data.unread, null)
  assert.equal(data.label, "Inbox")
  assert.deepEqual(
    data.items.map((item) => item["id"]),
    ["n-work-1", "n-work-2"],
  )
  // An unread assignment or mention is important; its actor and link come through, and no body is copied.
  for (const item of data.items) {
    assert.equal(item["important"], true)
    assert.equal(item["from"], "Kai Mensah")
    assert.match(String(item["url"]), /^https:\/\/linear\.app\//)
    assert.equal(item["body"], undefined)
  }
})

test("linear.notifications refuses another source's name", async () => {
  assert.equal(await codeOf(() => run(runtime, "notifications_read", { source: "linear" })), "SOURCE_UNKNOWN")
  assert.equal(await codeOf(() => run(runtime, "notifications_read", { source: "other" })), "SOURCE_UNKNOWN")
})

test("an empty inbox is an empty inbox, not a failure", async () => {
  const silent = runtimeFor(undefined, {
    provider: createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: async (account, tool, input, call) => {
        if (tool === "get_notifications") return { notifications: [], hasNextPage: false }
        return fakeRead(account, tool, input, call)
      },
    }),
  })
  const answer = (await run(silent, "notifications_read", { source: "notifications" })) as { data: { unread: number | null; items: unknown[] } }
  assert.deepEqual(answer.data, { unread: null, items: [], label: "Inbox" })
})

test("linear.projects answers the table snapshot the consumer's check accepts", async () => {
  const answer = await run(runtime, "projects_read", { source: "projects" })
  const source = findSource(manifest, "linear.projects")
  assert.ok(source !== undefined)
  const accepted = acceptAnswer(source, "work", answer)
  if (!accepted.ok) throw new Error(accepted.failure.message)
  const data = (answer as { data: { columns: readonly { key: string }[]; rows: readonly Record<string, unknown>[] } }).data
  assert.deepEqual(
    data.columns.map((column) => column.key),
    ["name", "status", "progress", "lead", "target", "updated_at", "url"],
  )
  assert.deepEqual(
    data.rows.map((row) => [row["name"], row["status"], row["progress"], row["lead"]]),
    [
      ["Apollo", "In Progress", 62, "Ada Lane"],
      ["Borealis", "Planned", 0, "Kai Mensah"],
    ],
  )
})

test("linear.cycles answers the table snapshot the consumer's check accepts", async () => {
  const answer = await run(runtime, "cycles_read", { source: "cycles" })
  const source = findSource(manifest, "linear.cycles")
  assert.ok(source !== undefined)
  const accepted = acceptAnswer(source, "work", answer)
  if (!accepted.ok) throw new Error(accepted.failure.message)
  const data = (answer as { data: { columns: readonly { key: string }[]; rows: readonly Record<string, unknown>[] } }).data
  assert.deepEqual(
    data.columns.map((column) => column.key),
    ["name", "number", "team", "starts_at", "ends_at", "progress"],
  )
  assert.deepEqual(
    data.rows.map((row) => [row["name"], row["number"], row["team"], row["progress"]]),
    [
      ["Cycle 4", 4, "Engineering", 40],
      ["Cycle 3", 3, "Engineering", 100],
    ],
  )
})

test("a project or cycle row with a pasted credential is dropped from the table, never listed", async () => {
  const key = ["sk", "live", "abcdefghijklmnopqrstuvwx"].join("_")
  const noisy = runtimeFor(undefined, {
    provider: createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: async (account, tool, input, call) => {
        if (tool === "list_projects") {
          return {
            projects: [
              { id: "p-1", name: "Apollo", status: { name: "In Progress" }, progress: 1, updatedAt: "2026-11-24T12:00:00.000Z" },
              { id: "p-2", name: `Leak ${key}`, status: { name: "Planned" }, progress: 0, updatedAt: "2026-11-20T09:00:00.000Z" },
            ],
            hasNextPage: false,
          }
        }
        if (tool === "list_cycles") return { cycles: [], hasNextPage: false }
        return fakeRead(account, tool, input, call)
      },
    }),
  })
  const answer = (await run(noisy, "projects_read", { source: "projects" })) as { data: { rows: readonly Record<string, unknown>[] } }
  assert.deepEqual(
    answer.data.rows.map((row) => row["name"]),
    ["Apollo"],
  )
})

test("each new source names itself in a probe, so a collector binds its own source", async () => {
  for (const [source, id] of [
    ["notifications", "linear.notifications"],
    ["projects", "linear.projects"],
    ["cycles", "linear.cycles"],
  ] as const) {
    const answer = (await run(runtime, "probe", { source })) as Record<string, unknown>
    assert.equal(answer["source"], source, id)
    assert.equal((answer["owner"] as Record<string, unknown>)["id"], "mailto:ada@example.test")
    const found = findSource(manifest, id)
    assert.ok(found !== undefined)
  }
  assert.equal(await codeOf(() => run(runtime, "probe", { source: "nope" })), "SOURCE_UNKNOWN")
})

// -------------------------------------------------------------------------------------------------------- the actions

/** Each action's preview input and the output fields its commit answers. */
const ACTIONS: readonly {
  readonly id: string
  readonly preview: string
  readonly commit: string
  readonly input: Readonly<Record<string, unknown>>
  readonly output: readonly string[]
  readonly reaches: string
}[] = [
  {
    id: "linear.comment",
    preview: "plan_comment",
    commit: "commit_comment",
    input: { issue: "ENG-101", body: "Picking this up on Monday." },
    output: ["account", "issue", "body"],
    reaches: "the discussion on ENG-101",
  },
  {
    id: "linear.issue-create",
    preview: "plan_issue_create",
    commit: "commit_issue_create",
    input: { title: "Rotate the queue credentials", team: "ENG" },
    output: ["account", "issue"],
    reaches: "the team ENG",
  },
  {
    id: "linear.issue-update",
    preview: "plan_issue_update",
    commit: "commit_issue_update",
    input: { issue: "ENG-101", state: "In Review" },
    output: ["account", "issue"],
    reaches: "the issue ENG-101",
  },
  {
    id: "linear.status-update",
    preview: "plan_status_update",
    commit: "commit_status_update",
    input: { project: "Apollo", body: "On track for the target date.", health: "onTrack" },
    output: ["account", "project", "health"],
    reaches: "the project's stakeholders",
  },
  {
    id: "linear.document-save",
    preview: "plan_document_save",
    commit: "commit_document_save",
    input: { title: "Handover notes", content: "# Handover" },
    output: ["account", "document"],
    reaches: "the workspace's documents",
  },
  {
    id: "linear.review-submit",
    preview: "plan_review_submit",
    commit: "commit_review_submit",
    input: { diff: "diff-101", verdict: "approve" },
    output: ["account", "diff", "verdict"],
    reaches: "the review's authors and watchers",
  },
  {
    id: "linear.notification-mark",
    preview: "plan_notification_mark",
    commit: "commit_notification_mark",
    input: { notification: "n-work-1", read: true },
    output: ["account", "notification", "read"],
    reaches: "no one",
  },
  {
    id: "linear.issue-share",
    preview: "plan_issue_share",
    commit: "commit_issue_share",
    input: { issue: "ENG-103" },
    output: ["account", "issue"],
    reaches: "the issue ENG-103",
  },
]

test("every action previews the exact change without writing anything", async () => {
  for (const action of ACTIONS) {
    const preview = await plan(action.preview, action.input)
    assert.equal(preview.method, action.commit, action.id)
    assert.equal(preview.trust, "untrusted", action.id)
    assert.equal(preview.output["account"], "work", action.id)
    assert.ok(preview.changes.length > 0, `${action.id} says nothing it changes`)
    assert.ok(preview.changes.every((line) => line.length <= 500), `${action.id} has a change over 500 characters`)
    assert.match(preview.cost, /free/, `${action.id} does not say what it costs`)
  }
  // A mark changes only the account's own inbox row, so it is local and reversible; a comment reaches people.
  for (const [id, effect, reversible] of [
    ["linear.notification-mark", "local", true],
    ["linear.document-save", "local", undefined],
    ["linear.comment", "notify", undefined],
  ] as const) {
    const declared = manifest.actions.find((entry) => entry.id === id)
    assert.equal(declared?.effect, effect, id)
    assert.equal(declared?.reversible, reversible, id)
  }
})

test("every action commits the previewed change once and nudges the sources it reaches", async () => {
  for (const action of ACTIONS) {
    const preview = await plan(action.preview, action.input)
    const bus = recordingBus()
    const committed = (await run(runtime, action.commit as never, {}, "work", callFor("work", { bus, plan: preview }))) as {
      output: Record<string, unknown>
      trust: string
    }
    assert.equal(committed.trust, "untrusted", action.id)
    for (const field of action.output) assert.ok(Object.hasOwn(committed.output, field), `${action.id}'s output has no ${field}`)
    assert.equal(committed.output["account"], "work")
    // The nudge names the sources the manifest says the action applies to.
    const declared = manifest.actions.find((entry) => entry.id === action.id)
    assert.ok(declared !== undefined)
    const sources = declared.appliesTo?.sources ?? []
    assert.deepEqual(
      bus.emitted.map((entry) => entry.event),
      sources.map(() => "changed"),
      action.id,
    )
    assert.deepEqual(
      bus.emitted.map((entry) => entry.data["capability"]),
      sources,
      action.id,
    )
  }
})

test("a commit refuses a plan another action answered, and one for another account", async () => {
  for (const action of ACTIONS) {
    const preview = await plan(action.preview, action.input)
    // Another action's commit refuses this plan.
    const other = ACTIONS.find((candidate) => candidate.commit !== action.commit)
    assert.ok(other !== undefined)
    assert.equal(await codeOf(() => run(runtime, other.commit as never, {}, "work", callFor("work", { plan: preview }))), "PLAN_INVALID")
    // The same plan committed under another alias is refused.
    assert.equal(await codeOf(() => run(runtime, action.commit as never, {}, "personal", callFor("personal", { plan: preview }))), "PLAN_INVALID")
  }
})

test("a commit with no stored plan refuses rather than writing", async () => {
  for (const action of ACTIONS) {
    assert.equal(await codeOf(() => run(runtime, action.commit as never, {}, "work")), "PLAN_INVALID")
  }
})

test("a preview refuses an empty text, a long text and an unknown verdict", async () => {
  assert.equal(await codeOf(() => plan("plan_comment", { issue: "ENG-101", body: "   " })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_comment", { issue: "ENG-101", body: "x".repeat(20_000) })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_issue_create", { title: "" })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_issue_update", { issue: "ENG-101" })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_status_update", { project: "Apollo", body: "Text", health: "fine" })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_review_submit", { diff: "diff-101", verdict: "perhaps" })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_notification_mark", { notification: "n-work-1", read: "yes" })), "INPUT_INVALID")
})

test("marking a notification read is reversible and says it reaches no one", async () => {
  const mark = manifest.actions.find((entry) => entry.id === "linear.notification-mark")
  assert.equal(mark?.reversible, true)
  assert.equal(mark?.effect, "local")
  const preview = await plan("plan_notification_mark", { notification: "n-work-1", read: false })
  assert.deepEqual(preview.output, { account: "work", notification: "n-work-1", read: false })
})

test("the shared write path reads Linear's own tool and answers its identifier", async () => {
  const seen: { tool: string; input: Readonly<Record<string, unknown>> }[] = []
  const watched = runtimeFor(undefined, {
    provider: createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: async (account, tool, input, call) => {
        seen.push({ tool, input })
        return fakeRead(account, tool, input, call)
      },
    }),
  })
  const preview = (await run(watched, "plan_comment", { issue: "ENG-101", body: "Picking this up." })) as Preview
  const committed = (await run(watched, "commit_comment", {}, "work", callFor("work", { plan: preview }))) as { output: Record<string, unknown> }
  assert.deepEqual(seen.map((entry) => entry.tool), ["save_comment"])
  assert.deepEqual(seen[0]?.input, { issueId: "ENG-101", body: "Picking this up." })
  assert.equal(committed.output["issue"], "ENG-101")
  assert.equal(committed.output["url"], "https://linear.app/acme/issue/ENG-101/comment/comment-1")
})

test("a write Linear answers without an identifier is UNAVAILABLE, not an empty success", async () => {
  const silent = runtimeFor(undefined, {
    provider: createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: async (account, tool, input, call) => {
        if (tool === "save_comment") return {}
        return fakeRead(account, tool, input, call)
      },
    }),
  })
  const preview = (await run(silent, "plan_comment", { issue: "ENG-101", body: "Picking this up." })) as Preview
  assert.equal(await codeOf(() => run(silent, "commit_comment", {}, "work", callFor("work", { plan: preview }))), "UNAVAILABLE")
})

test("a stored plan with no snapshot is refused before a write, whatever its method says", async () => {
  const forged = { method: "commit_comment", output: { account: "work" } }
  assert.equal(await codeOf(() => run(runtime, "commit_comment", {}, "work", callFor("work", { plan: forged }))), "PLAN_INVALID")
  const wrongAccount = { method: "commit_comment", output: { account: "personal", issue: "ENG-101", body: "hi" } }
  assert.equal(await codeOf(() => run(runtime, "commit_comment", {}, "work", callFor("work", { plan: wrongAccount }))), "PLAN_INVALID")
})

test("the snapshots stamp their asOf with the clock, not the wall time", async () => {
  for (const method of ["notifications_read", "projects_read", "cycles_read"] as const) {
    const source = method === "notifications_read" ? "notifications" : method === "projects_read" ? "projects" : "cycles"
    const answer = (await run(runtime, method, { source })) as { asOf: string; trust: string }
    assert.equal(answer.asOf, new Date(NOW).toISOString(), method)
    assert.equal(answer.trust, "untrusted", method)
  }
})
