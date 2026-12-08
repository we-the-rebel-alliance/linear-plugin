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
import { MCP_URL } from "./provider/client.ts"

/** The context part registration needs: the two transforms a plugin's setup context has. */
export type AccountsContext = Pick<Plugin.Context, "integration" | "mcp">

/** OpenCode 2.4.5's remote server config, so the `oauth` shape below is checked against the host's own types. */
type RemoteConfig = Extract<Mcp.ServerConfig, { type: "remote" }>

/**
 * Every alias's server: Linear's one endpoint, with OAuth. The contract names it `linear` or `linear-<alias>`, which
 * is what keeps two workspaces' sign-ins apart.
 *
 * `oauth` is an OAuth config, never `true`: the host decodes this with `Mcp.RemoteConfig`, whose `oauth` is
 * `OAuthConfig | false | undefined`, so `oauth: true` is refused and the server never reaches `mcp.list`.
 */
const SERVER: RemoteConfig = { type: "remote", url: MCP_URL, oauth: { scope: "read write" } }

/** Register one MCP server per alias and return what was registered, with any problem for `status`. */
export function registerMcpAccounts(context: AccountsContext, manifest: Manifest, options: Readonly<Record<string, unknown>>): Promise<AccountsRegistration> {
  return registerAccounts(context, {
    manifest,
    options,
    server: () => SERVER,
  })
}
