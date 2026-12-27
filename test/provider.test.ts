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
  assert.deepEqual(second.failed, [{ external_id: "feed:issues", code: "UNAVAILABLE" }])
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
  assert.deepEqual(page.failed, [{ external_id: "feed:issues", code: "UNAVAILABLE" }])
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
    assert.ok(mapped >= 4)
    const comment = manifest.actions.find((action) => action.id === "linear.comment")
    assert.deepEqual(comment?.appliesTo?.events, [{ kind: "issue", input: { issue: "ids.issueId" }, promptField: "body" }])
    const mark = manifest.actions.find((action) => action.id === "linear.notification-mark")
    assert.deepEqual(mark?.appliesTo?.events, [{ kind: "issue", input: { notification: "ids.notificationId" } }])
  })
})
