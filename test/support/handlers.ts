/**
 * The handlers, driven through their real entry, with a deterministic fake Linear MCP executor and a fixed clock.
 *
 * The fake is the MCP server, not the provider: `createProvider` is the real mapping, so every recorded answer is
 * produced by the same code the plugin runs. Every person, workspace and issue is invented.
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { accountName, accountsOf } from "@we-the-rebel-alliance/plugin-contract/accounts"
import type { Bus } from "@we-the-rebel-alliance/plugin-contract/bus"
import { SourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import type { ActionItem } from "@we-the-rebel-alliance/plugin-contract/manifest"
import type { MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest, packageName, version } from "../../src/manifest.ts"
import { handlersFor, type HandlerRuntime, type PluginServer } from "../../src/handlers/index.ts"
import { createProvider, type ToolCall, type ToolRead } from "../../src/provider/client.ts"

/** The fixed time every recorded answer is stamped with. */
export const NOW = Date.parse("2026-11-25T09:00:00.000Z")

/** The options the fixture and the T1 host use: two aliases. */
export const OPTIONS = { accounts: { work: {}, personal: {} } } as const

/** One invented workspace, its signed-in user, its issues and its notifications. */
interface FakeAccount {
  readonly workspace: Record<string, unknown>
  readonly user: Record<string, unknown>
  readonly issues: readonly Record<string, unknown>[]
  readonly notifications: readonly Record<string, unknown>[]
  readonly projects: readonly Record<string, unknown>[]
  readonly cycles: readonly Record<string, unknown>[]
  readonly documents: readonly Record<string, unknown>[]
  readonly initiatives: readonly Record<string, unknown>[]
  readonly teams: readonly Record<string, unknown>[]
}

/** An invented credential for the screening test, built from parts so no committed line is itself a credential. */
const FAKE_KEY = ["sk", "live", "abcdefghijklmnopqrstuvwx"].join("_")

const WORK: FakeAccount = {
  workspace: { id: "ws-acme", urlKey: "acme", name: "Acme" },
  user: {
    id: "U-ACME-ADA",
    name: "Ada Lane",
    displayName: "ada.lane",
    email: "ada@example.test",
    url: "https://linear.app/acme/profiles/ada.lane",
    organization: { id: "ws-acme", name: "Acme", slug: "acme", url: "https://linear.app/acme" },
  },
  issues: [
    {
      id: "00000000-0000-4000-8000-000000000101",
      identifier: "ENG-101",
      team: { id: "team-eng", key: "ENG", name: "Engineering" },
      title: "Queue migration",
      description: "The queue migration is on for Thursday.",
      url: "https://linear.app/acme/issue/ENG-101/queue-migration",
      updatedAt: "2026-11-24T10:00:00.000Z",
      status: "In Progress",
      statusType: "started",
      priority: "High",
      labels: [{ id: "label-infra", name: "infra" }],
      assignee: { id: "U-ACME-ADA", name: "Ada Lane" },
      creator: { id: "U-ACME-KAI", name: "Kai Mensah" },
    },
    {
      id: "00000000-0000-4000-8000-000000000102",
      identifier: "ENG-102",
      team: { id: "team-eng", key: "ENG", name: "Engineering" },
      title: "Rehearsal notes",
      description: "Rehearsal passed; watch the lag after the switch.",
      url: "https://linear.app/acme/issue/ENG-102/rehearsal-notes",
      updatedAt: "2026-11-23T09:30:00.000Z",
      status: "Done",
      statusType: "completed",
      priority: "Low",
      labels: [{ id: "label-release", name: "release" }],
      assignee: { id: "U-ACME-ADA", name: "Ada Lane" },
      creator: { id: "U-ACME-KAI", name: "Kai Mensah" },
    },
    {
      id: "00000000-0000-4000-8000-000000000103",
      identifier: "ENG-103",
      team: { id: "team-eng", key: "ENG", name: "Engineering" },
      title: "Handover",
      description: "No open incidents.",
      url: "https://linear.app/acme/issue/ENG-103/handover",
      updatedAt: "2026-11-22T08:00:00.000Z",
      status: "Backlog",
      statusType: "backlog",
      priority: "Medium",
      labels: [],
      assignee: { id: "U-ACME-ADA", name: "Ada Lane" },
      creator: { id: "U-ACME-ADA", name: "Ada Lane" },
    },
    {
      id: "00000000-0000-4000-8000-000000000104",
      identifier: "ENG-104",
      team: { id: "team-eng", key: "ENG", name: "Engineering" },
      title: "A pasted key",
      description: `The debug output held ${FAKE_KEY} and should never be listed.`,
      url: "https://linear.app/acme/issue/ENG-104/a-pasted-key",
      updatedAt: "2026-11-21T07:00:00.000Z",
      status: "Todo",
      statusType: "unstarted",
      priority: "Urgent",
      labels: [],
      assignee: { id: "U-ACME-ADA", name: "Ada Lane" },
      creator: { id: "U-ACME-ADA", name: "Ada Lane" },
    },
  ],
  notifications: [
    {
      id: "n-work-1",
      type: "issueMention",
      category: "mentions",
      createdAt: "2026-11-24T11:00:00.000Z",
      title: "ENG-101: Queue migration",
      subtitle: "Kai Mensah mentioned you",
      isUnread: true,
      isPriority: false,
      url: "https://linear.app/acme/issue/ENG-101/queue-migration",
      inboxUrl: "https://linear.app/acme/issue/ENG-101/notification/n-work-1",
      subject: { id: "00000000-0000-4000-8000-000000000101", type: "Issue", identifier: "ENG-101", title: "Queue migration", team: { id: "team-eng", key: "ENG", name: "Engineering" } },
    },
    {
      id: "n-work-2",
      type: "issueAssigned",
      category: "assignments",
      createdAt: "2026-11-23T12:00:00.000Z",
      title: "ENG-103: Handover",
      subtitle: "Kai Mensah assigned you",
      isUnread: true,
      isPriority: true,
      url: "https://linear.app/acme/issue/ENG-103/handover",
      inboxUrl: "https://linear.app/acme/issue/ENG-103/notification/n-work-2",
      subject: { id: "00000000-0000-4000-8000-000000000103", type: "Issue", identifier: "ENG-103", title: "Handover", team: { id: "team-eng", key: "ENG", name: "Engineering" } },
    },
  ],
  projects: [
    {
      id: "a1000000-0000-4000-8000-0000000000a1",
      identifier: "P-APO-1",
      name: "Apollo",
      status: { id: "status-started", name: "In Progress" },
      progressRatio: 0.62,
      lead: { id: "U-ACME-ADA", name: "Ada Lane" },
      targetDate: "2027-01-15",
      updatedAt: "2026-11-24T12:00:00.000Z",
      url: "https://linear.app/acme/project/apollo",
    },
    {
      id: "a1000000-0000-4000-8000-0000000000a2",
      identifier: "P-BOR-2",
      name: "Borealis",
      status: { id: "status-planned", name: "Planned" },
      progressRatio: 0,
      lead: { id: "U-ACME-KAI", name: "Kai Mensah" },
      targetDate: null,
      updatedAt: "2026-11-20T09:00:00.000Z",
      url: "https://linear.app/acme/project/borealis",
    },
  ],
  cycles: [
    {
      id: "c1000000-0000-4000-8000-0000000000c4",
      name: "Cycle 4",
      number: 4,
      team: { id: "team-eng", name: "Engineering" },
      startsAt: "2026-11-17T00:00:00.000Z",
      endsAt: "2026-12-01T00:00:00.000Z",
      // A live `Cycle.statistics.progress` is a string, not a number.
      statistics: { issueCount: 10, progress: "0.4" },
    },
    {
      id: "c1000000-0000-4000-8000-0000000000c3",
      name: "Cycle 3",
      number: 3,
      team: { id: "team-eng", name: "Engineering" },
      startsAt: "2026-11-03T00:00:00.000Z",
      endsAt: "2026-11-17T00:00:00.000Z",
      statistics: { issueCount: 8, progress: "100%" },
    },
  ],
  documents: [
    {
      id: "d1000000-0000-4000-8000-0000000000d1",
      title: "Handover notes",
      project: { id: "a1000000-0000-4000-8000-0000000000a1", name: "Apollo" },
      owner: { id: "U-ACME-ADA", name: "Ada Lane" },
      creator: { id: "U-ACME-KAI", name: "Kai Mensah" },
      updatedAt: "2026-11-24T13:00:00.000Z",
      url: "https://linear.app/acme/document/handover-notes",
    },
    {
      id: "d1000000-0000-4000-8000-0000000000d2",
      title: "Queue runbook",
      project: { id: "a1000000-0000-4000-8000-0000000000a2", name: "Borealis" },
      owner: { id: "U-ACME-KAI", name: "Kai Mensah" },
      creator: { id: "U-ACME-KAI", name: "Kai Mensah" },
      updatedAt: "2026-11-19T08:00:00.000Z",
      url: "https://linear.app/acme/document/queue-runbook",
    },
  ],
  initiatives: [
    {
      id: "i1000000-0000-4000-8000-0000000000a1",
      name: "Platform reliability",
      status: "Active",
      owner: { id: "U-ACME-ADA", name: "Ada Lane" },
      leadTeam: { id: "team-eng", key: "ENG", name: "Engineering" },
      targetDate: "2027-03-31",
      updatedAt: "2026-11-24T14:00:00.000Z",
      url: "https://linear.app/acme/initiative/platform-reliability",
    },
    {
      id: "i1000000-0000-4000-8000-0000000000a2",
      name: "Customer onboarding",
      status: { id: "status-planned", name: "Planned" },
      owner: { id: "U-ACME-KAI", name: "Kai Mensah" },
      leadTeam: { id: "team-eng", key: "ENG", name: "Engineering" },
      targetDate: null,
      updatedAt: "2026-11-18T10:00:00.000Z",
      url: "https://linear.app/acme/initiative/customer-onboarding",
    },
  ],
  teams: [{ id: "00000000-0000-4000-8000-0000000000e1", key: "ENG", name: "Engineering" }],
}

const PERSONAL: FakeAccount = {
  workspace: { id: "ws-studio", urlKey: "studio", name: "Studio" },
  user: {
    id: "U-HOME-ADA",
    name: "Ada Lane",
    displayName: "ada",
    email: "ada@personal.example",
    url: "https://linear.app/studio/profiles/ada",
    organization: { id: "ws-studio", name: "Studio", slug: "studio", url: "https://linear.app/studio" },
  },
  issues: [
    {
      id: "00000000-0000-4000-8000-000000000201",
      identifier: "STUDIO-1",
      team: { id: "team-studio", key: "STUDIO", name: "Studio" },
      title: "Weekend plans",
      description: "Are we still walking on Saturday?",
      url: "https://linear.app/studio/issue/STUDIO-1/weekend-plans",
      updatedAt: "2026-11-23T18:00:00.000Z",
      status: "Todo",
      statusType: "unstarted",
      priority: "No priority",
      labels: [],
      assignee: { id: "U-HOME-ADA", name: "Ada Lane" },
      creator: { id: "U-HOME-ADA", name: "Ada Lane" },
    },
  ],
  notifications: [
    {
      id: "n-studio-1",
      type: "issueComment",
      category: "commentsAndReplies",
      createdAt: "2026-11-23T19:00:00.000Z",
      title: "STUDIO-1: Weekend plans",
      subtitle: "Rowan Vale commented",
      isUnread: true,
      isPriority: false,
      url: "https://linear.app/studio/issue/STUDIO-1/weekend-plans",
      inboxUrl: "https://linear.app/studio/issue/STUDIO-1/notification/n-studio-1",
      subject: { id: "00000000-0000-4000-8000-000000000201", type: "Issue", identifier: "STUDIO-1", title: "Weekend plans", team: { id: "team-studio", key: "STUDIO", name: "Studio" } },
    },
  ],
  projects: [
    {
      id: "a1000000-0000-4000-8000-0000000000b1",
      identifier: "P-STU-1",
      name: "Studio warm-up",
      status: { id: "status-started", name: "In Progress" },
      progressRatio: 0.25,
      lead: { id: "U-HOME-ADA", name: "Ada Lane" },
      targetDate: null,
      updatedAt: "2026-11-22T10:00:00.000Z",
      url: "https://linear.app/studio/project/studio-warm-up",
    },
  ],
  cycles: [],
  documents: [
    {
      id: "d1000000-0000-4000-8000-0000000000e1",
      title: "Weekend list",
      project: null,
      owner: { id: "U-HOME-ADA", name: "Ada Lane" },
      updatedAt: "2026-11-23T19:00:00.000Z",
      url: "https://linear.app/studio/document/weekend-list",
    },
  ],
  initiatives: [],
  teams: [{ id: "00000000-0000-4000-8000-0000000000e2", key: "STUDIO", name: "Studio" }],
}

const ACCOUNTS: Readonly<Record<string, FakeAccount>> = { work: WORK, personal: PERSONAL }

const textField = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined)

/**
 * One page of a live list answer, as Linear's tools answer it: the rows under the tool's own key, and `page.hasMore`
 * with `page.offset` and `page.count` for the next `skip`.
 */
function livePage(items: readonly Record<string, unknown>[], input: Readonly<Record<string, unknown>>, max: number): { items: readonly Record<string, unknown>[]; page: Record<string, unknown> } {
  const limit = Math.min(typeof input["limit"] === "number" ? input["limit"] : 25, max)
  const offset = typeof input["skip"] === "number" ? input["skip"] : 0
  const rows = items.slice(offset, offset + limit)
  return { items: rows, page: { offset, count: rows.length, hasMore: offset + rows.length < items.length } }
}

/** The live answer for one page: totalCount, page, and the rows under the tool's own key. */
function listed(key: string, items: readonly Record<string, unknown>[], input: Readonly<Record<string, unknown>>, max: number): Record<string, unknown> {
  const { items: rows, page } = livePage(items, input, max)
  return { totalCount: items.length, page, [key]: rows }
}

/** The live `{ entityName, entities }` answer the fake's `RetrieveEntities` gives. */
const found = (entities: readonly Record<string, unknown>[]): Record<string, unknown> => ({ entities: entities.map((entity) => ({ entityName: entity["type"], ...entity })) })

/**
 * The fake Linear MCP executor: it answers the live PascalCase tools the provider calls, in the shapes Linear's own
 * server answers, and refuses an alias it does not hold the way a server would. Every identifier is invented.
 */
export const fakeRead: ToolRead = async (account, tool, input) => {
  const held = ACCOUNTS[account]
  if (held === undefined) throw new SourceError({ code: "ACCOUNT_UNKNOWN", what: `${account} is not an account of linear`, next: "Use one of the aliases in the plugin's accounts option." })
  if (tool === "GetCurrentUser") return { user: held.user }
  if (tool === "ListIssues") {
    const rawFilter = typeof input["filter"] === "object" && input["filter"] !== null ? (input["filter"] as Record<string, Record<string, unknown>>) : {}
    const updatedFilter = rawFilter["updatedAt"]
    const afterValue = updatedFilter === undefined ? undefined : (updatedFilter["$after"] as string | undefined)
    // A live `DateBlockFilter` takes a calendar date or a signed duration; the fake reads the calendar date.
    const floor = afterValue === undefined ? 0 : Date.parse(afterValue.length === 10 ? `${afterValue}T00:00:00.000Z` : afterValue)
    const userId = textField(held.user["id"])
    const assigneeIs = rawFilter["assignee"]?.["$is"]
    const creatorIs = rawFilter["creator"]?.["$is"]
    const asc = input["orderDirection"] === "ASC"
    const issues = [...held.issues]
      .filter((issue) => {
        if (Date.parse(String(issue["updatedAt"])) <= floor) return false
        if (assigneeIs === "current" && (issue["assignee"] as Record<string, unknown> | undefined)?.["id"] !== userId) return false
        if (creatorIs === "current" && (issue["creator"] as Record<string, unknown> | undefined)?.["id"] !== userId) return false
        return true
      })
      .sort((left, right) => {
        const diff = Date.parse(String(left["updatedAt"])) - Date.parse(String(right["updatedAt"]))
        if (diff !== 0) return asc ? diff : -diff
        const lk = String(left["identifier"] ?? "")
        const rk = String(right["identifier"] ?? "")
        return asc ? (lk < rk ? -1 : lk > rk ? 1 : 0) : lk > rk ? -1 : lk < rk ? 1 : 0
      })
    return listed("issues", issues, input, 50)
  }
  if (tool === "ListInboxNotifications") {
    const notifications = [...held.notifications].sort((left, right) => Date.parse(String(right["createdAt"])) - Date.parse(String(left["createdAt"])))
    return listed("notifications", notifications, input, 50)
  }
  if (tool === "ListProjects") {
    const projects = [...held.projects].sort((left, right) => Date.parse(String(right["updatedAt"])) - Date.parse(String(left["updatedAt"])))
    return listed("projects", projects, input, 50)
  }
  if (tool === "ListCycles") {
    const cycles = [...held.cycles].sort((left, right) => Date.parse(String(right["startsAt"])) - Date.parse(String(left["startsAt"])))
    return listed("cycles", cycles, input, 50)
  }
  if (tool === "ListDocuments") {
    const documents = [...held.documents].sort((left, right) => Date.parse(String(right["updatedAt"])) - Date.parse(String(left["updatedAt"])))
    return listed("documents", documents, input, 50)
  }
  if (tool === "ListInitiativesInView") {
    const initiatives = [...held.initiatives].sort((left, right) => Date.parse(String(right["updatedAt"])) - Date.parse(String(left["updatedAt"])))
    return listed("initiatives", initiatives, input, 50)
  }
  if (tool === "RetrieveEntities") {
    const asked = Array.isArray(input["entities"]) ? (input["entities"] as readonly Record<string, unknown>[]) : []
    const answered: Record<string, unknown>[] = []
    for (const entity of asked) {
      const type = textField(entity["type"])
      const id = textField(entity["id"])
      if (type === "Issue") {
        // A live retrieve takes an identifier such as ENG-101, and answers the issue's UUID.
        const issue = held.issues.find((entry) => entry["identifier"] === id || entry["id"] === id)
        if (issue !== undefined) answered.push({ type, id: issue["id"], identifier: issue["identifier"] })
      } else if (type === "Project") {
        // A live retrieve takes an identifier such as P-APO-1 or the project's UUID, and answers the UUID.
        const project = held.projects.find((entry) => entry["id"] === id || entry["identifier"] === id)
        if (project !== undefined) answered.push({ type, id: project["id"], identifier: project["identifier"] })
      } else if (type === "Team") {
        // A live retrieve takes a team key such as ENG or the team's UUID, and answers the UUID.
        const team = held.teams.find((entry) => entry["id"] === id || entry["key"] === id || entry["name"] === id)
        if (team !== undefined) answered.push({ type, id: team["id"], identifier: team["key"] })
      }
    }
    return found(answered)
  }
  if (tool === "PostComment") {
    const target = typeof input["target"] === "object" && input["target"] !== null ? (input["target"] as Record<string, unknown>) : {}
    const id = textField(target["id"]) ?? "00000000-0000-0000-0000-000000000101"
    return { id: "11111111-1111-4111-8111-111111111111", issueId: id, url: `https://linear.app/acme/issue/${held.issues.find((issue) => issue["id"] === id)?.["identifier"] ?? id}/comment/1` }
  }
  if (tool === "CreateIssue") {
    return { id: "22222222-2222-4222-8222-222222222222", identifier: "ENG-110", url: "https://linear.app/acme/issue/ENG-110" }
  }
  if (tool === "UpdateIssue") {
    const issue = typeof input["issue"] === "object" && input["issue"] !== null ? (input["issue"] as Record<string, unknown>) : {}
    const id = textField(issue["id"]) ?? "00000000-0000-0000-0000-000000000101"
    const identifier = held.issues.find((entry) => entry["id"] === id)?.["identifier"] ?? "ENG-101"
    return { id, identifier, url: `https://linear.app/acme/issue/${identifier}` }
  }
  if (tool === "CreateProjectUpdate") {
    const projectId = textField(input["projectId"]) ?? "a1000000-0000-4000-8000-0000000000a1"
    const identifier = held.projects.find((entry) => entry["id"] === projectId)?.["identifier"] ?? "P-APO-1"
    return { id: "33333333-3333-4333-8333-333333333333", url: `https://linear.app/acme/project/${identifier}/update/1` }
  }
  if (tool === "CreateDocument") {
    return { id: "44444444-4444-4444-8444-444444444444", url: "https://linear.app/acme/document/handover-notes" }
  }
  if (tool === "UpdateInboxNotification") {
    const notification = typeof input["notification"] === "object" && input["notification"] !== null ? (input["notification"] as Record<string, unknown>) : {}
    return { id: textField(notification["id"]) ?? "n-work-1" }
  }
  if (tool === "CreateProject") {
    const name = textField(input["name"]) ?? "New project"
    return { id: "55555555-5555-4555-8555-555555555555", identifier: "P-NEW-1", name, url: "https://linear.app/acme/project/new-project" }
  }
  if (tool === "UpdateProject") {
    const project = typeof input["project"] === "object" && input["project"] !== null ? (input["project"] as Record<string, unknown>) : {}
    const id = textField(project["id"]) ?? "a1000000-0000-4000-8000-0000000000a1"
    const identifier = held.projects.find((entry) => entry["id"] === id)?.["identifier"] ?? "P-APO-1"
    return { id, identifier, url: `https://linear.app/acme/project/${identifier}` }
  }
  if (tool === "CreateProjectMilestone") {
    const project = typeof input["project"] === "object" && input["project"] !== null ? (input["project"] as Record<string, unknown>) : {}
    const projectId = textField(project["id"]) ?? "a1000000-0000-4000-8000-0000000000a1"
    const identifier = held.projects.find((entry) => entry["id"] === projectId)?.["identifier"] ?? "P-APO-1"
    return {
      projectMilestone: { id: "66666666-6666-4666-8666-666666666666", name: textField(input["name"]) ?? "Milestone" },
      url: `https://linear.app/acme/project/${identifier}/milestone/1`,
    }
  }
  if (tool === "CreateIssueLabel") {
    return { issueLabel: { id: "77777777-7777-4777-8777-777777777777", name: textField(input["name"]) ?? "Label" }, url: "https://linear.app/acme/settings/labels" }
  }
  if (tool === "SetReminder") return { success: true }
  if (tool === "DeleteIssue") return { success: true }
  throw new SourceError({ code: "UNAVAILABLE", what: `the fake has no ${tool} tool`, next: "Use one of the live tools the provider calls." })
}

let defaultTestStateDir: string | undefined

function isolatedStateDir(): string {
  if (defaultTestStateDir === undefined) {
    defaultTestStateDir = mkdtempSync(join(tmpdir(), "linear-test-state-"))
    const dir = defaultTestStateDir
    process.once("exit", () => rmSync(dir, { recursive: true, force: true }))
  }
  return defaultTestStateDir
}

/** A runtime with the real manifest, the real provider and a fake MCP executor. */
export function runtimeFor(options: Readonly<Record<string, unknown>> = OPTIONS, overrides: Partial<HandlerRuntime> = {}): HandlerRuntime {
  const plan = accountsOf(manifest, options)
  if (!plan.ok) throw new Error(plan.problems.join("; "))
  const servers: readonly PluginServer[] = plan.value.accounts.map((account) => ({ name: accountName(manifest.plugin.name, account.alias), status: { status: "connected" } }))
  const stateOverride = overrides.owners === undefined && overrides.stateDir === undefined ? { stateDir: isolatedStateDir() } : {}
  return {
    manifest,
    plugin: manifest.plugin.name,
    version,
    hostVersion: "2.6.7",
    accounts: plan.value.accounts,
    accountName: (alias) => accountName(manifest.plugin.name, alias),
    provider: createProvider({ plugin: manifest.plugin.name, package: packageName, read: fakeRead }),
    clock: () => NOW,
    servers: async () => servers,
    problems: () => [],
    ...stateOverride,
    ...overrides,
  }
}

/** What one call emitted on the bus. */
export interface Emitted {
  readonly event: string
  readonly data: Readonly<Record<string, unknown>>
}

/** A bus that records what a handler emits and accepts every event. */
export function recordingBus(): Bus & { readonly emitted: Emitted[] } {
  const emitted: Emitted[] = []
  return {
    name: manifest.plugin.name,
    emitted,
    async emit(event, data) {
      emitted.push({ event, data: data as Readonly<Record<string, unknown>> })
      return { ok: true }
    },
  }
}

/** The call context a handler sees, as `register` builds it. */
export function callFor(account: string, options: { readonly bus?: Bus; readonly unguarded?: readonly string[]; readonly plan?: unknown } = {}): MethodCall {
  return {
    sessionID: "ses_test",
    agent: "build",
    messageID: "msg_test",
    id: "call_test",
    signal: new AbortController().signal,
    progress: async () => undefined,
    account,
    traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
    bus: options.bus ?? recordingBus(),
    unguardedAgents: async () => ({ ok: true, agents: options.unguarded ?? [] }),
    door: "tool",
    ...(options.plan === undefined ? {} : { plan: options.plan }),
  }
}

/** Every handler the table holds, by name, so a test or the recorder names one without a hand-kept union. */
export type MethodName = keyof ReturnType<typeof handlersFor>

/** Run one handler with an account and the input `register` would pass. */
export async function run(
  runtime: HandlerRuntime,
  method: MethodName,
  input: Readonly<Record<string, unknown>>,
  account = "work",
  call = callFor(account),
): Promise<unknown> {
  const handler = handlersFor(runtime)[method]
  if (handler === undefined) throw new Error(`the handler table has no ${method}`)
  return handler.run(input, call)
}

/** One action's recorded preview and commit, in the fixture's shape. */
export interface ActionRecording {
  readonly id: string
  readonly preview: { readonly answer: unknown }
  readonly commit: { readonly answer: unknown }
}

/** Plan and commit one action as a person would, so the fixture records both answers. */
export async function recordAction(runtime: HandlerRuntime, action: ActionItem, input: Readonly<Record<string, unknown>>, account = "work"): Promise<ActionRecording> {
  const handlers = handlersFor(runtime)
  const previewHandler = handlers[action.preview]
  const commitHandler = handlers[action.commit]
  if (previewHandler === undefined || commitHandler === undefined) throw new Error(`no plan or commit handler for ${action.id}`)
  const preview = (await previewHandler.run(input, callFor(account))) as Record<string, unknown>
  const commit = await commitHandler.run({}, { ...callFor(account), plan: preview })
  return {
    id: action.id,
    preview: {
      answer: {
        output: preview["output"],
        ...(preview["reaches"] === undefined ? {} : { reaches: preview["reaches"] }),
        ...(preview["changes"] === undefined ? {} : { changes: preview["changes"] }),
        ...(preview["cost"] === undefined ? {} : { cost: preview["cost"] }),
        trust: preview["trust"],
      },
    },
    commit: { answer: commit },
  }
}

/** The `ToolCall` a provider receives, from a handler's call. */
export const toolCall = (account: string): ToolCall => callFor(account)
