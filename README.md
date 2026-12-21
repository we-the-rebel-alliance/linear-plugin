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
page renders. It also owns eight actions: seven typed writes that preview the exact change before they commit it, and
`revoke`.

## What it does

- Find and read issues, projects, cycles, initiatives, documents and comments through Linear's 153 MCP tools.
- Follow changes to your assigned issues and your notifications as a cursor-based activity feed.
- Read the issues assigned to you as a list snapshot, your inbox as an inbox snapshot, and your projects and cycles as
  tables, for a page or an automation.
- Preview and commit seven common changes of the plugin's own: a comment, creating and updating an issue, a project
  status update, a document, marking a notification and sharing an issue, with `revoke` beside them.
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
  `git+https://github.com/we-the-rebel-alliance/plugin-contract.git#v0.0.0-beta`,
  resolved in `package-lock.json` to commit `06404083bb6a9f201e05c95410afefcbee0ca570`;
  `@opencode/plugin` and `@opencode/sdk` at `2.5.1`, each with its `sha512` integrity in
  `package-lock.json` and provided at run time by the OpenCode host; and Linear's MCP server at
  `https://mcp.linear.app/mcp`, through the host's executors, with no version pin from this repository.
- **Run by:** a person's OpenCode, which adds the release tag with `opencode plugin add`, and the managed host, at
  `v0.0.4`, the release `deploy` pins through the app's curated pin. The host stays on that release until the app moves
  it to this repository's 0.0.0 line.

### Connection display

Hosts can load `./package.json` and `./presentation.v1.json` from the installed package without starting the plugin.
Use `./icon.svg`, `./icon-128.png` or `./icon-256.png` for the plugin. Supply your own product name, logo and theme through
[the presentation API](https://github.com/we-the-rebel-alliance/plugin-contract/blob/v0.0.0-beta/docs/reference/presentation.md).
The host chooses an available account method and verifies the selected account after approval.
Show only the scopes the current connection requests, then the scopes the provider actually grants.

## Highlights

- **Linear's own tools, unchanged.** Every one of the 153 live tools is declared and classified: 49 read, 75 write,
  five send, 23 delete and one share. A read is still allowed at `read-only`, because its own rule comes after the
  `mcp:*` wildcard.
- **A cursor-based activity feed.** A cursor is bound to the plugin, source and account, and a gap or a failed feed is
  named rather than guessed.
- **Four snapshots for a page.** Your assigned issues as a list, your inbox as an inbox, and your projects and cycles as
  tables, each a sample rather than a count.
- **Seven preview-then-commit writes.** Each planning read shows the exact change, its cost and whom it reaches, and the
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
opencode plugin add github:we-the-rebel-alliance/linear-plugin#v0.0.11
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
| `accounts_list` | read | none | `GetCurrentUser` |
| `probe` | read | optional | `GetCurrentUser` |
| `events_list` | read | optional | `GetCurrentUser`, `ListIssues`, `ListInboxNotifications` |
| `issues` | read | optional | `ListIssues` |
| `notifications_read` | read | optional | `ListInboxNotifications` |
| `projects_read` | read | optional | `ListProjects` |
| `cycles_read` | read | optional | `ListCycles` |
| `plan_comment` | read | optional | none |
| `commit_comment` | send | none | `RetrieveEntities`, `PostComment` |
| `plan_issue_create` | read | optional | none |
| `commit_issue_create` | write | none | `CreateIssue` |
| `plan_issue_update` | read | optional | none |
| `commit_issue_update` | write | none | `RetrieveEntities`, `UpdateIssue` |
| `plan_status_update` | read | optional | none |
| `commit_status_update` | send | none | `RetrieveEntities`, `CreateProjectUpdate` |
| `plan_document_save` | read | optional | none |
| `commit_document_save` | write | none | `CreateDocument` |
| `plan_notification_mark` | read | optional | none |
| `commit_notification_mark` | write | none | `UpdateInboxNotification` |
| `plan_issue_share` | read | optional | none |
| `commit_issue_share` | share | none | `RetrieveEntities`, `UpdateIssue` |
| `plan_revoke` | read | optional | none |
| `revoke` | write | none | none |
| `mcp:*` | write | optional | none |
| `mcp:AddTeamMember` | write | optional | `AddTeamMember` |
| `mcp:AggregateInitiatives` | read | optional | `AggregateInitiatives` |
| `mcp:AggregateProjects` | read | optional | `AggregateProjects` |
| `mcp:BulkAddTeamMember` | write | optional | `BulkAddTeamMember` |
| `mcp:BulkUpdateIssue` | write | optional | `BulkUpdateIssue` |
| `mcp:CheckTriageResponsibility` | read | optional | `CheckTriageResponsibility` |
| `mcp:CreateAttachmentFromUpload` | write | optional | `CreateAttachmentFromUpload` |
| `mcp:CreateAutomation` | write | optional | `CreateAutomation` |
| `mcp:CreateDocument` | write | optional | `CreateDocument` |
| `mcp:CreateDocumentTemplate` | write | optional | `CreateDocumentTemplate` |
| `mcp:CreateFile` | write | optional | `CreateFile` |
| `mcp:CreateInitiative` | write | optional | `CreateInitiative` |
| `mcp:CreateInitiativeLabel` | write | optional | `CreateInitiativeLabel` |
| `mcp:CreateInitiativeUpdate` | send | optional | `CreateInitiativeUpdate` |
| `mcp:CreateInitiativeView` | write | optional | `CreateInitiativeView` |
| `mcp:CreateIssue` | write | optional | `CreateIssue` |
| `mcp:CreateIssueLabel` | write | optional | `CreateIssueLabel` |
| `mcp:CreateIssueTemplate` | write | optional | `CreateIssueTemplate` |
| `mcp:CreateIssueView` | write | optional | `CreateIssueView` |
| `mcp:CreateProject` | write | optional | `CreateProject` |
| `mcp:CreateProjectLabel` | write | optional | `CreateProjectLabel` |
| `mcp:CreateProjectMilestone` | write | optional | `CreateProjectMilestone` |
| `mcp:CreateProjectSlackChannel` | write | optional | `CreateProjectSlackChannel` |
| `mcp:CreateProjectTemplate` | write | optional | `CreateProjectTemplate` |
| `mcp:CreateProjectUpdate` | send | optional | `CreateProjectUpdate` |
| `mcp:CreateProjectView` | write | optional | `CreateProjectView` |
| `mcp:CreateTeam` | write | optional | `CreateTeam` |
| `mcp:CreateTeamResource` | write | optional | `CreateTeamResource` |
| `mcp:CreateUserSkill` | write | optional | `CreateUserSkill` |
| `mcp:CreateWorkspaceResource` | write | optional | `CreateWorkspaceResource` |
| `mcp:DeleteAttachment` | delete | optional | `DeleteAttachment` |
| `mcp:DeleteAutomation` | delete | optional | `DeleteAutomation` |
| `mcp:DeleteComment` | delete | optional | `DeleteComment` |
| `mcp:DeleteDocument` | delete | optional | `DeleteDocument` |
| `mcp:DeleteDocumentTemplate` | delete | optional | `DeleteDocumentTemplate` |
| `mcp:DeleteInitiative` | delete | optional | `DeleteInitiative` |
| `mcp:DeleteInitiativeLabel` | delete | optional | `DeleteInitiativeLabel` |
| `mcp:DeleteInitiativeUpdate` | delete | optional | `DeleteInitiativeUpdate` |
| `mcp:DeleteInitiativeUpdateDraft` | delete | optional | `DeleteInitiativeUpdateDraft` |
| `mcp:DeleteInitiativeView` | delete | optional | `DeleteInitiativeView` |
| `mcp:DeleteIssue` | delete | optional | `DeleteIssue` |
| `mcp:DeleteIssueLabel` | delete | optional | `DeleteIssueLabel` |
| `mcp:DeleteIssueView` | delete | optional | `DeleteIssueView` |
| `mcp:DeleteProject` | delete | optional | `DeleteProject` |
| `mcp:DeleteProjectLabel` | delete | optional | `DeleteProjectLabel` |
| `mcp:DeleteProjectMilestone` | delete | optional | `DeleteProjectMilestone` |
| `mcp:DeleteProjectUpdate` | delete | optional | `DeleteProjectUpdate` |
| `mcp:DeleteProjectUpdateDraft` | delete | optional | `DeleteProjectUpdateDraft` |
| `mcp:DeleteProjectView` | delete | optional | `DeleteProjectView` |
| `mcp:DeleteReviewCriterion` | delete | optional | `DeleteReviewCriterion` |
| `mcp:DeleteTeamResource` | delete | optional | `DeleteTeamResource` |
| `mcp:DeleteUserSkill` | delete | optional | `DeleteUserSkill` |
| `mcp:DeleteWorkspaceResource` | delete | optional | `DeleteWorkspaceResource` |
| `mcp:DescribeEntityTypes` | read | optional | `DescribeEntityTypes` |
| `mcp:EditAutomation` | write | optional | `EditAutomation` |
| `mcp:EditComment` | write | optional | `EditComment` |
| `mcp:ExtractImages` | read | optional | `ExtractImages` |
| `mcp:GetCurrentUser` | read | optional | `GetCurrentUser` |
| `mcp:GetProjectUpdateDraft` | read | optional | `GetProjectUpdateDraft` |
| `mcp:GetRiskAssessment` | read | optional | `GetRiskAssessment` |
| `mcp:ListAutomationRepositories` | read | optional | `ListAutomationRepositories` |
| `mcp:ListAutomations` | read | optional | `ListAutomations` |
| `mcp:ListCycles` | read | optional | `ListCycles` |
| `mcp:ListDocumentTemplates` | read | optional | `ListDocumentTemplates` |
| `mcp:ListDocuments` | read | optional | `ListDocuments` |
| `mcp:ListEligibleTeamsForSkillSharing` | read | optional | `ListEligibleTeamsForSkillSharing` |
| `mcp:ListInboxNotifications` | read | optional | `ListInboxNotifications` |
| `mcp:ListInitiativeLabels` | read | optional | `ListInitiativeLabels` |
| `mcp:ListInitiativeUpdates` | read | optional | `ListInitiativeUpdates` |
| `mcp:ListInitiativeViews` | read | optional | `ListInitiativeViews` |
| `mcp:ListInitiativesInView` | read | optional | `ListInitiativesInView` |
| `mcp:ListIssueLabels` | read | optional | `ListIssueLabels` |
| `mcp:ListIssueTemplates` | read | optional | `ListIssueTemplates` |
| `mcp:ListIssueViews` | read | optional | `ListIssueViews` |
| `mcp:ListIssues` | read | optional | `ListIssues` |
| `mcp:ListProjectLabels` | read | optional | `ListProjectLabels` |
| `mcp:ListProjectTemplates` | read | optional | `ListProjectTemplates` |
| `mcp:ListProjectUpdates` | read | optional | `ListProjectUpdates` |
| `mcp:ListProjectViews` | read | optional | `ListProjectViews` |
| `mcp:ListProjects` | read | optional | `ListProjects` |
| `mcp:ListReviewCriteria` | read | optional | `ListReviewCriteria` |
| `mcp:ListTeamMembers` | read | optional | `ListTeamMembers` |
| `mcp:ListTeamResources` | read | optional | `ListTeamResources` |
| `mcp:ListTeams` | read | optional | `ListTeams` |
| `mcp:ListUserSkills` | read | optional | `ListUserSkills` |
| `mcp:ListUsers` | read | optional | `ListUsers` |
| `mcp:ListWorkspaceResources` | read | optional | `ListWorkspaceResources` |
| `mcp:MergeInitiativeLabels` | write | optional | `MergeInitiativeLabels` |
| `mcp:MergeIssueLabels` | write | optional | `MergeIssueLabels` |
| `mcp:MergeProjectLabels` | write | optional | `MergeProjectLabels` |
| `mcp:PinDocument` | write | optional | `PinDocument` |
| `mcp:PostComment` | send | optional | `PostComment` |
| `mcp:PrepareFileUpload` | write | optional | `PrepareFileUpload` |
| `mcp:QueryInitiativeActivity` | read | optional | `QueryInitiativeActivity` |
| `mcp:QueryIssueActivity` | read | optional | `QueryIssueActivity` |
| `mcp:QueryProjectActivity` | read | optional | `QueryProjectActivity` |
| `mcp:ReadFile` | read | optional | `ReadFile` |
| `mcp:ReadSkillGuide` | read | optional | `ReadSkillGuide` |
| `mcp:RemoveTeamMember` | write | optional | `RemoveTeamMember` |
| `mcp:ReportMissingFeature` | send | optional | `ReportMissingFeature` |
| `mcp:RerunPullRequestReview` | send | optional | `RerunPullRequestReview` |
| `mcp:ResolveComment` | write | optional | `ResolveComment` |
| `mcp:RestoreDocument` | write | optional | `RestoreDocument` |
| `mcp:RestoreInitiative` | write | optional | `RestoreInitiative` |
| `mcp:RestoreInitiativeLabel` | write | optional | `RestoreInitiativeLabel` |
| `mcp:RestoreIssue` | write | optional | `RestoreIssue` |
| `mcp:RestoreIssueLabel` | write | optional | `RestoreIssueLabel` |
| `mcp:RestoreProject` | write | optional | `RestoreProject` |
| `mcp:RestoreProjectLabel` | write | optional | `RestoreProjectLabel` |
| `mcp:RetireInitiativeLabel` | write | optional | `RetireInitiativeLabel` |
| `mcp:RetireIssueLabel` | write | optional | `RetireIssueLabel` |
| `mcp:RetireProjectLabel` | write | optional | `RetireProjectLabel` |
| `mcp:RetrieveEntities` | read | optional | `RetrieveEntities` |
| `mcp:RunAutomation` | write | optional | `RunAutomation` |
| `mcp:SaveReviewCriterion` | write | optional | `SaveReviewCriterion` |
| `mcp:SearchDocumentation` | read | optional | `SearchDocumentation` |
| `mcp:SearchEntities` | read | optional | `SearchEntities` |
| `mcp:SetReminder` | write | optional | `SetReminder` |
| `mcp:ShareDocument` | share | optional | `ShareDocument` |
| `mcp:SuggestDocumentProperties` | read | optional | `SuggestDocumentProperties` |
| `mcp:SuggestIconProperties` | read | optional | `SuggestIconProperties` |
| `mcp:SuggestInitiativeProperties` | read | optional | `SuggestInitiativeProperties` |
| `mcp:SuggestIssueProperties` | read | optional | `SuggestIssueProperties` |
| `mcp:SuggestProjectProperties` | read | optional | `SuggestProjectProperties` |
| `mcp:UpdateAutomation` | write | optional | `UpdateAutomation` |
| `mcp:UpdateCycle` | write | optional | `UpdateCycle` |
| `mcp:UpdateDocument` | write | optional | `UpdateDocument` |
| `mcp:UpdateDocumentTemplate` | write | optional | `UpdateDocumentTemplate` |
| `mcp:UpdateInboxNotification` | write | optional | `UpdateInboxNotification` |
| `mcp:UpdateInitiative` | write | optional | `UpdateInitiative` |
| `mcp:UpdateInitiativeLabel` | write | optional | `UpdateInitiativeLabel` |
| `mcp:UpdateInitiativeUpdate` | write | optional | `UpdateInitiativeUpdate` |
| `mcp:UpdateInitiativeView` | write | optional | `UpdateInitiativeView` |
| `mcp:UpdateIssue` | write | optional | `UpdateIssue` |
| `mcp:UpdateIssueLabel` | write | optional | `UpdateIssueLabel` |
| `mcp:UpdateIssueTemplate` | write | optional | `UpdateIssueTemplate` |
| `mcp:UpdateIssueView` | write | optional | `UpdateIssueView` |
| `mcp:UpdateProject` | write | optional | `UpdateProject` |
| `mcp:UpdateProjectLabel` | write | optional | `UpdateProjectLabel` |
| `mcp:UpdateProjectMilestone` | write | optional | `UpdateProjectMilestone` |
| `mcp:UpdateProjectTemplate` | write | optional | `UpdateProjectTemplate` |
| `mcp:UpdateProjectUpdate` | write | optional | `UpdateProjectUpdate` |
| `mcp:UpdateProjectView` | write | optional | `UpdateProjectView` |
| `mcp:UpdatePullRequestReviewFinding` | write | optional | `UpdatePullRequestReviewFinding` |
| `mcp:UpdateRiskAssessment` | write | optional | `UpdateRiskAssessment` |
| `mcp:UpdateTeam` | write | optional | `UpdateTeam` |
| `mcp:UpdateTeamMemberRole` | write | optional | `UpdateTeamMemberRole` |
| `mcp:UpdateTeamResource` | write | optional | `UpdateTeamResource` |
| `mcp:UpdateUserSkill` | write | optional | `UpdateUserSkill` |
| `mcp:UpdateWorkspaceResource` | write | optional | `UpdateWorkspaceResource` |
| `mcp:UpsertInitiativeUpdateDraft` | write | optional | `UpsertInitiativeUpdateDraft` |
| `mcp:UpsertProjectUpdateDraft` | write | optional | `UpsertProjectUpdateDraft` |
| `mcp:ViewImage` | read | optional | `ViewImage` |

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
