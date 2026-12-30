# Configuration

The options and their defaults, generated from `capabilities.options`.

<!-- generated:configuration -->
| Option | Type | Default | Description |
|---|---|---|---|
| `access` | `all` \| `ask-changes` \| `read-only` | `"all"` | How much the plugin's methods may do. |
| `accounts` | object | none | One profile per account alias. An alias is one Linear workspace; it accepts no profile fields, and sign-in settings live in top-level options.oauth. |
| `oauth` | object | none | OAuth settings for Linear sign-in: redirectUri (HTTPS URL with no explicit port, or a legacy loopback http URL), optional callbackPort (1 to 65535), and optional clientId (HTTPS Client ID Metadata Document URL forwarded as client_id alongside redirectUri). Leave it out and OpenCode uses its own loopback callback or discovery; LINEAR_OAUTH_REDIRECT_URI and LINEAR_OAUTH_CALLBACK_PORT fill legacy values when absent. |
| `allowUntestedHost` | boolean | `false` | Accepted and has no effect. The plugin starts on other OpenCode versions, and status reports them as untested. |
<!-- /generated:configuration -->

## Two workspaces and read-only access

```json
{
  "plugins": [
    {
      "package": "github:we-the-rebel-alliance/linear-plugin#v0.0.14",
      "options": {
        "access": "read-only",
        "accounts": { "work": {}, "personal": {} }
      }
    }
  ]
}
```

- `access` is the ceiling. Under `all` reads and changes run by default unless a method's `effect` is `deny`;
  `ask-changes` asks before any mutating method; `read-only` denies every mutating method. Manifest `effect: "deny"`
  entries and explicit user OpenCode rules always apply, and no `mcp:*` wildcard row is declared; a tool outside the
  reviewed concrete expansion matches no generated rule and takes the contract's default ask.
- `accounts` is one entry per alias; it may carry an optional `oauth` block for redirect or callback settings. Sign each
  alias's MCP server in to the workspace it should read. Without the option there is one `default` account, whose server
  is `linear`.
- `oauth` forwards the validated `redirectUri` and optional `clientId` to `openCodeOAuthConfig` (emitting `redirect_uri`
  and, when set, `client_id`). Legacy `callbackPort` and `LINEAR_OAUTH_REDIRECT_URI` / `LINEAR_OAUTH_CALLBACK_PORT`
  continue to work. Client secrets are always refused and omitted.
- `allowUntestedHost` is accepted and has no effect. Any host other than `2.6.7` still starts and `status` reports it
  as untested; only a missing required host function refuses, with `UNAVAILABLE` naming it.

## Errors

Every failure reads `CODE: What happened. Next step: What to do.` The generated table in the README lists the contract's
codes; this plugin raises none of its own. The common next steps:

- `NEEDS_SIGN_IN`: sign in to `linear` or `linear-<alias>` in OpenCode.
- `ACCOUNT_REQUIRED`: pass `account`, one of the aliases the options name.
- `ACCOUNT_UNKNOWN`: use an alias the options declare.
- `CURSOR_INVALID`: read again without the cursor; do not reuse another account, owner, workspace, consent or grant's
  cursor.
- `GRANT_INVALID`: an RPC action grant is missing or invalid, or no grant verifier is present; the stock host provides
  none and the plugin wires none.
- `HOST_UNTESTED`: contract error code for an untested host. This plugin does not refuse other OpenCode versions: it
  starts and `status` reports them as untested; only a missing required host function refuses, with `UNAVAILABLE` naming
  it. `allowUntestedHost` has no effect.
