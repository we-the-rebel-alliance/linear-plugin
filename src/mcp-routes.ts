/**
 * Routes for the raw Linear mutation tools that correspond to declared actions.
 *
 * Each raw tool name maps to its declared action id, or to the exact preview and commit guidance when one raw tool
 * serves two actions. The shared allowance lets a commit's own fresh inner call run without a second question while
 * direct calls to the vendor's tool ask every time.
 */
import type { McpActionRouteInput } from "@we-the-rebel-alliance/plugin-contract/register"

/** Every raw Linear mutation a declared action also makes, mapped to that action or its preview and commit guidance. */
export const RAW_WRITE_ROUTES: Readonly<Record<string, McpActionRouteInput>> = {
  PostComment: "linear.comment",
  CreateIssue: "linear.issue-create",
  UpdateIssue: "plan_issue_update, then commit_issue_update, or plan_issue_share, then commit_issue_share",
  CreateProjectUpdate: "linear.status-update",
  CreateDocument: "linear.document-save",
  UpdateInboxNotification: "linear.notification-mark",
  CreateProject: "linear.project-create",
  UpdateProject: "linear.project-update",
  CreateProjectMilestone: "linear.milestone-create",
  CreateIssueLabel: "linear.label-create",
  SetReminder: "linear.reminder-set",
  DeleteIssue: "linear.issue-delete",
}

/** The raw tools the declared actions duplicate. */
export const GUARDED_RAW_WRITES: readonly string[] = Object.keys(RAW_WRITE_ROUTES)
