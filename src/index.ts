/**
 * The plugin's one entry: `Plugin.define({ id, setup })`, the host gate, the accounts, the quiet skills surface and
 * one `register` call.
 *
 * `register` wires doors 1 to 3 from `handlers` (including `accounts_add` and `accounts_remove`), resolves live
 * accounts, generates the access rules, builds the bus and installs the shared MCP action allowance.
 * `createQuietSurface` keeps the package's `skills/` files unregistered until at least one account is ready. For a
 * vendor tool that belongs to a declared action, the guard asks every time while allowing only the inner vendor call of
 * an in-flight commit without a second question.
 */
import { randomUUID } from "node:crypto"
import { Plugin } from "@opencode/plugin"
import { accessLevel } from "@we-the-rebel-alliance/plugin-contract/access"
import {
  accountName,
  accountsOf,
  accountStatuses,
  createQuietSurface,
  hasConnectedAccount,
  type AccountSignal,
  type QuietSurface,
} from "@we-the-rebel-alliance/plugin-contract/accounts"
import { SourceError } from "@we-the-rebel-alliance/plugin-contract/events"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import {
  assertHost,
  createMcpActionAllowance,
  refusal,
  register,
  RegisterError,
  type McpActionAllowance,
  type McpActionRouteInput,
  type MethodCall,
} from "@we-the-rebel-alliance/plugin-contract/register"
import { createLinearAccounts, revokeMcpAccount } from "./accounts.ts"
import { announceStatus } from "./handlers/status.ts"
import { handlersFor, type PluginServer } from "./handlers/index.ts"
import { manifest, packageName, version } from "./manifest.ts"
import { classifyLinearMcpCall } from "./mcp-classify.ts"
import { RAW_WRITE_ROUTES } from "./mcp-routes.ts"
import { createOwnerStore } from "./owners.ts"
import { createProvider, createToolRead } from "./provider/client.ts"
import { readSkills, registerSkills } from "./skills.ts"

/** Keep the shared MCP action allowance aligned with dynamically added or removed account aliases. */
function createDynamicMcpAllowance(
  plugin: string,
  getAliases: () => readonly string[],
  currentManifest: Manifest,
  routes: Readonly<Record<string, McpActionRouteInput>>,
): McpActionAllowance {
  let cachedKey = ""
  let cached = createMcpActionAllowance({ plugin, aliases: getAliases(), manifest: currentManifest, routes })
  const current = (): McpActionAllowance => {
    const aliases = [...getAliases()]
    const key = aliases.join("\0")
    if (key !== cachedKey) {
      cachedKey = key
      cached = createMcpActionAllowance({ plugin, aliases, manifest: currentManifest, routes })
    }
    return cached
  }
  return {
    dispatch: (callId, action) => current().dispatch(callId, action),
    allows: (callId, action) => current().allows(callId, action),
    routeFor: (actionOrTool) => current().routeFor(actionOrTool),
    get actions() {
      return current().actions
    },
  }
}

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
    const accounts = await createLinearAccounts(context, manifest, options)
    const problems = [...accounts.registration.problems]
    const owners = createOwnerStore()
    const allowance = createDynamicMcpAllowance(manifest.plugin.name, () => accounts.aliases(), manifest, RAW_WRITE_ROUTES)
    const provider = createProvider({
      plugin: manifest.plugin.name,
      package: packageName,
      read: createToolRead({ plugin: manifest.plugin.name, tools: context.tool, allowance }),
      onOwner: (alias, owner) => owners.set(alias, owner),
    })

    const listServers = async (): Promise<readonly PluginServer[]> => (await context.mcp.list()).data.map((server) => ({ name: server.name, status: server.status }))
    const isAnyConnected = async (): Promise<boolean> => {
      try {
        const listed = await listServers()
        const byName = new Map(listed.map((server) => [server.name, server]))
        const signals: Record<string, AccountSignal> = {}
        const profiles = accounts.profiles()
        for (const account of profiles) {
          const server = byName.get(accountName(manifest.plugin.name, account.alias))
          signals[account.alias] = server?.status.status === "connected" ? { state: "ready" } : { state: "needs_sign_in" }
        }
        return hasConnectedAccount(accountStatuses(profiles, signals))
      } catch {
        return false
      }
    }

    let skillSurface: QuietSurface | undefined
    try {
      skillSurface = await createQuietSurface({
        connected: await isAnyConnected(),
        register: async () => {
          const reg = await registerSkills(context, skills)
          return () => reg.dispose()
        },
      })
      const activeSkillSurface = skillSurface
      const refreshSkillSurface = async (): Promise<void> => {
        await activeSkillSurface.setConnected(await isAnyConnected())
      }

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
        get accounts() {
          return accounts.profiles()
        },
        accountName: (alias) => accountName(manifest.plugin.name, alias),
        provider,
        clock: Date.now,
        servers: listServers,
        problems: () => problems,
        onStatuses: async (statuses) => {
          await activeSkillSurface.setConnected(hasConnectedAccount(statuses))
        },
        addAccount: (input) => accounts.manager.add(input),
        removeAccount: (input) => accounts.manager.remove(input),
        onAccountsChanged: refreshSkillSurface,
        revokeAccount: async (alias, signal) => {
          if (signal.aborted) {
            throw new SourceError({
              code: "UNAVAILABLE",
              what: "the revoke was cancelled before clearing the sign-in",
              next: "Try again.",
            })
          }
          const revoked = await revokeMcpAccount(context, accountName(manifest.plugin.name, alias))
          if (revoked) await refreshSkillSurface()
          return revoked
        },
        confirmWorkspaceDocument,
        owners,
      })

      // The stock host provides no grant verifier and this plugin wires none, so RPC action grants fail closed.
      // The guarded offline tests inject a synthetic verifier into `register` to exercise the grant path.
      const registration = await register(context, manifest, handlers, {
        telemetry: { version },
        mcpGuard: { actions: allowance, classifyMcpCall: classifyLinearMcpCall },
        getAccounts: () => accounts.profiles(),
      })
      await announceStatus(registration.bus, problems)
      return async () => {
        await activeSkillSurface.dispose()
        await registration.dispose()
        await workspaceAskHook.dispose()
      }
    } catch (error) {
      await skillSurface?.dispose()
      throw error
    }
  },
})
