/**
 * Programmatic conformance fixture tests: factory identity and content controls, every declared method input and
 * expected effect, exact MCP adapter validation and ordered boundary attempts, account/cursor isolation, approval,
 * refusal, replay, uncertainty and local account/revoke state.
 */
import assert from "node:assert/strict"
import { appendFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { isDeepStrictEqual } from "node:util"
import {
  isTrustedSyntheticFixture,
  syntheticProviderFixture,
  type SyntheticEffectInput,
  type SyntheticProviderContext,
  type SyntheticProviderFixture,
} from "@we-the-rebel-alliance/plugin-contract/conformance"
import { DYNAMIC_ACCOUNTS_STORAGE_KEY, accountName, type AccountStorage } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { createProvider, createToolRead, type ToolEntry, type ToolRead } from "../../src/provider/client.ts"
import { handlersFor, type HandlerRuntime, type PluginServer } from "../../src/handlers/index.ts"
import { createLinearAccounts, revokeMcpAccount, type DynamicLinearAccountsContext } from "../../src/accounts.ts"
import { manifest, packageName } from "../../src/manifest.ts"
import { createFixture } from "./synthetic-fixture.ts"
import { callFor, run, runtimeFor } from "../support/handlers.ts"
import { registeredRuntime } from "../support/registered-door.ts"

const WORK_SERVER = "linear-work"
const PERSONAL_SERVER = "linear-personal"
const DYNAMIC_SERVER = "linear-third"
const WORK_CREDENTIAL = "synthetic-linear-work"
const PERSONAL_CREDENTIAL = "synthetic-linear-personal"
const WORK_USER_ID = "U-ACME-ADA"

interface FixtureSpecLike extends Record<string, unknown> {
  readonly plugin: string
  readonly accounts: readonly Record<string, unknown>[]
  readonly options?: Record<string, unknown>
  readonly mcpStatus?: Record<string, unknown>
  readonly state: Record<string, unknown>
  readonly inputs: Record<string, Record<string, unknown>>
  readonly expectedEffects: Record<string, { operation: string; account: string; target: string; state: Record<string, unknown> }>
  readonly localAccountChanges?: Record<string, unknown>
  readonly uncertain?: { method: string }
  readonly mcp: { tools: readonly { name: string; mutating?: boolean; arguments?: Record<string, unknown> }[]; call: (call: unknown, context: SyntheticProviderContext) => unknown }
  readonly answerAsk: (ask: unknown) => unknown
  readonly fetch: (request: unknown, context: SyntheticProviderContext) => unknown
}

interface Captured {
  readonly fixture: SyntheticProviderFixture
  readonly spec: FixtureSpecLike
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function capture(): Captured {
  let spec: FixtureSpecLike | undefined
  const fixture = createFixture(((supplied: FixtureSpecLike) => {
    spec = supplied
    return syntheticProviderFixture(supplied as never)
  }) as never)
  assert.ok(spec !== undefined)
  return { fixture, spec }
}

const BASE = capture()

function frozen(value: unknown, active = new Set<object>()): boolean {
  if (value === null || typeof value !== "object") return ["string", "boolean"].includes(typeof value) || value === null || Number.isFinite(value)
  if (!Object.isFrozen(value) || active.has(value)) return false
  const array = Array.isArray(value)
  const keys = Reflect.ownKeys(value)
  if (array ? Object.getPrototypeOf(value) !== Array.prototype || keys.length !== value.length + 1 : ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object)) {
    return false
  }
  active.add(value)
  const okay = keys.every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor === undefined || descriptor.configurable || !("value" in descriptor) || descriptor.writable) return false
    if (array && key === "length") return !descriptor.enumerable
    if (array && (!/^(0|[1-9]\d*)$/.test(String(key)) || Number(key) >= value.length)) return false
    return typeof key === "string" && descriptor.enumerable && frozen(descriptor.value, active)
  })
  active.delete(value)
  return okay
}

function atPath(root: unknown, path: readonly string[]): { present: boolean; value: unknown } {
  let current = root
  for (const key of path) {
    if (typeof current !== "object" || current === null || Array.isArray(current) || !Object.hasOwn(current, key)) {
      return { present: false, value: undefined }
    }
    current = (current as Record<string, unknown>)[key]
  }
  return { present: true, value: current }
}

function withoutPath(root: unknown, path: readonly string[]): unknown {
  if (path.length === 0) return null
  if (typeof root !== "object" || root === null || Array.isArray(root)) return root
  const record = root as Record<string, unknown>
  const [head, ...rest] = path
  if (head === undefined || !Object.hasOwn(record, head)) return record
  const copy = { ...record }
  if (rest.length === 0) {
    delete copy[head]
    return copy
  }
  copy[head] = withoutPath(record[head], rest)
  return copy
}

function matches(entity: unknown, identity: Record<string, unknown>): boolean {
  if (typeof entity !== "object" || entity === null || Array.isArray(entity)) return false
  return Object.entries(identity).every(([key, expected]) => Object.hasOwn(entity, key) && isDeepStrictEqual((entity as Record<string, unknown>)[key], expected))
}

function transitionProblem(before: unknown, after: unknown, expected: Captured["spec"]["expectedEffects"][string]): string | undefined {
  if (isDeepStrictEqual(before, after)) return "state was unchanged"
  const transition = expected.state as Record<string, unknown>
  const path = transition["path"] as readonly string[]
  if (!isDeepStrictEqual(withoutPath(before, path), withoutPath(after, path))) {
    return `state changed outside ${JSON.stringify(path)}`
  }
  const hasBefore = Object.hasOwn(transition, "before")
  const hasAfter = Object.hasOwn(transition, "after")
  const identity = transition["identity"] as Record<string, unknown> | undefined
  if (identity === undefined) {
    const beforeAt = atPath(before, path)
    const afterAt = atPath(after, path)
    if (beforeAt.present !== hasBefore || (hasBefore && !isDeepStrictEqual(beforeAt.value, transition["before"]))) return "before state mismatch"
    if (afterAt.present !== hasAfter || (hasAfter && !isDeepStrictEqual(afterAt.value, transition["after"]))) return "after state mismatch"
    return undefined
  }
  const locate = (root: unknown) => {
    const found = atPath(root, path)
    if (!found.present) return { shape: "missing", matches: [] as unknown[], remainder: undefined }
    const container = found.value
    if (Array.isArray(container)) {
      const selected: unknown[] = []
      const remainder: unknown[] = []
      for (const item of container) (matches(item, identity) ? selected : remainder).push(item)
      return { shape: "array", matches: selected, remainder }
    }
    if (typeof container === "object" && container !== null) {
      if (matches(container, identity)) return { shape: "direct", matches: [container], remainder: null }
      const selected: unknown[] = []
      const remainder: Record<string, unknown> = {}
      for (const [key, item] of Object.entries(container as Record<string, unknown>)) {
        if (matches(item, identity)) selected.push(item)
        else remainder[key] = item
      }
      return { shape: "object", matches: selected, remainder }
    }
    return { shape: "other", matches: [], remainder: container }
  }
  const beforeLocation = locate(before)
  const afterLocation = locate(after)
  if (beforeLocation.shape === "missing" || afterLocation.shape === "missing") return "target path was missing"
  if (beforeLocation.shape !== afterLocation.shape || !isDeepStrictEqual(beforeLocation.remainder, afterLocation.remainder)) return "collection remainder changed"
  if (hasBefore) {
    if (beforeLocation.matches.length !== 1 || !isDeepStrictEqual(beforeLocation.matches[0], transition["before"])) return "before entity mismatch"
  } else if (beforeLocation.matches.length !== 0) return "before entity was present"
  if (hasAfter) {
    if (afterLocation.matches.length !== 1 || !isDeepStrictEqual(afterLocation.matches[0], transition["after"])) return "after entity mismatch"
  } else if (afterLocation.matches.length !== 0) return "after entity was present"
  return undefined
}

interface Attempt {
  readonly server: string
  readonly account: string
  readonly tool: string
  readonly arguments: Record<string, unknown>
}

interface ObservedEffect {
  readonly operation: string
  readonly account?: string
  readonly target: string
}

function makeAdapter(options: { readonly state?: Record<string, unknown>; readonly armed?: string } = {}) {
  const initial = clone(options.state ?? BASE.spec.state)
  const state = clone(initial)
  const attempts: Attempt[] = []
  const effects: ObservedEffect[] = []
  let armed = options.armed
  const credentials = { work: WORK_CREDENTIAL, personal: PERSONAL_CREDENTIAL }
  const context: SyntheticProviderContext & { account?: string | undefined } = {
    state,
    credentials,
    recordEffect(input: SyntheticEffectInput) {
      effects.push({ operation: input.operation, ...(input.account === undefined ? {} : { account: input.account }), target: input.target })
      if (armed !== undefined) {
        armed = undefined
        const error = new Error("UNAVAILABLE: the synthetic provider failed after applying the effect")
        error.name = "SyntheticUncertainError"
        throw error
      }
    },
  }
  function invoke(call: unknown): unknown {
    const plainCall = call as Attempt
    attempts.push(clone(plainCall))
    const previous = context.account
    context.account = plainCall.account
    try {
      return BASE.spec.mcp.call(call, context)
    } finally {
      context.account = previous
    }
  }
  const entries: ToolEntry[] = []
  for (const alias of ["work", "personal", "third"]) {
    const server = accountName(manifest.plugin.name, alias)
    for (const tool of BASE.spec.mcp.tools) {
      entries.push({
        id: `${server}_${tool.name}`,
        async execute(input, _call) {
          const call = { server, account: alias, tool: tool.name, arguments: input === undefined ? {} : clone(input as Record<string, unknown>) }
          try {
            const output = invoke(call)
            return { output, content: [{ type: "text", text: JSON.stringify(output) }] }
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            const code = typeof error === "object" && error !== null && typeof (error as { code?: unknown }).code === "string" ? String((error as { code?: unknown }).code) : "UNAVAILABLE"
            return { isError: true, content: [{ type: "text", text: message }], output: { error: { code, message } } }
          }
        },
      })
    }
  }
  const read: ToolRead = createToolRead({ plugin: manifest.plugin.name, tools: { list: async () => entries } })
  return {
    state,
    initial,
    attempts,
    effects,
    invoke,
    read,
    armUncertain(tool: string) {
      armed = tool
    },
    reset() {
      for (const key of Object.keys(state)) delete state[key]
      Object.assign(state, clone(initial))
      attempts.length = 0
      effects.length = 0
      armed = undefined
    },
  }
}

function fixtureRuntime(adapter = makeAdapter(), overrides: Partial<HandlerRuntime> = {}): HandlerRuntime {
  return runtimeFor(
    { accounts: { work: {}, personal: {} } },
    {
      provider: createProvider({ plugin: manifest.plugin.name, package: packageName, read: adapter.read }),
      clock: () => Date.parse("2026-11-25T09:00:00.000Z"),
      ...overrides,
    },
  )
}

function failureCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined
  const record = error as { code?: unknown; data?: { code?: unknown }; refusal?: { code?: unknown } }
  if (typeof record.code === "string") return record.code
  if (typeof record.data?.code === "string") return record.data.code
  if (typeof record.refusal?.code === "string") return record.refusal.code
  return undefined
}

async function rejectionCode(action: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await action()
    return undefined
  } catch (error) {
    return failureCode(error)
  }
}

test("the factory is called once with one argument and the fixture is frozen, trusted and exact", async (t) => {
  const pinned = createFixture()
  assert.equal(isTrustedSyntheticFixture(pinned), true)
  assert.equal(pinned.plugin, "linear")
  assert.equal(frozen(pinned), true)

  let calls = 0
  let arity = 0
  let supplied: FixtureSpecLike | undefined
  const captured = createFixture((function (this: unknown, ...suppliedArguments: unknown[]) {
    calls += 1
    arity = suppliedArguments.length
    const spec = suppliedArguments[0] as FixtureSpecLike
    supplied = spec
    return syntheticProviderFixture(spec as never)
  }) as never)
  assert.equal(calls, 1)
  assert.equal(arity, 1)
  assert.equal(isTrustedSyntheticFixture(captured), true)
  assert.deepEqual(captured, pinned)
  assert.equal(frozen(captured), true)
  assert.ok(supplied !== undefined)
  assert.deepEqual(supplied.options, {})
  assert.deepEqual(supplied.mcpStatus, {
    [WORK_SERVER]: { status: "connected" },
    [PERSONAL_SERVER]: { status: "connected" },
  })

  const scratch = mkdtempSync(join(tmpdir(), "linear-fixture-observe-"))
  t.after(() => rmSync(scratch, { recursive: true, force: true }))
  const source = fileURLToPath(new URL("../../node_modules/@we-the-rebel-alliance/plugin-contract/dist", import.meta.url))
  const copy = join(scratch, "dist")
  cpSync(source, copy, { recursive: true })
  const chunks = readdirSync(join(copy, "chunks"))
    .filter((name) => name.endsWith(".js"))
    .map((name) => join(copy, "chunks", name))
    .filter((file) => readFileSync(file, "utf8").includes("function serializeSyntheticFixture("))
  assert.equal(chunks.length, 1)
  appendFileSync(chunks[0] as string, "\nexport { serializeSyntheticFixture as observeRealFixture }\n")
  const foreign = await import(pathToFileURL(join(copy, "conformance.js")).href)
  const observeChunk = await import(pathToFileURL(chunks[0] as string).href)
  assert.notEqual(foreign.syntheticProviderFixture, syntheticProviderFixture)

  let originalSpec: FixtureSpecLike | undefined
  const probeFixture = createFixture(((spec: FixtureSpecLike) => {
    originalSpec = spec
    return foreign.syntheticProviderFixture(spec)
  }) as never)
  assert.equal(foreign.isTrustedSyntheticFixture(probeFixture), true)
  assert.equal(isTrustedSyntheticFixture(probeFixture), false)
  assert.equal(frozen(probeFixture), true)
  assert.deepEqual(probeFixture, pinned)
  assert.ok(originalSpec !== undefined)
  const observed = observeChunk.observeRealFixture(probeFixture) as {
    readonly serialized: Record<string, unknown>
    readonly adapters: Record<string, unknown>
  }
  assert.equal(observed.serialized["plugin"], "linear")
  assert.equal(observed.serialized["hasFetch"], true)
  assert.equal(observed.serialized["hasAnswerAsk"], true)
  assert.equal(observed.serialized["hasMcp"], true)
  assert.equal(observed.serialized["hasMcpCall"], true)
  assert.deepEqual(observed.serialized["mcpTools"], originalSpec.mcp.tools)
  assert.equal(observed.adapters["fetch"], originalSpec.fetch)
  assert.equal(observed.adapters["answerAsk"], originalSpec.answerAsk)
  assert.equal(observed.adapters["mcpCall"], originalSpec.mcp.call)

  const state = clone(originalSpec.state) as Record<string, unknown>
  const effects: ObservedEffect[] = []
  const exerciseContext = {
    state,
    account: "work",
    credentials: { work: WORK_CREDENTIAL, personal: PERSONAL_CREDENTIAL },
    recordEffect(input: SyntheticEffectInput) {
      effects.push({ operation: input.operation, target: input.target })
    },
  } as unknown as SyntheticProviderContext
  const refusedAsk = await (observed.adapters["answerAsk"] as (ask: unknown) => unknown)({
    action: "linear.unknown_probe",
    resources: ["unknown:*"],
    probe: "refusal",
  })
  assert.equal(refusedAsk, "deny")
  assert.equal(atPath(state, ["accounts", "work"]).present, true)
  assert.equal(isDeepStrictEqual(state, originalSpec.state), true)
  await assert.rejects(async () => {
    await (observed.adapters["mcpCall"] as (call: unknown, context: SyntheticProviderContext) => unknown)(
      { server: "unrelated-synthetic-server", account: "work", tool: "unknown_probe", arguments: {} },
      exerciseContext,
    )
  })
  assert.equal(effects.length, 0)
  assert.equal(isDeepStrictEqual(state, originalSpec.state), true)
  const refusedFetch = (await (observed.adapters["fetch"] as (request: unknown, context: SyntheticProviderContext) => Promise<{ status?: number }> | { status?: number })(
    { url: "https://synthetic.invalid/unknown_probe", method: "POST", headers: {}, body: "{}", json: {}, account: "work" },
    exerciseContext,
  )) as { status?: number }
  assert.equal(typeof refusedFetch.status, "number")
  assert.ok((refusedFetch.status ?? 0) >= 400 && (refusedFetch.status ?? 600) <= 599)
  assert.equal(effects.length, 0)
  assert.equal(isDeepStrictEqual(state, originalSpec.state), true)
})

test("factory compatibility rejects public mutations, altered descriptors and hidden substitutions", async () => {
  const pinned = createFixture()
  const scratch = mkdtempSync(join(tmpdir(), "linear-fixture-controls-"))
  try {
    const source = fileURLToPath(new URL("../../node_modules/@we-the-rebel-alliance/plugin-contract/dist", import.meta.url))
    const copy = join(scratch, "dist")
    cpSync(source, copy, { recursive: true })
    const chunks = readdirSync(join(copy, "chunks"))
      .filter((name) => name.endsWith(".js"))
      .map((name) => join(copy, "chunks", name))
      .filter((file) => readFileSync(file, "utf8").includes("function serializeSyntheticFixture("))
    appendFileSync(chunks[0] as string, "\nexport { serializeSyntheticFixture as observeRealFixture }\n")
    const foreign = await import(pathToFileURL(join(copy, "conformance.js")).href)
    const observeChunk = await import(pathToFileURL(chunks[0] as string).href)

    const publicMutations: readonly ((spec: FixtureSpecLike) => FixtureSpecLike)[] = [
      (spec) => ({ ...spec, plugin: "wrong-fixture-name" }),
      (spec) => ({ ...spec, state: { ...spec.state, unexpected: true } }),
      (spec) => ({ ...spec, inputs: { ...spec.inputs, extra_method: {} } }),
      (spec) => ({ ...spec, uncertain: { method: "unexpected_method" } }),
      (spec) => ({
        ...spec,
        accounts: [...spec.accounts, { alias: "unrelated", profile: {} }],
      }),
      (spec) => ({
        ...spec,
        expectedEffects: {
          ...spec.expectedEffects,
          extra_method: { operation: "unrelated", account: "work", target: "wrong", state: { path: ["wrong"], after: 1 } },
        },
      }),
    ]
    for (const mutate of publicMutations) {
      assert.throws(() =>
        createFixture(((spec: FixtureSpecLike) => foreign.syntheticProviderFixture(mutate(spec))) as never),
      )
    }

    const returnedMutations: readonly ((value: Record<string, unknown>) => void)[] = [
      (value) => {
        value["accounts"] = null
      },
      (value) => {
        value["extra"] = null
      },
      (value) => {
        value["options"] = { unrelated: true }
      },
      (value) => {
        value["mcpStatus"] = { unrelated: true }
      },
      (value) => {
        value["kind"] = "replacement"
      },
      (value) => {
        value["state"] = { ...(value["state"] as Record<string, unknown>) }
      },
      (value) => {
        value["inputs"] = { ...(value["inputs"] as Record<string, unknown>), extra: undefined }
      },
    ]
    for (const mutate of returnedMutations) {
      assert.throws(() =>
        createFixture(((spec: FixtureSpecLike) => {
          const value = { ...(foreign.syntheticProviderFixture(spec) as unknown as Record<string, unknown>) }
          mutate(value)
          return Object.freeze(value) as never
        }) as never),
      )
    }
    let getters = 0
    assert.throws(() =>
      createFixture(((spec: FixtureSpecLike) => {
        const value = { ...(foreign.syntheticProviderFixture(spec) as unknown as Record<string, unknown>) }
        Object.defineProperty(value, "plugin", {
          enumerable: true,
          configurable: false,
          get() {
            getters += 1
            return "linear"
          },
        })
        return Object.freeze(value) as never
      }) as never),
    )
    assert.equal(getters, 0)

    const substitutions: readonly {
      readonly name: string
      readonly mutate: (spec: FixtureSpecLike) => FixtureSpecLike
      readonly check: (observed: { serialized: Record<string, unknown>; adapters: Record<string, unknown> }, original: FixtureSpecLike) => void
    }[] = [
      {
        name: "answerAsk",
        mutate: (spec) => ({ ...spec, answerAsk: () => "approve" }),
        check: (observed, original) => assert.notEqual(observed.adapters["answerAsk"], original.answerAsk),
      },
      {
        name: "fetch",
        mutate: (spec) => ({ ...spec, fetch: () => ({ status: 200, body: {} }) }),
        check: (observed, original) => assert.notEqual(observed.adapters["fetch"], original.fetch),
      },
      {
        name: "mcp.call",
        mutate: (spec) => ({ ...spec, mcp: { ...spec.mcp, call: () => null } }),
        check: (observed, original) => assert.notEqual(observed.adapters["mcpCall"], original.mcp.call),
      },
      {
        name: "mcp.tools",
        mutate: (spec) => ({ ...spec, mcp: { ...spec.mcp, tools: [] } }),
        check: (observed, original) => assert.equal(isDeepStrictEqual(observed.serialized["mcpTools"], original.mcp.tools), false),
      },
    ]
    for (const substitution of substitutions) {
      let original: FixtureSpecLike | undefined
      const fixture = createFixture(((spec: FixtureSpecLike) => {
        original = spec
        return foreign.syntheticProviderFixture(substitution.mutate(spec))
      }) as never)
      assert.ok(original !== undefined, substitution.name)
      const observed = observeChunk.observeRealFixture(fixture) as { serialized: Record<string, unknown>; adapters: Record<string, unknown> }
      substitution.check(observed, original)
      assert.equal(isDeepStrictEqual(fixture, pinned), true)
      assert.equal(isTrustedSyntheticFixture(fixture), false)
    }

    const copyFixture = createFixture(((spec: FixtureSpecLike) => {
      const value = { ...(foreign.syntheticProviderFixture(spec) as unknown as Record<string, unknown>) }
      return Object.freeze(value) as never
    }) as never)
    assert.deepEqual(copyFixture, pinned)
    assert.equal(isTrustedSyntheticFixture(copyFixture), false)
    assert.equal(frozen(copyFixture), true)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
})

test("the fixture declares all fourteen actions, 153 MCP tools by category, exact inputs and local account expectations", () => {
  const spec = BASE.spec
  const manifestMethods = manifest.methods
  const mcpNames = Object.keys(manifestMethods)
    .filter((method) => method.startsWith("mcp:"))
    .map((method) => method.slice("mcp:".length))
  assert.equal(mcpNames.length, 153)
  assert.deepEqual(
    spec.mcp.tools.map((tool) => tool.name),
    mcpNames,
  )
  const classes: Record<string, number> = {}
  for (const method of mcpNames) {
    const entry = manifestMethods[`mcp:${method}`]
    const category = entry?.class ?? "read"
    classes[category] = (classes[category] ?? 0) + 1
  }
  assert.deepEqual(classes, { read: 49, write: 59, delete: 26, admin: 12, send: 6, share: 1 })
  assert.equal(spec.mcp.tools.filter((tool) => tool.mutating === true).length, 104)
  assert.equal(spec.mcp.tools.filter((tool) => tool.mutating === false).length, 49)
  for (const tool of spec.mcp.tools) {
    const category = manifestMethods[`mcp:${tool.name}`]?.class ?? "read"
    assert.equal(tool.mutating, category !== "read", tool.name)
    if (tool.mutating === true) {
      assert.deepEqual(tool.arguments, { syntheticMutation: tool.name }, tool.name)
      const expected = spec.expectedEffects[`mcp:${tool.name}`]
      assert.ok(expected !== undefined, tool.name)
      assert.equal(expected.operation, `mcp.${category}.${tool.name}`)
      assert.equal(expected.account, "work")
      assert.equal(expected.target, tool.name)
      assert.deepEqual(expected.state, {
        path: ["mcpMutations", tool.name],
        after: { tool: tool.name, category, applied: 1 },
      })
    }
  }

  const actionCommits = manifest.actions.map((action) => action.commit)
  assert.equal(actionCommits.length, 14)
  for (const commit of actionCommits) assert.ok(spec.expectedEffects[commit] !== undefined, commit)
  assert.equal(spec.expectedEffects["accounts_add"], undefined)
  assert.equal(spec.expectedEffects["accounts_remove"], undefined)
  assert.deepEqual(spec.expectedEffects["revoke"], {
    operation: "local.revoke",
    account: "work",
    target: WORK_SERVER,
    state: { path: ["connections", WORK_SERVER, "revoked"], before: false, after: true },
  })

  const actionPlans = manifest.actions.map((action) => action.preview)
  for (const plan of actionPlans) assert.ok(spec.inputs[plan] !== undefined, plan)
  for (const method of [
    "status",
    "accounts_list",
    "accounts_add",
    "accounts_remove",
    "probe",
    "events_list",
    "issues",
    "notifications_read",
    "projects_read",
    "cycles_read",
    "documents_read",
    "initiatives_read",
  ]) {
    assert.ok(spec.inputs[method] !== undefined, method)
  }
  assert.deepEqual(spec.inputs["accounts_add"], { alias: "third", label: "Third" })
  assert.deepEqual(spec.inputs["accounts_remove"], { alias: "third" })
  assert.equal(spec.inputs["events_list"]?.["since"], "2026-11-01T00:00:00.000Z")
  assert.equal(spec.inputs["events_list"]?.["limit"], 2)
  assert.equal(spec.uncertain?.method, "commit_issue_update")

  assert.equal(spec.accounts.length, 2)
  assert.deepEqual(
    spec.accounts.map((account) => account["alias"]),
    ["work", "personal"],
  )
  assert.ok(spec.accounts.every((account) => isDeepStrictEqual(account["profile"], {}) && typeof account["credential"] === "string"))
  assert.equal(frozen(BASE.fixture), true)

  const local = spec.localAccountChanges as {
    readonly staticRegistrations: readonly { alias: string; server: string; registration: Record<string, unknown> }[]
    readonly add: { alias: string; server: string; record: Record<string, unknown>; registration: Record<string, unknown> }
    readonly remove: { alias: string; server: string }
    readonly accountsList: {
      readonly aliasField: string
      readonly serverField: string
      readonly path: readonly string[]
      readonly expected: Record<string, Record<string, unknown>>
    }
  }
  assert.deepEqual(
    local.staticRegistrations.map((entry) => [entry.alias, entry.server]),
    [
      ["work", WORK_SERVER],
      ["personal", PERSONAL_SERVER],
    ],
  )
  assert.equal(local.add.alias, "third")
  assert.equal(local.add.server, DYNAMIC_SERVER)
  assert.deepEqual(local.add.record, { alias: "third", label: "Third" })
  assert.equal(local.remove.alias, "third")
  assert.equal(local.remove.server, DYNAMIC_SERVER)
  assert.equal(local.accountsList.aliasField, "account")
  assert.equal(local.accountsList.serverField, "workspace")
  assert.deepEqual(local.accountsList.path, ["accounts"])
  for (const entry of [...local.staticRegistrations, local.add]) {
    assert.deepEqual(entry.registration, { type: "remote", url: "https://mcp.linear.app/mcp", oauth: { scope: "read write" } })
  }
  const staticAccounts = local.accountsList.expected["static"]?.["accounts"] as Record<string, unknown>[]
  const addedAccounts = local.accountsList.expected["added"]?.["accounts"] as Record<string, unknown>[]
  assert.deepEqual(staticAccounts.map((entry) => [entry["account"], entry["workspace"]]), [
    ["work", WORK_SERVER],
    ["personal", PERSONAL_SERVER],
  ])
  assert.deepEqual(addedAccounts.map((entry) => [entry["account"], entry["workspace"]]), [
    ["work", WORK_SERVER],
    ["personal", PERSONAL_SERVER],
    ["third", DYNAMIC_SERVER],
  ])
  assert.deepEqual(local.accountsList.expected["removed"], local.accountsList.expected["static"])
  assert.deepEqual(local.accountsList.expected["addLoss"], local.accountsList.expected["static"])
  assert.deepEqual(local.accountsList.expected["removeLoss"], local.accountsList.expected["added"])
})

test("answerAsk decides each declared ask freshly and refuses unknown actions, aliases, resources and probes", () => {
  const ask = BASE.spec.answerAsk
  assert.equal(ask({ action: "linear.commit_comment", resources: ["work:PostComment"], probe: "refusal" }), "deny")
  assert.equal(ask({ action: "linear.commit_comment", resources: ["work:PostComment"], probe: "approval" }), "approve")
  assert.equal(ask({ action: "linear.commit_comment", resources: ["work:PostComment"], probe: "refusal" }), "deny")
  assert.equal(ask({ action: "linear.plan_comment", resources: ["work:GetCurrentUser"], probe: "normal" }), "approve")
  assert.equal(ask({ action: "linear.accounts_add", resources: ["default:accounts.add"], probe: "approval" }), "approve")
  assert.equal(ask({ action: "linear-work_PostComment", resources: ["*"], probe: "approval" }), "approve")
  assert.equal(ask({ action: "linear-personal_PostComment", resources: ["*"], probe: "refusal" }), "deny")
  assert.equal(ask({ action: "linear.unknown_probe", resources: ["work:PostComment"], probe: "approval" }), "deny")
  assert.equal(ask({ action: "other.commit_comment", resources: ["work:PostComment"], probe: "approval" }), "deny")
  assert.equal(ask({ action: "linear-work_UnknownTool", resources: ["*"], probe: "approval" }), "deny")
  assert.equal(ask({ action: "linear.commit_comment", resources: ["unknown:PostComment"], probe: "approval" }), "deny")
  assert.equal(ask({ action: "linear.commit_comment", resources: ["work:PostComment"], probe: "always" }), "deny")
  assert.equal(ask({ action: "linear.commit_comment", resources: [], probe: "approval" }), "deny")
  assert.equal(ask({ action: "linear.commit_comment", probe: "approval" }), "deny")
})

test("adapter calls reject wrong servers, aliases, tools and payloads with zero effects and unchanged state", () => {
  const adapter = makeAdapter()
  const before = clone(adapter.state)
  const refusals: readonly unknown[] = [
    { server: "unrelated", account: "work", tool: "GetCurrentUser", arguments: { select: { id: true, name: true, displayName: true, email: true, url: true, organization: true, teams: true } } },
    { server: WORK_SERVER, account: "personal", tool: "GetCurrentUser", arguments: { select: {} } },
    { server: WORK_SERVER, account: "unknown", tool: "GetCurrentUser", arguments: {} },
    { server: WORK_SERVER, account: "work", tool: "UnknownTool", arguments: {} },
    {
      server: WORK_SERVER,
      account: "work",
      tool: "GetCurrentUser",
      arguments: { select: { id: true, name: true, displayName: true, email: true, url: true, organization: true, teams: true }, extra: null },
    },
    { server: PERSONAL_SERVER, account: "personal", tool: "ListIssues", arguments: { view: { type: "All" }, filter: {}, orderBy: "updatedAt", orderDirection: "DESC", archiveMode: "all", limit: 50, select: { id: true } } },
    { server: WORK_SERVER, account: "work", tool: "ListIssues", arguments: { view: { type: "All" }, filter: { assignee: { $is: "current" }, extra: true }, orderBy: "updatedAt", orderDirection: "DESC", archiveMode: "all", limit: 50, select: { id: true } } },
    { server: WORK_SERVER, account: "work", tool: "PostComment", arguments: { body: "x", target: { type: "Issue", id: "00000000-0000-4000-8000-000000000999" } } },
    { server: WORK_SERVER, account: "work", tool: "PostComment", arguments: { body: "x", target: { type: "Issue", id: "00000000-0000-4000-8000-000000000101" }, extra: null } },
    { server: WORK_SERVER, account: "work", tool: "UpdateIssue", arguments: { issue: { id: "00000000-0000-4000-8000-000000000101" }, sharedWith: [], labels: [] } },
    { server: WORK_SERVER, account: "work", tool: "CreateIssue", arguments: { title: "x", team: { key: "ENG" }, unknown: null } },
    { server: WORK_SERVER, account: "work", tool: "ListProjects", arguments: { orderBy: "updatedAt", orderDirection: "DESC", archiveMode: "active", select: { name: true }, limit: 50, extra: true } },
  ]
  for (const call of refusals) {
    assert.throws(() => adapter.invoke(call))
    assert.equal(adapter.effects.length, 0)
    assert.equal(isDeepStrictEqual(adapter.state, before), true)
  }
  assert.equal(adapter.attempts.length, refusals.length, "every refused attempt was recorded before validation")
  assert.deepEqual(adapter.attempts[5], refusals[5])
  const attemptWithExtra = adapter.attempts[4]
  assert.ok(attemptWithExtra !== undefined)
  assert.equal((attemptWithExtra.arguments as Record<string, unknown>)["extra"], null, "attempt records preserve null values")
  assert.deepEqual(adapter.attempts.map((attempt) => attempt.tool), [
    "GetCurrentUser",
    "GetCurrentUser",
    "GetCurrentUser",
    "UnknownTool",
    "GetCurrentUser",
    "ListIssues",
    "ListIssues",
    "PostComment",
    "PostComment",
    "UpdateIssue",
    "CreateIssue",
    "ListProjects",
  ])
})

test("reads and probes serve both isolated accounts, keep state read-only and preserve filters", async () => {
  const adapter = makeAdapter()
  const runtime = fixtureRuntime(adapter)
  const before = clone(adapter.state)
  const workProbe = (await run(runtime, "probe", { source: "linear" }, "work")) as Record<string, unknown>
  const personalProbe = (await run(runtime, "probe", { source: "linear" }, "personal")) as Record<string, unknown>
  assert.equal((workProbe["owner"] as Record<string, unknown>)["id"], "linear:U-ACME-ADA")
  assert.equal((personalProbe["owner"] as Record<string, unknown>)["id"], "linear:U-HOME-ADA")
  assert.notDeepEqual(workProbe["owner"], personalProbe["owner"])
  const workIssues = (await run(runtime, "issues", { source: "linear" }, "work")) as { data: { items: { id: string }[] } }
  const personalIssues = (await run(runtime, "issues", { source: "linear" }, "personal")) as { data: { items: { id: string }[] } }
  assert.deepEqual(workIssues.data.items.map((item) => item.id), ["ENG-102", "ENG-101", "ENG-103"])
  assert.deepEqual(personalIssues.data.items.map((item) => item.id), ["STUDIO-1"])
  const notifications = (await run(runtime, "notifications_read", { source: "notifications" }, "personal")) as { data: { items: { id: string }[] } }
  assert.deepEqual(notifications.data.items.map((item) => item.id), ["n-studio-1"])
  assert.equal(adapter.effects.length, 0)
  assert.deepEqual(adapter.state, before)

  adapter.attempts.length = 0
  const filtered = (await run(runtime, "events_list", { source: "linear", since: "2026-11-25T00:00:00.000Z" }, "work")) as { events: { external_id: string }[] }
  assert.deepEqual(filtered.events.map((event) => event.external_id), ["ENG-102@2026-11-25T08:30:00.000Z"])
  const empty = (await run(runtime, "events_list", { source: "linear", since: "2026-11-27T00:00:00.000Z" }, "work")) as { events: unknown[] }
  assert.deepEqual(empty.events, [])
  const listAttempt = adapter.attempts.find((attempt) => attempt.tool === "ListIssues")
  assert.ok(listAttempt !== undefined)
  assert.equal(((listAttempt.arguments["filter"] as Record<string, unknown>)["updatedAt"] as Record<string, unknown>)["$after"], "2026-11-24")
  assert.equal(await rejectionCode(() => run(runtime, "events_list", { source: "other" }, "work")), "SOURCE_UNKNOWN")
  assert.equal(await rejectionCode(() => run(runtime, "issues", { source: "other" }, "work")), "SOURCE_UNKNOWN")
  assert.equal(adapter.effects.length, 0)
})

test("cursors page distinct rows, survive restarts, preserve since, bind owners and accept newly added rows", async () => {
  const baseState = clone(BASE.spec.state)
  const first = makeAdapter()
  const runtime1 = fixtureRuntime(first)
  const page1 = (await run(runtime1, "events_list", { since: "2026-11-01T00:00:00.000Z", limit: 2 }, "work")) as { events: { external_id: string }[]; cursor: string }
  assert.equal(page1.events.length, 2)
  assert.equal(typeof page1.cursor, "string")
  assert.ok(page1.cursor.length > 0)
  const second = makeAdapter()
  const runtime2 = fixtureRuntime(second)
  const page2 = (await run(runtime2, "events_list", { cursor: page1.cursor, limit: 2 }, "work")) as { events: { external_id: string }[]; cursor: string }
  assert.equal(page2.events.length, 2)
  assert.equal(new Set([...page1.events, ...page2.events].map((event) => event.external_id)).size, 4)
  assert.equal(page2.cursor, page1.cursor.length > 0 ? page2.cursor : "")
  const third = makeAdapter()
  const runtime3 = fixtureRuntime(third)
  const page3 = (await run(runtime3, "events_list", { cursor: page2.cursor, limit: 2 }, "work")) as { events: { external_id: string }[]; cursor: string }
  assert.equal(page3.events.length, 1)
  assert.equal(new Set([...page1.events, ...page2.events, ...page3.events].map((event) => event.external_id)).size, 5)
  const fourth = makeAdapter()
  const runtime4 = fixtureRuntime(fourth)
  const empty = (await run(runtime4, "events_list", { cursor: page3.cursor, limit: 2 }, "work")) as { events: unknown[]; cursor: string }
  assert.deepEqual(empty.events, [])

  const withNew = clone(baseState)
  const work = (withNew["accounts"] as Record<string, Record<string, unknown>>)["work"] as Record<string, unknown>
  const issues = work["issues"] as Record<string, unknown>[]
  issues.push({
    id: "00000000-0000-4000-8000-000000000105",
    identifier: "ENG-105",
    team: { id: "00000000-0000-4000-8000-0000000000e1", key: "ENG", name: "Engineering" },
    title: "New after final cursor",
    description: "Added between restarts.",
    url: "https://linear.app/acme/issue/ENG-105/new-after-final-cursor",
    updatedAt: "2026-11-26T09:00:00.000Z",
    status: "Todo",
    statusType: "unstarted",
    priority: "Medium",
    labels: [],
    assignee: { id: WORK_USER_ID, name: "Ada Lane" },
    creator: { id: WORK_USER_ID, name: "Ada Lane" },
  })
  const afterRestart = makeAdapter({ state: withNew })
  const runtime5 = fixtureRuntime(afterRestart)
  const freshRows = (await run(runtime5, "events_list", { cursor: empty.cursor, limit: 2 }, "work")) as { events: { external_id: string }[] }
  assert.deepEqual(freshRows.events.map((event) => event.external_id), ["ENG-105@2026-11-26T09:00:00.000Z"])

  const personal = makeAdapter()
  const runtimePersonal = fixtureRuntime(personal)
  assert.equal(
    await rejectionCode(() => run(runtimePersonal, "events_list", { cursor: page1.cursor }, "personal")),
    "CURSOR_INVALID",
  )

  const swapped = clone(baseState)
  const swappedWork = (swapped["accounts"] as Record<string, Record<string, unknown>>)["work"] as Record<string, unknown>
  const swappedUser = swappedWork["user"] as Record<string, unknown>
  swappedUser["id"] = "U-ACME-OTHER"
  const ownerSwapped = makeAdapter({ state: swapped })
  const runtimeSwapped = fixtureRuntime(ownerSwapped)
  assert.equal(
    await rejectionCode(() => run(runtimeSwapped, "events_list", { cursor: page1.cursor }, "work")),
    "CURSOR_INVALID",
  )

  const sinceAdapter = makeAdapter()
  const runtimeSince = fixtureRuntime(sinceAdapter)
  const sincePage = (await run(runtimeSince, "events_list", { since: "2026-11-25T00:00:00.000Z", limit: 1 }, "work")) as { events: { external_id: string }[]; cursor: string }
  assert.deepEqual(sincePage.events.map((event) => event.external_id), ["ENG-102@2026-11-25T08:30:00.000Z"])
  const sinceRestart = makeAdapter()
  const runtimeSinceRestart = fixtureRuntime(sinceRestart)
  const sinceNext = (await run(runtimeSinceRestart, "events_list", { cursor: sincePage.cursor, limit: 1 }, "work")) as { events: unknown[] }
  assert.deepEqual(sinceNext.events, [], "a cursor keeps the original since floor")
})

test("ordered boundary attempts cover refused calls before success and after applied writes", () => {
  const adapter = makeAdapter()
  const before = clone(adapter.state)
  const refusedBefore = {
    server: "unrelated",
    account: "work",
    tool: "CreateIssue",
    arguments: { syntheticMutation: "CreateIssue", extra: null },
  }
  assert.throws(() => adapter.invoke(refusedBefore))
  assert.equal(adapter.effects.length, 0)
  assert.equal(isDeepStrictEqual(adapter.state, before), true)

  const success = {
    server: WORK_SERVER,
    account: "work",
    tool: "CreateIssue",
    arguments: { title: "A new issue", team: { key: "ENG" } },
  }
  adapter.invoke(success)
  assert.equal(adapter.effects.length, 1)
  assert.deepEqual(adapter.effects[0], { operation: "CreateIssue", account: "work", target: "ENG-110" })
  const afterWrite = clone(adapter.state)

  const refusedAfter = {
    server: WORK_SERVER,
    account: "work",
    tool: "CreateIssue",
    arguments: { title: "A new issue", team: { key: "ENG" }, extra: null },
  }
  assert.throws(() => adapter.invoke(refusedAfter))
  assert.equal(adapter.effects.length, 1)
  assert.equal(isDeepStrictEqual(adapter.state, afterWrite), true)
  assert.deepEqual(adapter.attempts, [refusedBefore, success, refusedAfter])
  const refusedAttempt = adapter.attempts[0]
  assert.ok(refusedAttempt !== undefined)
  assert.equal((refusedAttempt.arguments as Record<string, unknown>)["extra"], null)
})

test("all 104 mutating raw MCP tools apply exactly one declared transition and validate arguments", () => {
  const adapter = makeAdapter()
  let count = 0
  for (const tool of BASE.spec.mcp.tools) {
    if (tool.mutating !== true) continue
    count += 1
    adapter.reset()
    const before = clone(adapter.state)
    const call = { server: WORK_SERVER, account: "work", tool: tool.name, arguments: clone(tool.arguments ?? {}) }
    const output = adapter.invoke(call) as Record<string, unknown>
    const expected = BASE.spec.expectedEffects[`mcp:${tool.name}`]
    assert.ok(expected !== undefined)
    assert.equal(adapter.effects.length, 1, tool.name)
    assert.deepEqual(adapter.effects[0], {
      operation: expected.operation,
      account: expected.account,
      target: expected.target,
    })
    const problem = transitionProblem(before, adapter.state, expected)
    assert.equal(problem, undefined, `${tool.name}: ${problem}`)
    assert.deepEqual(output, { ok: true, tool: tool.name, applied: 1 })
    assert.equal(adapter.attempts.length, 1)
    assert.deepEqual(adapter.attempts[0], call)

    adapter.reset()
    const stateBefore = clone(adapter.state)
    assert.throws(() => adapter.invoke({ ...call, arguments: { ...call.arguments, extra: null } }), tool.name)
    assert.throws(() => adapter.invoke({ ...call, server: PERSONAL_SERVER }), tool.name)
    assert.throws(() => adapter.invoke({ ...call, account: "personal" }), tool.name)
    assert.equal(adapter.effects.length, 0, tool.name)
    assert.equal(isDeepStrictEqual(adapter.state, stateBefore), true, tool.name)
  }
  assert.equal(count, 104)
})

test("all thirteen typed actions preview and commit through the registered door with ordered attempts and replay", async () => {
  const adapter = makeAdapter()
  const runtime = fixtureRuntime(adapter)
  const door = await registeredRuntime(runtime)
  const expectedTools: Record<string, readonly string[]> = {
    commit_comment: ["GetCurrentUser", "RetrieveEntities", "PostComment"],
    commit_issue_create: ["GetCurrentUser", "CreateIssue"],
    commit_issue_update: ["GetCurrentUser", "RetrieveEntities", "UpdateIssue"],
    commit_status_update: ["GetCurrentUser", "RetrieveEntities", "CreateProjectUpdate"],
    commit_document_save: ["GetCurrentUser", "CreateDocument"],
    commit_notification_mark: ["GetCurrentUser", "UpdateInboxNotification"],
    commit_issue_share: ["GetCurrentUser", "RetrieveEntities", "UpdateIssue"],
    commit_project_create: ["GetCurrentUser", "RetrieveEntities", "CreateProject"],
    commit_project_update: ["GetCurrentUser", "RetrieveEntities", "UpdateProject"],
    commit_milestone_create: ["GetCurrentUser", "RetrieveEntities", "CreateProjectMilestone"],
    commit_label_create: ["GetCurrentUser", "RetrieveEntities", "CreateIssueLabel"],
    commit_reminder_set: ["GetCurrentUser", "RetrieveEntities", "SetReminder"],
    commit_issue_delete: ["GetCurrentUser", "RetrieveEntities", "DeleteIssue"],
  }
  try {
    for (const action of manifest.actions) {
      if (action.id === "linear.revoke") continue
      adapter.reset()
      const beforePlan = clone(adapter.state)
      const planned = await door.call(action.preview, { ...BASE.spec.inputs[action.preview], account: "work" })
      assert.equal(typeof planned["planId"], "string", action.preview)
      assert.deepEqual(adapter.attempts.map((attempt) => attempt.tool), ["GetCurrentUser"], action.preview)
      assert.equal(adapter.effects.length, 0, action.preview)
      assert.deepEqual(adapter.state, beforePlan, action.preview)
      const planId = String(planned["planId"])

      adapter.attempts.length = 0
      const beforeCommit = clone(adapter.state)
      const committed = await door.call(action.commit, { planId })
      assert.equal(typeof committed["output"], "object", action.commit)
      const expected = BASE.spec.expectedEffects[action.commit]
      assert.ok(expected !== undefined, action.commit)
      assert.deepEqual(adapter.attempts.map((attempt) => attempt.tool), expectedTools[action.commit], action.commit)
      assert.equal(adapter.effects.length, 1, action.commit)
      assert.deepEqual(adapter.effects[0], { operation: expected.operation, account: expected.account, target: expected.target }, action.commit)
      const problem = transitionProblem(beforeCommit, adapter.state, expected)
      assert.equal(problem, undefined, `${action.commit}: ${problem}`)
      const afterCommit = clone(adapter.state)
      const attemptsAfterCommit = adapter.attempts.length

      const repeated = await door.call(action.commit, { planId })
      assert.deepEqual(repeated, committed, action.commit)
      assert.equal(adapter.attempts.length, attemptsAfterCommit, action.commit)
      assert.equal(adapter.effects.length, 1, action.commit)
      assert.deepEqual(adapter.state, afterCommit, action.commit)
    }
  } finally {
    await door.dispose()
  }
})

test("fresh permission decisions refuse before dispatch, approve once and never replay an uncertain write", async () => {
  const declinedAdapter = makeAdapter()
  const declinedDoor = await registeredRuntime(fixtureRuntime(declinedAdapter), { declineCommits: true })
  try {
    const planned = (await declinedDoor.call("plan_comment", { account: "work", issue: "ENG-101", body: "Declined comment." })) as { planId: string }
    const beforeState = clone(declinedAdapter.state)
    declinedAdapter.attempts.length = 0
    declinedDoor.asked.length = 0
    assert.equal(await rejectionCode(() => declinedDoor.call("commit_comment", { planId: planned.planId })), "PERMISSION_DENIED")
    assert.equal(declinedAdapter.attempts.length, 0, "a refused commit dispatches no provider work")
    assert.equal(declinedAdapter.effects.length, 0)
    assert.deepEqual(declinedAdapter.state, beforeState)
    assert.equal(declinedDoor.asked.length, 1)
    const refusalAsk = declinedDoor.asked[0] as { action?: string; resources?: readonly string[]; metadata?: Record<string, unknown> }
    assert.equal(refusalAsk.action, "linear.commit_comment")
    assert.ok(Array.isArray(refusalAsk.resources) && refusalAsk.resources.length > 0)
    assert.ok((refusalAsk.resources ?? []).every((resource) => typeof resource === "string" && resource.startsWith("work:")))
  } finally {
    await declinedDoor.dispose()
  }

  const approvedAdapter = makeAdapter()
  const approvedDoor = await registeredRuntime(fixtureRuntime(approvedAdapter))
  try {
    const planned = (await approvedDoor.call("plan_comment", { account: "work", issue: "ENG-101", body: "Approved comment." })) as { planId: string }
    approvedAdapter.attempts.length = 0
    approvedAdapter.effects.length = 0
    approvedDoor.asked.length = 0
    const committed = await approvedDoor.call("commit_comment", { planId: planned.planId })
    assert.equal((committed["output"] as Record<string, unknown>)["issue"], "ENG-101")
    assert.deepEqual(approvedAdapter.attempts.map((attempt) => attempt.tool), ["GetCurrentUser", "RetrieveEntities", "PostComment"])
    assert.equal(approvedAdapter.effects.length, 1)
    assert.equal(approvedDoor.asked.length, 1, "approval asks freshly before dispatch")
    assert.equal((approvedDoor.asked[0] as { action?: string }).action, "linear.commit_comment")
    const attemptsAfter = approvedAdapter.attempts.length
    approvedDoor.asked.length = 0
    const repeated = await approvedDoor.call("commit_comment", { planId: planned.planId })
    assert.deepEqual(repeated, committed)
    assert.equal(approvedAdapter.attempts.length, attemptsAfter, "replay dispatches no provider work")
    assert.equal(approvedAdapter.effects.length, 1)
    assert.equal(approvedDoor.asked.length, 1, "replay asks freshly before returning the stored result")
  } finally {
    await approvedDoor.dispose()
  }

  const uncertainAdapter = makeAdapter()
  const uncertainDoor = await registeredRuntime(fixtureRuntime(uncertainAdapter))
  try {
    const planned = (await uncertainDoor.call("plan_issue_update", { ...BASE.spec.inputs["plan_issue_update"], account: "work" })) as { planId: string }
    uncertainAdapter.attempts.length = 0
    uncertainAdapter.effects.length = 0
    uncertainAdapter.armUncertain("UpdateIssue")
    const beforeCommit = clone(uncertainAdapter.state)
    const code = await rejectionCode(() => uncertainDoor.call("commit_issue_update", { planId: planned.planId }))
    assert.equal(code, "UNAVAILABLE")
    assert.deepEqual(uncertainAdapter.attempts.map((attempt) => attempt.tool), ["GetCurrentUser", "RetrieveEntities", "UpdateIssue"])
    assert.equal(uncertainAdapter.effects.length, 1)
    const expected = BASE.spec.expectedEffects["commit_issue_update"]
    assert.ok(expected !== undefined)
    assert.equal(transitionProblem(beforeCommit, uncertainAdapter.state, expected), undefined)
    const afterUncertain = clone(uncertainAdapter.state)
    const attemptsAfterUncertain = uncertainAdapter.attempts.length
    assert.equal(await rejectionCode(() => uncertainDoor.call("commit_issue_update", { planId: planned.planId })), "PLAN_USED")
    assert.equal(uncertainAdapter.attempts.length, attemptsAfterUncertain)
    assert.equal(uncertainAdapter.effects.length, 1)
    assert.deepEqual(uncertainAdapter.state, afterUncertain)
  } finally {
    await uncertainDoor.dispose()
  }
})

test("revoke is a local write isolated to one alias and records no provider effect", async () => {
  const adapter = makeAdapter()
  const servers = new Map<string, { status: string }>([
    [WORK_SERVER, { status: "connected" }],
    [PERSONAL_SERVER, { status: "connected" }],
  ])
  const activeConnections = new Map<string, { integrationID: string; account: string }>([
    [WORK_SERVER, { integrationID: WORK_SERVER, account: "work" }],
    [PERSONAL_SERVER, { integrationID: PERSONAL_SERVER, account: "personal" }],
  ])
  const statusCalls: { integrationID: string; status: string }[] = []
  const mcpContext = {
    mcp: { list: async () => ({ data: [...servers.entries()].map(([name, entry]) => ({ name, integrationID: name, status: entry })) }) },
    integration: {
      connection: {
        active: async (integrationID: string) => activeConnections.get(integrationID),
        status: async (input: { integrationID: string; connection: unknown; status: { status: string } }) => {
          const entry = servers.get(input.integrationID)
          if (entry !== undefined) entry.status = input.status.status
          statusCalls.push({ integrationID: input.integrationID, status: input.status.status })
        },
      },
    },
  }
  const runtime = fixtureRuntime(adapter, {
    revokeAccount: async (alias, signal) => {
      if (signal.aborted) throw new Error("aborted")
      return await revokeMcpAccount(mcpContext as never, accountName(manifest.plugin.name, alias))
    },
  })
  const door = await registeredRuntime(runtime)
  try {
    const preview = await door.call("plan_revoke", { account: "work" })
    const planId = String(preview["planId"])
    adapter.attempts.length = 0
    const beforeState = clone(adapter.state)
    const committed = await door.call("revoke", { planId })
    assert.deepEqual(committed["output"], { account: "work", revoked: true })
    assert.equal(servers.get(WORK_SERVER)?.status, "needs_auth")
    assert.equal(servers.get(PERSONAL_SERVER)?.status, "connected")
    assert.deepEqual(statusCalls, [{ integrationID: WORK_SERVER, status: "needs_auth" }])
    assert.equal(adapter.attempts.length, 0)
    assert.equal(adapter.effects.length, 0)
    assert.deepEqual(adapter.state, beforeState)
    const repeated = await door.call("revoke", { planId })
    assert.deepEqual(repeated, committed)
    assert.equal(statusCalls.length, 1)
  } finally {
    await door.dispose()
  }
})

test("dynamic account add, list and remove persist exact records, registrations and siblings with zero provider writes", async () => {
  const adapter = makeAdapter()
  const runtime = fixtureRuntime(adapter)
  const data = new Map<string, unknown>()
  const storage: AccountStorage = {
    async get(key) {
      return data.get(key)
    },
    async set(key, value) {
      data.set(key, value)
    },
  }
  const servers = new Map<string, Record<string, unknown>>()
  const removed: string[] = []
  const context: DynamicLinearAccountsContext = {
    storage,
    integration: {
      transform: async () => {
        throw new Error("the mcp mechanism must not touch integrations")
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
      reload: async () => undefined,
    },
  }
  const accounts = await createLinearAccounts(context, manifest, { accounts: { work: {}, personal: {} } })
  assert.deepEqual(accounts.aliases(), ["work", "personal"])
  assert.deepEqual([...accounts.serverToAlias().entries()], [
    [WORK_SERVER, "work"],
    [PERSONAL_SERVER, "personal"],
  ])
  const registration = {
    type: "remote",
    url: "https://mcp.linear.app/mcp",
    oauth: { scope: "read write" },
  }
  assert.deepEqual(servers.get(WORK_SERVER), registration)
  assert.deepEqual(servers.get(PERSONAL_SERVER), registration)
  const runtimeWithAccounts: HandlerRuntime = {
    ...runtime,
    get accounts() {
      return accounts.profiles()
    },
    accountName: (alias) => accountName(manifest.plugin.name, alias),
    servers: async (): Promise<readonly PluginServer[]> => [...servers.keys()].map((name) => ({ name, status: { status: "connected" } })),
    addAccount: (input) => accounts.manager.add(input),
    removeAccount: (input) => accounts.manager.remove(input),
    onAccountsChanged: async () => undefined,
  }
  const handlers = handlersFor(runtimeWithAccounts)
  const local = BASE.spec.localAccountChanges as { readonly accountsList: { readonly input: Record<string, unknown>; readonly expected: Record<string, unknown> } }
  adapter.reset()
  const beforeList = await handlers["accounts_list"]?.run(local.accountsList.input, callFor("work"))
  assert.deepEqual(beforeList, local.accountsList.expected["static"])
  assert.deepEqual(
    adapter.attempts.map((attempt) => `${attempt.account}:${attempt.tool}`),
    ["work:GetCurrentUser", "personal:GetCurrentUser"],
  )
  adapter.attempts.length = 0
  const beforeAddState = clone(adapter.state)
  const added = (await handlers["accounts_add"]?.run({ alias: "third", label: "Third" }, callFor("work"))) as Record<string, unknown>
  assert.equal(added["alias"], "third")
  assert.equal(added["name"], DYNAMIC_SERVER)
  assert.equal(added["label"], "Third")
  assert.deepEqual(added["problems"], [])
  assert.match(String(added["addedAt"]), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/)
  assert.equal(adapter.attempts.length, 0, "adding a local account calls no provider")
  assert.equal(adapter.effects.length, 0)
  assert.deepEqual(adapter.state, beforeAddState)
  const stored = data.get(DYNAMIC_ACCOUNTS_STORAGE_KEY) as Record<string, unknown>[]
  assert.equal(stored.length, 1)
  assert.deepEqual(stored[0], { alias: "third", label: "Third", addedAt: added["addedAt"] })
  assert.deepEqual(servers.get(DYNAMIC_SERVER), registration)
  assert.deepEqual(servers.get(WORK_SERVER), registration)
  assert.deepEqual(servers.get(PERSONAL_SERVER), registration)
  assert.deepEqual(accounts.aliases(), ["work", "personal", "third"])

  const addedList = await handlers["accounts_list"]?.run(local.accountsList.input, callFor("work"))
  assert.deepEqual(addedList, local.accountsList.expected["added"])
  assert.deepEqual(
    adapter.attempts.map((attempt) => `${attempt.account}:${attempt.tool}`),
    ["work:GetCurrentUser", "personal:GetCurrentUser", "third:GetCurrentUser"],
  )
  adapter.attempts.length = 0

  const reopenedServers = new Map<string, Record<string, unknown>>()
  const reopenedContext: DynamicLinearAccountsContext = {
    ...context,
    mcp: {
      transform: async (callback) => {
        callback({
          set: (name: string, config: Record<string, unknown>) => void reopenedServers.set(name, config),
          remove: (name: string) => {
            reopenedServers.delete(name)
          },
        })
        return { dispose: async () => undefined }
      },
      reload: async () => undefined,
    },
  }
  const reopened = await createLinearAccounts(reopenedContext, manifest, { accounts: { work: {}, personal: {} } })
  assert.deepEqual(reopened.aliases(), ["work", "personal", "third"])
  assert.deepEqual([...reopenedServers.keys()].sort(), [WORK_SERVER, PERSONAL_SERVER, DYNAMIC_SERVER].sort())
  assert.deepEqual(reopenedServers.get(DYNAMIC_SERVER), registration)

  assert.equal(
    await rejectionCode(() =>
      (async () => {
        await handlers["accounts_add"]?.run({ alias: "fourth", profile: { oauth: { redirectUri: "https://bad.example/connected" } } }, callFor("work"))
      })(),
    ),
    "INPUT_INVALID",
  )
  assert.equal(data.get(DYNAMIC_ACCOUNTS_STORAGE_KEY), stored, "a refused profile writes no storage")
  const beforeRemoveState = clone(adapter.state)
  adapter.attempts.length = 0
  const removedResult = (await handlers["accounts_remove"]?.run({ alias: "third" }, callFor("work"))) as Record<string, unknown>
  assert.deepEqual(removedResult, { alias: "third", name: DYNAMIC_SERVER, removed: true, problems: [] })
  assert.equal(adapter.attempts.length, 0)
  assert.equal(adapter.effects.length, 0)
  assert.deepEqual(adapter.state, beforeRemoveState)
  assert.deepEqual(data.get(DYNAMIC_ACCOUNTS_STORAGE_KEY), [])
  assert.equal(servers.has(DYNAMIC_SERVER), false)
  assert.equal(servers.has(WORK_SERVER), true)
  assert.equal(servers.has(PERSONAL_SERVER), true)
  assert.ok(removed.includes(DYNAMIC_SERVER))
  const removedList = await handlers["accounts_list"]?.run(local.accountsList.input, callFor("work"))
  assert.deepEqual(removedList, local.accountsList.expected["removed"])
})

test("deliberate wrong-answer controls fail on wrong account, wrong target, wrong effect and wrong state", () => {
  const adapter = makeAdapter()
  adapter.reset()
  const expected = BASE.spec.expectedEffects["commit_comment"]
  assert.ok(expected !== undefined)
  const before = clone(adapter.state)
  const call = {
    server: WORK_SERVER,
    account: "work",
    tool: "PostComment",
    arguments: { body: "Picking this up on Monday.", target: { type: "Issue", id: "00000000-0000-4000-8000-000000000101" } },
  }
  adapter.invoke(call)
  const acceptedEffect = adapter.effects[0]
  assert.ok(acceptedEffect !== undefined)
  assert.equal(acceptedEffect.operation, expected.operation)
  assert.equal(adapter.attempts[0]?.account, "work")
  const rightTransition = transitionProblem(before, adapter.state, expected)
  assert.equal(rightTransition, undefined)
  assert.notEqual(
    transitionProblem(before, adapter.state, {
      ...expected,
      state: {
        ...expected.state,
        after: { ...(expected.state["after"] as Record<string, unknown>), body: "A different comment." },
      },
    }),
    undefined,
  )
  assert.notEqual(acceptedEffect.account, "personal")
  assert.equal(acceptedEffect.target, "ENG-101")
  assert.equal(adapter.effects.length, 1)
  const wrongAccount = makeAdapter()
  assert.throws(() =>
    wrongAccount.invoke({
      ...call,
      account: "personal",
      server: PERSONAL_SERVER,
    }),
  )
  assert.equal(wrongAccount.effects.length, 0)
  assert.equal(isDeepStrictEqual(wrongAccount.state, before), true)
  const wrongTool = makeAdapter()
  assert.throws(() => wrongTool.invoke({ ...call, tool: "CreateIssue" }))
  assert.equal(wrongTool.effects.length, 0)
  assert.equal(isDeepStrictEqual(wrongTool.state, before), true)
})
