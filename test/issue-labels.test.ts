/**
 * Label edits on `linear.issue-update`, driven through the real handlers and registered action door over a stateful
 * synthetic Linear MCP executor. The executor keeps labels by id, scopes team labels to their team, records each
 * write and can lose a response after applying the write. Every workspace, person, issue and label is invented.
 */
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { act } from "@we-the-rebel-alliance/plugin-contract/act"
import { SourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import { canonicalJson, manifestHash } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { manifest, packageName, version } from "../src/manifest.ts"
import { createProvider, type ToolRead } from "../src/provider/client.ts"
import { callFor, fakeRead, recordingBus, run, runtimeFor } from "./support/handlers.ts"
import { registeredRuntime } from "./support/registered-door.ts"

const INSTALLED = { package: packageName, version, directory: process.cwd(), manifest, hash: manifestHash(manifest) }

interface LabelFixture {
  readonly source: { readonly endpoint: string; readonly tool: string; readonly inspection: string }
  readonly exactSubset: {
    readonly properties: {
      readonly labels: {
        readonly type: string
        readonly minItems: number
        readonly items: {
          readonly properties: {
            readonly type: { readonly enum: readonly string[] }
            readonly ids: {
              readonly type: string
              readonly minItems: number
              readonly items: { readonly type: string; readonly format: string; readonly pattern: string }
            }
          }
        }
      }
    }
  }
}

const LABEL_FIXTURE = JSON.parse(readFileSync(new URL("./fixtures/linear-update-issue-labels.json", import.meta.url), "utf8")) as LabelFixture

const WORK_ISSUE_ID = "00000000-0000-4000-8000-000000000101"
const PERSONAL_ISSUE_ID = "00000000-0000-4000-8000-000000000201"

const ALPHA = "10000000-0000-4000-8000-0000000000a1"
const BETA = "10000000-0000-4000-8000-0000000000b2"
const GAMMA = "10000000-0000-4000-8000-0000000000c3"
const OTHER_TEAM = "10000000-0000-4000-8000-0000000000d4"
const CONCURRENT = "10000000-0000-4000-8000-0000000000e5"
const PERSONAL_LABEL = "10000000-0000-4000-8000-0000000000f6"

interface Label {
  readonly id: string
  readonly name: string
  readonly teamId: string | null
}

interface Issue {
  readonly id: string
  readonly identifier: string
  readonly teamId: string
  readonly teamKey: string
  title: string
  description: string
  readonly url: string
  updatedAt: string
  status: string
  statusType: string
  priority: string
  labels: string[]
  assigneeId: string
  creatorId: string
}

interface AccountFixture {
  readonly user: Readonly<Record<string, unknown>>
  readonly issues: Issue[]
  readonly labels: readonly Label[]
}

interface ObservedCall {
  readonly account: string
  readonly tool: string
  readonly input: Readonly<Record<string, unknown>>
}

interface Mutation {
  readonly account: string
  readonly issueId: string
  readonly identifier: string
  readonly addLabels: readonly string[]
  readonly removeLabels: readonly string[]
  readonly before: readonly string[]
  readonly after: readonly string[]
  readonly input: Readonly<Record<string, unknown>>
}

const WORK_USER = {
  id: "U-ACME-ADA",
  name: "Ada Lane",
  displayName: "ada.lane",
  email: "ada@example.test",
  url: "https://linear.app/acme/profiles/ada.lane",
  organization: { id: "ws-acme", name: "Acme", slug: "acme", url: "https://linear.app/acme" },
}
const PERSONAL_USER = {
  id: "U-HOME-ADA",
  name: "Ada Lane",
  displayName: "ada",
  email: "ada@personal.example",
  url: "https://linear.app/studio/profiles/ada",
  organization: { id: "ws-studio", name: "Studio", slug: "studio", url: "https://linear.app/studio" },
}

/** A fresh synthetic workspace per test, with one issue carrying ALPHA and BETA and same-name labels across teams. */
function makeState() {
  const accounts: Record<string, AccountFixture> = {
    work: {
      user: WORK_USER,
      issues: [
        {
          id: WORK_ISSUE_ID,
          identifier: "ENG-101",
          teamId: "team-eng",
          teamKey: "ENG",
          title: "Queue migration",
          description: "The queue migration is on for Thursday.",
          url: "https://linear.app/acme/issue/ENG-101/queue-migration",
          updatedAt: "2026-11-24T10:00:00.000Z",
          status: "In Progress",
          statusType: "started",
          priority: "High",
          labels: [ALPHA, BETA],
          assigneeId: "U-ACME-ADA",
          creatorId: "U-ACME-ADA",
        },
      ],
      labels: [
        { id: ALPHA, name: "alpha", teamId: null },
        { id: BETA, name: "beta", teamId: "team-eng" },
        { id: GAMMA, name: "triage", teamId: "team-eng" },
        { id: OTHER_TEAM, name: "triage", teamId: "team-ops" },
        { id: CONCURRENT, name: "concurrent", teamId: "team-eng" },
      ],
    },
    personal: {
      user: PERSONAL_USER,
      issues: [
        {
          id: PERSONAL_ISSUE_ID,
          identifier: "STUDIO-1",
          teamId: "team-studio",
          teamKey: "STUDIO",
          title: "Weekend plans",
          description: "Are we still walking on Saturday?",
          url: "https://linear.app/studio/issue/STUDIO-1/weekend-plans",
          updatedAt: "2026-11-23T18:00:00.000Z",
          status: "Todo",
          statusType: "unstarted",
          priority: "No priority",
          labels: [],
          assigneeId: "U-HOME-ADA",
          creatorId: "U-HOME-ADA",
        },
      ],
      labels: [{ id: PERSONAL_LABEL, name: "triage", teamId: "team-studio" }],
    },
  }
  const calls: ObservedCall[] = []
  const mutations: Mutation[] = []
  let sequence = 0
  let failAfterNextWrite = false

  const held = (account: string): AccountFixture => {
    const value = accounts[account]
    if (value === undefined) throw new SourceError({ code: "ACCOUNT_UNKNOWN", what: `${account} is not an account of linear`, next: "Use one of the aliases in the plugin's accounts option." })
    return value
  }
  const issueOf = (account: string, id: string): Issue => {
    const issue = held(account).issues.find((entry) => entry.id === id || entry.identifier === id)
    if (issue === undefined) throw new SourceError({ code: "INPUT_INVALID", what: `${id} does not name one issue`, next: "Use an issue identifier or UUID the account holds." })
    return issue
  }
  const labelsOf = (account: string, id: string): readonly string[] => [...issueOf(account, id).labels]
  const liveIssue = (account: string, issue: Issue): Record<string, unknown> => ({
    id: issue.id,
    identifier: issue.identifier,
    title: issue.title,
    description: issue.description,
    url: issue.url,
    updatedAt: issue.updatedAt,
    status: issue.status,
    statusType: issue.statusType,
    priority: issue.priority,
    labels: issue.labels.map((id) => {
      const label = held(account).labels.find((entry) => entry.id === id)
      return { id, name: label?.name ?? id, team: label?.teamId === null || label?.teamId === undefined ? null : { id: label.teamId } }
    }),
    assignee: { id: issue.assigneeId, name: issue.assigneeId === "U-ACME-ADA" ? "Ada Lane" : "Person" },
    creator: { id: issue.creatorId, name: issue.creatorId === "U-ACME-ADA" ? "Ada Lane" : "Person" },
    team: { id: issue.teamId, key: issue.teamKey, name: issue.teamKey },
  })
  const bump = (issue: Issue): void => {
    sequence += 1
    issue.updatedAt = new Date(Date.parse("2026-11-25T08:00:00.000Z") + sequence * 60_000).toISOString()
  }
  const addDirect = (account: string, id: string, labelId: string): void => {
    const issue = issueOf(account, id)
    if (!issue.labels.includes(labelId)) issue.labels.push(labelId)
    bump(issue)
  }
  const updateIssue = (account: string, input: Readonly<Record<string, unknown>>): Record<string, unknown> => {
    const holder = held(account)
    const ref = typeof input["issue"] === "object" && input["issue"] !== null ? (input["issue"] as Record<string, unknown>) : {}
    const id = typeof ref["id"] === "string" ? ref["id"] : ""
    const issue = issueOf(account, id)
    const before = [...issue.labels]
    const adds: string[] = []
    const removes: string[] = []
    const delta = input["labels"]
    if (delta !== undefined) {
      if (!Array.isArray(delta) || delta.length === 0) throw new SourceError({ code: "INPUT_INVALID", what: "labels must be a non-empty list of operations", next: "Pass add or remove operations with label UUIDs." })
      for (const entry of delta) {
        const operation = typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : {}
        const type = operation["type"]
        if ((type !== "add" && type !== "remove") || !Array.isArray(operation["ids"])) {
          throw new SourceError({ code: "INPUT_INVALID", what: "a labels operation needs type add or remove and ids", next: "Use the label UUIDs the issue or team holds." })
        }
        for (const raw of operation["ids"]) {
          if (typeof raw !== "string") throw new SourceError({ code: "INPUT_INVALID", what: "a label id is not a string", next: "Use label UUIDs from ListIssueLabels." })
          const label = holder.labels.find((item) => item.id === raw)
          if (label === undefined) throw new SourceError({ code: "INPUT_INVALID", what: `${raw} does not name one label`, next: "Read labels with ListIssueLabels." })
          if (label.teamId !== null && label.teamId !== issue.teamId) {
            throw new SourceError({ code: "INPUT_INVALID", what: `${label.name} belongs to another team`, next: "Use a label from the issue's team or a workspace label." })
          }
          if (type === "add") adds.push(raw)
          else removes.push(raw)
        }
      }
    }
    const next = [...issue.labels]
    for (const raw of removes) {
      const index = next.indexOf(raw)
      if (index !== -1) next.splice(index, 1)
    }
    for (const raw of adds) if (!next.includes(raw)) next.push(raw)
    if (typeof input["title"] === "string") issue.title = input["title"]
    const state = typeof input["state"] === "object" && input["state"] !== null ? (input["state"] as Record<string, unknown>) : undefined
    if (typeof state?.["type"] === "string") issue.statusType = state["type"]
    const assignee = typeof input["assignee"] === "object" && input["assignee"] !== null ? (input["assignee"] as Record<string, unknown>) : undefined
    if (typeof assignee?.["id"] === "string") issue.assigneeId = assignee["id"]
    issue.labels = next
    bump(issue)
    mutations.push({
      account,
      issueId: issue.id,
      identifier: issue.identifier,
      addLabels: adds,
      removeLabels: removes,
      before,
      after: [...issue.labels],
      input: structuredClone(input),
    })
    if (failAfterNextWrite) {
      failAfterNextWrite = false
      throw new SourceError({ code: "UNAVAILABLE", what: "the label update timed out after dispatch", next: "Read the issue before planning another change." })
    }
    return { id: issue.id, identifier: issue.identifier, url: issue.url }
  }
  const listIssues = (account: string, input: Readonly<Record<string, unknown>>): Record<string, unknown> => {
    const holder = held(account)
    const filter = typeof input["filter"] === "object" && input["filter"] !== null ? (input["filter"] as Record<string, Record<string, unknown>>) : {}
    const after = typeof filter["updatedAt"]?.["$after"] === "string" ? String(filter["updatedAt"]?.["$after"]) : undefined
    const floor = after === undefined ? 0 : Date.parse(after.length === 10 ? `${after}T00:00:00.000Z` : after)
    const asc = input["orderDirection"] === "ASC"
    const rows = [...holder.issues]
      .filter((issue) => {
        if (Date.parse(issue.updatedAt) <= floor) return false
        if (filter["assignee"]?.["$is"] === "current" && issue.assigneeId !== WORK_USER.id && issue.assigneeId !== PERSONAL_USER.id) return false
        if (filter["creator"]?.["$is"] === "current" && issue.creatorId !== WORK_USER.id && issue.creatorId !== PERSONAL_USER.id) return false
        return true
      })
      .sort((left, right) => {
        const diff = Date.parse(left.updatedAt) - Date.parse(right.updatedAt)
        if (diff !== 0) return asc ? diff : -diff
        return asc ? left.identifier.localeCompare(right.identifier) : right.identifier.localeCompare(left.identifier)
      })
      .map((issue) => liveIssue(account, issue))
    const limit = Math.min(typeof input["limit"] === "number" ? input["limit"] : 25, 50)
    const offset = typeof input["skip"] === "number" ? input["skip"] : 0
    const pageRows = rows.slice(offset, offset + limit)
    return { totalCount: rows.length, page: { offset, count: pageRows.length, hasMore: offset + pageRows.length < rows.length }, issues: pageRows }
  }
  const read: ToolRead = async (account, tool, input, call) => {
    calls.push({ account, tool, input: structuredClone(input) })
    if (tool === "GetCurrentUser") return { user: held(account).user }
    if (tool === "ListIssues") return listIssues(account, input)
    if (tool === "ListInboxNotifications") return { totalCount: 0, page: { offset: 0, count: 0, hasMore: false }, notifications: [] }
    if (tool === "RetrieveEntities") {
      const asked = Array.isArray(input["entities"]) ? (input["entities"] as readonly Record<string, unknown>[]) : []
      const answered: Record<string, unknown>[] = []
      for (const entity of asked) {
        const type = typeof entity["type"] === "string" ? entity["type"] : ""
        const id = typeof entity["id"] === "string" ? entity["id"] : ""
        if (type === "Issue") {
          const issue = held(account).issues.find((entry) => entry.id === id || entry.identifier === id)
          if (issue !== undefined) answered.push({ type, entityName: type, id: issue.id, identifier: issue.identifier })
        }
      }
      return { entities: answered }
    }
    if (tool === "UpdateIssue") return updateIssue(account, input)
    return fakeRead(account, tool, input, call)
  }
  return {
    accounts,
    calls,
    mutations,
    read,
    labels: (account: string, id: string) => labelsOf(account, id),
    addDirect,
    setFailAfterNextWrite: (value: boolean) => {
      failAfterNextWrite = value
    },
    runtime: () => runtimeFor(undefined, { provider: createProvider({ plugin: manifest.plugin.name, package: packageName, read }) }),
    issueEvent: async (account: string, identifier: string): Promise<Readonly<Record<string, unknown>>> => {
      const answer = (await read(account, "ListIssues", { filter: { assignee: { $is: "current" }, updatedAt: { $after: "2026-11-01" } }, orderDirection: "ASC", limit: 50 }, callFor(account))) as {
        readonly issues: readonly Record<string, unknown>[]
      }
      const row = answer.issues.find((issue) => issue["identifier"] === identifier)
      assert.ok(row !== undefined, `the readback has no ${identifier}`)
      const issue = row as Record<string, unknown>
      const labels = Array.isArray(issue["labels"]) ? (issue["labels"] as readonly Record<string, unknown>[]) : []
      return { updatedAt: issue["updatedAt"], labels: labels.map((label) => label["id"]).sort() }
    },
  }
}

interface ActionGrant {
  readonly consumer: string
  readonly action: string
  readonly account: string
  readonly manifestHash: string
}

/** Sign one action grant and commit a preview through the synthetic host door. */
async function previewLabelChange(door: Awaited<ReturnType<typeof registeredRuntime>>, input: Readonly<Record<string, unknown>>) {
  const grant: ActionGrant = { consumer: "consumer:test", action: "linear.issue-update", account: "work", manifestHash: INSTALLED.hash }
  const preview = await act(door.host, { installed: INSTALLED, action: "linear.issue-update", grant, consumer: "consumer:test", phase: "preview", input })
  assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
  if (!preview.ok || preview.phase !== "preview") throw new Error("the preview did not answer a plan")
  const signed = door.grantFor("linear.issue-update", "commit_issue_update", preview.preview.planId)
  const committed = await act(door.host, {
    installed: INSTALLED,
    action: "linear.issue-update",
    grant,
    consumer: "consumer:test",
    phase: "commit",
    planId: preview.preview.planId,
    grantToken: signed.token,
  })
  return { grant, preview, signed, committed }
}

test("a label preview and a declined commit write nothing; an approved plan adds one label and keeps both originals", async () => {
  const state = makeState()
  const runtime = state.runtime()
  const door = await registeredRuntime(runtime, { declineCommits: true })
  try {
    const bus = recordingBus()
    const preview = (await run(runtime, "plan_issue_update", { issue: "ENG-101", addLabels: [GAMMA] }, "work", callFor("work", { bus }))) as {
      readonly planId?: string
      readonly output: Record<string, unknown>
      readonly changes: readonly string[]
    }
    assert.deepEqual(preview.output["addLabels"], [GAMMA])
    assert.deepEqual(bus.emitted, [])
    assert.equal(state.mutations.length, 0)
    assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA, BETA])

    const plan = await door.call("plan_issue_update", { account: "work", issue: "ENG-101", addLabels: [GAMMA] })
    assert.ok(typeof plan["planId"] === "string")
    assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA, BETA])
    const changedBefore = door.emitted.filter((entry) => entry.event === "changed").length
    await assert.rejects(
      () => door.call("commit_issue_update", { planId: plan["planId"] }),
      (error: unknown) => (error as { readonly data?: { readonly code?: string } }).data?.code === "PERMISSION_DENIED",
    )
    assert.equal(state.mutations.length, 0, "the declined commit wrote to the provider")
    assert.equal(door.emitted.filter((entry) => entry.event === "changed").length, changedBefore, "the declined commit emitted a change")
    assert.equal(door.emitted.filter((entry) => entry.event === "changed").length, 0)
    assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA, BETA])
  } finally {
    await door.dispose()
  }

  const approved = await registeredRuntime(runtime)
  try {
    const { preview, committed } = await previewLabelChange(approved, { issue: "ENG-101", addLabels: [GAMMA] })
    assert.equal(committed.ok, true, committed.ok ? "" : committed.failure.message)
    const planned = preview.preview.output as Readonly<Record<string, unknown>>
    assert.deepEqual(planned["addLabels"], [GAMMA])
    assert.equal(planned["issue"], "ENG-101")
    assert.equal(state.mutations.length, 1)
    assert.deepEqual(state.mutations[0]?.before, [ALPHA, BETA])
    assert.deepEqual(state.mutations[0]?.after, [ALPHA, BETA, GAMMA])
    assert.deepEqual(state.mutations[0]?.addLabels, [GAMMA])
    assert.deepEqual(state.mutations[0]?.removeLabels, [])
    assert.deepEqual(state.mutations[0]?.input, { issue: { id: WORK_ISSUE_ID }, labels: [{ type: "add", ids: [GAMMA] }] })
    assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA, BETA, GAMMA])
    assert.deepEqual(await state.issueEvent("work", "ENG-101"), { updatedAt: "2026-11-25T08:01:00.000Z", labels: [ALPHA, BETA, GAMMA].sort() })
    assert.deepEqual(
      approved.emitted.filter((entry) => entry.event === "changed").map((entry) => entry.data["capability"]),
      ["linear.activity", "linear.issues"],
    )
  } finally {
    await approved.dispose()
  }
})

test("the pinned connected UpdateIssue label subset matches the emitted call", async () => {
  assert.equal(
    `sha256:${createHash("sha256").update(canonicalJson(LABEL_FIXTURE)).digest("hex")}`,
    "sha256:34556486b33782a5c13f127a344cb4bbe9f7432d7a39a333b9794a4e0e492c92",
  )
  assert.equal(LABEL_FIXTURE.source.endpoint, "https://mcp.linear.app/mcp")
  assert.equal(LABEL_FIXTURE.source.tool, "UpdateIssue")
  assert.equal(LABEL_FIXTURE.source.inspection, "connected tool metadata only, no provider operation")
  const schema = LABEL_FIXTURE.exactSubset.properties.labels
  assert.equal(schema.type, "array")
  assert.equal(schema.minItems, 1)
  assert.equal(schema.items.properties.type.enum.join(","), "add,remove")
  assert.equal(schema.items.properties.ids.type, "array")
  assert.equal(schema.items.properties.ids.minItems, 1)
  assert.equal(schema.items.properties.ids.items.type, "string")
  assert.equal(schema.items.properties.ids.items.format, "uuid")

  const state = makeState()
  const runtime = state.runtime()
  const preview = (await run(runtime, "plan_issue_update", { issue: "ENG-101", addLabels: [GAMMA], removeLabels: [BETA] }, "work")) as Record<string, unknown>
  await run(runtime, "commit_issue_update", {}, "work", callFor("work", { plan: preview }))
  const write = state.calls.find((entry) => entry.tool === "UpdateIssue")
  assert.ok(write !== undefined)
  assert.deepEqual(write.input, {
    issue: { id: WORK_ISSUE_ID },
    labels: [
      { type: "add", ids: [GAMMA] },
      { type: "remove", ids: [BETA] },
    ],
  })
  const labels = write.input["labels"]
  assert.ok(Array.isArray(labels) && labels.length >= schema.minItems)
  for (const operation of labels) {
    const item = operation as Record<string, unknown>
    assert.deepEqual(Object.keys(item).sort(), ["ids", "type"])
    assert.ok(schema.items.properties.type.enum.includes(String(item["type"])))
    const ids = item["ids"]
    assert.ok(Array.isArray(ids) && ids.length >= schema.items.properties.ids.minItems)
    for (const id of ids) assert.match(String(id), new RegExp(schema.items.properties.ids.items.pattern))
  }
})

test("label UUIDs normalize before duplicate and add/remove conflict checks", async () => {
  const state = makeState()
  const runtime = state.runtime()
  const inputInvalid = (error: unknown) => error instanceof SourceError && error.code === "INPUT_INVALID"
  await assert.rejects(() => run(runtime, "plan_issue_update", { issue: "ENG-101", addLabels: [GAMMA.toUpperCase(), GAMMA] }, "work"), inputInvalid)
  await assert.rejects(() => run(runtime, "plan_issue_update", { issue: "ENG-101", addLabels: [GAMMA.toUpperCase()], removeLabels: [GAMMA] }, "work"), inputInvalid)
  assert.equal(state.mutations.length, 0)

  const preview = (await run(runtime, "plan_issue_update", { issue: "ENG-101", addLabels: [GAMMA.toUpperCase()] }, "work")) as {
    readonly output: Record<string, unknown>
    readonly changes: readonly string[]
  }
  assert.deepEqual(preview.output["addLabels"], [GAMMA])
  assert.ok(preview.changes.some((line) => line.includes(GAMMA)))
  await run(runtime, "commit_issue_update", {}, "work", callFor("work", { plan: preview }))
  const write = state.calls.find((entry) => entry.tool === "UpdateIssue")
  assert.ok(write !== undefined)
  assert.deepEqual(write.input, { issue: { id: WORK_ISSUE_ID }, labels: [{ type: "add", ids: [GAMMA] }] })
  assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA, BETA, GAMMA])
})

test("a 512-character title keeps a complete label removal in the preview and the ask-changes question", async () => {
  const state = makeState()
  const runtime = state.runtime()
  const title = "T".repeat(512)
  const preview = (await run(runtime, "plan_issue_update", { issue: "ENG-101", title, removeLabels: [BETA] }, "work")) as {
    readonly output: Record<string, unknown>
    readonly changes: readonly string[]
  }
  assert.deepEqual(preview.output["removeLabels"], [BETA])
  const removal = preview.changes.find((line) => line.startsWith("Remove labels"))
  assert.equal(removal, `Remove labels ${BETA} from the issue ENG-101.`)
  assert.ok(removal !== undefined && removal.length <= 500 && !removal.endsWith("..."))
  assert.equal(preview.changes.filter((line) => line === removal).length, 1)

  const asking = await registeredRuntime(runtime, { access: "ask-changes" })
  try {
    const plan = await asking.call("plan_issue_update", { account: "work", issue: "ENG-101", title, removeLabels: [ALPHA] })
    asking.asked.length = 0
    await asking.call("commit_issue_update", { planId: plan["planId"] })
    const question = asking.asked.find((ask) => ask.action === "linear.commit_issue_update")
    assert.ok(question !== undefined, "ask-changes did not ask for the label commit")
    const summary = JSON.stringify(question.metadata?.input)
    assert.ok(summary.includes(`Remove labels ${ALPHA} from the issue ENG-101.`), `the permission question hid the label removal: ${summary}`)
    assert.equal(state.mutations.length, 1)
    assert.deepEqual(state.labels("work", "ENG-101"), [BETA])
  } finally {
    await asking.dispose()
  }
})

test("a complete label delta fits one review sentence and a long label list is refused before writing", async () => {
  const state = makeState()
  const runtime = state.runtime()
  const many = Array.from({ length: 13 }, (_value, index) => `b0000000-0000-4000-8000-${String(index).padStart(12, "0")}`)
  const inputInvalid = (error: unknown) => error instanceof SourceError && error.code === "INPUT_INVALID"
  await assert.rejects(() => run(runtime, "plan_issue_update", { issue: "ENG-101", addLabels: many }, "work"), inputInvalid)
  await assert.rejects(() => run(runtime, "plan_issue_update", { issue: "ENG-101", removeLabels: many }, "work"), inputInvalid)
  assert.equal(state.mutations.length, 0)

  const twelve = many.slice(0, 12)
  const preview = (await run(runtime, "plan_issue_update", { issue: "ENG-101", addLabels: twelve, removeLabels: [BETA] }, "work")) as {
    readonly changes: readonly string[]
  }
  const addition = preview.changes.find((line) => line.startsWith("Add labels"))
  const removal = preview.changes.find((line) => line.startsWith("Remove labels"))
  assert.ok(addition !== undefined)
  assert.ok(addition.length <= 500 && addition.includes(twelve[11] as string) && !addition.endsWith("..."))
  assert.ok(removal !== undefined)
  assert.ok(removal.includes(BETA) && !removal.endsWith("..."))
})

test("an explicit label removal commits once and replays the same answer after a host restart", async () => {
  const state = makeState()
  const runtime = state.runtime()
  const directory = mkdtempSync(join(tmpdir(), "linear-label-restart-"))
  let planId = ""
  let firstResult: unknown
  try {
    const first = await registeredRuntime(runtime, { directory })
    try {
      const { preview, committed } = await previewLabelChange(first, { issue: "ENG-101", removeLabels: [BETA] })
      planId = preview.preview.planId
      assert.equal(committed.ok, true, committed.ok ? "" : committed.failure.message)
      if (committed.ok && committed.phase === "commit") firstResult = committed.result
      assert.equal(state.mutations.length, 1)
      assert.deepEqual(state.mutations[0]?.removeLabels, [BETA])
      assert.deepEqual(state.mutations[0]?.addLabels, [])
      assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA])
    } finally {
      await first.dispose()
    }

    const restarted = await registeredRuntime(runtime, { directory })
    try {
      const grant = { consumer: "consumer:test", action: "linear.issue-update", account: "work", manifestHash: INSTALLED.hash }
      const signed = restarted.grantFor("linear.issue-update", "commit_issue_update", planId)
      const replay = await act(restarted.host, {
        installed: INSTALLED,
        action: "linear.issue-update",
        grant,
        consumer: "consumer:test",
        phase: "commit",
        planId,
        grantToken: signed.token,
      })
      assert.equal(replay.ok, true, replay.ok ? "" : replay.failure.message)
      if (replay.ok && replay.phase === "commit") assert.deepEqual(replay.result, firstResult)
      assert.equal(state.mutations.length, 1, "the completed removal wrote a second time")
      assert.equal(state.calls.filter((entry) => entry.tool === "UpdateIssue").length, 1)
      assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA])
    } finally {
      await restarted.dispose()
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("a lost response after a label update records one change, refuses retry across restart and reads back stable", async () => {
  const state = makeState()
  const runtime = state.runtime()
  const directory = mkdtempSync(join(tmpdir(), "linear-label-lost-"))
  state.setFailAfterNextWrite(true)
  let planId = ""
  let grant: ActionGrant | undefined
  try {
    const first = await registeredRuntime(runtime, { directory })
    try {
      const result = await previewLabelChange(first, { issue: "ENG-101", addLabels: [GAMMA] })
      grant = result.grant
      planId = result.preview.preview.planId
      assert.equal(result.committed.ok, false)
      if (!result.committed.ok) assert.equal(result.committed.failure.code, "UNAVAILABLE")
      assert.equal(state.mutations.length, 1, "the accepted provider write was not recorded once")
      assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA, BETA, GAMMA])

      // Independent readback through ListIssues stays stable and shows the one accepted change.
      const firstRead = await state.issueEvent("work", "ENG-101")
      const secondRead = await state.issueEvent("work", "ENG-101")
      assert.deepEqual(firstRead, { updatedAt: "2026-11-25T08:01:00.000Z", labels: [ALPHA, BETA, GAMMA].sort() })
      assert.deepEqual(secondRead, firstRead)

      const retry = await act(first.host, {
        installed: INSTALLED,
        action: "linear.issue-update",
        grant: result.grant,
        consumer: "consumer:test",
        phase: "commit",
        planId,
        grantToken: first.grantFor("linear.issue-update", "commit_issue_update", planId).token,
      })
      assert.equal(retry.ok, false)
      if (!retry.ok) assert.equal(retry.failure.code, "PLAN_USED")
      assert.equal(state.mutations.length, 1, "the uncertain update was retried in the same host")
    } finally {
      await first.dispose()
    }

    const restarted = await registeredRuntime(runtime, { directory })
    try {
      assert.ok(grant !== undefined)
      const retry = await act(restarted.host, {
        installed: INSTALLED,
        action: "linear.issue-update",
        grant,
        consumer: "consumer:test",
        phase: "commit",
        planId,
        grantToken: restarted.grantFor("linear.issue-update", "commit_issue_update", planId).token,
      })
      assert.equal(retry.ok, false)
      if (!retry.ok) assert.equal(retry.failure.code, "PLAN_USED")
      assert.equal(state.mutations.length, 1, "the uncertain update was retried after a host restart")
      assert.equal(state.calls.filter((entry) => entry.tool === "UpdateIssue").length, 1)
      assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA, BETA, GAMMA])
    } finally {
      await restarted.dispose()
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("a concurrent unrelated label addition between preview and commit is preserved", async () => {
  const state = makeState()
  const runtime = state.runtime()
  const door = await registeredRuntime(runtime)
  try {
    const grant = { consumer: "consumer:test", action: "linear.issue-update", account: "work", manifestHash: INSTALLED.hash }
    const preview = await act(door.host, {
      installed: INSTALLED,
      action: "linear.issue-update",
      grant,
      consumer: "consumer:test",
      phase: "preview",
      input: { issue: "ENG-101", addLabels: [GAMMA] },
    })
    assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
    if (!preview.ok || preview.phase !== "preview") return
    state.addDirect("work", "ENG-101", CONCURRENT)
    assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA, BETA, CONCURRENT])
    const signed = door.grantFor("linear.issue-update", "commit_issue_update", preview.preview.planId)
    const committed = await act(door.host, {
      installed: INSTALLED,
      action: "linear.issue-update",
      grant,
      consumer: "consumer:test",
      phase: "commit",
      planId: preview.preview.planId,
      grantToken: signed.token,
    })
    assert.equal(committed.ok, true, committed.ok ? "" : committed.failure.message)
    assert.equal(state.mutations.length, 1)
    assert.deepEqual(state.mutations[0]?.after, [ALPHA, BETA, CONCURRENT, GAMMA])
    assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA, BETA, CONCURRENT, GAMMA])
  } finally {
    await door.dispose()
  }
})

test("label UUIDs separate same-name labels across teams, refuse another team's label and stay in their account", async () => {
  const state = makeState()
  const runtime = state.runtime()
  const door = await registeredRuntime(runtime)
  try {
    const added = await previewLabelChange(door, { issue: "ENG-101", addLabels: [GAMMA] })
    assert.equal(added.committed.ok, true, added.committed.ok ? "" : added.committed.failure.message)
    assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA, BETA, GAMMA])
    assert.equal(state.labels("work", "ENG-101").includes(OTHER_TEAM), false)

    const refused = await previewLabelChange(door, { issue: "ENG-101", addLabels: [OTHER_TEAM] })
    assert.equal(refused.committed.ok, false)
    if (!refused.committed.ok) assert.equal(refused.committed.failure.code, "INPUT_INVALID")
    assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA, BETA, GAMMA], "a label from another team changed the issue")
    assert.equal(state.mutations.length, 1)

    // A plan for work cannot commit under personal, and the personal issue keeps its own labels.
    const preview = (await run(runtime, "plan_issue_update", { issue: "ENG-101", removeLabels: [GAMMA] }, "work")) as Record<string, unknown>
    await assert.rejects(
      () => run(runtime, "commit_issue_update", {}, "personal", callFor("personal", { plan: preview })),
      (error: unknown) => (error as { readonly refusal?: { readonly code?: string } }).refusal?.code === "PLAN_INVALID",
    )
    assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA, BETA, GAMMA])
    assert.deepEqual(state.labels("personal", "STUDIO-1"), [])
  } finally {
    await door.dispose()
  }
})

test("a label update appears in the next events_list page from a saved cursor and emits two change nudges", async () => {
  const state = makeState()
  const runtime = state.runtime()
  const first = (await run(runtime, "events_list", { source: "linear", since: "2026-11-01T00:00:00.000Z" }, "work")) as {
    readonly cursor?: string
    readonly events: readonly Record<string, unknown>[]
  }
  assert.ok(typeof first.cursor === "string")
  assert.equal(first.events.length, 1)

  const preview = await run(runtime, "plan_issue_update", { issue: "ENG-101", addLabels: [GAMMA] }, "work")
  const bus = recordingBus()
  await run(runtime, "commit_issue_update", {}, "work", callFor("work", { bus, plan: preview }))
  assert.deepEqual(
    bus.emitted.map((entry) => [entry.event, entry.data["capability"]]),
    [
      ["changed", "linear.activity"],
      ["changed", "linear.issues"],
    ],
  )

  const next = (await run(runtime, "events_list", { source: "linear", cursor: first.cursor }, "work")) as {
    readonly cursor?: string
    readonly events: readonly Record<string, unknown>[]
  }
  assert.ok(next.events.length >= 1, "the saved cursor did not recover the label update")
  const changed = next.events.find((event) => event["external_id"] === "ENG-101@2026-11-25T08:01:00.000Z")
  assert.ok(changed !== undefined, `the next page held ${next.events.map((event) => String(event["external_id"])).join(", ")}`)
  assert.ok(Array.isArray(changed["labels"]) && (changed["labels"] as readonly string[]).includes("triage"))
  assert.ok(typeof next.cursor === "string")
})

test("read-only refuses a label commit and ask-changes asks before any provider write", async () => {
  const state = makeState()
  const runtime = state.runtime()
  const readOnly = await registeredRuntime(runtime, { access: "read-only" })
  try {
    const plan = await readOnly.call("plan_issue_update", { account: "work", issue: "ENG-101", addLabels: [GAMMA] })
    const signed = readOnly.grantFor("linear.issue-update", "commit_issue_update", String(plan["planId"]))
    await assert.rejects(
      () => readOnly.call("commit_issue_update", { planId: plan["planId"] }, { grant: signed.token, consumer: "consumer:test" }),
      (error: unknown) => (error as { readonly data?: { readonly code?: string } }).data?.code === "PERMISSION_DENIED",
    )
    assert.equal(state.mutations.length, 0)
  } finally {
    await readOnly.dispose()
  }

  const asking = await registeredRuntime(runtime, { access: "ask-changes" })
  try {
    const plan = await asking.call("plan_issue_update", { account: "work", issue: "ENG-101", addLabels: [GAMMA] })
    asking.asked.length = 0
    await asking.call("commit_issue_update", { planId: plan["planId"] })
    const question = asking.asked.find((ask) => ask.action === "linear.commit_issue_update")
    assert.ok(question !== undefined, "ask-changes did not ask for the label commit")
    assert.equal(question.metadata?.required, true)
    assert.equal(state.mutations.length, 1)
    assert.deepEqual(state.labels("work", "ENG-101"), [ALPHA, BETA, GAMMA])
  } finally {
    await asking.dispose()
  }
})
