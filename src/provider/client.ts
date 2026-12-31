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
import { decodeBoundCursor, encodeBoundCursor, MAX_CURSOR_LENGTH } from "@we-the-rebel-alliance/plugin-contract/cursor"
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

/** Items per page, Linear's live maximum for each list tool, and the safety page caps for DESC walks and snapshots. */
const ISSUE_PAGE = 50
const ISSUE_PAGES = 20
const ISSUE_FEED_MAX_PAGES = 200
const NOTIFICATION_PAGE = 50
const NOTIFICATION_PAGES = 10
const NOTIFICATION_FEED_MAX_PAGES = 200

/** Milliseconds in one UTC calendar day, used to key same-day ASC skip bookmarks in cursors. */
const DAY_MS = 86_400_000

/** The most external ids a cursor keeps hashes for per feed when cursor byte budget allows, each six base64url characters. */
const SEEN_MAX = 80

/** Maximum Retry-After value we forward, in seconds (24 hours). */
const MAX_RETRY_AFTER_SEC = 86_400

/** The tool names this plugin calls, each as Linear's MCP server lists it. One place for a rename. */
const TOOLS = {
  user: "GetCurrentUser",
  issues: "ListIssues",
  notifications: "ListInboxNotifications",
  projects: "ListProjects",
  cycles: "ListCycles",
  documents: "ListDocuments",
  initiatives: "ListInitiativesInView",
  retrieve: "RetrieveEntities",
  comment: "PostComment",
  createIssue: "CreateIssue",
  updateIssue: "UpdateIssue",
  createProject: "CreateProject",
  updateProject: "UpdateProject",
  createMilestone: "CreateProjectMilestone",
  createIssueLabel: "CreateIssueLabel",
  reminder: "SetReminder",
  deleteIssue: "DeleteIssue",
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

/** The document fields the documents table reads. */
const DOCUMENT_FIELDS = ["id", "title", "project", "creator", "owner", "updatedAt", "url"] as const

/** The initiative fields the initiatives table reads. */
const INITIATIVE_FIELDS = ["id", "name", "status", "owner", "leadTeam", "targetDate", "updatedAt", "url"] as const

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
    readonly isError?: boolean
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

const LINEAR_SECRET = /lin_(?:api|oauth)_[A-Za-z0-9_-]+/i

/** A short, safe text fragment from an upstream error, with control characters removed and secrets dropped. */
function safeErrorHint(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  // Scan a bounded prefix wide enough to catch tokens that would intersect the returned 160-character hint.
  const sample = printable(value.slice(0, 1024)).replace(/\s+/g, " ").trim()
  if (sample === "" || LINEAR_SECRET.test(sample) || secretKinds(sample).length > 0) return undefined
  return clamp(sample, 160)
}

/** Read a header value case-insensitively from a Headers-like object or plain record. */
function readHeader(headers: unknown, name: string): unknown {
  if (typeof headers !== "object" || headers === null) return undefined
  let get: unknown
  try {
    get = (headers as { readonly get?: unknown }).get
  } catch {
    return undefined
  }
  if (typeof get === "function") {
    try {
      return (get as (key: string) => unknown).call(headers, name)
    } catch {
      return undefined
    }
  }
  const target = name.toLowerCase()
  try {
    for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
      if (key.toLowerCase() === target) return value
    }
  } catch {
    return undefined
  }
  return undefined
}

const MONTHS: Readonly<Record<string, number>> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
}

const IMF_DATE = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), (\d{2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT$/
const RFC850_DATE = /^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (\d{2})-(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2}) (\d{2}):(\d{2}):(\d{2}) GMT$/
const ASCTIME_DATE = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) ([ \d]\d) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/
const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|([+-])(\d{2}):?(\d{2}))$/

/** Strict UTC epoch-ms constructor that rejects rolled calendar dates and out-of-range clock fields. */
function strictUtcMs(year: number, monthIndex: number, day: number, hour: number, minute: number, second: number, ms = 0): number | undefined {
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return undefined
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) return undefined
  const epoch = Date.UTC(year, monthIndex, day, hour, minute, second, ms)
  if (!Number.isFinite(epoch)) return undefined
  const check = new Date(epoch)
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== monthIndex ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute ||
    check.getUTCSeconds() !== second
  ) {
    return undefined
  }
  return epoch
}

/** Parse an HTTP-date (IMF-fixdate, RFC 850, or asctime in GMT per RFC 9110 §5.6.7) or ISO-8601 timestamp with timezone. */
function parseHttpOrIsoUtc(trimmed: string): number | undefined {
  const imf = IMF_DATE.exec(trimmed)
  if (imf !== null) {
    const month = MONTHS[imf[2] ?? ""]
    if (month === undefined) return undefined
    return strictUtcMs(Number(imf[3]), month, Number(imf[1]), Number(imf[4]), Number(imf[5]), Number(imf[6]))
  }
  const rfc850 = RFC850_DATE.exec(trimmed)
  if (rfc850 !== null) {
    const month = MONTHS[rfc850[2] ?? ""]
    if (month === undefined) return undefined
    const shortYear = Number(rfc850[3])
    const year = shortYear < 50 ? 2000 + shortYear : 1900 + shortYear
    return strictUtcMs(year, month, Number(rfc850[1]), Number(rfc850[4]), Number(rfc850[5]), Number(rfc850[6]))
  }
  const asctime = ASCTIME_DATE.exec(trimmed)
  if (asctime !== null) {
    const month = MONTHS[asctime[1] ?? ""]
    if (month === undefined) return undefined
    return strictUtcMs(Number(asctime[6]), month, Number((asctime[2] ?? "").trim()), Number(asctime[3]), Number(asctime[4]), Number(asctime[5]))
  }
  const iso = ISO_DATE_TIME.exec(trimmed)
  if (iso !== null) {
    const ms = iso[7] === undefined ? 0 : Number(iso[7].slice(0, 3).padEnd(3, "0"))
    const base = strictUtcMs(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), Number(iso[4]), Number(iso[5]), Number(iso[6]), ms)
    if (base === undefined) return undefined
    if (iso[8] === "Z") return base
    const offsetHour = Number(iso[10])
    const offsetMinute = Number(iso[11])
    if (offsetHour > 23 || offsetMinute > 59) return undefined
    const sign = iso[9] === "-" ? -1 : 1
    return base - sign * (offsetHour * 60 + offsetMinute) * 60_000
  }
  return undefined
}

/** Parse a Retry-After or reset value (seconds, epoch ms/s, HTTP-date, or ISO-8601) into a bounded non-negative integer. */
export function parseRetryAfter(value: unknown, now = Date.now(), options: { readonly isResetHeader?: boolean } = {}): number | undefined {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return undefined
    let seconds: number
    if (value >= 1_000_000_000_000) {
      // Epoch milliseconds (Linear X-RateLimit-*-Reset headers).
      seconds = (value - now) / 1000
    } else if (options.isResetHeader === true && value >= 1_000_000_000) {
      // Epoch seconds from reset headers.
      seconds = value - now / 1000
    } else {
      seconds = value
    }
    return Math.min(MAX_RETRY_AFTER_SEC, Math.max(0, Math.ceil(seconds)))
  }
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (trimmed === "" || trimmed.startsWith("-")) return undefined
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) return parseRetryAfter(Number(trimmed), now, options)
  const parsedDate = parseHttpOrIsoUtc(trimmed)
  if (parsedDate === undefined) return undefined
  return Math.min(MAX_RETRY_AFTER_SEC, Math.max(0, Math.ceil((parsedDate - now) / 1000)))
}

const RETRY_UNIT = "(milliseconds?|msecs?|ms|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d)\\b"
const RETRY_EXPLICIT = new RegExp(`retry[- _]?after[:= \\t]+(\\d+(?:\\.\\d+)?)[ \\t]*(?:${RETRY_UNIT}|(?=$|[.,;!?)]))`, "i")
const RETRY_PHRASE = new RegExp(`(?:try again|resets?)[ \\t]+in[ \\t]+(\\d+(?:\\.\\d+)?)[ \\t]*(?:${RETRY_UNIT}|(?=$|[.,;!?)]))`, "i")

/** Parse a retry delay from prose such as "Retry after 30s", "500 milliseconds", or "try again in 2 hours". */
export function retryAfterFromMessage(message: string): number | undefined {
  const sample = message.slice(0, 4096)
  const match = RETRY_EXPLICIT.exec(sample) ?? RETRY_PHRASE.exec(sample)
  if (match?.[1] === undefined) return undefined
  if (message.length > sample.length && match.index + match[0].length + 1 >= sample.length) return undefined
  const amount = Number(match[1])
  if (!Number.isFinite(amount) || amount < 0) return undefined
  const unit = (match[2] ?? "s").toLowerCase()
  let seconds: number
  if (unit === "ms" || unit.startsWith("msec") || unit.startsWith("millisecond")) seconds = amount / 1000
  else if (unit === "d" || unit.startsWith("day")) seconds = amount * 86_400
  else if (unit === "h" || unit.startsWith("hr") || unit.startsWith("hour")) seconds = amount * 3600
  else if (unit === "m" || unit.startsWith("min")) seconds = amount * 60
  else seconds = amount
  return Math.min(MAX_RETRY_AFTER_SEC, Math.max(0, Math.ceil(seconds)))
}

/** Extract an HTTP or GraphQL numeric status code from an error object or its response/cause. */
function statusOf(error: Record<string, unknown>, response: Record<string, unknown>, cause: Record<string, unknown>): number | undefined {
  for (const candidate of [error["status"], error["statusCode"], response["status"], response["statusCode"], cause["status"], cause["statusCode"], error["code"]]) {
    if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate
    if (typeof candidate === "string" && /^\d{3}$/.test(candidate)) return Number(candidate)
  }
  return undefined
}

/** Pull a readable message out of a thrown error or MCP error payload. */
function messageOf(error: unknown): string {
  if (typeof error === "string") return error
  if (error instanceof Error) return error.message
  const data = record(error)
  const direct = text(data["message"]) ?? text(record(data["error"])["message"])
  if (direct !== undefined) return direct
  const nested = record(data["data"])
  const errors = Array.isArray(data["errors"]) ? data["errors"] : Array.isArray(nested["errors"]) ? nested["errors"] : undefined
  if (errors !== undefined && errors.length > 0) {
    const first = record(errors[0])
    return text(first["message"]) ?? ""
  }
  return ""
}

/** Find a Retry-After duration in structured error fields, HTTP headers, GraphQL extensions or prose. */
function retryAfterOf(error: unknown, message: string, now = Date.now()): number | undefined {
  const data = record(error)
  const response = record(data["response"])
  const cause = record(data["cause"])
  const nestedError = record(data["error"])
  const extensions = record(data["extensions"])
  const firstError = Array.isArray(data["errors"]) ? record(data["errors"][0]) : {}
  const firstExt = record(firstError["extensions"])
  const relativeCandidates: unknown[] = [
    data["retryAfterSec"],
    data["retryAfter"],
    nestedError["retryAfterSec"],
    nestedError["retryAfter"],
    extensions["retryAfterSec"],
    extensions["retryAfter"],
    extensions["retry-after"],
    firstExt["retryAfterSec"],
    firstExt["retryAfter"],
    firstExt["retry-after"],
    readHeader(data["headers"], "retry-after"),
    readHeader(response["headers"], "retry-after"),
    readHeader(cause["headers"], "retry-after"),
  ]
  for (const candidate of relativeCandidates) {
    const parsed = parseRetryAfter(candidate, now)
    if (parsed !== undefined) return parsed
  }
  const resetCandidates: unknown[] = [
    readHeader(data["headers"], "x-ratelimit-requests-reset"),
    readHeader(response["headers"], "x-ratelimit-requests-reset"),
    readHeader(data["headers"], "x-ratelimit-complexity-reset"),
    readHeader(response["headers"], "x-ratelimit-complexity-reset"),
    extensions["reset"],
    firstExt["reset"],
  ]
  for (const candidate of resetCandidates) {
    const parsed = parseRetryAfter(candidate, now, { isResetHeader: true })
    if (parsed !== undefined) return parsed
  }
  return retryAfterFromMessage(message)
}

const AUTH_TEXT =
  /(?:http|status|code|error)[:\s]+401\b|\b401\s+unauthoriz|\bunauthoriz(?:ed|ation)\b|\bunauthenticated\b|\bauthentication required\b|\binvalid[_ -]?token\b|\btoken expired\b|\bneeds[_ -]?auth\b/i
const AUTH_CODE = /^(?:401|UNAUTHENTICATED|UNAUTHORIZED|INVALID_TOKEN|TOKEN_EXPIRED|NEEDS_AUTH)$/i
const RATE_LIMIT_TEXT =
  /(?:http|status|code|error)[:\s]+429\b|\b429\s+too many|\btoo many requests\b|\brate[ _-]?limit|\brequests? limit|\bcomplexity[ _-]?limit|\bquery (?:is )?too complex|\bquery complexity\b|\bquota exceeded\b/i
const RATE_LIMIT_CODE = /^(?:429|RATE_LIMITED|RATELIMITED|TOO_MANY_REQUESTS|COMPLEXITY_LIMIT|QUERY_COMPLEXITY_LIMIT)$/i

/** Convert an upstream MCP or HTTP failure into a `SourceError` (preserving `retryAfterSec` for rate limits). */
export function classifyToolError(tool: string, server: string, error: unknown, now = Date.now()): SourceError {
  if (error instanceof SourceError) return error
  const data = record(error)
  const response = record(data["response"])
  const cause = record(data["cause"])
  const nestedError = record(data["error"])
  const extensions = record(data["extensions"])
  const firstError = Array.isArray(data["errors"]) ? record(data["errors"][0]) : {}
  const firstExt = record(firstError["extensions"])
  const message = messageOf(error)
  const status = statusOf(data, response, cause)
  const codeText = [data["code"], nestedError["code"], extensions["code"], firstExt["code"]].find((value): value is string => typeof value === "string")
  // Check auth before rate limits so a 401 mentioning quota or rate words is never misclassified.
  const isAuth = status === 401 || (codeText !== undefined && AUTH_CODE.test(codeText)) || AUTH_TEXT.test(message)
  if (isAuth) {
    return new SourceError({
      code: "NEEDS_SIGN_IN",
      what: `Linear refused ${tool} for ${server}: sign-in is missing or expired`,
      next: `Open /mcps, choose ${server} and sign in, or run: opencode mcp auth ${server}.`,
    })
  }
  const isRateLimit = status === 429 || (codeText !== undefined && RATE_LIMIT_CODE.test(codeText)) || RATE_LIMIT_TEXT.test(message)
  if (isRateLimit) {
    const retryAfterSec = retryAfterOf(error, message, now)
    const hint = safeErrorHint(message)
    const detail = hint === undefined ? "" : ` (${hint})`
    return new SourceError({
      code: "RATE_LIMITED",
      what: `Linear's ${tool} reached a rate or complexity limit${detail}`,
      next: retryAfterSec === undefined ? "Wait before reading Linear again." : `Wait ${retryAfterSec} seconds before reading Linear again.`,
      ...(retryAfterSec === undefined ? {} : { retryAfterSec }),
    })
  }
  const hint = safeErrorHint(message)
  return new SourceError({
    code: "UNAVAILABLE",
    what: `Linear's ${tool} failed${hint === undefined ? "" : ` (${hint})`}`,
    next: `Try reading ${tool} again shortly, or check status for ${server}.`,
  })
}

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
    } catch (error) {
      throw classifyToolError(tool, server, error)
    } finally {
      release?.()
    }
    const content = typeof result.content === "string" ? result.content : (result.content ?? []).flatMap((part) => (part.type === "text" && part.text !== undefined ? [part.text] : [])).join("\n")
    if (result.isError === true) {
      let parsedContent: unknown
      if (content !== "" && /^\s*\{/.test(content)) {
        try {
          parsedContent = JSON.parse(content) as unknown
        } catch {
          parsedContent = undefined
        }
      }
      const outputRecord = result.output !== undefined && typeof result.output === "object" && result.output !== null ? record(result.output) : undefined
      const contentMessage = content === "" ? undefined : messageOf(parsedContent ?? content)
      const outputMessage = outputRecord === undefined ? undefined : text(messageOf(outputRecord))
      const mergedMessage =
        contentMessage === undefined || contentMessage === ""
          ? outputMessage
          : outputMessage === undefined || outputMessage === contentMessage
            ? contentMessage
            : `${outputMessage}; ${contentMessage}`
      const parsedRecord = parsedContent !== undefined && typeof parsedContent === "object" && parsedContent !== null ? record(parsedContent) : undefined
      const payload =
        outputRecord !== undefined
          ? {
              ...(parsedRecord ?? {}),
              ...outputRecord,
              ...(mergedMessage === undefined ? {} : { message: mergedMessage }),
            }
          : result.output !== undefined
            ? result.output
            : (parsedContent ?? content)
      throw classifyToolError(tool, server, payload)
    }
    if (result.output !== undefined) return result.output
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

/** A same-UTC-day skip bookmark for ASC `ListIssues` walks, avoiding O(N²) re-reads within one day. */
interface SkipBookmark {
  readonly day: number
  readonly skip: number
}

/** One change to list, with the position the cursor advances to and the feed it came from. */
interface Change {
  readonly feed: "issues" | "created" | "notifications"
  readonly pos: Position
  readonly event: SourceEvent
}

/** What one feed's bounded walk read, with optional early-stop, overflow and truncation metadata. */
interface FeedRead {
  readonly changes: readonly Change[]
  readonly cut?: number
  readonly hasMore?: boolean
  readonly queryDay?: number
  readonly ordered?: readonly { readonly index: number; readonly change: Change }[]
}

/** What a cursor holds: each sub-feed's position, seen-hash text, overflow boundary, optional skip bookmark, floor and binding. */
interface CursorState {
  readonly issues: Position
  readonly created: Position
  readonly notifications: Position
  readonly issuesSeen: ReadonlySet<string>
  readonly createdSeen: ReadonlySet<string>
  readonly notificationsSeen: ReadonlySet<string>
  readonly issuesSeenText: string
  readonly createdSeenText: string
  readonly notificationsSeenText: string
  readonly issuesOverflow?: Position
  readonly createdOverflow?: Position
  readonly notificationsOverflow?: Position
  readonly issuesSkip?: SkipBookmark
  readonly createdSkip?: SkipBookmark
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
  /** `documents_read`: one account's documents as the contract's `table` output. */
  documents(input: { readonly account: string; readonly now: number; readonly call: ToolCall }): Promise<Snapshot<Table>>
  /** `initiatives_read`: one account's initiatives as the contract's `table` output. */
  initiatives(input: { readonly account: string; readonly now: number; readonly call: ToolCall }): Promise<Snapshot<Table>>
  /** The writes the plugin's own actions commit, each through the account's Linear MCP tool. */
  readonly write: ProviderWrites
}

/** The writes one account may make, each mapped from a checked plan to Linear's own live tool. */
export interface ProviderWrites {
  /** `PostComment` on one issue, naming the issue as the person gave it. */
  saveComment(account: string, input: { readonly issue: string; readonly body: string }, call: ToolCall): Promise<WriteAnswer>
  /** `CreateIssue`, with the live tool's own `title`, `description` and `team`. */
  createIssue(account: string, input: Readonly<Record<string, unknown>>, call: ToolCall): Promise<WriteAnswer>
  /** `UpdateIssue`, with the live tool's `issue`, `title`, `state`, `assignee` and `labels` delta operations. */
  updateIssue(account: string, input: Readonly<Record<string, unknown>> & { readonly issue: string }, call: ToolCall): Promise<WriteAnswer>
  /** `CreateProjectUpdate`, with the live tool's `projectId`, `body` and `health`. */
  saveStatusUpdate(account: string, input: Readonly<Record<string, unknown>> & { readonly projectId: string }, call: ToolCall): Promise<WriteAnswer>
  /** `CreateDocument`, with the live tool's `title`, `content` and `personal` or `workspace`. */
  saveDocument(account: string, input: Readonly<Record<string, unknown>>, call: ToolCall): Promise<WriteAnswer>
  /** `UpdateInboxNotification`, with the live tool's `notification` and `isRead`. */
  markNotification(account: string, input: { readonly id: string; readonly read: boolean }, call: ToolCall): Promise<WriteAnswer>
  /** `UpdateIssue` with `sharedWith`, adding the people named as UUIDs. */
  shareIssue(account: string, input: { readonly issue: string; readonly userIds: readonly string[] }, call: ToolCall): Promise<WriteAnswer>
  /** `CreateProject` with its owning team resolved to a UUID. */
  createProject(account: string, input: Readonly<Record<string, unknown>> & { readonly name: string; readonly team: string }, call: ToolCall): Promise<WriteAnswer>
  /** `UpdateProject` with the project resolved to a UUID. */
  updateProject(account: string, input: Readonly<Record<string, unknown>> & { readonly project: string }, call: ToolCall): Promise<WriteAnswer>
  /** `CreateProjectMilestone` with the project resolved to a UUID. */
  createMilestone(account: string, input: Readonly<Record<string, unknown>> & { readonly project: string; readonly name: string }, call: ToolCall): Promise<WriteAnswer>
  /** `CreateIssueLabel`, with its team resolved to a UUID when one is named. */
  createLabel(account: string, input: Readonly<Record<string, unknown>> & { readonly name: string }, call: ToolCall): Promise<WriteAnswer>
  /** `SetReminder` on one issue at a future time. */
  setReminder(account: string, input: { readonly issue: string; readonly remindAt: string }, call: ToolCall): Promise<WriteAnswer>
  /** `DeleteIssue` on one issue. */
  deleteIssue(account: string, input: { readonly issue: string }, call: ToolCall): Promise<WriteAnswer>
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
const dayNumberOf = (at: number): number => Math.floor(Math.max(0, at) / DAY_MS)
const positionOf = (value: unknown): Position | undefined =>
  Array.isArray(value) && value.length === 2 && Number.isSafeInteger(value[0]) && typeof value[1] === "string" ? { t: value[0] as number, k: value[1] } : undefined
const skipBookmarkOf = (value: unknown): SkipBookmark | undefined =>
  Array.isArray(value) && value.length === 2 && Number.isSafeInteger(value[0]) && Number.isSafeInteger(value[1]) && (value[1] as number) >= 0
    ? { day: value[0] as number, skip: value[1] as number }
    : undefined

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
  const created = decoded.state["c"] === undefined ? { t: floor, k: "" } : positionOf(decoded.state["c"])
  const createdSeenText = decoded.state["sc"] === undefined ? "" : typeof decoded.state["sc"] === "string" ? decoded.state["sc"] : undefined
  const badOptional =
    (decoded.state["oi"] !== undefined && positionOf(decoded.state["oi"]) === undefined) ||
    (decoded.state["oc"] !== undefined && positionOf(decoded.state["oc"]) === undefined) ||
    (decoded.state["on"] !== undefined && positionOf(decoded.state["on"]) === undefined) ||
    (decoded.state["is"] !== undefined && skipBookmarkOf(decoded.state["is"]) === undefined) ||
    (decoded.state["cs"] !== undefined && skipBookmarkOf(decoded.state["cs"]) === undefined)
  if (created === undefined || createdSeenText === undefined || badOptional) {
    throw new SourceError({
      code: "CURSOR_INVALID",
      what: "the cursor holds no position this source issued",
      next: "Read again without the cursor, with since, to start a fresh window.",
    })
  }
  const issuesOverflow = decoded.state["oi"] === undefined ? undefined : positionOf(decoded.state["oi"])
  const createdOverflow = decoded.state["oc"] === undefined ? undefined : positionOf(decoded.state["oc"])
  const notificationsOverflow = decoded.state["on"] === undefined ? undefined : positionOf(decoded.state["on"])
  const issuesSkip = decoded.state["is"] === undefined ? undefined : skipBookmarkOf(decoded.state["is"])
  const createdSkip = decoded.state["cs"] === undefined ? undefined : skipBookmarkOf(decoded.state["cs"])
  return {
    issues,
    created,
    notifications,
    issuesSeen: hashesOf(issuesSeenText),
    createdSeen: hashesOf(createdSeenText),
    notificationsSeen: hashesOf(notificationsSeenText),
    issuesSeenText,
    createdSeenText,
    notificationsSeenText,
    ...(issuesOverflow === undefined ? {} : { issuesOverflow }),
    ...(createdOverflow === undefined ? {} : { createdOverflow }),
    ...(notificationsOverflow === undefined ? {} : { notificationsOverflow }),
    ...(issuesSkip === undefined ? {} : { issuesSkip }),
    ...(createdSkip === undefined ? {} : { createdSkip }),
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
function issueChange(account: string, item: unknown, feed: "issues" | "created", currentUserId?: string): Change | undefined {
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
  const assignee = person(data["assignee"], data["assigneeId"])
  const creator = person(data["creator"] ?? data["createdBy"], data["createdById"])
  const relationLabels: string[] = []
  if (currentUserId !== undefined) {
    if (assignee.id === currentUserId) relationLabels.push("assigned")
    if (creator.id === currentUserId) relationLabels.push("created")
  }
  if (relationLabels.length === 0) relationLabels.push(feed === "created" ? "created" : "assigned")
  const event = makeEvent({
    source: SOURCE,
    account,
    external_id: external,
    kind: "issue",
    occurred_at: updated,
    thread: `linear-issue:${text(data["uuid"]) ?? uuid ?? identifier}`,
    actors: [...actorsFor("assignee", assignee), ...actorsFor("creator", creator)],
    title: title === "" ? identifier : `${identifier}: ${title}`,
    text: [facts === "" ? undefined : `${facts}.`, text(data["description"])].filter((part): part is string => part !== undefined).join("\n\n"),
    url: text(data["url"]) ?? null,
    labels: [...relationLabels, ...names([data["statusType"]]), ...names(data["labels"])],
    ids: { issueId: identifier, ...(uuid === undefined || uuid === identifier ? {} : { issueUuid: uuid }), ...(teamId === undefined ? {} : { teamId }) },
  })
  return { feed, pos: { t: updated, k: external }, event }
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

/** Reads a DESC feed newest first for at most `pages` pages, marking `cut` only if the safety cap is hit before `since`. */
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

/**
 * Reads changes to issues assigned to or created by the signed-in person after `since`, archived issues included.
 * Requests `orderDirection: "ASC"` so paged catch-up scales O(N) without re-fetching newer items on every call, and
 * uses a verified same-UTC-day skip bookmark for bursts on one day. If a server answers newest-first instead, it falls
 * back to a full DESC walk up to the safety cap.
 */
async function readIssues(options: {
  readonly read: ToolRead
  readonly account: string
  readonly feed: "issues" | "created"
  readonly since: number
  readonly floor: number
  readonly from: Position
  readonly seen: ReadonlySet<string>
  readonly overflow: Position | undefined
  readonly savedSkip: SkipBookmark | undefined
  readonly targetCount: number
  readonly currentUserId: string
  readonly call: ToolCall
}): Promise<FeedRead> {
  const { read, account, feed, since, floor, from, seen, overflow, savedSkip, targetCount, currentUserId, call } = options
  // Subtract 1 ms so exact midnight timestamps are included even when a server implements strict `$after`.
  const queryFloor = Math.max(0, since - 1)
  const queryDay = dayNumberOf(queryFloor)
  const filterKey = feed === "created" ? "creator" : "assignee"
  let skip = savedSkip?.day === queryDay ? savedSkip.skip : 0
  let mode: "unknown" | "asc" | "desc" = skip > 0 ? "asc" : "unknown"
  let startSkip = skip
  let ordered: { readonly index: number; readonly change: Change }[] = []
  let changes: Change[] = []
  let oldest = Number.POSITIVE_INFINITY
  let freshCount = 0
  let prevTime: number | undefined
  let hasMore = false
  let cut: number | undefined
  let pagesRead = 0
  let backtracks = 0
  const maxPages = Math.max(ISSUE_FEED_MAX_PAGES, Math.ceil((targetCount + ISSUE_PAGE) / ISSUE_PAGE) + 20)
  const maxBacktracks = Math.min(Math.ceil(skip / ISSUE_PAGE) + 2, maxPages - 1)
  const isFreshCountable = (found: Change): boolean => {
    if (found.pos.t < floor) return false
    if (!after(found.pos, from)) {
      if (found.pos.t < since) return false
      if (seen.has(seenHash(found.event.external_id))) return false
      if (overflow !== undefined && !after(found.pos, overflow)) return false
    }
    return screenEvents([found.event]).refused.length === 0
  }

  while (pagesRead < maxPages) {
    pagesRead++
    const answer = listOf(
      await read(
        account,
        TOOLS.issues,
        {
          view: { type: "All" },
          // A live filter takes a calendar date or a signed duration, never an ISO date-time, and `current` is the
          // signed-in user rather than a literal string.
          filter: { [filterKey]: { $is: "current" }, updatedAt: { $after: calendarDate(queryFloor) } },
          orderBy: "updatedAt",
          orderDirection: "ASC",
          archiveMode: "all",
          limit: ISSUE_PAGE,
          select: selectOf(ISSUE_FIELDS),
          ...(skip === 0 ? {} : { skip }),
        },
        call,
      ),
      "issues",
      TOOLS.issues,
    )
    const parsed: Change[] = []
    for (const item of answer.items) {
      const found = issueChange(account, item, feed, currentUserId)
      if (found === undefined) throw unreadable(TOOLS.issues, "the read")
      parsed.push(found)
    }

    // Detect if the server ignored `orderDirection: "ASC"` and answered newest-first (DESC).
    if (mode !== "desc") {
      let sawDecrease = false
      let checkTime = prevTime
      for (const found of parsed) {
        if (checkTime !== undefined && found.pos.t < checkTime) {
          sawDecrease = true
          break
        }
        checkTime = found.pos.t
      }
      if (sawDecrease) {
        mode = "desc"
        if (startSkip > 0) {
          if (pagesRead >= maxPages) {
            hasMore = true
            cut = Number.isFinite(oldest) ? oldest : since
            break
          }
          skip = 0
          startSkip = 0
          ordered = []
          changes = []
          oldest = Number.POSITIVE_INFINITY
          freshCount = 0
          prevTime = undefined
          continue
        }
      } else if (parsed.length > 0) {
        mode = "asc"
      }
    }

    // Guard same-day ASC skip bookmarks: if earlier items shifted out (including at exact `since`), step back to overlap.
    if (mode === "asc" && ordered.length === 0 && skip > 0) {
      const first = parsed[0]
      if (first === undefined || first.pos.t >= since) {
        if (pagesRead >= maxPages || backtracks >= maxBacktracks) {
          hasMore = true
          cut = Number.isFinite(oldest) ? oldest : since
          break
        }
        backtracks++
        skip = pagesRead >= maxPages - 1 ? 0 : Math.max(0, skip - ISSUE_PAGE)
        startSkip = skip
        prevTime = undefined
        continue
      }
    }

    const baseOffset = skip
    for (const [offset, found] of parsed.entries()) {
      ordered.push({ index: baseOffset + offset, change: found })
      changes.push(found)
      oldest = Math.min(oldest, found.pos.t)
      prevTime = found.pos.t
      if (isFreshCountable(found)) freshCount++
    }

    if (answer.incomplete === true) throw unreadable(TOOLS.issues, "the read")
    if (answer.skip === undefined) {
      hasMore = false
      break
    }
    if (mode === "desc") {
      if (oldest < since) {
        hasMore = false
        break
      }
      if (pagesRead >= maxPages) {
        cut = oldest
        break
      }
    } else if (freshCount >= targetCount + 1) {
      hasMore = true
      break
    }
    if (pagesRead >= maxPages) {
      hasMore = true
      if (freshCount === 0) cut = oldest
      break
    }
    skip = answer.skip
  }

  return {
    changes,
    hasMore,
    ...(cut === undefined ? {} : { cut }),
    ...(mode === "asc" ? { queryDay, ordered } : {}),
  }
}

/** Every notification after `since`, oldest first; Linear lists them newest first. */
function readNotifications(read: ToolRead, account: string, since: number, call: ToolCall): Promise<FeedRead> {
  return walk(
    TOOLS.notifications,
    NOTIFICATION_FEED_MAX_PAGES,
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

/** The changes this call may list: after the cursor, or late arrivals in the lookback not seen or covered by overflow. */
function fresh(changes: readonly Change[], from: Position, line: number, seen: ReadonlySet<string>, overflow: Position | undefined, floor: number): Change[] {
  return changes.filter((change) => {
    if (change.pos.t < floor) return false
    if (after(change.pos, from)) return true
    if (change.pos.t < line) return false
    if (seen.has(seenHash(change.event.external_id))) return false
    if (overflow !== undefined && !after(change.pos, overflow)) return false
    return true
  })
}

interface SeenEntry {
  readonly pos: Position
  readonly hash: string
}

/** Unique lookback items accounted for up to `at`, sorted newest first, deduplicated by external id. */
function seenEntriesFor(changes: readonly Change[], at: Position): SeenEntry[] {
  const unique = new Map<string, SeenEntry>()
  const sorted = changes
    .filter((change) => change.pos.t >= at.t - LOOKBACK_MS && !after(change.pos, at))
    .sort((left, right) => byPosition(right.pos, left.pos))
  for (const change of sorted) {
    if (!unique.has(change.event.external_id)) {
      unique.set(change.event.external_id, { pos: change.pos, hash: seenHash(change.event.external_id) })
    }
  }
  return [...unique.values()]
}

/** Same-UTC-day skip bookmark for the next ASC `ListIssues` call, stepping back 1 item to guarantee lookback overlap. */
function bookmarkFor(read: FeedRead, at: Position, floor: number): SkipBookmark | undefined {
  if (read.queryDay === undefined || read.ordered === undefined || read.ordered.length === 0) return undefined
  const nextLine = Math.max(at.t - LOOKBACK_MS, floor)
  const nextDay = dayNumberOf(Math.max(0, nextLine - 1))
  if (nextDay !== read.queryDay) return undefined
  const hit = read.ordered.find((entry) => entry.change.pos.t >= nextLine)
  const last = read.ordered[read.ordered.length - 1]
  const index = hit !== undefined ? hit.index : (last?.index ?? 0)
  const nextSkip = Math.max(0, index - 1)
  return nextSkip > 0 ? { day: nextDay, skip: nextSkip } : undefined
}

const maxOverflow = (current: Position | undefined, candidate: Position | undefined): Position | undefined => {
  if (candidate === undefined) return current
  if (current === undefined) return candidate
  return after(candidate, current) ? candidate : current
}

/**
 * Encode the bound cursor while fitting dynamically inside `MAX_CURSOR_LENGTH`.
 * If a burst produces more lookback items than fit in the cursor, the oldest hashes are evicted and an exact
 * `overflow` position boundary is recorded so already-consumed burst items never loop as duplicates.
 */
function encodeCursorWithBudget(
  binding: { readonly plugin: string; readonly source: string; readonly account: string },
  input: {
    readonly floor: number
    readonly ownerBinding: string
    readonly issues: Position
    readonly created: Position
    readonly notifications: Position
    readonly issuesSkip?: SkipBookmark
    readonly createdSkip?: SkipBookmark
    readonly issuesFrozen?: { readonly seenText: string; readonly overflow?: Position }
    readonly createdFrozen?: { readonly seenText: string; readonly overflow?: Position }
    readonly notificationsFrozen?: { readonly seenText: string; readonly overflow?: Position }
    readonly issuesEntries: readonly SeenEntry[]
    readonly createdEntries: readonly SeenEntry[]
    readonly notificationsEntries: readonly SeenEntry[]
    readonly prevIssuesOverflow?: Position
    readonly prevCreatedOverflow?: Position
    readonly prevNotificationsOverflow?: Position
  },
): string {
  const initBucket = (entries: readonly SeenEntry[], prevOverflow: Position | undefined, at: Position) => {
    const kept = entries.slice(0, SEEN_MAX)
    const dropped = entries.length > SEEN_MAX ? entries[SEEN_MAX] : undefined
    const activePrev = prevOverflow !== undefined && prevOverflow.t >= at.t - LOOKBACK_MS && !after(prevOverflow, at) ? prevOverflow : undefined
    return { kept, overflow: maxOverflow(activePrev, dropped?.pos) }
  }
  const issues = input.issuesFrozen === undefined ? initBucket(input.issuesEntries, input.prevIssuesOverflow, input.issues) : undefined
  const created = input.createdFrozen === undefined ? initBucket(input.createdEntries, input.prevCreatedOverflow, input.created) : undefined
  const notifications = input.notificationsFrozen === undefined ? initBucket(input.notificationsEntries, input.prevNotificationsOverflow, input.notifications) : undefined
  const issuesFrozen = input.issuesFrozen === undefined ? undefined : { seenText: input.issuesFrozen.seenText, overflow: input.issuesFrozen.overflow }
  const createdFrozen = input.createdFrozen === undefined ? undefined : { seenText: input.createdFrozen.seenText, overflow: input.createdFrozen.overflow }
  const notificationsFrozen = input.notificationsFrozen === undefined ? undefined : { seenText: input.notificationsFrozen.seenText, overflow: input.notificationsFrozen.overflow }
  let issuesPos = input.issues
  let createdPos = input.created
  let notificationsPos = input.notifications
  let issuesSkip = input.issuesSkip
  let createdSkip = input.createdSkip

  const buildState = () => {
    const issuesSeenText = issuesFrozen?.seenText ?? issues?.kept.map((entry) => entry.hash).join("") ?? ""
    const createdSeenText = createdFrozen?.seenText ?? created?.kept.map((entry) => entry.hash).join("") ?? ""
    const notificationsSeenText = notificationsFrozen?.seenText ?? notifications?.kept.map((entry) => entry.hash).join("") ?? ""
    const issuesOverflow = issuesFrozen !== undefined ? issuesFrozen.overflow : issues?.overflow
    const createdOverflow = createdFrozen !== undefined ? createdFrozen.overflow : created?.overflow
    const notificationsOverflow = notificationsFrozen !== undefined ? notificationsFrozen.overflow : notifications?.overflow
    return {
      i: [issuesPos.t, issuesPos.k],
      n: [notificationsPos.t, notificationsPos.k],
      ...(createdPos.t > input.floor || createdPos.k !== "" ? { c: [createdPos.t, createdPos.k] } : {}),
      si: issuesSeenText,
      sn: notificationsSeenText,
      ...(createdSeenText === "" ? {} : { sc: createdSeenText }),
      ...(issuesOverflow === undefined ? {} : { oi: [issuesOverflow.t, issuesOverflow.k] }),
      ...(createdOverflow === undefined ? {} : { oc: [createdOverflow.t, createdOverflow.k] }),
      ...(notificationsOverflow === undefined ? {} : { on: [notificationsOverflow.t, notificationsOverflow.k] }),
      ...(issuesSkip === undefined ? {} : { is: [issuesSkip.day, issuesSkip.skip] }),
      ...(createdSkip === undefined ? {} : { cs: [createdSkip.day, createdSkip.skip] }),
      f: input.floor,
      o: input.ownerBinding,
    }
  }

  const encodedLen = (state: Record<string, unknown>): number =>
    Buffer.from(JSON.stringify({ v: 2, s: binding.source, b: "0".repeat(16), ...state }), "utf8").toString("base64url").length

  const mutableBuckets = [issues, created, notifications].filter(
    (bucket): bucket is { kept: SeenEntry[]; overflow: Position | undefined } => bucket !== undefined,
  )
  const frozenBuckets = [issuesFrozen, createdFrozen, notificationsFrozen].filter(
    (bucket): bucket is { seenText: string; overflow: Position | undefined } => bucket !== undefined,
  )

  for (;;) {
    const state = buildState()
    const currentLen = encodedLen(state)
    if (currentLen <= MAX_CURSOR_LENGTH) return encodeBoundCursor(binding, state)

    // 1. Pop oldest hashes from mutable buckets when doing so does not expand the cursor via a new overflow entry.
    const shrinkable = mutableBuckets
      .filter((bucket) => bucket.kept.length > 0 && (bucket.kept.length > 1 || bucket.overflow !== undefined))
      .sort((left, right) => right.kept.length - left.kept.length)[0]
    if (shrinkable !== undefined) {
      const popped = shrinkable.kept.pop()
      if (popped !== undefined) shrinkable.overflow = maxOverflow(shrinkable.overflow, popped.pos)
      continue
    }

    // 2. Drop non-critical same-day skip bookmarks (O(N) hint only; falls back cleanly to date-window re-scan).
    if (createdSkip !== undefined) {
      createdSkip = undefined
      continue
    }
    if (issuesSkip !== undefined) {
      issuesSkip = undefined
      continue
    }

    // 3. Pop any remaining single mutable hash, keeping an overflow entry only if it does not grow the cursor.
    const lastMutable = mutableBuckets.filter((bucket) => bucket.kept.length > 0).sort((left, right) => right.kept.length - left.kept.length)[0]
    if (lastMutable !== undefined) {
      const popped = lastMutable.kept.pop()
      if (popped !== undefined) {
        const prev = lastMutable.overflow
        lastMutable.overflow = maxOverflow(prev, popped.pos)
        if (encodedLen(buildState()) >= currentLen) lastMutable.overflow = prev
      }
      continue
    }

    // 4. Trim oldest 6-char hashes from the longest frozen bucket before giving up overflow or position keys.
    const longestFrozen = frozenBuckets.filter((bucket) => bucket.seenText.length >= 6).sort((left, right) => right.seenText.length - left.seenText.length)[0]
    if (longestFrozen !== undefined) {
      longestFrozen.seenText = longestFrozen.seenText.slice(0, -6)
      continue
    }

    // 5. Drop optional overflow watermarks if keys alone still push the cursor over 1024 bytes.
    const overflowHolder = [notifications, created, issues, notificationsFrozen, createdFrozen, issuesFrozen].find((bucket) => bucket?.overflow !== undefined)
    if (overflowHolder !== undefined) {
      overflowHolder.overflow = undefined
      continue
    }

    // 6. Pathological fallback for oversized external_id keys (>200 chars each): shorten longest key in place.
    const candidates: ["i" | "c" | "n", Position][] = [
      ["i", issuesPos],
      ["c", createdPos],
      ["n", notificationsPos],
    ]
    const longest = candidates.sort((left, right) => right[1].k.length - left[1].k.length)[0]
    if (longest !== undefined && longest[1].k.length > 16) {
      const shortened: Position = { t: longest[1].t, k: longest[1].k.slice(0, Math.max(16, longest[1].k.length - 64)) }
      if (longest[0] === "i") issuesPos = shortened
      else if (longest[0] === "c") createdPos = shortened
      else notificationsPos = shortened
      continue
    }
    return encodeBoundCursor(binding, state)
  }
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

/** The minimal owner identity built from `GetCurrentUser`, shared by `probe`, `events_list` and `accountInfo`. */
function ownerOf(details: AccountDetails): { readonly id: string; readonly label: string } {
  const base = details.name ?? details.userId
  const label = details.display === undefined ? base : `${base} (${details.display})`
  return {
    id: `linear:${details.userId}`,
    label: clamp(label, 200),
  }
}

/** The owner answer and the workspace observation used only to bind cursors and describe the account. */
async function resolveIdentity(read: ToolRead, account: string, call: ToolCall): Promise<{ readonly owner: Owner; readonly userId: string; readonly workspaceId?: string }> {
  const details = await accountDetails(read, account, call)
  const { id, label } = ownerOf(details)
  return {
    owner: {
      id,
      label,
      ...(details.orgs === undefined ? {} : { orgs: details.orgs }),
    },
    userId: details.userId,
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

/** The documents table's columns, in the order a row is built. */
const DOCUMENT_COLUMNS: readonly TableColumn[] = [
  { key: "title", label: "Title" },
  { key: "project", label: "Project" },
  { key: "owner", label: "Owner" },
  { key: "updated_at", label: "Updated" },
  { key: "url", label: "URL" },
]

/** The initiatives table's columns, in the order a row is built. */
const INITIATIVE_COLUMNS: readonly TableColumn[] = [
  { key: "name", label: "Name" },
  { key: "status", label: "Status" },
  { key: "owner", label: "Owner" },
  { key: "lead_team", label: "Lead team" },
  { key: "target", label: "Target" },
  { key: "updated_at", label: "Updated" },
  { key: "url", label: "URL" },
]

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
 * One document as a table row, or undefined for a document a table cannot show. The title is the name a person sees,
 * so a document without one, or whose title holds a credential, is dropped whole.
 */
function documentRow(item: unknown): Record<string, TableCell> | undefined {
  const data = record(item)
  const title = tableCell(data["title"])
  if (title === null) return undefined
  const project = record(data["project"])
  return {
    title,
    project: tableCell(project["name"]) ?? tableCell(data["project"]),
    owner: tableCell(personName(data["owner"]) ?? personName(data["creator"])),
    updated_at: timeCell(data["updatedAt"]),
    url: httpsCell(data["url"]),
  }
}

/**
 * One initiative as a table row, or undefined for an initiative a table cannot show. The name is the title a person
 * sees, so an initiative without one, or whose name holds a credential, is dropped whole.
 */
function initiativeRow(item: unknown): Record<string, TableCell> | undefined {
  const data = record(item)
  const name = tableCell(data["name"])
  if (name === null) return undefined
  const status = record(data["status"])
  return {
    name,
    status: tableCell(status["name"]) ?? tableCell(data["status"]),
    owner: tableCell(personName(data["owner"])),
    lead_team: tableCell(personName(data["leadTeam"])),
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
  const nestedKeys = ["issue", "comment", "project", "document", "projectMilestone", "milestone", "issueLabel", "label", "entity"]
  const nested = nestedKeys.map((key) => record(data[key]))
  const raw = idOf(data) ?? nested.map((entry) => text(entry["id"])).find((value) => value !== undefined)
  // A write that answers nothing a person can cite is a failure, never an empty success.
  const id = raw === undefined ? "" : printable(raw).slice(0, 128)
  if (id === "" || secretKinds(id).length > 0) throw unreadable(tool, "the write")
  const url = httpsCell(data["url"]) ?? nested.map((entry) => httpsCell(entry["url"])).find((value) => value !== null) ?? null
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
async function resolveId(read: ToolRead, account: string, kind: "Issue" | "Project" | "Team", value: string, call: ToolCall): Promise<string> {
  if (UUID.test(value)) return value
  // `RetrieveEntities` takes an identifier, a slug or a Linear URL; a name is a search, which may answer more than one.
  const found = await read(account, TOOLS.retrieve, { entities: [{ type: kind, id: value }] }, call)
  const entity = Array.isArray(record(found)["entities"]) ? (record(found)["entities"] as readonly unknown[]).map(record)[0] : undefined
  const id = text(entity?.["id"])
  if (id !== undefined && UUID.test(id)) return id
  throw new SourceError({
    code: "INPUT_INVALID",
    what: `${value} does not name one ${kind.toLowerCase()}`,
    next: `Pass the UUID of the ${kind.toLowerCase()}, or its Linear identifier, key or URL.`,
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
    async createProject(account, input, call) {
      const teamId = await resolveId(read, account, "Team", input.team, call)
      const answer = await read(
        account,
        TOOLS.createProject,
        {
          name: input["name"],
          ...(input["description"] === undefined ? {} : { description: input["description"] }),
          ...(input["content"] === undefined ? {} : { content: input["content"] }),
          teams: [{ id: teamId }],
        },
        call,
      )
      return writeAnswer(answer, TOOLS.createProject, (data) => text(data["identifier"]) ?? text(data["id"]))
    },
    async updateProject(account, input, call) {
      const id = await resolveId(read, account, "Project", input.project, call)
      const answer = await read(
        account,
        TOOLS.updateProject,
        {
          project: { id },
          ...(input["name"] === undefined ? {} : { name: input["name"] }),
          ...(input["description"] === undefined ? {} : { description: input["description"] }),
        },
        call,
      )
      return writeAnswer(answer, TOOLS.updateProject, (data) => text(data["identifier"]) ?? text(data["id"]))
    },
    async createMilestone(account, input, call) {
      const projectId = await resolveId(read, account, "Project", input.project, call)
      const answer = await read(
        account,
        TOOLS.createMilestone,
        {
          project: { id: projectId },
          name: input["name"],
          ...(input["description"] === undefined ? {} : { description: input["description"] }),
          ...(input["targetDate"] === undefined ? {} : { targetDate: input["targetDate"] }),
        },
        call,
      )
      return writeAnswer(answer, TOOLS.createMilestone, (data) => text(data["identifier"]) ?? text(data["id"]))
    },
    async createLabel(account, input, call) {
      const teamId = input["team"] === undefined ? undefined : await resolveId(read, account, "Team", String(input["team"]), call)
      const answer = await read(
        account,
        TOOLS.createIssueLabel,
        {
          name: input["name"],
          ...(input["description"] === undefined ? {} : { description: input["description"] }),
          ...(input["color"] === undefined ? {} : { color: input["color"] }),
          ...(teamId === undefined ? {} : { team: { id: teamId } }),
        },
        call,
      )
      return writeAnswer(answer, TOOLS.createIssueLabel, (data) => text(data["identifier"]) ?? text(data["id"]))
    },
    async setReminder(account, input, call) {
      const id = await resolveId(read, account, "Issue", input.issue, call)
      const data = record(await read(account, TOOLS.reminder, { issue: { id }, remindAt: input.remindAt }, call))
      if (data["success"] === false) throw unreadable(TOOLS.reminder, "the write")
      return { id }
    },
    async deleteIssue(account, input, call) {
      const id = await resolveId(read, account, "Issue", input.issue, call)
      const data = record(await read(account, TOOLS.deleteIssue, { issue: { id } }, call))
      if (data["success"] === false) throw unreadable(TOOLS.deleteIssue, "the write")
      return { id }
    },
  }
}

/** The provider for one installed plugin: the contract's answers around Linear's MCP tools. */
export function createProvider(options: {
  readonly plugin: string
  readonly package: string
  readonly read: ToolRead
  readonly onOwner?: ((account: string, owner: { readonly id: string; readonly label: string }) => void | Promise<void>) | undefined
}): Provider {
  return {
    async accountInfo(account, call) {
      const details = await accountDetails(options.read, account, call)
      await options.onOwner?.(account, ownerOf(details))
      const { display: _display, workspaceId: _workspaceId, orgs: _orgs, ...info } = details
      return info
    },

    async probe(account, call) {
      const { owner: who } = await resolveIdentity(options.read, account, call)
      await options.onOwner?.(account, { id: who.id, label: who.label })
      return probeResult({ source: SOURCE, account, owner: who })
    },

    async page({ account, request, now, call }) {
      const server = accountName(options.plugin, account)
      const identityNow = await resolveIdentity(options.read, account, call)
      await options.onOwner?.(account, { id: identityNow.owner.id, label: identityNow.owner.label })
      const ownerBinding = cursorOwnerBinding(options.plugin, identityNow, call.principal)
      const from = request.cursor === undefined ? undefined : stateOf(options.plugin, request.cursor, account, ownerBinding)
      const since = request.since ?? now - FIRST_RUN_HOURS * 3_600_000
      // The window is part of the cursor: a page after a `since` read never reads behind that `since`.
      const floor = from?.floor ?? since
      const fromIssues = from?.issues ?? { t: floor, k: "" }
      const fromCreated = from?.created ?? { t: floor, k: "" }
      const fromNotifications = from?.notifications ?? { t: floor, k: "" }
      const lineIssues = Math.max(fromIssues.t - LOOKBACK_MS, floor)
      const lineCreated = Math.max(fromCreated.t - LOOKBACK_MS, floor)
      const lineNotifications = Math.max(fromNotifications.t - LOOKBACK_MS, floor)
      const issuesSeen = from?.issuesSeen ?? new Set<string>()
      const createdSeen = from?.createdSeen ?? new Set<string>()
      const notificationsSeen = from?.notificationsSeen ?? new Set<string>()

      const catchResult = (promise: Promise<FeedRead>): Promise<PromiseSettledResult<FeedRead>> =>
        promise.then(
          (value): PromiseSettledResult<FeedRead> => ({ status: "fulfilled", value }),
          (reason: unknown): PromiseSettledResult<FeedRead> => ({ status: "rejected", reason }),
        )
      const [issuesSettled, createdSettled, notificationsSettled] = await Promise.all([
        catchResult(
          readIssues({
            read: options.read,
            account,
            feed: "issues",
            since: lineIssues,
            floor,
            from: fromIssues,
            seen: issuesSeen,
            overflow: from?.issuesOverflow,
            savedSkip: from?.issuesSkip,
            targetCount: request.limit,
            currentUserId: identityNow.userId,
            call,
          }),
        ),
        catchResult(
          readIssues({
            read: options.read,
            account,
            feed: "created",
            since: lineCreated,
            floor,
            from: fromCreated,
            seen: createdSeen,
            overflow: from?.createdOverflow,
            savedSkip: from?.createdSkip,
            targetCount: request.limit,
            currentUserId: identityNow.userId,
            call,
          }),
        ),
        catchResult(readNotifications(options.read, account, lineNotifications, call)),
      ])

      const errorFor = (tool: string, reason: unknown): SourceError => classifyToolError(tool, server, reason, now)
      const failed: FailedEvent[] = []
      const failedFeeds = new Set<"issues" | "created" | "notifications">()
      const issuesError = issuesSettled.status === "rejected" ? errorFor(TOOLS.issues, issuesSettled.reason) : undefined
      const createdError = createdSettled.status === "rejected" ? errorFor(TOOLS.issues, createdSettled.reason) : undefined
      const notificationsError = notificationsSettled.status === "rejected" ? errorFor(TOOLS.notifications, notificationsSettled.reason) : undefined
      const toFailedEvent = (external_id: string, error: SourceError): FailedEvent => ({
        external_id,
        code: error.code,
        kept: true,
        ...(error.retryAfterSec === undefined ? {} : { retryAfterSec: error.retryAfterSec }),
      })

      if (issuesError !== undefined && createdError !== undefined && notificationsError !== undefined) {
        const errors = [issuesError, createdError, notificationsError]
        const auth = errors.find((error) => error.code === "NEEDS_SIGN_IN")
        const rateLimited = errors
          .filter((error) => error.code === "RATE_LIMITED")
          .sort((left, right) => (right.retryAfterSec ?? -1) - (left.retryAfterSec ?? -1))[0]
        throw auth ?? rateLimited ?? issuesError
      }

      if (issuesError !== undefined) failedFeeds.add("issues")
      if (createdError !== undefined) failedFeeds.add("created")
      if (notificationsError !== undefined) failedFeeds.add("notifications")

      if (issuesError !== undefined && createdError !== undefined && issuesError.code === createdError.code) {
        const retryAfterSec = Math.max(issuesError.retryAfterSec ?? -1, createdError.retryAfterSec ?? -1)
        failed.push({
          external_id: "feed:issues",
          code: issuesError.code,
          kept: true,
          ...(retryAfterSec < 0 ? {} : { retryAfterSec }),
        })
      } else {
        if (issuesError !== undefined) failed.push(toFailedEvent("feed:issues", issuesError))
        if (createdError !== undefined) failed.push(toFailedEvent("feed:created", createdError))
      }
      if (notificationsError !== undefined) failed.push(toFailedEvent("feed:notifications", notificationsError))

      const issuesRead: FeedRead = issuesSettled.status === "fulfilled" ? issuesSettled.value : { changes: [] }
      const createdRead: FeedRead = createdSettled.status === "fulfilled" ? createdSettled.value : { changes: [] }
      const notificationsRead: FeedRead = notificationsSettled.status === "fulfilled" ? notificationsSettled.value : { changes: [] }
      const hasGap = issuesRead.cut !== undefined || createdRead.cut !== undefined || notificationsRead.cut !== undefined

      const issuesFresh = fresh(issuesRead.changes, fromIssues, lineIssues, issuesSeen, from?.issuesOverflow, floor)
      const createdFreshRaw = fresh(createdRead.changes, fromCreated, lineCreated, createdSeen, from?.createdOverflow, floor)
      // On recovery after a transient `feed:created` failure, skip issues already accounted for by `feed:issues`.
      const issuesFreshIds = new Set(issuesFresh.map((change) => change.event.external_id))
      const issuesKnownIds = new Set(issuesRead.changes.map((change) => change.event.external_id))
      const selfActorId = `linear:${identityNow.userId}`
      const isAssignedToSelf = (change: Change): boolean => change.event.actors.some((actor) => actor.role === "assignee" && actor.id === selfActorId)
      const canDeduplicateCreated = !failedFeeds.has("issues") && !failedFeeds.has("created") && issuesRead.cut === undefined
      const createdFresh: Change[] = []
      const createdSuppressed: Change[] = []
      for (const change of createdFreshRaw) {
        const id = change.event.external_id
        const coveredByIssues =
          canDeduplicateCreated && !issuesFreshIds.has(id) && (issuesKnownIds.has(id) || (change.pos.t < lineIssues && isAssignedToSelf(change)))
        if (coveredByIssues) {
          createdSuppressed.push(change)
        } else {
          createdFresh.push(change)
        }
      }
      const changes = [
        ...issuesFresh,
        ...createdFresh,
        ...fresh(notificationsRead.changes, fromNotifications, lineNotifications, notificationsSeen, from?.notificationsOverflow, floor),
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
      let moreFromMerge = false
      let firstUncutPos: Position | undefined
      for (const change of merged) {
        if (refusedIds.has(change.event.external_id)) {
          consumed.push(change)
          continue
        }
        if (keptCount >= fits) {
          moreFromMerge = true
          firstUncutPos = change.pos
          break
        }
        kept.push(change)
        consumed.push(change)
        keptCount++
      }
      const more = moreFromMerge || issuesRead.hasMore === true || createdRead.hasMore === true || notificationsRead.hasMore === true
      const consumedIds = new Set(consumed.map((change) => change.event.external_id))
      // Suppressed `created` items are already accounted for by `feed:issues`; advance `createdAt` past them
      // (without adding them to `consumedIds`) so recovery pages cannot loop empty or later re-emit duplicates.
      const createdAccountedIds = new Set(consumedIds)
      for (const change of createdSuppressed) {
        if (firstUncutPos === undefined || byPosition(change.pos, firstUncutPos) < 0) {
          createdAccountedIds.add(change.event.external_id)
        }
      }
      const lastOf = (feedChanges: readonly Change[], ids: ReadonlySet<string>, fallback: Position): Position => {
        let ahead = fallback
        for (const change of feedChanges) if (ids.has(change.event.external_id) && after(change.pos, ahead)) ahead = change.pos
        return ahead
      }
      const issuesAt = failedFeeds.has("issues") ? fromIssues : lastOf(issuesRead.changes, consumedIds, fromIssues)
      const createdAt = failedFeeds.has("created") ? fromCreated : lastOf(createdRead.changes, createdAccountedIds, fromCreated)
      const notificationsAt = failedFeeds.has("notifications") ? fromNotifications : lastOf(notificationsRead.changes, consumedIds, fromNotifications)
      const accounted = (feedChanges: readonly Change[], at: Position) => feedChanges.filter((change) => !after(change.pos, at))
      const issuesSkip = failedFeeds.has("issues") ? from?.issuesSkip : bookmarkFor(issuesRead, issuesAt, floor)
      const createdSkip = failedFeeds.has("created") ? from?.createdSkip : bookmarkFor(createdRead, createdAt, floor)

      const cursor = encodeCursorWithBudget(bindingOf(options.plugin, account), {
        floor,
        ownerBinding,
        issues: issuesAt,
        created: createdAt,
        notifications: notificationsAt,
        ...(issuesSkip === undefined ? {} : { issuesSkip }),
        ...(createdSkip === undefined ? {} : { createdSkip }),
        ...(failedFeeds.has("issues")
          ? { issuesFrozen: { seenText: from?.issuesSeenText ?? "", ...(from?.issuesOverflow === undefined ? {} : { overflow: from.issuesOverflow }) } }
          : {}),
        ...(failedFeeds.has("created")
          ? { createdFrozen: { seenText: from?.createdSeenText ?? "", ...(from?.createdOverflow === undefined ? {} : { overflow: from.createdOverflow }) } }
          : {}),
        ...(failedFeeds.has("notifications")
          ? { notificationsFrozen: { seenText: from?.notificationsSeenText ?? "", ...(from?.notificationsOverflow === undefined ? {} : { overflow: from.notificationsOverflow }) } }
          : {}),
        issuesEntries: failedFeeds.has("issues") ? [] : seenEntriesFor(accounted(issuesRead.changes, issuesAt), issuesAt),
        createdEntries: failedFeeds.has("created") ? [] : seenEntriesFor(accounted(createdRead.changes, createdAt), createdAt),
        notificationsEntries: failedFeeds.has("notifications") ? [] : seenEntriesFor(accounted(notificationsRead.changes, notificationsAt), notificationsAt),
        ...(from?.issuesOverflow === undefined ? {} : { prevIssuesOverflow: from.issuesOverflow }),
        ...(from?.createdOverflow === undefined ? {} : { prevCreatedOverflow: from.createdOverflow }),
        ...(from?.notificationsOverflow === undefined ? {} : { prevNotificationsOverflow: from.notificationsOverflow }),
      })
      const refused = screened.refused.filter((entry) => consumedIds.has(entry.external_id))
      const result = eventsListResult(
        { source: SOURCE, account, owner: identityNow.owner },
        kept.map((change) => change.event),
        cursor,
        more,
        {
          ...(refused.length === 0 ? {} : { refused }),
          ...(failed.length === 0 ? {} : { failed }),
          ...(hasGap ? { gap: { reason: request.cursor === undefined ? "window-truncated" : "expired", since: new Date(floor).toISOString() } } : {}),
          plugin: options.package,
          asOf: new Date(now).toISOString(),
        },
      )
      return result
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

    async documents({ account, now, call }) {
      return tableSnapshot(
        options.read,
        account,
        TOOLS.documents,
        "documents",
        { view: { type: "All" }, orderBy: "updatedAt", orderDirection: "DESC", archiveMode: "active", select: selectOf(DOCUMENT_FIELDS) },
        DOCUMENT_COLUMNS,
        documentRow,
        now,
        call,
      )
    },

    async initiatives({ account, now, call }) {
      return tableSnapshot(
        options.read,
        account,
        TOOLS.initiatives,
        "initiatives",
        { view: { type: "All" }, orderBy: "updatedAt", orderDirection: "DESC", archiveMode: "active", select: selectOf(INITIATIVE_FIELDS) },
        INITIATIVE_COLUMNS,
        initiativeRow,
        now,
        call,
      )
    },

    write: providerWrites(options.read),
  }
}
