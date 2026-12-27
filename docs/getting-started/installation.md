# Installation

This plugin is made for OpenCode `2.6.7`. `tested` is empty until a release build passes verification; another release
is not refused, starts, and `status` reports it as untested. Only a missing required host function refuses, with
`UNAVAILABLE` naming it. Nothing else is needed: the plugin
has no runtime dependency and the built entry is committed, so the install needs no build step. Node 24 is needed only
for the development checks.

## Add the plugin

```sh
# install a published beta release
opencode plugin add github:we-the-rebel-alliance/linear-plugin#v0.0.0-beta.2
opencode reload
```

`v0.0.0-beta.2` is a beta release for OpenCode 2.6.7.

## Sign in

Open OpenCode and run `/mcps`, choose **linear** for the default account, and press Enter to sign in. One account needs no options at all.
From a terminal, the same sign-in is:

```sh
opencode mcp auth linear
```

Each alias is one Linear MCP server: `linear` for the default account and `linear-<alias>` for the others. OpenCode
keys the OAuth per server, so two workspaces stay apart. To change a server's workspace, sign it out with
`opencode mcp logout linear` and sign in again.

## Several workspaces

One alias per Linear workspace, each signed in on its own:

```jsonc
// opencode.json
{
  "plugins": [
    {
      "package": "github:we-the-rebel-alliance/linear-plugin#v0.0.0-beta.2",
      "options": {
        "accounts": {
          "work": {},
          "personal": {}
        }
      }
    }
  ]
}
```

An alias has no fields: the sign-in decides the workspace. See [Accounts](../accounts.md) for the server names and the
cursor rules.

## Check the sign-in

Ask OpenCode for the plugin's status, or call it in Code Mode:

```js
await tools.linear.status()
```

Every account's state is one line: `ready`, `needs_sign_in` or `error`. An account that needs a new sign-in names the
server to choose in `/mcps`. `probe` answers the signed-in person and workspace for an alias and reads no issue, so a
wrong account is visible before a read. The host owns the sign-in screen and brand; the sidecar's provider copy names
the read and write scopes requested, and a fresh probe distinguishes the scopes actually granted from a limited
connection.

## Next

- [Quickstart](quickstart.md): the first question.
- [Configuration](../configuration.md): every option and an example.
