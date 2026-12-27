# Accounts

Several Linear workspaces at once, each signed in separately.

<!-- generated:accounts -->
Accounts are held by the **mcp** mechanism: the vendor's MCP server holds them.

| Field | Type | Required |
|---|---|---|
| `oauth` | object | no |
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

An alias has one optional field, `oauth`, and no other: the sign-in decides the workspace. `accounts` maps each alias to
a profile, `{ "work": {}, "personal": {} }`. An unknown field is refused with `OPTIONS_INVALID`, so a typo cannot
silently read the wrong workspace.

## A hosted sign-in behind a reverse proxy

OpenCode listens on this machine, so a browser elsewhere cannot reach a loopback callback. A host that serves OpenCode
behind an HTTPS proxy sets the address the browser is redirected to, and the local port that address forwards to:

```json
{
  "oauth": { "redirectUri": "https://vm.example.test/oauth/linear/callback", "callbackPort": 8765 }
}
```

The same block is accepted under `accounts.<alias>.oauth` for one alias, and the pair must be set together: a
`redirectUri` without `callbackPort`, or the reverse, is half a redirect and is refused. A redirect is an `https:` URL,
or an `http:` URL on `localhost`, `127.0.0.1` or `[::1]`; a user name, a password, a query and a fragment are refused.

An environment pair fills both settings for a managed deployment:

| Variable | Holds |
|---|---|
| `LINEAR_OAUTH_REDIRECT_URI` | The address the browser is redirected to. |
| `LINEAR_OAUTH_CALLBACK_PORT` | The local port that address forwards to, from 1 to 65535. |

Precedence is `accounts.<alias>.oauth`, then top-level `oauth`, then the environment pair. When none is set, the plugin
forwards no redirect at all and OpenCode keeps its own loopback callback or Linear's client ID metadata document, so
Linear's discovery is never overridden by a value nobody chose.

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
