# Changelog

## 0.0.0 (2026-12-06)

The plugin's clean first release on the organisation's plugin wave.

- Calls the organisation's reusable plugin release, which checks the tag and version, packs the committed `dist/`,
  writes bare-filename `SHA256SUMS` and creates a non-draft GitHub Release. The package is private; nothing publishes
  to npm.
- Keeps the plugin's writes as Linear's own MCP tools. `capabilities.actions` stays empty: the contract's rule for a
  pass-through MCP tool is that it declares no action, because the plugin has no preview or commit handler for an
  `mcp:` method. The plugin owns no write.
- Sets code in OpenMono and normal text in Inter, self-hosted in `docs/fonts/` with their licences and pinned sums.
  The theme's font loader is off, so a page asks no font host.
- Adds a brand guard and a strict docs build to CI, so a product brand word in a path, a compound token, an
  extensionless file, the source, docs, skills, tests, scripts or changelog, or a missing face, fails the required
  `ci` check. The guard's `--self-test` proves those cases.
- Registers one Linear MCP server per account alias, reads the activity feed and the assigned-issues snapshot, and
  ships the `linear` and `linear-write` skills.
