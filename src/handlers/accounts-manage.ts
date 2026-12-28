/**
 * `accounts_add` and `accounts_remove`: runtime management of dynamic Linear accounts through the contract's
 * `createDynamicAccountsManager`, without editing `opencode.json` or restarting the plugin.
 */
import {
  ACCOUNTS_ADD_SCHEMA,
  ACCOUNTS_REMOVE_SCHEMA,
  type DynamicAccountAddInput,
  type DynamicAccountErrorCode,
  type DynamicAccountRemoveInput,
} from "@we-the-rebel-alliance/plugin-contract/accounts"
import { SourceError, type ErrorCode } from "@we-the-rebel-alliance/plugin-contract/events"
import type { JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"
import type { MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { parseOAuthOptions } from "../oauth.ts"
import { createOwnerStore, type OwnerStore } from "../owners.ts"
import type { HandlerRuntime } from "./index.ts"

const ACCOUNTS_ADD_OUTPUT: JsonSchema = {
  type: "object",
  properties: {
    alias: { type: "string", minLength: 1 },
    name: { type: "string", minLength: 1 },
    addedAt: { type: "string", minLength: 1 },
    label: { type: "string", minLength: 1, maxLength: 160 },
    ownerId: { type: "string", minLength: 1, maxLength: 320 },
    problems: { type: "array", items: { type: "string" } },
  },
  required: ["alias", "name", "addedAt", "problems"],
  additionalProperties: false,
}

const ACCOUNTS_REMOVE_OUTPUT: JsonSchema = {
  type: "object",
  properties: {
    alias: { type: "string", minLength: 1 },
    name: { type: "string", minLength: 1 },
    removed: { type: "boolean", enum: [true] },
    problems: { type: "array", items: { type: "string" } },
  },
  required: ["alias", "name", "removed", "problems"],
  additionalProperties: false,
}

function errorCodeFor(code: DynamicAccountErrorCode): ErrorCode {
  if (code === "ACCOUNT_UNKNOWN") return "ACCOUNT_UNKNOWN"
  if (code === "UNSUPPORTED") return "UNAVAILABLE"
  return "INPUT_INVALID"
}

/** Add a dynamic Linear account alias at runtime and reload its MCP server registration. */
export function accountsAddHandler(runtime: HandlerRuntime): MethodHandler {
  return {
    description:
      "Add a dynamic Linear account alias at runtime without restarting the plugin. Inputs: optional alias, profile, label and ownerId. Persists to storage, registers the alias MCP server and leaves existing accounts untouched. Linear only (not Jira/GitHub/Notion).",
    input: ACCOUNTS_ADD_SCHEMA,
    output: ACCOUNTS_ADD_OUTPUT,
    async run(input) {
      if (runtime.addAccount === undefined) {
        throw new SourceError({
          code: "UNAVAILABLE",
          what: "dynamic account management is not enabled in this runtime",
          next: "Configure accounts in opencode.json, or start the plugin with storage support.",
        })
      }
      const rawInput = (input ?? {}) as DynamicAccountAddInput
      if (
        typeof rawInput.profile === "object" &&
        rawInput.profile !== null &&
        !Array.isArray(rawInput.profile) &&
        Object.hasOwn(rawInput.profile, "oauth")
      ) {
        try {
          parseOAuthOptions({ oauth: rawInput.profile["oauth"] }, undefined, {})
        } catch (error) {
          const message = error instanceof Error ? error.message.replace(/^OPTIONS_INVALID:\s*/u, "").replace(/\.\s*Next step:.*$/u, "") : String(error)
          throw new SourceError({
            code: "INPUT_INVALID",
            what: message,
            next: "Fix or remove profile.oauth before adding the account.",
          })
        }
      }
      const result = await runtime.addAccount(rawInput)
      if (!result.ok) {
        throw new SourceError({
          code: errorCodeFor(result.code),
          what: result.what,
          next: result.next,
        })
      }
      await runtime.onAccountsChanged?.()
      return result.value
    },
  }
}

/** Remove one dynamic Linear account alias at runtime without disturbing sibling accounts. */
export function accountsRemoveHandler(runtime: HandlerRuntime, owners: OwnerStore = runtime.owners ?? createOwnerStore({ stateDir: runtime.stateDir })): MethodHandler {
  return {
    description:
      "Remove one dynamic Linear account alias at runtime without disturbing sibling accounts. Input: alias. Static accounts from opencode.json cannot be removed here. Credentials stay owned by OpenCode. Linear only (not Jira/GitHub/Notion).",
    input: ACCOUNTS_REMOVE_SCHEMA,
    output: ACCOUNTS_REMOVE_OUTPUT,
    async run(input) {
      if (runtime.removeAccount === undefined) {
        throw new SourceError({
          code: "UNAVAILABLE",
          what: "dynamic account management is not enabled in this runtime",
          next: "Configure accounts in opencode.json, or start the plugin with storage support.",
        })
      }
      const result = await runtime.removeAccount(input as unknown as DynamicAccountRemoveInput)
      if (!result.ok) {
        throw new SourceError({
          code: errorCodeFor(result.code),
          what: result.what,
          next: result.next,
        })
      }
      owners.delete(result.value.alias)
      await runtime.onAccountsChanged?.()
      return result.value
    },
  }
}
