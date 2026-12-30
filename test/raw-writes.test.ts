/**
 * The shared raw-write allowance: direct calls to raw Linear mutation tools that duplicate declared actions are
 * routed to those actions, while the matched inner call of an in-flight action commit is allowed under a fresh
 * `call_<uuid>` dispatch id.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { toolAction } from "@we-the-rebel-alliance/plugin-contract/access"
import { createMcpActionAllowance } from "@we-the-rebel-alliance/plugin-contract/register"
import { manifest } from "../src/manifest.ts"
import { GUARDED_RAW_WRITES, RAW_WRITE_ROUTES } from "../src/mcp-routes.ts"
import { createToolRead, type ToolCall, type ToolEntry } from "../src/provider/client.ts"

const actionFor = (alias: string, tool: string): string => toolAction(alias === "default" ? "linear" : `linear-${alias}`, tool)

const allowanceFor = (aliases: readonly string[]) =>
  createMcpActionAllowance({ plugin: manifest.plugin.name, aliases, manifest, routes: RAW_WRITE_ROUTES })

const call: ToolCall = {
  sessionID: "ses_test",
  agent: "build",
  messageID: "msg_test",
  id: "call_outer",
  signal: new AbortController().signal,
  progress: async () => undefined,
}

test("guards only the raw Linear mutation tools the declared actions duplicate", () => {
  assert.deepEqual([...GUARDED_RAW_WRITES].sort(), [
    "CreateDocument",
    "CreateIssue",
    "CreateIssueLabel",
    "CreateProject",
    "CreateProjectMilestone",
    "CreateProjectUpdate",
    "DeleteIssue",
    "PostComment",
    "SetReminder",
    "UpdateInboxNotification",
    "UpdateIssue",
    "UpdateProject",
  ])
})

test("routes a raw write on every alias and leaves reads, other mutations and declared action methods alone", () => {
  const allowance = allowanceFor(["default", "work", "personal"])
  for (const alias of ["default", "work", "personal"]) {
    for (const tool of GUARDED_RAW_WRITES) {
      const action = actionFor(alias, tool)
      assert.equal(allowance.actions.includes(action), true)
      assert.notEqual(allowance.routeFor(action), undefined)
      assert.equal(allowance.allows("call_direct", action), false)
    }
  }
  for (const tool of ["ListIssues", "RetrieveEntities", "DeleteComment", "EditComment", "CreateInitiative", "UpdateCycle", "ReportMissingFeature"]) {
    assert.equal(allowance.routeFor(actionFor("work", tool)), undefined)
  }
  assert.equal(allowance.routeFor("linear.commit_comment"), undefined)
  assert.equal(allowance.routeFor("linear.plan_comment"), undefined)
  assert.deepEqual(allowance.routeFor(actionFor("work", "PostComment")), { plan: "plan_comment", commit: "commit_comment" })
  assert.deepEqual(allowance.routeFor(actionFor("work", "UpdateIssue")), {
    guidance: "plan_issue_update, then commit_issue_update, or plan_issue_share, then commit_issue_share",
  })
})

test("allows only the matched inner call while its action commit is in flight", () => {
  const allowance = allowanceFor(["work", "personal"])
  const expected = actionFor("work", "PostComment")
  const wrongTool = actionFor("work", "UpdateIssue")
  const wrongAlias = actionFor("personal", "PostComment")
  const release = allowance.dispatch("call_inner", expected)
  assert.equal(allowance.allows("call_inner", expected), true)
  assert.equal(allowance.allows("call_inner", wrongTool), false)
  assert.equal(allowance.allows("call_inner", wrongAlias), false)
  release()
  assert.equal(allowance.allows("call_inner", expected), false)
})

test("a declared commit's tool call runs under a fresh call_<uuid> id and releases the allowance", async () => {
  const allowance = allowanceFor(["work"])
  const action = actionFor("work", "PostComment")
  let seen = ""
  const entry: ToolEntry = {
    id: action,
    execute: async (_input, context) => {
      const contextID = (context as { readonly id?: string | undefined }).id ?? ""
      seen = contextID
      assert.equal(allowance.allows("call_outer", action), false)
      assert.equal(allowance.allows(contextID, action), true)
      return { output: { id: "c-1" } }
    },
  }
  const read = createToolRead({
    plugin: "linear",
    tools: { list: async () => [entry] },
    allowance,
  })
  assert.deepEqual(await read("work", "PostComment", {}, call), { id: "c-1" })
  assert.match(seen, /^call_[0-9a-f-]{36}$/)
  assert.notEqual(seen, "call_outer")
  assert.equal(allowance.allows(seen, action), false)
})
