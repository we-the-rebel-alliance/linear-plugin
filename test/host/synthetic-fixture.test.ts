/**
 * The installed OpenCode 2.6.7 host activates the vended server entry model free (`resume: false`) and drives the
 * fixture-backed MCP servers through real RPC doors. The loopback MCP bridge calls the same public fixture adapter as
 * the conformance tests, so boundary attempts, effects and state are measured outside the plugin.
 */
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createServer, type IncomingMessage } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import type { Plugin } from "@opencode/plugin"
import { syntheticProviderFixture, type SyntheticEffectInput, type SyntheticProviderContext } from "@we-the-rebel-alliance/plugin-contract/conformance"
import { createFixture } from "../conformance/synthetic-fixture.ts"

const ROOT = fileURLToPath(new URL("../../", import.meta.url))
const root = mkdtempSync(join(tmpdir(), "linear-fixture-host-"))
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
after(() => rmSync(root, { recursive: true, force: true }))

interface FixtureSpecLike extends Record<string, unknown> {
  readonly state: Record<string, unknown>
  readonly mcp: {
    readonly tools: readonly { readonly name: string }[]
    readonly call: (call: unknown, context: SyntheticProviderContext) => unknown
  }
}

interface Host {
  readonly sessions: {
    create(input: Record<string, unknown>): Promise<{ readonly id: string }>
    prompt(input: Record<string, unknown>): Promise<unknown>
  }
  readonly plugin: {
    list(input: Record<string, unknown>): Promise<{ readonly data: readonly { readonly id?: string; readonly state?: { readonly status?: string; readonly error?: string } }[] }>
  }
  readonly rpc: { call(input: Record<string, unknown>): Promise<unknown> }
  readonly message: { list(input: Record<string, unknown>): Promise<{ readonly data: readonly { readonly type?: string }[] }> }
  close(): Promise<void>
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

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

async function activate(client: Host, location: { readonly directory: string }, pluginId: string): Promise<string> {
  const session = await within(client.sessions.create({ location, agent: "build", permissions: [] }), 10_000, "session create")
  await client.sessions.prompt({ sessionID: session.id, text: "activate the fixture plugin", delivery: "queue", resume: false } as never)
  const deadline = Date.now() + 60_000
  for (;;) {
    const listed = await within(client.plugin.list({ location }), 5_000, "plugin.list")
    const state = listed.data.find((entry) => entry.id === pluginId)?.state
    if (state?.status === "active") return session.id
    if (state?.status === "failed") throw new Error(`the plugin failed to activate: ${JSON.stringify(state)}`)
    assert.ok(Date.now() < deadline, `the plugin did not activate: ${JSON.stringify(state)}`)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    request.on("data", (chunk: Buffer) => chunks.push(chunk))
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    request.on("error", reject)
  })
}

async function startFixtureMcp(spec: FixtureSpecLike) {
  const state = clone(spec.state)
  const attempts: { server: string; account: string; tool: string; arguments: Record<string, unknown> }[] = []
  const effects: { operation: string; account?: string; target: string }[] = []
  const context: SyntheticProviderContext & { account?: string | undefined } = {
    state,
    credentials: { work: "synthetic-linear-work", personal: "synthetic-linear-personal" },
    recordEffect(input: SyntheticEffectInput) {
      effects.push({ operation: input.operation, ...(input.account === undefined ? {} : { account: input.account }), target: input.target })
    },
  }
  const tools = spec.mcp.tools.map((tool) => ({
    name: tool.name,
    description: `Synthetic ${tool.name}`,
    inputSchema: { type: "object", properties: {} },
  }))
  let ready = false
  let listed = 0
  const answerTool = (alias: string, tool: string, input: Record<string, unknown>) => {
    const call = { server: `linear-${alias}`, account: alias, tool, arguments: clone(input) }
    attempts.push(clone(call))
    context.account = alias
    try {
      return { result: spec.mcp.call(call, context) }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    } finally {
      context.account = undefined
    }
  }
  type Message = {
    readonly id?: number | string
    readonly method: string
    readonly params?: { readonly protocolVersion?: string; readonly name?: string; readonly arguments?: Record<string, unknown> }
  }
  const respond = (alias: string, message: Message) => {
    const reply = (result: unknown) => ({ jsonrpc: "2.0", id: message.id, result })
    if (message.method === "initialize") {
      ready = true
      return reply({ protocolVersion: message.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fixture-linear", version: "fixture" } })
    }
    if (message.method === "tools/list") {
      listed += 1
      return reply({ tools })
    }
    if (message.method === "ping") return reply({})
    if (message.method === "tools/call") {
      const tool = message.params?.name ?? ""
      const args = message.params?.arguments ?? {}
      const answered = answerTool(alias, tool, args)
      if ("error" in answered) {
        return reply({ content: [{ type: "text", text: String(answered.error) }], isError: true })
      }
      return reply({ content: [{ type: "text", text: JSON.stringify(answered.result) }], structuredContent: answered.result })
    }
    return { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: `Method not found: ${message.method}` } }
  }
  const server = createServer(async (request, response) => {
    if (request.method !== "POST") return void response.writeHead(405, { allow: "POST" }).end()
    const alias = request.url?.startsWith("/personal") ? "personal" : "work"
    const body = JSON.parse(await readBody(request)) as Message | readonly Message[]
    const messages = Array.isArray(body) ? body : [body]
    const replies = messages.filter((message) => message.id !== undefined).map((message) => respond(alias, message))
    if (replies.length === 0) return void response.writeHead(202).end()
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(Array.isArray(body) ? replies : replies[0]))
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: (alias: string) => `http://127.0.0.1:${port}/${alias}/mcp`,
    state,
    attempts,
    effects,
    isReady: () => ready && listed >= 2,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

test("the real 2.6.7 host activates model free, reads and commits through fixture-backed MCP servers", { timeout: 120_000 }, async (t) => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { readonly name: string; readonly version: string }
  assert.equal(pkg.name, "@we-the-rebel-alliance/linear-plugin")
  assert.equal(JSON.parse(readFileSync(join(ROOT, "node_modules/@opencode/sdk/package.json"), "utf8")).version, "2.6.7")
  const loaded = (await import(pathToFileURL(join(ROOT, "dist", "index.js")).href)) as { readonly default?: Plugin.Plugin }
  const definition = loaded.default
  assert.ok(definition !== undefined, "the server entry exports no Plugin.define value")

  let spec: FixtureSpecLike | undefined
  const fixture = createFixture(((supplied: FixtureSpecLike) => {
    spec = supplied
    return syntheticProviderFixture(supplied as never)
  }) as never)
  assert.ok(spec !== undefined)
  assert.equal(fixture.plugin, "linear")
  const fake = await startFixtureMcp(spec)
  t.after(() => fake.close())

  const { OpenCode } = await import("@opencode/sdk")
  const { Plugin: PluginRuntime } = await import("@opencode/plugin")
  let hostContext:
    | {
        readonly mcp: { list(): Promise<{ readonly data: readonly { readonly name: string; readonly status: { readonly status: string } }[] }> }
        readonly tool: { list(): Promise<readonly { readonly id: string }[]> }
      }
    | undefined
  const withFakeServers = PluginRuntime.define({
    id: definition.id,
    setup: (context) => {
      hostContext = context as unknown as typeof hostContext
      return definition.setup({
        ...context,
        options: { accounts: { work: {}, personal: {} } },
        mcp: { ...context.mcp, transform: () => context.mcp.transform(() => undefined) },
      } as Plugin.Context)
    },
  })
  const client = (await OpenCode.create({
    plugins: [withFakeServers],
    app: { name: "opencode", version: "2.6.7" },
    config: {
      content: JSON.stringify({
        mcp: {
          servers: {
            "linear-work": { type: "remote", url: fake.url("work"), oauth: false },
            "linear-personal": { type: "remote", url: fake.url("personal"), oauth: false },
          },
        },
      }),
      directory: config,
      project: false,
    },
    database: { path: join(root, "opencode.db") },
    models: { fetch: false },
    fs: { filewatcher: false },
    log: { level: "error", emit: () => undefined },
  })) as unknown as Host
  const location = { directory: work }
  try {
    const sessionID = await activate(client, location, definition.id)
    const deadline = Date.now() + 30_000
    for (;;) {
      const context = hostContext
      assert.ok(context !== undefined, "the plugin setup did not receive a host context")
      const listed = await context.mcp.list()
      const connected = listed.data.filter((entry) => entry.status.status === "connected").map((entry) => entry.name)
      const tools = await context.tool.list()
      if (connected.includes("linear-work") && connected.includes("linear-personal") && tools.some((tool) => tool.id === "linear-work_GetCurrentUser")) break
      assert.ok(Date.now() < deadline, `the loopback fixture MCP servers did not connect: ${JSON.stringify(connected)}`)
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    const messages = await within(client.message.list({ sessionID }), 5_000, "message.list")
    assert.equal(messages.data.some((message) => message.type === "assistant"), false, "activating the plugin started a model turn")

    const beforeRead = JSON.stringify(fake.state)
    const pageAnswer = (await within(
      client.rpc.call({
        rpcID: "linear",
        method: "events_list",
        input: { sessionID, input: { account: "work", since: "2026-11-01T00:00:00.000Z", limit: 2 } },
        location,
      }),
      10_000,
      "events_list",
    )) as { readonly output?: { readonly events?: readonly { readonly external_id?: string }[]; readonly cursor?: string } }
    const page = pageAnswer.output
    assert.ok(page !== undefined)
    assert.equal(page.events?.length, 2)
    assert.ok(typeof page.cursor === "string" && page.cursor.length > 0)
    assert.equal(JSON.stringify(fake.state), beforeRead, "a read changed provider state")
    assert.equal(fake.effects.length, 0)
    assert.deepEqual(fake.attempts.map((attempt) => attempt.tool), ["GetCurrentUser", "ListIssues", "ListIssues", "ListInboxNotifications"])

    fake.attempts.length = 0
    const beforePlan = JSON.stringify(fake.state)
    const planned = (await within(
      client.rpc.call({
        rpcID: "linear",
        method: "plan_comment",
        input: { sessionID, input: { account: "work", issue: "ENG-101", body: "Picked up from the host." } },
        location,
      }),
      10_000,
      "plan_comment",
    )) as { readonly output?: { readonly planId?: string; readonly output?: Record<string, unknown> } }
    const planId = planned.output?.planId
    assert.ok(typeof planId === "string" && planId.length > 0)
    assert.equal(JSON.stringify(fake.state), beforePlan, "a plan changed provider state")
    assert.equal(fake.effects.length, 0)
    assert.deepEqual(fake.attempts.map((attempt) => attempt.tool), ["GetCurrentUser"])

    fake.attempts.length = 0
    const committed = (await within(
      client.rpc.call({
        rpcID: "linear",
        method: "commit_comment",
        input: { sessionID, input: { planId } },
        location,
      }),
      10_000,
      "commit_comment",
    )) as { readonly output?: { readonly output?: Record<string, unknown> } }
    assert.equal(committed.output?.output?.["issue"], "ENG-101")
    assert.equal(committed.output?.output?.["body"], "Picked up from the host.")
    assert.deepEqual(fake.attempts.map((attempt) => attempt.tool), ["GetCurrentUser", "RetrieveEntities", "PostComment"])
    assert.deepEqual(fake.effects, [{ operation: "PostComment", account: "work", target: "ENG-101" }])
    const afterCommit = JSON.stringify(fake.state)
    assert.equal(Array.isArray((fake.state["accounts"] as Record<string, Record<string, unknown>>)["work"]?.["comments"]), true)
    const comments = (fake.state["accounts"] as Record<string, Record<string, unknown>>)["work"]?.["comments"] as Record<string, unknown>[]
    assert.equal(comments.length, 1)
    assert.equal(comments[0]?.["body"], "Picked up from the host.")

    fake.attempts.length = 0
    const replayed = (await within(
      client.rpc.call({
        rpcID: "linear",
        method: "commit_comment",
        input: { sessionID, input: { planId } },
        location,
      }),
      10_000,
      "commit_comment replay",
    )) as { readonly output?: unknown }
    assert.deepEqual(replayed.output, committed.output)
    assert.equal(fake.attempts.length, 0, "replay dispatched provider work")
    assert.equal(fake.effects.length, 1)
    assert.equal(JSON.stringify(fake.state), afterCommit)
  } finally {
    await within(client.close(), 15_000, "host close").catch(() => undefined)
  }
})

test("the host activation helper propagates a plugin setup failure instead of hanging", { timeout: 60_000 }, async () => {
  const { OpenCode } = await import("@opencode/sdk")
  const { Plugin: PluginRuntime } = await import("@opencode/plugin")
  const failing = PluginRuntime.define({
    id: "linear",
    setup: () => {
      throw new Error("synthetic activation failure")
    },
  })
  const client = (await OpenCode.create({
    plugins: [failing],
    app: { name: "opencode", version: "2.6.7" },
    config: { content: "{}", directory: config, project: false },
    database: { path: join(root, "failure.db") },
    models: { fetch: false },
    fs: { filewatcher: false },
    log: { level: "error", emit: () => undefined },
  })) as unknown as Host
  try {
    await assert.rejects(
      () => activate(client, { directory: work }, "linear"),
      (error: unknown) => error instanceof Error && /failed to activate|synthetic activation failure/.test(error.message),
    )
  } finally {
    await within(client.close(), 15_000, "host close").catch(() => undefined)
  }
})
