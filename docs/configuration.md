# Configuration

The options and their defaults, generated from `capabilities.options`.

<!-- generated:configuration -->
| Option | Type | Default | Description |
|---|---|---|---|
| `access` | `all` \| `ask-changes` \| `read-only` | `"all"` | How much the plugin's methods may do. |
| `accounts` | object | none | One profile per account alias. An alias is one Linear workspace; it may set oauth to name the redirect a proxy forwards, and the sign-in chooses the workspace. |
| `oauth` | object | none | The OAuth redirect a sign-in uses when a proxy forwards the callback to this machine. Leave it out and OpenCode uses its own loopback callback or Linear's client ID metadata document; LINEAR_OAUTH_REDIRECT_URI and LINEAR_OAUTH_CALLBACK_PORT fill both when it is absent. |
| `allowUntestedHost` | boolean | `false` | Accepted and has no effect. The plugin starts on other OpenCode versions, and status reports them as untested. |
<!-- /generated:configuration -->

## Two workspaces and read-only access

```json
{
  "plugins": [
    {
      "package": "github:we-the-rebel-alliance/linear-plugin#v0.0.0-beta.2",
      "options": {
        "access": "read-only",
        "accounts": { "work": {}, "personal": {} }
      }
    }
  ]
}
```

- `access` is the ceiling. `all` runs reads and local action commits, while `revoke`, nonlocal action commits and raw
  MCP mutations still ask; `ask-changes` asks before any non-read; `read-only` refuses every non-read. No `mcp:*`
  wildcard row is declared; a tool outside the reviewed concrete expansion matches no rule and asks by default.
- `accounts` is one entry per alias. An alias has one optional field, `oauth`, which names the redirect it signs in
  with; sign the alias's MCP server in to the workspace it should read. Without the option there is one `default`
  account, whose server is `linear`.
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
