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

OpenCode holds the credentials in its MCP servers; this plugin holds no token. It adds seven reads of its own on top of
Linear's tools: the activity feed a collector follows, and the assigned-issues, inbox, projects, cycles, documents and
initiatives snapshots a page renders. It also owns fourteen actions: thirteen typed writes that preview the exact
change before they commit it, and `revoke`.

## What it does

- Find and read issues, projects, cycles, initiatives, documents and comments through Linear's 153 MCP tools.
- Follow changes to your assigned issues and your notifications as a cursor-based activity feed.
- Read the issues assigned to you as a list snapshot, your inbox as an inbox snapshot, and your projects, cycles,
  documents and initiatives as tables, for a page or an automation.
- Preview and commit thirteen common changes of the plugin's own: a comment, creating and updating an issue, a project
  and its status update, a project milestone, an issue label, an issue reminder, a document, marking a notification,
  sharing and deleting an issue, with `revoke` beside them.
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
- **Publishes:** `v0.0.14` is a release for OpenCode 2.6.7. Its `./server` export speaks OpenCode's plugin API `2.6.7`
  and the contract's capability schema version `2`; OpenCode `2.6.7` is the supported beta target with `tested` empty
  pending release qualification, and other versions start and report themselves as untested, refusing only when a
  required API is missing. Nothing is published to npm.
- **Consumes:** `@we-the-rebel-alliance/plugin-contract` `v0.8.3` (`git+https://github.com/we-the-rebel-alliance/plugin-contract.git#v0.8.3`), at commit `cccf84a31421717b335bde9f7d06bf86e5a863ec`; `@opencode/plugin` and
  `@opencode/sdk` at `2.6.7`, each with its `sha512` integrity in `package-lock.json` and provided at run time by the
  OpenCode host; and Linear's MCP server at `https://mcp.linear.app/mcp`, through the host's executors, with no version
  pin from this repository.
- **Run by:** a person's stock OpenCode, targeting the supported beta host `2.6.7` (other versions start and report
  untested status, refusing only if a required API is missing), which adds a beta tag with `opencode plugin add`.

### Connection display

Hosts can load `./package.json` and `./presentation.v1.json` from the installed package without starting the plugin.
Use `./icon.svg`, `./icon-128.png` or `./icon-256.png` for the plugin. Supply your own product name, logo and theme through
[the presentation API](https://github.com/we-the-rebel-alliance/plugin-contract/blob/v0.8.3/docs/reference/presentation.md).
The sidecar stays at presentation v1. The host chooses an available account method, owns the deployment brand and
verifies the selected account after approval. Show only the scopes the current connection requests, then the scopes the
provider actually grants; a wrong account, workspace or callback never appears connected. The probe owner id is
`linear:<exact GetCurrentUser.id>`; email is never used as identity, a workspace is retained only as provider-reported
observation, and the host verifies any issuer or workspace binding from credential evidence.

## Highlights

- **Linear's own tools, pinned to the reviewed catalogue.** Every one of the 153 live tools is declared and
  classified: 49 read, 59 write, six send, 26 delete, one share and 12 admin. Each declared tool carries its own reviewed row
  and policy; no `mcp:*` wildcard row is declared. A declared read is still allowed at `read-only`.
- **A cursor-based activity feed.** A cursor is bound to the plugin, source, account, exact owner/workspace, consent
  projection and host-asserted principal and grant context; a gap or failed feed is named rather than guessed, and a
  failed feed keeps its seen hashes for the retry.
- **Six snapshots for a page.** Your assigned issues (`x-linear/issues`), inbox (`x-linear/inbox`), projects,
  cycles, documents and initiatives (tables) walk every page they fit and explicitly set `truncated` with a notice when
  the output shape or byte cap leaves data out.
- **Fourteen actions: thirteen preview-then-commit writes and `revoke`.** Each planning read writes nothing and shows
  the exact change, its cost and whom it reaches; the commit runs only the plan it stored, replays a completed result
  without repeating the write, and nudges only the sources it changed.
- **Personal, whole-source reads.** All seven sources declare category `work`, `private: true`, nonempty operations and
  no user filter; a grant confirms the whole source within its fixed input and bounds. The activity feed carries actors
  in the `linear` identity namespace, and nothing is inferred from notification prose.
- **One account per alias.** `linear` for the default, `linear-<alias>` for the others, each signed in through
  `/mcps` or `opencode mcp auth <server>`. In an app that has no `/mcps`, open its list of MCP servers in the settings and sign in there.
- **One ceiling for everything.** `all`, `ask-changes` or `read-only` covers the plugin's reads and Linear's tools.
  Under `all` every method runs by default unless its `effect` is `deny`; `ask-changes` asks before every mutating
  method, and `read-only` denies every mutating method. Manifest `effect: "deny"` entries and explicit user OpenCode
  rules always apply; no `mcp:*` wildcard row is declared. A host-supplied grant that fails verification still fails
  closed.
- **No runtime dependencies.** The built entry is committed, so the install needs no build step.
- **Provider text is data.** Every answer is marked `trust: "untrusted"`, and a title never chooses the next tool.
- **Two skills, loaded when connected.** `linear` for reads and `linear-write` for changes stay unregistered until at least one account is ready.
- **The contract's error shape.** Every failure reads `CODE: What happened. Next step: What to do.`

## 30-second start

```sh
# install the plugin
opencode plugin add github:we-the-rebel-alliance/linear-plugin#v0.0.14
opencode reload

# open OpenCode, run /mcps, choose linear and sign in (or: opencode mcp auth linear), then ask:
# "What is assigned to me in Linear this week?"
opencode
```

## Documentation

- **Getting started**: [installation](docs/getting-started/installation.md),
  [quickstart](docs/getting-started/quickstart.md), [configuration](docs/configuration.md).
- **Guides**: [accounts](docs/accounts.md), [writing changes](docs/guides/changes.md),
  [automations](docs/automations.md), [security](docs/security.md).
- **Reference**: [capabilities](docs/capabilities.md), [contract](docs/reference/contract.md),
  [errors](docs/reference/errors.md).
- **Development**: [architecture](docs/architecture.md), [testing](docs/development/testing.md),
  [CI](docs/development/ci.md), [release](docs/development/release.md).

## Capabilities

<!-- generated:capabilities -->
### Methods

| Method | Class | Accounts | Operations |
|---|---|---|---|
| `status` | read | none | none |
| `accounts_list` | read | none | `GetCurrentUser` |
| `accounts_add` | admin | none | `accounts.add` |
| `accounts_remove` | admin | none | `accounts.remove` |
| `probe` | read | optional | `GetCurrentUser` |
| `events_list` | read | optional | `GetCurrentUser`, `ListIssues`, `ListInboxNotifications` |
| `issues` | read | optional | `ListIssues` |
| `notifications_read` | read | optional | `ListInboxNotifications` |
| `projects_read` | read | optional | `ListProjects` |
| `cycles_read` | read | optional | `ListCycles` |
| `documents_read` | read | optional | `ListDocuments` |
| `initiatives_read` | read | optional | `ListInitiativesInView` |
| `plan_project_create` | read | optional | `GetCurrentUser` |
| `commit_project_create` | write | none | `GetCurrentUser`, `RetrieveEntities`, `CreateProject` |
| `plan_project_update` | read | optional | `GetCurrentUser` |
| `commit_project_update` | write | none | `GetCurrentUser`, `RetrieveEntities`, `UpdateProject` |
| `plan_milestone_create` | read | optional | `GetCurrentUser` |
| `commit_milestone_create` | write | none | `GetCurrentUser`, `RetrieveEntities`, `CreateProjectMilestone` |
| `plan_label_create` | read | optional | `GetCurrentUser` |
| `commit_label_create` | write | none | `GetCurrentUser`, `RetrieveEntities`, `CreateIssueLabel` |
| `plan_reminder_set` | read | optional | `GetCurrentUser` |
| `commit_reminder_set` | write | none | `GetCurrentUser`, `RetrieveEntities`, `SetReminder` |
| `plan_issue_delete` | read | optional | `GetCurrentUser` |
| `commit_issue_delete` | delete | none | `GetCurrentUser`, `RetrieveEntities`, `DeleteIssue` |
| `plan_comment` | read | optional | `GetCurrentUser` |
| `commit_comment` | send | none | `GetCurrentUser`, `RetrieveEntities`, `PostComment` |
| `plan_issue_create` | read | optional | `GetCurrentUser` |
| `commit_issue_create` | write | none | `GetCurrentUser`, `CreateIssue` |
| `plan_issue_update` | read | optional | `GetCurrentUser` |
| `commit_issue_update` | write | none | `GetCurrentUser`, `RetrieveEntities`, `UpdateIssue` |
| `plan_status_update` | read | optional | `GetCurrentUser` |
| `commit_status_update` | send | none | `GetCurrentUser`, `RetrieveEntities`, `CreateProjectUpdate` |
| `plan_document_save` | read | optional | `GetCurrentUser` |
| `commit_document_save` | write | none | `GetCurrentUser`, `CreateDocument` |
| `plan_notification_mark` | read | optional | `GetCurrentUser` |
| `commit_notification_mark` | write | none | `GetCurrentUser`, `UpdateInboxNotification` |
| `plan_issue_share` | read | optional | `GetCurrentUser` |
| `commit_issue_share` | share | none | `GetCurrentUser`, `RetrieveEntities`, `UpdateIssue` |
| `plan_revoke` | read | optional | none |
| `revoke` | write | none | none |
| `mcp:AddTeamMember` | admin | optional | `AddTeamMember` |
| `mcp:AggregateInitiatives` | read | optional | `AggregateInitiatives` |
| `mcp:AggregateProjects` | read | optional | `AggregateProjects` |
| `mcp:BulkAddTeamMember` | admin | optional | `BulkAddTeamMember` |
| `mcp:BulkUpdateIssue` | write | optional | `BulkUpdateIssue` |
| `mcp:CheckTriageResponsibility` | read | optional | `CheckTriageResponsibility` |
| `mcp:CreateAttachmentFromUpload` | write | optional | `CreateAttachmentFromUpload` |
| `mcp:CreateAutomation` | admin | optional | `CreateAutomation` |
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
| `mcp:CreateProjectSlackChannel` | send | optional | `CreateProjectSlackChannel` |
| `mcp:CreateProjectTemplate` | write | optional | `CreateProjectTemplate` |
| `mcp:CreateProjectUpdate` | send | optional | `CreateProjectUpdate` |
| `mcp:CreateProjectView` | write | optional | `CreateProjectView` |
| `mcp:CreateTeam` | admin | optional | `CreateTeam` |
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
| `mcp:EditAutomation` | admin | optional | `EditAutomation` |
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
| `mcp:MergeInitiativeLabels` | delete | optional | `MergeInitiativeLabels` |
| `mcp:MergeIssueLabels` | delete | optional | `MergeIssueLabels` |
| `mcp:MergeProjectLabels` | delete | optional | `MergeProjectLabels` |
| `mcp:PinDocument` | write | optional | `PinDocument` |
| `mcp:PostComment` | send | optional | `PostComment` |
| `mcp:PrepareFileUpload` | write | optional | `PrepareFileUpload` |
| `mcp:QueryInitiativeActivity` | read | optional | `QueryInitiativeActivity` |
| `mcp:QueryIssueActivity` | read | optional | `QueryIssueActivity` |
| `mcp:QueryProjectActivity` | read | optional | `QueryProjectActivity` |
| `mcp:ReadFile` | read | optional | `ReadFile` |
| `mcp:ReadSkillGuide` | read | optional | `ReadSkillGuide` |
| `mcp:RemoveTeamMember` | admin | optional | `RemoveTeamMember` |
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
| `mcp:RunAutomation` | admin | optional | `RunAutomation` |
| `mcp:SaveReviewCriterion` | admin | optional | `SaveReviewCriterion` |
| `mcp:SearchDocumentation` | read | optional | `SearchDocumentation` |
| `mcp:SearchEntities` | read | optional | `SearchEntities` |
| `mcp:SetReminder` | write | optional | `SetReminder` |
| `mcp:ShareDocument` | share | optional | `ShareDocument` |
| `mcp:SuggestDocumentProperties` | read | optional | `SuggestDocumentProperties` |
| `mcp:SuggestIconProperties` | read | optional | `SuggestIconProperties` |
| `mcp:SuggestInitiativeProperties` | read | optional | `SuggestInitiativeProperties` |
| `mcp:SuggestIssueProperties` | read | optional | `SuggestIssueProperties` |
| `mcp:SuggestProjectProperties` | read | optional | `SuggestProjectProperties` |
| `mcp:UpdateAutomation` | admin | optional | `UpdateAutomation` |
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
| `mcp:UpdateRiskAssessment` | admin | optional | `UpdateRiskAssessment` |
| `mcp:UpdateTeam` | admin | optional | `UpdateTeam` |
| `mcp:UpdateTeamMemberRole` | admin | optional | `UpdateTeamMemberRole` |
| `mcp:UpdateTeamResource` | write | optional | `UpdateTeamResource` |
| `mcp:UpdateUserSkill` | write | optional | `UpdateUserSkill` |
| `mcp:UpdateWorkspaceResource` | write | optional | `UpdateWorkspaceResource` |
| `mcp:UpsertInitiativeUpdateDraft` | write | optional | `UpsertInitiativeUpdateDraft` |
| `mcp:UpsertProjectUpdateDraft` | write | optional | `UpsertProjectUpdateDraft` |
| `mcp:ViewImage` | read | optional | `ViewImage` |

### Sources

| Source | Kind | Reads or output | Method | Category | Private | Operations | Cost |
|---|---|---|---|---|---|---|---|
| `linear.activity` | events | `issue` | `events_list` | work | true | `GetCurrentUser`, `ListIssues`, `ListInboxNotifications` | free |
| `linear.issues` | snapshot | `x-linear/issues` | `issues` | work | true | `ListIssues` | free |
| `linear.notifications` | snapshot | `x-linear/inbox` | `notifications_read` | work | true | `ListInboxNotifications` | free |
| `linear.projects` | snapshot | `table` | `projects_read` | work | true | `ListProjects` | free |
| `linear.cycles` | snapshot | `table` | `cycles_read` | work | true | `ListCycles` | free |
| `linear.documents` | snapshot | `table` | `documents_read` | work | true | `ListDocuments` | free |
| `linear.initiatives` | snapshot | `table` | `initiatives_read` | work | true | `ListInitiativesInView` | free |

### Actions

| Action | Effects | Preview | Commit |
|---|---|---|---|
| `linear.revoke` | local | `plan_revoke` | `revoke` |
| `linear.comment` | notify | `plan_comment` | `commit_comment` |
| `linear.issue-create` | notify | `plan_issue_create` | `commit_issue_create` |
| `linear.issue-update` | notify | `plan_issue_update` | `commit_issue_update` |
| `linear.status-update` | notify | `plan_status_update` | `commit_status_update` |
| `linear.document-save` | local | `plan_document_save` | `commit_document_save` |
| `linear.notification-mark` | local | `plan_notification_mark` | `commit_notification_mark` |
| `linear.issue-share` | notify | `plan_issue_share` | `commit_issue_share` |
| `linear.project-create` | notify | `plan_project_create` | `commit_project_create` |
| `linear.project-update` | notify | `plan_project_update` | `commit_project_update` |
| `linear.milestone-create` | notify | `plan_milestone_create` | `commit_milestone_create` |
| `linear.label-create` | local | `plan_label_create` | `commit_label_create` |
| `linear.reminder-set` | local | `plan_reminder_set` | `commit_reminder_set` |
| `linear.issue-delete` | irreversible | `plan_issue_delete` | `commit_issue_delete` |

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
| `NOT_FOUND` | the requested item does not exist |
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
`opencode-version: "2.6.7"`, and it runs the same gate except the pack check, builds this site with
`mkdocs build --strict`, runs actionlint and installs the commit in OpenCode; the `pack` job runs `npm run pack`, the
`brand` job runs the brand guard and its self-test, the `docs` job builds the site strictly and proves its self-hosted
faces, and the `repo-check` job runs repository check v2 at commit `1d5cdcc4ce63e6419b3a53ed2f0ce13aa1f173d1` with
its scripts pinned to that commit and the site asset and `llms.txt` checks enabled. The required `ci` check needs
all five and fails unless each succeeded, so a site that does not build cannot merge. [CONTRIBUTING.md](CONTRIBUTING.md)
has the pull request rules, the manifest-first order for a new capability and the release steps.

## Release

An annotated tag `v<version>` on a green commit of `master` starts `.github/workflows/release.yml`, which calls the
reusable plugin release workflow at `676c58ee37ae4d3661ffca68150f37bfe84adabc`. `v0.0.14` is a release for
OpenCode 2.6.7.

## Licence

MIT. See [LICENSE](LICENSE).

Unofficial; not affiliated with Linear. Linear is a trademark of Linear Orbit, Inc.
