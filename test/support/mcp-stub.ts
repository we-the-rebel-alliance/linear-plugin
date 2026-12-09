/**
 * The transport the loopback MCP servers in this folder share: a Streamable-HTTP endpoint that answers JSON-RPC
 * `initialize`, `tools/list`, `tools/call` and `ping`, and records the tools it was asked to run. Each fake supplies
 * only its own tool list and its own answer for a tool, so the HTTP and JSON-RPC framing is written once.
 *
 * It needs no OAuth, so a host test can sign an account in to it.
 */
import { createServer, type IncomingMessage } from "node:http"
import type { AddressInfo } from "node:net"

/** One JSON-RPC message, as the host sends it. */
export interface McpMessage {
  readonly jsonrpc: "2.0"
  readonly id?: number | string
  readonly method: string
  readonly params?: { readonly protocolVersion?: string; readonly name?: string; readonly arguments?: Readonly<Record<string, unknown>> }
}

/** One tool the fake lists: a name, a description and its JSON input schema. */
export interface McpTool {
  readonly name: string
  readonly description: string
  readonly inputSchema: Readonly<Record<string, unknown>>
}

/** What one fake's `tools/call` answers for a tool, or undefined when it holds no such tool. */
export type McpAnswer = (tool: string, args: Readonly<Record<string, unknown>>) => unknown

/** A running fake server: the endpoint the host points at, the tools called in order, and its close. */
export interface McpStub {
  /** The MCP endpoint the host's `mcp.servers` config points at. */
  readonly url: string
  /** Tool names called, in order. */
  readonly calls: string[]
  close(): Promise<void>
}

/** Serve one fake over a fresh loopback port, and return what a host test needs to drive it. */
export async function startMcpStub(tools: readonly McpTool[], answerTool: McpAnswer): Promise<McpStub> {
  const calls: string[] = []
  const answer = (message: McpMessage) => {
    const reply = (result: unknown) => ({ jsonrpc: "2.0", id: message.id, result })
    switch (message.method) {
      case "initialize":
        return reply({ protocolVersion: message.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake-linear", version: "0.0.0" } })
      case "tools/list":
        return reply({ tools })
      case "tools/call": {
        const tool = message.params?.name ?? ""
        calls.push(tool)
        const answer = answerTool(tool, message.params?.arguments ?? {})
        if (answer === undefined) return reply({ content: [{ type: "text", text: `the fake has no ${tool} tool` }], isError: true })
        return reply({ content: [{ type: "text", text: JSON.stringify(answer) }], structuredContent: answer })
      }
      case "ping":
        return reply({})
      default:
        return { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: `Method not found: ${message.method}` } }
    }
  }
  const server = createServer(async (request, response) => {
    if (request.method !== "POST") return void response.writeHead(405, { allow: "POST" }).end()
    const body = JSON.parse(await read(request)) as McpMessage | readonly McpMessage[]
    const messages = Array.isArray(body) ? body : [body]
    const replies = messages.filter((message) => message.id !== undefined).map(answer)
    if (replies.length === 0) return void response.writeHead(202).end()
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(Array.isArray(body) ? replies : replies[0]))
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    calls,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

async function read(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString("utf8")
}
