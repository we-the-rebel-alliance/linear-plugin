# Accounts

Several Linear workspaces at once, each signed in separately.

<!-- generated:accounts -->
Accounts are held by the **mcp** mechanism: the vendor's MCP server holds them.

The profile has no fields.
<!-- /generated:accounts -->

## Sign in

The mechanism is `mcp`: Linear's MCP server holds the credentials. OpenCode adds one server per alias, named `linear`
for `default` and `linear-work` / `linear-personal` for the other aliases. Each has its own OAuth, so two aliases are
two independent sessions. Sign in through OpenCode's MCP sign-in, once per alias:

```sh
opencode mcp auth linear-work
opencode mcp auth linear-personal
```

Each server points at Linear's one MCP endpoint, `https://mcp.linear.app/mcp`. The server's name is what keeps the two
sign-ins apart; the workspace is chosen during that server's sign-in.

## Profiles

An alias profile takes no fields: the sign-in decides the workspace, and OAuth settings live in top-level `options.oauth`.
`accounts` maps each alias to an empty object, `{ "work": {}, "personal": {} }`. Any profile field is refused with
`OPTIONS_INVALID`, so a typo or foreign setting cannot affect an account or read the wrong workspace.

## Dynamic accounts

Additional accounts can be added and removed at runtime without restarting the plugin. Records are stored in host
storage under `accounts.dynamic.v1` and synced at startup. The plugin declares `accounts_add` and `accounts_remove` on
the `linear` RPC id (`class: "admin"`, `accounts: "none"`, `effect: "ask"`). `accounts_add` accepts only an empty
profile object, so added accounts cannot set OAuth URLs, client identifiers, hosts, paths or environment variables.
An existing stored account that carries any profile field is not loaded, is reported in status problems and is left in
storage without deletion. Static accounts declared in `options.accounts` cannot be removed dynamically; removing a
dynamic account removes only that alias's MCP server entry and leaves sibling accounts running.

## OAuth client options

When top-level `options.oauth` is configured, the validated value is forwarded to OpenCode via
`openCodeOAuthConfig(checked.value)` so both `redirect_uri` and optional `client_id` are sent when provided.

```json
{
  "oauth": {
    "clientId": "https://app.example.test/oauth/client.json",
    "redirectUri": "https://app.example.test/connected"
  }
}
```

- `redirectUri` must use `https://` with no explicit port, user name, password, query string or fragment (legacy loopback
  `http://localhost`, `http://127.0.0.1` and `http://[::1]` URLs remain supported).
- `clientId` (optional) must be an `https://` Client ID Metadata Document URL with no user name, password, query string or
  fragment. When omitted, only `redirect_uri` is forwarded.
- `callbackPort` (1 to 65535) remains supported for existing proxy-forwarded OpenCode installs and is preserved as
  `callback_port` without passing it to `openCodeOAuthConfig`.
- `LINEAR_OAUTH_REDIRECT_URI` and `LINEAR_OAUTH_CALLBACK_PORT` remain supported as fallbacks when no `oauth` option is
  configured.
- Client secrets (`clientSecret`, `client_secret`) are refused and never sent.
- Precedence is top-level `options.oauth`, then the legacy environment pair. When neither is set, OpenCode uses its own
  discovery and callback behaviour alongside `scope: "read write"`.
- Anyone who previously signed in through a dynamically registered client must sign in again once when `clientId` is set.

## Picking an account

Pass `account: "<alias>"` on a method that takes one. With two aliases and no account, the call is refused with
`ACCOUNT_REQUIRED`, whose next step lists the aliases. An alias the plugin does not serve is `ACCOUNT_UNKNOWN`.

The plugin's own methods read through the alias's MCP server, so an alias can only read the workspace that server is
signed in to. `probe` answers the signed-in owner as `linear:<exact GetCurrentUser.id>` and provider-reported workspace
data; email is never the identity and no `mailto:` subject is invented. A workspace appears only as provider-reported
observation (`linear-workspace:<organization.id>` when id and label are present), not as a verified issuer. A wrong
account or workspace is visible before any content read. Cursors are bound to the plugin, source, account, exact
owner/workspace observation, consent projection and host-asserted principal and grant context: a cursor issued for
`work` and passed with `personal` or a changed owner, workspace, consent or principal is `CURSOR_INVALID`, never a
silent restart. A failed feed keeps its seen hashes so the retry still deduplicates. An action plan is bound to its
account too, so a plan from one workspace cannot commit against another.

The activity feed declares the `linear` identity service and labels issue actors as `linear:<user-id>` people with
their role; notification prose is never parsed into an actor identity. The host verifies the workspace issuer and
binding from credential evidence; a plugin probe proves no authority. The sidecar's provider copy names the requested
read and write scopes; the host owns the sign-in screen and brand, and only a fresh probe after a matching callback and
workspace shows the actually granted scopes, with a reduced grant shown as limited access.

## Status

`status` lists every alias in the order the options name them, with `ready`, `needs_sign_in` or `error`. The state comes
from OpenCode's MCP server list, so status never calls Linear. A failure's reason is one line of at most 160
characters, with query values, bearer credentials and token-shaped words replaced.
