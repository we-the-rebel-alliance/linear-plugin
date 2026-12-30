# Capabilities

Every method, source, action and bus event the manifest declares.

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

## Notes

- **`status`** takes no account. It reports the plugin's version, the OpenCode host, one entry per alias from
  OpenCode's MCP server list, the agents that lack the generated rules, and a next step. It reads no Linear content.
- **`probe`** reads one alias's owner and workspace, through `GetCurrentUser`. The owner id is
  `linear:<exact GetCurrentUser.id>`; email is not identity and no `mailto:` authority is invented. A workspace appears
  as provider-reported label data (`linear-workspace:<organization.id>` when both id and label are returned), never as
  a verified issuer; the host verifies issuer and workspace binding from credential evidence. It reads no issue and no
  notification. The answer names the source it was asked about, so a collector that binds `linear.projects` or
  `linear.cycles` sees its own source name.
- **`events_list`** reads the `linear` source for one alias: changes to issues assigned to that account and its
  notifications, oldest first. A cursor is bound to the plugin, source, account, exact owner/workspace observation,
  consent projection and host-asserted principal and grant context; another account, owner, workspace, consent or
  principal is `CURSOR_INVALID`. One feed failing lists the other and names the failed feed in `failed[]` as
  `feed:issues` or `feed:notifications`, with that feed's position and seen hashes preserved in the cursor.
- **`issues`** answers `linear.issues` as the extension output `x-linear/issues`: it walks list pages up to fifty
  assigned issues, most recently updated first, in every state, and always carries `truncated`; when the fifty-row
  ceiling or the 64 KB cap leaves data out, `truncated` is `true` with a `notice`. It reads only `ListIssues`; the
  identity read (`GetCurrentUser`) belongs to `probe`, and to the activity page's own identity check.
- **`notifications_read`** answers `linear.notifications` as the extension output `x-linear/inbox`: it walks pages up to
  thirty inbox notifications, newest first, with a short preview and the issue's link, and always carries `truncated`;
  when the thirty-row ceiling or 64 KB cap leaves data out, `truncated` is `true` with a `notice`. An unread assignment
  or mention is marked important. `unread` stays `null`, because a capped sample cannot prove a total.
- **`projects_read`**, **`cycles_read`**, **`documents_read`** and **`initiatives_read`** answer the `linear.projects`,
  `linear.cycles`, `linear.documents` and `linear.initiatives` snapshots as the contract's `table` output. They walk
  every page they can fit within 500 rows and 64 KB and set `truncated` with a `notice` when more data remains. A
  progress cell is Linear's fraction as a whole percent, whether the live answer states it as a number or as text such
  as `"0.5"` or `"50%"`. A row whose name or title holds a credential is dropped, never shown.
- **The `mcp:` methods** are Linear's own MCP tools, declared one by one from the captured 153-tool catalogue so each
  keeps its class: 49 reads, 59 writes, six sends, 26 deletes, one share and 12 admin. The reviewed concrete expansion
  is pinned by digest, and each row claims only its own operation. Under `access: all` every one runs by default unless
  it carries `effect: deny`, `ask-changes` asks before every mutating tool and `read-only` denies every one. Each of
  the 153 concrete rows keeps its own class and policy, and no `mcp:*` wildcard row is declared. The server owns the
  tools; the manifest states their risk.
- **Every source is personal work data.** All seven declare category `work`, `private: true`, nonempty operations and
  cost `free`; none exposes a user filter, so a grant confirms the whole source within its fixed input and bounds, and
  a snapshot declares no params. The activity source is 900 KB per page and declares the `linear` identity service for
  its `linear:<user-id>` actors; notification events invent no actor from prose. The issues, notifications, projects,
  cycles, documents and initiatives snapshots are 64 KB.
- **Each source's signals are backed.** `linear.activity`, `linear.issues`, `linear.notifications`, `linear.projects`
  and `linear.documents` advertise `bus` because a successful action commit emits `changed` for them. `linear.cycles`
  and `linear.initiatives` are pull only because no plugin action writes a cycle or initiative.
- **Fourteen actions: thirteen typed writes, each a preview and a commit, and `revoke`.** `linear.comment`,
  `linear.issue-create`, `linear.issue-update`, `linear.status-update`, `linear.document-save`,
  `linear.notification-mark`, `linear.issue-share`, `linear.project-create`, `linear.project-update`,
  `linear.milestone-create`, `linear.label-create`, `linear.reminder-set` and `linear.issue-delete` are the plugin's own
  writes, each over a live Linear MCP tool named in its `operations`. The planning read writes nothing and answers the
  exact change with its cost and whom it reaches; the commit takes only the `planId` the register minted, resolves an
  identifier to a UUID where the live tool needs one, runs the one Linear tool the plan described, and answers Linear's
  identifier and link. The fourteen declare their effects: a comment, an issue, a status update, a share, a project,
  a milestone and a label reach people as `notify`; a document, a notification mark, a reminder and a revoke are `local`;
  an issue delete is `irreversible`. All fourteen declare `reversible: false` because none has a separate tested undo
  action. `revoke` previews `revoked: false`
  and commits `revoked: true` only after an active connection is cleared; an absent connection returns false and a
  rejected clearing fails instead of claiming success.
- **Linear's own MCP tools** stay pass-through methods with no action, because `register` has no handler for an `mcp:`
  method and the tool names no preview and commit. Use them directly for reads and changes that need no preview.
- **Bus events:** `account` when status finds an alias that needs a sign-in or failed; `status` once when the plugin
  finishes setup; `changed` after a commit, once per source the action's `appliesTo` declares, so a collector re-reads
  that source. A read emits nothing.

## Where each action fits

Each action declares its sources, its event binding and the input field for the person's own words, or states why it fits
no event.

| Action | Sources | Events | Words field or reason |
|---|---|---|---|
| `linear.revoke` | none | none | It resets a local account sign-in rather than acting on a Linear event. |
| `linear.comment` | `linear.activity`, `linear.issues` | `issue` (`issue` from `ids.issueId`) | `body` |
| `linear.issue-create` | none | none | It creates a new issue rather than acting on an existing event. |
| `linear.issue-update` | `linear.activity`, `linear.issues` | `issue` (`issue` from `ids.issueId`) | None: free-form text must not overwrite an issue title. |
| `linear.status-update` | `linear.projects` | none | `linear.projects` is a snapshot source and the plugin emits no project events. |
| `linear.document-save` | none | none | It saves a document and the plugin emits no document events. |
| `linear.notification-mark` | `linear.notifications` | none | Inbox notification events share `kind: "issue"` with issue events that carry no `ids.notificationId`. |
| `linear.issue-share` | `linear.activity`, `linear.issues` | `issue` (`issue` from `ids.issueId`) | None: the action takes only an issue identifier and recipient user UUIDs. |
| `linear.project-create` | `linear.projects` | none | It creates a new project rather than acting on an existing event. |
| `linear.project-update` | `linear.projects` | none | `linear.projects` is a snapshot source and the plugin emits no project events. |
| `linear.milestone-create` | `linear.projects` | none | `linear.projects` is a snapshot source and the plugin emits no milestone events. |
| `linear.label-create` | none | none | It creates a label and the plugin emits no label events. |
| `linear.reminder-set` | none | none | It sets one person's reminder and changes no source row. |
| `linear.issue-delete` | `linear.activity`, `linear.issues` | `issue` (`issue` from `ids.issueId`) | None: the action takes only an issue identifier. |
