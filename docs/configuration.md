# Configuration

The options and their defaults, generated from `capabilities.options`.

<!-- generated:configuration -->
| Option | Type | Default | Description |
|---|---|---|---|
| `access` | `all` \| `ask-changes` \| `read-only` | `"all"` | How much the plugin's methods may do. |
| `accounts` | object | none | One profile per account alias. An alias is one Linear workspace; it may set oauth to name the redirect a proxy forwards, and the sign-in chooses the workspace. |
| `oauth` | object | none | The OAuth redirect a sign-in uses when a proxy forwards the callback to this machine. Leave it out and OpenCode uses its own loopback callback or Linear's client ID metadata document; LINEAR_OAUTH_REDIRECT_URI and LINEAR_OAUTH_CALLBACK_PORT fill both when it is absent. |
| `allowUntestedHost` | boolean | `false` | Start outside the tested OpenCode range. |
<!-- /generated:configuration -->

## Two workspaces and read-only access

```json
{
  "plugins": [
    {
      "package": "github:we-the-rebel-alliance/linear-plugin#v0.0.10",
      "options": {
        "access": "read-only",
        "accounts": { "work": {}, "personal": {} }
      }
    }
  ]
}
```

- `access` is the ceiling. `all` runs every method, `ask-changes` asks before a non-read, and `read-only` refuses one.
- `accounts` is one entry per alias. An alias has one optional field, `oauth`, which names the redirect it signs in
  with; sign the alias's MCP server in to the workspace it should read. Without the option there is one `default`
  account, whose server is `linear`.
- `allowUntestedHost` starts the plugin outside `>=2.5.1 <2.7.0`. Leave it `false`: an unsupported host gets
  `HOST_UNTESTED` and a next step.

## Errors

Every failure reads `CODE: What happened. Next step: What to do.` The generated table in the README lists the contract's
codes; this plugin raises none of its own. The common next steps:

- `NEEDS_SIGN_IN`: sign in to `linear` or `linear-<alias>` in OpenCode.
- `ACCOUNT_REQUIRED`: pass `account`, one of the aliases the options name.
- `ACCOUNT_UNKNOWN`: use an alias the options declare.
- `CURSOR_INVALID`: read again without the cursor; do not reuse another account's cursor.
- `HOST_UNTESTED`: install OpenCode 2.6.4, or set `allowUntestedHost`.
