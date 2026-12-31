/**
 * A loopback Streamable-HTTP MCP server with stateful issue labels for the real host test. It answers the tools one
 * label edit uses, records every tool call, keeps the issue's other labels on an add operation and invents its one
 * workspace, user, issue and labels.
 */
import { createServer, type IncomingMessage } from "node:http"
import type { AddressInfo } from "node:net"

interface Message {
  readonly jsonrpc: "2.0"
  readonly id?: number | string
  readonly method: string
  readonly params?: { readonly protocolVersion?: string; readonly name?: string; readonly arguments?: Readonly<Record<string, unknown>> }
}

export const LABEL_ALPHA = "10000000-0000-4000-8000-0000000000a1"
export const LABEL_BETA = "10000000-0000-4000-8000-0000000000b2"
export const LABEL_GAMMA = "10000000-0000-4000-8000-0000000000c3"

const ISSUE_ID = "00000000-0000-4000-8000-000000000001"
const LABELS: Readonly<Record<string, string>> = { [LABEL_ALPHA]: "alpha", [LABEL_BETA]: "beta", [LABEL_GAMMA]: "triage" }

const TOOLS = ["GetCurrentUser", "ListIssues", "ListInboxNotifications", "RetrieveEntities", "UpdateIssue"].map((name) => ({
  name,
  description: name,
  inputSchema: { type: "object", properties: {} },
}))

const USER = {
  id: "00000000-0000-4000-8000-0000000000ad",
  name: "Ada Lane",
  displayName: "ada.lane",
  email: "ada@example.test",
  url: "https://linear.app/example/profiles/ada.lane",
  organization: { id: "ws-example", name: "Example", slug: "example", url: "https://linear.app/example" },
}

export interface FakeLabelMcp {
  readonly url: string
  readonly calls: { readonly tool: string; readonly input: Readonly<Record<string, unknown>> }[]
  labels(): readonly string[]
  close(): Promise<void>
}

export async function startFakeLabelMcp(): Promise<FakeLabelMcp> {
  const calls: { readonly tool: string; readonly input: Readonly<Record<string, unknown>> }[] = []
  let issueLabels = [LABEL_ALPHA, LABEL_BETA]
  let updatedAt = "2026-11-24T10:00:00.000Z"
  const issue = (): Record<string, unknown> => ({
    id: ISSUE_ID,
    identifier: "ENG-1",
    team: { id: "team-eng", key: "ENG", name: "Engineering" },
    title: "Queue migration",
    description: "The queue migration is on for Thursday.",
    url: "https://linear.app/example/issue/ENG-1/queue-migration",
    updatedAt,
    status: "In Progress",
    statusType: "started",
    priority: "High",
    labels: issueLabels.map((id) => ({ id, name: LABELS[id] ?? id })),
    assignee: { id: USER.id, name: USER.name },
    creator: { id: USER.id, name: USER.name },
  })
  const answerTool = (name: string, input: Readonly<Record<string, unknown>>): unknown => {
    if (name === "GetCurrentUser") return { user: USER }
    if (name === "ListIssues") return { totalCount: 1, page: { offset: 0, count: 1, hasMore: false }, issues: [issue()] }
    if (name === "ListInboxNotifications") return { totalCount: 0, page: { offset: 0, count: 0, hasMore: false }, notifications: [] }
    if (name === "RetrieveEntities") return { entities: [{ type: "Issue", entityName: "Issue", id: ISSUE_ID, identifier: "ENG-1" }] }
    if (name === "UpdateIssue") {
      const delta = Array.isArray(input["labels"]) ? (input["labels"] as readonly Record<string, unknown>[]) : []
      const next = [...issueLabels]
      for (const operation of delta) {
        const type = operation["type"]
        const ids = Array.isArray(operation["ids"]) ? (operation["ids"] as readonly string[]) : []
        if (type === "remove") for (const id of ids) {
          const index = next.indexOf(id)
          if (index !== -1) next.splice(index, 1)
        }
        if (type === "add") for (const id of ids) if (!next.includes(id)) next.push(id)
      }
      issueLabels = next
      updatedAt = "2026-11-25T08:01:00.000Z"
      return { id: ISSUE_ID, identifier: "ENG-1", url: "https://linear.app/example/issue/ENG-1/queue-migration" }
    }
    return undefined
  }
  const answer = (message: Message) => {
    const reply = (result: unknown) => ({ jsonrpc: "2.0", id: message.id, result })
    switch (message.method) {
      case "initialize":
        return reply({ protocolVersion: message.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake-linear", version: "0.0.0" } })
      case "tools/list":
        return reply({ tools: TOOLS })
      case "tools/call": {
        const tool = message.params?.name ?? ""
        const input = message.params?.arguments ?? {}
        calls.push({ tool, input: structuredClone(input) })
        const result = answerTool(tool, input)
        if (result === undefined) return reply({ content: [{ type: "text", text: `the fake has no ${tool} tool` }], isError: true })
        return reply({ content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result })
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
    labels: () => [...issueLabels],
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
