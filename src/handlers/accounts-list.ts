/**
 * `accounts_list`: every signed-in Linear account alias, in options order, marked untrusted.
 */
import { SourceError, TRUST } from "@we-the-rebel-alliance/plugin-contract/events"
import type { MethodCall, MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { EMPTY } from "./shared.ts"
import { createOwnerStore, type OwnerStore } from "../owners.ts"
import type { HandlerRuntime } from "./index.ts"

const ACCOUNTS_LIST_OUTPUT = {
  type: "object",
  properties: {
    accounts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          account: { type: "string", minLength: 1 },
          userId: { type: "string", minLength: 1 },
          name: { type: "string", minLength: 1 },
          email: { type: "string", minLength: 1 },
          workspace: { type: "string", minLength: 1 },
          active: { type: "boolean" },
        },
        required: ["account", "userId", "active"],
        additionalProperties: false,
      },
    },
    trust: { type: "string", enum: [TRUST] },
  },
  required: ["accounts", "trust"],
  additionalProperties: false,
} as const

/** List connected Linear aliases without failing on signed-out or unavailable ones. */
export function accountsListHandler(runtime: HandlerRuntime, owners: OwnerStore = runtime.owners ?? createOwnerStore({ stateDir: runtime.stateDir })): MethodHandler {
  return {
    description:
      "List signed-in Linear account aliases with user id, name, email, workspace and active state. Takes no input; signed-out aliases are omitted. Linear only (not Jira/GitHub/Notion).",
    input: EMPTY,
    output: ACCOUNTS_LIST_OUTPUT,
    async run(_input, call: MethodCall) {
      const servers = await runtime.servers().catch(() => [])
      const byName = new Map(servers.map((server) => [server.name, server] as const))
      const accounts: Array<Record<string, unknown>> = []
      for (const profile of runtime.accounts) {
        const server = byName.get(runtime.accountName(profile.alias))
        if (server !== undefined && server.status.status !== "connected") continue
        if (runtime.provider.accountInfo === undefined) continue
        try {
          const info = await runtime.provider.accountInfo(profile.alias, call)
          accounts.push({
            account: profile.alias,
            userId: info.userId,
            ...(info.name === undefined ? {} : { name: info.name }),
            ...(info.email === undefined ? {} : { email: info.email }),
            ...(info.workspace === undefined ? {} : { workspace: info.workspace }),
            active: true,
          })
        } catch (error) {
          if (error instanceof SourceError && error.code === "NEEDS_SIGN_IN") owners.delete(profile.alias)
          // A signed-out or unreachable alias is omitted here; `status` reports its state.
        }
      }
      return { accounts, trust: TRUST }
    },
  }
}
