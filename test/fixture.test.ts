import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { accountsOf, resolveAccount } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { eventHash, SourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import { redactValue } from "@we-the-rebel-alliance/plugin-contract/kit"
import { findSource } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { acceptAnswer } from "@we-the-rebel-alliance/plugin-contract/read"
import { announceStatus } from "../src/handlers/status.ts"
import { manifest, packageName } from "../src/manifest.ts"
import { callFor, recordingBus, run, runtimeFor, type MethodName } from "./support/handlers.ts"

interface RecordedCase {
  readonly case: string
  readonly input: Readonly<Record<string, unknown>>
  readonly expect?: unknown
  readonly answer?: unknown
  readonly refuses?: string
}

interface Fixture {
  readonly plugin: string
  readonly namespace: string
  readonly accounts: {
    readonly real: boolean
    readonly aliases: readonly string[]
    readonly required: { readonly method: string; readonly code: string }
    readonly unknown: { readonly method: string; readonly account: string; readonly code: string }
    readonly cursors: readonly { readonly method: string; readonly account: string; readonly other: string; readonly code: string }[]
  }
  readonly sources: Record<string, { readonly cases?: readonly RecordedCase[]; readonly probe?: { readonly input: Readonly<Record<string, unknown>>; readonly answer: unknown }; readonly snapshot?: { readonly input: Readonly<Record<string, unknown>>; readonly answer: unknown } }>
  readonly events: { readonly emitted: readonly string[]; readonly status: unknown }
  readonly actions: readonly { readonly id: string; readonly preview?: { readonly answer: unknown }; readonly commit?: { readonly answer: unknown } }[]
}

const fixture = JSON.parse(readFileSync(new URL("../fixtures/conformance.json", import.meta.url), "utf8")) as Fixture
const runtime = runtimeFor()
const activity = findSource(manifest, "linear.activity")
const issues = findSource(manifest, "linear.issues")
assert.ok(activity !== undefined)
assert.ok(issues !== undefined)
const recorded = fixture.sources["linear.activity"]
const recordedIssues = fixture.sources["linear.issues"]
assert.ok(recorded !== undefined)
assert.ok(recordedIssues !== undefined)
const cases = recorded.cases ?? []
assert.ok(cases.length > 0)

/** The snapshot handlers, by source id, so the loop reads each recorded snapshot through its own handler. */
const SNAPSHOTS: Readonly<Record<string, { readonly method: MethodName; readonly source: string }>> = {
  "linear.issues": { method: "issues", source: "linear" },
  "linear.notifications": { method: "notifications_read", source: "notifications" },
  "linear.projects": { method: "projects_read", source: "projects" },
  "linear.cycles": { method: "cycles_read", source: "cycles" },
  "linear.documents": { method: "documents_read", source: "documents" },
  "linear.initiatives": { method: "initiatives_read", source: "initiatives" },
}

/**
 * The fixture's answer: the kit's redaction, then the event hash of the redacted event. `redactValue` replaces the
 * personal fields (`name`, an email in `owner.id`) but cannot recompute a hash; `redactFixture` does both when it
 * writes the file, so the exact comparison recomputes it here.
 */
function redacted(value: unknown, path: readonly string[] = []): unknown {
  return rehash(redactValue(value, path))
}

function rehash(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(rehash)
  if (typeof value !== "object" || value === null) return value
  const record = { ...(value as Record<string, unknown>) }
  for (const [key, item] of Object.entries(record)) record[key] = rehash(item)
  if (typeof record["external_id"] === "string" && typeof record["hash"] === "string" && Array.isArray(record["actors"])) {
    record["hash"] = eventHash(record as Parameters<typeof eventHash>[0])
  }
  return record
}

/** The input a handler sees: register removes the account selector. */
function withoutAccount(input: Readonly<Record<string, unknown>>): { readonly account: string; readonly input: Record<string, unknown> } {
  const { account, ...rest } = input
  return { account: typeof account === "string" ? account : "work", input: rest }
}

test("the fixture was recorded for this package and keeps the two synthetic aliases", () => {
  assert.equal(fixture.plugin, packageName)
  assert.equal(fixture.namespace, manifest.plugin.summary)
  assert.equal(fixture.accounts.real, false)
  assert.deepEqual(fixture.accounts.aliases, ["work", "personal"])
})

test("the fixture's account cases are the contract's refusals", () => {
  const plan = accountsOf(manifest, { accounts: { work: {}, personal: {} } })
  assert.equal(plan.ok, true)
  if (!plan.ok) return
  const required = resolveAccount(plan.value.accounts, {})
  assert.equal(required.ok === false ? required.code : undefined, fixture.accounts.required.code)
  const unknown = resolveAccount(plan.value.accounts, { account: fixture.accounts.unknown.account })
  assert.equal(unknown.ok === false ? unknown.code : undefined, fixture.accounts.unknown.code)
  assert.equal(fixture.accounts.required.method, "events_list")
  assert.equal(fixture.accounts.unknown.method, "events_list")
  assert.deepEqual(fixture.accounts.cursors.map((cursor) => [cursor.method, cursor.account, cursor.other, cursor.code]), [["events_list", "work", "personal", "CURSOR_INVALID"]])
})

test("every recorded page is what the handlers answer today, and the consumer's check accepts it", async () => {
  for (const item of cases) {
    const { account, input } = withoutAccount(item.input)
    if (item.refuses !== undefined) {
      await assert.rejects(
        () => run(runtime, "events_list", input, account),
        (error: unknown) => error instanceof SourceError && error.message === item.refuses,
        item.case,
      )
      continue
    }
    const answer = await run(runtime, "events_list", input, account)
    assert.deepEqual(redacted(answer), item.answer, item.case)
    const accepted = acceptAnswer(activity, account, answer)
    if (!accepted.ok) throw new Error(`${item.case}: ${accepted.failure.message}`)
  }
})

test("every recorded probe answer is what the probe handler answers today, named for its own source", async () => {
  for (const [id, entry] of Object.entries(fixture.sources)) {
    assert.ok(entry.probe !== undefined, `${id} records no probe answer`)
    const probe = withoutAccount(entry.probe.input)
    assert.deepEqual(redacted(await run(runtime, "probe", probe.input, probe.account)), entry.probe.answer, id)
  }
})

test("every recorded snapshot is what its handler answers today, and the consumer's check accepts it", async () => {
  for (const [id, handler] of Object.entries(SNAPSHOTS)) {
    const entry = fixture.sources[id]
    assert.ok(entry !== undefined, `${id} is not recorded`)
    assert.ok(entry.snapshot !== undefined, `${id} records no snapshot answer`)
    const snapshot = withoutAccount(entry.snapshot.input)
    assert.equal(snapshot.input["source"], handler.source, `${id} was recorded under another source name`)
    const answer = await run(runtime, handler.method, snapshot.input, snapshot.account)
    assert.deepEqual(redacted(answer), entry.snapshot.answer, id)
    const source = findSource(manifest, id)
    assert.ok(source !== undefined)
    const accepted = acceptAnswer(source, snapshot.account, answer)
    if (!accepted.ok) throw new Error(`${id}: ${accepted.failure.message}`)
  }
})

test("the recorded status is what the status handler answers today", async (t) => {
  const freshState = mkdtempSync(join(tmpdir(), "linear-fixture-status-"))
  t.after(() => rmSync(freshState, { recursive: true, force: true }))
  assert.deepEqual(redacted(await run(runtimeFor(undefined, { stateDir: freshState }), "status", {}), ["events", "status"]), fixture.events.status)
})

test("every declared action records its preview and its commit, in the shape §8 defines", () => {
  assert.deepEqual(fixture.actions.map((entry) => entry.id), manifest.actions.map((action) => action.id))
  for (const entry of fixture.actions) {
    assert.ok(entry.preview?.answer !== undefined, `${entry.id} records no preview`)
    assert.ok(entry.commit?.answer !== undefined, `${entry.id} records no commit`)
    const preview = entry.preview.answer as Record<string, unknown>
    assert.equal(preview["trust"], "untrusted", `${entry.id}'s preview is not marked untrusted`)
    assert.ok(Object.hasOwn(preview, "output"), `${entry.id}'s preview carries no output`)
    for (const key of Object.keys(preview)) assert.ok(["output", "reaches", "changes", "cost", "trust"].includes(key), `${entry.id}'s preview carries ${key}`)
  }
})

test("the fixture records exactly the bus events the plugin's call sites emit", async () => {
  const readBus = recordingBus()
  await run(runtime, "events_list", { source: "linear", since: "2026-11-01T00:00:00.000Z" }, "work", callFor("work", { bus: readBus }))
  const signingIn = runtimeFor(undefined, {
    servers: async () => [
      { name: "linear-work", status: { status: "connected" } },
      { name: "linear-personal", status: { status: "needs_auth" } },
    ],
  })
  const accountBus = recordingBus()
  await run(signingIn, "status", {}, "work", callFor("work", { bus: accountBus }))
  const statusBus = recordingBus()
  await announceStatus(statusBus, [])
  // A read emits nothing; only the account nudge, the setup status and a commit's `changed` are events.
  assert.deepEqual(readBus.emitted, [])
  const writeBus = recordingBus()
  const preview = await run(runtime, "plan_comment", { issue: "ENG-101", body: "Picking this up on Monday." }, "work")
  await run(runtime, "commit_comment", {}, "work", callFor("work", { bus: writeBus, plan: preview }))
  // A comment reaches the activity feed and the issues snapshot, so the commit nudges both.
  assert.deepEqual(
    writeBus.emitted.map((entry) => entry.data["capability"]),
    ["linear.activity", "linear.issues"],
  )
  const emitted = [...new Set([...accountBus.emitted, ...statusBus.emitted, ...writeBus.emitted].map((entry) => entry.event))]
  assert.deepEqual([...fixture.events.emitted].sort(), emitted.sort())
  assert.deepEqual(emitted.sort(), ["account", "changed", "status"])
})
