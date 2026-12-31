/**
 * A synthetic host-owned door for register/action tests: it signs real action grants with an ephemeral test key,
 * injects the verifier wiring into `register`, forwards grant envelopes without stripping them, and simulates a
 * declining person when asked. No real credential, provider or host is used.
 */
import { generateKeyPairSync, randomUUID } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { AgentLike, PermissionRule } from "@we-the-rebel-alliance/plugin-contract/access"
import type { ActHost } from "@we-the-rebel-alliance/plugin-contract/act"
import { signGrant } from "@we-the-rebel-alliance/plugin-contract/grant"
import { manifestHash } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { register, type RegisterContext } from "@we-the-rebel-alliance/plugin-contract/register"
import { handlersFor, type HandlerRuntime } from "../../src/handlers/index.ts"
import { manifest, packageName, version } from "../../src/manifest.ts"

const NOW_SECONDS = 1_800_000_000
const KID = "host_synthetic_1"

export interface RegisteredDoorOptions {
  readonly access?: "all" | "ask-changes" | "read-only"
  /** Simulate a person declining every non-read ask when no verified grant is present. */
  readonly declineCommits?: boolean
  /** Wire the synthetic host verifier; false proves the register fails closed absent authority. */
  readonly wireGrant?: boolean
  /** Reuse an existing host directory so a second door can restart over the same plan store. */
  readonly directory?: string
}

export interface RegisteredDoor {
  readonly call: (
    method: string,
    input: Readonly<Record<string, unknown>>,
    options?: { readonly sessionID?: string; readonly grant?: string; readonly consumer?: string },
  ) => Promise<Record<string, unknown>>
  /** The same door behind the contract's `act`, which checks each answer against the action's declared output. */
  readonly host: ActHost
  readonly grantFor: (actionId: string, commitMethod: string, planId: string, account?: string, consumer?: string) => { readonly token: string; readonly jti: string }
  readonly asked: { readonly action: string; readonly metadata?: { readonly required?: unknown; readonly input?: unknown }; readonly save?: unknown }[]
  /** Events emitted by the registered plugin on its RPC bus, in order. */
  readonly emitted: { readonly event: string; readonly data: Readonly<Record<string, unknown>> }[]
  dispose(): Promise<void>
}

export async function registeredRuntime(runtime: HandlerRuntime, options: RegisteredDoorOptions = {}): Promise<RegisteredDoor> {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString()
  let serial = 0
  const grantFor = (actionId: string, commitMethod: string, planId: string, account = "work", consumer = "consumer:test") => {
    const jti = `host_grant_${++serial}_${randomUUID()}`
    const token = signGrant({
      key: privateKey,
      kid: KID,
      audience: packageName,
      consumer,
      capability: `${manifest.plugin.name}.${commitMethod}`,
      account,
      act: actionId,
      manifest: manifestHash(manifest),
      input: { planId },
      iat: NOW_SECONDS - 5,
      exp: NOW_SECONDS + 55,
      jti,
      cfm: true,
    })
    return { token, jti }
  }
  let rpc: Record<string, (input: unknown, ctx: unknown) => Promise<unknown>> = {}
  const permissions: PermissionRule[] = []
  const agents: AgentLike[] = [{ id: "build", permissions }]
  const asked: { readonly action: string; readonly metadata?: { readonly required?: unknown; readonly input?: unknown }; readonly save?: unknown }[] = []
  const emitted: { readonly event: string; readonly data: Readonly<Record<string, unknown>> }[] = []
  const context: RegisterContext = {
    options: { access: options.access ?? "all", accounts: { work: {}, personal: {} } },
    agent: {
      list: async () => ({ data: agents }),
      get: async () => ({ data: { permissions: agents[0]?.permissions ?? [] } }),
      transform: async (cb) => {
        cb({ list: () => agents, update: (_id, fn) => fn({ permissions }) })
        return { dispose: async () => undefined }
      },
    },
    session: { get: async () => ({ agent: "build", permissions: agents[0]?.permissions ?? [] }) },
    permission: {
      assert: async (input) => {
        asked.push(input)
        if (options.declineCommits && (input.action.startsWith(`${manifest.plugin.name}.commit_`) || input.action === `${manifest.plugin.name}.revoke`)) {
          throw new Error("the person declined the ask")
        }
      },
      hook: async () => ({ dispose: async () => undefined }),
    },
    tool: {
      transform: async (cb) => {
        cb({ namespace: () => undefined, add: () => undefined, list: () => [], get: () => undefined, update: () => undefined, remove: () => undefined })
        return { dispose: async () => undefined }
      },
    },
    rpc: {
      register: async (_def, registered) => {
        rpc = registered as unknown as typeof rpc
        return {
          events: {
            emit: async (event, data) => {
              emitted.push({ event, data: data as Readonly<Record<string, unknown>> })
            },
          },
          dispose: async () => undefined,
        }
      },
    },
  }
  const directory = options.directory ?? mkdtempSync(join(tmpdir(), "linear-door-"))
  const ownsDirectory = options.directory === undefined
  const execution = { path: join(directory, "execution.sqlite") }
  const wiring =
    options.wireGrant === false
      ? { telemetry: { version }, execution }
      : {
          telemetry: { version },
          execution,
          grant: {
            keys: { keys: { [KID]: publicPem } },
            audience: packageName,
            now: () => NOW_SECONDS,
          },
        }
  const registration = await register(context, manifest, handlersFor(runtime), wiring)
  const call = async (
    method: string,
    input: Readonly<Record<string, unknown>>,
    callOptions: { readonly sessionID?: string; readonly grant?: string; readonly consumer?: string } = {},
  ): Promise<Record<string, unknown>> => {
    const entry = rpc[method]
    if (entry === undefined) throw new Error(`register has no ${method}`)
    const raw = {
      sessionID: callOptions.sessionID ?? "ses_test",
      input,
      ...(callOptions.grant === undefined ? {} : { grant: callOptions.grant }),
      ...(callOptions.consumer === undefined ? {} : { consumer: callOptions.consumer }),
    }
    const result = await entry(raw, {
      signal: new AbortController().signal,
      error: (_t: string, msg: string, data: unknown) => Object.assign(new Error(msg), { data }),
    })
    if (result instanceof Error) throw result
    return result as Record<string, unknown>
  }
  let sessions = 0
  const host: ActHost = {
    openSession: async () => ({ sessionID: `ses_act_${sessions++}`, close: async () => undefined }),
    status: async () => ({ accounts: [{ alias: "work" }, { alias: "personal" }] }),
    call: async (request: Record<string, unknown>) => {
      const method = String(request["method"] ?? "")
      const input = (request["input"] ?? {}) as Readonly<Record<string, unknown>>
      const grant = typeof request["grant"] === "string" ? request["grant"] : undefined
      const consumer = typeof request["consumer"] === "string" ? request["consumer"] : undefined
      const sessionID = typeof request["sessionID"] === "string" ? request["sessionID"] : undefined
      return call(method, input, {
        ...(grant === undefined ? {} : { grant }),
        ...(consumer === undefined ? {} : { consumer }),
        ...(sessionID === undefined ? {} : { sessionID }),
      })
    },
  }
  return {
    call,
    host,
    grantFor,
    asked,
    emitted,
    dispose: async () => {
      await registration.dispose()
      if (ownsDirectory) rmSync(directory, { recursive: true, force: true })
    },
  }
}

