/**
 * `projects_read` and `cycles_read`: one account's active projects and cycles as the contract's `table` output in a
 * snapshot envelope. A collector reads them through `linear.projects` and `linear.cycles`; an agent may read the same
 * tables directly.
 *
 * Each is a sample, newest update or newest start first, capped at fifty rows. A progress cell is Linear's fraction
 * scaled to whole percent, so a table shows 62 rather than 0.62.
 */
import type { MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { refuseSnapshotSource } from "./shared.ts"
import { SNAPSHOT_INPUT, snapshotEnvelope, TABLE_OUTPUT } from "./snapshot.ts"
import type { HandlerRuntime } from "./index.ts"

/** Each source's own name, as this snapshot declares it in its `input`. */
export const PROJECTS_SOURCE = "projects"
export const CYCLES_SOURCE = "cycles"

/** `projects_read`: up to fifty active projects as a table, most recently updated first. */
export function projectsHandler(runtime: HandlerRuntime): MethodHandler {
  return {
    description:
      "Read one account's active Linear projects as a table, most recently updated first: name, status, progress as a whole " +
      "percent, lead, target date, update time and URL, up to fifty rows. A sample, not a count; use Linear's list_projects " +
      "for filters and totals. It answers the `table` snapshot a collector binds to.",
    input: SNAPSHOT_INPUT,
    output: snapshotEnvelope(TABLE_OUTPUT),
    async run(input, call) {
      const source = input["source"]
      if (source !== undefined && (typeof source !== "string" || source !== PROJECTS_SOURCE)) refuseSnapshotSource(runtime.plugin, PROJECTS_SOURCE, String(source))
      return runtime.provider.projects({ account: call.account, now: runtime.clock(), call })
    },
  }
}

/** `cycles_read`: up to fifty active cycles as a table, the latest start first. */
export function cyclesHandler(runtime: HandlerRuntime): MethodHandler {
  return {
    description:
      "Read one account's active Linear cycles as a table, the latest start first: name, number, team, start and end time, " +
      "and progress as a whole percent, up to fifty rows. A sample, not a count; use Linear's list_cycles to name a current " +
      "cycle. It answers the `table` snapshot a collector binds to.",
    input: SNAPSHOT_INPUT,
    output: snapshotEnvelope(TABLE_OUTPUT),
    async run(input, call) {
      const source = input["source"]
      if (source !== undefined && (typeof source !== "string" || source !== CYCLES_SOURCE)) refuseSnapshotSource(runtime.plugin, CYCLES_SOURCE, String(source))
      return runtime.provider.cycles({ account: call.account, now: runtime.clock(), call })
    },
  }
}
