# Changelog

## 0.0.5 (2026-12-02)

- Moves CI, docs and release onto the organisation's reusable workflows, so the required `ci` check covers lint,
  typecheck, the committed bundle, the tests, conformance, the generated docs, the docs site, actionlint and the
  OpenCode install smoke test, with the pack check as its own job.
- Marks the package private and pins plugin-contract over `git+https`, so no install needs an SSH key.
- Builds the docs site strictly and restores the `tables` Markdown extension.
- Points the standard's links at plugin-contract's `docs/reference/` pages, and removes the issue templates, the pull
  request template and `SECURITY.md` copied from the organisation, which live once in `we-the-rebel-alliance/.github`.

## 0.0.2 (2026-12-01)

- Records an account event when an alias's sign-in state changes (`account.signed_in`, `account.signed_out` or
  `account.needs_sign_in`) in plugin-contract v0.1.1's envelope, and emits `account` and `status` on the host's bus.
- Writes `SHA256SUMS` with bare file names, so `sha256sum -c SHA256SUMS` passes in the folder a person downloads into.
- Pins every copy of cross-spawn to 7.1.2 through a root `overrides` entry, past GHSA-ghv9-86vm-4v8m.

## 0.0.1 (2026-12-01)

The plugin's code is unchanged from 0.0.0.

- The README takes the repository standard's sections: what the plugin does, its contract, its highlights, a
  30-second start, the documentation links, development and release.
- The README and the docs site state the repository's contract: who the plugin is for and not for, what it publishes
  and consumes, and who runs it.

## 0.0.0 (2026-11-25)

- Registers one Linear MCP server per alias with a typed OAuth config (`{ scope: "read write" }`); the 78 Linear MCP
  tools are reachable, one server per alias (`linear`, `linear-work`, `linear-personal`).
- Reads skill frontmatter with the `yaml` package: `>`, `|` and their chomping variants fold exactly as YAML says, and
  each `SKILL.md` description is one quoted line. A malformed skill fails setup with `SCHEMA_VIOLATION` instead of
  registering a marker.
- Redacts the conformance fixture: case labels use `case`, personal names and owner emails carry the kit's
  placeholders, and event hashes are recomputed, so `plugin-kit record --check` passes.
- Ships the yaml parser's ISC licence in `NOTICE` (in `files` and the pack check) and bundles the parser into
  `dist/index.js`.
