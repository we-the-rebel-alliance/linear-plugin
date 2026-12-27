/**
 * `plugin-contract` `beta.4` adoption proofs: quiet skill gating, dynamic `accounts.add` / `accounts.remove` without
 * restart (preserving sibling accounts), owner-swap and cross-account cursor refusals, and `retryAfterSec` preservation.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import {
  ACCOUNTS_ADD_SCHEMA,
  ACCOUNTS_REMOVE_SCHEMA,
  DYNAMIC_ACCOUNTS_STORAGE_KEY,
  createQuietSurface,
  hasConnectedAccount,
  type AccountStorage,
} from "@we-the-rebel-alliance/plugin-contract/accounts"
import { SourceError, parseSourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import { refusal, refusalOf } from "@we-the-rebel-alliance/plugin-contract/register"
import { createLinearAccounts, type DynamicLinearAccountsContext } from "../src/accounts.ts"
import { handlersFor } from "../src/handlers/index.ts"
import { manifest, packageName } from "../src/manifest.ts"
import { createProvider } from "../src/provider/client.ts"
import { NOW, callFor, runtimeFor } from "./support/handlers.ts"

function memoryStorage(): AccountStorage & { readonly data: Map<string, unknown> } {
  const data = new Map<string, unknown>()
  return {
    data,
    async get(key) {
      return data.get(key)
    },
    async set(key, value) {
      data.set(key, value)
    },
  }
}

function fakeDynamicContext(storage = memoryStorage()) {
  const servers = new Map<string, Record<string, unknown>>()
  const removed: string[] = []
  let reloads = 0
  const context: DynamicLinearAccountsContext = {
    storage,
    integration: {
      transform: async () => {
        throw new Error("the mcp mechanism must not touch the integration transform")
      },
    },
    mcp: {
      transform: async (callback) => {
        callback({
          set: (name: string, config: Record<string, unknown>) => void servers.set(name, config),
          remove: (name: string) => {
            removed.push(name)
            servers.delete(name)
          },
        })
        return { dispose: async () => undefined }
      },
      reload: async () => {
        reloads += 1
      },
    },
  }
  return {
    context,
    storage,
    servers,
    removed,
    get reloads() {
      return reloads
    },
  }
}

test("quiet skills surface transitions cleanly across unconnected, connected, disconnected and dispose", async () => {
  let registers = 0
  let disposes = 0
  const surface = await createQuietSurface({
    connected: hasConnectedAccount([{ state: "needs_sign_in" }, { state: "error" }]),
    register: async () => {
      registers += 1
      return async () => {
        disposes += 1
      }
    },
  })
  assert.equal(surface.active, false)
  assert.equal(registers, 0)

  await surface.setConnected(hasConnectedAccount([{ state: "needs_sign_in" }, { state: "ready" }]))
  assert.equal(surface.active, true)
  assert.equal(registers, 1)
  assert.equal(disposes, 0)

  await surface.setConnected(hasConnectedAccount([{ state: "needs_sign_in" }]))
  assert.equal(surface.active, false)
  assert.equal(disposes, 1)

  await surface.setConnected(true)
  assert.equal(surface.active, true)
  assert.equal(registers, 2)

  await surface.dispose()
  assert.equal(surface.active, false)
  assert.equal(disposes, 2)

  await surface.setConnected(true)
  assert.equal(surface.active, false)
  assert.equal(registers, 2)
})

test("dynamic accounts_add and accounts_remove update live profiles, servers and handlers without restart while preserving sibling accounts", async () => {
  const fake = fakeDynamicContext()
  const accounts = await createLinearAccounts(fake.context, manifest, {
    accounts: { work: {} },
    oauth: { redirectUri: "https://app.example.test/connected" },
  })
  assert.deepEqual(accounts.aliases(), ["work"])
  assert.deepEqual([...accounts.serverToAlias().entries()], [["linear-work", "work"]])
  assert.equal(fake.servers.has("linear-work"), true)

  let changedCalls = 0
  const handlers = handlersFor(
    runtimeFor(
      { accounts: { work: {} } },
      {
        get accounts() {
          return accounts.profiles()
        },
        addAccount: (input) => accounts.manager.add(input),
        removeAccount: (input) => accounts.manager.remove(input),
        onAccountsChanged: async () => {
          changedCalls += 1
        },
      },
    ),
  )
  assert.deepEqual(handlers["accounts_add"]?.input, ACCOUNTS_ADD_SCHEMA)
  assert.deepEqual(handlers["accounts_remove"]?.input, ACCOUNTS_REMOVE_SCHEMA)

  const added = (await handlers["accounts_add"]?.run(
    { label: "Personal workspace", ownerId: "linear:U-PERSONAL-1" },
    callFor("work"),
  )) as Record<string, unknown>
  const dynamicAlias = added["alias"] as string
  assert.match(dynamicAlias, /^a[0-9a-f]{12}$/)
  assert.equal(added["name"], `linear-${dynamicAlias}`)
  assert.equal(added["label"], "Personal workspace")
  assert.equal(added["ownerId"], "linear:U-PERSONAL-1")
  for (const value of Object.values(added)) assert.notEqual(value, undefined)
  assert.equal(changedCalls, 1)

  // Both static and dynamic aliases are live immediately and persisted under accounts.dynamic.v1.
  assert.deepEqual(accounts.aliases(), ["work", dynamicAlias])
  assert.equal(accounts.serverToAlias().get(`linear-${dynamicAlias}`), dynamicAlias)
  assert.equal(fake.servers.has("linear-work"), true)
  assert.equal(fake.servers.has(`linear-${dynamicAlias}`), true)
  assert.equal(fake.reloads >= 2, true)
  const stored = fake.storage.data.get(DYNAMIC_ACCOUNTS_STORAGE_KEY) as readonly Record<string, unknown>[]
  assert.equal(stored.length, 1)
  assert.equal(stored[0]?.["alias"], dynamicAlias)

  // Removing the static alias is refused with INPUT_INVALID.
  const removeHandler = handlers["accounts_remove"]
  assert.ok(removeHandler !== undefined)
  await assert.rejects(
    () => removeHandler.run({ alias: "work" }, callFor("work")),
    (error: unknown) => error instanceof SourceError && error.code === "INPUT_INVALID",
  )
  assert.equal(fake.servers.has("linear-work"), true)

  // Removing the dynamic account removes only its server entry and preserves `work`.
  const removed = (await handlers["accounts_remove"]?.run({ alias: dynamicAlias }, callFor("work"))) as Record<string, unknown>
  assert.equal(removed["alias"], dynamicAlias)
  assert.equal(removed["removed"], true)
  assert.equal(changedCalls, 2)
  assert.deepEqual(accounts.aliases(), ["work"])
  assert.equal(accounts.serverToAlias().has(`linear-${dynamicAlias}`), false)
  assert.equal(fake.servers.has("linear-work"), true)
  assert.equal(fake.servers.has(`linear-${dynamicAlias}`), false)
  assert.ok(fake.removed.includes(`linear-${dynamicAlias}`))
  assert.equal(fake.removed.includes("linear-work"), false)
})

test("accounts_add validates profile.oauth before persisting and forwards valid profile.oauth clientId and redirectUri", async () => {
  const fake = fakeDynamicContext()
  const accounts = await createLinearAccounts(fake.context, manifest, {
    accounts: { work: {} },
    oauth: { redirectUri: "https://top.example.test/connected" },
  })
  const handlers = handlersFor(
    runtimeFor(
      { accounts: { work: {} } },
      {
        get accounts() {
          return accounts.profiles()
        },
        addAccount: (input) => accounts.manager.add(input),
        removeAccount: (input) => accounts.manager.remove(input),
      },
    ),
  )
  const addHandler = handlers["accounts_add"]
  assert.ok(addHandler !== undefined)

  const secretKey = ["client", "secret"].join("_")
  for (const badOAuth of [
    { redirectUri: "https://bad.example.test/connected", [secretKey]: "" },
    { redirectUri: "http://bad.example.test/connected" },
    { callbackPort: 0 },
  ]) {
    await assert.rejects(
      () => addHandler.run({ profile: { oauth: badOAuth } }, callFor("work")),
      (error: unknown) => error instanceof SourceError && error.code === "INPUT_INVALID",
    )
  }
  assert.equal(fake.storage.data.get(DYNAMIC_ACCOUNTS_STORAGE_KEY), undefined)
  assert.deepEqual(accounts.aliases(), ["work"])

  const added = (await addHandler.run(
    {
      profile: {
        oauth: {
          redirectUri: "https://dyn.example.test/connected",
          clientId: "https://dyn.example.test/oauth/client.json",
        },
      },
    },
    callFor("work"),
  )) as Record<string, unknown>
  const dynamicAlias = added["alias"] as string
  const dynServer = fake.servers.get(`linear-${dynamicAlias}`) as { oauth: Record<string, unknown> }
  assert.deepEqual(dynServer.oauth, {
    scope: "read write",
    client_id: "https://dyn.example.test/oauth/client.json",
    redirect_uri: "https://dyn.example.test/connected",
  })
  assert.equal("client_secret" in dynServer.oauth, false)
  // Static account keeps the top-level OAuth setting.
  const workServer = fake.servers.get("linear-work") as { oauth: Record<string, unknown> }
  assert.deepEqual(workServer.oauth, { scope: "read write", redirect_uri: "https://top.example.test/connected" })
})

test("owner swap under the same alias changes owner.id and refuses the old cursor; cross-account cursor is refused", async () => {
  let workUserId = "U-OWNER-1"
  const provider = createProvider({
    plugin: manifest.plugin.name,
    package: packageName,
    read: async (account, tool) => {
      const isWork = account === "work"
      const userId = isWork ? workUserId : "U-OWNER-2"
      const workspaceId = isWork ? "ws-alpha" : "ws-beta"
      const workspaceName = isWork ? "Alpha" : "Beta"
      if (tool === "GetCurrentUser") {
        return {
          user: {
            id: userId,
            name: "Ada Lane",
            email: "ada@example.test",
            organization: { id: workspaceId, name: workspaceName, slug: workspaceName.toLowerCase(), url: `https://linear.app/${workspaceName.toLowerCase()}` },
          },
        }
      }
      if (tool === "ListIssues") {
        return {
          totalCount: 1,
          page: { offset: 0, count: 1, hasMore: false },
          issues: [
            {
              id: isWork ? "00000000-0000-4000-8000-000000000001" : "00000000-0000-4000-8000-000000000002",
              identifier: isWork ? "ALP-1" : "BET-1",
              team: { id: "team-1", key: "ENG", name: "Engineering" },
              title: "Same subject",
              description: "Shared subject across both accounts.",
              url: `https://linear.app/${workspaceName.toLowerCase()}/issue/1`,
              updatedAt: "2026-11-24T10:00:00.000Z",
              status: "Todo",
              statusType: "unstarted",
              priority: "Medium",
              labels: [],
              assignee: { id: userId, name: "Ada Lane" },
              creator: { id: userId, name: "Ada Lane" },
            },
          ],
        }
      }
      if (tool === "ListInboxNotifications") {
        return { totalCount: 0, page: { offset: 0, count: 0, hasMore: false }, notifications: [] }
      }
      throw new Error(`unexpected tool ${tool}`)
    },
  })

  const firstProbe = await provider.probe("work", callFor("work"))
  assert.equal(firstProbe.owner.id, "linear:U-OWNER-1")

  const firstPage = await provider.page({
    account: "work",
    request: { source: "linear", since: Date.parse("2026-11-01T00:00:00.000Z"), limit: 20 },
    now: NOW,
    call: callFor("work"),
  })
  assert.equal(firstPage.owner.id, "linear:U-OWNER-1")
  assert.ok(firstPage.cursor !== undefined)

  // Cross-account cursor reuse is refused with CURSOR_INVALID.
  await assert.rejects(
    () =>
      provider.page({
        account: "personal",
        request: { source: "linear", cursor: firstPage.cursor, limit: 20 },
        now: NOW,
        call: callFor("personal"),
      }),
    (error: unknown) => error instanceof SourceError && error.code === "CURSOR_INVALID",
  )

  // A third account signing in under the same `work` alias changes owner.id and invalidates the old cursor.
  workUserId = "U-OWNER-3"
  const swappedProbe = await provider.probe("work", callFor("work"))
  assert.equal(swappedProbe.owner.id, "linear:U-OWNER-3")
  await assert.rejects(
    () =>
      provider.page({
        account: "work",
        request: { source: "linear", cursor: firstPage.cursor, limit: 20 },
        now: NOW,
        call: callFor("work"),
      }),
    (error: unknown) => error instanceof SourceError && error.code === "CURSOR_INVALID",
  )
})

test("plugin-contract beta.4 preserves retryAfterSec across SourceError, refusal, refusalOf and parseSourceError", () => {
  const err = new SourceError({ code: "RATE_LIMITED", what: "limit reached", next: "Wait 45 seconds.", retryAfterSec: 45 })
  assert.equal(err.retryAfterSec, 45)
  const ref = refusal("RATE_LIMITED", "limit reached", "Wait 45 seconds.", { retryAfterSec: 45 })
  assert.equal(ref.retryAfterSec, 45)
  const converted = refusalOf(err)
  assert.equal(converted?.retryAfterSec, 45)
  const parsed = parseSourceError(err)
  assert.equal(parsed?.retryAfterSec, 45)
  const wrapped = Object.assign(new Error(err.message), { data: { code: "RATE_LIMITED", next: "Wait 45 seconds.", retryAfterSec: 45 } })
  assert.equal(parseSourceError(wrapped)?.retryAfterSec, 45)
})
