# Writing changes

Two ways reach a change. The plugin owns fourteen actions: thirteen typed writes, each a preview and a commit over a
live Linear MCP tool, and `revoke`. Every other change is one of Linear's own tools, declared in the manifest with its
class so access can decide it.

## The plugin's own writes

Each is a planning read and a commit. The planning read writes nothing and answers the exact change with its cost and
whom it reaches; the commit takes only the `planId` the register minted, resolves an identifier to a UUID where the
live tool needs one, runs the one live Linear tool the plan described, and nudges the sources it changed.

| Action | Preview | Commit | Live tool | Effects |
| --- | --- | --- | --- | --- |
| `linear.revoke` | `plan_revoke` | `revoke` | local sign-in reset | local |
| `linear.comment` | `plan_comment` | `commit_comment` | `PostComment` | notify |
| `linear.issue-create` | `plan_issue_create` | `commit_issue_create` | `CreateIssue` | notify |
| `linear.issue-update` | `plan_issue_update` | `commit_issue_update` | `UpdateIssue` | notify |
| `linear.status-update` | `plan_status_update` | `commit_status_update` | `CreateProjectUpdate` | notify |
| `linear.document-save` | `plan_document_save` | `commit_document_save` | `CreateDocument` | local |
| `linear.notification-mark` | `plan_notification_mark` | `commit_notification_mark` | `UpdateInboxNotification` | local |
| `linear.issue-share` | `plan_issue_share` | `commit_issue_share` | `UpdateIssue` with `sharedWith` | notify |
| `linear.project-create` | `plan_project_create` | `commit_project_create` | `CreateProject` | notify |
| `linear.project-update` | `plan_project_update` | `commit_project_update` | `UpdateProject` | notify |
| `linear.milestone-create` | `plan_milestone_create` | `commit_milestone_create` | `CreateProjectMilestone` | notify |
| `linear.label-create` | `plan_label_create` | `commit_label_create` | `CreateIssueLabel` | local |
| `linear.reminder-set` | `plan_reminder_set` | `commit_reminder_set` | `SetReminder` | local |
| `linear.issue-delete` | `plan_issue_delete` | `commit_issue_delete` | `DeleteIssue` | irreversible |

Every action declares `reversible: false`: none has a separate declared undo action, so none claims one. The
preview is effect-free. A completed plan replays its stored answer without repeating the write; a plan whose write
failed or timed out is spent as `PLAN_USED` rather than automatically retried, and the uncertain outcome is reported
instead of turned into a false success.

`linear.issue-update` changes labels only through `addLabels` and `removeLabels`, each a bounded list of label UUIDs.
The edit is a delta, so Linear keeps every other label on the issue, including an unrelated label added between the
preview and the commit. A display name is never accepted, because two teams can share one label name. The live
`UpdateIssue` metadata pins `labels` as a non-empty array of `{ type: "add" | "remove", ids: UUID[] }` operations, each
with at least one UUID; `test/fixtures/linear-update-issue-labels.json` records that exact subset and its metadata-only
source, and the emitted call is checked against it. Each label delta is shown in one complete review sentence, and a
combination whose delta cannot fit in one sentence is refused before planning.

A commit emits `changed` once for each source the action's `appliesTo` declares: a comment, an issue update, an issue
share and an issue delete reach `linear.activity` and `linear.issues`; a project create, project update, milestone create
and status update reach `linear.projects`; a document save reaches `linear.documents`; a notification mark reaches
`linear.notifications`. An issue create, a label create, a reminder and `revoke` declare no source, so they emit none.

### Where each action fits

| Action | Sources | Events | Words field or reason |
| --- | --- | --- | --- |
| `linear.revoke` | none | none | It resets a local account sign-in rather than acting on a Linear event. |
| `linear.comment` | `linear.activity`, `linear.issues` | `issue` (`issue` from `ids.issueId`) | `body` |
| `linear.issue-create` | none | none | It creates a new issue rather than acting on an existing event. |
| `linear.issue-update` | `linear.activity`, `linear.issues` | `issue` (`issue` from `ids.issueId`) | None: free-form text must not overwrite an issue title. |
| `linear.status-update` | `linear.projects` | none | `linear.projects` is a snapshot source and the plugin emits no project events. |
| `linear.document-save` | `linear.documents` | none | `linear.documents` is a snapshot source and the plugin emits no document events. |
| `linear.notification-mark` | `linear.notifications` | none | Inbox notification events share `kind: "issue"` with issue events that carry no `ids.notificationId`. |
| `linear.issue-share` | `linear.activity`, `linear.issues` | `issue` (`issue` from `ids.issueId`) | None: the action takes only an issue identifier and recipient user UUIDs. |
| `linear.project-create` | `linear.projects` | none | It creates a new project rather than acting on an existing event. |
| `linear.project-update` | `linear.projects` | none | `linear.projects` is a snapshot source and the plugin emits no project events. |
| `linear.milestone-create` | `linear.projects` | none | `linear.projects` is a snapshot source and the plugin emits no milestone events. |
| `linear.label-create` | none | none | It creates a label and the plugin emits no label events. |
| `linear.reminder-set` | none | none | It sets one person's reminder and changes no source row. |
| `linear.issue-delete` | `linear.activity`, `linear.issues` | `issue` (`issue` from `ids.issueId`) | None: the action takes only an issue identifier. |

## Linear's own tools

The server at `https://mcp.linear.app/mcp` lists 153 tools, every one declared and classified:

| Class | Tools | What it does |
| --- | --- | --- |
| `read` | 49 | reads an issue, project, cycle, initiative, document, comment or attachment |
| `write` | 59 | creates or updates one of them |
| `send` | 6 | posts a comment, a project or initiative update, opens a Slack channel, reruns a review or sends a report |
| `delete` | 26 | deletes an attachment, a comment, a document or another item, or merges labels (deleting the source label) |
| `share` | 1 | shares a document |
| `admin` | 12 | manages team members, teams, automations, review criteria or risk assessments |

The vendor's own tool follows the same access ceiling; the action shows more before you decide. Saving a document at the
top level of the workspace (`scope: "workspace"`), or updating one with `UpdateDocument` when `workspace` is set, makes
it visible to every member of the workspace. Every change reaches the shared workspace. A colleague may see it as soon
as Linear answers, and every call uses the workspace's own limits and permissions.

## Access levels

`options.access` is the ceiling for the plugin's own reads and for Linear's tools:

| Level | Reads | Changes |
| --- | --- | --- |
| `all` (default) | run | run by default, unless `effect: "deny"` |
| `ask-changes` | run | ask first |
| `read-only` | run | are off |

Under `all` every mutating method runs by default; manifest `effect: "deny"` entries and explicit user OpenCode rules
always apply. `ask-changes` asks in OpenCode's own permission prompt, which every client can answer, and `read-only` is
a hard ceiling: a write, send, delete, share or admin call is denied, and no tool can raise the level.

## What to ask before

An agent asks first before a delete or a share, because a delete cannot be undone and a share reaches other people. It
also asks before a send that reaches other people, such as a comment a colleague will read. Non-local effects and
sending or sharing tools are confirmation-sensitive: preview and get the person's approval before the commit. A
declined change is final in that run. Under `all` only a method marked `effect: "deny"` or an explicit user rule asks or
refuses; the plugin's own preview-then-commit actions still show the exact change before they commit.
`revoke` reports `revoked: true` only after an active sign-in was cleared. The plugin calls `register` without grant wiring and the stock OpenCode 2.6.7
host provides no grant verifier, so action grants are unavailable and an RPC action grant fails closed with
`GRANT_INVALID`. The guarded offline tests inject a synthetic verifier into `register`, while the host permission ask
is the confirmation path.

## Permission rules

Every method has an action, `linear.<method>`, on a resource `<alias>:<operation>`; a rule for `work` never reaches
`personal`'s tools. The generated rules are inserted after each agent's base allow, and `status` names any agent that
lacks them. The 153 specific rules each carry their own class and effect, so a declared read is still allowed at `read-only`, a
mutating method runs by default at `all`, asks at `ask-changes` and is denied at `read-only`, and an `effect: deny`
method is always denied. No `mcp:*` wildcard row is declared; a tool outside the captured expansion matches no generated
rule and takes the contract's default ask.

## Skills

The plugin ships two skills, and OpenCode loads both when the plugin starts:

- `linear` says when to use the plugin, how to find an issue, a project or a document, how to pick an account and what
  the workspace allows.
- `linear-write` says what a change reaches (the workspace, a colleague or Linear itself), when to prefer a preview and
  a commit, and when to ask before a delete or a share.

## Next

- [Capabilities](../capabilities.md): every method and every declared tool.
- [Errors](../reference/errors.md): what a refusal says and what to do next.
- [Security](../security.md): what leaves the machine and how untrusted data is handled.
