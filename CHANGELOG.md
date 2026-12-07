# Changelog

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
