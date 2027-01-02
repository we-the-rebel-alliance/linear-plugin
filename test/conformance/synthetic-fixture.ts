/**
 * The programmatic synthetic provider fixture for the Linear plugin conformance checks.
 *
 * `createFixture(factory)` builds one independent specification, passes it exactly once as the sole argument to the
 * supplied public factory, and returns the matching trusted fixture. The fixture declares two isolated accounts, exact
 * positive inputs for every read, plan and local account method, expected provider effects and before/after state for
 * all fourteen actions and all 104 mutating raw MCP tools, and a controlled MCP backend that validates the server,
 * account, tool and arguments before changing state or recording an effect.
 */
import { readFileSync } from "node:fs"
import {
  syntheticProviderFixture,
  type SyntheticAsk,
  type SyntheticAskDecision,
  type SyntheticFetchRequest,
  type SyntheticFetchResponse,
  type SyntheticMcpCall,
  type SyntheticProviderContext,
  type SyntheticProviderFixture,
  type SyntheticProviderFixtureSpec,
} from "@we-the-rebel-alliance/plugin-contract/conformance"

type JsonRecord = Record<string, unknown>

interface McpStatusValue {
  readonly status: "connected" | "pending" | "disabled" | "failed" | "needs_auth"
  readonly error?: string
}

interface LocalAccountRecord {
  readonly alias: string
  readonly profile?: Readonly<JsonRecord>
  readonly label?: string
  readonly ownerId?: string
}

interface LocalAccountChanges {
  readonly staticRegistrations: readonly {
    readonly alias: string
    readonly server: string
    readonly registration: unknown
  }[]
  readonly add: {
    readonly alias: string
    readonly server: string
    readonly record: LocalAccountRecord
    readonly registration: unknown
  }
  readonly remove: { readonly alias: string; readonly server: string }
  readonly accountsList: {
    readonly input: Readonly<JsonRecord>
    readonly path: readonly string[]
    readonly aliasField: string
    readonly serverField: string
    readonly expected: {
      readonly static: unknown
      readonly added: unknown
      readonly removed: unknown
      readonly addLoss: unknown
      readonly removeLoss: unknown
    }
  }
}

interface FixtureSpec extends SyntheticProviderFixtureSpec {
  readonly options?: Readonly<JsonRecord>
  readonly mcpStatus?: Readonly<Record<string, McpStatusValue>>
  readonly localAccountChanges?: LocalAccountChanges
}

type Fixture = SyntheticProviderFixture & {
  readonly options?: Readonly<JsonRecord>
  readonly mcpStatus?: Readonly<Record<string, McpStatusValue>>
  readonly localAccountChanges?: LocalAccountChanges
}

type FixtureFactory = (spec: FixtureSpec) => Fixture

interface MethodEntry {
  readonly class?: string
  readonly effect?: string
  readonly operations?: readonly string[]
}

interface PackageCapabilities {
  readonly capabilities?: {
    readonly plugin?: { readonly name?: unknown }
    readonly methods?: Readonly<Record<string, MethodEntry>>
  }
}

const packageFile = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as PackageCapabilities
const rawPluginName = packageFile.capabilities?.plugin?.name
if (typeof rawPluginName !== "string" || rawPluginName.trim() === "") throw new Error("the package manifest names no plugin")
const pluginName: string = rawPluginName
const methodTable = packageFile.capabilities?.methods ?? {}

const MCP_TOOL_CATEGORIES = new Map<string, string>()
for (const [method, entry] of Object.entries(methodTable)) {
  if (!method.startsWith("mcp:")) continue
  const name = method.slice("mcp:".length)
  const category = typeof entry.class === "string" && entry.class !== "" ? entry.class : "read"
  MCP_TOOL_CATEGORIES.set(name, category)
}
if (MCP_TOOL_CATEGORIES.size === 0) throw new Error("the package manifest declares no raw MCP tools")

const WORK_ALIAS = "work"
const PERSONAL_ALIAS = "personal"
const DYNAMIC_ALIAS = "third"
const ALL_ALIASES = new Set<string>([WORK_ALIAS, PERSONAL_ALIAS, DYNAMIC_ALIAS])

const serverOfAlias = (alias: string): string => `${pluginName}-${alias}`

const WORK_CREDENTIAL = "synthetic-linear-work"
const PERSONAL_CREDENTIAL = "synthetic-linear-personal"
const WORK_SERVER = serverOfAlias(WORK_ALIAS)
const PERSONAL_SERVER = serverOfAlias(PERSONAL_ALIAS)
const DYNAMIC_SERVER = serverOfAlias(DYNAMIC_ALIAS)

const WORK_TEAM_ID = "00000000-0000-4000-8000-0000000000e1"
const PERSONAL_TEAM_ID = "00000000-0000-4000-8000-0000000000e2"
const WORK_USER_ID = "U-ACME-ADA"
const PERSONAL_USER_ID = "U-HOME-ADA"
const DYNAMIC_USER_ID = "U-THIRD-ADA"
const KAI_ID = "U-ACME-KAI"
const ASSIGNEE_ID = "a0000000-0000-4000-8000-0000000000a1"
const ISSUE_101_ID = "00000000-0000-4000-8000-000000000101"
const ISSUE_102_ID = "00000000-0000-4000-8000-000000000102"
const ISSUE_103_ID = "00000000-0000-4000-8000-000000000103"
const PERSONAL_ISSUE_ID = "00000000-0000-4000-8000-000000000201"
const PROJECT_APOLLO_ID = "a1000000-0000-4000-8000-0000000000a1"
const PROJECT_BOREALIS_ID = "a1000000-0000-4000-8000-0000000000a2"
const PERSONAL_PROJECT_ID = "a1000000-0000-4000-8000-0000000000b1"
const NEW_ISSUE_ID = "22222222-2222-4222-8222-222222222222"
const NEW_COMMENT_ID = "11111111-1111-4111-8111-111111111111"
const NEW_PROJECT_ID = "55555555-5555-4555-8555-555555555555"
const NEW_MILESTONE_ID = "66666666-6666-4666-8666-666666666666"
const NEW_LABEL_ID = "77777777-7777-4777-8777-777777777777"
const NEW_PROJECT_UPDATE_ID = "33333333-3333-4333-8333-333333333333"
const NEW_DOCUMENT_ID = "44444444-4444-4444-8444-444444444444"
const LABEL_ADD_ID = "88888888-8888-4888-8888-888888888888"
const LABEL_REMOVE_ID = "99999999-9999-4999-8999-999999999999"
const DYNAMIC_ISSUE_ID = "00000000-0000-4000-8000-000000000301"
const DYNAMIC_PROJECT_ID = "a1000000-0000-4000-8000-0000000000c1"

const WORK_TEAM = {
  id: WORK_TEAM_ID,
  key: "ENG",
  name: "Engineering",
}
const PERSONAL_TEAM = {
  id: PERSONAL_TEAM_ID,
  key: "STUDIO",
  name: "Studio",
}

const WORK_USER = {
  id: WORK_USER_ID,
  name: "Ada Lane",
  displayName: "ada.lane",
  email: "ada@example.test",
  url: "https://linear.app/acme/profiles/ada.lane",
  organization: { id: "ws-acme", name: "linear-work", slug: "acme", url: "https://linear.app/acme" },
}
const PERSONAL_USER = {
  id: PERSONAL_USER_ID,
  name: "Ada Lane",
  displayName: "ada",
  email: "ada@personal.example",
  url: "https://linear.app/studio/profiles/ada",
  organization: { id: "ws-studio", name: "linear-personal", slug: "studio", url: "https://linear.app/studio" },
}
const DYNAMIC_USER = {
  id: DYNAMIC_USER_ID,
  name: "Ada Third",
  displayName: "third",
  email: "third@example.test",
  url: "https://linear.app/third/profiles/ada",
  organization: { id: "ws-third", name: "linear-third", slug: "third", url: "https://linear.app/third" },
}

const WORK_ISSUE_101 = {
  id: ISSUE_101_ID,
  identifier: "ENG-101",
  team: WORK_TEAM,
  title: "Queue migration",
  description: "The queue migration is on for Thursday.",
  url: "https://linear.app/acme/issue/ENG-101/queue-migration",
  updatedAt: "2026-11-24T10:00:00.000Z",
  status: "In Progress",
  statusType: "started",
  priority: "High",
  labels: [
    { id: LABEL_REMOVE_ID, name: "legacy" },
    { id: "label-infra", name: "infra" },
  ],
  assignee: { id: WORK_USER_ID, name: "Ada Lane" },
  creator: { id: KAI_ID, name: "Kai Mensah" },
}
const WORK_ISSUE_102 = {
  id: ISSUE_102_ID,
  identifier: "ENG-102",
  team: WORK_TEAM,
  title: "Rehearsal notes",
  description: "Rehearsal passed; watch the lag after the switch.",
  url: "https://linear.app/acme/issue/ENG-102/rehearsal-notes",
  updatedAt: "2026-11-25T08:30:00.000Z",
  status: "Done",
  statusType: "completed",
  priority: "Low",
  labels: [{ id: "label-release", name: "release" }],
  assignee: { id: WORK_USER_ID, name: "Ada Lane" },
  creator: { id: WORK_USER_ID, name: "Ada Lane" },
}
const WORK_ISSUE_103 = {
  id: ISSUE_103_ID,
  identifier: "ENG-103",
  team: WORK_TEAM,
  title: "Handover",
  description: "No open incidents.",
  url: "https://linear.app/acme/issue/ENG-103/handover",
  updatedAt: "2026-11-23T08:00:00.000Z",
  status: "Backlog",
  statusType: "backlog",
  priority: "Medium",
  labels: [],
  assignee: { id: WORK_USER_ID, name: "Ada Lane" },
  creator: { id: WORK_USER_ID, name: "Ada Lane" },
}
const PERSONAL_ISSUE = {
  id: PERSONAL_ISSUE_ID,
  identifier: "STUDIO-1",
  team: PERSONAL_TEAM,
  title: "Weekend plans",
  description: "Are we still walking on Saturday?",
  url: "https://linear.app/studio/issue/STUDIO-1/weekend-plans",
  updatedAt: "2026-11-23T18:00:00.000Z",
  status: "Todo",
  statusType: "unstarted",
  priority: "No priority",
  labels: [],
  assignee: { id: PERSONAL_USER_ID, name: "Ada Lane" },
  creator: { id: PERSONAL_USER_ID, name: "Ada Lane" },
}
const WORK_NOTIFICATION_1 = {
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
  subject: {
    id: ISSUE_101_ID,
    type: "Issue",
    identifier: "ENG-101",
    title: "Queue migration",
    team: WORK_TEAM,
  },
}
const WORK_NOTIFICATION_2 = {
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
  subject: {
    id: ISSUE_103_ID,
    type: "Issue",
    identifier: "ENG-103",
    title: "Handover",
    team: WORK_TEAM,
  },
}
const PERSONAL_NOTIFICATION = {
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
  subject: {
    id: PERSONAL_ISSUE_ID,
    type: "Issue",
    identifier: "STUDIO-1",
    title: "Weekend plans",
    team: PERSONAL_TEAM,
  },
}
const WORK_PROJECT_APOLLO = {
  id: PROJECT_APOLLO_ID,
  identifier: "P-APO-1",
  name: "Apollo",
  description: "Original project summary.",
  status: { id: "status-started", name: "In Progress" },
  progressRatio: 0.62,
  lead: { id: WORK_USER_ID, name: "Ada Lane" },
  targetDate: "2027-01-15",
  updatedAt: "2026-11-24T12:00:00.000Z",
  url: "https://linear.app/acme/project/apollo",
}
const WORK_PROJECT_BOREALIS = {
  id: PROJECT_BOREALIS_ID,
  identifier: "P-BOR-2",
  name: "Borealis",
  status: { id: "status-planned", name: "Planned" },
  progressRatio: 0,
  lead: { id: KAI_ID, name: "Kai Mensah" },
  targetDate: null,
  updatedAt: "2026-11-20T09:00:00.000Z",
  url: "https://linear.app/acme/project/borealis",
}
const PERSONAL_PROJECT = {
  id: PERSONAL_PROJECT_ID,
  identifier: "P-STU-1",
  name: "Studio warm-up",
  status: { id: "status-started", name: "In Progress" },
  progressRatio: 0.25,
  lead: { id: PERSONAL_USER_ID, name: "Ada Lane" },
  targetDate: null,
  updatedAt: "2026-11-22T10:00:00.000Z",
  url: "https://linear.app/studio/project/studio-warm-up",
}
const WORK_CYCLE_4 = {
  id: "c1000000-0000-4000-8000-0000000000c4",
  name: "Cycle 4",
  number: 4,
  team: { id: WORK_TEAM_ID, name: "Engineering" },
  startsAt: "2026-11-17T00:00:00.000Z",
  endsAt: "2026-12-01T00:00:00.000Z",
  statistics: { issueCount: 10, progress: "0.4" },
}
const WORK_CYCLE_3 = {
  id: "c1000000-0000-4000-8000-0000000000c3",
  name: "Cycle 3",
  number: 3,
  team: { id: WORK_TEAM_ID, name: "Engineering" },
  startsAt: "2026-11-03T00:00:00.000Z",
  endsAt: "2026-11-17T00:00:00.000Z",
  statistics: { issueCount: 8, progress: "100%" },
}
const WORK_DOCUMENT = {
  id: "d1000000-0000-4000-8000-0000000000d2",
  title: "Queue runbook",
  project: { id: PROJECT_BOREALIS_ID, name: "Borealis" },
  owner: { id: KAI_ID, name: "Kai Mensah" },
  creator: { id: KAI_ID, name: "Kai Mensah" },
  updatedAt: "2026-11-19T08:00:00.000Z",
  url: "https://linear.app/acme/document/queue-runbook",
}
const PERSONAL_DOCUMENT = {
  id: "d1000000-0000-4000-8000-0000000000e1",
  title: "Weekend list",
  project: null,
  owner: { id: PERSONAL_USER_ID, name: "Ada Lane" },
  creator: { id: PERSONAL_USER_ID, name: "Ada Lane" },
  updatedAt: "2026-11-23T19:00:00.000Z",
  url: "https://linear.app/studio/document/weekend-list",
}
const WORK_INITIATIVE_1 = {
  id: "i1000000-0000-4000-8000-0000000000a1",
  name: "Platform reliability",
  status: "Active",
  owner: { id: WORK_USER_ID, name: "Ada Lane" },
  leadTeam: WORK_TEAM,
  targetDate: "2027-03-31",
  updatedAt: "2026-11-24T14:00:00.000Z",
  url: "https://linear.app/acme/initiative/platform-reliability",
}
const WORK_INITIATIVE_2 = {
  id: "i1000000-0000-4000-8000-0000000000a2",
  name: "Customer onboarding",
  status: { id: "status-planned", name: "Planned" },
  owner: { id: KAI_ID, name: "Kai Mensah" },
  leadTeam: WORK_TEAM,
  targetDate: null,
  updatedAt: "2026-11-18T10:00:00.000Z",
  url: "https://linear.app/acme/initiative/customer-onboarding",
}
const DYNAMIC_ISSUE = {
  id: DYNAMIC_ISSUE_ID,
  identifier: "THIRD-1",
  team: { id: "00000000-0000-4000-8000-0000000000e3", key: "THIRD", name: "Third" },
  title: "Third workspace issue",
  description: "A dynamic account issue.",
  url: "https://linear.app/third/issue/THIRD-1/third-workspace-issue",
  updatedAt: "2026-11-24T10:00:00.000Z",
  status: "Todo",
  statusType: "unstarted",
  priority: "No priority",
  labels: [],
  assignee: { id: DYNAMIC_USER_ID, name: "Ada Third" },
  creator: { id: DYNAMIC_USER_ID, name: "Ada Third" },
}
const DYNAMIC_PROJECT = {
  id: DYNAMIC_PROJECT_ID,
  identifier: "P-THI-1",
  name: "Third project",
  status: { id: "status-started", name: "In Progress" },
  progressRatio: 0,
  lead: { id: DYNAMIC_USER_ID, name: "Ada Third" },
  targetDate: null,
  updatedAt: "2026-11-24T10:00:00.000Z",
  url: "https://linear.app/third/project/third-project",
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function makeInitialState(): JsonRecord {
  return clone({
    accounts: {
      [WORK_ALIAS]: {
        user: WORK_USER,
        teams: [WORK_TEAM],
        issues: [WORK_ISSUE_101, WORK_ISSUE_102, WORK_ISSUE_103],
        notifications: [WORK_NOTIFICATION_1, WORK_NOTIFICATION_2],
        projects: [WORK_PROJECT_APOLLO, WORK_PROJECT_BOREALIS],
        cycles: [WORK_CYCLE_4, WORK_CYCLE_3],
        documents: [WORK_DOCUMENT],
        initiatives: [WORK_INITIATIVE_1, WORK_INITIATIVE_2],
        milestones: [],
        labels: [],
        comments: [],
        reminders: [],
        projectUpdates: [],
      },
      [PERSONAL_ALIAS]: {
        user: PERSONAL_USER,
        teams: [PERSONAL_TEAM],
        issues: [PERSONAL_ISSUE],
        notifications: [PERSONAL_NOTIFICATION],
        projects: [PERSONAL_PROJECT],
        cycles: [],
        documents: [PERSONAL_DOCUMENT],
        initiatives: [],
        milestones: [],
        labels: [],
        comments: [],
        reminders: [],
        projectUpdates: [],
      },
      [DYNAMIC_ALIAS]: {
        user: DYNAMIC_USER,
        teams: [{ id: "00000000-0000-4000-8000-0000000000e3", key: "THIRD", name: "Third" }],
        issues: [DYNAMIC_ISSUE],
        notifications: [],
        projects: [DYNAMIC_PROJECT],
        cycles: [],
        documents: [],
        initiatives: [],
        milestones: [],
        labels: [],
        comments: [],
        reminders: [],
        projectUpdates: [],
      },
    },
    mcpMutations: {},
    connections: {
      [WORK_SERVER]: { revoked: false },
      [PERSONAL_SERVER]: { revoked: false },
    },
  })
}

const INITIAL_STATE = makeInitialState()

const isPlainRecord = (value: unknown): value is JsonRecord => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function refuse(message: string, code = "INPUT_INVALID"): never {
  const error = new Error(`${code}: ${message}`)
  error.name = "FixtureRefusal"
  ;(error as Error & { code?: string }).code = code
  throw error
}

function assertJsonData(value: unknown, where: string, seen = new WeakSet<object>()): void {
  if (value === undefined) refuse(`${where} must be a JSON value`)
  if (value === null || typeof value === "string" || typeof value === "boolean") return
  if (typeof value === "number") {
    if (!Number.isFinite(value)) refuse(`${where} must be a finite number`)
    return
  }
  if (typeof value !== "object") refuse(`${where} must be JSON data`)
  if (seen.has(value)) refuse(`${where} must not contain a cycle`)
  seen.add(value)
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) refuse(`${where} must be an ordinary array`)
    const length = value.length
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key === "symbol") refuse(`${where} must not contain symbol keys`)
      if (key === "length") continue
      if (!/^(0|[1-9][0-9]*)$/.test(key)) refuse(`${where} must not contain extra array fields`)
      const index = Number(key)
      if (index >= length) refuse(`${where} has an index outside its length`)
    }
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
      if (descriptor === undefined || !Object.hasOwn(descriptor, "value")) {
        refuse(`${where}[${index}] must be a data property`)
      }
      if (descriptor.enumerable !== true) refuse(`${where}[${index}] must be enumerable`)
      assertJsonData(descriptor.value, `${where}[${index}]`, seen)
    }
    seen.delete(value)
    return
  }
  if (!isPlainRecord(value)) refuse(`${where} must be a plain object`)
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key === "symbol") refuse(`${where} must not contain symbol keys`)
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor === undefined || !Object.hasOwn(descriptor, "value")) {
      refuse(`${where}.${key} must be a data property`)
    }
    if (descriptor.enumerable !== true) refuse(`${where}.${key} must be enumerable`)
    assertJsonData(descriptor.value, `${where}.${key}`, seen)
  }
  seen.delete(value)
}


function requireObjectKeys(value: JsonRecord, required: readonly string[], optional: readonly string[], where: string): void {
  const allowed = new Set([...required, ...optional])
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) refuse(`${where} has an unexpected field ${JSON.stringify(key)}`)
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) refuse(`${where} is missing field ${JSON.stringify(key)}`)
  }
}

function requireNonEmptyString(value: unknown, where: string, limit = 4096): string {
  if (typeof value !== "string" || value.trim() === "") refuse(`${where} must be a non-empty string`)
  if (value.length > limit) refuse(`${where} is too long`)
  return value
}

function requireOptionalString(value: unknown, where: string, limit = 16000): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== "string" || value.trim() === "") refuse(`${where} must be a non-empty string when present`)
  if (value.length > limit) refuse(`${where} is too long`)
  return value
}

function requireBoolean(value: unknown, where: string): boolean {
  if (typeof value !== "boolean") refuse(`${where} must be a boolean`)
  return value
}

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

function requireUuid(value: unknown, where: string): string {
  if (typeof value !== "string" || !UUID.test(value)) refuse(`${where} must be a UUID`)
  return value
}

function requireExactKeys(value: unknown, keys: readonly string[], where: string): JsonRecord {
  if (!isPlainRecord(value)) refuse(`${where} must be an object`)
  requireObjectKeys(value, keys, [], where)
  return value
}

const ISSUE_FIELDS = [
  "id",
  "identifier",
  "title",
  "description",
  "url",
  "updatedAt",
  "status",
  "statusType",
  "priority",
  "labels",
  "assignee",
  "creator",
  "team",
] as const
const LIST_FIELDS = ["id", "identifier", "title", "status", "statusType", "priority", "url", "updatedAt"] as const
const NOTIFICATION_FIELDS = [
  "id",
  "createdAt",
  "url",
  "inboxUrl",
  "type",
  "category",
  "title",
  "subtitle",
  "isUnread",
  "isPriority",
  "subject",
] as const
const PROJECT_FIELDS = ["id", "name", "status", "progressRatio", "lead", "targetDate", "updatedAt", "url"] as const
const CYCLE_FIELDS = ["id", "name", "number", "startsAt", "endsAt", "statistics", "team"] as const
const DOCUMENT_FIELDS = ["id", "title", "project", "creator", "owner", "updatedAt", "url"] as const
const INITIATIVE_FIELDS = ["id", "name", "status", "owner", "leadTeam", "targetDate", "updatedAt", "url"] as const

const selectOf = (fields: readonly string[]): JsonRecord => Object.fromEntries(fields.map((field) => [field, true]))

function validateSelect(value: unknown, fields: readonly string[], where: string): void {
  if (!isPlainRecord(value)) refuse(`${where} must be an object select map`)
  const allowed = new Set(fields)
  for (const [key, entry] of Object.entries(value)) {
    if (!allowed.has(key)) refuse(`${where} asks for unknown field ${JSON.stringify(key)}`)
    if (entry !== true) refuse(`${where}.${key} must be true`)
  }
}

function accountRecord(state: JsonRecord, alias: string): JsonRecord {
  const accounts = state["accounts"]
  if (!isPlainRecord(accounts)) refuse("the synthetic provider state has no accounts map", "UNAVAILABLE")
  const account = accounts[alias]
  if (!isPlainRecord(account)) refuse(`the synthetic provider state has no ${alias} account`, "UNAVAILABLE")
  return account
}

function accountList(account: JsonRecord, key: string): JsonRecord[] {
  const value = account[key]
  if (!Array.isArray(value) || value.some((entry) => !isPlainRecord(entry))) {
    refuse(`the synthetic provider state ${key} collection is invalid`, "UNAVAILABLE")
  }
  return value as JsonRecord[]
}

function userOf(account: JsonRecord): JsonRecord {
  const user = account["user"]
  if (!isPlainRecord(user) || typeof user["id"] !== "string") refuse("the synthetic provider state has no user", "UNAVAILABLE")
  return user
}

function slugOf(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

function workspaceSlug(account: JsonRecord): string {
  const user = userOf(account)
  const organization = user["organization"]
  if (!isPlainRecord(organization) || typeof organization["slug"] !== "string") refuse("the synthetic provider state has no workspace slug", "UNAVAILABLE")
  return organization["slug"]
}

const KNOWN_PEOPLE: Readonly<Record<string, string>> = {
  [WORK_USER_ID]: "Ada Lane",
  [PERSONAL_USER_ID]: "Ada Lane",
  [ASSIGNEE_ID]: "Ada Lane",
  [KAI_ID]: "Kai Mensah",
  [DYNAMIC_USER_ID]: "Ada Third",
}

function personName(id: string): string {
  return KNOWN_PEOPLE[id] ?? `Synthetic Person ${id.slice(0, 8)}`
}

function labelName(id: string): string {
  return `label-${id.slice(0, 8)}`
}

const STATUS_FOR_TYPE: Readonly<Record<string, string>> = {
  triage: "Triage",
  backlog: "Backlog",
  unstarted: "Todo",
  started: "In Progress",
  completed: "Done",
  canceled: "Canceled",
  duplicate: "Duplicate",
}

function requireKnownIssue(account: JsonRecord, id: string): { list: JsonRecord[]; index: number; issue: JsonRecord } {
  const list = accountList(account, "issues")
  const index = list.findIndex((issue) => issue["id"] === id)
  if (index === -1) refuse("the issue is not in the synthetic provider state")
  return { list, index, issue: list[index] as JsonRecord }
}

function requireKnownProject(account: JsonRecord, id: string): { list: JsonRecord[]; index: number; project: JsonRecord } {
  const list = accountList(account, "projects")
  const index = list.findIndex((project) => project["id"] === id)
  if (index === -1) refuse("the project is not in the synthetic provider state")
  return { list, index, project: list[index] as JsonRecord }
}

function requireKnownTeam(account: JsonRecord, id: string): JsonRecord {
  const team = accountList(account, "teams").find((entry) => entry["id"] === id)
  if (team === undefined) refuse("the team is not in the synthetic provider state")
  return team
}

function upsertEntity(list: JsonRecord[], entity: JsonRecord): void {
  const id = entity["id"]
  const at = list.findIndex((entry) => entry["id"] === id)
  if (at === -1) list.push(entity)
  else list[at] = entity
}

function listPage(rows: readonly JsonRecord[], key: string, input: JsonRecord, max: number): JsonRecord {
  const limitValue = input["limit"]
  if (typeof limitValue !== "number" || !Number.isInteger(limitValue) || limitValue < 1 || limitValue > max) {
    refuse(`limit must be an integer from 1 to ${max}`)
  }
  const skipValue = input["skip"] ?? 0
  if (typeof skipValue !== "number" || !Number.isInteger(skipValue) || skipValue < 0) refuse("skip must be a non-negative integer")
  const offset = skipValue
  const slice = rows.slice(offset, offset + limitValue)
  return {
    totalCount: rows.length,
    page: { offset, count: slice.length, hasMore: offset + slice.length < rows.length },
    [key]: slice,
  }
}

function handleListIssues(account: JsonRecord, args: JsonRecord): JsonRecord {
  requireObjectKeys(args, ["view", "filter", "orderBy", "orderDirection", "archiveMode", "limit", "select"], ["skip"], "ListIssues arguments")
  const view = requireExactKeys(args["view"], ["type"], "ListIssues arguments.view")
  if (view["type"] !== "All") refuse("ListIssues view.type must be All")
  if (args["orderBy"] !== "updatedAt") refuse("ListIssues orderBy must be updatedAt")
  const direction = args["orderDirection"]
  if (direction !== "ASC" && direction !== "DESC") refuse("ListIssues orderDirection must be ASC or DESC")
  if (args["archiveMode"] !== "all") refuse("ListIssues archiveMode must be all")
  validateSelect(args["select"], ISSUE_FIELDS, "ListIssues arguments.select")
  const filter = args["filter"]
  if (!isPlainRecord(filter)) refuse("ListIssues filter must be an object")
  requireObjectKeys(filter, [], ["assignee", "creator", "updatedAt"], "ListIssues filter")
  if (!Object.hasOwn(filter, "assignee") && !Object.hasOwn(filter, "creator")) refuse("ListIssues filter must name assignee or creator")
  for (const field of ["assignee", "creator"] as const) {
    if (!Object.hasOwn(filter, field)) continue
    const value = requireExactKeys(filter[field], ["$is"], `ListIssues filter.${field}`)
    if (value["$is"] !== "current") refuse(`ListIssues filter.${field}.$is must be current`)
  }
  let floor: number | undefined
  if (Object.hasOwn(filter, "updatedAt")) {
    const value = requireExactKeys(filter["updatedAt"], ["$after"], "ListIssues filter.updatedAt")
    const after = requireNonEmptyString(value["$after"], "ListIssues filter.updatedAt.$after", 64)
    floor = Date.parse(DATE.test(after) ? `${after}T00:00:00.000Z` : after)
    if (!Number.isFinite(floor)) refuse("ListIssues filter.updatedAt.$after must be a date")
  }
  const user = userOf(account)
  const userId = user["id"]
  const list = accountList(account, "issues")
  const filtered = list.filter((issue) => {
    const assignee = issue["assignee"]
    const creator = issue["creator"]
    if (Object.hasOwn(filter, "assignee") && (!isPlainRecord(assignee) || assignee["id"] !== userId)) return false
    if (Object.hasOwn(filter, "creator") && (!isPlainRecord(creator) || creator["id"] !== userId)) return false
    if (floor !== undefined) {
      const updated = typeof issue["updatedAt"] === "string" ? Date.parse(issue["updatedAt"]) : Number.NaN
      if (!Number.isFinite(updated) || updated <= floor) return false
    }
    return true
  })
  filtered.sort((left, right) => {
    const leftTime = Date.parse(String(left["updatedAt"]))
    const rightTime = Date.parse(String(right["updatedAt"]))
    if (leftTime !== rightTime) return direction === "ASC" ? leftTime - rightTime : rightTime - leftTime
    const leftKey = String(left["identifier"] ?? "")
    const rightKey = String(right["identifier"] ?? "")
    if (leftKey === rightKey) return 0
    return direction === "ASC" ? (leftKey < rightKey ? -1 : 1) : leftKey > rightKey ? -1 : 1
  })
  return listPage(filtered, "issues", args, 50)
}

function handleListNotifications(account: JsonRecord, args: JsonRecord): JsonRecord {
  requireObjectKeys(args, ["limit", "select"], ["cutoffAt", "skip"], "ListInboxNotifications arguments")
  validateSelect(args["select"], NOTIFICATION_FIELDS, "ListInboxNotifications arguments.select")
  let cutoff: number | undefined
  if (Object.hasOwn(args, "cutoffAt")) {
    const value = requireNonEmptyString(args["cutoffAt"], "ListInboxNotifications arguments.cutoffAt", 64)
    cutoff = Date.parse(value)
    if (!Number.isFinite(cutoff)) refuse("ListInboxNotifications cutoffAt must be a date-time")
  }
  const notifications = accountList(account, "notifications")
    .filter((notification) => {
      if (cutoff === undefined) return true
      const created = typeof notification["createdAt"] === "string" ? Date.parse(notification["createdAt"]) : Number.NaN
      return Number.isFinite(created) && created >= cutoff
    })
    .sort((left, right) => Date.parse(String(right["createdAt"])) - Date.parse(String(left["createdAt"])))
  return listPage(notifications, "notifications", args, 50)
}

function handleTableList(account: JsonRecord, tool: string, args: JsonRecord, key: string, fields: readonly string[], dateKey: string): JsonRecord {
  requireObjectKeys(args, ["orderBy", "orderDirection", "archiveMode", "limit", "select"], ["view", "skip"], `${tool} arguments`)
  if (Object.hasOwn(args, "view")) {
    const view = requireExactKeys(args["view"], ["type"], `${tool} arguments.view`)
    if (view["type"] !== "All") refuse(`${tool} view.type must be All`)
  }
  if (args["orderBy"] !== dateKey) refuse(`${tool} orderBy must be ${dateKey}`)
  if (args["orderDirection"] !== "DESC") refuse(`${tool} orderDirection must be DESC`)
  if (args["archiveMode"] !== "active") refuse(`${tool} archiveMode must be active`)
  validateSelect(args["select"], fields, `${tool} arguments.select`)
  const rows = [...accountList(account, key)].sort((left, right) => Date.parse(String(right[dateKey])) - Date.parse(String(left[dateKey])))
  return listPage(rows, key, args, 50)
}

function handleRetrieveEntities(account: JsonRecord, args: JsonRecord): JsonRecord {
  requireObjectKeys(args, ["entities"], [], "RetrieveEntities arguments")
  const entities = args["entities"]
  if (!Array.isArray(entities) || entities.length === 0) refuse("RetrieveEntities entities must be a non-empty array")
  const answered: JsonRecord[] = []
  for (const [index, raw] of entities.entries()) {
    const entity = requireExactKeys(raw, ["type", "id"], `RetrieveEntities entities[${index}]`)
    const type = requireNonEmptyString(entity["type"], `RetrieveEntities entities[${index}].type`, 32)
    const id = requireNonEmptyString(entity["id"], `RetrieveEntities entities[${index}].id`, 256)
    if (type === "Issue") {
      const issue = accountList(account, "issues").find((entry) => entry["identifier"] === id || entry["id"] === id)
      if (issue !== undefined) answered.push({ type, entityName: type, id: issue["id"], identifier: issue["identifier"] })
      continue
    }
    if (type === "Project") {
      const project = accountList(account, "projects").find((entry) => entry["identifier"] === id || entry["id"] === id)
      if (project !== undefined) answered.push({ type, entityName: type, id: project["id"], identifier: project["identifier"] })
      continue
    }
    if (type === "Team") {
      const team = accountList(account, "teams").find((entry) => entry["id"] === id || entry["key"] === id || entry["name"] === id)
      if (team !== undefined) answered.push({ type, entityName: type, id: team["id"], identifier: team["key"] })
      continue
    }
    refuse(`RetrieveEntities type ${JSON.stringify(type)} is not supported`)
  }
  return { entities: answered }
}

const CURRENT_USER_KEYS = ["id", "name", "displayName", "email", "url", "organization", "teams"] as const

function handleGetCurrentUser(account: JsonRecord, args: JsonRecord): JsonRecord {
  requireObjectKeys(args, ["select"], [], "GetCurrentUser arguments")
  const select = requireExactKeys(args["select"], CURRENT_USER_KEYS, "GetCurrentUser arguments.select")
  for (const key of CURRENT_USER_KEYS) if (select[key] !== true) refuse(`GetCurrentUser select.${key} must be true`)
  return { user: userOf(account) }
}

const READ_HANDLERS = new Set([
  "GetCurrentUser",
  "RetrieveEntities",
  "ListIssues",
  "ListInboxNotifications",
  "ListProjects",
  "ListCycles",
  "ListDocuments",
  "ListInitiativesInView",
])

function handleReadTool(alias: string, account: JsonRecord, tool: string, args: JsonRecord): JsonRecord {
  if (alias === DYNAMIC_ALIAS && tool !== "GetCurrentUser") refuse(`the dynamic account ${alias} only supports GetCurrentUser reads`)
  if (tool === "GetCurrentUser") return handleGetCurrentUser(account, args)
  if (tool === "RetrieveEntities") return handleRetrieveEntities(account, args)
  if (tool === "ListIssues") return handleListIssues(account, args)
  if (tool === "ListInboxNotifications") return handleListNotifications(account, args)
  if (tool === "ListProjects") return handleTableList(account, tool, args, "projects", PROJECT_FIELDS, "updatedAt")
  if (tool === "ListCycles") return handleTableList(account, tool, args, "cycles", CYCLE_FIELDS, "startsAt")
  if (tool === "ListDocuments") return handleTableList(account, tool, args, "documents", DOCUMENT_FIELDS, "updatedAt")
  if (tool === "ListInitiativesInView") return handleTableList(account, tool, args, "initiatives", INITIATIVE_FIELDS, "updatedAt")
  refuse(`the fixture does not simulate the read tool ${tool}`, "UNAVAILABLE")
}

function handlePostComment(account: JsonRecord, args: JsonRecord, alias: string, context: SyntheticProviderContext): JsonRecord {
  requireObjectKeys(args, ["body", "target"], [], "PostComment arguments")
  const body = requireNonEmptyString(args["body"], "PostComment arguments.body")
  const target = requireExactKeys(args["target"], ["type", "id"], "PostComment arguments.target")
  if (target["type"] !== "Issue") refuse("PostComment target.type must be Issue")
  const issue = requireKnownIssue(account, requireUuid(target["id"], "PostComment target.id")).issue
  const comment = {
    id: NEW_COMMENT_ID,
    issueId: issue["id"],
    issueIdentifier: issue["identifier"],
    body,
    authorId: userOf(account)["id"],
  }
  const comments = accountList(account, "comments")
  upsertEntity(comments, comment)
  context.recordEffect({ operation: "PostComment", account: alias, target: String(issue["identifier"]) })
  return { id: NEW_COMMENT_ID, issueId: issue["id"], url: `https://linear.app/${workspaceSlug(account)}/issue/${String(issue["identifier"])}/comment/1` }
}

function handleCreateIssue(account: JsonRecord, args: JsonRecord, alias: string, context: SyntheticProviderContext): JsonRecord {
  requireObjectKeys(args, ["title", "team"], ["description"], "CreateIssue arguments")
  const title = requireNonEmptyString(args["title"], "CreateIssue arguments.title", 512)
  const description = requireOptionalString(args["description"], "CreateIssue arguments.description")
  const teamRef = requireExactKeys(args["team"], ["key"], "CreateIssue arguments.team")
  const key = requireNonEmptyString(teamRef["key"], "CreateIssue arguments.team.key", 16)
  const team = accountList(account, "teams").find((entry) => entry["key"] === key)
  if (team === undefined) refuse("CreateIssue names a team not in the synthetic provider state")
  const user = userOf(account)
  const identifier = `${key}-110`
  const entity = {
    id: NEW_ISSUE_ID,
    identifier,
    team: clone(team),
    title,
    ...(description === undefined ? {} : { description }),
    url: `https://linear.app/${workspaceSlug(account)}/issue/${identifier}`,
    updatedAt: "2026-11-26T10:00:00.000Z",
    status: "Todo",
    statusType: "unstarted",
    priority: "No priority",
    labels: [],
    assignee: { id: user["id"], name: user["name"] },
    creator: { id: user["id"], name: user["name"] },
  }
  upsertEntity(accountList(account, "issues"), entity)
  context.recordEffect({ operation: "CreateIssue", account: alias, target: identifier })
  return { id: NEW_ISSUE_ID, identifier, url: entity.url }
}

function handleUpdateIssue(account: JsonRecord, args: JsonRecord, alias: string, context: SyntheticProviderContext): JsonRecord {
  requireObjectKeys(args, ["issue"], ["title", "state", "assignee", "labels", "sharedWith"], "UpdateIssue arguments")
  const issueRef = requireExactKeys(args["issue"], ["id"], "UpdateIssue arguments.issue")
  const found = requireKnownIssue(account, requireUuid(issueRef["id"], "UpdateIssue arguments.issue.id"))
  const issue = found.issue
  const hasShared = Object.hasOwn(args, "sharedWith")
  const hasFields = Object.hasOwn(args, "title") || Object.hasOwn(args, "state") || Object.hasOwn(args, "assignee") || Object.hasOwn(args, "labels")
  if (hasShared === hasFields) refuse("UpdateIssue must carry either sharedWith or field edits")
  if (hasShared) {
    const operations = args["sharedWith"]
    if (!Array.isArray(operations) || operations.length === 0) refuse("UpdateIssue sharedWith must be a non-empty array")
    const current = Array.isArray(issue["sharedWith"]) ? [...(issue["sharedWith"] as string[])] : []
    const next = [...current]
    for (const [index, raw] of operations.entries()) {
      const operation = requireExactKeys(raw, ["type", "ids"], `UpdateIssue sharedWith[${index}]`)
      const type = operation["type"]
      if (type !== "add" && type !== "remove") refuse(`UpdateIssue sharedWith[${index}].type must be add or remove`)
      const ids = operation["ids"]
      if (!Array.isArray(ids) || ids.length === 0) refuse(`UpdateIssue sharedWith[${index}].ids must be a non-empty array`)
      for (const rawId of ids) {
        const id = requireUuid(rawId, `UpdateIssue sharedWith[${index}].ids`)
        if (type === "add") {
          if (next.includes(id)) refuse(`the issue is already shared with ${id}`)
          next.push(id)
        } else {
          const at = next.indexOf(id)
          if (at === -1) refuse(`the issue is not shared with ${id}`)
          next.splice(at, 1)
        }
      }
    }
    const updated: JsonRecord = { ...issue, sharedWith: next }
    found.list[found.index] = updated
    context.recordEffect({ operation: "UpdateIssue", account: alias, target: String(issue["identifier"]) })
    return { id: updated["id"], identifier: updated["identifier"], url: updated["url"] }
  }
  const updated: JsonRecord = { ...issue }
  if (Object.hasOwn(args, "title")) updated["title"] = requireNonEmptyString(args["title"], "UpdateIssue arguments.title", 512)
  if (Object.hasOwn(args, "state")) {
    const stateRef = requireExactKeys(args["state"], ["type"], "UpdateIssue arguments.state")
    const type = stateRef["type"]
    if (typeof type !== "string" || !Object.hasOwn(STATUS_FOR_TYPE, type)) refuse("UpdateIssue arguments.state.type is not a known state type")
    updated["status"] = STATUS_FOR_TYPE[type]
    updated["statusType"] = type
  }
  if (Object.hasOwn(args, "assignee")) {
    const assigneeRef = requireExactKeys(args["assignee"], ["id"], "UpdateIssue arguments.assignee")
    const id = requireUuid(assigneeRef["id"], "UpdateIssue arguments.assignee.id")
    updated["assignee"] = { id, name: personName(id) }
  }
  if (Object.hasOwn(args, "labels")) {
    const operations = args["labels"]
    if (!Array.isArray(operations) || operations.length === 0) refuse("UpdateIssue arguments.labels must be a non-empty array")
    const current = Array.isArray(updated["labels"]) ? (updated["labels"] as JsonRecord[]).map((entry) => ({ ...entry })) : []
    for (const [index, raw] of operations.entries()) {
      const operation = requireExactKeys(raw, ["type", "ids"], `UpdateIssue arguments.labels[${index}]`)
      const type = operation["type"]
      if (type !== "add" && type !== "remove") refuse(`UpdateIssue arguments.labels[${index}].type must be add or remove`)
      const ids = operation["ids"]
      if (!Array.isArray(ids) || ids.length === 0) refuse(`UpdateIssue arguments.labels[${index}].ids must be a non-empty array`)
      for (const rawId of ids) {
        const id = requireUuid(rawId, `UpdateIssue arguments.labels[${index}].ids`)
        if (type === "add") {
          if (current.some((label) => label["id"] === id)) refuse(`the label ${id} is already on the issue`)
          current.push({ id, name: labelName(id) })
        } else {
          const at = current.findIndex((label) => label["id"] === id)
          if (at === -1) refuse(`the label ${id} is not on the issue`)
          current.splice(at, 1)
        }
      }
    }
    updated["labels"] = current
  }
  found.list[found.index] = updated
  context.recordEffect({ operation: "UpdateIssue", account: alias, target: String(issue["identifier"]) })
  return { id: updated["id"], identifier: updated["identifier"], url: updated["url"] }
}

function handleCreateProject(account: JsonRecord, args: JsonRecord, alias: string, context: SyntheticProviderContext): JsonRecord {
  requireObjectKeys(args, ["name", "teams"], ["description", "content"], "CreateProject arguments")
  const name = requireNonEmptyString(args["name"], "CreateProject arguments.name", 512)
  const description = requireOptionalString(args["description"], "CreateProject arguments.description")
  const content = requireOptionalString(args["content"], "CreateProject arguments.content")
  const teams = args["teams"]
  if (!Array.isArray(teams) || teams.length !== 1) refuse("CreateProject arguments.teams must name one team")
  const teamRef = requireExactKeys(teams[0], ["id"], "CreateProject arguments.teams[0]")
  requireKnownTeam(account, requireUuid(teamRef["id"], "CreateProject arguments.teams[0].id"))
  const user = userOf(account)
  const url = `https://linear.app/${workspaceSlug(account)}/project/${slugOf(name)}`
  const entity = {
    id: NEW_PROJECT_ID,
    identifier: "P-NEW-1",
    name,
    ...(description === undefined ? {} : { description }),
    ...(content === undefined ? {} : { content }),
    status: { id: "status-planned", name: "Planned" },
    progressRatio: 0,
    lead: { id: user["id"], name: user["name"] },
    targetDate: null,
    updatedAt: "2026-11-26T12:00:00.000Z",
    url,
  }
  upsertEntity(accountList(account, "projects"), entity)
  context.recordEffect({ operation: "CreateProject", account: alias, target: "P-NEW-1" })
  return { id: NEW_PROJECT_ID, identifier: "P-NEW-1", name, url }
}

function handleUpdateProject(account: JsonRecord, args: JsonRecord, alias: string, context: SyntheticProviderContext): JsonRecord {
  requireObjectKeys(args, ["project"], ["name", "description"], "UpdateProject arguments")
  const projectRef = requireExactKeys(args["project"], ["id"], "UpdateProject arguments.project")
  const found = requireKnownProject(account, requireUuid(projectRef["id"], "UpdateProject arguments.project.id"))
  if (!Object.hasOwn(args, "name") && !Object.hasOwn(args, "description")) refuse("UpdateProject must change name or description")
  const updated: JsonRecord = { ...found.project }
  if (Object.hasOwn(args, "name")) updated["name"] = requireNonEmptyString(args["name"], "UpdateProject arguments.name", 512)
  if (Object.hasOwn(args, "description")) updated["description"] = requireNonEmptyString(args["description"], "UpdateProject arguments.description")
  found.list[found.index] = updated
  context.recordEffect({ operation: "UpdateProject", account: alias, target: String(found.project["identifier"]) })
  return { id: updated["id"], identifier: updated["identifier"], url: updated["url"] }
}

function handleCreateMilestone(account: JsonRecord, args: JsonRecord, alias: string, context: SyntheticProviderContext): JsonRecord {
  requireObjectKeys(args, ["project", "name"], ["description", "targetDate"], "CreateProjectMilestone arguments")
  const projectRef = requireExactKeys(args["project"], ["id"], "CreateProjectMilestone arguments.project")
  const project = requireKnownProject(account, requireUuid(projectRef["id"], "CreateProjectMilestone arguments.project.id")).project
  const name = requireNonEmptyString(args["name"], "CreateProjectMilestone arguments.name", 512)
  const description = requireOptionalString(args["description"], "CreateProjectMilestone arguments.description")
  let targetDate: string | undefined
  if (Object.hasOwn(args, "targetDate")) {
    targetDate = requireNonEmptyString(args["targetDate"], "CreateProjectMilestone arguments.targetDate", 10)
    if (!DATE.test(targetDate) || !Number.isFinite(Date.parse(`${targetDate}T00:00:00.000Z`))) {
      refuse("CreateProjectMilestone arguments.targetDate must be a calendar date")
    }
  }
  const entity = {
    id: NEW_MILESTONE_ID,
    name,
    projectId: project["id"],
    projectIdentifier: project["identifier"],
    ...(description === undefined ? {} : { description }),
    ...(targetDate === undefined ? {} : { targetDate }),
  }
  upsertEntity(accountList(account, "milestones"), entity)
  context.recordEffect({ operation: "CreateProjectMilestone", account: alias, target: NEW_MILESTONE_ID })
  return {
    projectMilestone: { id: NEW_MILESTONE_ID, name },
    url: `https://linear.app/${workspaceSlug(account)}/project/${String(project["identifier"])}/milestone/1`,
  }
}

function handleCreateLabel(account: JsonRecord, args: JsonRecord, alias: string, context: SyntheticProviderContext): JsonRecord {
  requireObjectKeys(args, ["name"], ["description", "color", "team"], "CreateIssueLabel arguments")
  const name = requireNonEmptyString(args["name"], "CreateIssueLabel arguments.name", 80)
  const description = requireOptionalString(args["description"], "CreateIssueLabel arguments.description", 255)
  let color: string | undefined
  if (Object.hasOwn(args, "color")) {
    color = requireNonEmptyString(args["color"], "CreateIssueLabel arguments.color", 7)
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) refuse("CreateIssueLabel arguments.color must be a hex colour")
  }
  let teamId: unknown
  if (Object.hasOwn(args, "team")) {
    const teamRef = requireExactKeys(args["team"], ["id"], "CreateIssueLabel arguments.team")
    teamId = requireKnownTeam(account, requireUuid(teamRef["id"], "CreateIssueLabel arguments.team.id"))["id"]
  }
  const entity = {
    id: NEW_LABEL_ID,
    name,
    ...(description === undefined ? {} : { description }),
    ...(color === undefined ? {} : { color }),
    ...(teamId === undefined ? {} : { teamId }),
  }
  upsertEntity(accountList(account, "labels"), entity)
  context.recordEffect({ operation: "CreateIssueLabel", account: alias, target: NEW_LABEL_ID })
  return { issueLabel: { id: NEW_LABEL_ID, name }, url: `https://linear.app/${workspaceSlug(account)}/settings/labels` }
}

function handleSetReminder(account: JsonRecord, args: JsonRecord, alias: string, context: SyntheticProviderContext): JsonRecord {
  requireObjectKeys(args, ["issue", "remindAt"], [], "SetReminder arguments")
  const issueRef = requireExactKeys(args["issue"], ["id"], "SetReminder arguments.issue")
  const issue = requireKnownIssue(account, requireUuid(issueRef["id"], "SetReminder arguments.issue.id")).issue
  const remindAt = requireNonEmptyString(args["remindAt"], "SetReminder arguments.remindAt", 40)
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(remindAt) || !Number.isFinite(Date.parse(remindAt))) {
    refuse("SetReminder arguments.remindAt must be an ISO date-time with a timezone")
  }
  const reminder = {
    issueId: issue["id"],
    issueIdentifier: issue["identifier"],
    remindAt,
    userId: userOf(account)["id"],
  }
  accountList(account, "reminders").push(reminder)
  context.recordEffect({ operation: "SetReminder", account: alias, target: String(issue["identifier"]) })
  return { success: true }
}

function handleDeleteIssue(account: JsonRecord, args: JsonRecord, alias: string, context: SyntheticProviderContext): JsonRecord {
  requireObjectKeys(args, ["issue"], [], "DeleteIssue arguments")
  const issueRef = requireExactKeys(args["issue"], ["id"], "DeleteIssue arguments.issue")
  const found = requireKnownIssue(account, requireUuid(issueRef["id"], "DeleteIssue arguments.issue.id"))
  found.list.splice(found.index, 1)
  context.recordEffect({ operation: "DeleteIssue", account: alias, target: String(found.issue["identifier"]) })
  return { success: true }
}

function handleCreateProjectUpdate(account: JsonRecord, args: JsonRecord, alias: string, context: SyntheticProviderContext): JsonRecord {
  requireObjectKeys(args, ["projectId", "body"], ["health"], "CreateProjectUpdate arguments")
  const project = requireKnownProject(account, requireUuid(args["projectId"], "CreateProjectUpdate arguments.projectId")).project
  const body = requireNonEmptyString(args["body"], "CreateProjectUpdate arguments.body")
  let health: string | undefined
  if (Object.hasOwn(args, "health")) {
    health = requireNonEmptyString(args["health"], "CreateProjectUpdate arguments.health", 16)
    if (health !== "onTrack" && health !== "atRisk" && health !== "offTrack") refuse("CreateProjectUpdate arguments.health is not known")
  }
  const entity = {
    id: NEW_PROJECT_UPDATE_ID,
    projectId: project["id"],
    projectIdentifier: project["identifier"],
    body,
    ...(health === undefined ? {} : { health }),
  }
  accountList(account, "projectUpdates").push(entity)
  context.recordEffect({ operation: "CreateProjectUpdate", account: alias, target: String(project["identifier"]) })
  return {
    id: NEW_PROJECT_UPDATE_ID,
    url: `https://linear.app/${workspaceSlug(account)}/project/${String(project["identifier"])}/update/${NEW_PROJECT_UPDATE_ID}`,
  }
}

function handleCreateDocument(account: JsonRecord, args: JsonRecord, alias: string, context: SyntheticProviderContext): JsonRecord {
  requireObjectKeys(args, ["title", "content"], ["personal", "workspace"], "CreateDocument arguments")
  const title = requireNonEmptyString(args["title"], "CreateDocument arguments.title", 512)
  const content = requireNonEmptyString(args["content"], "CreateDocument arguments.content")
  const personal = Object.hasOwn(args, "personal")
  const workspace = Object.hasOwn(args, "workspace")
  if (personal === workspace) refuse("CreateDocument must name exactly one of personal or workspace")
  if (personal && requireBoolean(args["personal"], "CreateDocument arguments.personal") !== true) refuse("CreateDocument personal must be true")
  if (workspace && requireBoolean(args["workspace"], "CreateDocument arguments.workspace") !== true) refuse("CreateDocument workspace must be true")
  const user = userOf(account)
  const url = `https://linear.app/${workspaceSlug(account)}/document/${slugOf(title)}-saved`
  const entity = {
    id: NEW_DOCUMENT_ID,
    title,
    content,
    project: null,
    owner: { id: user["id"], name: user["name"] },
    creator: { id: user["id"], name: user["name"] },
    updatedAt: "2026-11-26T13:00:00.000Z",
    url,
    scope: personal ? "personal" : "workspace",
  }
  upsertEntity(accountList(account, "documents"), entity)
  context.recordEffect({ operation: "CreateDocument", account: alias, target: NEW_DOCUMENT_ID })
  return { id: NEW_DOCUMENT_ID, url }
}

function handleMarkNotification(account: JsonRecord, args: JsonRecord, alias: string, context: SyntheticProviderContext): JsonRecord {
  requireObjectKeys(args, ["notification", "isRead"], [], "UpdateInboxNotification arguments")
  const notificationRef = requireExactKeys(args["notification"], ["id"], "UpdateInboxNotification arguments.notification")
  const id = requireNonEmptyString(notificationRef["id"], "UpdateInboxNotification arguments.notification.id", 128)
  const isRead = requireBoolean(args["isRead"], "UpdateInboxNotification arguments.isRead")
  const list = accountList(account, "notifications")
  const index = list.findIndex((entry) => entry["id"] === id)
  if (index === -1) refuse("UpdateInboxNotification names a notification not in the synthetic provider state")
  const updated = { ...(list[index] as JsonRecord), isUnread: !isRead }
  list[index] = updated
  context.recordEffect({ operation: "UpdateInboxNotification", account: alias, target: id })
  return { id }
}

const WRITE_TOOL_HANDLERS = new Map<string, (account: JsonRecord, args: JsonRecord, alias: string, context: SyntheticProviderContext) => JsonRecord>([
  ["PostComment", handlePostComment],
  ["CreateIssue", handleCreateIssue],
  ["UpdateIssue", handleUpdateIssue],
  ["CreateProject", handleCreateProject],
  ["UpdateProject", handleUpdateProject],
  ["CreateProjectMilestone", handleCreateMilestone],
  ["CreateIssueLabel", handleCreateLabel],
  ["SetReminder", handleSetReminder],
  ["DeleteIssue", handleDeleteIssue],
  ["CreateProjectUpdate", handleCreateProjectUpdate],
  ["CreateDocument", handleCreateDocument],
  ["UpdateInboxNotification", handleMarkNotification],
])

function validateMcpEnvelope(call: unknown, context: SyntheticProviderContext): { alias: string; tool: string; args: JsonRecord } {
  if (!isPlainRecord(call)) refuse("the MCP call must be an object")
  requireObjectKeys(call, ["server", "account", "tool", "arguments"], [], "the MCP call")
  const server = requireNonEmptyString(call["server"], "the MCP call server", 256)
  const alias = requireNonEmptyString(call["account"], "the MCP call account", 64)
  if (!ALL_ALIASES.has(alias)) refuse(`the MCP call names unknown account ${JSON.stringify(alias)}`)
  if (context.account !== undefined && context.account !== alias) refuse("the MCP call account does not match the active account")
  if (server !== serverOfAlias(alias)) refuse(`the MCP call names a foreign server ${JSON.stringify(server)} for ${alias}`)
  const tool = requireNonEmptyString(call["tool"], "the MCP call tool", 128)
  if (!MCP_TOOL_CATEGORIES.has(tool)) refuse(`the MCP call names unknown tool ${JSON.stringify(tool)}`)
  if (!isPlainRecord(call["arguments"])) refuse("the MCP call arguments must be an object")
  assertJsonData(call["arguments"], "the MCP call arguments")
  return { alias, tool, args: call["arguments"] }
}

function handleMcpCall(call: SyntheticMcpCall, context: SyntheticProviderContext): unknown {
  const envelope = validateMcpEnvelope(call, context)
  const { alias, tool, args } = envelope
  const category = MCP_TOOL_CATEGORIES.get(tool)
  if (category === undefined) refuse(`the MCP tool ${tool} is not declared`)
  const state = context.state
  if (!isPlainRecord(state)) refuse("the synthetic provider state must be an object", "UNAVAILABLE")

  if (Object.hasOwn(args, "syntheticMutation")) {
    if (category === "read") refuse(`read MCP tool ${tool} cannot record a mutation`)
    requireObjectKeys(args, ["syntheticMutation"], [], `the raw ${tool} arguments`)
    if (args["syntheticMutation"] !== tool) refuse("syntheticMutation must name the called tool")
    const mutations = state["mcpMutations"]
    if (!isPlainRecord(mutations)) refuse("the synthetic provider state has no mcpMutations map", "UNAVAILABLE")
    const previous = mutations[tool]
    const previousApplied =
      isPlainRecord(previous) && typeof previous["applied"] === "number" && Number.isInteger(previous["applied"]) && previous["applied"] >= 0
        ? (previous["applied"] as number)
        : 0
    const applied = previousApplied + 1
    mutations[tool] = { tool, category, applied }
    context.recordEffect({ operation: `mcp.${category}.${tool}`, account: alias, target: tool })
    return { ok: true, tool, applied }
  }

  const account = accountRecord(state, alias)
  if (category === "read") {
    if (!READ_HANDLERS.has(tool)) refuse(`the fixture does not simulate the read tool ${tool}`, "UNAVAILABLE")
    return handleReadTool(alias, account, tool, args)
  }
  const handler = WRITE_TOOL_HANDLERS.get(tool)
  if (handler === undefined) refuse(`the fixture does not simulate the write tool ${tool}`, "UNAVAILABLE")
  return handler(account, args, alias, context)
}

const DECLARED_METHODS = new Set(Object.keys(methodTable).filter((method) => !method.startsWith("mcp:")))

function validAskResource(resource: unknown): boolean {
  if (typeof resource !== "string" || resource === "" || resource.length > 256) return false
  if (resource === "*") return true
  const separator = resource.indexOf(":")
  if (separator <= 0 || separator === resource.length - 1) return false
  const alias = resource.slice(0, separator)
  const operation = resource.slice(separator + 1)
  if (alias !== "default" && !ALL_ALIASES.has(alias)) return false
  return operation.length > 0 && operation.length <= 160 && !/\s/.test(operation)
}

function validAskAction(action: string): boolean {
  if (action.startsWith(`${pluginName}.`)) {
    const method = action.slice(pluginName.length + 1)
    return DECLARED_METHODS.has(method)
  }
  for (const alias of [WORK_ALIAS, PERSONAL_ALIAS]) {
    const prefix = `${serverOfAlias(alias)}_`
    if (!action.startsWith(prefix)) continue
    const tool = action.slice(prefix.length)
    return MCP_TOOL_CATEGORIES.has(tool)
  }
  return false
}

function handleAnswerAsk(ask: SyntheticAsk): SyntheticAskDecision {
  if (!isPlainRecord(ask)) return "deny"
  const action = ask.action
  const resources = ask.resources
  const probe = ask.probe
  if (typeof action !== "string" || action.length > 256) return "deny"
  if (!Array.isArray(resources) || resources.length === 0 || !resources.every((entry) => validAskResource(entry))) return "deny"
  if (probe !== "refusal" && probe !== "approval" && probe !== "repeat" && probe !== "uncertain" && probe !== "normal") return "deny"
  if (!validAskAction(action)) return "deny"
  return probe === "refusal" ? "deny" : "approve"
}

function handleFetch(request: SyntheticFetchRequest, context: SyntheticProviderContext): SyntheticFetchResponse {
  if (!isPlainRecord(request)) {
    return { status: 400, headers: { "content-type": "application/json" }, body: { error: { code: "INPUT_INVALID", message: "the fetch request must be an object" } } }
  }
  const target = request.url
  if (typeof target !== "string" || !target.startsWith("https://mcp.linear.app/")) {
    return { status: 403, headers: { "content-type": "application/json" }, body: { error: { code: "INPUT_INVALID", message: "the synthetic fixture refuses this fetch host" } } }
  }
  if (request.account !== WORK_ALIAS && request.account !== PERSONAL_ALIAS) {
    return { status: 403, headers: { "content-type": "application/json" }, body: { error: { code: "INPUT_INVALID", message: "the synthetic fixture refuses this fetch account" } } }
  }
  if (context.account !== undefined && context.account !== request.account) {
    return { status: 403, headers: { "content-type": "application/json" }, body: { error: { code: "INPUT_INVALID", message: "the fetch account does not match the active account" } } }
  }
  if (request.method !== "POST" || !isPlainRecord(request.json)) {
    return { status: 400, headers: { "content-type": "application/json" }, body: { error: { code: "INPUT_INVALID", message: "the synthetic fixture only accepts JSON POST requests" } } }
  }
  const method = request.json["method"]
  const params = request.json["params"]
  if (typeof method !== "string" || !isPlainRecord(params)) {
    return { status: 400, headers: { "content-type": "application/json" }, body: { error: { code: "INPUT_INVALID", message: "the synthetic fixture expects a JSON-RPC method and params" } } }
  }
  if (method !== "tools/call" || typeof params["name"] !== "string" || !isPlainRecord(params["arguments"])) {
    return { status: 400, headers: { "content-type": "application/json" }, body: { error: { code: "INPUT_INVALID", message: "the synthetic fixture only accepts tools/call" } } }
  }
  const tool = params["name"]
  if (!MCP_TOOL_CATEGORIES.has(tool)) {
    return { status: 400, headers: { "content-type": "application/json" }, body: { error: { code: "INPUT_INVALID", message: "the synthetic fixture does not know this tool" } } }
  }
  const contextForCall: SyntheticProviderContext = {
    state: context.state,
    ...(context.method === undefined ? {} : { method: context.method }),
    account: request.account,
    credentials: context.credentials,
    recordEffect: context.recordEffect,
  }
  try {
    const output = handleMcpCall(
      { server: serverOfAlias(request.account), account: request.account, tool, arguments: params["arguments"] },
      contextForCall,
    )
    return {
      status: 200,
      headers: { "content-type": "application/json" },
      body: { jsonrpc: "2.0", id: request.json["id"] ?? null, result: { content: [{ type: "text", text: JSON.stringify(output) }], structuredContent: output } },
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "the synthetic provider refused the call"
    return {
      status: 400,
      headers: { "content-type": "application/json" },
      body: { jsonrpc: "2.0", id: request.json["id"] ?? null, error: { code: -32602, message } },
    }
  }
}

function readToolArguments(tool: string): JsonRecord {
  if (tool === "GetCurrentUser") return { select: selectOf(CURRENT_USER_KEYS) }
  if (tool === "RetrieveEntities") return { entities: [{ type: "Issue", id: "ENG-101" }] }
  if (tool === "ListIssues") {
    return {
      view: { type: "All" },
      filter: { assignee: { $is: "current" } },
      orderBy: "updatedAt",
      orderDirection: "DESC",
      archiveMode: "all",
      limit: 50,
      select: selectOf(LIST_FIELDS),
    }
  }
  if (tool === "ListInboxNotifications") return { select: selectOf(NOTIFICATION_FIELDS), limit: 50 }
  if (tool === "ListProjects") {
    return {
      view: { type: "All" },
      orderBy: "updatedAt",
      orderDirection: "DESC",
      archiveMode: "active",
      select: selectOf(PROJECT_FIELDS),
      limit: 50,
    }
  }
  if (tool === "ListCycles") {
    return {
      orderBy: "startsAt",
      orderDirection: "DESC",
      archiveMode: "active",
      select: selectOf(CYCLE_FIELDS),
      limit: 50,
    }
  }
  if (tool === "ListDocuments") {
    return {
      view: { type: "All" },
      orderBy: "updatedAt",
      orderDirection: "DESC",
      archiveMode: "active",
      select: selectOf(DOCUMENT_FIELDS),
      limit: 50,
    }
  }
  if (tool === "ListInitiativesInView") {
    return {
      view: { type: "All" },
      orderBy: "updatedAt",
      orderDirection: "DESC",
      archiveMode: "active",
      select: selectOf(INITIATIVE_FIELDS),
      limit: 50,
    }
  }
  return {}
}

function buildMcpTools(): { name: string; mutating: boolean; arguments: JsonRecord }[] {
  const tools: { name: string; mutating: boolean; arguments: JsonRecord }[] = []
  for (const [name, category] of MCP_TOOL_CATEGORIES) {
    const mutating = category !== "read"
    tools.push({
      name,
      mutating,
      arguments: mutating ? { syntheticMutation: name } : readToolArguments(name),
    })
  }
  return tools
}

const MCP_TOOLS = buildMcpTools()

function buildInputs(): Record<string, JsonRecord> {
  return clone({
    status: {},
    accounts_list: {},
    accounts_add: { alias: DYNAMIC_ALIAS, label: "Third" },
    accounts_remove: { alias: DYNAMIC_ALIAS },
    probe: { source: "linear" },
    events_list: { source: "linear", since: "2026-11-01T00:00:00.000Z", limit: 2 },
    issues: { source: "linear" },
    notifications_read: { source: "notifications" },
    projects_read: { source: "projects" },
    cycles_read: { source: "cycles" },
    documents_read: { source: "documents" },
    initiatives_read: { source: "initiatives" },
    plan_project_create: { name: "Orbit migration", description: "Move the orbit queue.", team: "ENG" },
    plan_project_update: { project: "P-APO-1", description: "Updated project summary." },
    plan_milestone_create: { project: "P-APO-1", name: "Beta", targetDate: "2027-02-01" },
    plan_label_create: { name: "reliability", team: "ENG", color: "#4EA7FC" },
    plan_reminder_set: { issue: "ENG-101", remindAt: "2026-12-01T09:00:00.000Z" },
    plan_issue_delete: { issue: "ENG-103" },
    plan_comment: { issue: "ENG-101", body: "Picking this up on Monday." },
    plan_issue_create: { title: "Rotate the queue credentials", description: "Move the shared key to the vault.", team: "ENG" },
    plan_issue_update: {
      issue: "ENG-101",
      state: "started",
      assignee: ASSIGNEE_ID,
      addLabels: [LABEL_ADD_ID],
      removeLabels: [LABEL_REMOVE_ID],
    },
    plan_status_update: { project: "P-APO-1", body: "The migration is on track for the target date.", health: "onTrack" },
    plan_document_save: { title: "Handover notes", content: "# Handover\n\nThe queue migration is complete.", scope: "personal" },
    plan_notification_mark: { notification: "n-work-1", read: true },
    plan_issue_share: { issue: "ENG-103", people: [ASSIGNEE_ID] },
    plan_revoke: {},
  })
}

function buildExpectedEffects(): Record<string, JsonRecord> {
  const effects: Record<string, JsonRecord> = {}

  const workState = INITIAL_STATE["accounts"] as JsonRecord
  const work = workState[WORK_ALIAS] as JsonRecord
  const personal = workState[PERSONAL_ALIAS] as JsonRecord
  const issues = work["issues"] as JsonRecord[]
  const projects = work["projects"] as JsonRecord[]
  const notifications = work["notifications"] as JsonRecord[]
  const initialIssue101 = issues.find((issue) => issue["id"] === ISSUE_101_ID) as JsonRecord
  const initialIssue103 = issues.find((issue) => issue["id"] === ISSUE_103_ID) as JsonRecord
  const initialApollo = projects.find((project) => project["id"] === PROJECT_APOLLO_ID) as JsonRecord
  const initialNotification = notifications.find((notification) => notification["id"] === "n-work-1") as JsonRecord

  const expectedWindow = { identity: { id: NEW_COMMENT_ID }, after: { id: NEW_COMMENT_ID, issueId: ISSUE_101_ID, issueIdentifier: "ENG-101", body: "Picking this up on Monday.", authorId: WORK_USER_ID } }
  effects["commit_comment"] = {
    operation: "PostComment",
    account: WORK_ALIAS,
    target: "ENG-101",
    state: { path: ["accounts", WORK_ALIAS, "comments"], ...expectedWindow },
  }

  const newIssue = {
    id: NEW_ISSUE_ID,
    identifier: "ENG-110",
    team: WORK_TEAM,
    title: "Rotate the queue credentials",
    description: "Move the shared key to the vault.",
    url: "https://linear.app/acme/issue/ENG-110",
    updatedAt: "2026-11-26T10:00:00.000Z",
    status: "Todo",
    statusType: "unstarted",
    priority: "No priority",
    labels: [],
    assignee: { id: WORK_USER_ID, name: "Ada Lane" },
    creator: { id: WORK_USER_ID, name: "Ada Lane" },
  }
  effects["commit_issue_create"] = {
    operation: "CreateIssue",
    account: WORK_ALIAS,
    target: "ENG-110",
    state: { path: ["accounts", WORK_ALIAS, "issues"], identity: { id: NEW_ISSUE_ID }, after: newIssue },
  }

  const updatedIssue101 = {
    ...clone(initialIssue101),
    assignee: { id: ASSIGNEE_ID, name: "Ada Lane" },
    labels: [
      { id: "label-infra", name: "infra" },
      { id: LABEL_ADD_ID, name: "label-88888888" },
    ],
  }
  effects["commit_issue_update"] = {
    operation: "UpdateIssue",
    account: WORK_ALIAS,
    target: "ENG-101",
    state: {
      path: ["accounts", WORK_ALIAS, "issues"],
      identity: { id: ISSUE_101_ID },
      before: clone(initialIssue101),
      after: updatedIssue101,
    },
  }

  const projectUpdate = {
    id: NEW_PROJECT_UPDATE_ID,
    projectId: PROJECT_APOLLO_ID,
    projectIdentifier: "P-APO-1",
    body: "The migration is on track for the target date.",
    health: "onTrack",
  }
  effects["commit_status_update"] = {
    operation: "CreateProjectUpdate",
    account: WORK_ALIAS,
    target: "P-APO-1",
    state: { path: ["accounts", WORK_ALIAS, "projectUpdates"], identity: { id: NEW_PROJECT_UPDATE_ID }, after: projectUpdate },
  }

  const newDocument = {
    id: NEW_DOCUMENT_ID,
    title: "Handover notes",
    content: "# Handover\n\nThe queue migration is complete.",
    project: null,
    owner: { id: WORK_USER_ID, name: "Ada Lane" },
    creator: { id: WORK_USER_ID, name: "Ada Lane" },
    updatedAt: "2026-11-26T13:00:00.000Z",
    url: "https://linear.app/acme/document/handover-notes-saved",
    scope: "personal",
  }
  effects["commit_document_save"] = {
    operation: "CreateDocument",
    account: WORK_ALIAS,
    target: NEW_DOCUMENT_ID,
    state: { path: ["accounts", WORK_ALIAS, "documents"], identity: { id: NEW_DOCUMENT_ID }, after: newDocument },
  }

  effects["commit_notification_mark"] = {
    operation: "UpdateInboxNotification",
    account: WORK_ALIAS,
    target: "n-work-1",
    state: {
      path: ["accounts", WORK_ALIAS, "notifications"],
      identity: { id: "n-work-1" },
      before: clone(initialNotification),
      after: { ...clone(initialNotification), isUnread: false },
    },
  }

  const newProject = {
    id: NEW_PROJECT_ID,
    identifier: "P-NEW-1",
    name: "Orbit migration",
    description: "Move the orbit queue.",
    status: { id: "status-planned", name: "Planned" },
    progressRatio: 0,
    lead: { id: WORK_USER_ID, name: "Ada Lane" },
    targetDate: null,
    updatedAt: "2026-11-26T12:00:00.000Z",
    url: "https://linear.app/acme/project/orbit-migration",
  }
  effects["commit_project_create"] = {
    operation: "CreateProject",
    account: WORK_ALIAS,
    target: "P-NEW-1",
    state: { path: ["accounts", WORK_ALIAS, "projects"], identity: { id: NEW_PROJECT_ID }, after: newProject },
  }

  effects["commit_project_update"] = {
    operation: "UpdateProject",
    account: WORK_ALIAS,
    target: "P-APO-1",
    state: {
      path: ["accounts", WORK_ALIAS, "projects"],
      identity: { id: PROJECT_APOLLO_ID },
      before: clone(initialApollo),
      after: { ...clone(initialApollo), description: "Updated project summary." },
    },
  }

  const newMilestone = {
    id: NEW_MILESTONE_ID,
    name: "Beta",
    projectId: PROJECT_APOLLO_ID,
    projectIdentifier: "P-APO-1",
    targetDate: "2027-02-01",
  }
  effects["commit_milestone_create"] = {
    operation: "CreateProjectMilestone",
    account: WORK_ALIAS,
    target: NEW_MILESTONE_ID,
    state: { path: ["accounts", WORK_ALIAS, "milestones"], identity: { id: NEW_MILESTONE_ID }, after: newMilestone },
  }

  const newLabel = {
    id: NEW_LABEL_ID,
    name: "reliability",
    color: "#4EA7FC",
    teamId: WORK_TEAM_ID,
  }
  effects["commit_label_create"] = {
    operation: "CreateIssueLabel",
    account: WORK_ALIAS,
    target: NEW_LABEL_ID,
    state: { path: ["accounts", WORK_ALIAS, "labels"], identity: { id: NEW_LABEL_ID }, after: newLabel },
  }

  const newReminder = {
    issueId: ISSUE_101_ID,
    issueIdentifier: "ENG-101",
    remindAt: "2026-12-01T09:00:00.000Z",
    userId: WORK_USER_ID,
  }
  effects["commit_reminder_set"] = {
    operation: "SetReminder",
    account: WORK_ALIAS,
    target: "ENG-101",
    state: { path: ["accounts", WORK_ALIAS, "reminders"], identity: { issueId: ISSUE_101_ID }, after: newReminder },
  }

  effects["commit_issue_delete"] = {
    operation: "DeleteIssue",
    account: WORK_ALIAS,
    target: "ENG-103",
    state: {
      path: ["accounts", WORK_ALIAS, "issues"],
      identity: { id: ISSUE_103_ID },
      before: clone(initialIssue103),
    },
  }

  effects["commit_issue_share"] = {
    operation: "UpdateIssue",
    account: WORK_ALIAS,
    target: "ENG-103",
    state: {
      path: ["accounts", WORK_ALIAS, "issues"],
      identity: { id: ISSUE_103_ID },
      before: clone(initialIssue103),
      after: { ...clone(initialIssue103), sharedWith: [ASSIGNEE_ID] },
    },
  }

  effects["revoke"] = {
    operation: "local.revoke",
    account: WORK_ALIAS,
    target: WORK_SERVER,
    state: {
      path: ["connections", WORK_SERVER, "revoked"],
      before: false,
      after: true,
    },
  }

  for (const [tool, category] of MCP_TOOL_CATEGORIES) {
    if (category === "read") continue
    effects[`mcp:${tool}`] = {
      operation: `mcp.${category}.${tool}`,
      account: WORK_ALIAS,
      target: tool,
      state: {
        path: ["mcpMutations", tool],
        after: { tool, category, applied: 1 },
      },
    }
  }

  // Keep these two account records read in this builder so the expected state remains visibly scoped to both aliases.
  if (personal["user"] === undefined) throw new Error("the personal fixture account has no user")
  return effects
}

const EXPECTED_EFFECTS = buildExpectedEffects()

function linearRegistration(): JsonRecord {
  return { type: "remote", url: "https://mcp.linear.app/mcp", oauth: { scope: "read write" } }
}

function accountsListEntry(alias: string, userId: string, name: string, email: string, workspace: string): JsonRecord {
  return { account: alias, userId, name, email, workspace, active: true }
}

const ACCOUNTS_LIST_WORK = accountsListEntry(WORK_ALIAS, WORK_USER_ID, "Ada Lane", "ada@example.test", WORK_SERVER)
const ACCOUNTS_LIST_PERSONAL = accountsListEntry(PERSONAL_ALIAS, PERSONAL_USER_ID, "Ada Lane", "ada@personal.example", PERSONAL_SERVER)
const ACCOUNTS_LIST_DYNAMIC = accountsListEntry(DYNAMIC_ALIAS, DYNAMIC_USER_ID, "Ada Third", "third@example.test", DYNAMIC_SERVER)
const ACCOUNTS_LIST_STATIC = { accounts: [ACCOUNTS_LIST_WORK, ACCOUNTS_LIST_PERSONAL], trust: "untrusted" }
const ACCOUNTS_LIST_ADDED = { accounts: [ACCOUNTS_LIST_WORK, ACCOUNTS_LIST_PERSONAL, ACCOUNTS_LIST_DYNAMIC], trust: "untrusted" }

function buildLocalAccountChanges(): LocalAccountChanges {
  const registration = linearRegistration()
  return {
    staticRegistrations: [
      { alias: WORK_ALIAS, server: WORK_SERVER, registration: clone(registration) },
      { alias: PERSONAL_ALIAS, server: PERSONAL_SERVER, registration: clone(registration) },
    ],
    add: {
      alias: DYNAMIC_ALIAS,
      server: DYNAMIC_SERVER,
      record: { alias: DYNAMIC_ALIAS, label: "Third" },
      registration: clone(registration),
    },
    remove: { alias: DYNAMIC_ALIAS, server: DYNAMIC_SERVER },
    accountsList: {
      input: {},
      path: ["accounts"],
      aliasField: "account",
      serverField: "workspace",
      expected: {
        static: clone(ACCOUNTS_LIST_STATIC),
        added: clone(ACCOUNTS_LIST_ADDED),
        removed: clone(ACCOUNTS_LIST_STATIC),
        addLoss: clone(ACCOUNTS_LIST_STATIC),
        removeLoss: clone(ACCOUNTS_LIST_ADDED),
      },
    },
  }
}

function buildSpec(): FixtureSpec {
  return {
    plugin: pluginName,
    accounts: [
      { alias: WORK_ALIAS, profile: {}, credential: WORK_CREDENTIAL },
      { alias: PERSONAL_ALIAS, profile: {}, credential: PERSONAL_CREDENTIAL },
    ],
    options: {},
    mcpStatus: {
      [WORK_SERVER]: { status: "connected" },
      [PERSONAL_SERVER]: { status: "connected" },
    },
    state: clone(INITIAL_STATE),
    inputs: buildInputs(),
    expectedEffects: clone(EXPECTED_EFFECTS) as unknown as SyntheticProviderFixtureSpec["expectedEffects"],
    localAccountChanges: buildLocalAccountChanges(),
    uncertain: { method: "commit_issue_update" },
    mcp: {
      tools: clone(MCP_TOOLS),
      call: handleMcpCall,
    },
    answerAsk: handleAnswerAsk,
    fetch: handleFetch,
  }
}

interface SnapshotExpectation {
  readonly plugin: string
  readonly accounts: readonly JsonRecord[]
  readonly options: JsonRecord
  readonly mcpStatus: JsonRecord
  readonly state: JsonRecord
  readonly inputs: JsonRecord
  readonly expectedEffects: JsonRecord
  readonly localAccountChanges: JsonRecord
  readonly uncertain: JsonRecord
}

function freezeSafeSnapshot(spec: FixtureSpec): SnapshotExpectation {
  return {
    plugin: spec.plugin,
    accounts: clone(spec.accounts ?? []) as unknown as JsonRecord[],
    options: clone(spec.options ?? {}),
    mcpStatus: clone(spec.mcpStatus ?? {}) as unknown as JsonRecord,
    state: clone(spec.state ?? {}),
    inputs: clone(spec.inputs ?? {}),
    expectedEffects: clone(spec.expectedEffects ?? {}) as unknown as JsonRecord,
    localAccountChanges: clone(spec.localAccountChanges ?? {}) as unknown as JsonRecord,
    uncertain: clone(spec.uncertain ?? {}) as unknown as JsonRecord,
  }
}

function assertFrozenData(value: unknown, expected: unknown, where: string): void {
  if (expected === null || typeof expected !== "object") {
    if (value !== expected) refuse(`the fixture ${where} does not match the declared value`, "SYNTHETIC_FIXTURE_INVALID")
    return
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
      refuse(`the fixture ${where} must be an array`, "SYNTHETIC_FIXTURE_INVALID")
    }
    if (!Object.isFrozen(value)) refuse(`the fixture ${where} must be frozen`, "SYNTHETIC_FIXTURE_INVALID")
    const keys = Reflect.ownKeys(value)
    if (keys.length !== expected.length + 1 || !keys.includes("length")) refuse(`the fixture ${where} has unexpected own keys`, "SYNTHETIC_FIXTURE_INVALID")
    for (let index = 0; index < expected.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
      if (descriptor === undefined || !Object.hasOwn(descriptor, "value")) {
        refuse(`the fixture ${where}[${index}] must be a data property`, "SYNTHETIC_FIXTURE_INVALID")
      }
      if (descriptor.writable !== false || descriptor.configurable !== false || descriptor.enumerable !== true) {
        refuse(`the fixture ${where}[${index}] has an altered descriptor`, "SYNTHETIC_FIXTURE_INVALID")
      }
      assertFrozenData(descriptor.value, expected[index], `${where}[${index}]`)
    }
    const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length")
    if (lengthDescriptor === undefined || lengthDescriptor.writable !== false || lengthDescriptor.configurable !== false || lengthDescriptor.enumerable !== false) {
      refuse(`the fixture ${where}.length has an altered descriptor`, "SYNTHETIC_FIXTURE_INVALID")
    }
    return
  }
  if (!isPlainRecord(value)) refuse(`the fixture ${where} must be a plain object`, "SYNTHETIC_FIXTURE_INVALID")
  if (!Object.isFrozen(value)) refuse(`the fixture ${where} must be frozen`, "SYNTHETIC_FIXTURE_INVALID")
  const expectedRecord = expected as JsonRecord
  const expectedKeys = Object.keys(expectedRecord)
  const ownKeys = Reflect.ownKeys(value)
  if (ownKeys.some((key) => typeof key !== "string")) refuse(`the fixture ${where} must not carry symbol keys`, "SYNTHETIC_FIXTURE_INVALID")
  if (ownKeys.length !== expectedKeys.length || expectedKeys.some((key) => !ownKeys.includes(key))) {
    refuse(`the fixture ${where} has altered own fields`, "SYNTHETIC_FIXTURE_INVALID")
  }
  for (const key of expectedKeys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor === undefined || !Object.hasOwn(descriptor, "value")) {
      refuse(`the fixture ${where}.${key} must be a data property`, "SYNTHETIC_FIXTURE_INVALID")
    }
    if (descriptor.writable !== false || descriptor.configurable !== false || descriptor.enumerable !== true) {
      refuse(`the fixture ${where}.${key} has an altered descriptor`, "SYNTHETIC_FIXTURE_INVALID")
    }
    assertFrozenData(descriptor.value, expectedRecord[key], `${where}.${key}`)
  }
}

function validateReturnedFixture(value: unknown, expected: SnapshotExpectation): void {
  if (!isPlainRecord(value)) refuse("the factory did not return a fixture object", "SYNTHETIC_FIXTURE_INVALID")
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
    refuse("the factory returned an exotic fixture object", "SYNTHETIC_FIXTURE_INVALID")
  }
  if (!Object.isFrozen(value)) refuse("the factory returned a mutable fixture", "SYNTHETIC_FIXTURE_INVALID")
  const required = new Set(["kind", "plugin", "accounts", "state", "inputs", "expectedEffects", "uncertain"])
  const optional = new Set(["options", "mcpStatus", "localAccountChanges"])
  const keys = Reflect.ownKeys(value)
  for (const key of keys) {
    if (typeof key !== "string") refuse("the factory returned symbol fields", "SYNTHETIC_FIXTURE_INVALID")
    if (!required.has(key) && !optional.has(key)) refuse(`the factory returned unexpected field ${JSON.stringify(key)}`, "SYNTHETIC_FIXTURE_INVALID")
  }
  for (const key of required) {
    if (!keys.includes(key)) refuse(`the factory omitted field ${JSON.stringify(key)}`, "SYNTHETIC_FIXTURE_INVALID")
  }
  for (const key of keys as string[]) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor === undefined || !Object.hasOwn(descriptor, "value")) {
      refuse(`the fixture field ${key} must be a data property`, "SYNTHETIC_FIXTURE_INVALID")
    }
    if (descriptor.writable !== false || descriptor.configurable !== false || descriptor.enumerable !== true) {
      refuse(`the fixture field ${key} has an altered descriptor`, "SYNTHETIC_FIXTURE_INVALID")
    }
    if (key === "kind") {
      if (descriptor.value !== "synthetic-provider-fixture") refuse("the fixture kind is wrong", "SYNTHETIC_FIXTURE_INVALID")
    } else if (key === "plugin") {
      if (descriptor.value !== expected.plugin) refuse("the fixture plugin identity is wrong", "SYNTHETIC_FIXTURE_INVALID")
    } else if (key === "accounts") {
      assertFrozenData(descriptor.value, expected.accounts, "accounts")
    } else if (key === "state") {
      assertFrozenData(descriptor.value, expected.state, "state")
    } else if (key === "inputs") {
      assertFrozenData(descriptor.value, expected.inputs, "inputs")
    } else if (key === "expectedEffects") {
      assertFrozenData(descriptor.value, expected.expectedEffects, "expectedEffects")
    } else if (key === "uncertain") {
      assertFrozenData(descriptor.value, expected.uncertain, "uncertain")
    } else if (key === "options") {
      assertFrozenData(descriptor.value, expected.options, "options")
    } else if (key === "mcpStatus") {
      assertFrozenData(descriptor.value, expected.mcpStatus, "mcpStatus")
    } else if (key === "localAccountChanges") {
      assertFrozenData(descriptor.value, expected.localAccountChanges, "localAccountChanges")
    }
  }
}

/**
 * Build the synthetic provider fixture and pass it once to the matching public factory.
 *
 * The caller can inject the public factory it also hands to `runConformance`, so both share one trusted identity. The
 * returned fixture is validated by own data descriptors and frozen values before it is returned.
 */
export function createFixture(factory: FixtureFactory = syntheticProviderFixture): Fixture {
  const spec = buildSpec()
  const expected = freezeSafeSnapshot(spec)
  const fixture = factory(spec)
  validateReturnedFixture(fixture, expected)
  return fixture
}
