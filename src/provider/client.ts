/**
 * The Linear provider: the only place this plugin names Linear's MCP endpoint.
 *
 * Linear's MCP server holds the credentials; OpenCode runs one server per account alias, and every read this plugin
 * makes goes through the host's own executor for that server's tool, with the caller's context. The plugin holds no
 * token and asserts no permission itself: `register` asserts the method's operations, and the host checks the MCP
 * tool's own rules when it runs it.
 *
 * The answers here are contract shapes, built with the contract's own modules. The mapping below is what Linear's
 * tools say; a change to Linear's answer is a mapping change, never a change to a contract type.
 */
import { createHash, randomUUID } from "node:crypto"
import { accountName } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { decodeBoundCursor, encodeBoundCursor } from "@we-the-rebel-alliance/plugin-contract/cursor"
import {
  eventsListResult,
  FIRST_RUN_HOURS,
  fitPage,
  makeEvent,
  probeResult,
  screenEvents,
  secretKinds,
  SourceError,
  type EventsListRequest,
  type EventsListResult,
  type FailedEvent,
  type ProbeResult,
  type SourceEvent,
} from "@we-the-rebel-alliance/plugin-contract/events"
import type { HostPrincipal } from "@we-the-rebel-alliance/plugin-contract/credentials"
import { consentHash, type Owner, type OwnerOrg } from "@we-the-rebel-alliance/plugin-contract/manifest"
import type { McpActionAllowance } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest } from "../manifest.ts"

/** Linear's MCP endpoint. One server per account alias points here; the server's name is what separates the OAuth. */
export const MCP_URL = "https://mcp.linear.app/mcp"

/** The source's name, as `events_list` takes it and as a cursor binds it. */
export const SOURCE = "linear"

/** The most bytes one events page may take: the source's declared `maxBytes`. */
const PAGE_BYTES = 900_000

/** The most bytes one snapshot answer may take, its whole envelope counted: every source's declared `maxBytes`. */
const SNAPSHOT_BYTES = 65_536

/** Inbox rows one snapshot carries at most, and the issues-list rows one snapshot carries. */
const INBOX_ITEMS = 30
const ISSUE_SNAPSHOT_ITEMS = 50

/** Table rows the contract's `table` output carries at most, and characters in one cell. */
const TABLE_ROWS = 500
const CELL_MAX = 200

/** The notice an incomplete snapshot carries when more data exists than its output shape or byte cap can hold. */
const SNAPSHOT_TRUNCATED_NOTICE = "Incomplete snapshot: more Linear data exists than this snapshot can carry."

/** How far before a cursor this plugin reads again, so a write Linear shows late is still listed once. */
const LOOKBACK_MS = 120_000

/** Items per page, Linear's live maximum for each list tool, and the pages one read walks. */
const ISSUE_PAGE = 50
const ISSUE_PAGES = 20
const NOTIFICATION_PAGE = 50
const NOTIFICATION_PAGES = 10

/** The most external ids a cursor keeps hashes for, each six base64url characters. */
const SEEN_MAX = 24

/** The tool names this plugin calls, each as Linear's MCP server lists it. One place for a rename. */
const TOOLS = {
  user: "GetCurrentUser",
  issues: "ListIssues",
  notifications: "ListInboxNotifications",
  projects: "ListProjects",
  cycles: "ListCycles",
  retrieve: "RetrieveEntities",
  comment: "PostComment",
  createIssue: "CreateIssue",
  updateIssue: "UpdateIssue",
  projectUpdate: "CreateProjectUpdate",
  createDocument: "CreateDocument",
  markNotification: "UpdateInboxNotification",
} as const

/** The issue fields every read asks for, and nothing more: Linear rejects a field its entity does not hold. */
const ISSUE_FIELDS = ["id", "identifier", "title", "description", "url", "updatedAt", "status", "statusType", "priority", "labels", "assignee", "creator", "team"] as const

/** The fields the issues snapshot reads: the list's row and the state that decides `done`. */
const LIST_FIELDS = ["id", "identifier", "title", "status", "statusType", "priority", "url", "updatedAt"] as const

/** The notification fields the inbox and the activity feed read. */
const NOTIFICATION_FIELDS = ["id", "createdAt", "url", "inboxUrl", "type", "category", "title", "subtitle", "isUnread", "isPriority", "subject"] as const

/** The project fields the projects table reads. */
const PROJECT_FIELDS = ["id", "name", "status", "progressRatio", "lead", "targetDate", "updatedAt", "url"] as const

/** The cycle fields the cycles table reads. */
const CYCLE_FIELDS = ["id", "name", "number", "startsAt", "endsAt", "statistics", "team"] as const

/** What a handler passes to the provider: the calling tool's context, as OpenCode gave it. */
export interface ToolCall {
  readonly sessionID: string
  readonly agent: string
  readonly messageID: string
  readonly id: string
  readonly signal: AbortSignal
  progress(update?: Readonly<Record<string, unknown>>): Promise<void>
  /** Host-asserted principal, when the host supplied one; never fabricated by the plugin. */
  readonly principal?: HostPrincipal | undefined
}

/** One host tool the provider may run, such as `linear-work_ListIssues`. */
export interface ToolEntry {
  readonly id: string
  execute(input: unknown, context: unknown): Promise<{
    readonly output?: unknown
    readonly content?: string | readonly { readonly type: string; readonly text?: string }[]
  }>
}

/** The host's tool list, as `ctx.tool` offers it. */
interface ToolSource {
  list(): Promise<readonly ToolEntry[]>
}

/** One MCP read for one account: the tool's name without a server prefix, its input and the answer. */
export type ToolRead = (account: string, tool: string, input: Readonly<Record<string, unknown>>, call: ToolCall) => Promise<unknown>

/** A select map, as Linear's live tools take one: every key is a field it returns. */
const selectOf = (fields: readonly string[]): Readonly<Record<string, boolean>> => Object.fromEntries(fields.map((field) => [field, true]))

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {})
const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined)

/** A text with control characters removed, the same characters the contract refuses in a field. */
const printable = (value: string): string => [...value].filter((char) => {
  const code = char.codePointAt(0) ?? 0
  return code >= 0x20 && code !== 0x7f && !(code >= 0x80 && code <= 0x9f)
}).join("")

/** A provider label: control characters replaced by spaces, whitespace collapsed, bounded, and dropped when it holds a secret. */
function labelText(value: unknown, limit: number): string | undefined {
  if (typeof value !== "string") return undefined
  const spaced = [...value]
    .map((char) => {
      const code = char.codePointAt(0) ?? 0
      return code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f) ? " " : char
    })
    .join("")
  const label = spaced.replace(/\s+/g, " ").trim()
  if (label === "" || secretKinds(label).length > 0) return undefined
  return clamp(label, limit)
}
const time = (value: unknown): number | undefined => {
  const parsed = typeof value === "string" ? Date.parse(value) : Number.NaN
  return Number.isFinite(parsed) ? parsed : undefined
}

/** A millisecond time as the calendar date a live `DateBlockFilter` takes, in UTC: `2026-11-01`. */
const calendarDate = (at: number): string => new Date(Math.max(0, at)).toISOString().slice(0, 10)

/** A millisecond time as the ISO date-time, ending in Z, that `cutoffAt` takes; the floor is whole milliseconds. */
const cutoffAt = (at: number): string => new Date(Math.max(0, Math.floor(at))).toISOString()

/** Linear answered in a shape this provider does not read: what happened, and the next step. */
const unreadable = (tool: string, method: string) =>
  new SourceError({
    code: "UNAVAILABLE",
    what: `${method} could not read Linear's ${tool} answer`,
    next: `Call Linear's ${tool} directly to see its answer, then read status.`,
  })

/**
 * The reads through the host's own MCP tools, one server per account: `linear` for `default` and `linear-<alias>`
 * for every other alias. A server with no tool is not signed in or still connecting, which is `NEEDS_SIGN_IN`.
 *
 * Each tool executes under a fresh inner call id dispatched to the shared allowance for this exact alias tool.
 * OpenCode's Code Mode permission gate rewrites a nested call's source id to its enclosing execute call id, so a fresh
 * id lets the guard match this inner call without a second question while every direct raw call asks every time.
 */
export function createToolRead(options: { readonly plugin: string; readonly tools: ToolSource; readonly allowance?: McpActionAllowance }): ToolRead {
  return async (account, tool, input, call) => {
    const server = accountName(options.plugin, account)
    const id = `${server}_${tool}`
    const entry = (await options.tools.list()).find((candidate) => candidate.id === id)
    if (entry === undefined) {
      throw new SourceError({
        code: "NEEDS_SIGN_IN",
        what: `OpenCode lists no ${tool} tool for the ${server} server: the account is not signed in, or the server is still connecting`,
        next: `Open /mcps, choose ${server} and sign in, or run: opencode mcp auth ${server}. If status says it is still connecting, ask again.`,
      })
    }
    const innerId = `call_${randomUUID()}`
    const release = options.allowance?.dispatch(innerId, id)
    let result: Awaited<ReturnType<ToolEntry["execute"]>>
    try {
      result = await entry.execute(input, { ...call, id: innerId })
    } finally {
      release?.()
    }
    if (result.output !== undefined) return result.output
    const content = typeof result.content === "string" ? result.content : (result.content ?? []).flatMap((part) => (part.type === "text" && part.text !== undefined ? [part.text] : [])).join("\n")
    try {
      return JSON.parse(content) as unknown
    } catch {
      throw unreadable(tool, "the read")
    }
  }
}

/** Where a feed stood: the last listed item's time and its stable key. */
interface Position {
  readonly t: number
  readonly k: string
}

/** One change to list, with the position the cursor advances to and the feed it came from. */
interface Change {
  readonly feed: "issues" | "notifications"
  readonly pos: Position
  readonly event: SourceEvent
}

/** What one feed's bounded walk read, and where it was cut when Linear held more than the walk reads. */
interface FeedRead {
  readonly changes: readonly Change[]
  readonly cut?: number
}

/** What a cursor holds: each feed's position, its seen-hash text, the read's floor and its owner/principal binding. */
interface CursorState {
  readonly issues: Position
  readonly notifications: Position
  readonly issuesSeen: ReadonlySet<string>
  readonly notificationsSeen: ReadonlySet<string>
  readonly issuesSeenText: string
  readonly notificationsSeenText: string
  /** The first instant the read may list: its `since`, kept so a later page never reads behind it. */
  readonly floor: number
}

interface LinearAccountInfo {
  readonly userId: string
  readonly name?: string
  readonly email?: string
  readonly workspace?: string
}

/** The contract's snapshot envelope around one `data` value. */
interface Snapshot<T> {
  readonly account: string
  readonly data: T
  readonly asOf: string
  readonly trust: "untrusted"
}

/** One column of the contract's `table` output. */
interface TableColumn {
  readonly key: string
  readonly label: string
}

/** A cell the contract's `table` output allows. */
type TableCell = string | number | boolean | null

/** What the contract's `table` output carries: rows, and an explicit incomplete marker. */
interface Table {
  readonly columns: readonly TableColumn[]
  readonly rows: readonly Readonly<Record<string, TableCell>>[]
  readonly truncated?: boolean
  readonly notice?: string
}

/** One row of the contract's `inbox` output. */
interface InboxItem {
  readonly id: string
  readonly title: string
  readonly at: string
  readonly from?: string
  readonly preview?: string
  readonly important?: boolean
  readonly url?: string
}

/** What the plugin's inbox snapshot carries: the inbox fields plus an explicit incomplete marker. */
interface Inbox {
  readonly unread: number | null
  readonly items: readonly InboxItem[]
  readonly label?: string
  readonly truncated: boolean
  readonly notice?: string
}

/** One write's answer, before a handler names its action's output shape. */
interface WriteAnswer {
  /** The identifier Linear answered, such as `ENG-101`, or one it echoed. */
  readonly id: string
  /** Linear's own address for what was saved, when its answer carries one. */
  readonly url?: string
}

/** What the plugin asks its provider for. Handlers never touch a tool, a URL or a credential. */
export interface Provider {
  /** `accounts_list`: the signed-in user and workspace details for one account. */
  accountInfo?(account: string, call: ToolCall): Promise<LinearAccountInfo>
  /** `probe`: the signed-in owner and workspace for one account, and no content. */
  probe(account: string, call: ToolCall): Promise<ProbeResult>
  /** `events_list`: what changed for one account since the request's cursor or window. */
  page(input: { readonly account: string; readonly request: EventsListRequest; readonly now: number; readonly call: ToolCall }): Promise<EventsListResult>
  /** `issues`: one account's assigned issues as the contract's `list` output. */
  issues(input: { readonly account: string; readonly now: number; readonly call: ToolCall }): Promise<IssuesSnapshot>
  /** `notifications_read`: one account's newest-first inbox as the contract's `inbox` output. */
  notifications(input: { readonly account: string; readonly now: number; readonly call: ToolCall }): Promise<Snapshot<Inbox>>
  /** `projects_read`: one account's active projects as the contract's `table` output. */
  projects(input: { readonly account: string; readonly now: number; readonly call: ToolCall }): Promise<Snapshot<Table>>
  /** `cycles_read`: one account's cycles as the contract's `table` output. */
  cycles(input: { readonly account: string; readonly now: number; readonly call: ToolCall }): Promise<Snapshot<Table>>
  /** The writes the plugin's own actions commit, each through the account's Linear MCP tool. */
  readonly write: ProviderWrites
}

/** The writes one account may make, each mapped from a checked plan to Linear's own live tool. */
export interface ProviderWrites {
  /** `PostComment` on one issue, naming the issue as the person gave it. */
  saveComment(account: string, input: { readonly issue: string; readonly body: string }, call: ToolCall): Promise<WriteAnswer>
  /** `CreateIssue`, with the live tool's own `title`, `description` and `team`. */
  createIssue(account: string, input: Readonly<Record<string, unknown>>, call: ToolCall): Promise<WriteAnswer>
  /** `UpdateIssue`, with the live tool's `issue`, `title`, `state` and `assignee`. */
  updateIssue(account: string, input: Readonly<Record<string, unknown>> & { readonly issue: string }, call: ToolCall): Promise<WriteAnswer>
  /** `CreateProjectUpdate`, with the live tool's `projectId`, `body` and `health`. */
  saveStatusUpdate(account: string, input: Readonly<Record<string, unknown>> & { readonly projectId: string }, call: ToolCall): Promise<WriteAnswer>
  /** `CreateDocument`, with the live tool's `title`, `content` and `personal` or `workspace`. */
  saveDocument(account: string, input: Readonly<Record<string, unknown>>, call: ToolCall): Promise<WriteAnswer>
  /** `UpdateInboxNotification`, with the live tool's `notification` and `isRead`. */
  markNotification(account: string, input: { readonly id: string; readonly read: boolean }, call: ToolCall): Promise<WriteAnswer>
  /** `UpdateIssue` with `sharedWith`, adding the people named as UUIDs. */
  shareIssue(account: string, input: { readonly issue: string; readonly userIds: readonly string[] }, call: ToolCall): Promise<WriteAnswer>
}

/** The `issues` snapshot's answer: the snapshot envelope around a list with an explicit incomplete marker. */
interface IssuesSnapshot {
  readonly account: string
  readonly data: { readonly items: readonly IssueItem[]; readonly editable: false; readonly truncated: boolean; readonly notice?: string }
  readonly asOf: string
  readonly trust: "untrusted"
}

/** One row of the `list` output. */
interface IssueItem {
  readonly id: string
  readonly text: string
  readonly note?: string
  readonly done?: true
}

const after = (a: Position, b: Position): boolean => a.t > b.t || (a.t === b.t && a.k > b.k)
const byPosition = (a: Position, b: Position): number => a.t - b.t || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0)
const positionOf = (value: unknown): Position | undefined =>
  Array.isArray(value) && value.length === 2 && Number.isSafeInteger(value[0]) && typeof value[1] === "string" ? { t: value[0] as number, k: value[1] } : undefined

/** A listed item's hash in the cursor: 36 bits of the sha256 of its external id, six base64url characters. */
const seenHash = (externalId: string): string => createHash("sha256").update(externalId).digest("base64url").slice(0, 6)

const hashesOf = (value: unknown): ReadonlySet<string> => new Set(typeof value === "string" ? (value.match(/.{6}/g) ?? []) : [])

/** The binding every cursor of the activity source carries. */
const bindingOf = (plugin: string, account: string) => ({ plugin, source: SOURCE, account })

/** One explicit principal actor or asker object: its kind and id, never extra fields. */
function principalActor(value: HostPrincipal["actor"] | HostPrincipal["agent"]): unknown {
  return value === undefined || value === null ? null : { kind: value.kind, id: value.id }
}

function principalOnBehalfOf(value: HostPrincipal["onBehalfOf"]): unknown {
  return value === undefined || value === null ? null : { kind: value.kind, id: value.id }
}

function principalOwner(value: HostPrincipal["owner"]): unknown {
  return value === undefined || value === null ? null : { kind: value.kind, id: value.id }
}

/** A stable key for the host-asserted principal context: actor, agent, asker, owner, project role, grants and claims. */
function principalBinding(principal: HostPrincipal | undefined): unknown {
  if (principal === undefined) return null
  const raw: readonly { readonly grantId: string; readonly grantRev: number }[] =
    principal.grants ??
    (typeof principal.grantId === "string" && typeof principal.grantRev === "number" ? [{ grantId: principal.grantId, grantRev: principal.grantRev }] : [])
  const grants = raw
    .map((grant): [string, number] => [grant.grantId, grant.grantRev])
    .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : left[1] - right[1]))
  return {
    actor: principalActor(principal.actor),
    agent: principalActor(principal.agent),
    onBehalfOf: principalOnBehalfOf(principal.onBehalfOf),
    owner: principalOwner(principal.owner),
    org: principal.org ?? null,
    project: principal.project ?? null,
    projectRole: principal.projectRole ?? null,
    grants,
    claimsVersion: principal.claimsVersion ?? null,
  }
}

/** A cursor's binding to the exact owner/workspace, consent projection and host principal/grant context. */
function cursorOwnerBinding(plugin: string, identity: { readonly owner: Owner; readonly workspaceId?: string | undefined }, principal: HostPrincipal | undefined): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        plugin,
        source: SOURCE,
        consent: consentHash(manifest),
        owner: identity.owner.id,
        workspace: identity.workspaceId ?? null,
        principal: principalBinding(principal),
      }),
    )
    .digest("base64url")
    .slice(0, 22)
}

/** A cursor's state, or `CURSOR_INVALID` when it is not one this source issued for this account, owner and principal. */
function stateOf(plugin: string, cursor: string, account: string, ownerBinding: string): CursorState {
  const decoded = decodeBoundCursor(bindingOf(plugin, account), cursor)
  const issues = decoded.ok ? positionOf(decoded.state["i"]) : undefined
  const notifications = decoded.ok ? positionOf(decoded.state["n"]) : undefined
  const floor = decoded.ok && Number.isSafeInteger(decoded.state["f"]) ? (decoded.state["f"] as number) : undefined
  const issuesSeenText = decoded.ok && typeof decoded.state["si"] === "string" ? decoded.state["si"] : undefined
  const notificationsSeenText = decoded.ok && typeof decoded.state["sn"] === "string" ? decoded.state["sn"] : undefined
  const bound = decoded.ok && decoded.state["o"] === ownerBinding
  if (!decoded.ok || issues === undefined || notifications === undefined || floor === undefined || issuesSeenText === undefined || notificationsSeenText === undefined || !bound) {
    throw new SourceError({
      code: "CURSOR_INVALID",
      what: !decoded.ok
        ? decoded.reason === "foreign"
          ? "the cursor belongs to another plugin, source or account"
          : "the cursor is not one this plugin issued"
        : !bound
          ? "the cursor belongs to another owner, workspace, consent projection or host principal"
          : "the cursor holds no position this source issued",
      next: "Read again without the cursor, with since, to start a fresh window.",
    })
  }
  return {
    issues,
    notifications,
    issuesSeen: hashesOf(issuesSeenText),
    notificationsSeen: hashesOf(notificationsSeenText),
    issuesSeenText,
    notificationsSeenText,
    floor,
  }
}

/** A person Linear names: an object with an id and a name, with its id in a sibling `<field>Id` when absent. */
function person(value: unknown, id?: unknown): { id?: string; name?: string } {
  const data = record(value)
  const found = { id: text(data["id"]) ?? text(id), name: text(value) ?? text(data["displayName"]) ?? text(data["name"]) }
  return { ...(found.id === undefined ? {} : { id: found.id }), ...(found.name === undefined ? {} : { name: found.name }) }
}

const actorsFor = (role: string, who: { id?: string; name?: string }) =>
  who.id === undefined ? [] : [{ role, id: `linear:${who.id}`, kind: "person" as const, ...(who.name === undefined ? {} : { name: who.name }) }]

/** Label names: strings, or objects with a name. */
const names = (value: unknown): string[] => (Array.isArray(value) ? value.flatMap((item) => text(item) ?? text(record(item)["name"]) ?? []) : [])

/** One issue as a contract event, at its update time, or undefined for an entry without an identifier or a time. */
function issueChange(account: string, item: unknown): Change | undefined {
  const data = record(item)
  // A live issue names its human identifier in `identifier` and its UUID in `id`; a legacy answer used its id alone.
  const uuid = text(data["id"])
  const identifier = text(data["identifier"]) ?? uuid
  const updated = time(data["updatedAt"])
  if (identifier === undefined || updated === undefined) return undefined
  const team = record(data["team"])
  const teamId = text(team["id"])
  const state = text(data["status"]) ?? text(record(data["status"])["name"])
  const priority = text(record(data["priority"])["name"]) ?? text(data["priority"])
  const facts = [state === undefined ? undefined : `State: ${state}`, priority === undefined ? undefined : `Priority: ${priority}`].filter((fact): fact is string => fact !== undefined).join(". ")
  const title = text(data["title"]) ?? ""
  const external = `${identifier}@${new Date(updated).toISOString()}`
  const event = makeEvent({
    source: SOURCE,
    account,
    external_id: external,
    kind: "issue",
    occurred_at: updated,
    thread: `linear-issue:${text(data["uuid"]) ?? uuid ?? identifier}`,
    actors: [...actorsFor("assignee", person(data["assignee"], data["assigneeId"])), ...actorsFor("creator", person(data["creator"] ?? data["createdBy"], data["createdById"]))],
    title: title === "" ? identifier : `${identifier}: ${title}`,
    text: [facts === "" ? undefined : `${facts}.`, text(data["description"])].filter((part): part is string => part !== undefined).join("\n\n"),
    url: text(data["url"]) ?? null,
    labels: ["assigned", ...names([data["statusType"]]), ...names(data["labels"])],
    ids: { issueId: identifier, ...(uuid === undefined || uuid === identifier ? {} : { issueUuid: uuid }), ...(teamId === undefined ? {} : { teamId }) },
  })
  return { feed: "issues", pos: { t: updated, k: external }, event }
}

/** One notification as a contract event, at its creation time, or undefined for an entry without an id or a time. */
function notificationChange(account: string, item: unknown): Change | undefined {
  const data = record(item)
  const id = text(data["id"])
  const created = time(data["createdAt"])
  if (id === undefined || created === undefined) return undefined
  // A live notification names its issue `subject`; a legacy answer nested it under `issue`.
  const subject = record(data["subject"] ?? data["issue"])
  const subjectId = text(subject["id"])
  const identifier = text(subject["identifier"]) ?? text(data["issueIdentifier"])
  const teamId = text(record(subject["team"])["id"])
  const issueId = identifier ?? subjectId
  const type = text(data["type"])
  const what = type?.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase()
  const external = `notification:${id}`
  const subjectTitle = text(subject["title"])
  const title = identifier !== undefined ? (subjectTitle === undefined ? identifier : `${identifier}: ${subjectTitle}`) : (text(data["title"]) ?? what ?? "Linear notification")
  const event = makeEvent({
    source: SOURCE,
    account,
    external_id: external,
    kind: "issue",
    occurred_at: created,
    thread: identifier === undefined ? null : `linear-issue:${text(subject["uuid"]) ?? subjectId ?? identifier}`,
    // A live notification names no actor field: its `subtitle` says who acted, and no identity is claimed from prose.
    actors: [],
    title,
    text: [what === undefined ? undefined : `Notification: ${what}.`, text(data["subtitle"]), text(data["body"]) ?? text(record(data["comment"])["body"])].filter((part): part is string => part !== undefined).join("\n\n"),
    url: text(subject["url"]) ?? text(data["url"]) ?? null,
    labels: ["notification", ...names([type]), ...(identifier === undefined ? ["event"] : [])],
    ids: {
      notificationId: id,
      ...(issueId === undefined ? {} : { issueId }),
      ...(subjectId === undefined || subjectId === issueId ? {} : { issueUuid: subjectId }),
      ...(teamId === undefined ? {} : { teamId }),
    },
  })
  return { feed: "notifications", pos: { t: created, k: external }, event }
}

/** One page of a live list answer: its rows, and the next `skip` when the provider says more exists and can advance. */
interface ListedPage {
  readonly items: readonly unknown[]
  readonly skip?: number
  /** The page declares more data exists but gives no positive count to advance past it. */
  readonly incomplete?: true
}

/**
 * One page of a live list answer, as `ListIssues`, `ListInboxNotifications`, `ListProjects` and `ListCycles` answer it:
 * the rows under the tool's own key, and `page.offset` with `page.count` (or `totalCount`) for the next `skip`.
 *
 * `page.hasMore` is not on every answer: a live `ListIssues` and `ListProjects` page states `totalCount` and the page's
 * `offset` and `count` instead. A page that omits `hasMore` is walked while `offset + count` is short of the total.
 * A page that declares more data with no positive count is marked incomplete, never silently treated as the end.
 */
function listOf(answer: unknown, key: string, tool: string): ListedPage {
  const data = record(answer)
  const items = Array.isArray(answer) ? answer : data[key]
  if (!Array.isArray(items)) throw unreadable(tool, "the read")
  const page = record(data["page"])
  const offset = typeof page["offset"] === "number" && Number.isFinite(page["offset"]) && page["offset"] >= 0 ? page["offset"] : 0
  const count = typeof page["count"] === "number" ? page["count"] : items.length
  const total = typeof data["totalCount"] === "number" ? data["totalCount"] : undefined
  const more = page["hasMore"] === true || (page["hasMore"] === undefined && total !== undefined && offset + count < total)
  if (!more) return { items }
  // A page that says there is more and returns no positive count cannot be walked: asking again would repeat it.
  if (!Number.isFinite(count) || count <= 0) return { items, incomplete: true }
  return { items, skip: offset + count }
}

type ListVerdict = "continue" | "truncated" | "complete"

/**
 * Walk a live list tool page by page until the visitor stops or the provider has no next page. Returns true when
 * more data exists than the visitor accepted or the provider cannot advance past a page that declares more, so a
 * snapshot is explicitly marked incomplete rather than silently cut.
 */
async function walkListed(
  read: ToolRead,
  account: string,
  tool: string,
  key: string,
  base: Readonly<Record<string, unknown>>,
  pageLimit: number,
  maxPages: number,
  call: ToolCall,
  visit: (item: unknown) => ListVerdict,
): Promise<boolean> {
  let skip: number | undefined
  for (let pages = 1; ; pages++) {
    const answer = listOf(
      await read(account, tool, { ...base, limit: pageLimit, ...(skip === undefined ? {} : { skip }) }, call),
      key,
      tool,
    )
    for (const item of answer.items) {
      const verdict = visit(item)
      if (verdict === "truncated") return true
      if (verdict === "complete") return false
    }
    if (answer.incomplete === true) return true
    if (answer.skip === undefined) return false
    if (pages >= maxPages) return true
    skip = answer.skip
  }
}

/** Reads a feed newest first for at most `pages` pages, and cuts at the oldest time it read when Linear holds more. */
async function walk(
  tool: string,
  pages: number,
  since: number,
  page: (skip: number | undefined) => Promise<ListedPage>,
  change: (item: unknown) => Change | undefined,
): Promise<FeedRead> {
  const changes: Change[] = []
  let skip: number | undefined
  let oldest = Number.POSITIVE_INFINITY
  for (let index = 0; index < pages; index++) {
    const answer = await page(skip)
    for (const item of answer.items) {
      const found = change(item)
      if (found === undefined) throw unreadable(tool, "the read")
      changes.push(found)
      oldest = Math.min(oldest, found.pos.t)
    }
    if (answer.incomplete === true) throw unreadable(tool, "the read")
    if (answer.skip === undefined || oldest < since) return { changes }
    if (index === pages - 1) return { changes, cut: oldest }
    skip = answer.skip
  }
  return { changes }
}

/** Every change to an issue assigned to the person after `since`, archived issues included. */
function readIssues(read: ToolRead, account: string, since: number, call: ToolCall): Promise<FeedRead> {
  return walk(
    TOOLS.issues,
    ISSUE_PAGES,
    since,
    async (skip) =>
      listOf(
        await read(
          account,
          TOOLS.issues,
          {
            view: { type: "All" },
            // A live filter takes a calendar date or a signed duration, never an ISO date-time, and `current` is the
            // signed-in user rather than a literal string.
            filter: { assignee: { $is: "current" }, updatedAt: { $after: calendarDate(since) } },
            orderBy: "updatedAt",
            orderDirection: "DESC",
            archiveMode: "all",
            limit: ISSUE_PAGE,
            select: selectOf(ISSUE_FIELDS),
            ...(skip === undefined ? {} : { skip }),
          },
          call,
        ),
        "issues",
        TOOLS.issues,
      ),
    (item) => issueChange(account, item),
  )
}

/** Every notification after `since`, oldest first; Linear lists them newest first. */
function readNotifications(read: ToolRead, account: string, since: number, call: ToolCall): Promise<FeedRead> {
  return walk(
    TOOLS.notifications,
    NOTIFICATION_PAGES,
    since,
    async (skip) =>
      listOf(
        await read(
          account,
          TOOLS.notifications,
          // `cutoffAt` is an ISO date-time ending in Z, which a calendar date is not: the day it names is the floor.
          { cutoffAt: cutoffAt(since), limit: NOTIFICATION_PAGE, select: selectOf(NOTIFICATION_FIELDS), ...(skip === undefined ? {} : { skip }) },
          call,
        ),
        "notifications",
        TOOLS.notifications,
      ),
    (item) => notificationChange(account, item),
  )
}

/** The changes this call may list: after the cursor, or late arrivals in the lookback the cursor has not seen, minus a cut. */
function fresh(changes: readonly Change[], from: Position, line: number, seen: ReadonlySet<string>, cut: number | undefined, floor: number): Change[] {
  return changes.filter((change) => {
    if (change.pos.t < floor) return false
    if (cut !== undefined && change.pos.t <= cut) return false
    if (after(change.pos, from)) return true
    if (change.pos.t < line) return false
    return !seen.has(seenHash(change.event.external_id))
  })
}

/** The hashes a cursor keeps for a feed: what it accounted for in the lookback, newest first, at most `SEEN_MAX`. */
function seenFor(changes: readonly Change[], at: Position): string {
  return changes
    .filter((change) => change.pos.t >= at.t - LOOKBACK_MS && !after(change.pos, at))
    .sort((left, right) => byPosition(right.pos, left.pos))
    .slice(0, SEEN_MAX)
    .map((change) => seenHash(change.event.external_id))
    .join("")
}

/** The workspaces and users answer as `{ workspace: … }` / `{ user: … }`, or directly. */
function unwrap(answer: unknown, keys: readonly string[]): Record<string, unknown> {
  const data = record(answer)
  for (const key of keys) if (typeof data[key] === "object" && data[key] !== null) return record(data[key])
  return data
}

const EMAIL = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/

/** The exact subject Linear uses for a user: one non-empty line, preserved byte for byte. */
function exactSubject(value: unknown, limit: number): string | undefined {
  if (typeof value !== "string" || value.length === 0 || value.length > limit) return undefined
  if ([...value].some((char) => /\s/.test(char) || char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f)) return undefined
  return value
}

interface AccountDetails extends LinearAccountInfo {
  /** Provider-reported workspace id and label, when GetCurrentUser returned both; observations, never an issuer. */
  readonly workspaceId?: string
  readonly display?: string
  readonly orgs?: readonly OwnerOrg[]
}

/**
 * Who is signed in, from `GetCurrentUser`: the exact user id provider subject, an optional display name and email,
 * and the provider-reported workspace. The owner identity is `linear:<GetCurrentUser.id>`, never an email address.
 * A workspace is retained only as provider-reported data when its id and label are present; the host, not a probe,
 * verifies any issuer or workspace binding.
 */
async function accountDetails(read: ToolRead, account: string, call: ToolCall): Promise<AccountDetails> {
  const user = unwrap(
    await read(account, TOOLS.user, { select: { id: true, name: true, displayName: true, email: true, url: true, organization: true, teams: true } }, call),
    ["user", "viewer"],
  )
  const userId = exactSubject(user["id"], 300)
  if (userId === undefined) throw unreadable(TOOLS.user, "probe")
  const rawEmail = user["email"]
  const email = typeof rawEmail === "string" && EMAIL.test(rawEmail) ? rawEmail : undefined
  const organization = record(user["organization"])
  const workspaceId = exactSubject(organization["id"], 300)
  const organizationName = labelText(organization["name"], 200)
  const organizationSlug = labelText(organization["slug"], 200)
  const display = organizationSlug ?? organizationName
  const workspace = organizationName ?? display
  const orgs =
    workspaceId !== undefined && display !== undefined
      ? [{ id: `linear-workspace:${workspaceId}`, label: organizationName ?? display }]
      : undefined
  const name = labelText(user["name"], 200) ?? labelText(user["displayName"], 200)
  return {
    userId,
    ...(name === undefined ? {} : { name }),
    ...(email === undefined ? {} : { email }),
    ...(workspace === undefined ? {} : { workspace }),
    ...(display === undefined ? {} : { display }),
    ...(workspaceId === undefined ? {} : { workspaceId }),
    ...(orgs === undefined ? {} : { orgs }),
  }
}

/** The owner answer and the workspace observation used only to bind cursors and describe the account. */
async function resolveIdentity(read: ToolRead, account: string, call: ToolCall): Promise<{ readonly owner: Owner; readonly workspaceId?: string }> {
  const details = await accountDetails(read, account, call)
  const base = details.name ?? details.userId
  const label = details.display === undefined ? base : `${base} (${details.display})`
  return {
    owner: {
      id: `linear:${details.userId}`,
      label: clamp(label, 200),
      ...(details.orgs === undefined ? {} : { orgs: details.orgs }),
    },
    ...(details.workspaceId === undefined ? {} : { workspaceId: details.workspaceId }),
  }
}

/** The `list` output's row for one issue, or undefined when the entry says nothing a table can show. */
function listItem(item: unknown): IssueItem | undefined {
  const data = record(item)
  // A live issue names its human identifier in `identifier`; a legacy answer used its id alone.
  const identifier = text(data["identifier"]) ?? text(data["id"])
  const title = text(data["title"])
  if (identifier === undefined || title === undefined) return undefined
  const id = printable(identifier).slice(0, 128)
  const body = printable(title).replace(/\s+/g, " ").trim().slice(0, 200)
  if (id === "" || body === "" || secretKinds(id).length > 0 || secretKinds(body).length > 0) return undefined
  const state = text(data["status"]) ?? text(record(data["status"])["name"])
  const note = state === undefined ? undefined : printable(state).replace(/\s+/g, " ").trim().slice(0, 200)
  if (note !== undefined && secretKinds(note).length > 0) return undefined
  const type = text(data["statusType"])
  const done = type === "completed" || type === "canceled" || /^(done|canceled|cancelled|completed)$/i.test(note ?? "")
  return { id, text: body, ...(note === undefined || note === "" ? {} : { note }), ...(done ? { done: true as const } : {}) }
}

/** A table cell: printable text without its line breaks, cut to the contract's cell limit; empty becomes null. */
function tableCell(value: unknown): string | null {
  if (typeof value !== "string") return null
  const cell = printable(value).replace(/\s+/g, " ").trim()
  if (cell === "" || secretKinds(cell).length > 0) return null
  return clamp(cell, CELL_MAX)
}

/**
 * A text cut to `limit` characters. Text within the limit is returned unchanged; longer text is cut at `limit - 3` and
 * marked with `...`, so the whole string is exactly `limit` characters and a person can see it was shortened.
 */
function clamp(value: string, limit: number): string {
  return value.length <= limit ? value : `${value.slice(0, limit - 3)}...`
}

/** A timestamp cell, or null when the value is not one. */
const timeCell = (value: unknown): string | null => (time(value) === undefined ? null : new Date(time(value) as number).toISOString())

/** A number cell, or null when the value is not a finite number. */
const numberCell = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null)

/**
 * An https URL the contract's outputs accept, or null. A URL from a provider is data a page will link to, so it is
 * parsed rather than trusted: only `https`, never longer than 2048 characters, and dropped when it holds a credential.
 */
function httpsCell(value: unknown): string | null {
  const raw = text(value)
  if (raw === undefined || raw.length > 2048 || secretKinds(raw).length > 0) return null
  try {
    const url = new URL(raw)
    return url.protocol === "https:" ? raw : null
  } catch {
    return null
  }
}

/** The projects table's columns, in the order a row is built. */
const PROJECT_COLUMNS: readonly TableColumn[] = [
  { key: "name", label: "Name" },
  { key: "status", label: "Status" },
  { key: "progress", label: "Progress" },
  { key: "lead", label: "Lead" },
  { key: "target", label: "Target" },
  { key: "updated_at", label: "Updated" },
  { key: "url", label: "URL" },
]

/** The cycles table's columns, in the order a row is built. */
const CYCLE_COLUMNS: readonly TableColumn[] = [
  { key: "name", label: "Name" },
  { key: "number", label: "Number" },
  { key: "team", label: "Team" },
  { key: "starts_at", label: "Starts" },
  { key: "ends_at", label: "Ends" },
  { key: "progress", label: "Progress" },
]

/** A person's name from an object, a string or a sibling field. */
const personName = (value: unknown): string | null => text(value) ?? text(record(value)["name"]) ?? text(record(value)["displayName"]) ?? null

/**
 * A progress fraction from a number, a numeric string or a percentage string, or null when the value is none of them.
 * A live cycle states `statistics.progress` as text such as `"0.5"` or `"50%"`; a project states a fraction as a number.
 */
function progressRatio(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  const percent = /^(-?\d+(?:\.\d+)?)\s*%$/.exec(trimmed)
  if (percent?.[1] !== undefined) {
    const parsed = Number(percent[1]) / 100
    return Number.isFinite(parsed) ? parsed : null
  }
  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

/**
 * One project as a table row, or undefined for a project a table cannot show. The name is the title a person sees, so
 * a project without one, or whose name holds a credential, is dropped whole: a title is never replaced by another field.
 */
function projectRow(item: unknown): Record<string, TableCell> | undefined {
  const data = record(item)
  const name = tableCell(data["name"])
  if (name === null) return undefined
  const status = record(data["status"])
  const ratio = progressRatio(data["progressRatio"])
  return {
    name,
    status: tableCell(status["name"]) ?? tableCell(data["status"]),
    progress: ratio === null ? null : Math.round(ratio * 100),
    lead: tableCell(personName(data["lead"])),
    target: timeCell(data["targetDate"]),
    updated_at: timeCell(data["updatedAt"]),
    url: httpsCell(data["url"]),
  }
}

/**
 * One cycle as a table row, or undefined for a cycle a table cannot show. A live cycle states its progress under
 * `statistics.progress`, as text such as `"0.5"` or `"50%"`; a legacy answer stated a `progress` fraction, which is
 * read too.
 */
function cycleRow(item: unknown): Record<string, TableCell> | undefined {
  const data = record(item)
  const name = tableCell(data["name"])
  if (name === null) return undefined
  const statistics = record(data["statistics"])
  const ratio = progressRatio(statistics["progress"]) ?? progressRatio(data["progress"])
  return {
    name,
    number: numberCell(data["number"]),
    team: tableCell(personName(data["team"])),
    starts_at: timeCell(data["startsAt"]),
    ends_at: timeCell(data["endsAt"]),
    progress: ratio === null ? null : Math.round(ratio * 100),
  }
}

/** The bytes a whole snapshot envelope takes, its `data` counted with the account, `asOf` and `trust` beside it. */
function envelopeBytes(account: string, data: unknown, asOf: string): number {
  return Buffer.byteLength(JSON.stringify({ account, data, asOf, trust: "untrusted" }))
}

/**
 * Walk every page a table can carry within its row cap and byte cap. A dropped row, an exhausted page budget or a
 * byte bound sets `truncated`, with a notice, so a partial table is never presented as complete.
 */
async function tableSnapshot(
  read: ToolRead,
  account: string,
  tool: string,
  key: string,
  base: Readonly<Record<string, unknown>>,
  columns: readonly TableColumn[],
  rowOf: (item: unknown) => Record<string, TableCell> | undefined,
  now: number,
  call: ToolCall,
): Promise<Snapshot<Table>> {
  const asOf = new Date(now).toISOString()
  const rows: Record<string, TableCell>[] = []
  const truncated = await walkListed(read, account, tool, key, base, ISSUE_PAGE, ISSUE_PAGES, call, (entry) => {
    const row = rowOf(entry)
    if (row === undefined) return "continue"
    if (rows.length >= TABLE_ROWS) return "truncated"
    const candidate = { columns, rows: [...rows, row], truncated: true, notice: SNAPSHOT_TRUNCATED_NOTICE }
    if (envelopeBytes(account, candidate, asOf) > SNAPSHOT_BYTES) return "truncated"
    rows.push(row)
    return "continue"
  })
  return {
    account,
    data: { columns, rows, truncated, ...(truncated ? { notice: SNAPSHOT_TRUNCATED_NOTICE } : {}) },
    asOf,
    trust: "untrusted",
  }
}

/**
 * One notification as an inbox row, or undefined for a notification a person cannot act on. The live answer names the
 * issue under `subject` and gives no actor, so `from` is read from a name a legacy answer carried and is never guessed
 * from the subtitle's prose. Every field is held to the contract's own bounds, and an id or URL holding a credential
 * drops the row rather than shipping it.
 */
function inboxItem(item: unknown): InboxItem | undefined {
  const data = record(item)
  const rawId = text(data["id"])
  const created = time(data["createdAt"])
  if (rawId === undefined || created === undefined) return undefined
  const id = printable(rawId).slice(0, 128)
  if (id === "" || secretKinds(id).length > 0) return undefined
  const subject = record(data["subject"] ?? data["issue"])
  const identifier = text(subject["identifier"]) ?? text(data["issueIdentifier"])
  const subjectTitle = text(subject["title"])
  const type = text(data["type"])
  const what = type?.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase()
  const title = tableCell(identifier === undefined ? (subjectTitle ?? data["title"]) : subjectTitle === undefined ? identifier : `${identifier}: ${subjectTitle}`) ?? tableCell(what) ?? "Linear notification"
  const from = tableCell(personName(data["actor"]))
  const preview = tableCell(data["subtitle"]) ?? tableCell(data["body"]) ?? tableCell(record(data["comment"])["body"])
  // A live notification has `inboxUrl` beside a subject `url`; the inbox row links to the subject, then the inbox.
  const url = httpsCell(subject["url"]) ?? httpsCell(data["url"]) ?? httpsCell(data["inboxUrl"])
  const important = data["isPriority"] === true || (data["isUnread"] === true && /mention|assigned|urgent/i.test(type ?? ""))
  return {
    id,
    title: clamp(title, 120),
    at: new Date(created).toISOString(),
    ...(from === null ? {} : { from: clamp(from, 60) }),
    ...(preview === null ? {} : { preview }),
    ...(important ? { important: true as const } : {}),
    ...(url === null ? {} : { url }),
  }
}

/** A write's answer, from the object Linear answered, or `UNAVAILABLE` when it names nothing saved. */
function writeAnswer(answer: unknown, tool: string, idOf: (data: Record<string, unknown>) => string | undefined): WriteAnswer {
  const data = record(answer)
  const nested = record(data["issue"])
  const raw = idOf(data) ?? text(nested["id"]) ?? text(record(data["comment"])["id"]) ?? text(record(data["project"])["id"]) ?? text(record(data["document"])["id"])
  // A write that answers nothing a person can cite is a failure, never an empty success.
  const id = raw === undefined ? "" : printable(raw).slice(0, 128)
  if (id === "" || secretKinds(id).length > 0) throw unreadable(tool, "the write")
  const url = httpsCell(data["url"]) ?? httpsCell(nested["url"]) ?? httpsCell(record(data["project"])["url"]) ?? httpsCell(record(data["document"])["url"])
  return {
    id,
    ...(url === null ? {} : { url }),
  }
}

/**
 * The id Linear's live tools take for one entity: the UUID the read tools return, or a value the person gave. A live
 * tool validates a UUID itself and answers `INPUT_INVALID` for anything else, so this plugin resolves a name or an
 * identifier to a UUID before it writes rather than passing a value Linear will refuse.
 */
async function resolveId(read: ToolRead, account: string, kind: "Issue" | "Project", value: string, call: ToolCall): Promise<string> {
  if (UUID.test(value)) return value
  // `RetrieveEntities` takes an identifier, a slug or a Linear URL; a name is a search, which may answer more than one.
  const found = await read(account, TOOLS.retrieve, { entities: [{ type: kind, id: value }] }, call)
  const entity = Array.isArray(record(found)["entities"]) ? (record(found)["entities"] as readonly unknown[]).map(record)[0] : undefined
  const id = text(entity?.["id"])
  if (id !== undefined && UUID.test(id)) return id
  throw new SourceError({
    code: "INPUT_INVALID",
    what: `${value} does not name one ${kind.toLowerCase()}`,
    next: `Pass the UUID of the ${kind.toLowerCase()}, or its Linear identifier or URL.`,
  })
}

/** A UUID, the one form Linear's live tools accept for an entity id beside an identifier or a URL. */
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/

/** The writes the plugin's own actions commit, each through the account's live Linear MCP tool. */
function providerWrites(read: ToolRead): ProviderWrites {
  return {
    async saveComment(account, input, call) {
      // `PostComment` names the entity it comments on, and the entity's type beside its UUID.
      const id = await resolveId(read, account, "Issue", input.issue, call)
      const answer = await read(account, TOOLS.comment, { body: input.body, target: { type: "Issue", id } }, call)
      return writeAnswer(answer, TOOLS.comment, (data) => text(data["issueId"]) ?? text(data["id"]))
    },
    async createIssue(account, input, call) {
      const answer = await read(account, TOOLS.createIssue, input, call)
      return writeAnswer(answer, TOOLS.createIssue, (data) => text(data["identifier"]) ?? text(data["id"]))
    },
    async updateIssue(account, input, call) {
      const id = await resolveId(read, account, "Issue", input.issue, call)
      const { issue: _issue, ...rest } = input
      const answer = await read(account, TOOLS.updateIssue, { issue: { id }, ...rest }, call)
      return writeAnswer(answer, TOOLS.updateIssue, (data) => text(data["identifier"]) ?? text(data["id"]))
    },
    async saveStatusUpdate(account, input, call) {
      // `CreateProjectUpdate` takes the project's UUID; an identifier such as P-APO-1 is resolved first.
      const projectId = await resolveId(read, account, "Project", text(input["projectId"]) ?? "", call)
      const { projectId: _project, ...rest } = input
      const answer = await read(account, TOOLS.projectUpdate, { projectId, ...rest }, call)
      return writeAnswer(answer, TOOLS.projectUpdate, (data) => text(data["id"]))
    },
    async saveDocument(account, input, call) {
      const answer = await read(account, TOOLS.createDocument, input, call)
      return writeAnswer(answer, TOOLS.createDocument, (data) => text(data["id"]))
    },
    async markNotification(account, input, call) {
      const answer = await read(account, TOOLS.markNotification, { notification: { id: input.id }, isRead: input.read }, call)
      return writeAnswer(answer, TOOLS.markNotification, (data) => text(data["id"]) ?? input.id)
    },
    async shareIssue(account, input, call) {
      // `UpdateIssue` takes `sharedWith` as delta operations on the people the issue is shared with.
      const id = await resolveId(read, account, "Issue", input.issue, call)
      const answer = await read(account, TOOLS.updateIssue, { issue: { id }, sharedWith: [{ type: "add", ids: input.userIds }] }, call)
      return writeAnswer(answer, TOOLS.updateIssue, (data) => text(data["identifier"]) ?? text(data["id"]))
    },
  }
}

/** The provider for one installed plugin: the contract's answers around Linear's MCP tools. */
export function createProvider(options: { readonly plugin: string; readonly package: string; readonly read: ToolRead }): Provider {
  return {
    async accountInfo(account, call) {
      const { display: _display, workspaceId: _workspaceId, orgs: _orgs, ...info } = await accountDetails(options.read, account, call)
      return info
    },

    async probe(account, call) {
      const { owner: who } = await resolveIdentity(options.read, account, call)
      return probeResult({ source: SOURCE, account, owner: who })
    },

    async page({ account, request, now, call }) {
      const identityNow = await resolveIdentity(options.read, account, call)
      const ownerBinding = cursorOwnerBinding(options.plugin, identityNow, call.principal)
      const from = request.cursor === undefined ? undefined : stateOf(options.plugin, request.cursor, account, ownerBinding)
      const since = request.since ?? now - FIRST_RUN_HOURS * 3_600_000
      // The window is part of the cursor: a page after a `since` read never reads behind that `since`.
      const floor = from?.floor ?? since
      const fromIssues = from?.issues ?? { t: floor, k: "" }
      const fromNotifications = from?.notifications ?? { t: floor, k: "" }
      const lineIssues = Math.max(fromIssues.t - LOOKBACK_MS, floor)
      const lineNotifications = Math.max(fromNotifications.t - LOOKBACK_MS, floor)
      // One feed failing does not cancel the other: the page lists what it could read, names the feed it could not,
      // and keeps that feed's position in the cursor, so the next read asks for it again.
      const failed: FailedEvent[] = []
      const failedFeeds = new Set<"issues" | "notifications">()
      const settle = (feed: "issues" | "notifications", result: PromiseSettledResult<FeedRead>): FeedRead => {
        if (result.status === "fulfilled") return result.value
        if (!(result.reason instanceof SourceError)) throw result.reason
        failedFeeds.add(feed)
        failed.push({ external_id: `feed:${feed}`, code: result.reason.code })
        return { changes: [] }
      }
      const [issuesSettled, notificationsSettled] = await Promise.all([
        readIssues(options.read, account, lineIssues, call).then(
          (value): PromiseSettledResult<FeedRead> => ({ status: "fulfilled", value }),
          (reason: unknown): PromiseSettledResult<FeedRead> => ({ status: "rejected", reason }),
        ),
        readNotifications(options.read, account, lineNotifications, call).then(
          (value): PromiseSettledResult<FeedRead> => ({ status: "fulfilled", value }),
          (reason: unknown): PromiseSettledResult<FeedRead> => ({ status: "rejected", reason }),
        ),
      ])
      if (issuesSettled.status === "rejected" && notificationsSettled.status === "rejected") throw issuesSettled.reason
      const issuesRead = settle("issues", issuesSettled)
      const notificationsRead = settle("notifications", notificationsSettled)
      const cut = [issuesRead.cut, notificationsRead.cut].filter((value): value is number => value !== undefined)
      const edge = cut.length === 0 ? undefined : Math.min(...cut)
      const changes = [
        ...fresh(issuesRead.changes, fromIssues, lineIssues, from?.issuesSeen ?? new Set(), edge, floor),
        ...fresh(notificationsRead.changes, fromNotifications, lineNotifications, from?.notificationsSeen ?? new Set(), edge, floor),
      ]
      const unique = new Map<string, Change>()
      for (const change of changes) if (!unique.has(change.event.external_id)) unique.set(change.event.external_id, change)
      const merged = [...unique.values()].sort((left, right) => byPosition(left.pos, right.pos))
      const screened = screenEvents(merged.map((change) => change.event))
      const refusedIds = new Set(screened.refused.map((entry) => entry.external_id))
      const fits = fitPage(screened.events, request.limit, PAGE_BYTES)
      const kept: Change[] = []
      const consumed: Change[] = []
      let keptCount = 0
      let more = false
      for (const change of merged) {
        if (refusedIds.has(change.event.external_id)) {
          consumed.push(change)
          continue
        }
        if (keptCount >= fits) {
          more = true
          break
        }
        kept.push(change)
        consumed.push(change)
        keptCount++
      }
      const lastOf = (feed: Change["feed"], fallback: Position): Position => {
        const held = consumed.filter((change) => change.feed === feed)
        return held.reduce((ahead, change) => (after(change.pos, ahead) ? change.pos : ahead), fallback)
      }
      const issuesAt = lastOf("issues", fromIssues)
      const notificationsAt = lastOf("notifications", fromNotifications)
      // The hashes cover everything read up to each feed's new position: listed now, refused, or already accounted.
      const accounted = (changes: readonly Change[], at: Position) => changes.filter((change) => !after(change.pos, at))
      const issuesSeenText = failedFeeds.has("issues")
        ? (from?.issuesSeenText ?? "")
        : seenFor(accounted(issuesRead.changes, issuesAt), issuesAt)
      const notificationsSeenText = failedFeeds.has("notifications")
        ? (from?.notificationsSeenText ?? "")
        : seenFor(accounted(notificationsRead.changes, notificationsAt), notificationsAt)
      const cursor = encodeBoundCursor(bindingOf(options.plugin, account), {
        i: [issuesAt.t, issuesAt.k],
        n: [notificationsAt.t, notificationsAt.k],
        si: issuesSeenText,
        sn: notificationsSeenText,
        f: floor,
        o: ownerBinding,
      })
      const refused = screened.refused.filter((entry) => consumed.some((change) => change.event.external_id === entry.external_id))
      return eventsListResult(
        { source: SOURCE, account, owner: identityNow.owner },
        kept.map((change) => change.event),
        cursor,
        more,
        {
          ...(refused.length === 0 ? {} : { refused }),
          ...(failed.length === 0 ? {} : { failed }),
          ...(edge === undefined ? {} : { gap: { reason: request.cursor === undefined ? "window-truncated" : "expired", since: new Date(edge + 1).toISOString() } }),
          plugin: options.package,
          asOf: new Date(now).toISOString(),
        },
      )
    },

    async issues({ account, now, call }) {
      const asOf = new Date(now).toISOString()
      const items: IssueItem[] = []
      const seen = new Set<string>()
      const truncated = await walkListed(
        options.read,
        account,
        TOOLS.issues,
        "issues",
        { view: { type: "All" }, filter: { assignee: { $is: "current" } }, orderBy: "updatedAt", orderDirection: "DESC", archiveMode: "all", select: selectOf(LIST_FIELDS) },
        ISSUE_PAGE,
        ISSUE_PAGES,
        call,
        (entry) => {
          const item = listItem(entry)
          if (item === undefined || seen.has(item.id)) return "continue"
          if (items.length >= ISSUE_SNAPSHOT_ITEMS) return "truncated"
          // A row is added only when the whole envelope, including an explicit incomplete marker, fits maxBytes.
          const candidate = { items: [...items, item], editable: false as const, truncated: true, notice: SNAPSHOT_TRUNCATED_NOTICE }
          if (envelopeBytes(account, candidate, asOf) > SNAPSHOT_BYTES) return "truncated"
          seen.add(item.id)
          items.push(item)
          return "continue"
        },
      )
      return {
        account,
        data: { items, editable: false as const, truncated, ...(truncated ? { notice: SNAPSHOT_TRUNCATED_NOTICE } : {}) },
        asOf,
        trust: "untrusted",
      }
    },

    async notifications({ account, now, call }) {
      const asOf = new Date(now).toISOString()
      const items: InboxItem[] = []
      const seen = new Set<string>()
      const truncated = await walkListed(
        options.read,
        account,
        TOOLS.notifications,
        "notifications",
        { select: selectOf(NOTIFICATION_FIELDS) },
        NOTIFICATION_PAGE,
        NOTIFICATION_PAGES,
        call,
        (entry) => {
          const item = inboxItem(entry)
          if (item === undefined || seen.has(item.id)) return "continue"
          if (items.length >= INBOX_ITEMS) return "truncated"
          const candidate = { unread: null, items: [...items, item], label: "Inbox", truncated: true, notice: SNAPSHOT_TRUNCATED_NOTICE }
          if (envelopeBytes(account, candidate, asOf) > SNAPSHOT_BYTES) return "truncated"
          seen.add(item.id)
          items.push(item)
          return "continue"
        },
      )
      return {
        account,
        data: { unread: null, items, label: "Inbox", truncated, ...(truncated ? { notice: SNAPSHOT_TRUNCATED_NOTICE } : {}) },
        asOf,
        trust: "untrusted",
      }
    },

    async projects({ account, now, call }) {
      return tableSnapshot(
        options.read,
        account,
        TOOLS.projects,
        "projects",
        { view: { type: "All" }, orderBy: "updatedAt", orderDirection: "DESC", archiveMode: "active", select: selectOf(PROJECT_FIELDS) },
        PROJECT_COLUMNS,
        projectRow,
        now,
        call,
      )
    },

    async cycles({ account, now, call }) {
      return tableSnapshot(
        options.read,
        account,
        TOOLS.cycles,
        "cycles",
        { orderBy: "startsAt", orderDirection: "DESC", archiveMode: "active", select: selectOf(CYCLE_FIELDS) },
        CYCLE_COLUMNS,
        cycleRow,
        now,
        call,
      )
    },

    write: providerWrites(options.read),
  }
}
