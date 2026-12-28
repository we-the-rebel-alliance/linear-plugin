import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { act } from "@we-the-rebel-alliance/plugin-contract/act"
import { STATUS_SCHEMA } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { SourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import { findSource, manifestHash } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { acceptAnswer } from "@we-the-rebel-alliance/plugin-contract/read"
import { announceStatus } from "../src/handlers/status.ts"
import { revokeMcpAccount } from "../src/accounts.ts"
import { manifest, packageName, version } from "../src/manifest.ts"
import { createOwnerStore, ownerStateDir } from "../src/owners.ts"
import { createProvider } from "../src/provider/client.ts"
import { NOW, callFor, fakeRead, recordingBus, run, runtimeFor } from "./support/handlers.ts"
import { registeredRuntime } from "./support/registered-door.ts"

const runtime = runtimeFor()

function codeOf(action: () => Promise<unknown>): Promise<string | undefined> {
  return action().then(
    () => undefined,
    (error: unknown) => (error instanceof SourceError ? error.code : undefined),
  )
}

test("status names the plugin, its host, both accounts and the access rules' agents", async () => {
  const answer = (await run(runtime, "status", {})) as Record<string, unknown>
  assert.equal(answer["name"], "linear")
  assert.equal(answer["version"], "0.0.0-beta.8")
  assert.equal(answer["state"], "ready")
  assert.equal(answer["nextStep"], null)
  assert.deepEqual(answer["host"], {
    version: "2.6.7",
    range: "2.6.7",
    tested: [],
    note: "OpenCode 2.6.7 is the supported target for linear, and has not been recorded as tested yet.",
  })
  assert.deepEqual((answer["accounts"] as Record<string, unknown>[]).map((account) => [account["alias"], account["state"]]), [["work", "ready"], ["personal", "ready"]])
  assert.deepEqual(answer["unguardedAgents"], [])
  assert.deepEqual(Object.keys(answer).sort(), Object.keys(STATUS_SCHEMA.properties ?? {}).sort())
})

test("status maps a server that needs a sign-in, nudges the account, and names the next step", async () => {
  const servers = runtimeFor(undefined, {
    servers: async () => [
      { name: "linear-work", status: { status: "connected" } },
      { name: "linear-personal", status: { status: "needs_auth", error: "the refresh token expired" } },
    ],
  })
  const bus = recordingBus()
  const answer = (await run(servers, "status", {}, "work", callFor("work", { bus }))) as Record<string, unknown>
  assert.equal(answer["state"], "needs_sign_in")
  assert.deepEqual((answer["accounts"] as Record<string, unknown>[]).map((account) => [account["alias"], account["state"]]), [["work", "ready"], ["personal", "needs_sign_in"]])
  assert.equal(answer["nextStep"], "Open /mcps, choose linear-personal and sign in, or run: opencode mcp auth linear-personal")
  assert.deepEqual(bus.emitted, [{ event: "account", data: { account: "personal", state: "needs_sign_in" } }])
})

test("status reports a failed server on its account and redacts the reason", async () => {
  const servers = runtimeFor(undefined, {
    servers: async () => [
      { name: "linear-work", status: { status: "failed", error: "callback failed at https://mcp.linear.app/callback?token=secret-value" } },
      { name: "linear-personal", status: { status: "connected" } },
    ],
  })
  const answer = (await run(servers, "status", {})) as Record<string, unknown>
  const accounts = answer["accounts"] as Record<string, unknown>[]
  assert.deepEqual(accounts.map((account) => [account["alias"], account["state"]]), [["work", "error"], ["personal", "ready"]])
  assert.equal(accounts[0]?.["reason"], "callback failed at https://mcp.linear.app/callback?token=…")
  assert.equal(answer["state"], "error")
  assert.equal(answer["nextStep"], "work: callback failed at https://mcp.linear.app/callback?token=…")
})

test("status names an agent that no longer holds the generated rules", async () => {
  const answer = (await run(runtime, "status", {}, "work", callFor("work", { unguarded: ["build"] }))) as Record<string, unknown>
  assert.deepEqual(answer["unguardedAgents"], ["build"])
})

test("status reports an unreadable agent list as a problem, not a zero", async () => {
  const call = { ...callFor("work"), unguardedAgents: async () => ({ ok: false, error: "the agent list could not be read" }) } as unknown as Parameters<typeof run>[4]
  const answer = (await run(runtime, "status", {}, "work", call)) as Record<string, unknown>
  assert.equal(answer["state"], "error")
  assert.equal(answer["nextStep"], "the agent list could not be read")
  assert.deepEqual(answer["unguardedAgents"], [])
})

test("status reports a setup problem as an error with a redacted next step", async () => {
  const broken = runtimeFor(undefined, { problems: () => ["linear-work: the server failed at https://mcp.linear.app/x?key=abc"] })
  const answer = (await run(broken, "status", {})) as Record<string, unknown>
  assert.equal(answer["state"], "error")
  assert.equal(answer["nextStep"], "linear-work: the server failed at https://mcp.linear.app/x?key=…")
})

test("announceStatus emits the plugin's state once", async () => {
  const bus = recordingBus()
  await announceStatus(bus, [])
  await announceStatus(bus, ["a problem"])
  assert.deepEqual(bus.emitted, [
    { event: "status", data: { state: "ready" } },
    { event: "status", data: { state: "error" } },
  ])
})

test("probe answers the account's owner and no content", async () => {
  assert.deepEqual(await run(runtime, "probe", {}, "personal"), {
    source: "linear",
    account: "personal",
    owner: {
      id: "linear:U-HOME-ADA",
      label: "Ada Lane (studio)",
      orgs: [{ id: "linear-workspace:ws-studio", label: "Studio" }],
    },
    trust: "untrusted",
  })
})

test("probe refuses an unknown source and extra input", async () => {
  assert.equal(await codeOf(() => run(runtime, "probe", { source: "other" })), "SOURCE_UNKNOWN")
  assert.equal(await codeOf(() => run(runtime, "probe", { limit: 1 })), "INPUT_INVALID")
})

test("events_list answers a page the consumer's own check accepts, and emits nothing", async () => {
  const bus = recordingBus()
  const answer = await run(runtime, "events_list", { source: "linear", since: "2026-11-01T00:00:00.000Z" }, "work", callFor("work", { bus }))
  const source = findSource(manifest, "linear.activity")
  assert.ok(source !== undefined)
  const accepted = acceptAnswer(source, "work", answer)
  if (!accepted.ok) throw new Error(accepted.failure.message)
  assert.equal(accepted.kind, "events")
  assert.equal(accepted.page.events.length, 5)
  // The plugin owns no write, so a read is not a change: no bus event.
  assert.deepEqual(bus.emitted, [])
})

test("events_list emits nothing when the page lists nothing", async () => {
  const bus = recordingBus()
  await run(runtime, "events_list", { source: "linear", since: "2026-11-25T00:00:00.000Z" }, "work", callFor("work", { bus }))
  assert.deepEqual(bus.emitted, [])
})

test("events_list refuses an unknown source, an invalid limit, a scope it does not read and another account's cursor", async () => {
  const source = findSource(manifest, "linear.activity")
  assert.ok(source !== undefined)
  assert.equal(await codeOf(() => run(runtime, "events_list", { source: "other" })), "SOURCE_UNKNOWN")
  assert.equal(await codeOf(() => run(runtime, "events_list", { limit: 0 })), "INPUT_INVALID")
  assert.equal(await codeOf(() => run(runtime, "events_list", { scope: { teams: ["ENG"] } })), "INPUT_INVALID")
  const first = (await run(runtime, "events_list", { since: "2026-11-01T00:00:00.000Z" })) as { cursor: string }
  assert.equal(await codeOf(() => run(runtime, "events_list", { cursor: first.cursor }, "personal")), "CURSOR_INVALID")
})

test("issues answers the snapshot the consumer's check accepts", async () => {
  const answer = await run(runtime, "issues", { source: "linear" })
  const source = findSource(manifest, "linear.issues")
  assert.ok(source !== undefined)
  const accepted = acceptAnswer(source, "work", answer)
  if (!accepted.ok) throw new Error(accepted.failure.message)
  assert.equal(accepted.kind, "snapshot")
  const data = answer as { data: { items: unknown[]; editable: boolean }; asOf: string }
  assert.equal(data.data.items.length, 4)
  assert.equal(data.data.editable, false)
  assert.equal(data.asOf, new Date(NOW).toISOString())
})

test("issues refuses an unknown source", async () => {
  assert.equal(await codeOf(() => run(runtime, "issues", { source: "other" })), "SOURCE_UNKNOWN")
})

test("accounts_list returns connected aliases with identity and active state, omitting signed-out aliases", async () => {
  const mixed = runtimeFor(undefined, {
    servers: async () => [
      { name: "linear-work", status: { status: "connected" } },
      { name: "linear-personal", status: { status: "needs_auth", error: "expired" } },
    ],
  })
  const answer = await run(mixed, "accounts_list", {})
  assert.deepEqual(answer, {
    accounts: [
      {
        account: "work",
        userId: "U-ACME-ADA",
        name: "Ada Lane",
        email: "ada@example.test",
        workspace: "Acme",
        active: true,
      },
    ],
    trust: "untrusted",
  })
})

test("plan_revoke and revoke only clear the targeted alias and report the cleared result", async () => {
  const revoked: string[] = []
  const withRevoke = runtimeFor(undefined, {
    revokeAccount: async (alias) => {
      revoked.push(alias)
      return true
    },
  })
  const preview = await run(withRevoke, "plan_revoke", {}, "work")
  assert.deepEqual((preview as { output: Record<string, unknown> }).output, { account: "work", revoked: false })
  const committed = await run(withRevoke, "revoke", { planId: "plan_revoke_1" }, "work", callFor("work", { plan: preview }))
  assert.deepEqual(committed, { output: { account: "work", revoked: true }, trust: "untrusted" })
  assert.deepEqual(revoked, ["work"])
  await assert.rejects(() => run(withRevoke, "revoke", { planId: "plan_revoke_1" }, "personal", callFor("personal", { plan: preview })), /PLAN_INVALID:/)
})

test("revoke never claims success when no connection was cleared or clearing failed", async () => {
  const preview = await run(runtime, "plan_revoke", {}, "work")
  // No hook, or a hook that reports no active connection cleared, returns revoked: false.
  assert.deepEqual(await run(runtime, "revoke", { planId: "plan_revoke_1" }, "work", callFor("work", { plan: preview })), {
    output: { account: "work", revoked: false },
    trust: "untrusted",
  })
  const absent = runtimeFor(undefined, { revokeAccount: async () => false })
  assert.deepEqual(await run(absent, "revoke", { planId: "plan_revoke_1" }, "work", callFor("work", { plan: preview })), {
    output: { account: "work", revoked: false },
    trust: "untrusted",
  })
  // A clearing error propagates instead of returning revoked: true.
  const failing = runtimeFor(undefined, {
    revokeAccount: async () => {
      throw new SourceError({ code: "UNAVAILABLE", what: "the status update failed", next: "Try again." })
    },
  })
  await assert.rejects(
    () => run(failing, "revoke", { planId: "plan_revoke_1" }, "work", callFor("work", { plan: preview })),
    (error: unknown) => error instanceof SourceError && error.code === "UNAVAILABLE",
  )
})

test("revokeMcpAccount clears only an active connection and never swallows a failed update", async () => {
  const connection = { id: "conn-1" }
  const updates: Record<string, unknown>[] = []
  const context = (serverStatus: string, active: unknown, status: () => Promise<void>) =>
    ({
      mcp: {
        list: async () => ({
          data: [{ name: "linear-work", integrationID: "integration-work", status: { status: serverStatus } }],
        }),
      },
      integration: {
        connection: {
          active: async () => active,
          status: async (input: Record<string, unknown>) => {
            updates.push(input)
            return status()
          },
        },
      },
    }) as unknown as Parameters<typeof revokeMcpAccount>[0]
  assert.equal(await revokeMcpAccount(context("connected", connection, async () => undefined), "linear-work"), true)
  assert.equal(updates.length, 1)
  assert.equal((updates[0]?.["status"] as Record<string, unknown> | undefined)?.["status"], "needs_auth")
  // Already needs_auth, missing server or no active connection clears nothing.
  assert.equal(await revokeMcpAccount(context("needs_auth", connection, async () => undefined), "linear-work"), false)
  assert.equal(await revokeMcpAccount(context("connected", undefined, async () => undefined), "linear-work"), false)
  assert.equal(await revokeMcpAccount(context("connected", connection, async () => undefined), "linear-other"), false)
  // A rejected status update propagates rather than claiming success.
  await assert.rejects(() => revokeMcpAccount(context("connected", connection, async () => Promise.reject(new Error("update failed"))), "linear-work"), /update failed/)
})

test("linear.revoke previews and commits end-to-end through register and act", async () => {
  const revoked: string[] = []
  const withRevoke = runtimeFor(undefined, {
    revokeAccount: async (alias) => {
      revoked.push(alias)
      return true
    },
  })
  const door = await registeredRuntime(withRevoke)
  try {
    const installed = { package: packageName, version, directory: process.cwd(), manifest, hash: manifestHash(manifest) }
    const grant = { consumer: "consumer:test", action: "linear.revoke", account: "work", manifestHash: installed.hash }
    const preview = await act(door.host, { installed, action: "linear.revoke", grant, consumer: "consumer:test", phase: "preview", input: {} })
    assert.equal(preview.ok, true, preview.ok ? "" : preview.failure.message)
    if (!preview.ok || preview.phase !== "preview") return
    const signed = door.grantFor("linear.revoke", "revoke", preview.preview.planId)
    const commit = await act(door.host, {
      installed,
      action: "linear.revoke",
      grant,
      consumer: "consumer:test",
      phase: "commit",
      planId: preview.preview.planId,
      grantToken: signed.token,
    })
    assert.equal(commit.ok, true, commit.ok ? "" : commit.failure.message)
    if (commit.ok && commit.phase === "commit") {
      assert.deepEqual(commit.result, { output: { account: "work", revoked: true }, trust: "untrusted" })
    }
    assert.deepEqual(revoked, ["work"])
  } finally {
    await door.dispose()
  }
})

test("unhosted status, events and probe claim no verified issuer, person, project or grant", async () => {
  const forbidden = new Set(["issuer", "issuer_verified", "principal", "person", "project", "project_id", "grant", "grants", "verified"])
  const page = await run(runtime, "events_list", { source: "linear", since: "2026-11-01T00:00:00.000Z" }, "work")
  const status = await run(runtime, "status", {}, "work")
  const probe = await run(runtime, "probe", {}, "work")
  const walk = (held: unknown, path: string): void => {
    if (Array.isArray(held)) {
      for (const [index, item] of held.entries()) walk(item, `${path}[${index}]`)
      return
    }
    if (typeof held !== "object" || held === null) return
    for (const [key, value] of Object.entries(held as Record<string, unknown>)) {
      assert.equal(forbidden.has(key), false, `${path}.${key} claims verified authority`)
      walk(value, `${path}.${key}`)
    }
  }
  walk({ page, status, probe }, "")
})

test("revoke action refuses a commit without a verified grant when the host declines the ask", async () => {
  const withRevoke = runtimeFor(undefined, { revokeAccount: async () => true })
  const door = await registeredRuntime(withRevoke, { declineCommits: true })
  try {
    const preview = await door.call("plan_revoke", { account: "work" })
    const planId = preview["planId"]
    assert.equal(typeof planId, "string")
    await assert.rejects(
      () => door.call("revoke", { planId }),
      (error: unknown) => (error as { readonly data?: { readonly code?: string } }).data?.code === "PERMISSION_DENIED",
    )
  } finally {
    await door.dispose()
  }
})

test("persisted owners survive restart across fresh instances with zero MCP calls in status", async (t) => {
  const stateDir = mkdtempSync(join(tmpdir(), "linear-owners-"))
  t.after(() => rmSync(stateDir, { recursive: true, force: true }))

  const instanceA = runtimeFor(undefined, { stateDir })
  const probed = (await run(instanceA, "probe", {}, "work")) as { owner: { id: string; label: string } }
  const listed = (await run(instanceA, "events_list", { source: "linear", since: "2026-11-01T00:00:00.000Z" }, "personal")) as {
    owner: { id: string; label: string }
  }

  // Fresh instance whose provider fails if status ever tries to call Linear.
  const noCalls = createProvider({
    plugin: manifest.plugin.name,
    package: packageName,
    read: async () => {
      throw new Error("status must not call the provider")
    },
  })
  const instanceB = runtimeFor(undefined, { stateDir, provider: noCalls })
  const answer = (await run(instanceB, "status", {})) as { accounts: Record<string, unknown>[] }
  const work = answer.accounts.find((account) => account["alias"] === "work")
  const personal = answer.accounts.find((account) => account["alias"] === "personal")

  assert.deepEqual(work?.["owner"], { id: probed.owner.id, label: probed.owner.label })
  assert.deepEqual(personal?.["owner"], { id: listed.owner.id, label: listed.owner.label })

  // Files are strictly { id, label } with mode 0600 inside <stateDir>/owners/.
  const ownersDir = join(stateDir, "owners")
  const files = readdirSync(ownersDir)
  assert.equal(files.length, 2)
  for (const file of files) {
    const full = join(ownersDir, file)
    assert.equal(statSync(full).mode & 0o777, 0o600)
    const parsed = JSON.parse(readFileSync(full, "utf8")) as Record<string, unknown>
    assert.deepEqual(Object.keys(parsed).sort(), ["id", "label"])
  }
})

test("accounts_list identity reads persist the exact display slug label used by probe", async (t) => {
  const stateDir = mkdtempSync(join(tmpdir(), "linear-owners-list-"))
  t.after(() => rmSync(stateDir, { recursive: true, force: true }))

  const owners = createOwnerStore({ stateDir })
  const provider = createProvider({
    plugin: manifest.plugin.name,
    package: packageName,
    read: fakeRead,
    onOwner: (alias, owner) => owners.set(alias, owner),
  })
  const instanceA = runtimeFor(undefined, { owners, provider })
  await run(instanceA, "accounts_list", {})

  const instanceB = runtimeFor(undefined, { stateDir })
  const answer = (await run(instanceB, "status", {})) as { accounts: Record<string, unknown>[] }
  const work = answer.accounts.find((account) => account["alias"] === "work")
  assert.deepEqual(work?.["owner"], { id: "linear:U-ACME-ADA", label: "Ada Lane (acme)" })
})

test("status omits owner when not ready, preserves it on transient pending or absent server, and clears it on needs_auth, revoke and accounts_remove", async (t) => {
  const stateDir = mkdtempSync(join(tmpdir(), "linear-owners-clear-"))
  t.after(() => rmSync(stateDir, { recursive: true, force: true }))

  const seed = runtimeFor(undefined, { stateDir })
  await run(seed, "probe", {}, "work")
  await run(seed, "probe", {}, "personal")

  // Transient pending hides owner during the transition but keeps the persisted record.
  const pending = runtimeFor(undefined, {
    stateDir,
    servers: async () => [
      { name: "linear-work", status: { status: "pending" } },
      { name: "linear-personal", status: { status: "connected" } },
    ],
  })
  const pendingAnswer = (await run(pending, "status", {})) as { accounts: Record<string, unknown>[] }
  assert.equal(pendingAnswer.accounts.find((account) => account["alias"] === "work")?.["owner"], undefined)
  assert.deepEqual(pendingAnswer.accounts.find((account) => account["alias"] === "personal")?.["owner"], {
    id: "linear:U-HOME-ADA",
    label: "Ada Lane (studio)",
  })
  const recovered = (await run(runtimeFor(undefined, { stateDir }), "status", {})) as { accounts: Record<string, unknown>[] }
  assert.deepEqual(recovered.accounts.find((account) => account["alias"] === "work")?.["owner"], {
    id: "linear:U-ACME-ADA",
    label: "Ada Lane (acme)",
  })

  // needs_auth omits and clears only the affected alias.
  const needsAuth = runtimeFor(undefined, {
    stateDir,
    servers: async () => [
      { name: "linear-work", status: { status: "needs_auth" } },
      { name: "linear-personal", status: { status: "connected" } },
    ],
  })
  const needsAuthAnswer = (await run(needsAuth, "status", {})) as { accounts: Record<string, unknown>[] }
  assert.equal(needsAuthAnswer.accounts.find((account) => account["alias"] === "work")?.["owner"], undefined)
  assert.deepEqual(needsAuthAnswer.accounts.find((account) => account["alias"] === "personal")?.["owner"], {
    id: "linear:U-HOME-ADA",
    label: "Ada Lane (studio)",
  })
  const afterNeedsAuth = (await run(runtimeFor(undefined, { stateDir }), "status", {})) as { accounts: Record<string, unknown>[] }
  assert.equal(afterNeedsAuth.accounts.find((account) => account["alias"] === "work")?.["owner"], undefined)
  assert.deepEqual(afterNeedsAuth.accounts.find((account) => account["alias"] === "personal")?.["owner"], {
    id: "linear:U-HOME-ADA",
    label: "Ada Lane (studio)",
  })

  // Transiently absent server omits owner during the transition but keeps the persisted record.
  await run(seed, "probe", {}, "work")
  const absent = runtimeFor(undefined, {
    stateDir,
    servers: async () => [{ name: "linear-personal", status: { status: "connected" } }],
  })
  const absentAnswer = (await run(absent, "status", {})) as { accounts: Record<string, unknown>[] }
  assert.equal(absentAnswer.accounts.find((account) => account["alias"] === "work")?.["owner"], undefined)
  assert.deepEqual(absentAnswer.accounts.find((account) => account["alias"] === "personal")?.["owner"], {
    id: "linear:U-HOME-ADA",
    label: "Ada Lane (studio)",
  })
  const afterAbsent = (await run(runtimeFor(undefined, { stateDir }), "status", {})) as { accounts: Record<string, unknown>[] }
  assert.deepEqual(afterAbsent.accounts.find((account) => account["alias"] === "work")?.["owner"], {
    id: "linear:U-ACME-ADA",
    label: "Ada Lane (acme)",
  })

  // revoke clears only the revoked alias.
  await run(seed, "probe", {}, "work")
  const withRevoke = runtimeFor(undefined, { stateDir, revokeAccount: async () => true })
  const preview = await run(withRevoke, "plan_revoke", {}, "work")
  await run(withRevoke, "revoke", { planId: "plan_revoke_1" }, "work", callFor("work", { plan: preview }))
  const afterRevoke = (await run(runtimeFor(undefined, { stateDir }), "status", {})) as { accounts: Record<string, unknown>[] }
  assert.equal(afterRevoke.accounts.find((account) => account["alias"] === "work")?.["owner"], undefined)
  assert.deepEqual(afterRevoke.accounts.find((account) => account["alias"] === "personal")?.["owner"], {
    id: "linear:U-HOME-ADA",
    label: "Ada Lane (studio)",
  })

  // accounts_remove clears only the removed alias.
  await run(seed, "probe", {}, "work")
  const withRemove = runtimeFor(undefined, {
    stateDir,
    removeAccount: async (input) => ({
      ok: true,
      value: { alias: input.alias, name: `linear-${input.alias}`, removed: true, problems: [] },
    }),
  })
  await run(withRemove, "accounts_remove", { alias: "work" })
  const afterRemove = (await run(runtimeFor(undefined, { stateDir }), "status", {})) as { accounts: Record<string, unknown>[] }
  assert.equal(afterRemove.accounts.find((account) => account["alias"] === "work")?.["owner"], undefined)
  assert.deepEqual(afterRemove.accounts.find((account) => account["alias"] === "personal")?.["owner"], {
    id: "linear:U-HOME-ADA",
    label: "Ada Lane (studio)",
  })
})

test("owner store honours XDG_STATE_HOME, isolates aliases safely and rejects corrupt or secret entries", (t) => {
  const xdg = mkdtempSync(join(tmpdir(), "linear-xdg-state-"))
  const previous = process.env["XDG_STATE_HOME"]
  process.env["XDG_STATE_HOME"] = xdg
  t.after(() => {
    if (previous === undefined) delete process.env["XDG_STATE_HOME"]
    else process.env["XDG_STATE_HOME"] = previous
    rmSync(xdg, { recursive: true, force: true })
  })

  const storeA = createOwnerStore()
  storeA.set("alpha", { id: "linear:U-ALPHA", label: "Alpha (one)" })
  storeA.set("../escape", { id: "linear:U-ESC", label: "Escaped" })
  const fakeToken = ["lin", "api", "abcdefghijklmnopqrstuvwxyz"].join("_")
  storeA.set("secret", { id: "linear:U-SEC", label: `Bad ${fakeToken}` })

  const storeB = createOwnerStore()
  assert.deepEqual(storeB.get("alpha"), { id: "linear:U-ALPHA", label: "Alpha (one)" })
  assert.deepEqual(storeB.get("../escape"), { id: "linear:U-ESC", label: "Escaped" })
  assert.equal(storeB.get("secret"), undefined)
  assert.equal(storeB.get("beta"), undefined)

  // Every persisted file lives strictly under $XDG_STATE_HOME/linear/owners/.
  const ownersDir = join(xdg, "linear", "owners")
  assert.equal(readdirSync(ownersDir).length, 2)
  assert.equal(readdirSync(xdg).length, 1)

  // Corrupt JSON is ignored safely.
  const corruptHash = createHash("sha256").update("alpha", "utf8").digest("hex")
  writeFileSync(join(ownersDir, `${corruptHash}.json`), "{not-json", { encoding: "utf8", mode: 0o600 })
  assert.equal(storeB.get("alpha"), undefined)

  // Symlinked owners directory is refused for reads, writes and deletes.
  const target = mkdtempSync(join(tmpdir(), "linear-owners-target-"))
  const linkedBase = mkdtempSync(join(tmpdir(), "linear-owners-linked-"))
  t.after(() => {
    rmSync(target, { recursive: true, force: true })
    rmSync(linkedBase, { recursive: true, force: true })
  })
  symlinkSync(target, join(linkedBase, "owners"))
  const linkedStore = createOwnerStore({ stateDir: linkedBase })
  linkedStore.set("gamma", { id: "linear:U-GAMMA", label: "Gamma" })
  assert.equal(linkedStore.get("gamma"), undefined)
  assert.equal(readdirSync(target).length, 0)

  // Relative XDG_STATE_HOME and relative stateDir are ignored.
  process.env["XDG_STATE_HOME"] = "relative/path"
  assert.notEqual(ownerStateDir(), join("relative/path", "linear"))
  assert.notEqual(ownerStateDir("relative/state"), "relative/state")
})

test("events_list updates persisted owner via onOwner even when a stale cursor is rejected with CURSOR_INVALID", async (t) => {
  const stateDir = mkdtempSync(join(tmpdir(), "linear-owners-cursor-"))
  t.after(() => rmSync(stateDir, { recursive: true, force: true }))
  const owners = createOwnerStore({ stateDir })
  const seen: string[] = []
  const provider = createProvider({
    plugin: manifest.plugin.name,
    package: packageName,
    read: fakeRead,
    onOwner: (alias, owner) => {
      seen.push(`${alias}:${owner.id}`)
      owners.set(alias, owner)
    },
  })
  const rt = runtimeFor(undefined, { owners, provider })
  const first = (await run(rt, "events_list", { source: "linear", since: "2026-11-01T00:00:00.000Z" }, "work")) as { cursor: string }
  await assert.rejects(
    () => run(rt, "events_list", { source: "linear", cursor: first.cursor }, "personal"),
    (error: unknown) => error instanceof SourceError && error.code === "CURSOR_INVALID",
  )
  assert.deepEqual(owners.get("personal"), { id: "linear:U-HOME-ADA", label: "Ada Lane (studio)" })
  assert.deepEqual(seen, ["work:linear:U-ACME-ADA", "personal:linear:U-HOME-ADA"])
})
