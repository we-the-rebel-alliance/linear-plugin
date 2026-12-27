/**
 * A loopback Streamable-HTTP MCP server that answers the three live Linear reads `events_list` makes, with one invented
 * workspace, person, issue and notification. It needs no OAuth, so a host test can sign an account in to it.
 *
 * The answers have the shapes Linear's live server gives; `test/support/handlers.ts` has the same invented account for
 * the handler tests. `events_list` reads `GetCurrentUser`, `ListIssues` and `ListInboxNotifications`.
 */
import { createServer, type IncomingMessage } from "node:http"
import type { AddressInfo } from "node:net"

interface Message {
  readonly jsonrpc: "2.0"
  readonly id?: number | string
  readonly method: string
  readonly params?: { readonly protocolVersion?: string; readonly name?: string; readonly arguments?: Readonly<Record<string, unknown>> }
}

const TOOLS = [
  { name: "GetCurrentUser", description: "The signed-in user", inputSchema: { type: "object", properties: {} } },
  { name: "ListIssues", description: "Issues", inputSchema: { type: "object", properties: {} } },
  { name: "ListInboxNotifications", description: "Notifications", inputSchema: { type: "object", properties: {} } },
]

const USER = {
  id: "00000000-0000-4000-8000-0000000000ad",
  name: "Ada Lane",
  displayName: "ada.lane",
  email: "ada@example.com",
  url: "https://linear.app/example/profiles/ada.lane",
  organization: { id: "ws-example", name: "Example", slug: "example", url: "https://linear.app/example" },
}
const ISSUE = {
  id: "00000000-0000-4000-8000-000000000001",
  identifier: "ENG-1",
  team: { id: "team-eng", key: "ENG", name: "Engineering" },
  title: "Queue migration",
  description: "The queue migration is on for Thursday.",
  url: "https://linear.app/example/issue/ENG-1/queue-migration",
  updatedAt: "2026-11-24T10:00:00.000Z",
  status: "In Progress",
  statusType: "started",
  priority: "High",
  labels: [{ id: "label-infra", name: "infra" }],
  assignee: { id: "00000000-0000-4000-8000-0000000000ad", name: "Ada Lane" },
  creator: { id: "00000000-0000-4000-8000-0000000000ab", name: "Kai Mensah" },
}
const NOTIFICATION = {
  id: "n-1",
  type: "issueMention",
  category: "mentions",
  createdAt: "2026-11-24T11:00:00.000Z",
  title: "ENG-1: Queue migration",
  subtitle: "Kai Mensah mentioned you",
  isUnread: true,
  isPriority: false,
  url: "https://linear.app/example/issue/ENG-1/queue-migration",
  inboxUrl: "https://linear.app/example/issue/ENG-1/notification/n-1",
  subject: { id: "00000000-0000-4000-8000-000000000001", type: "Issue", identifier: "ENG-1", title: "Queue migration", team: { id: "team-eng", key: "ENG", name: "Engineering" } },
}

const ANSWERS: Readonly<Record<string, unknown>> = {
  GetCurrentUser: { user: USER },
  ListIssues: { totalCount: 1, page: { offset: 0, count: 1, hasMore: false }, issues: [ISSUE] },
  ListInboxNotifications: { page: { offset: 0, count: 1, hasMore: false }, notifications: [NOTIFICATION] },
}

export interface FakeLinearMcp {
  /** The MCP endpoint the host's `mcp.servers` config points at. */
  readonly url: string
  /** Tool names called, in order. */
  readonly calls: string[]
  close(): Promise<void>
}

export async function startFakeLinearMcp(): Promise<FakeLinearMcp> {
  const calls: string[] = []
  const answer = (message: Message) => {
    const reply = (result: unknown) => ({ jsonrpc: "2.0", id: message.id, result })
    switch (message.method) {
      case "initialize":
        return reply({ protocolVersion: message.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake-linear", version: "0.0.0" } })
      case "tools/list":
        return reply({ tools: TOOLS })
      case "tools/call": {
        const tool = message.params?.name ?? ""
        calls.push(tool)
        const answer = ANSWERS[tool]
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
    const body = JSON.parse(await read(request)) as Message | readonly Message[]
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
