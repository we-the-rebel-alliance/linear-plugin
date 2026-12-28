/**
 * `status`: what a person and an app read before anything else. It carries no content and no credential.
 *
 * Account state comes from OpenCode's own MCP server list, not from a sign-in watcher: a server that is `connected` is
 * ready, one that needs a sign-in is `needs_sign_in`, and the rest are `error`. A read of status never calls Linear.
 */
import { accountStatuses, createAccountTelemetry, STATUS_SCHEMA, statusAnswer, type AccountSignal } from "@we-the-rebel-alliance/plugin-contract/accounts"
import type { UnguardedAgentsResult } from "@we-the-rebel-alliance/plugin-contract/access"
import type { Bus } from "@we-the-rebel-alliance/plugin-contract/bus"
import type { MethodCall, MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { EMPTY } from "./shared.ts"
import { createOwnerStore, type OwnerStore } from "../owners.ts"
import type { HandlerRuntime, PluginServer } from "./index.ts"

/** The agents whose rules no longer hold the generated ones, as `register` answers it. */
function unguarded(call: MethodCall): Promise<UnguardedAgentsResult> {
  return call.unguardedAgents()
}

/** Emit the plugin's state once, after setup wired the doors. */
export async function announceStatus(bus: Pick<Bus, "emit">, problems: readonly string[]): Promise<void> {
  await bus.emit("status", { state: problems.length > 0 ? "error" : "ready" })
}

/** One alias's state from OpenCode's MCP server list. */
function signalFor(server: PluginServer | undefined): AccountSignal {
  if (server === undefined) return { state: "needs_sign_in", reason: "OpenCode lists no MCP server for this alias." }
  const state = server.status.status
  if (state === "connected") return { state: "ready" }
  if (state === "needs_auth") return { state: "needs_sign_in", reason: "Linear needs a sign-in." }
  if (state === "pending") return { state: "error", reason: "the server is still connecting" }
  if (state === "disabled") return { state: "error", reason: "The Linear server is disabled." }
  return { state: "error", reason: server.status.error ?? "The Linear server failed." }
}

/** `status`: name, version, host, state, one entry per alias, unguarded agents and a next step. */
export function statusHandler(runtime: HandlerRuntime, owners: OwnerStore = runtime.owners ?? createOwnerStore({ stateDir: runtime.stateDir })): MethodHandler {
  const accountEvents = createAccountTelemetry(runtime.manifest, { version: runtime.version })
  return {
    description:
      "Read Linear plugin status: package version, OpenCode host, each account alias's sign-in state and any next step. Takes no input and reads no Linear content. Use to diagnose access, not to read issues; Linear only (not Jira/GitHub/Notion).",
    input: EMPTY,
    output: STATUS_SCHEMA,
    async run(_input, call) {
      const servers = await runtime.servers()
      const byName = new Map(servers.map((server) => [server.name, server]))
      const signals: Record<string, AccountSignal> = {}
      const pendingAliases = new Set<string>()
      for (const account of runtime.accounts) {
        const server = byName.get(runtime.accountName(account.alias))
        if (server?.status.status === "pending") pendingAliases.add(account.alias)
        const signal = signalFor(server)
        if (signal.state === "ready") {
          const owner = owners.get(account.alias)
          signals[account.alias] = owner === undefined ? signal : { ...signal, owner }
        } else {
          // Clear persisted owner only on an explicit sign-out response; keep it when a server is transiently absent or pending.
          if (server?.status.status === "needs_auth") owners.delete(account.alias)
          signals[account.alias] = signal
        }
      }
      const accounts = accountStatuses(runtime.accounts, signals)
      await runtime.onStatuses?.(accounts)
      // Do not emit account events for servers that are still connecting.
      const reportable = accounts.filter((account) => !pendingAliases.has(account.alias))
      accountEvents.record(reportable, {
        traceparent: call.traceparent,
        ...(call.tracestate === undefined ? {} : { tracestate: call.tracestate }),
      })
      for (const account of reportable) if (account.state !== "ready") await call.bus.emit("account", { account: account.alias, state: account.state })
      const problems = [...runtime.problems(), ...accounts.filter((account) => account.state === "error").map((account) => `${account.alias}: ${account.reason ?? "the account failed"}`)]
      const answer = statusAnswer({
        manifest: runtime.manifest,
        version: runtime.version,
        hostVersion: runtime.hostVersion,
        accounts,
        ...(problems.length === 0 ? {} : { problems }),
        unguardedAgents: await unguarded(call),
      })
      if (runtime.problems().length === 0 && pendingAliases.size > 0 && accounts.every((account) => account.state === "ready" || pendingAliases.has(account.alias))) {
        return { ...answer, nextStep: "Ask again in a few seconds." }
      }
      return answer
    },
  }
}
