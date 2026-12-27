/**
 * `createToolRead` against a `ToolSource`: the branches the real host cannot produce.
 *
 * The host test (`test/host/tool-read.test.ts`) runs the read through the real 2.6.7 executor and proves the answer,
 * `NEEDS_SIGN_IN` and an upstream error. A 2.6.7 executor always gives a call an `output` (a string, an object or
 * null), so the content-only parsing branch is exercised here, where the source can answer with content alone.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { SourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import { classifyToolError, createToolRead, parseRetryAfter, retryAfterFromMessage, type ToolCall, type ToolEntry } from "../src/provider/client.ts"

const call: ToolCall = {
  sessionID: "ses_test",
  agent: "build",
  messageID: "msg_test",
  id: "call_test",
  signal: new AbortController().signal,
  progress: async () => undefined,
}

const source = (entries: readonly ToolEntry[]) => ({ list: async () => entries })
const entry = (id: string, result: Awaited<ReturnType<ToolEntry["execute"]>>): ToolEntry => ({ id, execute: async () => result })
const contractError = (code: string) => (error: unknown) => error instanceof SourceError && error.code === code

test("an output is returned unchanged, without parsing the content", async () => {
  const read = createToolRead({ plugin: "linear", tools: source([entry("linear-work_get_workspace", { output: { name: "Acme" }, content: [{ type: "text", text: "not json" }] })]) })
  assert.deepEqual(await read("work", "get_workspace", {}, call), { name: "Acme" })
})

test("a content-only answer is parsed as JSON", async () => {
  const read = createToolRead({ plugin: "linear", tools: source([entry("linear-work_list_issues", { content: [{ type: "text", text: '{"issues":[]}' }] })]) })
  assert.deepEqual(await read("work", "list_issues", {}, call), { issues: [] })
})

test("a content-only answer that is not JSON is UNAVAILABLE", async () => {
  const read = createToolRead({ plugin: "linear", tools: source([entry("linear-work_list_issues", { content: [{ type: "text", text: "not json" }] })]) })
  await assert.rejects(() => read("work", "list_issues", {}, call), contractError("UNAVAILABLE"))
})

test("a server with no tool for the alias is NEEDS_SIGN_IN", async () => {
  const read = createToolRead({ plugin: "linear", tools: source([]) })
  await assert.rejects(() => read("work", "list_issues", {}, call), (error: unknown) => contractError("NEEDS_SIGN_IN")(error) && error instanceof SourceError && error.next.startsWith("Open /mcps, choose linear-work and sign in, or run: opencode mcp auth linear-work."))
})

test("a thrown 429 error with Retry-After becomes RATE_LIMITED with retryAfterSec", async () => {
  const read = createToolRead({
    plugin: "linear",
    tools: source([
      {
        id: "linear-work_ListIssues",
        execute: async () => {
          throw Object.assign(new Error("Too Many Requests"), { status: 429, headers: new Headers({ "Retry-After": "42" }) })
        },
      },
    ]),
  })
  await assert.rejects(
    () => read("work", "ListIssues", {}, call),
    (error: unknown) => error instanceof SourceError && error.code === "RATE_LIMITED" && error.retryAfterSec === 42,
  )
})

test("an MCP isError result for a Linear complexity limit surfaces RATE_LIMITED with retryAfterSec", async () => {
  const read = createToolRead({
    plugin: "linear",
    tools: source([entry("linear-work_ListIssues", { isError: true, content: [{ type: "text", text: "Query complexity limit exceeded. Retry after 15 seconds." }] })]),
  })
  await assert.rejects(
    () => read("work", "ListIssues", {}, call),
    (error: unknown) => error instanceof SourceError && error.code === "RATE_LIMITED" && error.retryAfterSec === 15,
  )
})

test("a thrown Linear rate-limit error with x-ratelimit-requests-reset epoch ms converts to retryAfterSec", async () => {
  const resetAt = Date.now() + 25_000
  const read = createToolRead({
    plugin: "linear",
    tools: source([
      {
        id: "linear-work_ListIssues",
        execute: async () => {
          throw { extensions: { code: "RATELIMITED" }, message: "Rate limit exceeded", headers: { "x-ratelimit-requests-reset": String(resetAt) } }
        },
      },
    ]),
  })
  await assert.rejects(
    () => read("work", "ListIssues", {}, call),
    (error: unknown) => error instanceof SourceError && error.code === "RATE_LIMITED" && typeof error.retryAfterSec === "number" && error.retryAfterSec >= 20 && error.retryAfterSec <= 30,
  )
})

test("a plain upstream error is wrapped as UNAVAILABLE without leaking secrets", async () => {
  const secret = ["sk", "live", "abcdefghijklmnopqrstuvwx"].join("_")
  const read = createToolRead({
    plugin: "linear",
    tools: source([
      {
        id: "linear-work_ListIssues",
        execute: async () => {
          throw new Error(`boom ${secret}`)
        },
      },
    ]),
  })
  await assert.rejects(
    () => read("work", "ListIssues", {}, call),
    (error: unknown) => error instanceof SourceError && error.code === "UNAVAILABLE" && !error.message.includes(secret),
  )
})

test("parseRetryAfter rejects negatives and non-date strings and handles reset epoch seconds vs ms", () => {
  const now = Date.parse("2026-12-27T19:00:00.000Z")
  assert.equal(parseRetryAfter(-5, now), undefined)
  assert.equal(parseRetryAfter(-0.1, now), undefined)
  assert.equal(Object.is(parseRetryAfter(-0, now), 0), true)
  assert.equal(parseRetryAfter("-5", now), undefined)
  assert.equal(parseRetryAfter("-0", now), undefined)
  assert.equal(parseRetryAfter("-2026", now), undefined)
  assert.equal(parseRetryAfter("foo 42", now), undefined)
  assert.equal(parseRetryAfter("error 429", now), undefined)
  assert.equal(parseRetryAfter("12", now), 12)
  assert.equal(parseRetryAfter("Sun, 27 Dec 2026 19:00:30 GMT", now), 30)
  assert.equal(parseRetryAfter("2026-12-27T19:01:00Z", now), 60)
  // Epoch seconds on reset headers convert relative to now instead of clamping to 86400.
  const resetSec = Math.floor(now / 1000) + 45
  assert.equal(parseRetryAfter(resetSec, now, { isResetHeader: true }), 45)
  assert.equal(parseRetryAfter(String(resetSec), now, { isResetHeader: true }), 45)
  // Epoch milliseconds work with or without isResetHeader.
  assert.equal(parseRetryAfter(now + 30_000, now, { isResetHeader: true }), 30)
  // Strict UTC parsing: asctime() is GMT regardless of host TZ, leap years and ISO offsets work, rolled dates are rejected.
  const prevTz = process.env["TZ"]
  process.env["TZ"] = "America/New_York"
  try {
    assert.equal(parseRetryAfter("Sun Dec 27 19:01:00 2026", now), 60)
    assert.equal(parseRetryAfter("Sunday, 27-Dec-26 19:00:45 GMT", now), 45)
  } finally {
    if (prevTz === undefined) delete process.env["TZ"]
    else process.env["TZ"] = prevTz
  }
  assert.equal(parseRetryAfter("2028-02-29T12:00:30Z", Date.parse("2028-02-29T12:00:00.000Z")), 30)
  assert.equal(parseRetryAfter("2026-12-27T21:01:00+02:00", now), 60)
  assert.equal(parseRetryAfter("2026-12-27T14:00:30-05:00", now), 30)
  assert.equal(parseRetryAfter("Sun, 31 Feb 2026 12:01:00 GMT", now), undefined)
  assert.equal(parseRetryAfter("Sun, 29 Feb 2026 12:00:00 GMT", now), undefined)
  assert.equal(parseRetryAfter("2026-02-31T12:01:00Z", now), undefined)
  assert.equal(parseRetryAfter("2026-04-31T12:00:00Z", now), undefined)
  assert.equal(parseRetryAfter("Sun, 27 Dec 2026 12:00:60 GMT", now), undefined)
  assert.equal(parseRetryAfter("2026-12-27T24:00:00Z", now), undefined)
  assert.equal(parseRetryAfter("2026-12-27T19:00:00+25:00", now), undefined)
})

test("retryAfterFromMessage parses explicit units with word boundaries and rejects ambiguous prose", () => {
  assert.equal(retryAfterFromMessage("Retry after 500 milliseconds"), 1)
  assert.equal(retryAfterFromMessage("Retry after 1000 millisecond"), 1)
  assert.equal(retryAfterFromMessage("Try again in 10 msec"), 1)
  assert.equal(retryAfterFromMessage("Resets in 1 month"), undefined)
  assert.equal(retryAfterFromMessage("Retry after 500 more requests"), undefined)
  assert.equal(retryAfterFromMessage("Try again in 2 hours"), 7200)
  assert.equal(retryAfterFromMessage("Retry after 2 hr"), 7200)
  assert.equal(retryAfterFromMessage("Retry after 2h"), 7200)
  assert.equal(retryAfterFromMessage("Try again in 1 day"), 86_400)
  assert.equal(retryAfterFromMessage("Retry after 30"), 30)
  assert.equal(retryAfterFromMessage("Retry after 5 seconds extra"), 5)
  // Guard against slow backtracking on large whitespace input.
  const start = performance.now()
  assert.equal(retryAfterFromMessage(`retry-after:${" ".repeat(100_000)}x`), undefined)
  assert.equal(retryAfterFromMessage(`retry-after: 5${" ".repeat(100_000)}x`), undefined)
  const elapsedMs = performance.now() - start
  assert.ok(elapsedMs < 10, `expected large whitespace input guard < 10 ms, got ${elapsedMs.toFixed(2)} ms`)
  // Guard against mid-unit and decimal-dot truncation at the 4096-character scan boundary.
  const padMore = " ".repeat(4096 - "retry-after: 30m".length)
  assert.equal(retryAfterFromMessage(`${padMore}retry-after: 30more`), undefined)
  const padMs = " ".repeat(4096 - "retry-after: 30 m".length)
  assert.equal(retryAfterFromMessage(`${padMs}retry-after: 30 ms`), undefined)
  const padDot = "x".repeat(4096 - "retry-after: 30.".length)
  assert.equal(retryAfterFromMessage(`${padDot}retry-after: 30.5 hours`), undefined)
})

test("classifyToolError redacts Linear tokens, prioritizes auth over rate limits, ignores ENG-429/401, and guards headers", () => {
  const apiKey = ["lin", "api", "abcdefghijklmnopqrstuvwxyz123456"].join("_")
  const oauthToken = ["lin", "oauth", "zyxwvutsrqponmlkjihgfedcba987654"].join("_")
  const apiErr = classifyToolError("ListIssues", "linear-work", new Error(`failed with ${apiKey}`))
  assert.equal(apiErr.code, "UNAVAILABLE")
  assert.equal(apiErr.message.includes(apiKey), false)
  const prefixedErr = classifyToolError("ListIssues", "linear-work", new Error(`failed with prefix_${apiKey}`))
  assert.equal(prefixedErr.code, "UNAVAILABLE")
  assert.equal(prefixedErr.message.includes(apiKey), false)
  const oauthErr = classifyToolError("ListIssues", "linear-work", new Error(`rate limit hit using ${oauthToken}`))
  assert.equal(oauthErr.code, "RATE_LIMITED")
  assert.equal(oauthErr.message.includes(oauthToken), false)
  const prefixedOauthErr = classifyToolError("ListIssues", "linear-work", new Error(`rate limit hit using prefix_${oauthToken}`))
  assert.equal(prefixedOauthErr.code, "RATE_LIMITED")
  assert.equal(prefixedOauthErr.message.includes(oauthToken), false)

  // Auth takes precedence over rate-limit words.
  const authWithQuota = classifyToolError("ListIssues", "linear-work", Object.assign(new Error("quota check failed 429"), { status: 401 }))
  assert.equal(authWithQuota.code, "NEEDS_SIGN_IN")
  assert.equal(classifyToolError("ListIssues", "linear-work", { extensions: { code: "UNAUTHENTICATED" }, message: "Authentication required" }).code, "NEEDS_SIGN_IN")

  // Bare issue identifiers must not false-positive as HTTP 429 or 401.
  assert.equal(classifyToolError("ListIssues", "linear-work", new Error("Could not load ENG-429")).code, "UNAVAILABLE")
  assert.equal(classifyToolError("ListIssues", "linear-work", new Error("Could not load ENG-401")).code, "UNAVAILABLE")

  // Throwing headers proxy (both ownKeys and get traps) must not escape classifyToolError.
  const badHeaders = new Proxy({}, { ownKeys: () => { throw new Error("boom") } })
  const safe = classifyToolError("ListIssues", "linear-work", { status: 429, message: "Too many requests", headers: badHeaders })
  assert.equal(safe.code, "RATE_LIMITED")
  const throwingGetHeaders = new Proxy({}, { get: () => { throw new Error("get trap boom") } })
  const safeGet = classifyToolError("ListIssues", "linear-work", { status: 429, message: "Too many requests", headers: throwingGetHeaders })
  assert.equal(safeGet.code, "RATE_LIMITED")
})

test("createToolRead merges content retry hint when isError includes both output and content, and parses JSON content", async () => {
  const both = createToolRead({
    plugin: "linear",
    tools: source([
      entry("linear-work_ListIssues", {
        isError: true,
        output: { code: "RATELIMITED" },
        content: [{ type: "text", text: "Retry after 15 seconds." }],
      }),
    ]),
  })
  await assert.rejects(
    () => both("work", "ListIssues", {}, call),
    (error: unknown) => error instanceof SourceError && error.code === "RATE_LIMITED" && error.retryAfterSec === 15,
  )

  const bothWithMessage = createToolRead({
    plugin: "linear",
    tools: source([
      entry("linear-work_ListIssues", {
        isError: true,
        output: { message: "Too many requests" },
        content: [{ type: "text", text: "Retry after 19 seconds." }],
      }),
    ]),
  })
  await assert.rejects(
    () => bothWithMessage("work", "ListIssues", {}, call),
    (error: unknown) => error instanceof SourceError && error.code === "RATE_LIMITED" && error.retryAfterSec === 19,
  )

  const jsonContent = createToolRead({
    plugin: "linear",
    tools: source([
      entry("linear-work_ListIssues", {
        isError: true,
        content: [{ type: "text", text: '{"status":429,"retryAfterSec":22,"message":"Rate limit exceeded"}' }],
      }),
    ]),
  })
  await assert.rejects(
    () => jsonContent("work", "ListIssues", {}, call),
    (error: unknown) => error instanceof SourceError && error.code === "RATE_LIMITED" && error.retryAfterSec === 22,
  )

  const nestedErrorObj = createToolRead({
    plugin: "linear",
    tools: source([
      entry("linear-work_ListIssues", {
        isError: true,
        output: { error: { message: "Nested upstream failure" } },
        content: [{ type: "text", text: "Generic wrapper text" }],
      }),
    ]),
  })
  await assert.rejects(
    () => nestedErrorObj("work", "ListIssues", {}, call),
    (error: unknown) => error instanceof SourceError && error.code === "UNAVAILABLE" && error.message.includes("Nested upstream failure") && error.message.includes("Generic wrapper text"),
  )

  const nestedErrorsArr = createToolRead({
    plugin: "linear",
    tools: source([
      entry("linear-work_ListIssues", {
        isError: true,
        output: { errors: [{ message: "GraphQL rate limit exceeded" }] },
        content: [{ type: "text", text: "Retry after 17 seconds." }],
      }),
    ]),
  })
  await assert.rejects(
    () => nestedErrorsArr("work", "ListIssues", {}, call),
    (error: unknown) => error instanceof SourceError && error.code === "RATE_LIMITED" && error.retryAfterSec === 17 && error.message.includes("GraphQL rate limit exceeded"),
  )
})
