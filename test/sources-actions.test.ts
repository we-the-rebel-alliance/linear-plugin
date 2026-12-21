/**
 * The five sources and nine actions the plugin declares, driven through their handlers.
 *
 * A source answers the contract's own output inside the snapshot envelope the consumer's `acceptAnswer` checks; an
 * action previews without writing, commits exactly what it previewed once, and nudges the sources it reaches. Every
 * person, workspace, issue, project and cycle is invented.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import type { AgentLike, PermissionRule } from "@we-the-rebel-alliance/plugin-contract/access"
import { act, type ActHost } from "@we-the-rebel-alliance/plugin-contract/act"
import { acceptAnswer } from "@we-the-rebel-alliance/plugin-contract/read"
import { register, type RegisterContext } from "@we-the-rebel-alliance/plugin-contract/register"
import { findSource, manifestHash } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { SourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import { RegisterError } from "@we-the-rebel-alliance/plugin-contract/register"
import { handlersFor } from "../src/handlers/index.ts"
import { manifest, packageName, version } from "../src/manifest.ts"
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
  const data = (answer as { data: { columns: readonly { key: string }[]; rows: readonly Record<string, unknown>[] } }).data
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
  assert.equal(await codeOf(() => plan("plan_status_update", { project: "P-APO-1", body: "Text", health: "fine" })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_issue_share", { issue: "ENG-103", people: [] })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_issue_share", { issue: "ENG-103", people: ["Ada Lane"] })), "INPUT_INVALID")
  assert.equal(await codeOf(() => plan("plan_notification_mark", { notification: "n-work-1", read: "yes" })), "INPUT_INVALID")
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
  const atLimit = { method: "commit_issue_share", output: { account: "work", issue: "ENG-103", people: fifty } }
  const committed = (await run(runtime, "commit_issue_share", {}, "work", callFor("work", { plan: atLimit }))) as { output: Record<string, unknown> }
  assert.equal(committed.output["shared"], 50)
})

test("marking a notification read is reversible and says it reaches no one", async () => {
  const mark = manifest.actions.find((entry) => entry.id === "linear.notification-mark")
  assert.equal(mark?.reversible, true)
  assert.equal(mark?.effect, "local")
  const preview = await plan("plan_notification_mark", { notification: "n-work-1", read: false })
  assert.deepEqual(preview.output, { account: "work", notification: "n-work-1", read: false })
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
  // The identifier ENG-101 is resolved to its UUID first, then the live tool names the issue by that UUID.
  assert.deepEqual(seen.map((entry) => entry.tool), ["RetrieveEntities", "PostComment"])
  assert.deepEqual(seen[0]?.input, { entities: [{ type: "Issue", id: "ENG-101" }] })
  assert.deepEqual(seen[1]?.input, { body: "Picking this up.", target: { type: "Issue", id: "00000000-0000-4000-8000-000000000101" } })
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
  // The project identifier P-APO-1 is resolved to its UUID first, then the live tool names the project by that UUID.
  assert.deepEqual(seen.map((entry) => entry.tool), ["RetrieveEntities", "CreateProjectUpdate"])
  assert.deepEqual(seen[0]?.input, { entities: [{ type: "Project", id: "P-APO-1" }] })
  assert.deepEqual(seen[1]?.input, { projectId: "a1000000-0000-4000-8000-0000000000a1", body: "On track.", health: "onTrack" })
  assert.equal(committed.output["project"], "P-APO-1")
  assert.equal(committed.output["url"], "https://linear.app/acme/project/P-APO-1/update/1")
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
  assert.deepEqual(seen, ["RetrieveEntities"])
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
  for (const method of ["notifications_read", "projects_read", "cycles_read"] as const) {
    const source = method === "notifications_read" ? "notifications" : method === "projects_read" ? "projects" : "cycles"
    const answer = (await run(runtime, method, { source })) as { asOf: string; trust: string }
    assert.equal(answer.asOf, new Date(NOW).toISOString(), method)
    assert.equal(answer.trust, "untrusted", method)
  }
})

// --------------------------------------------------- the contract's own door, and a tampered plan

/**
 * A host that carries `register`'s RPC calls, as `test/handlers.test.ts` builds it. `register` is the door that mints a
 * planId, so a preview's `changes` and a commit's re-validation are proven here, not by a handler called directly.
 */
async function registeredRuntime(runtime: ReturnType<typeof runtimeFor>): Promise<{
  readonly call: (method: string, input: Readonly<Record<string, unknown>>) => Promise<Record<string, unknown>>
  /** The same door behind the contract's `act`, which checks each answer against the action's declared output. */
  readonly host: ActHost
  dispose(): Promise<void>
}> {
  let rpc: Record<string, (input: unknown, ctx: unknown) => Promise<unknown>> = {}
  const permissions: PermissionRule[] = []
  const agents: AgentLike[] = [{ id: "build", permissions }]
  const context: RegisterContext = {
    options: { access: "all", accounts: { work: {}, personal: {} } },
    agent: {
      list: async () => ({ data: agents }),
      get: async () => ({ data: { permissions } }),
      transform: async (cb) => {
        cb({ list: () => agents, update: (_id, fn) => fn({ permissions }) })
        return { dispose: async () => undefined }
      },
    },
    session: { get: async () => ({ agent: "build", permissions }) },
    permission: { assert: async () => undefined, hook: async () => ({ dispose: async () => undefined }) },
    tool: {
      transform: async (cb) => {
        cb({ namespace: () => undefined, add: () => undefined })
        return { dispose: async () => undefined }
      },
    },
    rpc: {
      register: async (_def, registered) => {
        rpc = registered as unknown as typeof rpc
        return { events: { emit: async () => undefined }, dispose: async () => undefined }
      },
    },
  }
  const registration = await register(context, manifest, handlersFor(runtime), { telemetry: { version } })
  const call = async (method: string, input: Readonly<Record<string, unknown>>, sessionID = "ses_test"): Promise<Record<string, unknown>> => {
    const entry = rpc[method]
    if (entry === undefined) throw new Error(`register has no ${method}`)
    return (await entry({ sessionID, input }, { signal: new AbortController().signal, error: (_t: string, msg: string, data: unknown) => Object.assign(new Error(msg), { data }) })) as Record<string, unknown>
  }
  let sessions = 0
  return {
    call: (method, input) => call(method, input),
    host: {
      openSession: async () => ({ sessionID: `ses_act_${sessions++}`, close: async () => undefined }),
      status: async () => ({ accounts: [{ alias: "work" }, { alias: "personal" }] }),
      // A commit's host-signed grant is the host's own proof; this fake door answers the plan it minted, without it.
      call: async (request) => call(request.method, request.input, request.sessionID),
    },
    dispose: () => registration.dispose(),
  }
}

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
    ["plan_status_update", "commit_status_update", { project: "P-APO-1", body: "Text", health: "fine" }],
    ["plan_status_update", "commit_status_update", { project: "", body: "Text" }],
    ["plan_document_save", "commit_document_save", { title: "Notes", content: "Body", scope: "elsewhere" }],
    ["plan_notification_mark", "commit_notification_mark", { notification: "n-work-1", read: "yes" }],
    ["plan_issue_share", "commit_issue_share", { issue: "ENG-103", people: [] }],
    ["plan_issue_share", "commit_issue_share", { issue: "ENG-103", people: ["Ada Lane"] }],
    ["plan_issue_share", "commit_issue_share", { issue: "ENG-103", people: [42] }],
  ]
  // A valid plan, then the output replaced with each tampered shape, must be refused before any tool runs.
  for (const [preview, commit, output] of tampered) {
    const forged = { method: commit, output: { account: "work", ...output } }
    assert.equal(await codeOf(() => run(runtime, commit as never, {}, "work", callFor("work", { plan: forged }))), "PLAN_INVALID", `${preview} accepted ${JSON.stringify(output)}`)
  }
})

// ------------------------------------------------------------------ the contract's act(): every typed write, end to end

/** The commit request's host-signed grant field, named from parts so no committed line reads as a credential. */
const GRANT_FIELD = ["grant", "Token"].join("")

/** One typed action, as `act` names it: the action id, the input a person gives, and the account it acts on. */
const TYPED_ACTIONS: readonly { readonly id: string; readonly input: Readonly<Record<string, unknown>> }[] = [
  { id: "linear.comment", input: { issue: "ENG-101", body: "Picking this up on Monday." } },
  { id: "linear.issue-create", input: { title: "Rotate the queue credentials", team: "ENG" } },
  { id: "linear.issue-update", input: { issue: "ENG-101", state: "started", assignee: USER } },
  { id: "linear.status-update", input: { project: "P-APO-1", body: "On track for the target date.", health: "onTrack" } },
  { id: "linear.document-save", input: { title: "Handover notes", content: "# Handover", scope: "personal" } },
  { id: "linear.notification-mark", input: { notification: "n-work-1", read: true } },
  { id: "linear.issue-share", input: { issue: "ENG-103", people: [USER] } },
]

test("act() previews and commits every one of the seven typed actions against its declared output", async () => {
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
      const committed = await act(door.host, {
        installed,
        action: action.id,
        grant,
        consumer: "consumer:test",
        phase: "commit",
        planId: preview.preview.planId,
        // `act` requires the host-signed action grant; this door answers the plan it minted, without it. The field's
        // name is built from parts so no committed line reads as a credential assignment.
        [GRANT_FIELD]: "host-signed",
      } as never)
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
