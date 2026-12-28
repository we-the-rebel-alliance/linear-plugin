/**
 * `events_list`: the activity source's one read (contract §7). The input's normalisation and the page's shape come from
 * the contract's `events` module; this handler checks what only the plugin knows (the source's name) and asks the
 * provider. A read emits nothing: the plugin owns no write, and the vendor's tools are the changes.
 */
import { EVENTS_LIST_INPUT_SCHEMA, parseEventsListInput, PAGE_SCHEMA, SourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import type { MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { refuseInput, refuseSource } from "./shared.ts"
import { createOwnerStore, type OwnerStore } from "../owners.ts"
import { SOURCE } from "../provider/client.ts"
import type { HandlerRuntime } from "./index.ts"

/** `events_list`: one account's issue changes and notifications, oldest first, with a cursor bound to the account. */
export function eventsListHandler(runtime: HandlerRuntime, owners: OwnerStore = runtime.owners ?? createOwnerStore({ stateDir: runtime.stateDir })): MethodHandler {
  return {
    description:
      "List Linear activity for one account alias: assigned and created issue changes and notifications, oldest first. Inputs: optional account, source (linear), cursor, since and limit; pass the returned cursor for the next page. Linear only (not Jira/GitHub/Notion).",
    input: EVENTS_LIST_INPUT_SCHEMA,
    output: PAGE_SCHEMA,
    async run(input, call) {
      const parsed = parseEventsListInput(input)
      if (!parsed.ok) refuseInput(parsed.problems)
      if (parsed.value.source !== undefined && parsed.value.source !== SOURCE) refuseSource(runtime.plugin, parsed.value.source)
      try {
        const page = await runtime.provider.page({ account: call.account, request: parsed.value, now: runtime.clock(), call })
        owners.set(call.account, { id: page.owner.id, label: page.owner.label })
        return page
      } catch (error) {
        if (error instanceof SourceError && error.code === "NEEDS_SIGN_IN") owners.delete(call.account)
        throw error
      }
    },
  }
}
