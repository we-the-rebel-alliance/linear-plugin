# Linear plugin for OpenCode

<!-- header:start -->
<!-- header:meta {"title":"Linear","tagline_1":"Linear in OpenCode.","tagline_2":"Issues, projects, cycles and documents.","strip":"plugin-contract \u00b7 MCP \u00b7 OpenMono docs","licence":"MIT","lang":"TypeScript","has_release":true} -->

<div align="center">

[![ci](https://github.com/we-the-rebel-alliance/linear-plugin/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/we-the-rebel-alliance/linear-plugin/actions/workflows/ci.yml)
[![docs](https://img.shields.io/badge/docs-mkdocs%20material-blue.svg)](https://we-the-rebel-alliance.github.io/linear-plugin/)
[![release](https://img.shields.io/github/v/release/we-the-rebel-alliance/linear-plugin?include_prereleases&label=release&logo=github)](https://github.com/we-the-rebel-alliance/linear-plugin/releases)
[![licence](https://img.shields.io/badge/licence-MIT-yellow.svg)](LICENSE)
[![runtime](https://img.shields.io/badge/runtime-TypeScript-orange.svg)](#development)

</div>

```text
 _     _
| |   (_)_ __   ___  __ _ _ __
| |   | | '_ \ / _ \/ _` | '__|
| |___| | | | |  __/ (_| | |
|_____|_|_| |_|\___|\__,_|_|

   Linear in OpenCode.
   Issues, projects, cycles and documents.
```

<div align="center">

**Linear in OpenCode. Issues, projects, cycles and documents.**
plugin-contract · MCP · OpenMono docs

[Docs](https://we-the-rebel-alliance.github.io/linear-plugin/) · [Quickstart](#30-second-start) · [Contract](docs/reference/contract.md) · [Development](#development) · [Security](https://github.com/we-the-rebel-alliance/linear-plugin/security/policy)

</div>

<!-- header:end -->

Linear is the issue tracker for a product team: issues, projects, cycles, initiatives, documents and comments. This
plugin connects OpenCode to Linear through Linear's official MCP server, so an agent can find, read and cite that work
and change it within the access you allow. It is for a person who works in Linear and OpenCode, and it serves several
Linear workspaces at once: one account alias per workspace, each with its own sign-in.

OpenCode holds the credentials in its MCP servers; this plugin holds no token. It adds five reads of its own on top of
Linear's tools: the activity feed a collector follows, and the assigned-issues, inbox, projects and cycles snapshots a
page renders. It also owns eight writes that preview the exact change before they commit it.

## What it does

- Find and read issues, projects, cycles, initiatives, documents and comments through Linear's 78 MCP tools.
- Follow changes to your assigned issues and your notifications as a cursor-based activity feed.
- Read the issues assigned to you as a list snapshot, your inbox as an inbox snapshot, and your projects and cycles as
  tables, for a page or an automation.
- Preview and commit eight common changes of the plugin's own: a comment, creating and updating an issue, a project
  status update, a document, a code review, marking a notification and sharing an issue.
- Change anything else through Linear's own tools, with one access ceiling over every read and change.
- Keep several Linear workspaces apart, one alias per workspace, each with its own sign-in.
- Check an account's state and sign-in with the plugin's own `status` and `probe`.

## Contract

- **For:** connecting OpenCode to Linear, so an agent finds, reads and cites issues, projects, cycles, initiatives,
  documents and comments, and changes them within the access a person allows. It is for a person who works in Linear
  and OpenCode, with one account alias per Linear workspace.
- **Not for:** Linear's API, credentials or sign-in, which Linear's own MCP server and the OpenCode host hold; the
  plugin standard, its conformance suite and its permission model, which `plugin-contract` holds; or the agent host,
  its MCP executors and its skills registry, which OpenCode holds.
- **Publishes:** a tagged GitHub Release `vX.Y.Z`, holding the tarball `we-the-rebel-alliance-linear-plugin-X.Y.Z.tgz`,
  the `conformance.json` report and `SHA256SUMS`; a consumer installs it as
  `github:we-the-rebel-alliance/linear-plugin#vX.Y.Z`, and nothing goes to npm. Its `./server` export speaks OpenCode's
  plugin API `>=2.5.1 <2.7.0` and the contract's capability schema version `1`.
- **Consumes:** `@we-the-rebel-alliance/plugin-contract` at
  `git+https://github.com/we-the-rebel-alliance/plugin-contract.git#v0.10.0`,
  resolved in `package-lock.json` to commit `2b82d278d07186852382fba26b51f974f3529466`;
  `@opencode/plugin` and `@opencode/sdk` at `2.5.1`, each with its `sha512` integrity in
  `package-lock.json` and provided at run time by the OpenCode host; and Linear's MCP server at
  `https://mcp.linear.app/mcp`, through the host's executors, with no version pin from this repository.
- **Run by:** a person's OpenCode, which adds the release tag with `opencode plugin add`, and the managed host, at
  `v0.0.4`, the release `deploy` pins through the app's curated pin. The host stays on that release until the app moves
  it to this repository's 0.0.0 line.

### Connection display

Hosts can load `./package.json` and `./presentation.v1.json` from the installed package without starting the plugin.
Use `./icon.svg`, `./icon-128.png` or `./icon-256.png` for the plugin. Supply your own product name, logo and theme through
[the presentation API](https://github.com/we-the-rebel-alliance/plugin-contract/blob/v0.10.0/docs/reference/presentation.md).
The host chooses an available account method and verifies the selected account after approval.
Show only the scopes the current connection requests, then the scopes the provider actually grants.

## Highlights

- **Linear's own tools, unchanged.** Every one of the 78 tools is declared and classified: 42 read, 26 write, four send,
  four delete and two share.
- **A cursor-based activity feed.** A cursor is bound to the plugin, source and account, and a gap or a failed feed is
  named rather than guessed.
- **Four snapshots for a page.** Your assigned issues as a list, your inbox as an inbox, and your projects and cycles as
  tables, each a sample rather than a count.
- **Eight preview-then-commit writes.** Each planning read shows the exact change, its cost and whom it reaches, and the
  commit runs only the plan it stored, then nudges the sources it changed.
- **One account per alias.** `linear` for the default, `linear-<alias>` for the others, each signed in with
  `/connect`.
- **One ceiling for everything.** `all`, `ask-changes` or `read-only` covers the plugin's reads and Linear's tools.
- **No runtime dependencies.** The built entry is committed, so the install needs no build step.
- **Provider text is data.** Every answer is marked `trust: "untrusted"`, and a title never chooses the next tool.
- **Two skills, loaded at start.** `linear` for reads and `linear-write` for changes.
- **The contract's error shape.** Every failure reads `CODE: What happened. Next step: What to do.`

## 30-second start

```sh
# install the plugin
opencode plugin add github:we-the-rebel-alliance/linear-plugin#v0.0.10
opencode reload

# open OpenCode, run /connect and choose linear, then ask:
# "What is assigned to me in Linear this week?"
opencode
```

## Documentation

- **Getting started**: [installation](docs/getting-started/installation.md),
  [quickstart](docs/getting-started/quickstart.md), [configuration](docs/configuration.md).
- **Guides**: [accounts](docs/accounts.md), [writing changes](docs/guides/changes.md),
  [automations](docs/automations.md), [security](docs/security.md).
- **Reference**: [capabilities](docs/capabilities.md), [errors](docs/reference/errors.md).
- **Development**: [architecture](docs/architecture.md), [testing](docs/development/testing.md),
  [CI](docs/development/ci.md), [release](docs/development/release.md).

## Capabilities

<!-- generated:capabilities -->
### Methods

| Method | Class | Accounts | Operations |
|---|---|---|---|
| `status` | read | none | none |
| `accounts_list` | read | none | `get_workspace`, `get_user` |
| `probe` | read | optional | `get_workspace`, `get_user` |
| `events_list` | read | optional | `get_workspace`, `get_user`, `list_issues`, `get_notifications` |
| `issues` | read | optional | `list_issues` |
| `notifications_read` | read | optional | `get_notifications` |
| `projects_read` | read | optional | `list_projects` |
| `cycles_read` | read | optional | `list_cycles` |
| `plan_comment` | read | optional | none |
| `commit_comment` | send | optional | `save_comment` |
| `plan_issue_create` | read | optional | none |
| `commit_issue_create` | write | optional | `save_issue` |
| `plan_issue_update` | read | optional | none |
| `commit_issue_update` | write | optional | `save_issue` |
| `plan_status_update` | read | optional | none |
| `commit_status_update` | send | optional | `save_status_update` |
| `plan_document_save` | read | optional | none |
| `commit_document_save` | write | optional | `save_document` |
| `plan_review_submit` | read | optional | none |
| `commit_review_submit` | send | optional | `submit_diff_review` |
| `plan_notification_mark` | read | optional | none |
| `commit_notification_mark` | write | optional | `mark_notification` |
| `plan_issue_share` | read | optional | none |
| `commit_issue_share` | share | optional | `share_issue` |
| `plan_revoke` | read | optional | none |
| `revoke` | write | optional | none |
| `mcp:*` | write | optional | none |
| `mcp:create_attachment` | write | optional | `create_attachment` |
| `mcp:create_attachment_from_upload` | write | optional | `create_attachment_from_upload` |
| `mcp:create_initiative_label` | write | optional | `create_initiative_label` |
| `mcp:create_issue_label` | write | optional | `create_issue_label` |
| `mcp:delete_attachment` | delete | optional | `delete_attachment` |
| `mcp:delete_comment` | delete | optional | `delete_comment` |
| `mcp:delete_diff_comment` | delete | optional | `delete_diff_comment` |
| `mcp:delete_status_update` | delete | optional | `delete_status_update` |
| `mcp:extract_images` | read | optional | `extract_images` |
| `mcp:get_agent_skill` | read | optional | `get_agent_skill` |
| `mcp:get_attachment` | read | optional | `get_attachment` |
| `mcp:get_diff` | read | optional | `get_diff` |
| `mcp:get_diff_threads` | read | optional | `get_diff_threads` |
| `mcp:get_document` | read | optional | `get_document` |
| `mcp:get_initiative` | read | optional | `get_initiative` |
| `mcp:get_issue` | read | optional | `get_issue` |
| `mcp:get_issue_status` | read | optional | `get_issue_status` |
| `mcp:get_milestone` | read | optional | `get_milestone` |
| `mcp:get_notifications` | read | optional | `get_notifications` |
| `mcp:get_project` | read | optional | `get_project` |
| `mcp:get_release` | read | optional | `get_release` |
| `mcp:get_release_note` | read | optional | `get_release_note` |
| `mcp:get_status_updates` | read | optional | `get_status_updates` |
| `mcp:get_team` | read | optional | `get_team` |
| `mcp:get_template` | read | optional | `get_template` |
| `mcp:get_triage_responsibility` | read | optional | `get_triage_responsibility` |
| `mcp:get_user` | read | optional | `get_user` |
| `mcp:get_workspace` | read | optional | `get_workspace` |
| `mcp:list_agent_skills` | read | optional | `list_agent_skills` |
| `mcp:list_comments` | read | optional | `list_comments` |
| `mcp:list_custom_views` | read | optional | `list_custom_views` |
| `mcp:list_cycles` | read | optional | `list_cycles` |
| `mcp:list_diffs` | read | optional | `list_diffs` |
| `mcp:list_documents` | read | optional | `list_documents` |
| `mcp:list_initiative_labels` | read | optional | `list_initiative_labels` |
| `mcp:list_initiatives` | read | optional | `list_initiatives` |
| `mcp:list_issue_labels` | read | optional | `list_issue_labels` |
| `mcp:list_issue_statuses` | read | optional | `list_issue_statuses` |
| `mcp:list_issues` | read | optional | `list_issues` |
| `mcp:list_milestones` | read | optional | `list_milestones` |
| `mcp:list_project_labels` | read | optional | `list_project_labels` |
| `mcp:list_projects` | read | optional | `list_projects` |
| `mcp:list_release_notes` | read | optional | `list_release_notes` |
| `mcp:list_release_pipelines` | read | optional | `list_release_pipelines` |
| `mcp:list_releases` | read | optional | `list_releases` |
| `mcp:list_teams` | read | optional | `list_teams` |
| `mcp:list_templates` | read | optional | `list_templates` |
| `mcp:list_users` | read | optional | `list_users` |
| `mcp:mark_notification` | write | optional | `mark_notification` |
| `mcp:merge_diff` | write | optional | `merge_diff` |
| `mcp:prepare_attachment_upload` | write | optional | `prepare_attachment_upload` |
| `mcp:prepare_file_upload` | write | optional | `prepare_file_upload` |
| `mcp:resolve_diff_thread` | write | optional | `resolve_diff_thread` |
| `mcp:restore_initiative_label` | write | optional | `restore_initiative_label` |
| `mcp:restore_issue_label` | write | optional | `restore_issue_label` |
| `mcp:restore_project_label` | write | optional | `restore_project_label` |
| `mcp:retire_initiative_label` | write | optional | `retire_initiative_label` |
| `mcp:retire_issue_label` | write | optional | `retire_issue_label` |
| `mcp:retire_project_label` | write | optional | `retire_project_label` |
| `mcp:save_comment` | send | optional | `save_comment` |
| `mcp:save_diff_comment` | send | optional | `save_diff_comment` |
| `mcp:save_document` | write | optional | `save_document` |
| `mcp:save_initiative` | write | optional | `save_initiative` |
| `mcp:save_initiative_label` | write | optional | `save_initiative_label` |
| `mcp:save_issue` | write | optional | `save_issue` |
| `mcp:save_issue_label` | write | optional | `save_issue_label` |
| `mcp:save_milestone` | write | optional | `save_milestone` |
| `mcp:save_project` | write | optional | `save_project` |
| `mcp:save_project_label` | write | optional | `save_project_label` |
| `mcp:save_release` | write | optional | `save_release` |
| `mcp:save_release_note` | write | optional | `save_release_note` |
| `mcp:save_status_update` | send | optional | `save_status_update` |
| `mcp:search_documentation` | read | optional | `search_documentation` |
| `mcp:share_issue` | share | optional | `share_issue` |
| `mcp:submit_diff_review` | send | optional | `submit_diff_review` |
| `mcp:unshare_issue` | share | optional | `unshare_issue` |
| `mcp:update_diff` | write | optional | `update_diff` |
| `mcp:whoami` | read | optional | `whoami` |

### Sources

| Source | Kind | Reads or output | Method | Cost |
|---|---|---|---|---|
| `linear.activity` | events | `issue` | `events_list` | free |
| `linear.issues` | snapshot | `list` | `issues` | free |
| `linear.notifications` | snapshot | `inbox` | `notifications_read` | free |
| `linear.projects` | snapshot | `table` | `projects_read` | free |
| `linear.cycles` | snapshot | `table` | `cycles_read` | free |

### Actions

| Action | Effect | Preview | Commit |
|---|---|---|---|
| `linear.revoke` | local | `plan_revoke` | `revoke` |
| `linear.comment` | notify | `plan_comment` | `commit_comment` |
| `linear.issue-create` | notify | `plan_issue_create` | `commit_issue_create` |
| `linear.issue-update` | notify | `plan_issue_update` | `commit_issue_update` |
| `linear.status-update` | notify | `plan_status_update` | `commit_status_update` |
| `linear.document-save` | local | `plan_document_save` | `commit_document_save` |
| `linear.review-submit` | notify | `plan_review_submit` | `commit_review_submit` |
| `linear.notification-mark` | local | `plan_notification_mark` | `commit_notification_mark` |
| `linear.issue-share` | notify | `plan_issue_share` | `commit_issue_share` |

### Bus events

`rpc.linear.changed`, `rpc.linear.status`, `rpc.linear.account`
<!-- /generated:capabilities -->

## Errors

<!-- generated:errors -->
| Code | Meaning |
|---|---|
| `NEEDS_SIGN_IN` | the account is not signed in |
| `SCOPE_MISSING` | the call needs a scope the person has not confirmed |
| `ACCOUNT_REQUIRED` | the plugin serves several accounts and the call names none |
| `ACCOUNT_UNKNOWN` | the call names an alias the plugin does not serve |
| `ACCOUNT_MISMATCH` | the item belongs to another account |
| `CURSOR_INVALID` | the cursor is malformed, or belongs to another source, account or scope |
| `CURSOR_EXPIRED` | the provider no longer keeps the history the cursor names |
| `RATE_LIMITED` | the provider asked the plugin to slow down |
| `BUDGET_EXCEEDED` | the read would cost more than the person allows |
| `SOURCE_DISABLED` | the person turned this source or action off |
| `TOO_LARGE` | the answer is larger than the source's maxBytes |
| `INPUT_INVALID` | the input does not match the method's schema |
| `SOURCE_UNKNOWN` | the plugin declares no such source |
| `SCHEMA_VIOLATION` | an answer does not keep the contract's shape |
| `PERMISSION_DENIED` | the person's grant does not cover the call, or the person declined the change |
| `PLAN_INVALID` | the plan is missing, or belongs to another method |
| `PLAN_USED` | the plan is already in flight or failed after starting |
| `GRANT_INVALID` | the action grant did not verify, or was already spent |
| `HOST_UNTESTED` | OpenCode is outside the plugin's tested range |
| `OPTIONS_INVALID` | the plugin's options do not match their schema |
| `UNAVAILABLE` | the provider could not be reached |
<!-- /generated:errors -->

## Development

```sh
npm ci --ignore-scripts
npm run check
```

`npm run check` runs the whole gate: lint, typecheck, bundle, the tests, the pack check, `plugin-kit check` and
`plugin-kit docs --check`. CI calls the organisation's reusable plugin CI at `master` in the `plugin` job, with
`opencode-version: "2.6.4"`, and it runs the same gate except the pack check, builds this site with
`mkdocs build --strict`, runs actionlint and installs the commit in OpenCode; the `pack` job runs `npm run pack`, the
`brand` job runs the brand guard and its self-test, the `docs` job builds the site strictly and proves its self-hosted
faces, and the `repo-check` job runs the organisation's repository standard at `master`. The required `ci` check needs
all five and fails unless each succeeded, so a site that does not build cannot merge. [CONTRIBUTING.md](CONTRIBUTING.md)
has the pull request rules, the manifest-first order for a new capability and the release steps.

## Release

Releases are tags, not npm packages. A release is prepared in one pull request, `chore(release): prepare vX.Y.Z`, with
the version in `package.json` and `package-lock.json` and the `CHANGELOG.md` section. The owner pushes the tag after
`master`'s CI passed; the release workflow calls the organisation's reusable plugin release, which checks that the
tag names the version, packs the tarball with the conformance report and `SHA256SUMS`, and creates the GitHub Release.
A consumer pins `github:we-the-rebel-alliance/linear-plugin#vX.Y.Z`.

## Licence

MIT. See [LICENSE](LICENSE).

Unofficial; not affiliated with Linear. Linear is a trademark of Linear Orbit, Inc.
