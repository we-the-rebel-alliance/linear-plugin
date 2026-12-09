/**
 * A loopback Streamable-HTTP MCP server for the host tests: it lists `echo`, which returns its arguments as structured
 * content, and `fail`, which answers with an upstream error (`isError`) that the host rejects. The transport is
 * `./mcp-stub.ts`.
 */
import { startMcpStub, type McpStub, type McpTool } from "./mcp-stub.ts"

const TOOLS: readonly McpTool[] = [
  { name: "echo", description: "Return the arguments it was called with", inputSchema: { type: "object", properties: { message: { type: "string" } } } },
  { name: "fail", description: "Answer with an upstream error", inputSchema: { type: "object", properties: {} } },
]

/** Start the fake; `fail` holds no answer, so the stub answers it with `isError`. */
export function startFakeMcp(): Promise<McpStub> {
  return startMcpStub(TOOLS, (tool, args) => (tool === "fail" ? undefined : { tool, arguments: args }))
}
