/** `probe`: whose an account is. It reads the account and its workspace, never any content. */
import { parseProbeInput, PROBE_SCHEMA, SourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import type { MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { refuseInput, refuseSource } from "./shared.ts"
import { NOTIFICATIONS_SOURCE } from "./notifications.ts"
import { CYCLES_SOURCE, DOCUMENTS_SOURCE, INITIATIVES_SOURCE, PROJECTS_SOURCE } from "./projects.ts"
import { createOwnerStore, type OwnerStore } from "../owners.ts"
import { SOURCE } from "../provider/client.ts"
import type { HandlerRuntime } from "./index.ts"

/** Every source name this plugin's reads answer, so a probe may be asked about any of them. */
const PROBE_SOURCES: readonly string[] = [SOURCE, NOTIFICATIONS_SOURCE, PROJECTS_SOURCE, CYCLES_SOURCE, DOCUMENTS_SOURCE, INITIATIVES_SOURCE]

/** `probe`: the signed-in owner for one account. */
export function probeHandler(runtime: HandlerRuntime, owners: OwnerStore = runtime.owners ?? createOwnerStore({ stateDir: runtime.stateDir })): MethodHandler {
  return {
    description:
      "Probe one Linear account alias for its signed-in owner id (`linear:<GetCurrentUser.id>`) and provider-reported workspace; reads no issue. Inputs: optional account and source (linear, notifications, projects, cycles, documents or initiatives). Linear only (not Jira/GitHub/Notion).",
    input: {
      type: "object",
      properties: { source: { type: "string", description: "The source to probe; linear, notifications, projects, cycles, documents or initiatives." } },
      additionalProperties: false,
    },
    output: PROBE_SCHEMA,
    async run(input, call) {
      const parsed = parseProbeInput(input)
      if (!parsed.ok) refuseInput(parsed.problems)
      if (parsed.value.source !== undefined && !PROBE_SOURCES.includes(parsed.value.source)) refuseSource(runtime.plugin, parsed.value.source)
      try {
        const probe = await runtime.provider.probe(call.account, call)
        owners.set(call.account, { id: probe.owner.id, label: probe.owner.label })
        // The probe names the source it was asked about, so a collector that binds `linear.projects` sees its own name.
        return { ...probe, source: parsed.value.source ?? SOURCE }
      } catch (error) {
        if (error instanceof SourceError && error.code === "NEEDS_SIGN_IN") owners.delete(call.account)
        throw error
      }
    },
  }
}
