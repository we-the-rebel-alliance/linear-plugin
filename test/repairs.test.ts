/**
 * Targeted checks for Linear's classified admin/delete/send tools, workspace document confirmation, and signed-in
 * user binding between preview and commit.
 */
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { evaluate, rulesFor } from "@we-the-rebel-alliance/plugin-contract/access"
import { SourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import { classifyLinearMcpCall } from "../src/mcp-classify.ts"
import { manifest, packageName } from "../src/manifest.ts"
import plugin from "../src/index.ts"
import { createProvider } from "../src/provider/client.ts"
import { callFor, fakeRead, run, runtimeFor, recordingBus } from "./support/handlers.ts"

const ADMIN_TOOLS = [
  "AddTeamMember",
  "BulkAddTeamMember",
  "RemoveTeamMember",
  "UpdateTeamMemberRole",
  "CreateTeam",
  "UpdateTeam",
  "CreateAutomation",
  "EditAutomation",
  "UpdateAutomation",
  "RunAutomation",
  "SaveReviewCriterion",
  "UpdateRiskAssessment",
] as const

const DELETE_MERGE_TOOLS = ["MergeIssueLabels", "MergeProjectLabels", "MergeInitiativeLabels"] as const

test("the 16 admin, merge-delete and Slack channel tools carry their strict classes and follow the access level", () => {
  for (const tool of ADMIN_TOOLS) assert.equal(manifest.methods[`mcp:${tool}`]?.class, "admin", tool)
  for (const tool of DELETE_MERGE_TOOLS) assert.equal(manifest.methods[`mcp:${tool}`]?.class, "delete", tool)
  assert.equal(manifest.methods["mcp:CreateProjectSlackChannel"]?.class, "send")
  for (const tool of [...ADMIN_TOOLS, ...DELETE_MERGE_TOOLS, "CreateProjectSlackChannel"]) {
    assert.equal(evaluate(rulesFor(manifest, "all", ["work"]), `linear-work_${tool}`, "*"), "allow", tool)
    assert.equal(evaluate(rulesFor(manifest, "ask-changes", ["work"]), `linear-work_${tool}`, "*"), "ask", tool)
    assert.equal(evaluate(rulesFor(manifest, "read-only", ["work"]), `linear-work_${tool}`, "*"), "deny", tool)
  }
})

test("UpdateDocument classifies as forced share only when workspace is set", () => {
  assert.deepEqual(classifyLinearMcpCall("UpdateDocument", { documentId: "d1", workspace: true }), { class: "share", forced: true })
  assert.deepEqual(classifyLinearMcpCall("UpdateDocument", { documentId: "d1", workspace: "true" }), { class: "share", forced: true })
  assert.equal(classifyLinearMcpCall("UpdateDocument", { documentId: "d1", workspace: false }), undefined)
  assert.equal(classifyLinearMcpCall("UpdateDocument", { documentId: "d1", title: "Private" }), undefined)
  assert.equal(classifyLinearMcpCall("CreateDocument", { workspace: true }), undefined)
})

test("commit refuses when the signed-in Linear user changed between preview and commit or userId is missing", async () => {
  let currentUser = "U-ACME-ADA"
  let writes = 0
  const watched = runtimeFor(undefined, {
    provider: createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: async (account, tool, input, call) => {
        if (tool === "GetCurrentUser") {
          return {
            user: {
              id: currentUser,
              name: currentUser === "U-ACME-ADA" ? "Ada Lane" : "Kai Mensah",
              organization: { id: "ws-acme", name: "Acme", slug: "acme" },
            },
          }
        }
        if (tool === "PostComment") writes++
        return fakeRead(account, tool, input, call)
      },
    }),
  })

  const preview = (await run(watched, "plan_comment", { issue: "ENG-101", body: "Signed check." })) as {
    method: string
    output: Record<string, unknown>
  }
  assert.equal(preview.output["userId"], "U-ACME-ADA")

  // A tampered plan missing userId is refused before any write.
  const { userId: _dropped, ...withoutUser } = preview.output
  await assert.rejects(
    () => run(watched, "commit_comment", {}, "work", callFor("work", { plan: { ...preview, output: withoutUser } })),
    (error: unknown) => (error as { refusal?: { code?: string } }).refusal?.code === "PLAN_INVALID",
  )
  assert.equal(writes, 0)

  // A different signed-in user at commit time is refused before any write.
  currentUser = "U-ACME-KAI"
  await assert.rejects(
    () => run(watched, "commit_comment", {}, "work", callFor("work", { plan: preview })),
    (error: unknown) => (error as { refusal?: { code?: string } }).refusal?.code === "PLAN_INVALID",
  )
  assert.equal(writes, 0)
})

test("workspace document commits ask even under allow * while private documents do not", async () => {
  const created: unknown[] = []
  const asks: { action: string; metadata?: Record<string, unknown> }[] = []
  let decline = false
  const evaluateHooks: ((event: {
    sessionID: string
    action: string
    resources: readonly string[]
    metadata?: Record<string, unknown>
    source?: { type: "tool"; messageID: string; id: string }
    effect: "allow" | "deny" | "ask"
    message?: string
  }) => void | Promise<void>)[] = []
  const tools: { id?: string; name?: string; execute: (input: unknown, ctx: unknown) => Promise<unknown> }[] = [
    {
      id: "linear_GetCurrentUser",
      execute: async () => ({
        output: { user: { id: "U-ACME-ADA", name: "Ada Lane", organization: { id: "ws-acme", name: "Acme", slug: "acme" } } },
      }),
    },
    {
      id: "linear_CreateDocument",
      execute: async (input) => {
        created.push(input)
        return { output: { id: "doc-1", url: "https://linear.app/acme/document/doc-1" } }
      },
    },
  ]

  const runPermission = async (input: {
    sessionID: string
    action: string
    resources: readonly string[]
    metadata?: Record<string, unknown>
    source?: { type: "tool"; messageID: string; id: string }
  }) => {
    // Simulate `allow *` before hooks run.
    const event: Parameters<(typeof evaluateHooks)[number]>[0] = { ...input, effect: "allow" }
    for (const hook of evaluateHooks) await hook(event)
    if (event.effect === "deny") throw new Error(event.message ?? "Permission denied")
    if (event.effect === "ask") {
      asks.push({ action: event.action, ...(event.metadata === undefined ? {} : { metadata: event.metadata }) })
      if (decline) throw new Error("User declined")
    }
  }

  const fakeContext = {
    app: { version: "2.6.7" },
    options: { access: "all" },
    location: { directory: process.cwd() },
    mcp: {
      list: async () => ({ data: [{ name: "linear", status: { status: "connected" } }] }),
      register: async () => ({ dispose: async () => undefined }),
      transform: async () => ({ dispose: async () => undefined }),
    },
    agent: {
      list: async () => ({ data: [{ name: "build", permissions: [{ action: "*", resource: "*", effect: "allow" }] }] }),
      get: async () => ({ data: { name: "build", permissions: [{ action: "*", resource: "*", effect: "allow" }] } }),
      transform: async () => ({ dispose: async () => undefined }),
    },
    session: {
      get: async () => ({ data: { id: "ses_doc", agent: "build", permission: [] } }),
    },
    permission: {
      hook: async (_name: string, fn: (typeof evaluateHooks)[number]) => {
        evaluateHooks.push(fn)
        return { dispose: async () => undefined }
      },
      assert: runPermission,
    },
    tool: {
      list: async () => tools,
      register: async (def: { id?: string; name?: string; execute: (input: unknown, ctx: unknown) => Promise<unknown> }) => {
        tools.push(def)
        return { dispose: async () => undefined }
      },
      transform: async (fn: (editor: unknown) => void) => {
        fn({
          namespace: () => undefined,
          add: (tool: (typeof tools)[number]) => {
            tools.push(tool)
          },
          list: () => tools,
          update: (id: string, mutate: (tool: (typeof tools)[number]) => void) => {
            const target = tools.find((item) => item.id === id)
            if (target !== undefined) mutate(target)
          },
        })
        return { dispose: async () => undefined }
      },
    },
    rpc: {
      register: async () => ({ dispose: async () => undefined }),
      emit: async () => undefined,
    },
    skill: {
      transform: async () => ({ dispose: async () => undefined }),
    },
    event: {
      publish: async () => undefined,
      subscribe: async function* () {},
    },
    log: () => undefined,
  }

  const stateHome = mkdtempSync(join(tmpdir(), "linear-repairs-state-"))
  const previousStateHome = process.env["XDG_STATE_HOME"]
  process.env["XDG_STATE_HOME"] = stateHome
  let dispose: Awaited<ReturnType<typeof plugin.setup>> = undefined
  try {
    dispose = await plugin.setup(fakeContext as never)
    const planTool = tools.find((item) => item.name === "plan_document_save")
    const commitTool = tools.find((item) => item.name === "commit_document_save")
    assert.ok(planTool !== undefined && commitTool !== undefined)
    const callCtx = { sessionID: "ses_doc", agent: "build", messageID: "msg_1", id: "call_1", signal: new AbortController().signal, progress: async () => undefined }

    // Private document does not ask under allow *.
    const personalPlan = (await planTool.execute({ title: "Private", content: "Secret", scope: "personal" }, callCtx)) as { output: { planId: string } }
    await commitTool.execute({ planId: personalPlan.output.planId }, callCtx)
    assert.equal(asks.length, 0, "private document should not ask under allow *")
    assert.equal(created.length, 1)

    // Workspace document asks even under allow *, and sends nothing when declined.
    decline = true
    const wsPlan = (await planTool.execute({ title: "Public notes", content: "Shared", scope: "workspace" }, callCtx)) as { output: { planId: string } }
    await assert.rejects(() => commitTool.execute({ planId: wsPlan.output.planId }, callCtx))
    assert.equal(asks.length, 1, "workspace document must ask even under allow *")
    assert.equal(asks[0]?.metadata?.["required"], true)
    assert.equal(created.length, 1, "declined workspace document must not be created")

    // When approved, workspace document is created once.
    decline = false
    const wsPlan2 = (await planTool.execute({ title: "Public notes 2", content: "Shared", scope: "workspace" }, callCtx)) as { output: { planId: string } }
    await commitTool.execute({ planId: wsPlan2.output.planId }, callCtx)
    assert.equal(asks.length, 2)
    assert.equal(created.length, 2)
  } finally {
    await dispose?.()
    if (previousStateHome === undefined) delete process.env["XDG_STATE_HOME"]
    else process.env["XDG_STATE_HOME"] = previousStateHome
    rmSync(stateHome, { recursive: true, force: true })
  }
  assert.ok(SourceError !== undefined)
})

test("status reports needs_auth without claiming renewal and pending as connecting with no account event", async () => {
  const bus = recordingBus()
  const rt = runtimeFor(undefined, {
    servers: async () => [
      { name: "linear-work", status: { status: "needs_auth" } },
      { name: "linear-personal", status: { status: "pending" } },
    ],
  })
  const answer = (await run(rt, "status", {}, "work", callFor("work", { bus }))) as {
    accounts: { alias: string; state: string; reason?: string }[]
    nextStep: string | null
  }
  const work = answer.accounts.find((a) => a.alias === "work")
  const personal = answer.accounts.find((a) => a.alias === "personal")
  assert.equal(work?.state, "needs_sign_in")
  assert.equal(work?.reason, "Linear needs a sign-in.")
  assert.equal(personal?.state, "error")
  assert.equal(personal?.reason, "the server is still connecting")
  assert.equal(bus.emitted.some((e) => e.event === "account" && e.data["account"] === "personal"), false)

  // When only pending servers are not ready, nextStep advises asking again in a few seconds.
  const onlyPendingBus = recordingBus()
  const onlyPending = runtimeFor(undefined, {
    servers: async () => [
      { name: "linear-work", status: { status: "connected" } },
      { name: "linear-personal", status: { status: "pending" } },
    ],
  })
  const pendingAnswer = (await run(
    onlyPending,
    "status",
    {},
    "work",
    callFor("work", { bus: onlyPendingBus }),
  )) as { nextStep: string | null }
  assert.equal(pendingAnswer.nextStep, "Ask again in a few seconds.")
  assert.deepEqual(onlyPendingBus.emitted, [])
})

test("src never sends a person to /connect for Linear's MCP server", async () => {
  const { readdirSync, readFileSync, statSync } = await import("node:fs")
  const { join } = await import("node:path")
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = join(dir, name)
      return statSync(full).isDirectory() ? walk(full) : full.endsWith(".ts") ? [full] : []
    })
  const hits = walk(new URL("../src", import.meta.url).pathname).filter((file) => readFileSync(file, "utf8").includes("/connect"))
  assert.deepEqual(hits, [])
})
