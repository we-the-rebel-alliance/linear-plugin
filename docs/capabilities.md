# Capabilities

Every method, source, action and bus event the manifest declares.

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

## Notes

- **`status`** takes no account. It reports the plugin's version, the OpenCode host, one entry per alias from
  OpenCode's MCP server list, the agents that lack the generated rules, and a next step. It reads no Linear content.
- **`probe`** reads one alias's owner and workspace, through `get_workspace` and `get_user`. It reads no issue and no
  notification.
- **`events_list`** reads the `linear` source for one alias: changes to issues assigned to that account and its
  notifications, oldest first. A cursor is bound to the plugin, source and account; another account's cursor is
  `CURSOR_INVALID`. One feed failing lists the other and names the failed feed in `failed[]` as `feed:issues` or
  `feed:notifications`, with that feed's position kept in the cursor.
- **`issues`** answers the `linear.issues` snapshot: up to fifty assigned issues as the contract's `list` output,
  most recently updated first, in every state. It is a sample, not a count. It reads only `list_issues`; the identity
  reads (`get_workspace`, `get_user`) belong to `probe`, and to the activity page's own identity check.
- **`notifications_read`** answers the `linear.notifications` snapshot: up to thirty inbox notifications, newest first,
  as the contract's `inbox` output, with the actor, a short preview and the issue's link. An unread assignment or
  mention is marked important. It is a sample, not a count of unread items; `unread` is `null`, because one page
  cannot prove a total.
- **`projects_read`** and **`cycles_read`** answer the `linear.projects` and `linear.cycles` snapshots: up to fifty
  active projects (newest update) or cycles (latest start) as the contract's `table` output. A progress cell is Linear's
  fraction as a whole percent. A row whose name or title holds a credential is dropped, never shown.
- **`probe`** names the source it was asked about, so a collector that binds `linear.projects` or `linear.cycles`
  sees its own source name.
- **The `mcp:` methods** are Linear's own MCP tools, declared one by one so each has its class: 42 reads, 26 writes,
  four sends, four deletes and two shares. `mcp:*` is one more write rule, emitted before them, so a tool Linear
  renames or adds is denied at `read-only` and asked at `ask-changes` instead of falling through to OpenCode's base
  allow-all. The server owns them; the manifest states their risk.
- **The activity source** is private, free, and 900 KB per page. Its event URLs are on `linear.app`. The issues
  snapshot is private, free, and 64 KB.
- **Eight actions, each a preview and a commit.** `linear.comment`, `linear.issue-create`, `linear.issue-update`,
  `linear.status-update`, `linear.document-save`, `linear.review-submit`, `linear.notification-mark` and
  `linear.issue-share` are the plugin's own writes. The planning read writes nothing and answers the exact change with
  its cost and whom it reaches; the commit takes only the `planId` the register minted, runs the one Linear tool the plan
  described, and answers Linear's identifier and link. The eight are honest about their effect: a comment, an issue, a
  status update, a review and a share reach people as `notify`; a document and a notification mark are `local`; a mark
  is also reversible.
- **Linear's own MCP tools** stay pass-through writes with no action, because `register` has no handler for an `mcp:`
  method and the tool names no preview and commit. Use them directly for the changes that need no preview.
- **Bus events:** `account` when status finds an alias that needs a sign-in or failed; `status` once when the plugin
  finishes setup; `changed` after a commit, once per source the action's `appliesTo` declares, so a collector re-reads
  that source. A read emits nothing.
