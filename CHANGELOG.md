# Changelog

- Unreleased: `plugin-contract` moves to `v0.5.0`, commit `998140ecede77730e394dbde4dbdbc5fdb253557`, over
  `git+https://`, passing `{ telemetry: { version } }` to `register(...)`.

## [0.0.6] - 2026-12-08

Runs on OpenCode 2.4.5 and plugin-contract v0.4.3, on the reviewed organisation workflows.

- **OpenCode 2.4.5:** `@opencode/plugin`, `@opencode/client` and `@opencode/sdk` move to `2.4.5` in
  `devDependencies`, and the manifest keeps the range `>=2.4.1 <2.5.0` with `tested` now `["2.4.5"]`. The host tests,
  the conformance fixture and the status assertions follow.
- **Contract pin:** `plugin-contract` moves to `v0.4.3`, commit `a1c2ddc6f4337d061285081cb70a884ce8891f90`, over
  `git+https://`, with `dist/index.js` and the NOTICE rebuilt from it.
- **Organisation workflows:** `ci.yml`, `release.yml` and `docs.yml` call the reusable workflows at commit
  `9845d9676dc7424f09171cec82ebefa97e77b88a`, and the inline `pack` and `brand` jobs set
  `NODE_EXTRA_CA_CERTS: /etc/ssl/certs/ca-certificates.crt` so Node trusts the runner's intercepting CA.
- **Version:** prepared as `0.0.6`, one strict `0.0.1` increment above `0.0.5`, with `package.json`,
  `package-lock.json`, the bundle, the conformance fixture and the install pins moved together.

## [0.0.5] - 2026-12-07

The first release above the `v0.0.4` tag: the plugin keeps the `v0.0.0` wave's layout and ships it as `0.0.5`.

- **Reusable release:** a `v*` tag calls `reusable-plugin-release.yml` at the reviewed commit, with the public runner
  and `contents: write` on the job. It packs the committed `dist/`, writes bare-filename `SHA256SUMS`, checks it with
  `sha256sum -c SHA256SUMS` in the download folder, and creates a non-draft GitHub Release. Nothing publishes to npm.
- **Reusable CI:** `ci.yml` calls `reusable-plugin-ci.yml` for the code gate and keeps the `pack`, `brand` and `docs`
  jobs beside it; the required `ci` check needs all four, and `docs` builds the site strictly and proves its faces.
- **Docs typefaces:** every code block, inline code span, key, JSON or log snippet and API example is set in
  self-hosted OpenMono 1.001, and normal text in self-hosted Inter 4.1. The MkDocs theme's font loader is off, so the
  site asks no other host for a font. Each face is pinned by SHA-256 beside its OFL licence.
- **Brand-neutral text:** the repository-style test reads the contract's deny list instead of copying app names, and
  the forbidden allowlist holds no exception. The brand guard runs over the source, docs, skills, tests, scripts and
  changelog, in file names as well as text, and its self-test proves it refuses planted names.
- **Contract pin:** `plugin-contract` moves to `v0.4.1`, commit `ae5b758c92cc6652d8738ce130b766026cfbbabd`, over
  `git+https://`, with `dist/index.js` rebuilt from it. The plugin declares no action, so its manifest is unchanged.
- **Version:** prepared as `0.0.5`, the next `0.0.1` increment above the `v0.0.4` tag, with `package.json`,
  `package-lock.json`, the bundle, the conformance fixture and the install pins moved together.

## 0.0.0 (2026-12-06)

The plugin's clean first release on the organisation's plugin wave.

- Calls the organisation's reusable plugin release, which checks the tag and version, packs the committed `dist/`,
  writes bare-filename `SHA256SUMS` and creates a non-draft GitHub Release. The package is private; nothing publishes
  to npm.
- Keeps the plugin's writes as Linear's own MCP tools. `capabilities.actions` stays empty: the contract's rule for a
  pass-through MCP tool is that it declares no action, because the plugin has no preview or commit handler for an
  `mcp:` method. The plugin owns no write.
- Pins `@we-the-rebel-alliance/plugin-contract` at `v0.4.0`, commit
  `842ab9885458dc39c6264066802e19542062bbd2`, the wave release with the action metadata, event schemas and package
  rules, then moves the pin to `v0.4.1`, commit `ae5b758c92cc6652d8738ce130b766026cfbbabd`, which validates RPC output
  schemas with pattern keywords, removes the default sign-in brand and writes `none` for an empty generated cell.
- Sets code in OpenMono and normal text in Inter, self-hosted in `docs/fonts/` with their licences and pinned sums.
  The theme's font loader is off, so a page asks no font host.
- Adds a brand guard and a strict docs build to CI, so a product brand word in a path, a compound token, an
  extensionless file, the source, docs, skills, tests, scripts or changelog, or a missing face, fails the required
  `ci` check. The guard's `--self-test` proves those cases.
- Registers one Linear MCP server per account alias, reads the activity feed and the assigned-issues snapshot, and
  ships the `linear` and `linear-write` skills.
