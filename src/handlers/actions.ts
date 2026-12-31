/**
 * The eight actions the plugin owns: seven typed writes, each as a planning read and a commit, and `revoke` (contract §8).
 *
 * The preview writes nothing: it checks the caller's input and answers the plan the register stores, with the exact
 * change a person confirms. The commit reads the stored plan, checks that it names this action and this account,
 * validates every field again as the plan recorded it, runs the one live Linear MCP tool the plan described through the
 * provider, and nudges the sources the change reaches.
 *
 * A plan carries the text a person will see posted or saved, so its input is capped well under the register's 64 KB
 * plan limit: a longer text is refused rather than truncated, because a truncated comment is not the comment the
 * person confirmed. Every `changes` sentence is held to the contract's 500-character limit, cut with an ellipsis when a
 * provider value in it is long.
 */
import type { ActionItem, JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { COMMIT_INPUT, PLAN_OUTPUT, refusal, RegisterError, type HandlerTable, type MethodCall, type MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import { TRUST } from "@we-the-rebel-alliance/plugin-contract/events"
import type { Provider, ProviderWrites } from "../provider/client.ts"
import { refuseInput } from "./shared.ts"
import type { HandlerRuntime } from "./index.ts"

/** The most characters one planned text may take: under the register's 64 KB plan limit. */
const TEXT_LIMIT = 16_000

/** The most characters a Linear title may take, the live tool's own `maxLength`. */
const TITLE_LIMIT = 512

/** The most characters one `changes` sentence may take, the contract's limit for a preview field. */
const CHANGE_LIMIT = 500

/** The state types the live `UpdateIssue` takes as `{ type }`, and the only state a plan may name. */
const STATE_TYPES = ["triage", "backlog", "unstarted", "started", "completed", "canceled", "duplicate"] as const

/** The health values the live `CreateProjectUpdate` takes, and the only health a plan may name. */
const HEALTH_VALUES = ["onTrack", "atRisk", "offTrack"] as const

/** The document scopes the live `CreateDocument` takes. */
const DOCUMENT_SCOPES = ["personal", "workspace"] as const

/** A linear label's hex color, as the live `CreateIssueLabel` takes it. */
const COLOR = /^#[0-9a-fA-F]{6}$/

/** A calendar date in YYYY-MM-DD, as the live milestone and project tools take it. */
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** An ISO-8601 date-time with a timezone, as the live `SetReminder` takes it. */
const REMINDER_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/

/** A UUID, the one form the live tools accept for a person or an entity id. */
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/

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
  /**
   * Re-check the stored plan's output as the plan recorded it, and map it to the live tool's input. Every required and
   * optional field is validated again, so a forged or tampered plan is `PLAN_INVALID` rather than a call Linear refuses.
   */
  commit(account: string, output: Readonly<Record<string, unknown>>): Record<string, unknown>
}

/** A sentence within the contract's 500-character limit, cut at the end with an ellipsis when it is longer. */
function change(sentence: string): string {
  const oneLine = sentence.replace(/\s+/g, " ").trim()
  return oneLine.length <= CHANGE_LIMIT ? oneLine : `${oneLine.slice(0, CHANGE_LIMIT - 3)}...`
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

/** A valid calendar date from the caller's input, or `INPUT_INVALID`. */
function optionalDate(input: Readonly<Record<string, unknown>>, key: string): string | undefined {
  const value = optional(input, key, 10)
  if (value === undefined) return undefined
  if (!DATE.test(value) || !Number.isFinite(Date.parse(`${value}T00:00:00.000Z`))) refuseInput([`${key} must be a calendar date in YYYY-MM-DD format`])
  return value
}

/** A valid ISO-8601 reminder time from the caller's input, or `INPUT_INVALID`. */
function requiredReminderTime(input: Readonly<Record<string, unknown>>, key: string): string {
  const value = required(input, key, "The reminder time", 40)
  if (!REMINDER_TIME.test(value) || !Number.isFinite(Date.parse(value))) refuseInput([`${key} must be an ISO-8601 date-time with a timezone, such as 2026-12-01T09:00:00.000Z`])
  return value
}

/** A valid hex color from the caller's input, or `INPUT_INVALID`. */
function optionalColor(input: Readonly<Record<string, unknown>>, key: string): string | undefined {
  const value = optional(input, key, 7)
  if (value !== undefined && !COLOR.test(value)) refuseInput([`${key} must be a hex color such as #4EA7FC`])
  return value
}

/** A non-empty bounded list of label UUIDs from the caller's input, or `INPUT_INVALID`. */
function optionalLabelIds(input: Readonly<Record<string, unknown>>, key: string): readonly string[] | undefined {
  const value = input[key]
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length === 0) refuseInput([`${key} must name at least one label UUID`])
  if (value.length > 50) refuseInput([`${key} names at most 50 labels`])
  const ids: string[] = []
  for (const entry of value) {
    if (typeof entry !== "string" || entry.trim() === "") refuseInput([`every ${key} entry must be a non-empty string`])
    const normalized = entry.trim().toLowerCase()
    if (!UUID.test(normalized)) refuseInput([`${normalized.slice(0, 40)} is not a label UUID; read labels with ListIssueLabels first`])
    ids.push(normalized)
  }
  if (new Set(ids).size !== ids.length) refuseInput([`${key} names the same label more than once`])
  return ids
}

/** A list of label UUIDs from a stored plan's output, or `PLAN_INVALID` when the plan is not this action's own. */
function plannedLabelIds(output: Readonly<Record<string, unknown>>, key: string): readonly string[] | undefined {
  const value = output[key]
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length === 0) {
    throw new RegisterError(refusal("PLAN_INVALID", `the stored plan's ${key} names no label UUID`, "Plan the change again, then commit the new planId."))
  }
  if (value.length > 50) {
    throw new RegisterError(refusal("PLAN_INVALID", `the stored plan's ${key} names more than 50 labels`, "Plan the change again with at most 50 labels."))
  }
  const ids: string[] = []
  for (const entry of value) {
    if (typeof entry !== "string" || entry.trim() === "") {
      throw new RegisterError(refusal("PLAN_INVALID", `the stored plan's ${key} names a label that is not a string`, "Plan the change again, then commit the new planId."))
    }
    const normalized = entry.trim().toLowerCase()
    if (!UUID.test(normalized)) {
      throw new RegisterError(refusal("PLAN_INVALID", `the stored plan's ${key} names a label that is not a UUID`, "Plan the change again, then commit the new planId."))
    }
    ids.push(normalized)
  }
  if (new Set(ids).size !== ids.length) {
    throw new RegisterError(refusal("PLAN_INVALID", `the stored plan's ${key} names the same label more than once`, "Plan the change again, then commit the new planId."))
  }
  return ids
}

/** A required string from a stored plan's output, or `PLAN_INVALID` when the plan is not this action's own. */
function plannedString(output: Readonly<Record<string, unknown>>, key: string, limit: number): string {
  const value = output[key]
  if (typeof value !== "string" || value.trim() === "") {
    throw new RegisterError(refusal("PLAN_INVALID", `the stored plan carries no ${key}`, "Plan the change again, then commit the new planId."))
  }
  const trimmed = value.trim()
  if (trimmed.length > limit) {
    throw new RegisterError(refusal("PLAN_INVALID", `the stored plan's ${key} is ${trimmed.length} characters, over ${limit}`, "Plan the change again with a shorter value."))
  }
  return trimmed
}

/** An optional string from a stored plan's output, or `PLAN_INVALID` when it is present but the wrong shape. */
function plannedOptional(output: Readonly<Record<string, unknown>>, key: string, limit: number): string | undefined {
  const value = output[key]
  if (value === undefined) return undefined
  if (typeof value !== "string" || value.trim() === "") {
    throw new RegisterError(refusal("PLAN_INVALID", `the stored plan's ${key} is not a non-empty string`, "Plan the change again, then commit the new planId."))
  }
  const trimmed = value.trim()
  if (trimmed.length > limit) {
    throw new RegisterError(refusal("PLAN_INVALID", `the stored plan's ${key} is ${trimmed.length} characters, over ${limit}`, "Plan the change again with a shorter value."))
  }
  return trimmed
}

/** A required value from a plan that must be one of a closed set, or `PLAN_INVALID`. */
function plannedEnum<T extends string>(output: Readonly<Record<string, unknown>>, key: string, allowed: readonly T[]): T {
  const value = output[key]
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new RegisterError(refusal("PLAN_INVALID", `the stored plan's ${key} is not one of ${allowed.join(", ")}`, "Plan the change again, then commit the new planId."))
  }
  return value as T
}

/** The seven actions' behaviours. `linear.revoke` belongs to `revoke.ts` and appears here only as a declared action. */
const BEHAVIOURS: Readonly<Record<string, Behaviour>> = {
  "linear.comment": {
    reason: "comment",
    plan(input, account) {
      const issue = required(input, "issue", "The issue identifier", 128)
      const body = required(input, "body", "The comment", TEXT_LIMIT)
      return {
        output: { account, issue, body },
        reaches: [{ id: `linear:${issue}`, label: `the discussion on ${issue}` }],
        changes: [change(`Comment on the issue ${issue} as the account's own Linear user.`), change("Everyone who watches the issue is notified.")],
        cost: "Commenting is free; Linear's own rate limits apply.",
      }
    },
    commit(account, output) {
      return { account, issue: plannedString(output, "issue", 128), body: plannedString(output, "body", TEXT_LIMIT) }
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
        changes: [change(`Create an issue titled "${title}"${team === undefined ? "" : ` in the team ${team}`}.`), change("The team's watchers and any subscribers are notified.")],
        cost: "Creating an issue is free; Linear's own rate limits apply.",
      }
    },
    commit(account, output) {
      const title = plannedString(output, "title", TITLE_LIMIT)
      const description = plannedOptional(output, "description", TEXT_LIMIT)
      const team = plannedOptional(output, "team", 7)
      return { account, title, ...(description === undefined ? {} : { description }), ...(team === undefined ? {} : { team }) }
    },
  },
  "linear.issue-update": {
    reason: "issue-update",
    plan(input, account) {
      const issue = required(input, "issue", "The issue identifier", 128)
      const title = optional(input, "title", TITLE_LIMIT)
      const state = optional(input, "state", 16)
      if (state !== undefined && !(STATE_TYPES as readonly string[]).includes(state)) refuseInput([`state must be one of ${STATE_TYPES.join(", ")}`])
      const assignee = optional(input, "assignee", 128)
      if (assignee !== undefined && !UUID.test(assignee)) refuseInput([`${assignee.slice(0, 40)} is not a user UUID; read it with ListUsers first`])
      const addLabels = optionalLabelIds(input, "addLabels")
      const removeLabels = optionalLabelIds(input, "removeLabels")
      if (addLabels !== undefined && removeLabels !== undefined && addLabels.some((id) => removeLabels.includes(id))) {
        refuseInput(["addLabels and removeLabels name the same label; name it in one of them"])
      }
      if (title === undefined && state === undefined && assignee === undefined && addLabels === undefined && removeLabels === undefined) {
        refuseInput(["Pass at least one of title, state, assignee, addLabels or removeLabels to change"])
      }
      const changes: string[] = []
      if (title !== undefined) changes.push(change(`Change the issue ${issue}: its title becomes "${title}".`))
      if (state !== undefined) changes.push(change(`Change the issue ${issue}: its state becomes ${state}.`))
      if (assignee !== undefined) changes.push(change(`Change the issue ${issue}: its assignee becomes ${assignee}.`))
      if (addLabels !== undefined) {
        const sentence = `Add labels ${addLabels.join(", ")} to the issue ${issue}.`
        if (sentence.length > CHANGE_LIMIT) {
          refuseInput([`Add labels for ${issue} is ${sentence.length} characters, and one review sentence keeps ${CHANGE_LIMIT}; split it into smaller label edits, then plan again`])
        }
        changes.push(sentence)
      }
      if (removeLabels !== undefined) {
        const sentence = `Remove labels ${removeLabels.join(", ")} from the issue ${issue}.`
        if (sentence.length > CHANGE_LIMIT) {
          refuseInput([`Remove labels for ${issue} is ${sentence.length} characters, and one review sentence keeps ${CHANGE_LIMIT}; split it into smaller label edits, then plan again`])
        }
        changes.push(sentence)
      }
      changes.push(change("The issue's watchers are notified."))
      return {
        output: {
          account,
          issue,
          ...(title === undefined ? {} : { title }),
          ...(state === undefined ? {} : { state }),
          ...(assignee === undefined ? {} : { assignee }),
          ...(addLabels === undefined ? {} : { addLabels: [...addLabels] }),
          ...(removeLabels === undefined ? {} : { removeLabels: [...removeLabels] }),
        },
        reaches: [{ id: `linear:${issue}`, label: `the issue ${issue}` }],
        changes,
        cost: "Updating an issue is free; Linear's own rate limits apply.",
      }
    },
    commit(account, output) {
      const issue = plannedString(output, "issue", 128)
      const title = plannedOptional(output, "title", TITLE_LIMIT)
      const state = output["state"] === undefined ? undefined : plannedEnum(output, "state", STATE_TYPES)
      const assignee = plannedOptional(output, "assignee", 128)
      if (assignee !== undefined && !UUID.test(assignee)) {
        throw new RegisterError(refusal("PLAN_INVALID", "the stored plan's assignee is not a user UUID", "Plan the change again, then commit the new planId."))
      }
      const addLabels = plannedLabelIds(output, "addLabels")
      const removeLabels = plannedLabelIds(output, "removeLabels")
      if (addLabels !== undefined && removeLabels !== undefined && addLabels.some((id) => removeLabels.includes(id))) {
        throw new RegisterError(refusal("PLAN_INVALID", "the stored plan both adds and removes the same label", "Plan the change again with each label in only one list."))
      }
      if (title === undefined && state === undefined && assignee === undefined && addLabels === undefined && removeLabels === undefined) {
        throw new RegisterError(refusal("PLAN_INVALID", "the stored plan changes no field", "Plan the change again with a title, a state, an assignee or a label change."))
      }
      return {
        account,
        issue,
        ...(title === undefined ? {} : { title }),
        ...(state === undefined ? {} : { state }),
        ...(assignee === undefined ? {} : { assignee }),
        ...(addLabels === undefined ? {} : { addLabels: [...addLabels] }),
        ...(removeLabels === undefined ? {} : { removeLabels: [...removeLabels] }),
      }
    },
  },
  "linear.status-update": {
    reason: "status-update",
    plan(input, account) {
      const project = required(input, "project", "The project", 128)
      const body = required(input, "body", "The update", TEXT_LIMIT)
      const health = optional(input, "health", 16)
      if (health !== undefined && !(HEALTH_VALUES as readonly string[]).includes(health)) refuseInput([`health must be one of ${HEALTH_VALUES.join(", ")}`])
      return {
        output: { account, project, body, ...(health === undefined ? {} : { health }) },
        reaches: [{ id: `linear:project:${project}`, label: "the project's stakeholders" }],
        changes: [change(`Publish a status update on the project ${project}${health === undefined ? "" : ` with the health ${health}`}.`), change("The project's stakeholders see the update immediately.")],
        cost: "Publishing a status update is free; Linear's own rate limits apply.",
      }
    },
    commit(account, output) {
      const project = plannedString(output, "project", 128)
      const body = plannedString(output, "body", TEXT_LIMIT)
      const health = output["health"] === undefined ? undefined : plannedEnum(output, "health", HEALTH_VALUES)
      return { account, project, body, ...(health === undefined ? {} : { health }) }
    },
  },
  "linear.document-save": {
    reason: "document-save",
    plan(input, account) {
      const title = required(input, "title", "The title", TITLE_LIMIT)
      const content = required(input, "content", "The document", TEXT_LIMIT)
      const scope = optional(input, "scope", 16) ?? "personal"
      if (!(DOCUMENT_SCOPES as readonly string[]).includes(scope)) refuseInput([`scope must be one of ${DOCUMENT_SCOPES.join(", ")}`])
      return {
        output: { account, title, content, scope },
        reaches: [{ id: "linear:workspace", label: scope === "workspace" ? "every member of the workspace" : "the account's own My documents" }],
        changes: [
          change(
            scope === "workspace"
              ? `Save a document titled "${title}" at the top level of the workspace, where every member can see it.`
              : `Save a document titled "${title}" in the account's own My documents, visible only to that person.`,
          ),
        ],
        cost: "Saving a document is free; Linear's own rate limits apply.",
      }
    },
    commit(account, output) {
      const title = plannedString(output, "title", TITLE_LIMIT)
      const content = plannedString(output, "content", TEXT_LIMIT)
      const scope = plannedEnum(output, "scope", DOCUMENT_SCOPES)
      return { account, title, content, scope }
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
        changes: [change(`Mark the notification ${notification} as ${read ? "read" : "unread"} for the account's own Linear user.`)],
        cost: "Marking a notification is free; Linear's own rate limits apply.",
      }
    },
    commit(account, output) {
      const notification = plannedString(output, "notification", 128)
      const read = output["read"]
      if (typeof read !== "boolean") {
        throw new RegisterError(refusal("PLAN_INVALID", "the stored plan carries no read state", "Plan the change again, then commit the new planId."))
      }
      return { account, notification, read }
    },
  },
  "linear.project-create": {
    reason: "project-create",
    plan(input, account) {
      const name = required(input, "name", "The project name", TITLE_LIMIT)
      const description = optional(input, "description", TEXT_LIMIT)
      const content = optional(input, "content", TEXT_LIMIT)
      const team = required(input, "team", "The team", 64)
      return {
        output: { account, name, ...(description === undefined ? {} : { description }), ...(content === undefined ? {} : { content }), team },
        reaches: [{ id: `linear:team:${team}`, label: `the team ${team}` }],
        changes: [
          change(`Create a project named "${name}" in the team ${team} as the account's own Linear user.`),
          change("Team members can see the project immediately."),
        ],
        cost: "Creating a project is free; Linear's own rate limits apply.",
      }
    },
    commit(account, output) {
      const name = plannedString(output, "name", TITLE_LIMIT)
      const description = plannedOptional(output, "description", TEXT_LIMIT)
      const content = plannedOptional(output, "content", TEXT_LIMIT)
      const team = plannedString(output, "team", 64)
      return { account, name, ...(description === undefined ? {} : { description }), ...(content === undefined ? {} : { content }), team }
    },
  },
  "linear.project-update": {
    reason: "project-update",
    plan(input, account) {
      const project = required(input, "project", "The project", 128)
      const name = optional(input, "name", TITLE_LIMIT)
      const description = optional(input, "description", TEXT_LIMIT)
      if (name === undefined && description === undefined) refuseInput(["Pass at least one of name or description to change"])
      return {
        output: { account, project, ...(name === undefined ? {} : { name }), ...(description === undefined ? {} : { description }) },
        reaches: [{ id: `linear:project:${project}`, label: `the project ${project}` }],
        changes: [
          change(`Change the project ${project}${name === undefined ? "" : `: its name becomes "${name}"`}${description === undefined ? "" : ", its summary is replaced"}.`),
          change("Everyone who follows the project sees the change."),
        ],
        cost: "Updating a project is free; Linear's own rate limits apply.",
      }
    },
    commit(account, output) {
      const project = plannedString(output, "project", 128)
      const name = plannedOptional(output, "name", TITLE_LIMIT)
      const description = plannedOptional(output, "description", TEXT_LIMIT)
      if (name === undefined && description === undefined) {
        throw new RegisterError(refusal("PLAN_INVALID", "the stored plan changes no field", "Plan the change again with a name or a description."))
      }
      return { account, project, ...(name === undefined ? {} : { name }), ...(description === undefined ? {} : { description }) }
    },
  },
  "linear.milestone-create": {
    reason: "milestone-create",
    plan(input, account) {
      const project = required(input, "project", "The project", 128)
      const name = required(input, "name", "The milestone name", TITLE_LIMIT)
      const description = optional(input, "description", TEXT_LIMIT)
      const targetDate = optionalDate(input, "targetDate")
      return {
        output: {
          account,
          project,
          name,
          ...(description === undefined ? {} : { description }),
          ...(targetDate === undefined ? {} : { targetDate }),
        },
        reaches: [{ id: `linear:project:${project}`, label: `the project ${project}` }],
        changes: [
          change(`Create a milestone named "${name}" on the project ${project}${targetDate === undefined ? "" : ` targeting ${targetDate}`} as the account's own Linear user.`),
          change("Project followers see the milestone immediately."),
        ],
        cost: "Creating a milestone is free; Linear's own rate limits apply.",
      }
    },
    commit(account, output) {
      const project = plannedString(output, "project", 128)
      const name = plannedString(output, "name", TITLE_LIMIT)
      const description = plannedOptional(output, "description", TEXT_LIMIT)
      const targetDate = output["targetDate"] === undefined ? undefined : plannedString(output, "targetDate", 10)
      if (targetDate !== undefined && (!DATE.test(targetDate) || !Number.isFinite(Date.parse(`${targetDate}T00:00:00.000Z`)))) {
        throw new RegisterError(refusal("PLAN_INVALID", "the stored plan's targetDate is not a calendar date", "Plan the change again, then commit the new planId."))
      }
      return { account, project, name, ...(description === undefined ? {} : { description }), ...(targetDate === undefined ? {} : { targetDate }) }
    },
  },
  "linear.label-create": {
    reason: "label-create",
    plan(input, account) {
      const name = required(input, "name", "The label name", 80)
      const description = optional(input, "description", 255)
      const color = optionalColor(input, "color")
      const team = optional(input, "team", 64)
      return {
        output: {
          account,
          name,
          ...(description === undefined ? {} : { description }),
          ...(color === undefined ? {} : { color }),
          ...(team === undefined ? {} : { team }),
        },
        reaches: [{ id: team === undefined ? "linear:workspace" : `linear:team:${team}`, label: team === undefined ? "every member of the workspace" : `the team ${team}` }],
        changes: [
          change(
            team === undefined
              ? `Create a workspace issue label named "${name}" as the account's own Linear user.`
              : `Create an issue label named "${name}" in the team ${team} as the account's own Linear user.`,
          ),
        ],
        cost: "Creating a label is free; Linear's own rate limits apply.",
      }
    },
    commit(account, output) {
      const name = plannedString(output, "name", 80)
      const description = plannedOptional(output, "description", 255)
      const color = output["color"] === undefined ? undefined : plannedString(output, "color", 7)
      if (color !== undefined && !COLOR.test(color)) {
        throw new RegisterError(refusal("PLAN_INVALID", "the stored plan's color is not a hex color", "Plan the change again, then commit the new planId."))
      }
      const team = plannedOptional(output, "team", 64)
      return { account, name, ...(description === undefined ? {} : { description }), ...(color === undefined ? {} : { color }), ...(team === undefined ? {} : { team }) }
    },
  },
  "linear.reminder-set": {
    reason: "reminder-set",
    plan(input, account) {
      const issue = required(input, "issue", "The issue identifier", 128)
      const remindAt = requiredReminderTime(input, "remindAt")
      return {
        output: { account, issue, remindAt },
        changes: [change(`Set a Linear reminder on the issue ${issue} for ${remindAt}, as the account's own Linear user.`)],
        cost: "Setting a reminder is free; Linear's own rate limits apply.",
      }
    },
    commit(account, output) {
      return { account, issue: plannedString(output, "issue", 128), remindAt: plannedString(output, "remindAt", 40) }
    },
  },
  "linear.issue-delete": {
    reason: "issue-delete",
    plan(input, account) {
      const issue = required(input, "issue", "The issue identifier", 128)
      return {
        output: { account, issue },
        reaches: [{ id: `linear:${issue}`, label: `the issue ${issue}` }],
        changes: [
          change(`Delete the issue ${issue} permanently as the account's own Linear user.`),
          change("Linear cannot undo the delete through this plugin, and the issue's discussion is removed."),
        ],
        cost: "Deleting an issue is free; Linear's own rate limits apply.",
      }
    },
    commit(account, output) {
      return { account, issue: plannedString(output, "issue", 128) }
    },
  },
  "linear.issue-share": {
    reason: "issue-share",
    plan(input, account) {
      const issue = required(input, "issue", "The issue identifier", 128)
      const people = input["people"]
      if (!Array.isArray(people) || people.length === 0) refuseInput(["people must name at least one person to share the issue with"])
      if (people.length > 50) refuseInput(["people names at most 50 people"])
      const ids = people.map((person) => {
        if (typeof person !== "string" || person.trim() === "") refuseInput(["every person must be a non-empty string"])
        const trimmed = person.trim()
        if (!UUID.test(trimmed)) refuseInput([`${trimmed.slice(0, 40)} is not a user UUID; read it with ListUsers first`])
        return trimmed
      })
      return {
        output: { account, issue, people: ids },
        reaches: ids.slice(0, 20).map((person) => ({ id: `linear:${person}`, label: `the person ${person}` })),
        changes: [
          change(`Share the issue ${issue} with ${ids.length} ${ids.length === 1 ? "person" : "people"}, as the account's own Linear user.`),
          change("Everyone named can open the issue."),
        ],
        cost: "Sharing an issue is free; Linear's own rate limits apply.",
      }
    },
    commit(account, output) {
      const issue = plannedString(output, "issue", 128)
      const people = output["people"]
      if (!Array.isArray(people) || people.length === 0) {
        throw new RegisterError(refusal("PLAN_INVALID", "the stored plan names no person", "Plan the change again with at least one person."))
      }
      if (people.length > 50) {
        throw new RegisterError(refusal("PLAN_INVALID", "the stored plan names more than 50 people", "Plan the change again with at most 50 people."))
      }
      const ids = people.map((person) => {
        if (typeof person !== "string" || person.trim() === "") {
          throw new RegisterError(refusal("PLAN_INVALID", "the stored plan names a person that is not a string", "Plan the change again, then commit the new planId."))
        }
        const trimmed = person.trim()
        if (!UUID.test(trimmed)) {
          throw new RegisterError(refusal("PLAN_INVALID", "the stored plan names a person that is not a user UUID", "Plan the change again, then commit the new planId."))
        }
        return trimmed
      })
      return { account, issue, people: ids }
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

/** The fields one action's input schema accepts, with required and optional fields named for the tool description. */
function inputFields(schema: JsonSchema): string {
  const properties = (schema["properties"] ?? {}) as Readonly<Record<string, unknown>>
  const names = Object.keys(properties)
  if (names.length === 0) return "no input"
  const required = new Set(Array.isArray(schema["required"]) ? (schema["required"] as readonly string[]) : [])
  const needed = names.filter((name) => required.has(name))
  const optional = names.filter((name) => !required.has(name))
  if (needed.length === 0) return `optional ${optional.join(", ")}`
  if (optional.length === 0) return `required ${needed.join(", ")}`
  return `required ${needed.join(", ")}; optional ${optional.join(", ")}`
}

/** Read the signed-in Linear user id for an account, failing closed when the provider cannot answer it. */
async function requireCurrentUserId(provider: Provider, account: string, call: MethodCall): Promise<string> {
  if (provider.accountInfo === undefined) {
    throw new RegisterError(refusal("UNAVAILABLE", "this provider cannot read the signed-in Linear user", "Check the plugin's status, then try again."))
  }
  const info = await provider.accountInfo(account, call)
  if (typeof info.userId !== "string" || info.userId.trim() === "") {
    throw new RegisterError(refusal("UNAVAILABLE", "Linear returned no signed-in user id", "Sign in again, then try again."))
  }
  return info.userId.trim()
}

/** One action's planning read: it reads the signed-in user id, writes nothing, and answers the plan the register stores. */
function planHandler(action: ActionItem, behaviour: Behaviour, provider: Provider): MethodHandler {
  return {
    description: `Preview ${action.title ?? action.id}: ${inputFields(action.input)}; returns a planId that ${action.commit} commits. Writes nothing. Linear only (not Jira/GitHub/Notion).`,
    input: action.input,
    output: PLAN_OUTPUT,
    async run(input, call) {
      const preview = behaviour.plan(input, call.account)
      const userId = await requireCurrentUserId(provider, call.account, call)
      return {
        method: action.commit,
        output: { ...preview.output, userId },
        changes: [...preview.changes],
        cost: preview.cost,
        ...(preview.reaches === undefined ? {} : { reaches: [...preview.reaches] }),
        trust: TRUST,
      }
    },
  }
}

/** One action's commit: it re-checks the plan and signed-in user, asks for workspace documents, runs the write, and nudges the sources it reaches. */
function commitHandler(
  action: ActionItem,
  behaviour: Behaviour,
  provider: Provider,
  confirmWorkspaceDocument?: HandlerRuntime["confirmWorkspaceDocument"],
): MethodHandler {
  return {
    description: `Commit ${action.title ?? action.id} using only the planId from ${action.preview}; runs the stored plan once and writes nothing else. Linear only (not Jira/GitHub/Notion).`,
    input: COMMIT_INPUT,
    output: commitOutput(action.output),
    async run(_input, call) {
      const stored = storedPlan(action, call)
      const planned = behaviour.commit(call.account, stored)
      const expectedUserId = plannedString(stored, "userId", 300)
      if (action.id === "linear.document-save" && planned["scope"] === "workspace" && confirmWorkspaceDocument !== undefined) {
        await confirmWorkspaceDocument(call, { account: call.account, title: planned["title"] as string })
      }
      const currentUserId = await requireCurrentUserId(provider, call.account, call)
      if (currentUserId !== expectedUserId) {
        throw new RegisterError(
          refusal(
            "PLAN_INVALID",
            `the signed-in Linear user for account "${call.account}" changed between preview and commit`,
            "Plan the change again as the intended user, then commit the new planId.",
          ),
        )
      }
      const answer = await commit(action.id, provider.write, call.account, planned, call)
      // The sources the manifest says this action applies to are the ones a nudge names: never a hand-kept second list.
      for (const source of action.appliesTo?.sources ?? []) await call.bus.emit("changed", { capability: source, account: call.account, reason: behaviour.reason })
      return { output: answer, trust: TRUST }
    },
  }
}

/** Run one action's write through the provider, mapping its validated plan to the live tool's own input. */
async function commit(
  id: string,
  writes: ProviderWrites,
  account: string,
  planned: Readonly<Record<string, unknown>>,
  call: MethodCall,
): Promise<Record<string, unknown>> {
  if (id === "linear.comment") {
    const issue = planned["issue"] as string
    const body = planned["body"] as string
    const answer = await writes.saveComment(account, { issue, body }, call)
    return { account, issue, body, ...(answer.url === undefined ? {} : { url: answer.url }) }
  }
  if (id === "linear.issue-create") {
    const answer = await writes.createIssue(
      account,
      {
        title: planned["title"],
        ...(planned["description"] === undefined ? {} : { description: planned["description"] }),
        ...(planned["team"] === undefined ? {} : { team: { key: planned["team"] } }),
      },
      call,
    )
    return { account, issue: answer.id, ...(answer.url === undefined ? {} : { url: answer.url }) }
  }
  if (id === "linear.issue-update") {
    const issue = planned["issue"] as string
    // The live `UpdateIssue` takes `state` as `{ type }`, `assignee` as `{ id }` or null, and label edits as delta operations.
    const state = planned["state"]
    const assignee = planned["assignee"]
    const addLabels = planned["addLabels"] as readonly string[] | undefined
    const removeLabels = planned["removeLabels"] as readonly string[] | undefined
    const labels = [
      ...(addLabels === undefined ? [] : [{ type: "add", ids: addLabels }]),
      ...(removeLabels === undefined ? [] : [{ type: "remove", ids: removeLabels }]),
    ]
    const answer = await writes.updateIssue(
      account,
      {
        issue,
        ...(planned["title"] === undefined ? {} : { title: planned["title"] }),
        ...(state === undefined ? {} : { state: { type: state } }),
        ...(assignee === undefined ? {} : { assignee: { id: assignee } }),
        ...(labels.length === 0 ? {} : { labels }),
      },
      call,
    )
    return { account, issue, ...(answer.url === undefined ? {} : { url: answer.url }) }
  }
  if (id === "linear.status-update") {
    const project = planned["project"] as string
    const health = planned["health"]
    const answer = await writes.saveStatusUpdate(
      account,
      { projectId: project, body: planned["body"], ...(health === undefined ? {} : { health }) },
      call,
    )
    return { account, project, ...(health === undefined ? {} : { health }), ...(answer.url === undefined ? {} : { url: answer.url }) }
  }
  if (id === "linear.document-save") {
    const scope = planned["scope"]
    const answer = await writes.saveDocument(
      account,
      { title: planned["title"], content: planned["content"], ...(scope === "workspace" ? { workspace: true } : { personal: true }) },
      call,
    )
    return { account, document: answer.id, ...(answer.url === undefined ? {} : { url: answer.url }) }
  }
  if (id === "linear.notification-mark") {
    const notification = planned["notification"] as string
    const read = planned["read"] as boolean
    await writes.markNotification(account, { id: notification, read }, call)
    return { account, notification, read }
  }
  if (id === "linear.issue-share") {
    const issue = planned["issue"] as string
    const people = planned["people"] as readonly string[]
    const answer = await writes.shareIssue(account, { issue, userIds: people }, call)
    return { account, issue, shared: people.length, ...(answer.url === undefined ? {} : { url: answer.url }) }
  }
  if (id === "linear.project-create") {
    const answer = await writes.createProject(
      account,
      {
        name: planned["name"] as string,
        team: planned["team"] as string,
        ...(planned["description"] === undefined ? {} : { description: planned["description"] as string }),
        ...(planned["content"] === undefined ? {} : { content: planned["content"] as string }),
      },
      call,
    )
    return { account, project: answer.id, ...(answer.url === undefined ? {} : { url: answer.url }) }
  }
  if (id === "linear.project-update") {
    const project = planned["project"] as string
    const answer = await writes.updateProject(
      account,
      {
        project,
        ...(planned["name"] === undefined ? {} : { name: planned["name"] }),
        ...(planned["description"] === undefined ? {} : { description: planned["description"] }),
      },
      call,
    )
    return { account, project, ...(answer.url === undefined ? {} : { url: answer.url }) }
  }
  if (id === "linear.milestone-create") {
    const project = planned["project"] as string
    const answer = await writes.createMilestone(
      account,
      {
        project,
        name: planned["name"] as string,
        ...(planned["description"] === undefined ? {} : { description: planned["description"] as string }),
        ...(planned["targetDate"] === undefined ? {} : { targetDate: planned["targetDate"] as string }),
      },
      call,
    )
    return { account, project, milestone: answer.id, ...(answer.url === undefined ? {} : { url: answer.url }) }
  }
  if (id === "linear.label-create") {
    const answer = await writes.createLabel(
      account,
      {
        name: planned["name"] as string,
        ...(planned["description"] === undefined ? {} : { description: planned["description"] as string }),
        ...(planned["color"] === undefined ? {} : { color: planned["color"] as string }),
        ...(planned["team"] === undefined ? {} : { team: planned["team"] as string }),
      },
      call,
    )
    return { account, label: answer.id, ...(answer.url === undefined ? {} : { url: answer.url }) }
  }
  if (id === "linear.reminder-set") {
    const issue = planned["issue"] as string
    const remindAt = planned["remindAt"] as string
    await writes.setReminder(account, { issue, remindAt }, call)
    return { account, issue, remindAt }
  }
  if (id === "linear.issue-delete") {
    const issue = planned["issue"] as string
    await writes.deleteIssue(account, { issue }, call)
    return { account, issue, deleted: true }
  }
  throw new RegisterError(refusal("PLAN_INVALID", `${id} has no write of its own`, "Plan a declared action, then commit the new planId."))
}

/** Every declared action's planning read and commit, except `linear.revoke`, which has its own handlers. */
export function actionHandlers(runtime: HandlerRuntime): HandlerTable {
  const table: Record<string, MethodHandler> = {}
  for (const action of runtime.manifest.actions) {
    const behaviour = BEHAVIOURS[action.id]
    if (behaviour === undefined) continue
    table[action.preview] = planHandler(action, behaviour, runtime.provider)
    table[action.commit] = commitHandler(action, behaviour, runtime.provider, runtime.confirmWorkspaceDocument)
  }
  return table
}
