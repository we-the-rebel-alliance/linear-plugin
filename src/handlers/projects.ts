/**
 * `projects_read`, `cycles_read`, `documents_read` and `initiatives_read`: one account's active projects, cycles,
 * documents and initiatives as the contract's `table` output in a snapshot envelope. A collector reads them through
 * `linear.projects`, `linear.cycles`, `linear.documents` and `linear.initiatives`; an agent may read the same tables
 * directly.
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
export const DOCUMENTS_SOURCE = "documents"
export const INITIATIVES_SOURCE = "initiatives"

/** `projects_read`: up to fifty active projects as a table, most recently updated first. */
export function projectsHandler(runtime: HandlerRuntime): MethodHandler {
  return {
    description:
      "Read one Linear account's active projects as a `table` snapshot, newest update first, up to 500 rows or 64 KB with status, progress %, lead, target, updated, URL; sets `truncated` and `notice`. Inputs: optional account, source (projects). Use ListProjects for filters/totals; not Jira/GitHub/Notion.",
    input: SNAPSHOT_INPUT,
    output: snapshotEnvelope(TABLE_OUTPUT),
    async run(input, call) {
      const source = input["source"]
      if (source !== undefined && (typeof source !== "string" || source !== PROJECTS_SOURCE)) refuseSnapshotSource(runtime.plugin, PROJECTS_SOURCE, String(source))
      return runtime.provider.projects({ account: call.account, now: runtime.clock(), call })
    },
  }
}

/** `documents_read`: up to fifty active documents as a table, newest update first. */
export function documentsHandler(runtime: HandlerRuntime): MethodHandler {
  return {
    description:
      "Read one Linear account's active documents as a `table` snapshot, newest update first, up to 500 rows or 64 KB with title, project, owner, updated, URL; sets `truncated` and `notice`. Inputs: optional account, source (documents). Use ListDocuments for filters/totals; not Jira/GitHub/Notion.",
    input: SNAPSHOT_INPUT,
    output: snapshotEnvelope(TABLE_OUTPUT),
    async run(input, call) {
      const source = input["source"]
      if (source !== undefined && (typeof source !== "string" || source !== DOCUMENTS_SOURCE)) refuseSnapshotSource(runtime.plugin, DOCUMENTS_SOURCE, String(source))
      return runtime.provider.documents({ account: call.account, now: runtime.clock(), call })
    },
  }
}

/** `initiatives_read`: up to fifty active initiatives as a table, newest update first. */
export function initiativesHandler(runtime: HandlerRuntime): MethodHandler {
  return {
    description:
      "Read one Linear account's initiatives as a `table` snapshot, newest first, up to 500 rows or 64 KB with name, status, owner, lead team, target and updated; sets `truncated` and `notice`. Inputs: optional account, source (initiatives). Use ListInitiativesInView; not Jira/GitHub/Notion.",
    input: SNAPSHOT_INPUT,
    output: snapshotEnvelope(TABLE_OUTPUT),
    async run(input, call) {
      const source = input["source"]
      if (source !== undefined && (typeof source !== "string" || source !== INITIATIVES_SOURCE)) refuseSnapshotSource(runtime.plugin, INITIATIVES_SOURCE, String(source))
      return runtime.provider.initiatives({ account: call.account, now: runtime.clock(), call })
    },
  }
}

/** `cycles_read`: up to fifty active cycles (sprints) as a table, the latest start first. */
export function cyclesHandler(runtime: HandlerRuntime): MethodHandler {
  return {
    description:
      "Read one Linear account's active cycles (sprints) as a `table` snapshot, latest start first, capped at 500 rows or 64 KB with number, team, start, end and progress %; sets `truncated` and `notice`. Inputs: optional account, source (cycles). Use ListCycles for current cycle; not Jira/GitHub/Notion.",
    input: SNAPSHOT_INPUT,
    output: snapshotEnvelope(TABLE_OUTPUT),
    async run(input, call) {
      const source = input["source"]
      if (source !== undefined && (typeof source !== "string" || source !== CYCLES_SOURCE)) refuseSnapshotSource(runtime.plugin, CYCLES_SOURCE, String(source))
      return runtime.provider.cycles({ account: call.account, now: runtime.clock(), call })
    },
  }
}
