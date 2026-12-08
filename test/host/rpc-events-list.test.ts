/**
 * The RPC door on the real OpenCode 2.4.5 host: `events_list` answers a populated page whose schema carries `pattern`
 * keywords, and the host accepts that answer through its own output schema.
 *
 * On plugin-contract v0.4.0 the host refused this answer while encoding it against the page schema, with
 * `rpc.invalid_output`; v0.4.1 attaches the Standard Schema validator to RPC output schemas and the same call answers a
 * page. The test points the plugin's account server at a loopback MCP server, because Linear's own endpoint needs a
 * sign-in, and calls `client.rpc.call` directly, the door an app uses.
 */
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import type { Plugin } from "@opencode/plugin"
import { startFakeLinearMcp } from "../support/fake-linear-mcp.ts"

const ROOT = fileURLToPath(new URL("../../", import.meta.url))
const root = mkdtempSync(join(tmpdir(), "linear-rpc-host-"))
const home = join(root, "home")
const config = join(root, "config")
const work = join(root, "work")
for (const directory of [home, config, work]) mkdirSync(directory, { recursive: true })
Object.assign(process.env, {
  HOME: home,
  OPENCODE_TEST_HOME: home,
  XDG_CONFIG_HOME: join(home, ".config"),
  XDG_DATA_HOME: join(home, ".local", "share"),
  XDG_CACHE_HOME: join(home, ".cache"),
  XDG_STATE_HOME: join(home, ".local", "state"),
  TMPDIR: join(root, "tmp"),
})
mkdirSync(join(root, "tmp"), { recursive: true })

interface PluginModule {
  readonly default: Plugin.Plugin
}
interface HostEntry {
  readonly id?: string
  readonly state?: { readonly status?: string; readonly error?: string }
}

test("events_list answers a page over the real 2.4.5 RPC door", { timeout: 120_000 }, async (t) => {
  const fake = await startFakeLinearMcp()
  t.after(() => fake.close())
  t.after(() => rmSync(root, { recursive: true, force: true }))

  const { OpenCode } = await import("@opencode/sdk")
  const { Plugin: PluginRuntime } = await import("@opencode/plugin")
  const loaded = (await import(pathToFileURL(join(ROOT, "dist", "index.js")).href)) as PluginModule
  const plugin = loaded.default
  assert.equal(plugin.id, "linear")

  // The plugin's own server points at Linear's endpoint, which needs a sign-in. This host test suppresses that
  // registration and configures the same server name at the loopback fake, so the RPC call reads a populated page.
  const withFakeServer = PluginRuntime.define({
    id: plugin.id,
    setup: (context) =>
      plugin.setup({
        ...context,
        options: { accounts: { work: {} } },
        mcp: { ...context.mcp, transform: () => context.mcp.transform(() => undefined) },
      } as Plugin.Context),
  })

  const client = await OpenCode.create({
    plugins: [withFakeServer],
    app: { name: "opencode", version: "2.4.5" },
    config: {
      content: JSON.stringify({ mcp: { servers: { "linear-work": { type: "remote", url: fake.url, oauth: false } } } }),
      directory: config,
      project: false,
    },
    database: { path: join(root, "opencode.db") },
    models: { fetch: false },
    fs: { filewatcher: false },
    log: { level: "error", emit: () => undefined },
  })

  const location = { directory: work }
  const deadline = Date.now() + 60_000
  try {
    const session = await client.sessions.create({ location, agent: "build", permissions: [] } as never)
    await client.sessions.prompt({ sessionID: session.id, text: "activate the plugin", delivery: "queue" } as never).catch(() => undefined)
    for (;;) {
      const { data } = (await client.plugin.list({ location })) as { readonly data: readonly HostEntry[] }
      const state = data.find((entry: HostEntry) => entry.id === "linear")?.state
      if (state?.status === "active") break
      assert.notEqual(state?.status, "failed", `the plugin failed to start: ${JSON.stringify(state)}`)
      assert.ok(Date.now() < deadline, "the plugin did not activate within 60 s")
      await new Promise((resolve) => setTimeout(resolve, 100))
    }

    let page: Record<string, unknown> | undefined
    for (;;) {
      try {
        const answer = await client.rpc.call({
          rpcID: "linear",
          method: "events_list",
          input: { sessionID: session.id, input: { source: "linear", account: "work", since: "2026-11-01T00:00:00.000Z" } },
          location,
        })
        const output = (answer as { readonly output?: unknown }).output
        assert.ok(typeof output === "object" && output !== null, "the RPC call answered no page")
        page = output as Record<string, unknown>
        break
      } catch (error) {
        const failure = error as { readonly type?: string; readonly message?: string }
        assert.notEqual(failure.type, "rpc.invalid_output", `the RPC output schema refused the page: ${failure.message ?? String(error)}`)
        assert.ok(Date.now() < deadline, `events_list did not answer before the deadline: ${failure.message ?? String(error)}`)
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
    }

    assert.equal(page["source"], "linear")
    assert.equal(page["account"], "work")
    assert.ok(Array.isArray(page["events"]) && page["events"].length > 0, "the page lists no events")
    assert.deepEqual([...new Set(fake.calls)].sort(), ["get_notifications", "get_user", "get_workspace", "list_issues"].sort())
  } finally {
    await client.close()
  }
})
