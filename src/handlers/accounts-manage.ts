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
import { createOwnerStore, type OwnerStore } from "../owners.ts"
import type { HandlerRuntime } from "./index.ts"

const ACCOUNTS_ADD_PROFILE_SCHEMA: JsonSchema = {
  type: "object",
  properties: {},
  additionalProperties: false,
  description: "Optional empty account profile. Account profiles accept no fields; OAuth settings belong in top-level options.oauth.",
}

const ACCOUNTS_ADD_INPUT: JsonSchema = {
  ...ACCOUNTS_ADD_SCHEMA,
  properties: {
    ...((ACCOUNTS_ADD_SCHEMA["properties"] as Readonly<Record<string, JsonSchema>> | undefined) ?? {}),
    profile: ACCOUNTS_ADD_PROFILE_SCHEMA,
  },
  additionalProperties: false,
}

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

function assertClosedProfile(profile: unknown): void {
  if (profile === undefined) return
  if (typeof profile !== "object" || profile === null || Array.isArray(profile)) {
    throw new SourceError({
      code: "INPUT_INVALID",
      what: "profile must be an empty object",
      next: "Omit profile or pass an empty object.",
    })
  }
  const proto = Object.getPrototypeOf(profile)
  if (proto !== Object.prototype && proto !== null) {
    throw new SourceError({
      code: "INPUT_INVALID",
      what: "profile must be a plain empty object",
      next: "Omit profile or pass an empty object.",
    })
  }
  const keys = Object.getOwnPropertyNames(profile)
  if (keys.length === 0) return
  const label = keys.length === 1 ? `profile field "${keys[0]}" is not accepted` : `profile fields ${keys.map((key) => `"${key}"`).join(", ")} are not accepted`
  throw new SourceError({
    code: "INPUT_INVALID",
    what: `${label} for added accounts`,
    next: "Remove profile fields before adding the account. Configure OAuth settings in top-level options.oauth.",
  })
}

/** Add a dynamic Linear account alias at runtime and reload its MCP server registration. */
export function accountsAddHandler(runtime: HandlerRuntime): MethodHandler {
  return {
    description:
      "Add a dynamic Linear account alias at runtime without restarting the plugin. Inputs: optional alias, empty profile, label and ownerId. Persists to storage, registers the alias MCP server and leaves existing accounts untouched. Linear only (not Jira/GitHub/Notion).",
    input: ACCOUNTS_ADD_INPUT,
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
      assertClosedProfile(rawInput.profile)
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
