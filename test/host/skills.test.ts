import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import type { Plugin } from "@opencode/plugin"
import { waitForActivation } from "@we-the-rebel-alliance/plugin-contract/kit"
import { parse as parseYaml } from "yaml"
import { startFakeLinearMcp } from "../support/fake-linear-mcp.ts"

const root = fileURLToPath(new URL("../..", import.meta.url))

/** The real host's domains this test reads, as `@opencode/plugin` exposes them to a plugin. */
interface Host {
  readonly sessions: {
    create(input: Record<string, unknown>): Promise<{ readonly id: string }>
    prompt(input: Record<string, unknown>): Promise<unknown>
  }
  readonly plugin: {
    list(input: Record<string, unknown>): Promise<{ readonly data: readonly { readonly id?: string; readonly state?: { readonly status?: string } }[] }>
  }
  readonly skill: {
    list(input: Record<string, unknown>): Promise<{
      readonly data: readonly { readonly id: string; readonly name: string; readonly description?: string; readonly path: string; readonly content: string }[]
    }>
  }
  readonly rpc: {
    call(input: Record<string, unknown>): Promise<unknown>
  }
  close(): Promise<void>
}

test("the real OpenCode 2.6.7 host keeps skills quiet until connected, then registers every skills/<name>/SKILL.md", { timeout: 120_000 }, async () => {
  const loaded = (await import(pathToFileURL(join(root, "dist", "index.js")).href)) as { readonly default?: Plugin.Plugin }
  const definition = loaded.default
  assert.ok(definition !== undefined, "the server entry exports no Plugin.define value")

  const ids = readdirSync(join(root, "skills"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
  assert.ok(ids.length > 0, "the package ships no skill")

  const { OpenCode } = await import("@opencode/sdk")
  const { Plugin: PluginRuntime } = await import("@opencode/plugin")

  // 1. Disconnected host: no account is ready, so no plugin skills are registered.
  const base = mkdtempSync(join(tmpdir(), "plugin-skill-project-"))
  const home = join(base, "home")
  const config = join(base, "config")
  const project = join(base, "project")
  const stateHome = join(home, ".local", "state")
  for (const dir of [home, config, project, stateHome]) mkdirSync(dir, { recursive: true })
  const previousStateHome = process.env["XDG_STATE_HOME"]
  process.env["XDG_STATE_HOME"] = stateHome
  const fake = await startFakeLinearMcp()
  try {
    const quietHost = (await OpenCode.create({
      plugins: [definition],
      app: { name: "opencode", version: "2.6.7" },
      config: { content: "{}", directory: config, project: false },
      database: { path: join(base, "quiet.db") },
      models: { fetch: false },
      fs: { filewatcher: false },
      log: { level: "error", emit: () => undefined },
    })) as unknown as Host
    try {
      const session = await quietHost.sessions.create({ location: { directory: project }, agent: "build", permissions: [] })
      await quietHost.sessions.prompt({ sessionID: session.id, text: "activate quiet plugin", delivery: "queue", resume: false } as never)
      await waitForActivation({
        isActive: async () => {
          const list = await quietHost.plugin.list({ location: { directory: project } }).catch(() => undefined)
          return list?.data.some((entry) => entry.id === definition.id && entry.state?.status === "active") ?? false
        },
        timeoutMs: 20_000,
      })
      const quietSkills = await quietHost.skill.list({ location: { directory: project } })
      for (const id of ids) {
        assert.equal(quietSkills.data.some((candidate) => candidate.id === id), false, `the disconnected host should not register ${id}`)
      }
    } finally {
      await quietHost.close()
    }

    // 2. Connected host: once the fake Linear MCP server is connected and status runs, every skill registers.
    const withFakeServer = PluginRuntime.define({
      id: definition.id,
      setup: (context) =>
        definition.setup({
          ...context,
          options: { accounts: { work: {} } },
          mcp: { ...context.mcp, transform: () => context.mcp.transform(() => undefined) },
        } as Plugin.Context),
    })
    const connectedHost = (await OpenCode.create({
      plugins: [withFakeServer],
      app: { name: "opencode", version: "2.6.7" },
      config: {
        content: JSON.stringify({ mcp: { servers: { "linear-work": { type: "remote", url: fake.url, oauth: false } } } }),
        directory: config,
        project: false,
      },
      database: { path: join(base, "connected.db") },
      models: { fetch: false },
      fs: { filewatcher: false },
      log: { level: "error", emit: () => undefined },
    })) as unknown as Host
    try {
      const location = { directory: project }
      const session = await connectedHost.sessions.create({ location, agent: "build", permissions: [] })
      await connectedHost.sessions.prompt({ sessionID: session.id, text: "activate connected plugin", delivery: "queue", resume: false } as never)
      await waitForActivation({
        isActive: async () => {
          const list = await connectedHost.plugin.list({ location }).catch(() => undefined)
          return list?.data.some((entry) => entry.id === definition.id && entry.state?.status === "active") ?? false
        },
        timeoutMs: 20_000,
      })

      // Wait until the loopback server connects and `status` refreshes the quiet skill surface.
      const deadline = Date.now() + 30_000
      let registered = false
      while (Date.now() < deadline) {
        await connectedHost.rpc.call({ rpcID: "linear", method: "status", input: { sessionID: session.id, input: {} }, location }).catch(() => undefined)
        const answer = await connectedHost.skill.list({ location })
        if (ids.every((id) => answer.data.some((candidate) => candidate.id === id))) {
          registered = true
          for (const id of ids) {
            const skill = answer.data.find((candidate) => candidate.id === id)
            assert.ok(skill !== undefined, `the host did not register the ${id} skill`)
            assert.equal(skill.name, id)
            assert.equal(skill.path, join(root, "skills", id, "SKILL.md"))
            assert.ok(skill.content.trim().length > 0, `the ${id} skill has no body`)
            const text = readFileSync(skill.path, "utf8")
            const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)
            assert.ok(frontmatter !== null, `the ${id} skill has no frontmatter`)
            const parsed = parseYaml(frontmatter[1] ?? "") as { readonly description?: unknown }
            assert.equal(typeof parsed.description, "string", `the ${id} skill has no YAML description`)
            const expected = parsed.description as string
            assert.notEqual(expected.trim(), "", `the ${id} skill has an empty description`)
            for (const marker of [">", "|", ">-", "|-", ">+", "|+"]) {
              assert.notEqual(expected.trim(), marker, `the ${id} skill registers the block marker ${marker}, not its text`)
            }
            assert.equal(skill.description, expected, `the ${id} skill description is not the YAML text`)
          }
          break
        }
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
      assert.equal(registered, true, "skills did not register after the account connected")
    } finally {
      await connectedHost.close()
    }
  } finally {
    await fake.close()
    if (previousStateHome === undefined) delete process.env["XDG_STATE_HOME"]
    else process.env["XDG_STATE_HOME"] = previousStateHome
    rmSync(base, { recursive: true, force: true })
  }
})
