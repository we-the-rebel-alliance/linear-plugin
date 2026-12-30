import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { describe, test } from "node:test"
import { probeResultProblems, SourceError, type EventsListRequest } from "@we-the-rebel-alliance/plugin-contract/events"
import { decodeBoundCursor } from "@we-the-rebel-alliance/plugin-contract/cursor"
import { consentHash, findSource, manifestHash } from "@we-the-rebel-alliance/plugin-contract/manifest"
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
  assert.equal(page.owner.id, "linear:U-ACME-ADA")
  assert.equal(page.trust, "untrusted")
  assert.deepEqual(
    page.events.map((event) => event.external_id),
    ["ENG-103@2026-11-22T08:00:00.000Z", "ENG-102@2026-11-23T09:30:00.000Z", "notification:n-work-2", "ENG-101@2026-11-24T10:00:00.000Z", "notification:n-work-1"],
  )
  const times = page.events.map((event) => Date.parse(event.occurred_at))
  assert.deepEqual(times, [...times].sort((left, right) => left - right))
})

test("actors are labelled with the Linear namespace, a person kind and their role, and notifications invent none", async () => {
  const page = await provider.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
  const issue = page.events.find((event) => event.external_id === "ENG-101@2026-11-24T10:00:00.000Z")
  assert.ok(issue !== undefined)
  assert.deepEqual(
    issue.actors.map((actor) => [actor.role, actor.id, actor.kind, actor.name]),
    [
      ["assignee", "linear:U-ACME-ADA", "person", "Ada Lane"],
      ["creator", "linear:U-ACME-KAI", "person", "Kai Mensah"],
    ],
  )
  // The source declares its actor namespace, and each actor id keeps the subject after the first colon.
  const source = findSource(manifest, "linear.activity")
  assert.equal(source?.identityService, "linear")
  for (const actor of issue.actors) assert.equal(actor.id.split(":").slice(1).join(":"), actor.id.slice("linear:".length))
  // Labels hold the state and issue label as data, not prose from a provider answer.
  assert.deepEqual(issue.labels, ["assigned", "started", "infra"])
  const notification = page.events.find((event) => event.external_id === "notification:n-work-1")
  assert.ok(notification !== undefined)
  assert.deepEqual(notification.actors, [], "a notification subtitle is prose, not an actor identity")
  assert.deepEqual(notification.labels, ["notification", "issueMention"])
})

test("each alias resolves its own workspace and person, and an unknown alias is refused", async () => {
  const work = await provider.probe("work", toolCall("work"))
  const personal = await provider.probe("personal", toolCall("personal"))
  assert.equal(work.account, "work")
  assert.equal(personal.account, "personal")
  assert.notEqual(work.owner.id, personal.owner.id)
  assert.match(work.owner.label ?? "", /acme/)
  assert.match(personal.owner.label ?? "", /studio/)
  assert.equal(await refusalCode(() => provider.probe("nobody", toolCall("nobody"))), "ACCOUNT_UNKNOWN")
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
  assert.equal(page.owner.id, "linear:U-HOME-ADA")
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
  assert.deepEqual(first.failed, [{ external_id: "feed:issues", code: "UNAVAILABLE", kept: true }])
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
    owner: {
      id: "linear:U-HOME-ADA",
      label: "Ada Lane (studio)",
      orgs: [{ id: "linear-workspace:ws-studio", label: "Studio" }],
    },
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
  assert.equal(snapshot.data.truncated, false)
  assert.equal(snapshot.data.notice, undefined)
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
  const assigneeSkips: number[] = []
  const creatorSkips: number[] = []
  const pages = createProvider({
    plugin: "linear",
    package: "@we-the-rebel-alliance/linear-plugin",
    read: async (account, tool, input, call) => {
      if (tool === "ListIssues") {
        const start = typeof input["skip"] === "number" ? input["skip"] : 0
        const filter = (input["filter"] ?? {}) as Record<string, unknown>
        if ("creator" in filter) creatorSkips.push(start)
        else assigneeSkips.push(start)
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
  assert.deepEqual(assigneeSkips, [0, 1])
  assert.deepEqual(creatorSkips, [0, 1])
  assert.equal(page.more, false)
})

/** A page of rows for a snapshot test, honouring the tool's limit and skip. */
function snapshotPage(key: string, items: readonly Record<string, unknown>[], input: Readonly<Record<string, unknown>>, max = 50): Record<string, unknown> {
  const limit = Math.min(typeof input["limit"] === "number" ? input["limit"] : 25, max)
  const start = typeof input["skip"] === "number" ? input["skip"] : 0
  const rows = items.slice(start, start + limit)
  return {
    totalCount: items.length,
    page: { offset: start, count: rows.length, hasMore: start + rows.length < items.length },
    [key]: rows,
  }
}

test("the owner id is the exact GetCurrentUser.id namespace subject, and email is not identity", async () => {
  const read = async (account: string, tool: string, input: Readonly<Record<string, unknown>>, call: Parameters<typeof fakeRead>[3]) => {
    if (tool === "GetCurrentUser") {
      return {
        user: {
          id: "U-Acme:CASE",
          name: "Ada Lane",
          email: "Ada.Lane@Example.Test",
          organization: { id: "ws-Case", name: "Acme", slug: "acme" },
        },
      }
    }
    return fakeRead(account, tool, input, call)
  }
  const exact = createProvider({ plugin: "linear", package: "@we-the-rebel-alliance/linear-plugin", read })
  const probe = await exact.probe("work", toolCall("work"))
  assert.equal(probe.owner.id, "linear:U-Acme:CASE", "the exact id, case and colon must survive")
  assert.equal(probe.owner.id.startsWith("mailto:"), false)
  assert.deepEqual(probe.owner.orgs, [{ id: "linear-workspace:ws-Case", label: "Acme" }])
  const info = await exact.accountInfo?.("work", toolCall("work"))
  assert.equal(info?.userId, "U-Acme:CASE")
  assert.equal(info?.email, "Ada.Lane@Example.Test", "the provider email is preserved, not lowercased")
  assert.equal(info?.workspace, "Acme")
})

test("an account without email or organization still probes by its exact Linear id without invented workspace authority", async () => {
  const read = async (account: string, tool: string, input: Readonly<Record<string, unknown>>, call: Parameters<typeof fakeRead>[3]) => {
    if (tool === "GetCurrentUser") return { user: { id: "U-ONLY-ID", name: "Ada Lane" } }
    return fakeRead(account, tool, input, call)
  }
  const sparse = createProvider({ plugin: "linear", package: "@we-the-rebel-alliance/linear-plugin", read })
  const probe = await sparse.probe("work", toolCall("work"))
  assert.deepEqual(probe.owner, { id: "linear:U-ONLY-ID", label: "Ada Lane" })
  const page = await sparse.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
  assert.equal(page.owner.id, "linear:U-ONLY-ID")
})

test("provider labels strip control characters, collapse whitespace and drop secret-bearing names", async () => {
  const secret = ["sk", "live", "abcdefghijklmnopqrstuvwx"].join("_")
  const read = async (account: string, tool: string, input: Readonly<Record<string, unknown>>, call: Parameters<typeof fakeRead>[3]) => {
    if (tool !== "GetCurrentUser") return fakeRead(account, tool, input, call)
    return {
      user: {
        id: "U-LABEL",
        name: " Ada\u0000  Lane\nAdmin ",
        displayName: "ada",
        organization: { id: "ws-label", name: "Acme\u0007\n  Corp", slug: "acme\u001b" },
      },
    }
  }
  const dirty = createProvider({ plugin: "linear", package: "@we-the-rebel-alliance/linear-plugin", read })
  const probe = await dirty.probe("work", toolCall("work"))
  assert.deepEqual(probe.owner, {
    id: "linear:U-LABEL",
    label: "Ada Lane Admin (acme)",
    orgs: [{ id: "linear-workspace:ws-label", label: "Acme Corp" }],
  })
  assert.deepEqual(probeResultProblems(probe), [], "a sanitized label must satisfy the contract")
  const info = await dirty.accountInfo?.("work", toolCall("work"))
  assert.equal(info?.workspace, "Acme Corp")
  assert.equal(info?.name, "Ada Lane Admin")

  const secretRead = async (account: string, tool: string, input: Readonly<Record<string, unknown>>, call: Parameters<typeof fakeRead>[3]) => {
    if (tool !== "GetCurrentUser") return fakeRead(account, tool, input, call)
    return {
      user: {
        id: "U-SECRET",
        name: `Ada ${secret}`,
        displayName: "ada",
        organization: { id: "ws-secret", name: `Acme ${secret}`, slug: "acme" },
      },
    }
  }
  const hidden = createProvider({ plugin: "linear", package: "@we-the-rebel-alliance/linear-plugin", read: secretRead })
  const redacted = await hidden.probe("work", toolCall("work"))
  assert.equal(JSON.stringify(redacted).includes(secret), false)
  assert.equal(redacted.owner.label, "ada (acme)")
  assert.deepEqual(redacted.owner.orgs, [{ id: "linear-workspace:ws-secret", label: "acme" }])
  assert.deepEqual(probeResultProblems(redacted), [])
  const withoutLabels = async (account: string, tool: string, input: Readonly<Record<string, unknown>>, call: Parameters<typeof fakeRead>[3]) => {
    if (tool !== "GetCurrentUser") return fakeRead(account, tool, input, call)
    return {
      user: {
        id: "U-NO-LABEL",
        name: `Ada ${secret}`,
        organization: { id: "ws-hidden", name: `Acme ${secret}`, slug: `acme-${secret}` },
      },
    }
  }
  const bare = createProvider({ plugin: "linear", package: "@we-the-rebel-alliance/linear-plugin", read: withoutLabels })
  const bareProbe = await bare.probe("work", toolCall("work"))
  assert.deepEqual(bareProbe.owner, { id: "linear:U-NO-LABEL", label: "U-NO-LABEL" })
  assert.equal(JSON.stringify(bareProbe).includes(secret), false)
  assert.deepEqual(probeResultProblems(bareProbe), [])
})

test("a cursor is bound to the owner/workspace observation and refuses a changed workspace", async () => {
  let changed = false
  const read = async (account: string, tool: string, input: Readonly<Record<string, unknown>>, call: Parameters<typeof fakeRead>[3]) => {
    const value = await fakeRead(account, tool, input, call)
    if (tool === "GetCurrentUser" && changed) {
      const answer = value as { readonly user: Record<string, unknown> }
      return { user: { ...answer.user, organization: { ...(answer.user["organization"] as Record<string, unknown>), id: "ws-other" } } }
    }
    return value
  }
  const bound = createProvider({ plugin: "linear", package: "@we-the-rebel-alliance/linear-plugin", read })
  const first = await bound.page({ account: "work", request: request({ since, limit: 1 }), now: NOW, call: toolCall("work") })
  changed = true
  assert.equal(await refusalCode(() => bound.page({ account: "work", request: request({ cursor: first.cursor }), now: NOW, call: toolCall("work") })), "CURSOR_INVALID")
})

test("a cursor is bound to the host-asserted grant context and refuses a changed grant revision", async () => {
  const principal = (grantId: string, grantRev: number) => ({
    ...toolCall("work"),
    principal: { actor: { kind: "person" as const, id: "acc_person_1" }, owner: { kind: "account" as const, id: "acc_owner_1" }, grantId, grantRev },
  })
  const first = await provider.page({ account: "work", request: request({ since, limit: 1 }), now: NOW, call: principal("grant_1", 1) })
  assert.equal(await refusalCode(() =>
    provider.page({ account: "work", request: request({ cursor: first.cursor }), now: NOW, call: principal("grant_2", 1) }),
  ), "CURSOR_INVALID")
  const same = await provider.page({ account: "work", request: request({ cursor: first.cursor, limit: 2 }), now: NOW, call: principal("grant_1", 1) })
  assert.ok(Array.isArray(same.events))
})

test("a cursor binds actor, agent, onBehalfOf, project, projectRole, claimsVersion and the consent projection", async () => {
  const base = {
    actor: { kind: "agent" as const, id: "agt_work" },
    agent: { kind: "agent" as const, id: "agt_work" },
    onBehalfOf: { kind: "person" as const, id: "acc_ada" },
    owner: { kind: "account" as const, id: "acc_owner" },
    org: "org_1",
    project: "prj_1",
    projectRole: "edit" as const,
    grants: [{ grantId: "grant_1", grantRev: 1 }],
    claimsVersion: 2,
  }
  const withPrincipal = (principal: Record<string, unknown>) => ({ ...toolCall("work"), principal: principal as never })
  const first = await provider.page({ account: "work", request: request({ since, limit: 1 }), now: NOW, call: withPrincipal(base) })
  const decoded = decodeBoundCursor({ plugin: "linear", source: SOURCE, account: "work" }, first.cursor)
  assert.equal(decoded.ok, true)
  if (!decoded.ok) return
  const principal = {
    actor: { kind: "agent", id: "agt_work" },
    agent: { kind: "agent", id: "agt_work" },
    onBehalfOf: { kind: "person", id: "acc_ada" },
    owner: { kind: "account", id: "acc_owner" },
    org: "org_1",
    project: "prj_1",
    projectRole: "edit",
    grants: [["grant_1", 1]],
    claimsVersion: 2,
  }
  const binding = (consent: string | undefined) =>
    createHash("sha256")
      .update(
        JSON.stringify({
          plugin: "linear",
          source: SOURCE,
          ...(consent === undefined ? { manifest: manifestHash(manifest) } : { consent }),
          owner: "linear:U-ACME-ADA",
          workspace: "ws-acme",
          principal,
        }),
      )
      .digest("base64url")
      .slice(0, 22)
  assert.equal(decoded.state["o"], binding(consentHash(manifest)), "the cursor does not bind the consent projection and full principal")
  assert.notEqual(decoded.state["o"], binding(undefined), "the cursor still binds the full manifest hash")
  for (const change of [
    { actor: { kind: "agent", id: "agt_other" } },
    { agent: { kind: "agent", id: "agt_other" } },
    { agent: null },
    { onBehalfOf: { kind: "person", id: "acc_other" } },
    { onBehalfOf: null },
    { project: "prj_2" },
    { projectRole: "view" },
    { claimsVersion: 3 },
    { claimsVersion: null },
    { grants: [{ grantId: "grant_1", grantRev: 2 }] },
    { owner: { kind: "account", id: "acc_other_owner" } },
    { org: "org_2" },
  ]) {
    const changed = await refusalCode(() =>
      provider.page({ account: "work", request: request({ cursor: first.cursor }), now: NOW, call: withPrincipal({ ...base, ...change }) }),
    )
    assert.equal(changed, "CURSOR_INVALID", JSON.stringify(change))
  }
  // Absent and explicit null fields bind the same, and one grant pair equals its list form.
  const minimal = {
    actor: { kind: "person" as const, id: "acc_person_1" },
    owner: { kind: "account" as const, id: "acc_owner_1" },
    grantId: "grant_1",
    grantRev: 1,
  }
  const second = await provider.page({ account: "work", request: request({ since, limit: 1 }), now: NOW, call: withPrincipal(minimal) })
  const third = await provider.page({
    account: "work",
    request: request({ cursor: second.cursor, limit: 2 }),
    now: NOW,
    call: withPrincipal({ ...minimal, agent: null, onBehalfOf: null, project: null, projectRole: null, grants: null, claimsVersion: null, org: null }),
  })
  assert.ok(Array.isArray(third.events))
})

test("a failing feed keeps its previous seen hashes in the returned cursor", async () => {
  let failIssues = false
  const read = async (account: string, tool: string, input: Readonly<Record<string, unknown>>, call: Parameters<typeof fakeRead>[3]) => {
    if (tool === "ListIssues" && failIssues) throw new SourceError({ code: "UNAVAILABLE", what: "Linear's ListIssues failed", next: "Try again." })
    return fakeRead(account, tool, input, call)
  }
  const guarded = createProvider({ plugin: "linear", package: "@we-the-rebel-alliance/linear-plugin", read })
  const binding = { plugin: "linear", source: SOURCE, account: "work" }
  const first = await guarded.page({ account: "work", request: request({ since, limit: 1 }), now: NOW, call: toolCall("work") })
  const before = decodeBoundCursor(binding, first.cursor)
  assert.equal(before.ok, true)
  if (!before.ok) return
  assert.equal(typeof before.state["si"], "string")
  assert.notEqual(before.state["si"], "")
  failIssues = true
  const second = await guarded.page({ account: "work", request: request({ cursor: first.cursor, limit: 2 }), now: NOW, call: toolCall("work") })
  assert.deepEqual(second.failed, [{ external_id: "feed:issues", code: "UNAVAILABLE", kept: true }])
  const after = decodeBoundCursor(binding, second.cursor)
  assert.equal(after.ok, true)
  if (!after.ok) return
  assert.equal(after.state["si"], before.state["si"], "the failed feed lost its seen hashes")
  assert.equal((after.state["i"] as readonly unknown[] | undefined)?.[0], (before.state["i"] as readonly unknown[] | undefined)?.[0])
  assert.equal(after.state["o"], before.state["o"])
})

test("the issues snapshot walks all pages within its cap and marks an over-cap snapshot truncated", async () => {
  const makeIssues = (count: number) =>
    Array.from({ length: count }, (_value, index) => ({
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
      identifier: `BIG-${index + 1}`,
      title: `Issue ${index + 1}`,
      status: "Todo",
      statusType: "unstarted",
      priority: "No priority",
      url: `https://linear.app/acme/issue/BIG-${index + 1}`,
      updatedAt: "2026-11-24T10:00:00.000Z",
    }))
  // Two pages that fit completely are walked and reported complete.
  const small = makeIssues(3)
  const skips: number[] = []
  const complete = createProvider({
    plugin: "linear",
    package: "@we-the-rebel-alliance/linear-plugin",
    read: async (account, tool, input, call) => {
      if (tool === "ListIssues") {
        skips.push(typeof input["skip"] === "number" ? input["skip"] : 0)
        return snapshotPage("issues", small, { ...input, limit: 2 })
      }
      return fakeRead(account, tool, input, call)
    },
  })
  const smallSnapshot = await complete.issues({ account: "work", now: NOW, call: toolCall("work") })
  assert.deepEqual(smallSnapshot.data.items.map((item) => item.id), ["BIG-1", "BIG-2", "BIG-3"])
  assert.equal(smallSnapshot.data.truncated, false)
  assert.deepEqual(skips, [0, 2])

  // More than fifty issues cannot fit the list shape: fifty are returned and truncation is explicit.
  const many = makeIssues(55)
  const capped = createProvider({
    plugin: "linear",
    package: "@we-the-rebel-alliance/linear-plugin",
    read: async (account, tool, input, call) => {
      if (tool === "ListIssues") return snapshotPage("issues", many, input)
      return fakeRead(account, tool, input, call)
    },
  })
  const big = await capped.issues({ account: "work", now: NOW, call: toolCall("work") })
  assert.equal(big.data.items.length, 50)
  assert.equal(big.data.truncated, true)
  assert.match(big.data.notice ?? "", /Incomplete snapshot/)
})

test("the inbox snapshot walks all pages within its cap and marks an over-cap snapshot truncated", async () => {
  const notifications = (count: number) =>
    Array.from({ length: count }, (_value, index) => ({
      id: `n-${index + 1}`,
      type: "issueMention",
      createdAt: "2026-11-24T11:00:00.000Z",
      title: `ENG-${index + 1}: Notice`,
      subject: { identifier: `ENG-${index + 1}`, title: "Notice", url: `https://linear.app/acme/issue/ENG-${index + 1}` },
    }))
  const many = notifications(35)
  const capped = createProvider({
    plugin: "linear",
    package: "@we-the-rebel-alliance/linear-plugin",
    read: async (account, tool, input, call) => {
      if (tool === "ListInboxNotifications") return snapshotPage("notifications", many, input)
      return fakeRead(account, tool, input, call)
    },
  })
  const big = await capped.notifications({ account: "work", now: NOW, call: toolCall("work") })
  assert.equal(big.data.items.length, 30)
  assert.equal(big.data.truncated, true)
  assert.match(big.data.notice ?? "", /Incomplete snapshot/)
  const source = findSource(manifest, "linear.notifications")
  assert.ok(source !== undefined)
  const accepted = acceptAnswer(source, "work", big)
  if (!accepted.ok) throw new Error(accepted.failure.message)
})

test("progress and cycles tables walk pages and mark a capped table truncated", async () => {
  const projects = Array.from({ length: 505 }, (_value, index) => ({
    id: `p-${index + 1}`,
    name: `Project ${index + 1}`,
    status: { name: "In Progress" },
    progressRatio: 0.5,
    updatedAt: "2026-11-24T12:00:00.000Z",
    url: `https://linear.app/acme/project/${index + 1}`,
  }))
  const capped = createProvider({
    plugin: "linear",
    package: "@we-the-rebel-alliance/linear-plugin",
    read: async (account, tool, input, call) => {
      if (tool === "ListProjects") return snapshotPage("projects", projects, input)
      if (tool === "ListCycles") return snapshotPage("cycles", [], input)
      return fakeRead(account, tool, input, call)
    },
  })
  const table = await capped.projects({ account: "work", now: NOW, call: toolCall("work") })
  assert.ok(table.data.rows.length > 0 && table.data.rows.length <= 500)
  assert.equal(table.data.truncated, true)
  assert.match(table.data.notice ?? "", /Incomplete snapshot/)
  const cycles = await capped.cycles({ account: "work", now: NOW, call: toolCall("work") })
  assert.equal(cycles.data.truncated, false)
  assert.equal(cycles.data.notice, undefined)
})

test("a list page that declares more data with count 0 marks snapshots incomplete rather than complete", async () => {
  const stuck = (tool: string, key: string, page: Readonly<Record<string, unknown>>) =>
    createProvider({
      plugin: "linear",
      package: "@we-the-rebel-alliance/linear-plugin",
      read: async (account, name, input, call) => {
        if (name === tool) return { totalCount: 2, page, [key]: [] }
        return fakeRead(account, name, input, call)
      },
    })
  const cases: readonly (readonly [string, string, Readonly<Record<string, unknown>>])[] = [
    ["ListIssues", "issues", { offset: 0, count: 0, hasMore: true }],
    ["ListIssues", "issues", { offset: 0, count: 0 }],
    ["ListInboxNotifications", "notifications", { offset: 0, count: 0, hasMore: true }],
    ["ListProjects", "projects", { offset: 0, count: 0, hasMore: true }],
    ["ListCycles", "cycles", { offset: 0, count: 0, hasMore: true }],
  ]
  for (const [tool, key, page] of cases) {
    const p = stuck(tool, key, page)
    const snapshot =
      key === "issues"
        ? await p.issues({ account: "work", now: NOW, call: toolCall("work") })
        : key === "notifications"
          ? await p.notifications({ account: "work", now: NOW, call: toolCall("work") })
          : key === "projects"
            ? await p.projects({ account: "work", now: NOW, call: toolCall("work") })
            : await p.cycles({ account: "work", now: NOW, call: toolCall("work") })
    const data = snapshot.data as { readonly truncated?: boolean; readonly notice?: string }
    assert.equal(data.truncated, true, `${tool} with count 0 claimed complete`)
    assert.match(data.notice ?? "", /Incomplete snapshot/, tool)
  }
  const empty = createProvider({
    plugin: "linear",
    package: "@we-the-rebel-alliance/linear-plugin",
    read: async (account, name, input, call) => {
      if (name === "ListIssues") return { totalCount: 0, page: { offset: 0, count: 0, hasMore: false }, issues: [] }
      return fakeRead(account, name, input, call)
    },
  })
  const complete = await empty.issues({ account: "work", now: NOW, call: toolCall("work") })
  assert.equal(complete.data.truncated, false)
})

test("a feed page that claims more with count 0 is named failed rather than read complete", async () => {
  const stuck = createProvider({
    plugin: "linear",
    package: "@we-the-rebel-alliance/linear-plugin",
    read: async (account, tool, input, call) => {
      if (tool === "ListIssues") return { totalCount: 2, page: { offset: 0, count: 0, hasMore: true }, issues: [] }
      if (tool === "ListInboxNotifications") return liveList("notifications", [])
      return fakeRead(account, tool, input, call)
    },
  })
  const page = await stuck.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
  assert.deepEqual(page.failed, [{ external_id: "feed:issues", code: "UNAVAILABLE", kept: true }])
})

describe("Event ids and manifest bindings", () => {
  test("issue and notification events carry kind issue with issueId, teamId and notificationId ids", async () => {
    const page = await provider.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
    const issue = page.events.find((event) => event.external_id === "ENG-101@2026-11-24T10:00:00.000Z") as (typeof page.events[number] & { ids?: Record<string, unknown> }) | undefined
    const notification = page.events.find((event) => event.external_id === "notification:n-work-1") as (typeof page.events[number] & { ids?: Record<string, unknown> }) | undefined
    assert.ok(issue !== undefined && notification !== undefined)
    assert.equal(issue.kind, "issue")
    assert.deepEqual(issue.ids, { issueId: "ENG-101", issueUuid: "00000000-0000-4000-8000-000000000101", teamId: "team-eng" })
    assert.equal(notification.kind, "issue")
    assert.deepEqual(notification.ids, {
      notificationId: "n-work-1",
      issueId: "ENG-101",
      issueUuid: "00000000-0000-4000-8000-000000000101",
      teamId: "team-eng",
    })
    for (const event of page.events as (typeof page.events[number] & { ids?: Record<string, unknown> })[]) {
      assert.equal(event.kind, "issue")
      assert.ok(event.ids !== undefined && Object.keys(event.ids).length > 0, event.external_id)
    }
  })

  test("every appliesTo.events mapping maps declared input properties to ids emitted on an issue event", async () => {
    const page = await provider.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
    const emitted = page.events as (typeof page.events[number] & { ids?: Record<string, unknown> })[]
    let mapped = 0
    for (const action of manifest.actions) {
      const declared = new Set(Object.keys(action.input?.properties ?? {}))
      for (const binding of action.appliesTo?.events ?? []) {
        mapped += 1
        for (const [field, source] of Object.entries(binding.input)) {
          assert.ok(declared.has(field), `${action.id} maps declared field ${field}`)
          if (source.startsWith("ids.")) {
            const key = source.slice("ids.".length)
            assert.ok(emitted.some((event) => event.ids !== undefined && Object.hasOwn(event.ids, key)), `${action.id}: an issue event carries ids.${key}`)
          }
        }
        if (binding.promptField !== undefined) assert.equal(Object.hasOwn(binding.input, binding.promptField), false)
      }
    }
    assert.equal(mapped, 4)
    const comment = manifest.actions.find((action) => action.id === "linear.comment")
    assert.deepEqual(comment?.appliesTo?.sources, ["linear.activity", "linear.issues"])
    assert.deepEqual(comment?.appliesTo?.events, [{ kind: "issue", input: { issue: "ids.issueId" }, promptField: "body" }])
    const issueUpdate = manifest.actions.find((action) => action.id === "linear.issue-update")
    assert.deepEqual(issueUpdate?.appliesTo?.sources, ["linear.activity", "linear.issues"])
    assert.deepEqual(issueUpdate?.appliesTo?.events, [{ kind: "issue", input: { issue: "ids.issueId" } }])
    assert.equal(issueUpdate?.appliesTo?.events?.[0]?.promptField, undefined)
    const issueShare = manifest.actions.find((action) => action.id === "linear.issue-share")
    assert.deepEqual(issueShare?.appliesTo?.sources, ["linear.activity", "linear.issues"])
    assert.deepEqual(issueShare?.appliesTo?.events, [{ kind: "issue", input: { issue: "ids.issueId" } }])
    const statusUpdate = manifest.actions.find((action) => action.id === "linear.status-update")
    assert.deepEqual(statusUpdate?.appliesTo?.sources, ["linear.projects"])
    assert.equal(statusUpdate?.appliesTo?.events, undefined)
    const mark = manifest.actions.find((action) => action.id === "linear.notification-mark")
    assert.deepEqual(mark?.appliesTo?.sources, ["linear.notifications"])
    assert.equal(mark?.appliesTo?.events, undefined)
    const documentSave = manifest.actions.find((action) => action.id === "linear.document-save")
    assert.deepEqual(documentSave?.appliesTo, { sources: ["linear.documents"] })
    const issueDelete = manifest.actions.find((action) => action.id === "linear.issue-delete")
    assert.deepEqual(issueDelete?.appliesTo, { sources: ["linear.activity", "linear.issues"], events: [{ kind: "issue", input: { issue: "ids.issueId" } }] })
    for (const id of ["linear.project-create", "linear.project-update", "linear.milestone-create"]) {
      assert.deepEqual(manifest.actions.find((action) => action.id === id)?.appliesTo, { sources: ["linear.projects"] }, id)
    }
    assert.equal(manifest.actions.find((action) => action.id === "linear.label-create")?.appliesTo, undefined)
    assert.equal(manifest.actions.find((action) => action.id === "linear.reminder-set")?.appliesTo, undefined)
    const revoke = manifest.actions.find((action) => action.id === "linear.revoke")
    assert.equal(revoke?.appliesTo, undefined)
    // No action binding matches plain issue events (without ids.notificationId) with a notification id field.
    const plainIssue = emitted.find((event) => event.ids !== undefined && !Object.hasOwn(event.ids, "notificationId"))
    assert.ok(plainIssue !== undefined)
    for (const action of manifest.actions) {
      for (const binding of action.appliesTo?.events ?? []) {
        if (binding.kind !== plainIssue.kind) continue
        for (const source of Object.values(binding.input)) {
          if (source.startsWith("ids.")) {
            const key = source.slice("ids.".length)
            assert.equal(Object.hasOwn(plainIssue.ids ?? {}, key), true, `${action.id} binds ids.${key} on kind "${plainIssue.kind}" missing from plain issue events`)
          }
        }
      }
    }
  })
})

describe("Backfill, bursts, author filter and rate limits", () => {
  const MAX_CURSOR = 1024

  test("90-day backfill over 1,250 issues completes with no truncation, no duplicates and O(N) calls", async () => {
    const start = Date.parse("2026-08-27T00:00:00.000Z")
    const totalIssues = 1250
    const allIssues = Array.from({ length: totalIssues }, (_value, index) => {
      // Spread across 90 days (roughly 14 issues per day, oldest first).
      const updated = start + index * 100 * 60_000
      return issueAt(`BF-${String(index + 1).padStart(4, "0")}`, new Date(updated).toISOString())
    })
    let listIssueCalls = 0
    const read = async (account: string, tool: string, input: Readonly<Record<string, unknown>>, call: Parameters<typeof fakeRead>[3]) => {
      if (tool === "ListIssues") {
        listIssueCalls++
        const filter = (input["filter"] ?? {}) as Record<string, Record<string, unknown>>
        if (filter["creator"]?.["$is"] === "current") return liveList("issues", [])
        const afterValue = filter["updatedAt"]?.["$after"] as string | undefined
        const floor = afterValue === undefined ? 0 : Date.parse(afterValue.length === 10 ? `${afterValue}T00:00:00.000Z` : afterValue)
        const asc = input["orderDirection"] === "ASC"
        const matched = allIssues
          .filter((item) => Date.parse(String(item["updatedAt"])) > floor)
          .sort((left, right) => {
            const diff = Date.parse(String(left["updatedAt"])) - Date.parse(String(right["updatedAt"]))
            return asc ? diff : -diff
          })
        return snapshotPage("issues", matched, input)
      }
      if (tool === "ListInboxNotifications") return liveList("notifications", [])
      return fakeRead(account, tool, input, call)
    }
    const p = createProvider({ plugin: "linear", package: "@we-the-rebel-alliance/linear-plugin", read })
    const collected: string[] = []
    let cursor: string | undefined
    let pages = 0
    for (;;) {
      pages++
      assert.ok(pages <= 20, "backfill did not finish within expected pages")
      const page = await p.page({
        account: "work",
        request: request({ limit: 100, ...(cursor === undefined ? { since: start } : { cursor }) }),
        now: NOW,
        call: toolCall("work"),
      })
      assert.equal(page.gap, undefined, "backfill must not emit a truncation gap")
      assert.ok(page.cursor.length <= MAX_CURSOR, `cursor length ${page.cursor.length} exceeded ${MAX_CURSOR}`)
      collected.push(...page.events.map((event) => event.external_id))
      if (!page.more) break
      cursor = page.cursor
    }
    assert.equal(collected.length, totalIssues)
    assert.equal(new Set(collected).size, totalIssues, "duplicate events emitted across 90-day backfill")
    assert.equal(collected[0]?.startsWith("BF-0001@"), true)
    assert.equal(collected[collected.length - 1]?.startsWith("BF-1250@"), true)
    // 1,250 issues at 50/page across 13 pages: O(N) ASC needs ~52 assignee calls (+ 13 empty creator calls),
    // far below the O(N²) DESC cost (~180+ calls).
    assert.ok(listIssueCalls <= 90, `expected O(N) ListIssues calls (<= 90), got ${listIssueCalls}`)
  })

  test("DESC-only server with >1,000 issues reads the full 90-day window without truncating at 1,000", async () => {
    const start = Date.parse("2026-08-27T00:00:00.000Z")
    const totalIssues = 1100
    const descIssues = Array.from({ length: totalIssues }, (_value, index) => {
      const updated = start + index * 100 * 60_000
      return issueAt(`DSC-${String(index + 1).padStart(4, "0")}`, new Date(updated).toISOString())
    }).reverse()
    const read = async (account: string, tool: string, input: Readonly<Record<string, unknown>>, call: Parameters<typeof fakeRead>[3]) => {
      if (tool === "ListIssues") {
        const filter = (input["filter"] ?? {}) as Record<string, Record<string, unknown>>
        if (filter["creator"]?.["$is"] === "current") return liveList("issues", [])
        // Intentionally ignore orderDirection and always return newest-first.
        return snapshotPage("issues", descIssues, input)
      }
      if (tool === "ListInboxNotifications") return liveList("notifications", [])
      return fakeRead(account, tool, input, call)
    }
    const p = createProvider({ plugin: "linear", package: "@we-the-rebel-alliance/linear-plugin", read })
    const page = await p.page({ account: "work", request: request({ since: start, limit: 100 }), now: NOW, call: toolCall("work") })
    assert.equal(page.gap, undefined, "DESC fallback must not truncate at 1,000 issues")
    assert.equal(page.events.length, 100)
    assert.equal(page.events[0]?.external_id.startsWith("DSC-0001@"), true)
    assert.equal(page.more, true)
  })

  test("same-day burst of 600 issues scales O(N) using verified skip bookmarks", async () => {
    const dayStart = Date.parse("2026-11-20T08:00:00.000Z")
    const totalIssues = 600
    const allIssues = Array.from({ length: totalIssues }, (_value, index) =>
      issueAt(`DAY-${String(index + 1).padStart(4, "0")}`, new Date(dayStart + index * 1000).toISOString()),
    )
    let assigneeCalls = 0
    const read = async (account: string, tool: string, input: Readonly<Record<string, unknown>>, call: Parameters<typeof fakeRead>[3]) => {
      if (tool === "ListIssues") {
        const filter = (input["filter"] ?? {}) as Record<string, Record<string, unknown>>
        if (filter["creator"]?.["$is"] === "current") return liveList("issues", [])
        assigneeCalls++
        return snapshotPage("issues", allIssues, input)
      }
      if (tool === "ListInboxNotifications") return liveList("notifications", [])
      return fakeRead(account, tool, input, call)
    }
    const p = createProvider({ plugin: "linear", package: "@we-the-rebel-alliance/linear-plugin", read })
    const collected: string[] = []
    let cursor: string | undefined
    for (let i = 0; i < 10; i++) {
      const page = await p.page({
        account: "work",
        request: request({ limit: 100, ...(cursor === undefined ? { since: dayStart } : { cursor }) }),
        now: NOW,
        call: toolCall("work"),
      })
      assert.ok(page.cursor.length <= MAX_CURSOR)
      collected.push(...page.events.map((event) => event.external_id))
      if (!page.more) break
      cursor = page.cursor
    }
    assert.equal(collected.length, totalIssues)
    assert.equal(new Set(collected).size, totalIssues)
    // With same-day skip bookmarks, 600 issues at 100/page (with 2-min lookback = 120 items) stays O(N).
    assert.ok(assigneeCalls <= 40, `expected O(N) same-day calls (<= 40), got ${assigneeCalls}`)
  })

  test("burst of >24 updates (and >80 overflow burst) at the same timestamp produces zero duplicates", async () => {
    const stamp = "2026-11-24T12:00:00.000Z"
    const count = 110
    let items = Array.from({ length: count }, (_value, index) => issueAt(`BURST-${String(index + 1).padStart(3, "0")}`, stamp))
    const read = async (account: string, tool: string, input: Readonly<Record<string, unknown>>, call: Parameters<typeof fakeRead>[3]) => {
      if (tool === "ListIssues") {
        const filter = (input["filter"] ?? {}) as Record<string, Record<string, unknown>>
        if (filter["creator"]?.["$is"] === "current") return liveList("issues", [])
        return snapshotPage("issues", items, input)
      }
      if (tool === "ListInboxNotifications") return liveList("notifications", [])
      return fakeRead(account, tool, input, call)
    }
    const p = createProvider({ plugin: "linear", package: "@we-the-rebel-alliance/linear-plugin", read })
    const first = await p.page({ account: "work", request: request({ since: Date.parse("2026-11-24T00:00:00.000Z"), limit: 150 }), now: NOW, call: toolCall("work") })
    assert.equal(first.events.length, count)
    assert.ok(first.cursor.length <= MAX_CURSOR, `cursor length ${first.cursor.length} exceeded ${MAX_CURSOR}`)

    // Next poll with no changes must return zero duplicates.
    const second = await p.page({ account: "work", request: request({ cursor: first.cursor, limit: 150 }), now: NOW, call: toolCall("work") })
    assert.deepEqual(second.events, [])

    // A late arrival inside the newest covered tail plus one new item are both delivered once.
    items = [
      ...items,
      issueAt("BURST-095B", stamp),
      issueAt("BURST-999", "2026-11-24T12:00:01.000Z"),
    ].sort((left, right) => {
      const diff = Date.parse(String(left["updatedAt"])) - Date.parse(String(right["updatedAt"]))
      if (diff !== 0) return diff
      return String(left["identifier"]).localeCompare(String(right["identifier"]))
    })
    const third = await p.page({ account: "work", request: request({ cursor: second.cursor, limit: 150 }), now: NOW, call: toolCall("work") })
    assert.deepEqual(
      third.events.map((event) => event.external_id),
      [`BURST-095B@${stamp}`, "BURST-999@2026-11-24T12:00:01.000Z"],
    )
    const fourth = await p.page({ account: "work", request: request({ cursor: third.cursor, limit: 150 }), now: NOW, call: toolCall("work") })
    assert.deepEqual(fourth.events, [])
  })

  test("plain errors and 429 rate limits isolate per feed with retryAfterSec, and restart resumes cleanly", async () => {
    const start = Date.parse("2026-11-01T00:00:00.000Z")
    const items = Array.from({ length: 6 }, (_value, index) =>
      issueAt(`RES-${index + 1}`, new Date(Date.parse("2026-11-20T10:00:00.000Z") + index * 3_600_000).toISOString()),
    )
    let mode: "ok" | "plain" | "ratelimit" = "ok"
    const makeRead = () => async (account: string, tool: string, input: Readonly<Record<string, unknown>>, call: Parameters<typeof fakeRead>[3]) => {
      if (tool === "ListIssues") {
        if (mode === "plain") throw new Error("socket hang up")
        if (mode === "ratelimit") {
          const err = Object.assign(new Error("Too many requests"), { status: 429, headers: { "retry-after": "30" } })
          throw err
        }
        const filter = (input["filter"] ?? {}) as Record<string, Record<string, unknown>>
        if (filter["creator"]?.["$is"] === "current") return liveList("issues", [])
        return snapshotPage("issues", items, input)
      }
      return fakeRead(account, tool, input, call)
    }

    const p1 = createProvider({ plugin: "linear", package: "@we-the-rebel-alliance/linear-plugin", read: makeRead() })
    const first = await p1.page({ account: "work", request: request({ since: start, limit: 2 }), now: NOW, call: toolCall("work") })
    assert.deepEqual(first.events.map((event) => event.external_id.split("@")[0]), ["RES-1", "RES-2"])
    assert.equal(first.more, true)

    // Plain non-SourceError does not abort notifications feed.
    mode = "plain"
    const plainFail = await p1.page({ account: "work", request: request({ cursor: first.cursor, limit: 2 }), now: NOW, call: toolCall("work") })
    assert.deepEqual(plainFail.failed, [{ external_id: "feed:issues", code: "UNAVAILABLE", kept: true }])
    assert.ok(plainFail.events.every((event) => event.external_id.startsWith("notification:")))

    // 429 rate-limit surfaces RATE_LIMITED with retryAfterSec without dropping cursor progress.
    mode = "ratelimit"
    const rateLimited = await p1.page({ account: "work", request: request({ cursor: plainFail.cursor, limit: 2 }), now: NOW, call: toolCall("work") })
    assert.deepEqual(rateLimited.failed, [{ external_id: "feed:issues", code: "RATE_LIMITED", kept: true, retryAfterSec: 30 }])

    // Fresh provider instance (simulating restart) resumes cleanly from the saved cursor with zero loss or duplicates.
    mode = "ok"
    const p2 = createProvider({ plugin: "linear", package: "@we-the-rebel-alliance/linear-plugin", read: makeRead() })
    const resumed = await p2.page({ account: "work", request: request({ cursor: rateLimited.cursor, limit: 10 }), now: NOW, call: toolCall("work") })
    assert.equal(resumed.failed, undefined)
    assert.deepEqual(
      resumed.events.map((event) => event.external_id.split("@")[0]),
      ["RES-3", "RES-4", "RES-5", "RES-6"],
    )
    assert.equal(resumed.more, false)
  })

  test("includes non-assignee issues created by the current user alongside assigned issues and notifications", async () => {
    const authoredOnly = {
      ...issueAt("AUTH-1", "2026-11-24T10:30:00.000Z"),
      assignee: { id: "U-ACME-KAI", name: "Kai Mensah" },
      creator: { id: "U-ACME-ADA", name: "Ada Lane" },
    }
    const read = async (account: string, tool: string, input: Readonly<Record<string, unknown>>, call: Parameters<typeof fakeRead>[3]) => {
      if (tool === "ListIssues") {
        const filter = (input["filter"] ?? {}) as Record<string, Record<string, unknown>>
        if (filter["creator"]?.["$is"] === "current") return liveList("issues", [authoredOnly])
        return fakeRead(account, tool, input, call)
      }
      return fakeRead(account, tool, input, call)
    }
    const p = createProvider({ plugin: "linear", package: "@we-the-rebel-alliance/linear-plugin", read })
    const page = await p.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
    const authored = page.events.find((event) => event.external_id === "AUTH-1@2026-11-24T10:30:00.000Z")
    assert.ok(authored !== undefined, "expected authored-only issue to be included")
    assert.deepEqual(authored.labels, ["created", "unstarted"])
    assert.ok(page.events.some((event) => event.external_id.startsWith("ENG-101@")), "expected assigned issue")
    assert.ok(page.events.some((event) => event.external_id === "notification:n-work-1"), "expected mention notification")

    // If only the creator sub-feed fails, assigned issues and notifications still succeed.
    const creatorBroken = createProvider({
      plugin: "linear",
      package: "@we-the-rebel-alliance/linear-plugin",
      read: async (account, tool, input, call) => {
        if (tool === "ListIssues" && ((input["filter"] ?? {}) as Record<string, Record<string, unknown>>)["creator"]?.["$is"] === "current") {
          throw new Error("creator filter unsupported")
        }
        return fakeRead(account, tool, input, call)
      },
    })
    const partial = await creatorBroken.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
    assert.deepEqual(partial.failed, [{ external_id: "feed:created", code: "UNAVAILABLE", kept: true }])
    assert.ok(partial.events.some((event) => event.external_id.startsWith("ENG-101@")))
    assert.ok(partial.events.some((event) => event.external_id === "notification:n-work-1"))
  })

  test("all feeds failing prefers NEEDS_SIGN_IN over RATE_LIMITED", async () => {
    const p = createProvider({
      plugin: "linear",
      package: "@we-the-rebel-alliance/linear-plugin",
      read: async (account, tool, input, call) => {
        if (tool === "ListIssues") throw new SourceError({ code: "RATE_LIMITED", what: "rate limited", next: "Wait.", retryAfterSec: 60 })
        if (tool === "ListInboxNotifications") throw new SourceError({ code: "NEEDS_SIGN_IN", what: "sign in expired", next: "Sign in." })
        return fakeRead(account, tool, input, call)
      },
    })
    assert.equal(await refusalCode(() => p.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })), "NEEDS_SIGN_IN")
  })

  test("encodeCursorWithBudget stays <= 1024 chars with a frozen 80-hash bucket and with oversized external_ids", async () => {
    const stamp = "2026-11-24T12:00:00.000Z"
    const burst = Array.from({ length: 85 }, (_value, index) => issueAt(`FRZ-${String(index + 1).padStart(3, "0")}`, stamp))
    const authored = issueAt("CRT-1", stamp)
    let failAssignee = false
    const p = createProvider({
      plugin: "linear",
      package: "@we-the-rebel-alliance/linear-plugin",
      read: async (account, tool, input, call) => {
        if (tool === "ListIssues") {
          const filter = (input["filter"] ?? {}) as Record<string, Record<string, unknown>>
          if (filter["creator"]?.["$is"] === "current") return liveList("issues", failAssignee ? [authored] : [])
          if (failAssignee) throw new SourceError({ code: "UNAVAILABLE", what: "down", next: "Retry." })
          return snapshotPage("issues", burst, input)
        }
        if (tool === "ListInboxNotifications") return liveList("notifications", [])
        return fakeRead(account, tool, input, call)
      },
    })
    const first = await p.page({ account: "work", request: request({ since: Date.parse("2026-11-24T00:00:00.000Z"), limit: 100 }), now: NOW, call: toolCall("work") })
    assert.ok(first.cursor.length <= MAX_CURSOR)
    failAssignee = true
    const second = await p.page({ account: "work", request: request({ cursor: first.cursor, limit: 100 }), now: NOW, call: toolCall("work") })
    assert.ok(second.cursor.length <= MAX_CURSOR, `frozen cursor ${second.cursor.length} exceeded ${MAX_CURSOR}`)
    assert.deepEqual(second.failed, [{ external_id: "feed:issues", code: "UNAVAILABLE", kept: true }])

    // Pathological oversized external_ids (near EVENT_LIMITS.externalId) never throw from encodeBoundCursor.
    const longId = `LONG-${"x".repeat(480)}`
    const huge = createProvider({
      plugin: "linear",
      package: "@we-the-rebel-alliance/linear-plugin",
      read: async (account, tool, input, call) => {
        if (tool === "ListIssues") return liveList("issues", [{ ...issueAt(longId, stamp), id: "00000000-0000-4000-8000-000000000999" }])
        if (tool === "ListInboxNotifications") {
          return liveList("notifications", [{ id: `n-${"y".repeat(480)}`, type: "issueMention", createdAt: stamp, title: "Long notification" }])
        }
        return fakeRead(account, tool, input, call)
      },
    })
    const hugePage = await huge.page({ account: "work", request: request({ since: Date.parse("2026-11-24T00:00:00.000Z"), limit: 10 }), now: NOW, call: toolCall("work") })
    assert.ok(hugePage.cursor.length <= MAX_CURSOR, `huge-id cursor ${hugePage.cursor.length} exceeded ${MAX_CURSOR}`)
  })

  test("stateOf rejects malformed optional cursor fields with CURSOR_INVALID", async () => {
    const first = await provider.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
    const decoded = decodeBoundCursor({ plugin: "linear", source: SOURCE, account: "work" }, first.cursor)
    assert.equal(decoded.ok, true)
    if (!decoded.ok) return
    const payload = JSON.parse(Buffer.from(first.cursor, "base64url").toString("utf8")) as Record<string, unknown>
    for (const [key, badValue] of [
      ["oi", ["bad"]],
      ["oc", "not-a-pos"],
      ["on", [123, 456]],
      ["is", [1, -1]],
      ["cs", ["day", 0]],
    ] as const) {
      const tampered = Buffer.from(JSON.stringify({ ...payload, [key]: badValue }), "utf8").toString("base64url")
      assert.equal(
        await refusalCode(() => provider.page({ account: "work", request: request({ cursor: tampered }), now: NOW, call: toolCall("work") })),
        "CURSOR_INVALID",
        `expected CURSOR_INVALID for malformed ${key}`,
      )
    }
  })

  test("backtracking handles exact-since ties and reports a gap instead of silent completion when maxPages is exhausted", async () => {
    const dayStart = Date.parse("2026-11-20T08:00:00.000Z")
    // Two items strictly before nextLine (so skip > 0), then 60 items shifting across exact since.
    const items = Array.from({ length: 120 }, (_value, index) => {
      const stamp = index < 2 ? dayStart : dayStart + 180_000 + index * 1000
      return issueAt(`BT-${String(index + 1).padStart(3, "0")}`, new Date(stamp).toISOString())
    })
    let calls = 0
    const p1 = createProvider({
      plugin: "linear",
      package: "@we-the-rebel-alliance/linear-plugin",
      read: async (account, tool, input, call) => {
        if (tool === "ListIssues") {
          const filter = (input["filter"] ?? {}) as Record<string, Record<string, unknown>>
          if (filter["creator"]?.["$is"] === "current") return liveList("issues", [])
          calls++
          return snapshotPage("issues", items, input)
        }
        if (tool === "ListInboxNotifications") return liveList("notifications", [])
        return fakeRead(account, tool, input, call)
      },
    })
    const first = await p1.page({ account: "work", request: request({ since: dayStart, limit: 100 }), now: NOW, call: toolCall("work") })
    assert.equal(first.events.length, 100)
    assert.equal(first.more, true)
    assert.equal(calls, 3)

    // Craft a huge same-day skip bookmark (> 10,000) where every backtrack sees items strictly after `since`,
    // exhausting maxPages/maxBacktracks instead of silently returning { changes: [], hasMore: false }.
    const payload = JSON.parse(Buffer.from(first.cursor, "base64url").toString("utf8")) as Record<string, unknown>
    const hugeSkipCursor = Buffer.from(JSON.stringify({ ...payload, is: [Math.floor((dayStart - 1) / 86_400_000), 15_000] }), "utf8").toString("base64url")
    const afterSinceItem = issueAt("LATE-1", new Date(dayStart + 600_000).toISOString())
    const shiftedBacktrack = createProvider({
      plugin: "linear",
      package: "@we-the-rebel-alliance/linear-plugin",
      read: async (account, tool, input, call) => {
        if (tool === "ListIssues") {
          const filter = (input["filter"] ?? {}) as Record<string, Record<string, unknown>>
          if (filter["creator"]?.["$is"] === "current") return liveList("issues", [])
          const offset = typeof input["skip"] === "number" ? input["skip"] : 0
          return { totalCount: 20_000, page: { offset, count: 1, hasMore: true }, issues: [afterSinceItem] }
        }
        if (tool === "ListInboxNotifications") return liveList("notifications", [])
        return fakeRead(account, tool, input, call)
      },
    })
    const exhausted = await shiftedBacktrack.page({ account: "work", request: request({ cursor: hugeSkipCursor, limit: 100 }), now: NOW, call: toolCall("work") })
    assert.equal(exhausted.more, true)
    assert.equal(exhausted.events.length, 1, "jumping to skip 0 on final page recovers the item at offset 0")

    // When skip=0 also yields no fresh items at maxPages (e.g., already-consumed items), it emits a gap rather than silent completion.
    const alreadySeenItem = issueAt("BT-003", new Date(dayStart + 182_000).toISOString())
    const staleBacktrack = createProvider({
      plugin: "linear",
      package: "@we-the-rebel-alliance/linear-plugin",
      read: async (account, tool, input, call) => {
        if (tool === "ListIssues") {
          const filter = (input["filter"] ?? {}) as Record<string, Record<string, unknown>>
          if (filter["creator"]?.["$is"] === "current") return liveList("issues", [])
          const offset = typeof input["skip"] === "number" ? input["skip"] : 0
          return { totalCount: 20_000, page: { offset, count: 1, hasMore: true }, issues: [alreadySeenItem] }
        }
        if (tool === "ListInboxNotifications") return liveList("notifications", [])
        return fakeRead(account, tool, input, call)
      },
    })
    const stale = await staleBacktrack.page({ account: "work", request: request({ cursor: hugeSkipCursor, limit: 100 }), now: NOW, call: toolCall("work") })
    assert.equal(stale.more, true)
    assert.ok(stale.gap !== undefined, "exhausted backtrack with zero fresh items must emit a gap instead of silent completion")

    // Exact-since ms tie: when skip lands on an item at exact `since`, backtrack steps back so shifted items at `since` are not skipped.
    const exactStamp = new Date(dayStart + 39_000).toISOString()
    const exactItems = Array.from({ length: 60 }, (_value, index) => issueAt(`EX-${String(index + 1).padStart(2, "0")}`, index === 0 ? new Date(dayStart).toISOString() : exactStamp))
    const { oi: _oi, ...basePayload } = payload
    const exactCursor = Buffer.from(JSON.stringify({ ...basePayload, f: dayStart, i: [dayStart + 159_000, "EX-00"], si: "", is: [Math.floor((dayStart - 1) / 86_400_000), 50] }), "utf8").toString("base64url")
    const seenSkips: number[] = []
    const tieProvider = createProvider({
      plugin: "linear",
      package: "@we-the-rebel-alliance/linear-plugin",
      read: async (account, tool, input, call) => {
        if (tool === "ListIssues") {
          const filter = (input["filter"] ?? {}) as Record<string, Record<string, unknown>>
          if (filter["creator"]?.["$is"] === "current") return liveList("issues", [])
          const offset = typeof input["skip"] === "number" ? input["skip"] : 0
          seenSkips.push(offset)
          return snapshotPage("issues", exactItems, input)
        }
        if (tool === "ListInboxNotifications") return liveList("notifications", [])
        return fakeRead(account, tool, input, call)
      },
    })
    const tied = await tieProvider.page({ account: "work", request: request({ cursor: exactCursor, limit: 100 }), now: NOW, call: toolCall("work") })
    assert.deepEqual(seenSkips, [50, 0, 50], "must backtrack from 50 to 0 when first item shares exact since ms")
    assert.equal(tied.events.some((event) => event.external_id.startsWith("EX-02@")), true)
  })

  test("recovery after transient feed:created failure does not duplicate issues already delivered by feed:issues", async () => {
    const shared = {
      ...issueAt("BOTH-1", "2026-11-24T10:00:00.000Z"),
      assignee: { id: "U-ACME-ADA", name: "Ada Lane" },
      creator: { id: "U-ACME-ADA", name: "Ada Lane" },
    }
    const authoredOnly = {
      ...issueAt("ONLY-C", "2026-11-24T10:05:00.000Z"),
      assignee: { id: "U-ACME-KAI", name: "Kai Mensah" },
      creator: { id: "U-ACME-ADA", name: "Ada Lane" },
    }
    let failCreated = true
    const p = createProvider({
      plugin: "linear",
      package: "@we-the-rebel-alliance/linear-plugin",
      read: async (account, tool, input, call) => {
        if (tool === "ListIssues") {
          const filter = (input["filter"] ?? {}) as Record<string, Record<string, unknown>>
          if (filter["creator"]?.["$is"] === "current") {
            if (failCreated) throw new SourceError({ code: "UNAVAILABLE", what: "transient", next: "Retry." })
            return liveList("issues", [shared, authoredOnly])
          }
          return liveList("issues", [shared])
        }
        if (tool === "ListInboxNotifications") return liveList("notifications", [])
        return fakeRead(account, tool, input, call)
      },
    })
    const first = await p.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
    assert.deepEqual(first.events.map((event) => event.external_id), ["BOTH-1@2026-11-24T10:00:00.000Z"])
    assert.deepEqual(first.failed, [{ external_id: "feed:created", code: "UNAVAILABLE", kept: true }])

    failCreated = false
    const second = await p.page({ account: "work", request: request({ cursor: first.cursor }), now: NOW, call: toolCall("work") })
    assert.equal(second.failed, undefined)
    assert.deepEqual(second.events.map((event) => event.external_id), ["ONLY-C@2026-11-24T10:05:00.000Z"])
  })

  test("recovery after transient feed:created failure advances createdAt across suppressed shared items (hasMore true and false)", async () => {
    const start = Date.parse("2026-11-20T08:00:00.000Z")
    const sharedItems = Array.from({ length: 10 }, (_value, index) => ({
      ...issueAt(`SHR-${String(index + 1).padStart(2, "0")}`, new Date(start + index * 60_000).toISOString()),
      assignee: { id: "U-ACME-ADA", name: "Ada Lane" },
      creator: { id: "U-ACME-ADA", name: "Ada Lane" },
    }))
    let failCreated = true
    let dropFromIssues = false
    let pageCalls = 0
    const p = createProvider({
      plugin: "linear",
      package: "@we-the-rebel-alliance/linear-plugin",
      read: async (account, tool, input, call) => {
        if (tool === "ListIssues") {
          const filter = (input["filter"] ?? {}) as Record<string, Record<string, unknown>>
          if (filter["creator"]?.["$is"] === "current") {
            if (failCreated) throw new SourceError({ code: "UNAVAILABLE", what: "transient", next: "Retry." })
            const limit = Math.min(typeof input["limit"] === "number" ? input["limit"] : 25, 6)
            return snapshotPage("issues", sharedItems, { ...input, limit }, 6)
          }
          return snapshotPage("issues", dropFromIssues ? [] : sharedItems, input)
        }
        if (tool === "ListInboxNotifications") return liveList("notifications", [])
        return fakeRead(account, tool, input, call)
      },
    })

    // Page 1: issues delivers all 10 shared items while created fails.
    const first = await p.page({ account: "work", request: request({ since: start, limit: 100 }), now: NOW, call: toolCall("work") })
    assert.equal(first.events.length, 10)
    assert.deepEqual(first.failed, [{ external_id: "feed:created", code: "UNAVAILABLE", kept: true }])

    // Recovery with limit: 5 where created returns >= limit + 1 shared items (hasMore: true):
    // createdAt must advance past suppressed items so pagination terminates with no empty-page loop.
    failCreated = false
    let cursor = first.cursor
    for (;;) {
      pageCalls++
      assert.ok(pageCalls <= 5, `recovery looped indefinitely after ${pageCalls} pages`)
      const next = await p.page({ account: "work", request: request({ cursor, limit: 5 }), now: NOW, call: toolCall("work") })
      assert.deepEqual(next.events, [])
      assert.equal(next.failed, undefined)
      cursor = next.cursor
      if (!next.more) break
    }

    // Even after shared items leave issuesKnownIds (e.g. past LOOKBACK_MS), created must not re-emit them.
    dropFromIssues = true
    const later = await p.page({ account: "work", request: request({ cursor, limit: 10 }), now: NOW, call: toolCall("work") })
    assert.deepEqual(later.events, [])
    assert.equal(later.more, false)

    // Also verify hasMore: false recovery advances createdAt immediately.
    failCreated = true
    dropFromIssues = false
    const firstSingle = await p.page({ account: "work", request: request({ since: start, limit: 100 }), now: NOW, call: toolCall("work") })
    failCreated = false
    const recoveredSingle = await p.page({ account: "work", request: request({ cursor: firstSingle.cursor, limit: 100 }), now: NOW, call: toolCall("work") })
    assert.deepEqual(recoveredSingle.events, [])
    assert.equal(recoveredSingle.more, false)
    dropFromIssues = true
    const afterSingle = await p.page({ account: "work", request: request({ cursor: recoveredSingle.cursor, limit: 100 }), now: NOW, call: toolCall("work") })
    assert.deepEqual(afterSingle.events, [])
  })

  test("merged issues/created failures and notifications failures carry kept: true, keep more false, and retry from the cursor", async () => {
    let failIssues = true
    let failCreated = true
    let failNotifications = false
    const p = createProvider({
      plugin: "linear",
      package: "@we-the-rebel-alliance/linear-plugin",
      read: async (account, tool, input, call) => {
        if (tool === "ListIssues") {
          const filter = (input["filter"] ?? {}) as Record<string, Record<string, unknown>>
          if (filter["creator"]?.["$is"] === "current" && failCreated) {
            throw new SourceError({ code: "RATE_LIMITED", what: "created throttled", next: "Wait.", retryAfterSec: 45 })
          }
          if (filter["assignee"]?.["$is"] === "current" && failIssues) {
            throw new SourceError({ code: "RATE_LIMITED", what: "issues throttled", next: "Wait.", retryAfterSec: 20 })
          }
        }
        if (tool === "ListInboxNotifications" && failNotifications) {
          throw new SourceError({ code: "UNAVAILABLE", what: "inbox unavailable", next: "Retry." })
        }
        return fakeRead(account, tool, input, call)
      },
    })

    // Both issues sub-feeds fail with the same code: collapsed entry keeps max retryAfterSec, kept: true, and more: false.
    const first = await p.page({ account: "work", request: request({ since }), now: NOW, call: toolCall("work") })
    assert.deepEqual(first.events.map((event) => event.external_id), ["notification:n-work-2", "notification:n-work-1"])
    assert.deepEqual(first.failed, [{ external_id: "feed:issues", code: "RATE_LIMITED", kept: true, retryAfterSec: 45 }])
    assert.equal(first.more, false)

    // Retry with the returned cursor recovers the issue items while notifications failing sets kept: true and more: false.
    failIssues = false
    failCreated = false
    failNotifications = true
    const second = await p.page({ account: "work", request: request({ cursor: first.cursor }), now: NOW, call: toolCall("work") })
    assert.deepEqual(second.events.map((event) => event.external_id), ["ENG-103@2026-11-22T08:00:00.000Z", "ENG-102@2026-11-23T09:30:00.000Z", "ENG-101@2026-11-24T10:00:00.000Z"])
    assert.deepEqual(second.failed, [{ external_id: "feed:notifications", code: "UNAVAILABLE", kept: true }])
    assert.equal(second.more, false)

    // Next retry clears notifications cleanly with no duplicate issues.
    failNotifications = false
    const third = await p.page({ account: "work", request: request({ cursor: second.cursor }), now: NOW, call: toolCall("work") })
    assert.equal(third.failed, undefined)
    assert.deepEqual(third.events, [])
    assert.equal(third.more, false)
  })
})
