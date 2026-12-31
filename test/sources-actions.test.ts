/**
 * The seven sources and fourteen actions the plugin declares, driven through their handlers.
 *
 * A source answers the contract's own output inside the snapshot envelope the consumer's `acceptAnswer` checks; an
 * action previews without writing, commits exactly what it previewed once, and nudges the sources it reaches. Every
 * person, workspace, issue, project and cycle is invented.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { act } from "@we-the-rebel-alliance/plugin-contract/act"
import { acceptAnswer } from "@we-the-rebel-alliance/plugin-contract/read"
import { findSource, manifestHash } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { SourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import { RegisterError } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest, packageName, version } from "../src/manifest.ts"
import { createProvider } from "../src/provider/client.ts"
import { INBOX_OUTPUT, ISSUE_LIST_OUTPUT } from "../src/handlers/snapshot.ts"
import { NOW, callFor, fakeRead, recordingBus, run, runtimeFor } from "./support/handlers.ts"
import { registeredRuntime } from "./support/registered-door.ts"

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

// ----------------------------------------------------------------------------------------------- the snapshot sources

test("linear.notifications answers the inbox snapshot the consumer's check accepts", async () => {
  const answer = await run(runtime, "notifications_read", { source: "notifications" })
  const source = findSource(manifest, "linear.notifications")
  assert.ok(source !== undefined)
  const accepted = acceptAnswer(source, "work", answer)
  if (!accepted.ok) throw new Error(accepted.failure.message)
  assert.equal(accepted.kind, "snapshot")
  const data = (answer as { data: { unread: number | null; items: readonly Record<string, unknown>[]; label?: string; truncated: boolean } }).data
  assert.equal(data.unread, null)
  assert.equal(data.label, "Inbox")
  assert.equal(data.truncated, false)
  assert.deepEqual(
    data.items.map((item) => item["id"]),
    ["n-work-1", "n-work-2"],
  )
  // A live notification has no actor field, so no name is guessed from its subtitle's prose; the link comes through
  // and no body is copied. Both rows are unread, and the assignment is priority, so both are important.
  for (const item of data.items) {
    assert.equal(item["important"], true)
    assert.equal(item["from"], undefined)
    assert.match(String(item["url"]), /^https:\/\/linear\.app\//)
    assert.equal(item["body"], undefined)
    assert.ok(String(item["title"]).length <= 120)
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
        if (tool === "ListInboxNotifications") return { totalCount: 0, page: { offset: 0, count: 0, hasMore: false }, notifications: [] }
        return fakeRead(account, tool, input, call)
      },
    }),
  })
  const answer = (await run(silent, "notifications_read", { source: "notifications" })) as { data: { unread: number | null; items: unknown[] } }
  assert.deepEqual(answer.data, { unread: null, items: [], label: "Inbox", truncated: false })
})

test("linear.projects answers the table snapshot the consumer's check accepts", async () => {
  const answer = await run(runtime, "projects_read", { source: "projects" })
  const source = findSource(manifest, "linear.projects")
  assert.ok(source !== undefined)
  const accepted = acceptAnswer(source, "work", answer)
  if (!accepted.ok) throw new Error(accepted.failure.message)
  const data = (answer as { data: { columns: readonly { key: string }[]; rows: readonly Record<string, unknown>[]; truncated: boolean } }).data
  assert.deepEqual(
    data.columns.map((column) => column.key),
    ["name", "status", "progress", "lead", "target", "updated_at", "url"],
  )
  assert.equal(data.truncated, false)
  assert.deepEqual(
    data.rows.map((row) => [row["name"], row["status"], row["progress"], row["lead"]]),
    [
      ["Apollo", "In Progress", 62, "Ada Lane"],
      ["Borealis", "Planned", 0, "Kai Mensah"],
    ],
  )
  // A row carries only the columns the table declares: an undeclared `id` would be shown without being scrubbed.
  const keys = data.columns.map((column) => column.key).sort()
  for (const row of data.rows) assert.deepEqual(Object.keys(row).sort(), keys)
})

test("linear.cycles answers the table snapshot the consumer's check accepts", async () => {
  const answer = await run(runtime, "cycles_read", { source: "cycles" })
  const source = findSource(manifest, "linear.cycles")
  assert.ok(source !== undefined)
  const accepted = acceptAnswer(source, "work", answer)
  if (!accepted.ok) throw new Error(accepted.failure.message)
  const data = (answer as { data: { columns: readonly { key: string }[]; rows: readonly Record<string, unknown>[]; truncated: boolean } }).data
  assert.deepEqual(
    data.columns.map((column) => column.key),
    ["name", "number", "team", "starts_at", "ends_at", "progress"],
  )
  assert.deepEqual(
    data.rows.map((row) => [row["name"], row["number"], row["team"], row["progress"]]),
    [
      ["Cycle 4", 4, "Engineering", 40],
      // A live `statistics.progress` is a string; `"100%"` is read the same as `1` or `"1"`.
      ["Cycle 3", 3, "Engineering", 100],
    ],
  )
  // A row carries only the columns the table declares: an undeclared `id` would be shown without being scrubbed.
  const keys = data.columns.map((column) => column.key).sort()
  for (const row of data.rows) assert.deepEqual(Object.keys(row).sort(), keys)
})

test("linear.documents answers the table snapshot the consumer's check accepts", async () => {
  const answer = await run(runtime, "documents_read", { source: "documents" })
  const source = findSource(manifest, "linear.documents")
  assert.ok(source !== undefined)
  const accepted = acceptAnswer(source, "work", answer)
  if (!accepted.ok) throw new Error(accepted.failure.message)
  const data = (answer as { data: { columns: readonly { key: string }[]; rows: readonly Record<string, unknown>[]; truncated: boolean } }).data
  assert.deepEqual(
    data.columns.map((column) => column.key),
    ["title", "project", "owner", "updated_at", "url"],
  )
  assert.equal(data.truncated, false)
  assert.deepEqual(
    data.rows.map((row) => [row["title"], row["project"], row["owner"]]),
    [
      ["Handover notes", "Apollo", "Ada Lane"],
      ["Queue runbook", "Borealis", "Kai Mensah"],
    ],
  )
  const keys = data.columns.map((column) => column.key).sort()
  for (const row of data.rows) assert.deepEqual(Object.keys(row).sort(), keys)
})

test("linear.initiatives answers the table snapshot the consumer's check accepts", async () => {
  const answer = await run(runtime, "initiatives_read", { source: "initiatives" })
  const source = findSource(manifest, "linear.initiatives")
  assert.ok(source !== undefined)
  const accepted = acceptAnswer(source, "work", answer)
  if (!accepted.ok) throw new Error(accepted.failure.message)
  const data = (answer as { data: { columns: readonly { key: string }[]; rows: readonly Record<string, unknown>[]; truncated: boolean } }).data
  assert.deepEqual(
    data.columns.map((column) => column.key),
    ["name", "status", "owner", "lead_team", "target", "updated_at", "url"],
  )
  assert.equal(data.truncated, false)
  assert.deepEqual(
    data.rows.map((row) => [row["name"], row["status"], row["owner"], row["lead_team"]]),
    [
      ["Platform reliability", "Active", "Ada Lane", "Engineering"],
      ["Customer onboarding", "Planned", "Kai Mensah", "Engineering"],
    ],
  )
  const keys = data.columns.map((column) => column.key).sort()
  for (const row of data.rows) assert.deepEqual(Object.keys(row).sort(), keys)
})

test("a project or cycle row with a pasted credential is dropped from the table, never listed", async () => {
  const key = ["sk", "live", "abcdefghijklmnopqrstuvwx"].join("_")
  const noisy = runtimeFor(undefined, {
    provider: createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: async (account, tool, input, call) => {
        if (tool === "ListProjects") {
          return {
            totalCount: 3,
            page: { offset: 0, count: 3, hasMore: false },
            projects: [
              { id: "p-1", name: "Apollo", status: { name: "In Progress" }, progressRatio: 1, updatedAt: "2026-11-24T12:00:00.000Z" },
              { id: "p-2", name: `Leak ${key}`, status: { name: "Planned" }, progressRatio: 0, updatedAt: "2026-11-20T09:00:00.000Z" },
              { id: "p-3", status: { name: "Planned" }, progressRatio: 0, updatedAt: "2026-11-19T09:00:00.000Z" },
            ],
          }
        }
        if (tool === "ListCycles") return { totalCount: 0, page: { offset: 0, count: 0, hasMore: false }, cycles: [] }
        return fakeRead(account, tool, input, call)
      },
    }),
  })
  const answer = (await run(noisy, "projects_read", { source: "projects" })) as { data: { rows: readonly Record<string, unknown>[] } }
  // A project whose name holds a credential is dropped whole, and so is one with no name: a title is never replaced
  // by another field, and a secret never reaches a table.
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
    ["documents", "linear.documents"],
    ["initiatives", "linear.initiatives"],
  ] as const) {
    const answer = (await run(runtime, "probe", { source })) as Record<string, unknown>
    assert.equal(answer["source"], source, id)
    assert.equal((answer["owner"] as Record<string, unknown>)["id"], "linear:U-ACME-ADA")
    const found = findSource(manifest, id)
    assert.ok(found !== undefined)
  }
  assert.equal(await codeOf(() => run(runtime, "probe", { source: "nope" })), "SOURCE_UNKNOWN")
})

// -------------------------------------------------------------------------------------------------------- the actions

/** An invented user UUID, the only id the live `UpdateIssue` takes for a person. */
const USER = "a0000000-0000-4000-8000-0000000000a1"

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
    input: { issue: "ENG-101", state: "started", assignee: USER },
    output: ["account", "issue"],
    reaches: "the issue ENG-101",
  },
  {
    id: "linear.status-update",
    preview: "plan_status_update",
    commit: "commit_status_update",
    input: { project: "P-APO-1", body: "On track for the target date.", health: "onTrack" },
    output: ["account", "project", "health"],
    reaches: "the project's stakeholders",
  },
  {
    id: "linear.document-save",
    preview: "plan_document_save",
    commit: "commit_document_save",
    input: { title: "Handover notes", content: "# Handover", scope: "personal" },
    output: ["account", "document"],
    reaches: "the account's own My documents",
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
    input: { issue: "ENG-103", people: [USER] },
    output: ["account", "issue", "shared"],
    reaches: "the person a0000000-0000-4000-8000-0000000000a1",
  },
  {
    id: "linear.project-create",
    preview: "plan_project_create",
    commit: "commit_project_create",
    input: { name: "Orbit migration", description: "Move the orbit queue.", team: "ENG" },
    output: ["account", "project"],
    reaches: "the team ENG",
  },
  {
    id: "linear.project-update",
    preview: "plan_project_update",
    commit: "commit_project_update",
    input: { project: "P-APO-1", description: "Updated project summary." },
    output: ["account", "project"],
    reaches: "the project P-APO-1",
  },
  {
    id: "linear.milestone-create",
    preview: "plan_milestone_create",
    commit: "commit_milestone_create",
    input: { project: "P-APO-1", name: "Beta", targetDate: "2027-02-01" },
    output: ["account", "project", "milestone"],
    reaches: "the project P-APO-1",
  },
  {
    id: "linear.label-create",
    preview: "plan_label_create",
    commit: "commit_label_create",
    input: { name: "reliability", team: "ENG", color: "#4EA7FC" },
    output: ["account", "label"],
    reaches: "the team ENG",
  },
  {
    id: "linear.reminder-set",
    preview: "plan_reminder_set",
    commit: "commit_reminder_set",
    input: { issue: "ENG-101", remindAt: "2026-12-01T09:00:00.000Z" },
    output: ["account", "issue", "remindAt"],
    reaches: "no one",
  },
  {
    id: "linear.issue-delete",
    preview: "plan_issue_delete",
    commit: "commit_issue_delete",
    input: { issue: "ENG-103" },
    output: ["account", "issue", "deleted"],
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
  // A mark changes only the account's own inbox row, so it is local; a comment reaches people. No action claims a
  // separate tested undo action, so every reversible flag is false.
  for (const [id, effects, reversible] of [
    ["linear.notification-mark", ["local"], false],
    ["linear.document-save", ["local"], false],
    ["linear.comment", ["notify"], false],
    ["linear.issue-share", ["notify"], false],
    ["linear.project-create", ["notify"], false],
    ["linear.project-update", ["notify"], false],
    ["linear.milestone-create", ["notify"], false],
    ["linear.label-create", ["local"], false],
    ["linear.reminder-set", ["local"], false],
    ["linear.issue-delete", ["irreversible"], false],
  ] as const) {
    const declared = manifest.actions.find((entry) => entry.id === id)
    assert.deepEqual(declared?.effects, [...effects], id)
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
  assert.equal(await codeOf(() => plan("plan_status_update", { project: "P-APO-1", body: "Text", health: "fine" })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_issue_share", { issue: "ENG-103", people: [] })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_issue_share", { issue: "ENG-103", people: ["Ada Lane"] })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_notification_mark", { notification: "n-work-1", read: "yes" })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_project_create", { name: "Orbit" })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_project_update", { project: "P-APO-1" })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_milestone_create", { project: "P-APO-1", name: "Beta", targetDate: "2027-13-40" })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_label_create", { name: "reliability", color: "blue" })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_reminder_set", { issue: "ENG-101", remindAt: "tomorrow" })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_issue_delete", { issue: "" })), "INPUT_INVALID")
})

test("a preview refuses an assignee that is not a user UUID, so Linear never sees a display name", async () => {
  // The live `UpdateIssue` takes `assignee: { id }`, and a name is not an id: a plan that accepted one would reach
  // Linear and be refused there, after the person had confirmed it.
  assert.equal(await codeOf(() => plan("plan_issue_update", { issue: "ENG-101", assignee: "Ada Lane" })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_issue_update", { issue: "ENG-101", assignee: "ada@example.test" })), "INPUT_INVALID")
  // The UUID itself is accepted, and the plan carries it unchanged.
  const accepted = await plan("plan_issue_update", { issue: "ENG-101", assignee: USER })
  assert.equal(accepted.output["assignee"], USER)
})

test("an issue-share commit refuses a stored plan that names more than fifty people", async () => {
  // The plan's preview refuses more than fifty, so a stored plan with more is forged or from another build; both are
  // PLAN_INVALID before a write, and the plan's own bound stays at fifty.
  const tooMany = Array.from({ length: 51 }, (_value, index) => `a0000000-0000-4000-8000-${String(index).padStart(12, "0")}`)
  const forged = { method: "commit_issue_share", output: { account: "work", issue: "ENG-103", people: tooMany } }
  assert.equal(await codeOf(() => run(runtime, "commit_issue_share", {}, "work", callFor("work", { plan: forged }))), "PLAN_INVALID")
  // Fifty is the bound itself, and a plan at it still commits.
  const fifty = tooMany.slice(0, 50)
  const atLimit = { method: "commit_issue_share", output: { account: "work", userId: "U-ACME-ADA", issue: "ENG-103", people: fifty } }
  const committed = (await run(runtime, "commit_issue_share", {}, "work", callFor("work", { plan: atLimit }))) as { output: Record<string, unknown> }
  assert.equal(committed.output["shared"], 50)
})

test("card action bindings avoid title overwrite and notification-mark collision on issue events", () => {
  const comment = manifest.actions.find((entry) => entry.id === "linear.comment")
  assert.deepEqual(comment?.appliesTo, {
    sources: ["linear.activity", "linear.issues"],
    events: [{ kind: "issue", input: { issue: "ids.issueId" }, promptField: "body" }],
  })
  const issueUpdate = manifest.actions.find((entry) => entry.id === "linear.issue-update")
  assert.deepEqual(issueUpdate?.appliesTo, {
    sources: ["linear.activity", "linear.issues"],
    events: [{ kind: "issue", input: { issue: "ids.issueId" } }],
  })
  assert.equal(issueUpdate?.appliesTo?.events?.[0]?.promptField, undefined)
  const issueShare = manifest.actions.find((entry) => entry.id === "linear.issue-share")
  assert.deepEqual(issueShare?.appliesTo, {
    sources: ["linear.activity", "linear.issues"],
    events: [{ kind: "issue", input: { issue: "ids.issueId" } }],
  })
  const statusUpdate = manifest.actions.find((entry) => entry.id === "linear.status-update")
  assert.deepEqual(statusUpdate?.appliesTo, { sources: ["linear.projects"] })
  const mark = manifest.actions.find((entry) => entry.id === "linear.notification-mark")
  assert.deepEqual(mark?.appliesTo, { sources: ["linear.notifications"] })
  assert.deepEqual(manifest.actions.find((entry) => entry.id === "linear.document-save")?.appliesTo, { sources: ["linear.documents"] })
  const issueDelete = manifest.actions.find((entry) => entry.id === "linear.issue-delete")
  assert.deepEqual(issueDelete?.appliesTo, {
    sources: ["linear.activity", "linear.issues"],
    events: [{ kind: "issue", input: { issue: "ids.issueId" } }],
  })
})

test("marking a notification read is local, says it reaches no one and claims no undo action", async () => {
  const mark = manifest.actions.find((entry) => entry.id === "linear.notification-mark")
  assert.equal(mark?.reversible, false)
  assert.equal(mark?.undo, undefined)
  assert.deepEqual(mark?.effects, ["local"])
  const preview = await plan("plan_notification_mark", { notification: "n-work-1", read: false })
  assert.deepEqual(preview.output, { account: "work", userId: "U-ACME-ADA", notification: "n-work-1", read: false })
})

test("the write path resolves an identifier and calls the live PostComment", async () => {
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
  // Preview reads the signed-in user; commit checks it again, resolves ENG-101 to its UUID, then calls PostComment.
  assert.deepEqual(seen.map((entry) => entry.tool), ["GetCurrentUser", "GetCurrentUser", "RetrieveEntities", "PostComment"])
  assert.deepEqual(seen[2]?.input, { entities: [{ type: "Issue", id: "ENG-101" }] })
  assert.deepEqual(seen[3]?.input, { body: "Picking this up.", target: { type: "Issue", id: "00000000-0000-4000-8000-000000000101" } })
  assert.equal(committed.output["issue"], "ENG-101")
  assert.equal(committed.output["url"], "https://linear.app/acme/issue/ENG-101/comment/1")
})

test("the status-update write resolves a project identifier and calls the live CreateProjectUpdate", async () => {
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
  const preview = (await run(watched, "plan_status_update", { project: "P-APO-1", body: "On track.", health: "onTrack" })) as Preview
  const committed = (await run(watched, "commit_status_update", {}, "work", callFor("work", { plan: preview }))) as { output: Record<string, unknown> }
  // Preview reads the signed-in user; commit checks it again, resolves P-APO-1 to its UUID, then calls CreateProjectUpdate.
  assert.deepEqual(seen.map((entry) => entry.tool), ["GetCurrentUser", "GetCurrentUser", "RetrieveEntities", "CreateProjectUpdate"])
  assert.deepEqual(seen[2]?.input, { entities: [{ type: "Project", id: "P-APO-1" }] })
  assert.deepEqual(seen[3]?.input, { projectId: "a1000000-0000-4000-8000-0000000000a1", body: "On track.", health: "onTrack" })
  assert.equal(committed.output["project"], "P-APO-1")
  assert.equal(committed.output["url"], "https://linear.app/acme/project/P-APO-1/update/1")
})

test("the six new action writes map to their live Linear tools with resolved team and project UUIDs", async () => {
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
  const cases: readonly {
    preview: string
    commit: string
    input: Readonly<Record<string, unknown>>
    tool: string
    expected: Readonly<Record<string, unknown>>
  }[] = [
    {
      preview: "plan_project_create",
      commit: "commit_project_create",
      input: { name: "Orbit migration", description: "Move the orbit queue.", team: "ENG" },
      tool: "CreateProject",
      expected: { name: "Orbit migration", description: "Move the orbit queue.", teams: [{ id: "00000000-0000-4000-8000-0000000000e1" }] },
    },
    {
      preview: "plan_project_update",
      commit: "commit_project_update",
      input: { project: "P-APO-1", description: "Updated project summary." },
      tool: "UpdateProject",
      expected: { project: { id: "a1000000-0000-4000-8000-0000000000a1" }, description: "Updated project summary." },
    },
    {
      preview: "plan_milestone_create",
      commit: "commit_milestone_create",
      input: { project: "P-APO-1", name: "Beta", targetDate: "2027-02-01" },
      tool: "CreateProjectMilestone",
      expected: { project: { id: "a1000000-0000-4000-8000-0000000000a1" }, name: "Beta", targetDate: "2027-02-01" },
    },
    {
      preview: "plan_label_create",
      commit: "commit_label_create",
      input: { name: "reliability", team: "ENG", color: "#4EA7FC" },
      tool: "CreateIssueLabel",
      expected: { name: "reliability", color: "#4EA7FC", team: { id: "00000000-0000-4000-8000-0000000000e1" } },
    },
    {
      preview: "plan_reminder_set",
      commit: "commit_reminder_set",
      input: { issue: "ENG-101", remindAt: "2026-12-01T09:00:00.000Z" },
      tool: "SetReminder",
      expected: { issue: { id: "00000000-0000-4000-8000-000000000101" }, remindAt: "2026-12-01T09:00:00.000Z" },
    },
    {
      preview: "plan_issue_delete",
      commit: "commit_issue_delete",
      input: { issue: "ENG-103" },
      tool: "DeleteIssue",
      expected: { issue: { id: "00000000-0000-4000-8000-000000000103" } },
    },
  ]
  for (const entry of cases) {
    seen.length = 0
    const preview = (await run(watched, entry.preview as never, entry.input)) as Preview
    await run(watched, entry.commit as never, {}, "work", callFor("work", { plan: preview }))
    const writes = seen.filter((call) => call.tool === entry.tool)
    assert.equal(writes.length, 1, entry.tool)
    assert.deepEqual(writes[0]?.input, entry.expected, entry.tool)
  }
})

test("plan_issue_update rejects a label display name and commit_issue_update calls UpdateIssue once with only requested fields", async () => {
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
  const door = await registeredRuntime(watched)
  const installed = { package: packageName, version, directory: process.cwd(), manifest, hash: manifestHash(manifest) }
  try {
    const grant = { consumer: "consumer:test", action: "linear.issue-update", account: "work", manifestHash: installed.hash }
    // `linear.issue-update` takes label UUIDs in addLabels or removeLabels; a display name is refused by the schema
    // and by the handler before any provider call runs.
    const rejected = await act(door.host, {
      installed,
      action: "linear.issue-update",
      grant,
      consumer: "consumer:test",
      phase: "preview",
      input: { issue: "ENG-101", state: "started", addLabels: ["bug"] },
    })
    assert.equal(rejected.ok, false)
    if (!rejected.ok) assert.equal(rejected.failure.code, "SCHEMA_VIOLATION")
    await assert.rejects(
      () => door.call("plan_issue_update", { account: "work", issue: "ENG-101", state: "started", addLabels: ["bug"] }),
      (error: unknown) => (error as { readonly data?: { readonly code?: string } }).data?.code === "INPUT_INVALID",
    )
    assert.equal(seen.length, 0)

    const preview = await act(door.host, {
      installed,
      action: "linear.issue-update",
      grant,
      consumer: "consumer:test",
      phase: "preview",
      input: { issue: "ENG-101", state: "started" },
    })
    assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
    if (!preview.ok || preview.phase !== "preview") return
    const signed = door.grantFor("linear.issue-update", "commit_issue_update", preview.preview.planId)
    const committed = await act(door.host, {
      installed,
      action: "linear.issue-update",
      grant,
      consumer: "consumer:test",
      phase: "commit",
      planId: preview.preview.planId,
      grantToken: signed.token,
    })
    assert.equal(committed.ok, true, committed.ok ? "" : committed.failure.message)
    const updates = seen.filter((entry) => entry.tool === "UpdateIssue")
    assert.equal(updates.length, 1)
    assert.deepEqual(seen.map((entry) => entry.tool), ["GetCurrentUser", "GetCurrentUser", "RetrieveEntities", "UpdateIssue"])
    assert.deepEqual(updates[0]?.input, { issue: { id: "00000000-0000-4000-8000-000000000101" }, state: { type: "started" } })
  } finally {
    await door.dispose()
  }
})

test("an identifier that names no issue is INPUT_INVALID before any write", async () => {
  const seen: string[] = []
  const watched = runtimeFor(undefined, {
    provider: createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: async (account, tool, input, call) => {
        seen.push(tool)
        return fakeRead(account, tool, input, call)
      },
    }),
  })
  const preview = (await run(watched, "plan_comment", { issue: "NOPE-1", body: "Picking this up." })) as Preview
  assert.equal(await codeOf(() => run(watched, "commit_comment", {}, "work", callFor("work", { plan: preview }))), "INPUT_INVALID")
  assert.deepEqual(seen, ["GetCurrentUser", "GetCurrentUser", "RetrieveEntities"])
})

test("a write Linear answers without an identifier is UNAVAILABLE, not an empty success", async () => {
  const silent = runtimeFor(undefined, {
    provider: createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: async (account, tool, input, call) => {
        if (tool === "PostComment") return {}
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
  for (const method of ["notifications_read", "projects_read", "cycles_read", "documents_read", "initiatives_read"] as const) {
    const source = method === "notifications_read" ? "notifications" : method === "projects_read" ? "projects" : method === "cycles_read" ? "cycles" : method === "documents_read" ? "documents" : "initiatives"
    const answer = (await run(runtime, method, { source })) as { asOf: string; trust: string }
    assert.equal(answer.asOf, new Date(NOW).toISOString(), method)
    assert.equal(answer.trust, "untrusted", method)
  }
})

// --------------------------------------------------- the contract's own door, and a tampered plan

test("every preview answers changes within the contract's 500-character limit, even at the input's maximum", async () => {
  const door = await registeredRuntime(runtime)
  try {
    // A title at its 512-character limit and a body at its 16,000-character limit are the longest a plan may carry, so
    // each change sentence built from them must still be within 500 characters.
    const longest = {
      plan_comment: { issue: "ENG-101", body: "x".repeat(16_000) },
      plan_issue_create: { title: "T".repeat(512), description: "y".repeat(16_000), team: "ENG" },
      plan_issue_update: { issue: "ENG-101", title: "U".repeat(512), state: "started", assignee: USER },
      plan_status_update: { project: "P".repeat(128), body: "z".repeat(16_000), health: "onTrack" },
      plan_document_save: { title: "D".repeat(512), content: "c".repeat(16_000), scope: "workspace" },
      plan_notification_mark: { notification: "n".repeat(128), read: true },
      plan_issue_share: { issue: "ENG-103", people: [USER] },
      plan_project_create: { name: "P".repeat(512), description: "d".repeat(16_000), content: "c".repeat(16_000), team: "T".repeat(64) },
      plan_project_update: { project: "P".repeat(128), name: "N".repeat(512), description: "d".repeat(16_000) },
      plan_milestone_create: { project: "P".repeat(128), name: "M".repeat(512), description: "d".repeat(16_000), targetDate: "2027-02-01" },
      plan_label_create: { name: "L".repeat(80), description: "d".repeat(255), color: "#4EA7FC", team: "T".repeat(64) },
      plan_reminder_set: { issue: "ENG-101", remindAt: "2026-12-01T09:00:00.000Z" },
      plan_issue_delete: { issue: "I".repeat(128) },
    }
    for (const [method, input] of Object.entries(longest)) {
      const answer = await door.call(method, { ...input, account: "work" })
      assert.ok(typeof answer["planId"] === "string", `${method} answered no planId`)
      const changes = answer["changes"]
      assert.ok(Array.isArray(changes) && changes.length > 0, `${method} answered no change`)
      for (const sentence of changes as string[]) {
        assert.ok(sentence.length <= 500, `${method} answered a ${sentence.length}-character change`)
      }
    }
  } finally {
    await door.dispose()
  }
})

test("every commit re-validates its plan and refuses a tampered field with PLAN_INVALID", async () => {
  const tampered: readonly [string, string, Readonly<Record<string, unknown>>][] = [
    ["plan_comment", "commit_comment", { issue: "ENG-101", body: "   " }],
    ["plan_comment", "commit_comment", { issue: "ENG-101" }],
    ["plan_issue_create", "commit_issue_create", { title: "" }],
    ["plan_issue_create", "commit_issue_create", { title: 7 }],
    ["plan_issue_update", "commit_issue_update", { issue: "ENG-101" }],
    ["plan_issue_update", "commit_issue_update", { issue: "ENG-101", state: "In Review" }],
    ["plan_issue_update", "commit_issue_update", { issue: "ENG-101", state: 42 }],
    ["plan_issue_update", "commit_issue_update", { issue: "ENG-101", addLabels: [] }],
    ["plan_issue_update", "commit_issue_update", { issue: "ENG-101", addLabels: ["not-a-label-uuid"] }],
    ["plan_issue_update", "commit_issue_update", { issue: "ENG-101", removeLabels: [42] }],
    ["plan_issue_update", "commit_issue_update", { issue: "ENG-101", addLabels: [USER], removeLabels: [USER] }],
    ["plan_issue_update", "commit_issue_update", { issue: "ENG-101", addLabels: [USER.toUpperCase(), USER] }],
    ["plan_issue_update", "commit_issue_update", { issue: "ENG-101", addLabels: [USER.toUpperCase()], removeLabels: [USER] }],
    ["plan_status_update", "commit_status_update", { project: "P-APO-1", body: "Text", health: "fine" }],
    ["plan_status_update", "commit_status_update", { project: "", body: "Text" }],
    ["plan_document_save", "commit_document_save", { title: "Notes", content: "Body", scope: "elsewhere" }],
    ["plan_notification_mark", "commit_notification_mark", { notification: "n-work-1", read: "yes" }],
    ["plan_issue_share", "commit_issue_share", { issue: "ENG-103", people: [] }],
    ["plan_issue_share", "commit_issue_share", { issue: "ENG-103", people: ["Ada Lane"] }],
    ["plan_issue_share", "commit_issue_share", { issue: "ENG-103", people: [42] }],
    ["plan_project_create", "commit_project_create", { name: "Orbit", team: "" }],
    ["plan_project_update", "commit_project_update", { project: "P-APO-1" }],
    ["plan_project_update", "commit_project_update", { project: "", name: "Orbit" }],
    ["plan_milestone_create", "commit_milestone_create", { project: "P-APO-1", name: "Beta", targetDate: "soon" }],
    ["plan_label_create", "commit_label_create", { name: "reliability", color: "blue" }],
    ["plan_reminder_set", "commit_reminder_set", { issue: "ENG-101", remindAt: "" }],
    ["plan_issue_delete", "commit_issue_delete", { issue: 7 }],
  ]
  // A valid plan, then the output replaced with each tampered shape, must be refused before any tool runs.
  for (const [preview, commit, output] of tampered) {
    const forged = { method: commit, output: { account: "work", ...output } }
    assert.equal(await codeOf(() => run(runtime, commit as never, {}, "work", callFor("work", { plan: forged }))), "PLAN_INVALID", `${preview} accepted ${JSON.stringify(output)}`)
  }
})

// ------------------------------------------------------------------ the contract's act(): every typed write, end to end

/** One typed action, as `act` names it: the action id, the input a person gives, and the account it acts on. */
const TYPED_ACTIONS: readonly { readonly id: string; readonly input: Readonly<Record<string, unknown>> }[] = [
  { id: "linear.comment", input: { issue: "ENG-101", body: "Picking this up on Monday." } },
  { id: "linear.issue-create", input: { title: "Rotate the queue credentials", team: "ENG" } },
  { id: "linear.issue-update", input: { issue: "ENG-101", state: "started", assignee: USER } },
  { id: "linear.status-update", input: { project: "P-APO-1", body: "On track for the target date.", health: "onTrack" } },
  { id: "linear.document-save", input: { title: "Handover notes", content: "# Handover", scope: "personal" } },
  { id: "linear.notification-mark", input: { notification: "n-work-1", read: true } },
  { id: "linear.issue-share", input: { issue: "ENG-103", people: [USER] } },
  { id: "linear.project-create", input: { name: "Orbit migration", description: "Move the orbit queue.", team: "ENG" } },
  { id: "linear.project-update", input: { project: "P-APO-1", description: "Updated project summary." } },
  { id: "linear.milestone-create", input: { project: "P-APO-1", name: "Beta", targetDate: "2027-02-01" } },
  { id: "linear.label-create", input: { name: "reliability", team: "ENG", color: "#4EA7FC" } },
  { id: "linear.reminder-set", input: { issue: "ENG-101", remindAt: "2026-12-01T09:00:00.000Z" } },
  { id: "linear.issue-delete", input: { issue: "ENG-103" } },
]

test("act() previews and commits every one of the thirteen typed actions against its declared output", async () => {
  const door = await registeredRuntime(runtime)
  const installed = { package: packageName, version, directory: process.cwd(), manifest, hash: manifestHash(manifest) }
  try {
    for (const action of TYPED_ACTIONS) {
      const grant = { consumer: "consumer:test", action: action.id, account: "work", manifestHash: installed.hash }
      // The preview's answer is held to the action's declared output, so a preview that answers the plan's own fields
      // must still sit inside that schema. The register also checks changes, reaches and the planId.
      const preview = await act(door.host, { installed, action: action.id, grant, consumer: "consumer:test", phase: "preview", input: action.input })
      assert.equal(preview.ok, true, preview.ok ? "" : `${action.id}: ${preview.failure.message}`)
      if (!preview.ok || preview.phase !== "preview") continue
      const planned = preview.preview.output as Record<string, unknown>
      assert.equal(planned["account"], "work", action.id)
      assert.equal(preview.preview.trust, "untrusted", action.id)
      assert.ok(typeof preview.preview.planId === "string" && preview.preview.planId.length > 0, `${action.id} answered no planId`)
      const commitAction = manifest.actions.find((entry) => entry.id === action.id)
      assert.ok(commitAction !== undefined, action.id)
      const signed = door.grantFor(action.id, commitAction.commit, preview.preview.planId)
      const committed = await act(door.host, {
        installed,
        action: action.id,
        grant,
        consumer: "consumer:test",
        phase: "commit",
        planId: preview.preview.planId,
        grantToken: signed.token,
      })
      assert.equal(committed.ok, true, committed.ok ? "" : `${action.id}: ${committed.failure.message}`)
      if (!committed.ok || committed.phase !== "commit") continue
      const output = committed.result.output as Record<string, unknown>
      assert.equal(output["account"], "work", action.id)
      assert.equal(committed.result.trust, "untrusted", action.id)
    }
  } finally {
    await door.dispose()
  }
})

test("act() refuses a preview whose input breaks the action's schema, before any write", async () => {
  const door = await registeredRuntime(runtime)
  const installed = { package: packageName, version, directory: process.cwd(), manifest, hash: manifestHash(manifest) }
  try {
    const grant = { consumer: "consumer:test", action: "linear.issue-update", account: "work", manifestHash: installed.hash }
    // A display name is not a user UUID, so the action's own input schema refuses it before the plan runs.
    const answer = await act(door.host, { installed, action: "linear.issue-update", grant, consumer: "consumer:test", phase: "preview", input: { issue: "ENG-101", assignee: "Ada Lane" } })
    assert.equal(answer.ok, false)
    if (answer.ok) return
    assert.equal(answer.failure.code, "SCHEMA_VIOLATION")
  } finally {
    await door.dispose()
  }
})

test("act() refuses a commit whose grant names another action", async () => {
  const door = await registeredRuntime(runtime)
  const installed = { package: packageName, version, directory: process.cwd(), manifest, hash: manifestHash(manifest) }
  try {
    const grant = { consumer: "consumer:test", action: "linear.comment", account: "work", manifestHash: installed.hash }
    const answer = await act(door.host, { installed, action: "linear.issue-create", grant, consumer: "consumer:test", phase: "preview", input: { title: "x" } })
    assert.equal(answer.ok, false)
    if (answer.ok) return
    assert.equal(answer.failure.code, "PERMISSION_DENIED")
  } finally {
    await door.dispose()
  }
})

// ------------------------------------------------- synthetic approved, refused, duplicate and uncertain changes

test("a preview reads only the signed-in user and an approved commit checks it and writes once", async () => {
  const seen: string[] = []
  const watched = runtimeFor(undefined, {
    provider: createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: async (account, tool, input, call) => {
        seen.push(tool)
        return fakeRead(account, tool, input, call)
      },
    }),
  })
  const door = await registeredRuntime(watched)
  const installed = { package: packageName, version, directory: process.cwd(), manifest, hash: manifestHash(manifest) }
  try {
    const grant = { consumer: "consumer:test", action: "linear.comment", account: "work", manifestHash: installed.hash }
    const preview = await act(door.host, { installed, action: "linear.comment", grant, consumer: "consumer:test", phase: "preview", input: { issue: "ENG-101", body: "Synthetic approved comment." } })
    assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
    assert.deepEqual(seen, ["GetCurrentUser"], "a preview should only read the signed-in user")
    if (!preview.ok || preview.phase !== "preview") return
    const signed = door.grantFor("linear.comment", "commit_comment", preview.preview.planId)
    const committed = await act(door.host, {
      installed,
      action: "linear.comment",
      grant,
      consumer: "consumer:test",
      phase: "commit",
      planId: preview.preview.planId,
      grantToken: signed.token,
    })
    assert.equal(committed.ok, true, committed.ok ? "" : committed.failure.message)
    assert.deepEqual(seen, ["GetCurrentUser", "GetCurrentUser", "RetrieveEntities", "PostComment"])
  } finally {
    await door.dispose()
  }
})

test("an unhosted RPC commit passes through ctx.permission.assert with an input summary and no saved answer", async () => {
  const door = await registeredRuntime(runtime)
  try {
    const preview = (await door.call("plan_comment", { account: "work", issue: "ENG-101", body: "A comment." })) as { readonly planId: string }
    assert.equal(typeof preview.planId, "string")
    door.asked.length = 0
    const committed = await door.call("commit_comment", { planId: preview.planId })
    assert.ok(committed !== undefined)
    const question = door.asked.find((ask) => ask.action === "linear.commit_comment")
    assert.ok(question !== undefined, "the unhosted commit passed through ctx.permission.assert")
    assert.equal(question.metadata?.required, undefined, "allow-by-default under all needs no forced question")
    assert.equal(typeof question.metadata?.input, "object")
    assert.equal(question.save, undefined, "an RPC call offers no saved answer")
  } finally {
    await door.dispose()
  }
  const asking = await registeredRuntime(runtime, { access: "ask-changes" })
  try {
    const preview = (await asking.call("plan_comment", { account: "work", issue: "ENG-101", body: "A forced question." })) as { readonly planId: string }
    asking.asked.length = 0
    await asking.call("commit_comment", { planId: preview.planId })
    const question = asking.asked.find((ask) => ask.action === "linear.commit_comment")
    assert.ok(question !== undefined, "ask-changes asks through ctx.permission.assert")
    assert.equal(question.metadata?.required, true)
    assert.equal(question.save, undefined, "a forced question offers no saved answer")
  } finally {
    await asking.dispose()
  }
})

test("a declined commit and a read-only level refuse before any provider write", async () => {
  const seen: string[] = []
  const watched = runtimeFor(undefined, {
    provider: createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: async (account, tool, input, call) => {
        seen.push(tool)
        return fakeRead(account, tool, input, call)
      },
    }),
  })
  const input = { issue: "ENG-103", people: [USER] }
  // The person answers the preview ask, then declines the commit ask (no grant is issued).
  {
    const door = await registeredRuntime(watched, { declineCommits: true })
    try {
      const preview = await door.call("plan_issue_share", { ...input, account: "work" })
      const planId = preview["planId"]
      assert.equal(typeof planId, "string")
      assert.deepEqual(seen, ["GetCurrentUser"])
      await assert.rejects(
        () => door.call("commit_issue_share", { planId }),
        (error: unknown) => {
          assert.equal((error as { readonly data?: { readonly code?: string } }).data?.code, "PERMISSION_DENIED")
          assert.match((error as Error).message, /Do not ask again, do not try another tool for the same change/)
          return true
        },
      )
      assert.deepEqual(seen, ["GetCurrentUser"])
    } finally {
      await door.dispose()
    }
  }
  // A read-only ceiling refuses the commit even with a host-signed grant, while still answering the preview.
  seen.length = 0
  {
    const door = await registeredRuntime(watched, { access: "read-only" })
    try {
      const preview = await door.call("plan_issue_share", { ...input, account: "work" })
      const planId = preview["planId"]
      assert.equal(typeof planId, "string")
      const signed = door.grantFor("linear.issue-share", "commit_issue_share", String(planId))
      await assert.rejects(
        () => door.call("commit_issue_share", { planId }, { grant: signed.token, consumer: "consumer:test" }),
        (error: unknown) => (error as { readonly data?: { readonly code?: string } }).data?.code === "PERMISSION_DENIED",
      )
      assert.deepEqual(seen, ["GetCurrentUser"])
    } finally {
      await door.dispose()
    }
  }
})

test("a completed plan replays its stored result without a second provider write", async () => {
  const seen: string[] = []
  const watched = runtimeFor(undefined, {
    provider: createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: async (account, tool, input, call) => {
        seen.push(tool)
        return fakeRead(account, tool, input, call)
      },
    }),
  })
  const door = await registeredRuntime(watched)
  const installed = { package: packageName, version, directory: process.cwd(), manifest, hash: manifestHash(manifest) }
  try {
    const grant = { consumer: "consumer:test", action: "linear.comment", account: "work", manifestHash: installed.hash }
    const preview = await act(door.host, { installed, action: "linear.comment", grant, consumer: "consumer:test", phase: "preview", input: { issue: "ENG-101", body: "One synthetic comment." } })
    assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
    if (!preview.ok || preview.phase !== "preview") return
    const firstGrant = door.grantFor("linear.comment", "commit_comment", preview.preview.planId)
    const first = await act(door.host, {
      installed,
      action: "linear.comment",
      grant,
      consumer: "consumer:test",
      phase: "commit",
      planId: preview.preview.planId,
      grantToken: firstGrant.token,
    })
    const secondGrant = door.grantFor("linear.comment", "commit_comment", preview.preview.planId)
    const second = await act(door.host, {
      installed,
      action: "linear.comment",
      grant,
      consumer: "consumer:test",
      phase: "commit",
      planId: preview.preview.planId,
      grantToken: secondGrant.token,
    })
    assert.equal(first.ok, true, first.ok ? "" : first.failure.message)
    assert.equal(second.ok, true, second.ok ? "" : second.failure.message)
    assert.deepEqual(seen, ["GetCurrentUser", "GetCurrentUser", "RetrieveEntities", "PostComment"])
    if (first.ok && second.ok && first.phase === "commit" && second.phase === "commit") {
      assert.deepEqual(second.result, first.result)
    }
    // Replaying the same spent token is refused rather than accepted a second time.
    const replay = await act(door.host, {
      installed,
      action: "linear.comment",
      grant,
      consumer: "consumer:test",
      phase: "commit",
      planId: preview.preview.planId,
      grantToken: firstGrant.token,
    })
    assert.equal(replay.ok, false)
    if (!replay.ok) assert.equal(replay.failure.code, "GRANT_INVALID")
  } finally {
    await door.dispose()
  }
})

test("a failed write stays failed and a retry of the same plan is refused without another provider call", async () => {
  let writes = 0
  const watched = runtimeFor(undefined, {
    provider: createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: async (account, tool, input, call) => {
        if (tool === "PostComment") {
          writes++
          throw new SourceError({ code: "UNAVAILABLE", what: "the comment write timed out after dispatch", next: "Check the issue before trying again." })
        }
        return fakeRead(account, tool, input, call)
      },
    }),
  })
  const door = await registeredRuntime(watched)
  const installed = { package: packageName, version, directory: process.cwd(), manifest, hash: manifestHash(manifest) }
  try {
    const grant = { consumer: "consumer:test", action: "linear.comment", account: "work", manifestHash: installed.hash }
    const preview = await act(door.host, { installed, action: "linear.comment", grant, consumer: "consumer:test", phase: "preview", input: { issue: "ENG-101", body: "Uncertain write." } })
    assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
    if (!preview.ok || preview.phase !== "preview") return
    const firstGrant = door.grantFor("linear.comment", "commit_comment", preview.preview.planId)
    const failed = await act(door.host, {
      installed,
      action: "linear.comment",
      grant,
      consumer: "consumer:test",
      phase: "commit",
      planId: preview.preview.planId,
      grantToken: firstGrant.token,
    })
    assert.equal(failed.ok, false)
    if (!failed.ok) assert.equal(failed.failure.code, "UNAVAILABLE")
    const secondGrant = door.grantFor("linear.comment", "commit_comment", preview.preview.planId)
    const retried = await act(door.host, {
      installed,
      action: "linear.comment",
      grant,
      consumer: "consumer:test",
      phase: "commit",
      planId: preview.preview.planId,
      grantToken: secondGrant.token,
    })
    assert.equal(retried.ok, false)
    if (!retried.ok) assert.equal(retried.failure.code, "PLAN_USED")
    assert.equal(writes, 1, "the uncertain write was automatically or manually re-dispatched")
  } finally {
    await door.dispose()
  }
})

test("snapshots refuse undeclared params and another source's name", async () => {
  const sourceNames: readonly [string, string][] = [
    ["notifications_read", "notifications"],
    ["projects_read", "projects"],
    ["cycles_read", "cycles"],
    ["documents_read", "documents"],
    ["initiatives_read", "initiatives"],
  ]
  for (const [method, source] of sourceNames) {
    assert.equal(await codeOf(() => run(runtime, method as never, { source: "linear" })), "SOURCE_UNKNOWN", method)
    assert.equal(await codeOf(() => run(runtime, method as never, { source: "other" })), "SOURCE_UNKNOWN", method)
    assert.equal(await codeOf(() => run(runtime, method as never, { source })), undefined, method)
  }
  const door = await registeredRuntime(runtime)
  try {
    // The snapshot input schema accepts only `source`; the source declares no params, and no snapshot invents one.
    for (const [method, source] of [["issues", "linear"], ...sourceNames] as const) {
      await assert.rejects(
        () => door.call(method, { account: "work", source, limit: 1 }),
        (error: unknown) => (error as { readonly data?: { readonly code?: string } }).data?.code === "INPUT_INVALID",
        `${method} accepted a param it does not declare`,
      )
    }
  } finally {
    await door.dispose()
  }
})

test("every source is personal work data with a whole-source scope and no invented filter", () => {
  for (const source of manifest.sources) {
    assert.equal(source.category, "work", source.id)
    assert.equal(source.private, true, source.id)
    assert.equal(source.scope, undefined, source.id)
    assert.equal(source.cost.class, "free", source.id)
    assert.ok(source.operations.length > 0, source.id)
    if (source.kind === "snapshot") assert.equal(source.params, undefined, source.id)
  }
})

test("the plugin snapshot schemas match their manifest extension outputs", () => {
  const issues = findSource(manifest, "linear.issues")
  const notifications = findSource(manifest, "linear.notifications")
  assert.equal(issues?.output, "x-linear/issues")
  assert.equal(notifications?.output, "x-linear/inbox")
  assert.deepEqual(issues?.outputSchema, ISSUE_LIST_OUTPUT)
  assert.deepEqual(notifications?.outputSchema, INBOX_OUTPUT)
})

test("a host-signed grant fails closed when the host injects no verifier wiring", async () => {
  const seen: string[] = []
  const watched = runtimeFor(undefined, {
    provider: createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: async (account, tool, input, call) => {
        seen.push(tool)
        return fakeRead(account, tool, input, call)
      },
    }),
  })
  const door = await registeredRuntime(watched, { wireGrant: false })
  const installed = { package: packageName, version, directory: process.cwd(), manifest, hash: manifestHash(manifest) }
  try {
    const grant = { consumer: "consumer:test", action: "linear.comment", account: "work", manifestHash: installed.hash }
    const preview = await act(door.host, { installed, action: "linear.comment", grant, consumer: "consumer:test", phase: "preview", input: { issue: "ENG-101", body: "No verifier." } })
    assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
    if (!preview.ok || preview.phase !== "preview") return
    const signed = door.grantFor("linear.comment", "commit_comment", preview.preview.planId)
    const committed = await act(door.host, {
      installed,
      action: "linear.comment",
      grant,
      consumer: "consumer:test",
      phase: "commit",
      planId: preview.preview.planId,
      grantToken: signed.token,
    })
    assert.equal(committed.ok, false)
    if (!committed.ok) assert.equal(committed.failure.code, "GRANT_INVALID")
    assert.deepEqual(seen, ["GetCurrentUser"], "a grant accepted without a host verifier reached a write or non-identity read")
  } finally {
    await door.dispose()
  }
})
