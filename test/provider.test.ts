import assert from "node:assert/strict"
import { test } from "node:test"
import { SourceError, type EventsListRequest } from "@we-the-rebel-alliance/plugin-contract/events"
import { findSource } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { acceptAnswer } from "@we-the-rebel-alliance/plugin-contract/read"
import { manifest } from "../src/manifest.ts"
import { createProvider, SOURCE } from "../src/provider/client.ts"
import { NOW, fakeRead, runtimeFor, toolCall } from "./support/handlers.ts"

const provider = runtimeFor().provider
const request = (overrides: Partial<EventsListRequest> = {}): EventsListRequest => ({ limit: 100, ...overrides })
const since = Date.parse("2026-11-01T00:00:00.000Z")

/** The `SourceError` code a call refuses with, or undefined when it answers. */
function refusalCode(action: () => Promise<unknown>): Promise<string | undefined> {
  return action().then(
    () => undefined,
    (error: unknown) => (error instanceof SourceError ? error.code : undefined),
  )
}

test("a work page lists issue changes and notifications oldest first, marked untrusted", async () => {
  const page = await provider.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
  assert.equal(page.source, SOURCE)
  assert.equal(page.account, "work")
  assert.equal(page.owner.id, "mailto:ada@example.test")
  assert.equal(page.trust, "untrusted")
  assert.deepEqual(
    page.events.map((event) => event.external_id),
    ["ENG-103@2026-11-22T08:00:00.000Z", "ENG-102@2026-11-23T09:30:00.000Z", "notification:n-work-2", "ENG-101@2026-11-24T10:00:00.000Z", "notification:n-work-1"],
  )
  const times = page.events.map((event) => Date.parse(event.occurred_at))
  assert.deepEqual(times, [...times].sort((left, right) => left - right))
})

test("an issue holding a secret is refused for good and never listed", async () => {
  const page = await provider.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
  assert.deepEqual(page.refused?.map((entry) => [entry.external_id, entry.reason]), [["ENG-104@2026-11-21T07:00:00.000Z", "secret"]])
  assert.ok(page.events.every((event) => event.external_id !== "ENG-104@2026-11-21T07:00:00.000Z"))
})

test("the personal account reads only its own issues and notifications", async () => {
  const page = await provider.page({ account: "personal", request: request({ since }), now: NOW, call: toolCall("personal") })
  assert.deepEqual(page.events.map((event) => event.external_id), ["STUDIO-1@2026-11-23T18:00:00.000Z", "notification:n-studio-1"])
  assert.ok(page.events.every((event) => event.account === "personal"))
  assert.equal(page.owner.id, "mailto:ada@personal.example")
})

test("a cursor lists what follows and then an empty page with a cursor", async () => {
  const first = await provider.page({ account: "work", request: request({ since, limit: 2 }), now: NOW, call: toolCall("work") })
  assert.deepEqual(first.events.map((event) => event.external_id), ["ENG-103@2026-11-22T08:00:00.000Z", "ENG-102@2026-11-23T09:30:00.000Z"])
  assert.equal(first.more, true)
  const second = await provider.page({ account: "work", request: request({ cursor: first.cursor }), now: NOW, call: toolCall("work") })
  assert.deepEqual(second.events.map((event) => event.external_id), ["notification:n-work-2", "ENG-101@2026-11-24T10:00:00.000Z", "notification:n-work-1"])
  assert.equal(second.more, false)
  const third = await provider.page({ account: "work", request: request({ cursor: second.cursor }), now: NOW, call: toolCall("work") })
  assert.deepEqual(third.events, [])
  assert.equal(third.more, false)
})

test("another account's cursor is refused, not restarted", async () => {
  const first = await provider.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
  assert.equal(await refusalCode(() => provider.page({ account: "personal", request: request({ cursor: first.cursor }), now: NOW, call: toolCall("personal") })), "CURSOR_INVALID")
})

test("a malformed cursor is refused and an empty window still answers a cursor", async () => {
  assert.equal(await refusalCode(() => provider.page({ account: "work", request: request({ cursor: "not-a-cursor" }), now: NOW, call: toolCall("work") })), "CURSOR_INVALID")
  const empty = await provider.page({ account: "work", request: request({ since: Date.parse("2026-11-25T00:00:00.000Z") }), now: NOW, call: toolCall("work") })
  assert.deepEqual(empty.events, [])
  assert.ok(empty.cursor.length > 0)
})

test("the same call answers the same page, hashes included, and the consumer's check accepts it", async () => {
  const call = () => provider.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
  assert.deepEqual(await call(), await call())
  const source = findSource(manifest, "linear.activity")
  assert.ok(source !== undefined)
  const accepted = acceptAnswer(source, "work", await call())
  if (!accepted.ok) throw new Error(accepted.failure.message)
  assert.equal(accepted.kind, "events")
})

test("every event's url is on a declared host, and the page fits its source", async () => {
  const page = await provider.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
  for (const event of page.events) {
    assert.ok(event.url === null || event.url.startsWith("https://linear.app/"), String(event.url))
    assert.equal(event.kind, "issue")
  }
})

test("one feed failing lists the other, names the failed feed and holds its cursor", async () => {
  let failing = true
  const providerWithFailure = createProvider({
    plugin: "linear",
    package: "@we-the-rebel-alliance/linear-plugin",
    read: async (account, tool, input, call) => {
      if (tool === "ListIssues" && failing) throw new SourceError({ code: "UNAVAILABLE", what: "Linear's ListIssues failed", next: "Try again." })
      return fakeRead(account, tool, input, call)
    },
  })
  const first = await providerWithFailure.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
  assert.deepEqual(first.events.map((event) => event.external_id), ["notification:n-work-2", "notification:n-work-1"])
  assert.deepEqual(first.failed, [{ external_id: "feed:issues", code: "UNAVAILABLE" }])
  assert.equal(first.more, false)

  failing = false
  const second = await providerWithFailure.page({ account: "work", request: request({ cursor: first.cursor }), now: NOW, call: toolCall("work") })
  assert.deepEqual(second.events.map((event) => event.external_id), ["ENG-103@2026-11-22T08:00:00.000Z", "ENG-102@2026-11-23T09:30:00.000Z", "ENG-101@2026-11-24T10:00:00.000Z"])
  assert.equal(second.failed, undefined)
})

test("both feeds failing refuses the call instead of answering an empty page", async () => {
  const broken = createProvider({
    plugin: "linear",
    package: "@we-the-rebel-alliance/linear-plugin",
    read: async () => {
      throw new SourceError({ code: "UNAVAILABLE", what: "Linear is unreachable", next: "Try again." })
    },
  })
  assert.equal(await refusalCode(() => broken.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })), "UNAVAILABLE")
})

/** One live issue at a given update time, for the cursor tests. */
function issueAt(identifier: string, updatedAt: string): Record<string, unknown> {
  return {
    id: `00000000-0000-4000-8000-${identifier.toLowerCase().padStart(12, "0")}`,
    identifier,
    title: `Issue ${identifier}`,
    description: "",
    url: `https://linear.app/acme/issue/${identifier}`,
    updatedAt,
    status: "Todo",
    statusType: "unstarted",
    priority: "No priority",
    labels: [],
    assignee: { id: "U-ACME-ADA", name: "Ada Lane" },
    creator: { id: "U-ACME-ADA", name: "Ada Lane" },
  }
}

/** One live page: totalCount, page and the rows under the tool's key. */
const liveList = (key: string, items: readonly Record<string, unknown>[]): Record<string, unknown> => ({ totalCount: items.length, page: { offset: 0, count: items.length, hasMore: false }, [key]: items })

test("a cursor that ends on one of two events at the same timestamp lists the other, never skips it", async () => {
  const stamp = "2026-11-23T09:30:00.000Z"
  const issue = (identifier: string) => ({
    id: `00000000-0000-4000-8000-${identifier.toLowerCase().padStart(12, "0")}`,
    identifier,
    title: `Issue ${identifier}`,
    description: "",
    url: `https://linear.app/acme/issue/${identifier}/same-time`,
    updatedAt: stamp,
    status: "Todo",
    statusType: "unstarted",
    priority: "No priority",
    labels: [],
    assignee: { id: "U-ACME-ADA", name: "Ada Lane" },
    creator: { id: "U-ACME-ADA", name: "Ada Lane" },
  })
  const items = [issue("SAME-1"), issue("SAME-2")]
  // Linear answers newest first; this fake pages one item at a time, so the pair also straddles a provider page.
  const sameTime = createProvider({
    plugin: "linear",
    package: "@we-the-rebel-alliance/linear-plugin",
    read: async (account, tool, input, call) => {
      if (tool === "ListIssues") {
        // One item a page, so the pair straddles a provider page, exactly as a live `skip` page does.
        const start = typeof input["skip"] === "number" ? input["skip"] : 0
        const next = start + 1
        return { totalCount: items.length, page: { offset: start, count: 1, hasMore: next < items.length }, issues: items.slice(start, next) }
      }
      if (tool === "ListInboxNotifications") return liveList("notifications", [])
      return fakeRead(account, tool, input, call)
    },
  })
  const first = await sameTime.page({ account: "work", request: request({ since: Date.parse("2026-11-01T00:00:00.000Z"), limit: 1 }), now: NOW, call: toolCall("work") })
  assert.deepEqual(first.events.map((event) => event.external_id), ["SAME-1@2026-11-23T09:30:00.000Z"])
  assert.equal(first.more, true)
  const second = await sameTime.page({ account: "work", request: request({ cursor: first.cursor, limit: 1 }), now: NOW, call: toolCall("work") })
  assert.deepEqual(second.events.map((event) => event.external_id), ["SAME-2@2026-11-23T09:30:00.000Z"])
  assert.equal(second.more, false)
})

test("since with limit 1, paged to the end with the cursor, returns each matching event exactly once", async () => {
  const since = Date.parse("2026-11-22T00:00:00.000Z")
  const seen: string[] = []
  let cursor: string | undefined
  for (let pages = 0; pages < 20; pages++) {
    const page = await provider.page({ account: "work", request: request({ limit: 1, ...(cursor === undefined ? { since } : { cursor }) }), now: NOW, call: toolCall("work") })
    seen.push(...page.events.map((event) => event.external_id))
    if (!page.more) break
    cursor = page.cursor
    assert.ok(pages < 19, "the pages did not end")
  }
  assert.deepEqual(seen, [
    "ENG-103@2026-11-22T08:00:00.000Z",
    "ENG-102@2026-11-23T09:30:00.000Z",
    "notification:n-work-2",
    "ENG-101@2026-11-24T10:00:00.000Z",
    "notification:n-work-1",
  ])
  assert.equal(new Set(seen).size, seen.length, "an event repeated across pages")
})

test("the cursor keeps the since floor, so a late event before it is never listed", async () => {
  const since = Date.parse("2026-11-24T10:00:00.000Z")
  const earlier = { ...issueAt("EARLIER", "2026-11-24T09:59:00.000Z") }
  const later = { ...issueAt("LATER", "2026-11-24T10:01:00.000Z") }
  // Linear may show an update late; this fake returns both whatever the updatedAt filter says.
  const late = createProvider({
    plugin: "linear",
    package: "@we-the-rebel-alliance/linear-plugin",
    read: async (account, tool, input, call) => {
      if (tool === "ListIssues") return liveList("issues", [later, earlier])
      if (tool === "ListInboxNotifications") return liveList("notifications", [])
      return fakeRead(account, tool, input, call)
    },
  })
  const first = await late.page({ account: "work", request: request({ since, limit: 1 }), now: NOW, call: toolCall("work") })
  assert.deepEqual(first.events.map((event) => event.external_id), ["LATER@2026-11-24T10:01:00.000Z"])
  const second = await late.page({ account: "work", request: request({ cursor: first.cursor, limit: 1 }), now: NOW, call: toolCall("work") })
  assert.deepEqual(second.events, [])
})

test("an account the fake does not hold is refused", async () => {
  assert.equal(await refusalCode(() => provider.page({ account: "team", request: request(), now: NOW, call: toolCall("team") })), "ACCOUNT_UNKNOWN")
  assert.equal(await refusalCode(() => provider.probe("team", toolCall("team"))), "ACCOUNT_UNKNOWN")
})

test("probe reads the owner and workspace and no content", async () => {
  assert.deepEqual(await provider.probe("personal", toolCall("personal")), {
    source: SOURCE,
    account: "personal",
    owner: { id: "mailto:ada@personal.example", label: "Ada Lane (studio)" },
    trust: "untrusted",
  })
})

test("the issues snapshot is a list of the assigned issues, done rows marked", async () => {
  const snapshot = await provider.issues({ account: "work", now: NOW, call: toolCall("work") })
  assert.equal(snapshot.account, "work")
  assert.equal(snapshot.trust, "untrusted")
  assert.deepEqual(snapshot.data.items, [
    { id: "ENG-101", text: "Queue migration", note: "In Progress" },
    { id: "ENG-102", text: "Rehearsal notes", note: "Done", done: true },
    { id: "ENG-103", text: "Handover", note: "Backlog" },
    { id: "ENG-104", text: "A pasted key", note: "Todo" },
  ])
})

test("the issues snapshot is accepted by the consumer check", async () => {
  const source = findSource(manifest, "linear.issues")
  assert.ok(source !== undefined)
  const accepted = acceptAnswer(source, "work", await provider.issues({ account: "work", now: NOW, call: toolCall("work") }))
  if (!accepted.ok) throw new Error(accepted.failure.message)
  assert.equal(accepted.kind, "snapshot")
})

test("an issue page without page.hasMore is walked by totalCount", async () => {
  // A live `ListIssues` states `totalCount` and the page's `offset` and `count`, and no `hasMore` at all. Two pages of
  // one issue each must both be read, or the second issue never reaches the activity feed.
  const stamp = "2026-11-24T09:00:00.000Z"
  const items = [issueAt("TOT-1", stamp), issueAt("TOT-2", stamp)]
  const skips: number[] = []
  const pages = createProvider({
    plugin: "linear",
    package: "@we-the-rebel-alliance/linear-plugin",
    read: async (account, tool, input, call) => {
      if (tool === "ListIssues") {
        const start = typeof input["skip"] === "number" ? input["skip"] : 0
        skips.push(start)
        const rows = items.slice(start, start + 1)
        // No `hasMore`: only `totalCount` says there is another page.
        return { totalCount: items.length, page: { offset: start, count: rows.length }, issues: rows }
      }
      if (tool === "ListInboxNotifications") return liveList("notifications", [])
      return fakeRead(account, tool, input, call)
    },
  })
  const page = await pages.page({ account: "work", request: request({ since: Date.parse("2026-11-01T00:00:00.000Z"), limit: 10 }), now: NOW, call: toolCall("work") })
  assert.deepEqual(
    page.events.map((event) => event.external_id),
    ["TOT-1@2026-11-24T09:00:00.000Z", "TOT-2@2026-11-24T09:00:00.000Z"],
  )
  // The first page started at the top and the second advanced by the first page's count.
  assert.deepEqual(skips, [0, 1])
  assert.equal(page.more, false)
})
