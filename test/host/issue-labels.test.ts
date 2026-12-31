/**
 * The committed server entry on the real OpenCode 2.6.7 host: activation is model free (`resume: false`), and a label
 * edit through the host RPC door plans and commits once against a loopback MCP server, keeping the issue's other
 * labels. The host loads `dist/index.js`, the exact package file an install vends. The loopback server holds one
 * invented workspace, issue and labels, and records every tool call.
 */
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import type { Plugin } from "@opencode/plugin"
import { startFakeLabelMcp, LABEL_ALPHA, LABEL_BETA, LABEL_GAMMA } from "../support/fake-label-mcp.ts"

const ROOT = fileURLToPath(new URL("../../", import.meta.url))
const root = mkdtempSync(join(tmpdir(), "linear-label-host-"))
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

/** Bound one host call so a stuck RPC rejects into the retry loop instead of hanging the suite. */
async function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

test("the real 2.6.7 host activates model free and commits one label edit through the vended server entry", { timeout: 120_000 }, async (t) => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { readonly name: string; readonly version: string }
  assert.equal(pkg.name, "@we-the-rebel-alliance/linear-plugin")
  const fake = await startFakeLabelMcp()
  t.after(() => fake.close())
  t.after(() => rmSync(root, { recursive: true, force: true }))

  const { OpenCode } = await import("@opencode/sdk")
  const { Plugin: PluginRuntime } = await import("@opencode/plugin")
  const loaded = (await import(pathToFileURL(join(ROOT, "dist", "index.js")).href)) as PluginModule
  const plugin = loaded.default
  assert.equal(plugin.id, "linear")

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
    app: { name: "opencode", version: "2.6.7" },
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
    await client.sessions.prompt({ sessionID: session.id, text: "activate the plugin", delivery: "queue", resume: false } as never).catch(() => undefined)
    for (;;) {
      const { data } = (await within(client.plugin.list({ location }), 5_000, "plugin.list")) as { readonly data: readonly HostEntry[] }
      const state = data.find((entry: HostEntry) => entry.id === "linear")?.state
      if (state?.status === "active") break
      assert.notEqual(state?.status, "failed", `the plugin failed to start: ${JSON.stringify(state)}`)
      assert.ok(Date.now() < deadline, "the plugin did not activate within 60 s")
      await new Promise((resolve) => setTimeout(resolve, 100))
    }

    let planId = ""
    for (;;) {
      try {
        const answer = await within(
          client.rpc.call({
            rpcID: "linear",
            method: "plan_issue_update",
            input: { sessionID: session.id, input: { account: "work", issue: "ENG-1", addLabels: [LABEL_GAMMA] } },
            location,
          }),
          10_000,
          "plan_issue_update",
        )
        const payload = (answer as { readonly output?: Record<string, unknown> }).output
        assert.ok(payload !== undefined && typeof payload["planId"] === "string", "the plan RPC answered no planId")
        planId = payload["planId"] as string
        break
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        assert.ok(Date.now() < deadline, `plan_issue_update did not answer before the deadline: ${message}`)
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
    }
    assert.deepEqual(fake.labels(), [LABEL_ALPHA, LABEL_BETA], "a preview changed the labels")

    let committed = false
    for (;;) {
      try {
        await within(
          client.rpc.call({
            rpcID: "linear",
            method: "commit_issue_update",
            input: { sessionID: session.id, input: { planId } },
            location,
          }),
          10_000,
          "commit_issue_update",
        )
        committed = true
        break
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        assert.ok(Date.now() < deadline, `commit_issue_update did not answer before the deadline: ${message}`)
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
    }
    assert.equal(committed, true)
    assert.deepEqual(fake.labels(), [LABEL_ALPHA, LABEL_BETA, LABEL_GAMMA])
    const updates = fake.calls.filter((entry) => entry.tool === "UpdateIssue")
    assert.equal(updates.length, 1, "the host committed the label edit more than once")
    assert.deepEqual(updates[0]?.input, {
      issue: { id: "00000000-0000-4000-8000-000000000001" },
      labels: [{ type: "add", ids: [LABEL_GAMMA] }],
    })
    assert.ok(fake.calls.some((entry) => entry.tool === "GetCurrentUser"))
  } finally {
    await within(client.close(), 15_000, "host close").catch(() => undefined)
  }
})
