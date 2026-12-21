# Writing changes

Two ways reach a change. The plugin owns eight actions — seven typed writes, each a preview and a commit over a live
Linear MCP tool, and `revoke` — and every other change is one of Linear's own tools, declared in the manifest with its
class so access can decide it.

## The plugin's own writes

Each is a planning read and a commit. The planning read writes nothing and answers the exact change with its cost and
whom it reaches; the commit takes only the `planId` the register minted, resolves an identifier to a UUID where the
live tool needs one, runs the one live Linear tool the plan described, and nudges the sources it changed.

| Action | Preview | Commit | Live tool | Effect |
| --- | --- | --- | --- | --- |
| `linear.comment` | `plan_comment` | `commit_comment` | `PostComment` | notify |
| `linear.issue-create` | `plan_issue_create` | `commit_issue_create` | `CreateIssue` | notify |
| `linear.issue-update` | `plan_issue_update` | `commit_issue_update` | `UpdateIssue` | notify |
| `linear.status-update` | `plan_status_update` | `commit_status_update` | `CreateProjectUpdate` | notify |
| `linear.document-save` | `plan_document_save` | `commit_document_save` | `CreateDocument` | local |
| `linear.notification-mark` | `plan_notification_mark` | `commit_notification_mark` | `UpdateInboxNotification` | local, reversible |
| `linear.issue-share` | `plan_issue_share` | `commit_issue_share` | `UpdateIssue` with `sharedWith` | notify |

A commit emits `changed` once for each source the action's `appliesTo` declares: a comment and an issue update reach
`linear.activity` and `linear.issues`; a project update reaches `linear.projects`; a notification mark reaches
`linear.notifications` and `linear.activity`. A document save and an issue share declare no source, so they emit none.

## Linear's own tools

The server at `https://mcp.linear.app/mcp` lists 153 tools, every one declared and classified:

| Class | Tools | What it does |
| --- | --- | --- |
| `read` | 49 | reads an issue, project, cycle, initiative, document, comment or attachment |
| `write` | 75 | creates or updates one of them |
| `send` | 5 | posts a comment, a project or initiative update, a review rerun or a report |
| `delete` | 23 | deletes an attachment, a comment, a document or another item |
| `share` | 1 | shares a document |

Every change reaches the shared workspace. A colleague may see it as soon as Linear answers, and every call uses the
workspace's own limits and permissions.

## Access levels

`options.access` is the ceiling for the plugin's own reads and for Linear's tools:

| Level | Reads | Changes |
| --- | --- | --- |
| `all` (default) | run | run |
| `ask-changes` | run | ask first |
| `read-only` | run | are off |

`ask-changes` asks in OpenCode's own permission prompt, which every client can answer. `read-only` is a hard ceiling:
a write, send, delete or share is refused, and no tool can raise the level.

## What to ask before

An agent asks first before a delete or a share, because a delete cannot be undone and a share reaches other people. It
also asks before a send that reaches other people, such as a comment a colleague will read. A create or an update that
the person asked for runs without a second question at `all`.

## Permission rules

Every method has an action, `linear.<method>`, on a resource `<alias>:<operation>`; a rule for `work` never reaches
`personal`'s tools. The generated rules are inserted after each agent's base allow, and `status` names any agent that
lacks them. One `mcp:*` write rule comes before the 153 specific rules, so a tool Linear renames or adds is denied at
`read-only` and asks at `ask-changes` instead of reaching OpenCode's base allow-all. A declared read is still allowed
at `read-only`, because its own rule comes after the wildcard.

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
