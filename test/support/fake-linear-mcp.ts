/**
 * A loopback Streamable-HTTP MCP server that answers the four Linear reads `events_list` makes, with one invented
 * workspace, person, issue and notification. It needs no OAuth, so a host test can sign an account in to it.
 *
 * The answers have the shapes Linear's server gives; `test/support/handlers.ts` has the same invented account for the
 * handler tests. `events_list` reads `get_workspace`, `get_user`, `list_issues` and `get_notifications`. The transport
 * is `./mcp-stub.ts`.
 */
import { startMcpStub, type McpStub, type McpTool } from "./mcp-stub.ts"

const TOOLS: readonly McpTool[] = [
  { name: "get_workspace", description: "The signed-in workspace", inputSchema: { type: "object", properties: {} } },
  { name: "get_user", description: "One person", inputSchema: { type: "object", properties: { query: { type: "string" } } } },
  { name: "list_issues", description: "Issues", inputSchema: { type: "object", properties: {} } },
  { name: "get_notifications", description: "Notifications", inputSchema: { type: "object", properties: {} } },
]

const WORKSPACE = { id: "ws-example", urlKey: "example", name: "Example" }
const USER = { id: "U-ADA", name: "Ada Lane", email: "ada@example.com" }
const ISSUE = {
  id: "ENG-1",
  uuid: "issue-1",
  title: "Queue migration",
  description: "The queue migration is on for Thursday.",
  url: "https://linear.app/example/issue/ENG-1/queue-migration",
  updatedAt: "2026-11-24T10:00:00.000Z",
  status: "In Progress",
  statusType: "started",
  priority: { name: "High" },
  labels: [{ name: "infra" }],
  assignee: { id: "U-ADA", name: "Ada Lane" },
  assigneeId: "U-ADA",
  createdBy: { id: "U-KAI", name: "Kai Mensah" },
  createdById: "U-KAI",
}
const NOTIFICATION = {
  id: "n-1",
  type: "issueMention",
  createdAt: "2026-11-24T11:00:00.000Z",
  issue: { id: "uuid-1", identifier: "ENG-1", title: "Queue migration", uuid: "issue-1", url: "https://linear.app/example/issue/ENG-1/queue-migration" },
  actor: { id: "U-KAI", name: "Kai Mensah" },
  subtitle: "Kai mentioned you",
}

/** The answers the four reads give, or undefined for a tool this fake does not hold. */
function answerFor(tool: string): unknown {
  if (tool === "get_workspace") return WORKSPACE
  if (tool === "get_user") return USER
  if (tool === "list_issues") return { issues: [ISSUE], hasNextPage: false }
  if (tool === "get_notifications") return { notifications: [NOTIFICATION], hasNextPage: false }
  return undefined
}

/** Start the fake; a tool outside the four is answered with `isError`. */
export function startFakeLinearMcp(): Promise<McpStub> {
  return startMcpStub(TOOLS, (tool) => answerFor(tool))
}
