/**
 * The plugin's one entry: `Plugin.define({ id, setup })`, the host gate, the accounts, the skills and one `register`
 * call.
 *
 * `register` wires doors 1 to 3 from `handlers`, resolves accounts, generates the access rules, builds the bus and
 * installs the shared MCP action allowance. `registerSkills` adds the package's `skills/` files, which OpenCode does
 * not discover on its own. For a vendor tool that belongs to a declared action, the guard asks every time while
 * allowing only the inner vendor call of an in-flight commit without a second question.
 */
import { randomUUID } from "node:crypto"
import { Plugin } from "@opencode/plugin"
import { accessLevel } from "@we-the-rebel-alliance/plugin-contract/access"
import { accountName, accountsOf } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { SourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import { assertHost, createMcpActionAllowance, refusal, register, RegisterError, type MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { registerMcpAccounts, revokeMcpAccount } from "./accounts.ts"
import { announceStatus } from "./handlers/status.ts"
import { handlersFor } from "./handlers/index.ts"
import { manifest, packageName, version } from "./manifest.ts"
import { classifyLinearMcpCall } from "./mcp-classify.ts"
import { RAW_WRITE_ROUTES } from "./mcp-routes.ts"
import { createProvider, createToolRead } from "./provider/client.ts"
import { readSkills, registerSkills } from "./skills.ts"

export default Plugin.define({
  id: manifest.plugin.name,
  async setup(context) {
    assertHost(context, manifest)
    // Check every skill before anything registers, so a malformed file fails setup with one clear error.
    const skills = readSkills()

    const options = context.options ?? {}
    const plan = accountsOf(manifest, options)
    if (!plan.ok) throw new Error(`OPTIONS_INVALID: ${plan.problems.join("; ")}. Next step: fix the plugin's accounts option.`)
    const level = accessLevel(options)
    if (!level.ok) throw new Error(`OPTIONS_INVALID: ${level.problems.join("; ")}. Next step: fix the plugin's access option.`)

    // The vendor's MCP server holds the credentials: one server per alias, named linear or linear-<alias>.
    const accounts = await registerMcpAccounts(context, manifest, options)
    const problems = [...accounts.problems]
    const aliases = plan.value.accounts.map((account) => account.alias)
    const allowance = createMcpActionAllowance({ plugin: manifest.plugin.name, aliases, manifest, routes: RAW_WRITE_ROUTES })
    const provider = createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: createToolRead({ plugin: manifest.plugin.name, tools: context.tool, allowance }),
    })

    // A workspace document is visible to every member, so its commit asks every time even under `allow *`, while a
    // private document keeps the normal `write` rules. `ask-changes` and RPC already force a fresh question.
    const workspaceAskIds = new Set<string>()
    const workspaceAskAction = `${manifest.plugin.name}.commit_document_save`
    const workspaceAskHook = await context.permission.hook("evaluate", (event) => {
      if (event.action !== workspaceAskAction || event.effect === "deny") return
      const id = event.source?.id
      if (id === undefined || !workspaceAskIds.has(id)) return
      event.effect = "ask"
      const metadata = event.metadata
      if (metadata !== undefined && typeof metadata === "object" && !Array.isArray(metadata)) {
        try {
          metadata["required"] = true
        } catch {
          // Frozen metadata cannot be mutated here; assert already supplies required: true.
        }
      }
    })
    const confirmWorkspaceDocument = async (call: MethodCall, details: { readonly account: string; readonly title: string }): Promise<void> => {
      if (call.door === "rpc" || level.value === "ask-changes") return
      const askId = `call_${randomUUID()}`
      workspaceAskIds.add(askId)
      try {
        await context.permission.assert({
          sessionID: call.sessionID,
          ...(call.agent === undefined ? {} : { agent: call.agent }),
          action: workspaceAskAction,
          resources: [`${details.account}:*`],
          metadata: {
            required: true,
            input: {
              account: details.account,
              scope: "workspace",
              title: details.title,
              changes: [`Save a document titled "${details.title}" at the top level of the workspace, where every member can see it.`],
            },
          },
          source: { type: "tool", messageID: call.messageID, id: askId },
        })
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        throw new RegisterError(
          refusal("PERMISSION_DENIED", `saving the workspace document was declined: ${reason}`, "Do not ask again or try another tool for the same change."),
        )
      } finally {
        workspaceAskIds.delete(askId)
      }
    }

    const handlers = handlersFor({
      manifest,
      plugin: manifest.plugin.name,
      version,
      hostVersion: context.app.version,
      accounts: plan.value.accounts,
      accountName: (alias) => accountName(manifest.plugin.name, alias),
      provider,
      clock: Date.now,
      servers: async () => (await context.mcp.list()).data.map((server) => ({ name: server.name, status: server.status })),
      problems: () => problems,
      revokeAccount: async (alias, signal) => {
        if (signal.aborted) {
          throw new SourceError({
            code: "UNAVAILABLE",
            what: "the revoke was cancelled before clearing the sign-in",
            next: "Try again.",
          })
        }
        return revokeMcpAccount(context, accountName(manifest.plugin.name, alias))
      },
      confirmWorkspaceDocument,
    })

    // The stock host provides no grant verifier and this plugin wires none, so RPC action grants fail closed.
    // The guarded offline tests inject a synthetic verifier into `register` to exercise the grant path.
    const registration = await register(context, manifest, handlers, {
      telemetry: { version },
      mcpGuard: { actions: allowance, classifyMcpCall: classifyLinearMcpCall },
    })
    const skillRegistration = await registerSkills(context, skills)
    await announceStatus(registration.bus, problems)
    return async () => {
      await skillRegistration.dispose()
      await registration.dispose()
      await workspaceAskHook.dispose()
    }
  },
})
