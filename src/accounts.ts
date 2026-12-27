/**
 * The account wiring for the `mcp` mechanism: one Linear MCP server per alias, through the contract's `accounts`
 * module.
 *
 * OpenCode holds the credentials and keys OAuth per MCP server. Every server points at Linear's one MCP endpoint; the
 * server name, `linear` for `default` and `linear-<alias>` otherwise, is what keeps two workspaces' sign-ins apart.
 * Dynamic accounts are persisted in `ctx.storage` under `accounts.dynamic.v1` and managed without a plugin restart.
 */
import type { Mcp, Plugin } from "@opencode/plugin"
import {
  accountName,
  accountsOf,
  createDynamicAccountsManager,
  registerAccounts,
  type AccountProfile,
  type AccountStorage,
  type AccountsRegistration,
  type DynamicAccountsManager,
} from "@we-the-rebel-alliance/plugin-contract/accounts"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { oauthConfigFor, parseOAuthOptions, type LinearOAuthSettings } from "./oauth.ts"
import { MCP_URL } from "./provider/client.ts"

/** The context part static registration needs, with optional host reload hooks. */
export interface AccountsContext {
  readonly integration: {
    readonly transform: (callback: (editor: unknown) => void) => Promise<unknown>
    readonly reload?: (() => Promise<unknown>) | undefined
  }
  readonly mcp: {
    readonly transform: (callback: (editor: unknown) => void) => Promise<unknown>
    readonly reload?: (() => Promise<unknown>) | undefined
  }
}

/** The context part dynamic registration needs: transforms, optional reloads, and `ctx.storage`. */
export interface DynamicLinearAccountsContext extends AccountsContext {
  readonly storage: AccountStorage
}

/** OpenCode 2.6.7's remote server config, so the `oauth` shape below is checked against the host's own types. */
type RemoteConfig = Extract<Mcp.ServerConfig, { type: "remote" }>

/** Live account registration returned by `createLinearAccounts`. */
export interface LinearAccounts {
  readonly manager: DynamicAccountsManager
  readonly registration: AccountsRegistration
  profiles(): readonly AccountProfile[]
  aliases(): readonly string[]
  serverToAlias(): ReadonlyMap<string, string>
}

/**
 * Every alias's server: Linear's one endpoint, with OAuth. The contract names it `linear` or `linear-<alias>`, which
 * is what keeps two workspaces' sign-ins apart.
 *
 * `oauth` is an OAuth config, never `true`: the host decodes this with `Mcp.RemoteConfig`, whose `oauth` is
 * `OAuthConfig | false | undefined`, so `oauth: true` is refused and the server never reaches `mcp.list`.
 *
 * Linear uses OAuth with `scope`. When configured, `redirect_uri` and optional `client_id` are forwarded via
 * `openCodeOAuthConfig(checked.value)`, and optional legacy `callback_port` is preserved beside `scope`.
 * `client_secret` is always omitted.
 */
export function serverConfig(oauth?: LinearOAuthSettings): RemoteConfig {
  return {
    type: "remote",
    url: MCP_URL,
    oauth: oauthConfigFor(oauth),
  }
}

/**
 * Create and sync the dynamic accounts manager backed by `ctx.storage` (`accounts.dynamic.v1`). Validates every
 * static alias's OAuth settings (and top-level/env fallback) before registering any server so invalid options fail
 * fast without touching host entries.
 */
export async function createLinearAccounts(
  context: DynamicLinearAccountsContext,
  manifest: Manifest,
  options: Readonly<Record<string, unknown>>,
): Promise<LinearAccounts> {
  const plan = accountsOf(manifest, options)
  if (!plan.ok) {
    throw new Error(`OPTIONS_INVALID: ${plan.problems.join("; ")}. Next step: fix the plugin's accounts option.`)
  }
  const perAlias = new Map<string, LinearOAuthSettings | undefined>()
  for (const account of plan.value.accounts) {
    perAlias.set(account.alias, parseOAuthOptions(options, account.alias))
  }
  const fallbackOAuth = parseOAuthOptions(options)
  const manager = createDynamicAccountsManager(context, {
    manifest,
    options,
    server: (account, _name) => {
      if (perAlias.has(account.alias)) return serverConfig(perAlias.get(account.alias))
      const profileOAuth =
        account.profile !== undefined && Object.hasOwn(account.profile, "oauth")
          ? parseOAuthOptions({ oauth: account.profile["oauth"] }, undefined, {})
          : undefined
      return serverConfig(profileOAuth ?? fallbackOAuth)
    },
  })
  const registration = await manager.sync()
  return {
    manager,
    registration,
    profiles: () => manager.profiles(),
    aliases: () => manager.profiles().map((account) => account.alias),
    serverToAlias: () => new Map(manager.profiles().map((account) => [accountName(manifest.plugin.name, account.alias), account.alias])),
  }
}

/**
 * Register one MCP server per static alias and return what was registered, with any problem for `status`. An invalid
 * `oauth` value is refused before anything registers, leaving no half-configured server behind.
 */
export function registerMcpAccounts(
  context: AccountsContext,
  manifest: Manifest,
  options: Readonly<Record<string, unknown>>,
): Promise<AccountsRegistration> {
  const plan = accountsOf(manifest, options)
  if (!plan.ok) return Promise.resolve({ mechanism: "mcp", accounts: [], problems: plan.problems })
  const perAlias = new Map<string, LinearOAuthSettings | undefined>()
  try {
    for (const account of plan.value.accounts) {
      perAlias.set(account.alias, parseOAuthOptions(options, account.alias))
    }
  } catch (error) {
    return Promise.resolve({ mechanism: "mcp", accounts: [], problems: [error instanceof Error ? error.message : String(error)] })
  }
  return registerAccounts(context, {
    manifest,
    options,
    server: (account, _name) => serverConfig(perAlias.get(account.alias)),
  })
}

/**
 * Clear one alias's MCP sign-in state. Returns true only when an active connection was found and OpenCode accepted the
 * `needs_auth` status update; false when the server is absent, already needs a sign-in, or has no active connection.
 * A rejected list, lookup or status call propagates, so a failed clearing never reports success.
 */
export async function revokeMcpAccount(context: Pick<Plugin.Context, "mcp" | "integration">, server: string): Promise<boolean> {
  const listed = await context.mcp.list()
  const entry = listed.data.find((item) => item.name === server)
  if (entry === undefined) return false
  if (entry.status.status === "needs_auth") return false
  const integrationID = typeof entry.integrationID === "string" && entry.integrationID.trim() !== "" ? entry.integrationID : server
  const connection = await context.integration.connection.active(integrationID)
  if (connection === undefined) return false
  await context.integration.connection.status({
    integrationID,
    connection,
    status: { status: "needs_auth", message: "Linear sign-in revoked for this alias. Sign in again." },
  })
  return true
}
