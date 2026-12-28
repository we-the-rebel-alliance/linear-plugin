/**
 * `plan_revoke` and `revoke`: per-alias revocation of a Linear MCP connection without affecting other aliases.
 */
import { TRUST } from "@we-the-rebel-alliance/plugin-contract/events"
import { COMMIT_INPUT, refusal, RegisterError, type MethodCall, type MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { EMPTY } from "./shared.ts"
import { createOwnerStore, type OwnerStore } from "../owners.ts"
import type { HandlerRuntime } from "./index.ts"

const REVOKE_RESULT = {
  type: "object",
  properties: {
    account: { type: "string", minLength: 1 },
    revoked: { type: "boolean" },
  },
  required: ["account", "revoked"],
  additionalProperties: false,
} as const

const REVOKE_OUTPUT = {
  type: "object",
  properties: {
    output: REVOKE_RESULT,
    trust: { type: "string", enum: [TRUST] },
  },
  required: ["output", "trust"],
  additionalProperties: false,
} as const

const PLAN_REVOKE_OUTPUT = {
  type: "object",
  properties: {
    method: { type: "string", enum: ["revoke"] },
    output: REVOKE_RESULT,
    changes: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 500 } },
    cost: { type: "string" },
    trust: { type: "string", enum: [TRUST] },
  },
  required: ["method", "output", "changes", "cost", "trust"],
  additionalProperties: false,
} as const

/** Preview revoking one Linear account alias. */
export function planRevokeHandler(): MethodHandler {
  return {
    description:
      "Preview Revoke a Linear sign-in: no input; returns a planId that revoke commits. Writes nothing. Linear only (not Jira/GitHub/Notion).",
    input: EMPTY,
    output: PLAN_REVOKE_OUTPUT,
    async run(_input, call: MethodCall) {
      return {
        method: "revoke",
        output: { account: call.account, revoked: false },
        changes: [`Revoke the Linear sign-in state for account "${call.account}" only, if an active connection is present.`],
        cost: "Revoking local sign-in state is free.",
        trust: TRUST,
      }
    },
  }
}

/** Commit revoking one Linear account alias without affecting other aliases. */
export function revokeHandler(runtime: HandlerRuntime, owners: OwnerStore = runtime.owners ?? createOwnerStore({ stateDir: runtime.stateDir })): MethodHandler {
  return {
    description:
      "Commit Revoke a Linear sign-in using only the planId from plan_revoke; runs the stored plan once, returns revoked: true only when an active connection was cleared, and writes nothing else. Linear only (not Jira/GitHub/Notion).",
    input: COMMIT_INPUT,
    output: REVOKE_OUTPUT,
    async run(_input, call: MethodCall) {
      const plan = typeof call.plan === "object" && call.plan !== null && !Array.isArray(call.plan) ? (call.plan as Record<string, unknown>) : {}
      const output = typeof plan["output"] === "object" && plan["output"] !== null && !Array.isArray(plan["output"]) ? (plan["output"] as Record<string, unknown>) : {}
      if (plan["method"] !== "revoke" || output["account"] !== call.account) {
        throw new RegisterError(refusal("PLAN_INVALID", "the stored plan is not the preview plan_revoke answered", "Plan the revoke again, then commit the new planId."))
      }
      const revoked = runtime.revokeAccount === undefined ? false : (await runtime.revokeAccount(call.account, call.signal)) === true
      if (revoked) owners.delete(call.account)
      return { output: { account: call.account, revoked }, trust: TRUST }
    },
  }
}
