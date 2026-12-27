/**
 * The account wiring for the `mcp` mechanism: one Linear MCP server per alias, through the contract's `accounts`
 * module.
 *
 * OpenCode holds the credentials and keys OAuth per MCP server. Every server points at Linear's one MCP endpoint; the
 * server name, `linear` for `default` and `linear-<alias>` otherwise, is what keeps two workspaces' sign-ins apart.
 */
import type { Mcp, Plugin } from "@opencode/plugin"
import { accountsOf, registerAccounts, type AccountsRegistration } from "@we-the-rebel-alliance/plugin-contract/accounts"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { oauthRedirectFrom, type OAuthRedirect } from "./oauth.ts"
import { MCP_URL } from "./provider/client.ts"

/** The context part registration needs: the two transforms a plugin's setup context has. */
export type AccountsContext = Pick<Plugin.Context, "integration" | "mcp">

/** OpenCode 2.6.7's remote server config, so the `oauth` shape below is checked against the host's own types. */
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

/**
 * Register one MCP server per alias and return what was registered, with any problem for `status`. An `oauth` pair that
 * is not a usable redirect is refused before anything registers, so a bad value leaves no half-configured server
 * behind. A profile key the manifest does not declare is refused by the contract before this runs.
 *
 * The aliases come from `accountsOf`, exactly as `registerAccounts` derives them, so the pre-check covers the same
 * accounts the registration will: one `default` account when `accounts` is omitted or empty, and every alias it names
 * otherwise. Without that, a top-level `oauth` or a `LINEAR_OAUTH_*` pair on a single-account install would only fail
 * inside `registerAccounts`, after the contract had begun registering.
 */
export function registerMcpAccounts(
  context: AccountsContext,
  manifest: Manifest,
  options: Readonly<Record<string, unknown>>,
): Promise<AccountsRegistration> {
  const plan = accountsOf(manifest, options)
  if (!plan.ok) return Promise.resolve({ mechanism: "mcp", accounts: [], problems: plan.problems })
  // Read every alias's redirect before registering, so one bad value registers no server at all.
  const redirects = new Map<string, OAuthRedirect | undefined>()
  try {
    for (const account of plan.value.accounts) redirects.set(account.alias, oauthRedirectFrom(options, account.alias))
  } catch (error) {
    return Promise.resolve({ mechanism: "mcp", accounts: [], problems: [error instanceof Error ? error.message : String(error)] })
  }
  return registerAccounts(context, {
    manifest,
    options,
    server: (account) => serverConfig(redirects.get(account.alias)),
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
