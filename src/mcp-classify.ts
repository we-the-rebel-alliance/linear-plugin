/**
 * Per-call classification for Linear's vendor MCP tools.
 *
 * `UpdateDocument` changes who can read a document when `workspace` is set, so it is classified as `share` and asks
 * every time.
 */
import type { McpCallClassification } from "@we-the-rebel-alliance/plugin-contract/register"

/** Classify one Linear MCP tool call from its tool name and raw input. */
export function classifyLinearMcpCall(toolName: string, input: unknown): McpCallClassification | undefined {
  if (toolName !== "UpdateDocument") return undefined
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined
  const workspace = (input as Record<string, unknown>)["workspace"]
  if (workspace === true || (typeof workspace === "string" && workspace.trim() !== "") || (typeof workspace === "object" && workspace !== null)) {
    return { class: "share", forced: true }
  }
  return undefined
}
