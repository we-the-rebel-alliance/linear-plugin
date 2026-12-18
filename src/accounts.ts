/**
 * The account wiring for the `mcp` mechanism: one Linear MCP server per alias, through the contract's `accounts`
 * module.
 *
 * OpenCode holds the credentials and keys OAuth per MCP server. Every server points at Linear's one MCP endpoint; the
 * server name, `linear` for `default` and `linear-<alias>` otherwise, is what keeps two workspaces' sign-ins apart.
 */
import type { Mcp, Plugin } from "@opencode/plugin"
import { registerAccounts, type AccountsRegistration } from "@we-the-rebel-alliance/plugin-contract/accounts"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { oauthRedirectFrom, type OAuthRedirect } from "./oauth.ts"
import { MCP_URL } from "./provider/client.ts"

/** The context part registration needs: the two transforms a plugin's setup context has. */
export type AccountsContext = Pick<Plugin.Context, "integration" | "mcp">

/** OpenCode 2.5.1's remote server config, so the `oauth` shape below is checked against the host's own types. */
type RemoteConfig = Extract<Mcp.ServerConfig, { type: "remote" }>

/** The scopes a Linear sign-in asks for: Linear's own read and write pair, which the MCP server advertises. */
const OAUTH_SCOPE = "read write"

/**
 * Every alias's server: Linear's one endpoint, with OAuth. The contract names it `linear` or `linear-<alias>`, which
 * is what keeps two workspaces' sign-ins apart.
 *
 * `oauth` is an OAuth config, never `true`: the host decodes this with `Mcp.RemoteConfig`, whose `oauth` is
 * `OAuthConfig | false | undefined`, so `oauth: true` is refused and the server never reaches `mcp.list`.
 *
 * `redirect_uri` and `callback_port` are forwarded only when the person set them. A sign-in with neither keeps OpenCode's
 * own loopback callback and Linear's client ID metadata document available, so a managed deployment signs in with no
 * redirect written anywhere.
 */
export function serverConfig(oauth?: OAuthRedirect): RemoteConfig {
  return {
    type: "remote",
    url: MCP_URL,
    oauth: {
      scope: OAUTH_SCOPE,
      ...(oauth === undefined ? {} : { redirect_uri: oauth.redirectUri, callback_port: oauth.callbackPort }),
    },
  }
}

/** The aliases the options declare, in their order, or an empty list when they declare none. */
function aliasesOf(options: Readonly<Record<string, unknown>>): readonly string[] {
  const accounts = options["accounts"]
  return typeof accounts === "object" && accounts !== null && !Array.isArray(accounts) ? Object.keys(accounts) : []
}

/**
 * Register one MCP server per alias and return what was registered, with any problem for `status`. An `oauth` pair that
 * is not a usable redirect is refused before anything registers, so a bad value leaves no half-configured server
 * behind. A profile key the manifest does not declare is refused by the contract before this runs.
 */
export function registerMcpAccounts(
  context: AccountsContext,
  manifest: Manifest,
  options: Readonly<Record<string, unknown>>,
): Promise<AccountsRegistration> {
  // Read every alias's redirect before registering, so one bad value registers no server at all.
  const redirects = new Map<string, OAuthRedirect | undefined>()
  try {
    for (const alias of aliasesOf(options)) redirects.set(alias, oauthRedirectFrom(options, alias))
  } catch (error) {
    return Promise.resolve({ mechanism: "mcp", accounts: [], problems: [error instanceof Error ? error.message : String(error)] })
  }
  return registerAccounts(context, {
    manifest,
    options,
    server: (account) => serverConfig(redirects.has(account.alias) ? redirects.get(account.alias) : oauthRedirectFrom(options, account.alias)),
  })
}
