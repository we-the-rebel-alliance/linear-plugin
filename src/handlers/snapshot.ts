/**
 * The shapes the snapshot handlers share: the plugin's explicit issue-list and inbox snapshots, the contract's `table`
 * output, and the snapshot envelope a collector reads.
 */
import { outputValidator } from "@we-the-rebel-alliance/plugin-contract/outputs"
import type { JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"

/** The contract's answer schema for one output, or a failure at import when the registry no longer holds it. */
function outputSchema(name: "table"): JsonSchema {
  const schema = outputValidator(name)?.jsonSchema()
  if (schema === undefined) throw new Error(`the contract has no ${name} output`)
  return schema
}

/** The contract's `table` output; the plugin sets `truncated` and `notice` when a table does not hold every row. */
export const TABLE_OUTPUT = outputSchema("table")

/** The plugin's issue-list snapshot: the registry list rows plus an explicit incomplete marker. */
export const ISSUE_LIST_OUTPUT: JsonSchema = {
  type: "object",
  properties: {
    items: {
      type: "array",
      maxItems: 50,
      items: {
        type: "object",
        properties: {
          id: { type: "string", minLength: 1, maxLength: 128 },
          text: { type: "string", maxLength: 200 },
          note: { type: "string", maxLength: 200 },
          done: { type: "boolean" },
        },
        required: ["id", "text"],
        additionalProperties: false,
      },
    },
    editable: { type: "boolean" },
    truncated: { type: "boolean" },
    notice: { type: "string", maxLength: 300 },
  },
  required: ["items", "editable", "truncated"],
  additionalProperties: false,
}

/** The plugin's inbox snapshot: the registry inbox rows plus an explicit incomplete marker. */
export const INBOX_OUTPUT: JsonSchema = {
  type: "object",
  properties: {
    unread: { type: ["integer", "null"], minimum: 0 },
    unit: { type: "string", maxLength: 20 },
    label: { type: "string", maxLength: 60 },
    items: {
      type: "array",
      maxItems: 30,
      items: {
        type: "object",
        properties: {
          id: { type: "string", minLength: 1, maxLength: 128 },
          url: { type: "string", maxLength: 2048 },
          ask: { type: "string", maxLength: 200 },
          title: { type: "string", maxLength: 120 },
          from: { type: "string", maxLength: 60 },
          preview: { type: "string", maxLength: 200 },
          at: { type: "string" },
          count: { type: "integer", minimum: 0 },
          important: { type: "boolean" },
        },
        required: ["id", "title", "at"],
        additionalProperties: false,
      },
    },
    truncated: { type: "boolean" },
    notice: { type: "string", maxLength: 300 },
  },
  required: ["unread", "items", "truncated"],
  additionalProperties: false,
}

/** The snapshot envelope around one `data` value. */
export function snapshotEnvelope(data: JsonSchema): JsonSchema {
  return {
    type: "object",
    properties: {
      account: { type: "string" },
      data,
      asOf: { type: "string" },
      trust: { type: "string", const: "untrusted" },
    },
    required: ["account", "data", "asOf", "trust"],
    additionalProperties: false,
  }
}

/** The one input every snapshot handler takes: the source to read. */
export const SNAPSHOT_INPUT: JsonSchema = {
  type: "object",
  properties: { source: { type: "string", description: "The source to read: notifications, projects, cycles, documents or initiatives." } },
  additionalProperties: false,
}
