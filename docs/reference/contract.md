# Contract

What this repository is for, and where its concerns end. The README states the same five lines; this page says them in
full.

## For

Connecting OpenCode to Linear. An agent finds, reads and cites issues, projects, cycles, initiatives, documents and
comments, and changes them within the access a person allows. It serves a person who works in Linear and OpenCode, with
one account alias per Linear workspace, each with its own sign-in.

The plugin adds five reads of its own: the activity feed, and the assigned-issues, inbox, projects and cycles snapshots.
It also owns eight actions: seven typed writes, each a preview and a commit, and `revoke`. Every other read and every
other change is one of Linear's MCP tools, declared and classified here so the access setting decides it.

## Not for

- **Linear's API, credentials and sign-in.** Linear's own MCP server holds the tools and the sign-in, and the OpenCode
  host holds the MCP server and its credentials. This repository holds no token.
- **The plugin standard.** `plugin-contract` publishes the contract, the conformance suite, the permission model and
  the capability schema. This repository implements them, tests against them and copies none of their code.
- **The agent host.** OpenCode owns the plugin API, the MCP executors, the tool registry and the skills registry. This
  plugin reaches them only through OpenCode's published API.
- **The activity collector, the page and the automation.** The OpenCode host that installs this plugin runs them; this
  repository publishes the sources they read.

## Publishes

`v0.0.0-beta.8` is a beta release for OpenCode 2.6.7. An annotated tag `v<version>` on a green commit of `master` starts
`.github/workflows/release.yml`.

| Artefact | What it is |
|---|---|
| `we-the-rebel-alliance-linear-plugin-<version>.tgz` | the npm tarball from `npm pack`, holding `dist/index.js`, the two skills, the icons, `NOTICE`, the README and the licence |
| `conformance.json` | `plugin-kit check --json`, the contract's conformance report |
| `SHA256SUMS` | the SHA-256 digest of each release payload |

A consumer installs it with `opencode plugin add github:we-the-rebel-alliance/linear-plugin#v0.0.0-beta.8`. Nothing is
published to npm.

The tarball's API surface:

- the `./server` export, which is `dist/index.js`, against OpenCode's plugin API `2.6.7` exactly, with `tested` empty
  pending stock binary proof;
- the contract's capability schema version `2`, with plugin id `linear`, and the `presentation.v1.json` sidecar at v1;
- the methods, sources and permission actions that `package.json`'s `capabilities` declares, and the generated
  [capabilities](../capabilities.md) page.

## Consumes

- `@we-the-rebel-alliance/plugin-contract` `v0.0.0-beta.8` (`git+https://github.com/we-the-rebel-alliance/plugin-contract.git#v0.0.0-beta.8`), at commit `e8a2dbce6b531a683e8015b1d7c0f1b91029b831` (development
  dependency and `plugin-kit` conformance gate).
- **`@opencode/plugin` and `@opencode/sdk`** at `2.6.7`, each with its `sha512` integrity in
  `package-lock.json`, development dependencies for types and tests. At run time the OpenCode host provides the same
  API, and the bundle keeps it external.
- **Linear's MCP server** at `https://mcp.linear.app/mcp`, which holds the vendor's tools and sign-in, through the
  host's own MCP executors. This repository pins no version of it.

The other development dependencies (`@biomejs/biome`, `@types/node`, `esbuild`, `typescript` and `yaml`) are pinned in
`package-lock.json`; none is a runtime dependency. The [testing page](../development/testing.md#the-contract-pin) has
the pin's rules.

## Run by

- **A person's OpenCode `2.6.7`**, which adds the release with
  `opencode plugin add github:we-the-rebel-alliance/linear-plugin#v0.0.0-beta.8`. Another OpenCode version is not refused:
  the plugin starts and `status` reports it as untested; only a missing required host function refuses, with
  `UNAVAILABLE` naming it.
