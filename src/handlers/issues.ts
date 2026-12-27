/**
 * `issues`: the assigned-issues snapshot, as the contract's `list` output in a snapshot envelope. A collector reads it
 * through the source `linear.issues`; an agent may read it as a quick table. It is a sample, never a count.
 */
import type { MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { SOURCE } from "../provider/client.ts"
import { refuseSource } from "./shared.ts"
import { ISSUE_LIST_OUTPUT, snapshotEnvelope } from "./snapshot.ts"
import type { HandlerRuntime } from "./index.ts"

/** `issues`: up to fifty assigned issues as a list, most recently updated first, in every state. */
export function issuesHandler(runtime: HandlerRuntime): MethodHandler {
  return {
    description:
      "Read up to fifty issues assigned to one Linear account, most recently updated first, in every state, as the `x-linear/issues` snapshot; sets `truncated` and a notice when more exist. Inputs: optional account and source (linear). Use ListIssues for totals or filters; not Jira/GitHub/Notion.",
    input: {
      type: "object",
      properties: { source: { type: "string", description: "The source to read; only linear." } },
      additionalProperties: false,
    },
    output: snapshotEnvelope(ISSUE_LIST_OUTPUT),
    async run(input, call) {
      const source = input["source"]
      if (source !== undefined && (typeof source !== "string" || source !== SOURCE)) refuseSource(runtime.plugin, String(source))
      return runtime.provider.issues({ account: call.account, now: runtime.clock(), call })
    },
  }
}
