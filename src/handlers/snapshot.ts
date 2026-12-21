/**
 * The shapes the three snapshot handlers share: the contract's `inbox` and `table` outputs inside the snapshot envelope
 * that a collector reads, and the one input each takes.
 */
import { outputValidator } from "@we-the-rebel-alliance/plugin-contract/outputs"
import type { JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"

/** The contract's answer schema for one output, or a failure at import when the registry no longer holds it. */
function outputSchema(name: "inbox" | "table"): JsonSchema {
  const schema = outputValidator(name)?.jsonSchema()
  if (schema === undefined) throw new Error(`the contract has no ${name} output`)
  return schema
}

/** The contract's `inbox` output. */
export const INBOX_OUTPUT = outputSchema("inbox")

/** The contract's `table` output. */
export const TABLE_OUTPUT = outputSchema("table")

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
  properties: { source: { type: "string", description: "The source to read: notifications, projects or cycles." } },
  additionalProperties: false,
}
