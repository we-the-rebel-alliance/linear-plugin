/**
 * The eight writes the plugin owns, each as a planning read and a commit (contract §8).
 *
 * The preview writes nothing: it checks the caller's input and answers the plan the register stores, with the exact
 * change a person confirms. The commit reads the stored plan, checks that it names this action and this account, runs
 * the one Linear MCP tool the plan described through the provider, and nudges the sources the change reaches.
 *
 * A plan carries the text a person will see posted or saved, so its input is capped well under the register's 64 KB
 * plan limit: a longer text is refused rather than truncated, because a truncated comment is not the comment the
 * person confirmed.
 */
import type { ActionItem, JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { COMMIT_INPUT, PLAN_OUTPUT, refusal, RegisterError, type HandlerTable, type MethodCall, type MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { TRUST } from "@we-the-rebel-alliance/plugin-contract/events"
import type { ProviderWrites } from "../provider/client.ts"
import { refuseInput } from "./shared.ts"
import type { HandlerRuntime } from "./index.ts"

/** The most characters one planned text may take: under the register's 64 KB plan limit. */
export const TEXT_LIMIT = 16_000

/** The most characters a Linear title may take. */
export const TITLE_LIMIT = 512

/** One action's preview: the output a person sees, and the sentences that say what it changes and who it reaches. */
interface Preview {
  readonly output: Record<string, unknown>
  readonly changes: readonly string[]
  readonly cost: string
  readonly reaches?: readonly { readonly id: string; readonly label: string }[]
}

/** One action's behaviour, keyed by its declared id. */
interface Behaviour {
  /** The short machine word the `changed` nudge carries. */
  readonly reason: string
  /** Check the plan's input and answer what a person confirms. Throws `INPUT_INVALID` for an input it refuses. */
  plan(input: Readonly<Record<string, unknown>>, account: string): Preview
  /** Run the write the stored plan described, and answer the action's output. */
  commit(writes: ProviderWrites, account: string, output: Readonly<Record<string, unknown>>, call: MethodCall): Promise<Record<string, unknown>>
}

/** A non-empty string from the caller's input, trimmed, or `INPUT_INVALID`. */
function required(input: Readonly<Record<string, unknown>>, key: string, label: string, limit: number): string {
  const value = input[key]
  if (typeof value !== "string" || value.trim() === "") refuseInput([`${key} must be a non-empty string`])
  const trimmed = value.trim()
  if (trimmed.length > limit) refuseInput([`${label} is ${trimmed.length} characters, and this action keeps ${limit}; shorten it, then plan again`])
  return trimmed
}

/** An optional string from the caller's input, trimmed, or undefined; `INPUT_INVALID` when it is present but wrong. */
function optional(input: Readonly<Record<string, unknown>>, key: string, limit: number): string | undefined {
  const value = input[key]
  if (value === undefined) return undefined
  if (typeof value !== "string" || value.trim() === "") refuseInput([`${key} must be a non-empty string when it is present`])
  const trimmed = value.trim()
  if (trimmed.length > limit) refuseInput([`${key} is ${trimmed.length} characters, and this action keeps ${limit}`])
  return trimmed
}

/** A string from a stored plan's output, or `PLAN_INVALID` when the plan is not this action's own. */
function plannedString(output: Readonly<Record<string, unknown>>, key: string): string {
  const value = output[key]
  if (typeof value !== "string" || value === "") {
    throw new RegisterError(refusal("PLAN_INVALID", `the stored plan carries no ${key}`, "Plan the change again, then commit the new planId."))
  }
  return value
}

/** The eight actions' behaviours. `linear.revoke` belongs to `revoke.ts` and appears here only as a declared action. */
const BEHAVIOURS: Readonly<Record<string, Behaviour>> = {
  "linear.comment": {
    reason: "comment",
    plan(input, account) {
      const issue = required(input, "issue", "The issue identifier", 128)
      const body = required(input, "body", "The comment", TEXT_LIMIT)
      return {
        output: { account, issue, body },
        reaches: [{ id: `linear:${issue}`, label: `the discussion on ${issue}` }],
        changes: [`Comment on the issue ${issue} as the account's own Linear user.`, "Everyone who watches the issue is notified."],
        cost: "Commenting is free; Linear's own rate limits apply.",
      }
    },
    async commit(writes, account, output, call) {
      const issue = plannedString(output, "issue")
      const body = plannedString(output, "body")
      const answer = await writes.saveComment(account, { issueId: issue, body }, call)
      return { account, issue, body, ...(answer.url === undefined ? {} : { url: answer.url }) }
    },
  },
  "linear.issue-create": {
    reason: "issue-create",
    plan(input, account) {
      const title = required(input, "title", "The title", TITLE_LIMIT)
      const description = optional(input, "description", TEXT_LIMIT)
      const team = optional(input, "team", 7)
      return {
        output: { account, title, ...(description === undefined ? {} : { description }), ...(team === undefined ? {} : { team }) },
        reaches: [{ id: `linear:team:${team ?? "default"}`, label: team === undefined ? "the team's default team" : `the team ${team}` }],
        changes: [`Create an issue titled "${title}"${team === undefined ? "" : ` in the team ${team}`}.`, "The team's watchers and any subscribers are notified."],
        cost: "Creating an issue is free; Linear's own rate limits apply.",
      }
    },
    async commit(writes, account, output, call) {
      const title = plannedString(output, "title")
      const team = typeof output["team"] === "string" ? output["team"] : undefined
      const description = typeof output["description"] === "string" ? output["description"] : undefined
      const answer = await writes.saveIssue(
        account,
        { title, ...(description === undefined ? {} : { description }), ...(team === undefined ? {} : { team: { key: team } }) },
        call,
      )
      return { account, issue: answer.id, ...(answer.url === undefined ? {} : { url: answer.url }) }
    },
  },
  "linear.issue-update": {
    reason: "issue-update",
    plan(input, account) {
      const issue = required(input, "issue", "The issue identifier", 128)
      const title = optional(input, "title", TITLE_LIMIT)
      const state = optional(input, "state", 128)
      const assignee = optional(input, "assignee", 128)
      if (title === undefined && state === undefined && assignee === undefined) refuseInput(["Pass at least one of title, state or assignee to change"])
      return {
        output: { account, issue, ...(title === undefined ? {} : { title }), ...(state === undefined ? {} : { state }), ...(assignee === undefined ? {} : { assignee }) },
        reaches: [{ id: `linear:${issue}`, label: `the issue ${issue}` }],
        changes: [
          `Change the issue ${issue}${title === undefined ? "" : `: its title becomes "${title}"`}${state === undefined ? "" : `, its state becomes ${state}`}${assignee === undefined ? "" : `, its assignee becomes ${assignee}`}.`,
          "The issue's watchers are notified.",
        ],
        cost: "Updating an issue is free; Linear's own rate limits apply.",
      }
    },
    async commit(writes, account, output, call) {
      const issue = plannedString(output, "issue")
      const title = typeof output["title"] === "string" ? output["title"] : undefined
      const state = typeof output["state"] === "string" ? output["state"] : undefined
      const assignee = typeof output["assignee"] === "string" ? output["assignee"] : undefined
      const answer = await writes.saveIssue(
        account,
        { id: issue, ...(title === undefined ? {} : { title }), ...(state === undefined ? {} : { state }), ...(assignee === undefined ? {} : { assignee }) },
        call,
      )
      return { account, issue, ...(answer.url === undefined ? {} : { url: answer.url }) }
    },
  },
  "linear.status-update": {
    reason: "status-update",
    plan(input, account) {
      const project = required(input, "project", "The project", 128)
      const body = required(input, "body", "The update", TEXT_LIMIT)
      const health = optional(input, "health", 16)
      if (health !== undefined && !["onTrack", "atRisk", "offTrack"].includes(health)) refuseInput(["health must be onTrack, atRisk or offTrack"])
      return {
        output: { account, project, body, ...(health === undefined ? {} : { health }) },
        reaches: [{ id: `linear:project:${project}`, label: `the project's stakeholders` }],
        changes: [`Publish a status update on the project ${project}${health === undefined ? "" : ` with the health ${health}`}.`, "The project's stakeholders see the update immediately."],
        cost: "Publishing a status update is free; Linear's own rate limits apply.",
      }
    },
    async commit(writes, account, output, call) {
      const project = plannedString(output, "project")
      const body = plannedString(output, "body")
      const health = typeof output["health"] === "string" ? output["health"] : undefined
      const answer = await writes.saveStatusUpdate(account, { projectId: project, body, ...(health === undefined ? {} : { health }) }, call)
      return { account, project, ...(health === undefined ? {} : { health }), ...(answer.url === undefined ? {} : { url: answer.url }) }
    },
  },
  "linear.document-save": {
    reason: "document-save",
    plan(input, account) {
      const title = required(input, "title", "The title", TITLE_LIMIT)
      const content = required(input, "content", "The document", TEXT_LIMIT)
      return {
        output: { account, title, content },
        reaches: [{ id: "linear:workspace", label: "the workspace's documents" }],
        changes: [`Save a document titled "${title}" in the workspace, as the account's own Linear user.`],
        cost: "Saving a document is free; Linear's own rate limits apply.",
      }
    },
    async commit(writes, account, output, call) {
      const title = plannedString(output, "title")
      const content = plannedString(output, "content")
      const answer = await writes.saveDocument(account, { title, content }, call)
      return { account, document: answer.id, ...(answer.url === undefined ? {} : { url: answer.url }) }
    },
  },
  "linear.review-submit": {
    reason: "review-submit",
    plan(input, account) {
      const diff = required(input, "diff", "The review", 128)
      const verdict = required(input, "verdict", "The verdict", 32)
      if (!["approve", "comment", "request-changes"].includes(verdict)) refuseInput(["verdict must be approve, comment or request-changes"])
      const body = optional(input, "body", TEXT_LIMIT)
      return {
        output: { account, diff, verdict, ...(body === undefined ? {} : { body }) },
        reaches: [{ id: `linear:review:${diff}`, label: `the review's authors and watchers` }],
        changes: [`Submit a ${verdict} review on the pull request ${diff}.`, "The review's authors and watchers are notified."],
        cost: "Submitting a review is free; Linear's own rate limits apply.",
      }
    },
    async commit(writes, account, output, call) {
      const diff = plannedString(output, "diff")
      const verdict = plannedString(output, "verdict")
      const body = typeof output["body"] === "string" ? output["body"] : undefined
      await writes.submitDiffReview(account, { diffId: diff, verdict, ...(body === undefined ? {} : { body }) }, call)
      return { account, diff, verdict }
    },
  },
  "linear.notification-mark": {
    reason: "notification-mark",
    plan(input, account) {
      const notification = required(input, "notification", "The notification", 128)
      const read = input["read"] === undefined ? true : input["read"]
      if (typeof read !== "boolean") refuseInput(["read must be true or false"])
      return {
        output: { account, notification, read },
        changes: [`Mark the notification ${notification} as ${read ? "read" : "unread"} for the account's own Linear user.`],
        cost: "Marking a notification is free; Linear's own rate limits apply.",
      }
    },
    async commit(writes, account, output, call) {
      const notification = plannedString(output, "notification")
      const read = output["read"]
      if (typeof read !== "boolean") {
        throw new RegisterError(refusal("PLAN_INVALID", "the stored plan carries no read state", "Plan the change again, then commit the new planId."))
      }
      await writes.markNotification(account, { id: notification, read }, call)
      return { account, notification, read }
    },
  },
  "linear.issue-share": {
    reason: "issue-share",
    plan(input, account) {
      const issue = required(input, "issue", "The issue identifier", 128)
      return {
        output: { account, issue },
        reaches: [{ id: `linear:${issue}`, label: `the issue ${issue}` }],
        changes: [`Share the issue ${issue} with the workspace, as the account's own Linear user.`, "Everyone the issue is shared with can open it."],
        cost: "Sharing an issue is free; Linear's own rate limits apply.",
      }
    },
    async commit(writes, account, output, call) {
      const issue = plannedString(output, "issue")
      const answer = await writes.shareIssue(account, { id: issue }, call)
      return { account, issue, ...(answer.url === undefined ? {} : { url: answer.url }) }
    },
  },
}

/** The output schema of one action, wrapped for a commit's answer. */
function commitOutput(output: JsonSchema): JsonSchema {
  return {
    type: "object",
    properties: { output, trust: { type: "string", enum: [TRUST] } },
    required: ["output", "trust"],
    additionalProperties: false,
  }
}

/** The stored plan's output, checked as this action's own and this account's. */
function storedPlan(action: ActionItem, call: MethodCall): Readonly<Record<string, unknown>> {
  const plan = typeof call.plan === "object" && call.plan !== null && !Array.isArray(call.plan) ? (call.plan as Record<string, unknown>) : {}
  const output = typeof plan["output"] === "object" && plan["output"] !== null && !Array.isArray(plan["output"]) ? (plan["output"] as Record<string, unknown>) : {}
  if (plan["method"] !== action.commit || output["account"] !== call.account) {
    throw new RegisterError(refusal("PLAN_INVALID", `the stored plan is not the preview ${action.preview} answered`, "Plan the change again, then commit the new planId."))
  }
  return output
}

/** One action's planning read: it writes nothing and answers the plan the register stores. */
function planHandler(action: ActionItem, behaviour: Behaviour): MethodHandler {
  return {
    description: `Preview ${action.title ?? action.id}: check the input and answer a planId that ${action.commit} runs. It writes nothing.`,
    input: action.input,
    output: PLAN_OUTPUT,
    async run(input, call) {
      const preview = behaviour.plan(input, call.account)
      return {
        method: action.commit,
        output: preview.output,
        changes: [...preview.changes],
        cost: preview.cost,
        ...(preview.reaches === undefined ? {} : { reaches: [...preview.reaches] }),
        trust: TRUST,
      }
    },
  }
}

/** One action's commit: it runs the write the stored plan described and nudges the sources it reaches. */
function commitHandler(action: ActionItem, behaviour: Behaviour, writes: ProviderWrites): MethodHandler {
  return {
    description: `Commit ${action.title ?? action.id} with the planId ${action.preview} answered. It writes nothing else and takes only the planId.`,
    input: COMMIT_INPUT,
    output: commitOutput(action.output),
    async run(_input, call) {
      const output = storedPlan(action, call)
      const answer = await behaviour.commit(writes, call.account, output, call)
      // The sources the manifest says this action applies to are the ones a nudge names: never a hand-kept second list.
      for (const source of action.appliesTo?.sources ?? []) await call.bus.emit("changed", { capability: source, account: call.account, reason: behaviour.reason })
      return { output: answer, trust: TRUST }
    },
  }
}

/** Every declared action's planning read and commit, except `linear.revoke`, which has its own handlers. */
export function actionHandlers(runtime: HandlerRuntime): HandlerTable {
  const table: Record<string, MethodHandler> = {}
  for (const action of runtime.manifest.actions) {
    const behaviour = BEHAVIOURS[action.id]
    if (behaviour === undefined) continue
    table[action.preview] = planHandler(action, behaviour)
    table[action.commit] = commitHandler(action, behaviour, runtime.provider.write)
  }
  return table
}
