// Rewrites fixtures/conformance.json from the deterministic fake Linear MCP executor.
//
//   npm run fixtures
//
// The fake holds every invented workspace, issue and notification, so each recorded answer can be rebuilt byte for
// byte. A plugin with a real provider records from two real accounts with `npx plugin-kit record --account <alias>`
// instead. The fixture records only what the handlers answer today: `test/fixture.test.ts` replays every case.
import { mkdirSync, writeFileSync } from "node:fs"
import { generateKeyPairSync } from "node:crypto"
import { eventHash } from "@we-the-rebel-alliance/plugin-contract/events"
import { signGrant } from "@we-the-rebel-alliance/plugin-contract/grant"
import { redactValue } from "@we-the-rebel-alliance/plugin-contract/kit"
import { announceStatus } from "../src/handlers/status.ts"
import { manifest, packageName } from "../src/manifest.ts"
import { callFor, recordAction, recordingBus, run, runtimeFor } from "../test/support/handlers.ts"

const runtime = runtimeFor()
const since = "2026-11-01T00:00:00.000Z"

/** The fixture's answer: the kit's redaction, then the event hash of the redacted event. */
function rehash(value) {
  if (Array.isArray(value)) return value.map(rehash)
  if (typeof value !== "object" || value === null) return value
  const record = { ...value }
  for (const [key, item] of Object.entries(record)) record[key] = rehash(item)
  if (typeof record["external_id"] === "string" && typeof record["hash"] === "string" && Array.isArray(record["actors"])) {
    record["hash"] = eventHash(record)
  }
  return record
}

const redacted = (value, path = []) => rehash(redactValue(value, path))

async function page(input, account = "work") {
  return run(runtime, "events_list", input, account)
}

/** The message a handler refuses a call with, for the fixture's `refuses`. */
async function refusal(input, account = "work", method = "events_list") {
  try {
    await run(runtime, method, input, account)
  } catch (error) {
    if (error instanceof Error) return error.message
    throw error
  }
  throw new Error("expected a refusal")
}

const status = await run(runtime, "status", {})
const work = await page({ source: "linear", since })
const personal = await page({ source: "linear", since }, "personal")
const next = await page({ source: "linear", cursor: work.cursor })
const empty = await page({ source: "linear", since: "2026-11-25T00:00:00.000Z" })

const crossAccount = await refusal({ source: "linear", cursor: work.cursor }, "personal")
const unknownSource = await refusal({ source: "other" })

const probe = await run(runtime, "probe", { source: "linear" }, "work")
const probeFor = (source) => run(runtime, "probe", { source }, "work")
const issues = await run(runtime, "issues", { source: "linear" }, "work")
const notifications = await run(runtime, "notifications_read", { source: "notifications" }, "work")
const projects = await run(runtime, "projects_read", { source: "projects" }, "work")
const cycles = await run(runtime, "cycles_read", { source: "cycles" }, "work")
const documents = await run(runtime, "documents_read", { source: "documents" }, "work")
const initiatives = await run(runtime, "initiatives_read", { source: "initiatives" }, "work")
const revokePreview = await run(runtime, "plan_revoke", {}, "work")
const revokeCommit = await run(runtime, "revoke", { planId: "plan_fixture_revoke_1" }, "work", callFor("work", { plan: revokePreview }))

/** The input each of the seven own-write actions is previewed with, as a person would enter it. */
const ACTION_INPUTS = {
  "linear.comment": { issue: "ENG-101", body: "Picking this up on Monday." },
  "linear.issue-create": { title: "Rotate the queue credentials", description: "Move the shared key to the vault.", team: "ENG" },
  "linear.issue-update": {
    issue: "ENG-101",
    state: "started",
    assignee: "a0000000-0000-4000-8000-0000000000a1",
    addLabels: ["88888888-8888-4888-8888-888888888888"],
    removeLabels: ["99999999-9999-4999-8999-999999999999"],
  },
  "linear.status-update": { project: "P-APO-1", body: "The migration is on track for the target date.", health: "onTrack" },
  "linear.document-save": { title: "Handover notes", content: "# Handover\n\nThe queue migration is complete.", scope: "personal" },
  "linear.notification-mark": { notification: "n-work-1", read: true },
  "linear.issue-share": { issue: "ENG-103", people: ["a0000000-0000-4000-8000-0000000000a1"] },
  "linear.project-create": { name: "Orbit migration", description: "Move the orbit queue.", team: "ENG" },
  "linear.project-update": { project: "P-APO-1", description: "Updated project summary." },
  "linear.milestone-create": { project: "P-APO-1", name: "Beta", targetDate: "2027-02-01" },
  "linear.label-create": { name: "reliability", team: "ENG", color: "#4EA7FC" },
  "linear.reminder-set": { issue: "ENG-101", remindAt: "2026-12-01T09:00:00.000Z" },
  "linear.issue-delete": { issue: "ENG-103" },
}

const actions = []
for (const action of manifest.actions) {
  if (action.id === "linear.revoke") {
    actions.push({
      id: action.id,
      preview: { answer: redacted({ output: revokePreview.output, changes: revokePreview.changes, cost: revokePreview.cost, trust: revokePreview.trust }) },
      commit: { answer: redacted(revokeCommit) },
    })
    continue
  }
  actions.push(redacted(await recordAction(runtime, action, ACTION_INPUTS[action.id] ?? {})))
}

// The `changed` nudge one commit emits, recorded through the call site that emits it, so the fixture names every bus
// event the manifest declares.
const writeBus = recordingBus()
const sharedInput = ACTION_INPUTS["linear.comment"]
const sharedPreview = await run(runtime, "plan_comment", sharedInput, "work")
await run(runtime, "commit_comment", {}, "work", callFor("work", { bus: writeBus, plan: sharedPreview }))

// The two bus events the plugin emits, each through the call site that emits it in the host. `events_list` is a read
// and emits nothing, which the recording proves before it writes the fixture.
const readBus = recordingBus()
await run(runtime, "events_list", { source: "linear", since }, "work", callFor("work", { bus: readBus }))
if (readBus.emitted.length > 0) throw new Error(`events_list emitted ${readBus.emitted.map((entry) => entry.event).join(", ")}, and a read emits nothing`)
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
const emitted = [...new Set([...accountBus.emitted, ...statusBus.emitted, ...writeBus.emitted].map((entry) => entry.event))]

// One non-local action proves the grant verifier: a valid grant and the four grant refusals. The key is the fixture's own,
// never a credential, and the claims bind the one recorded input so a replayed plan reaches the register's grant check.
const grantAction = manifest.actions.find((action) => action.id === "linear.issue-share")
if (grantAction === undefined) throw new Error("the manifest does not declare linear.issue-share")
const grantInput = ACTION_INPUTS[grantAction.id]
const { privateKey: key, publicKey } = generateKeyPairSync("ed25519")
const publicPem = publicKey.export({ type: "spki", format: "pem" })
const grantAudience = packageName
const grantConsumer = "consumer:fixture"
const grantManifest = `sha256:${"a".repeat(64)}`
const grantNow = 1800000000
const grantBase = { key, kid: "host_2026_12", audience: grantAudience, consumer: grantConsumer, capability: grantAction.commit, account: "work", act: grantAction.id, manifest: grantManifest, cfm: true }
const grantRequest = {
  act: grantAction.id,
  actions: { [grantAction.id]: "required" },
  audience: grantAudience,
  consumer: grantConsumer,
  capability: grantAction.commit,
  account: "work",
  scope: {},
  manifest: grantManifest,
  now: grantNow,
}
const token = signGrant({ ...grantBase, input: grantInput, iat: grantNow - 5, exp: grantNow + 55, jti: "linear_valid_1" })
const grants = {
  publicKey: publicPem,
  cases: [
    { name: "valid", token, input: grantInput, request: grantRequest, store: { used: [] }, expect: { ok: true } },
    {
      name: "wrong audience",
      token: signGrant({ ...grantBase, audience: "@we-the-rebel-alliance/other-plugin", input: grantInput, iat: grantNow - 5, exp: grantNow + 55, jti: "linear_wrong_aud_1" }),
      input: grantInput,
      request: grantRequest,
      store: { used: [] },
      expect: { ok: false, code: "GRANT_AUDIENCE_MISMATCH" },
    },
    { name: "replayed", token, input: grantInput, request: grantRequest, store: { used: ["linear_valid_1"] }, expect: { ok: false, code: "GRANT_REPLAYED" } },
    {
      name: "expired",
      token: signGrant({ ...grantBase, input: grantInput, iat: 1799999000, exp: 1799999060, jti: "linear_expired_1" }),
      input: grantInput,
      request: grantRequest,
      store: { used: [] },
      expect: { ok: false, code: "GRANT_EXPIRED" },
    },
    {
      name: "digest mismatch",
      token: signGrant({ ...grantBase, input: { issue: "ENG-999" }, iat: grantNow - 5, exp: grantNow + 55, jti: "linear_digest_1" }),
      input: grantInput,
      request: grantRequest,
      store: { used: [] },
      expect: { ok: false, code: "GRANT_DIGEST_MISMATCH" },
    },
  ],
}

const fixture = {
  $comment: "Recorded from the deterministic fake Linear MCP executor through the plugin's own handlers: two mcp accounts, the activity source, the issues snapshot and the two bus events. Every workspace, person, issue and notification is invented.",
  plugin: packageName,
  namespace: manifest.plugin.summary,
  accounts: {
    real: false,
    aliases: ["work", "personal"],
    required: { method: "events_list", code: "ACCOUNT_REQUIRED" },
    unknown: { method: "events_list", account: "nobodyhere", code: "ACCOUNT_UNKNOWN" },
    cursors: [{ method: "events_list", account: "work", other: "personal", code: "CURSOR_INVALID" }],
    isolation: { method: "events_list", first: "work", second: "personal", isolated: true },
    ownerSwap: { method: "events_list", account: "work", previousOwner: "linear:U-ACME-ADA", nextOwner: "linear:U-ACME-OTHER", code: "CURSOR_INVALID" },
  },
  sources: {
    "linear.activity": {
      cases: [
        { case: "the work account's changes", input: { source: "linear", account: "work", since }, expect: "page", answer: redacted(work) },
        { case: "the personal account's changes", input: { source: "linear", account: "personal", since }, expect: "page", answer: redacted(personal) },
        { case: "what follows the work page", input: { source: "linear", account: "work", cursor: work.cursor }, expect: "empty", answer: redacted(next) },
        { case: "an empty window", input: { source: "linear", account: "work", since: "2026-11-25T00:00:00.000Z" }, expect: "empty", answer: redacted(empty) },
        {
          case: "another account's cursor is refused",
          input: { source: "linear", account: "personal", cursor: work.cursor },
          expect: "CURSOR_INVALID",
          refuses: crossAccount,
        },
        { case: "an unknown source is refused", input: { source: "other", account: "work" }, expect: "SOURCE_UNKNOWN", refuses: unknownSource },
      ],
      probe: { input: { source: "linear", account: "work" }, answer: redacted(probe) },
    },
    "linear.issues": {
      probe: { input: { source: "linear", account: "work" }, answer: redacted(probe) },
      snapshot: { input: { source: "linear", account: "work" }, answer: redacted(issues) },
    },
    "linear.notifications": {
      probe: { input: { source: "notifications", account: "work" }, answer: redacted(await probeFor("notifications")) },
      snapshot: { input: { source: "notifications", account: "work" }, answer: redacted(notifications) },
    },
    "linear.projects": {
      probe: { input: { source: "projects", account: "work" }, answer: redacted(await probeFor("projects")) },
      snapshot: { input: { source: "projects", account: "work" }, answer: redacted(projects) },
    },
    "linear.cycles": {
      probe: { input: { source: "cycles", account: "work" }, answer: redacted(await probeFor("cycles")) },
      snapshot: { input: { source: "cycles", account: "work" }, answer: redacted(cycles) },
    },
    "linear.documents": {
      probe: { input: { source: "documents", account: "work" }, answer: redacted(await probeFor("documents")) },
      snapshot: { input: { source: "documents", account: "work" }, answer: redacted(documents) },
    },
    "linear.initiatives": {
      probe: { input: { source: "initiatives", account: "work" }, answer: redacted(await probeFor("initiatives")) },
      snapshot: { input: { source: "initiatives", account: "work" }, answer: redacted(initiatives) },
    },
  },
  events: { emitted, status: redacted(status, ["events", "status"]) },
  actions,
  grants,
  rpc: {
    inputs: {
      plan_revoke: {},
      ...Object.fromEntries(
        manifest.actions
          .filter((action) => action.preview !== "plan_revoke")
          .map((action) => [action.preview, ACTION_INPUTS[action.id] ?? {}]),
      ),
    },
  },
}

mkdirSync("fixtures", { recursive: true })
writeFileSync("fixtures/conformance.json", `${JSON.stringify(fixture, null, 2)}\n`)
console.log(`recorded fixtures/conformance.json for ${packageName}; emitted ${emitted.join(", ")}`)
