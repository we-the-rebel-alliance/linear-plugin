import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { accountName, accountsOf } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { checkManifest, findSource, manifestHash } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { methodEntries } from "@we-the-rebel-alliance/plugin-contract/register"
import { handlersFor } from "../src/handlers/index.ts"
import { manifest, packageName, version } from "../src/manifest.ts"
import { runtimeFor } from "./support/handlers.ts"

interface RecordedTools {
  readonly count: number
  readonly tools: readonly { readonly name: string; readonly class: string }[]
}

const recorded = JSON.parse(readFileSync(new URL("./fixtures/mcp-tools.json", import.meta.url), "utf8")) as RecordedTools

const classes = (): Record<string, number> => {
  const counts: Record<string, number> = {}
  for (const method of Object.values(manifest.methods)) counts[method.class] = (counts[method.class] ?? 0) + 1
  return counts
}

test("the package and the manifest share one name, version and hash", () => {
  assert.equal(manifest.plugin.name, "linear")
  assert.equal(packageName, "@we-the-rebel-alliance/linear-plugin")
  assert.equal(version, "0.0.10")
  assert.equal(checkManifest(manifest).ok, true)
  assert.match(manifestHash(manifest), /^sha256:[0-9a-f]{64}$/)
  assert.deepEqual(manifest.plugin.host, { opencode: ">=2.5.1 <2.7.0", tested: ["2.6.4", "2.5.1"] })
  assert.ok(manifest.plugin.summary.length <= 400, `the namespace line is ${manifest.plugin.summary.length} characters`)
})

test("the methods table classifies all 105 callables and no method is pinned", () => {
  assert.equal(Object.keys(manifest.methods).length, 105)
  assert.deepEqual(classes(), { read: 59, send: 7, write: 32, delete: 4, share: 3 })
  for (const [name, item] of Object.entries(manifest.methods)) {
    assert.equal(item.pinned, undefined, `${name} is pinned`)
    if (name.startsWith("mcp:delete_")) assert.equal(item.class, "delete", name)
    if (name === "mcp:merge_diff") assert.equal(item.class, "write")
    if (name.startsWith("mcp:share_") || name === "mcp:unshare_issue") assert.equal(item.class, "share", name)
  }
  assert.equal(manifest.methods["status"]?.accounts, "none")
  assert.equal(manifest.methods["accounts_list"]?.accounts, "none")
  for (const [name, item] of Object.entries(manifest.methods)) if (name !== "status" && name !== "accounts_list") assert.equal(item.accounts, "optional", name)
})

test("every declared Linear tool is listed, and mcp:* keeps undeclared tools at write", () => {
  const wildcard = manifest.methods["mcp:*"]
  assert.deepEqual(wildcard, { class: "write", accounts: "optional" })
  assert.equal(recorded.count, 78)
  const ours = Object.entries(manifest.methods)
    .filter(([name]) => name.startsWith("mcp:") && name !== "mcp:*")
    .map(([name, item]) => ({ name: name.slice("mcp:".length), class: item.class }))
    .sort((left, right) => left.name.localeCompare(right.name))
  assert.deepEqual(ours, [...recorded.tools].sort((left, right) => left.name.localeCompare(right.name)))
})

test("the handler table declares exactly the manifest's own methods", () => {
  const entries = methodEntries(manifest, handlersFor(runtimeFor()))
  const own = entries.map((entry) => entry.name).sort()
  assert.deepEqual(own, [
    "accounts_list",
    "commit_comment",
    "commit_document_save",
    "commit_issue_create",
    "commit_issue_share",
    "commit_issue_update",
    "commit_notification_mark",
    "commit_review_submit",
    "commit_status_update",
    "cycles_read",
    "events_list",
    "issues",
    "notifications_read",
    "plan_comment",
    "plan_document_save",
    "plan_issue_create",
    "plan_issue_share",
    "plan_issue_update",
    "plan_notification_mark",
    "plan_review_submit",
    "plan_revoke",
    "plan_status_update",
    "probe",
    "projects_read",
    "revoke",
    "status",
  ])
  assert.equal(entries.find((entry) => entry.name === "events_list")?.item.class, "read")
  assert.deepEqual(entries.find((entry) => entry.name === "probe")?.item.operations, ["get_workspace", "get_user"])
  // `issues` reads only `list_issues`; the identity reads belong to `probe` (and the activity page), so asserting them
  // on `issues` would demand permissions for a call it never makes.
  assert.deepEqual(entries.find((entry) => entry.name === "issues")?.item.operations, ["list_issues"])
  // A commit takes only the planId the register mints; each names the planning method it commits, and the plan carries
  // the one commit method the register links to it.
  for (const entry of entries.filter((candidate) => candidate.item.commits !== undefined)) {
    const commits = entry.item.commits
    assert.ok(commits !== undefined)
    assert.equal(manifest.methods[commits]?.plans, true, `${entry.name} commits a method that does not plan`)
  }
  for (const entry of entries.filter((candidate) => candidate.item.plans === true)) {
    const commits = Object.entries(manifest.methods).filter(([, item]) => item.commits === entry.name)
    if (entry.item.operations === undefined && commits.length === 0 && entry.name === "plan_revoke") continue
    assert.equal(entry.commit, commits[0]?.[0], `${entry.name} does not name the one method that commits it`)
  }})

test("the sources read declared read methods, and their operations are among the method's", () => {
  const expected = ["linear.activity", "linear.issues", "linear.notifications", "linear.projects", "linear.cycles"]
  assert.deepEqual(manifest.sources.map((source) => source.id), expected)
  const activity = findSource(manifest, "linear.activity")
  assert.equal(activity?.kind, "events")
  assert.equal(activity?.method, "events_list")
  const issues = findSource(manifest, "linear.issues")
  assert.equal(issues?.kind, "snapshot")
  assert.equal(issues?.method, "issues")
  assert.equal(issues?.output, "list")
  const notifications = findSource(manifest, "linear.notifications")
  assert.equal(notifications?.kind, "snapshot")
  assert.equal(notifications?.output, "inbox")
  assert.equal(notifications?.method, "notifications_read")
  assert.deepEqual(notifications?.input, { source: "notifications" })
  assert.deepEqual(notifications?.signals, ["bus"])
  assert.equal(notifications?.private, true)
  assert.equal(notifications?.maxBytes, 65536)
  for (const [id, source] of [["linear.projects", "projects"], ["linear.cycles", "cycles"]] as const) {
    const found = findSource(manifest, id)
    assert.equal(found?.kind, "snapshot", id)
    assert.equal(found?.output, "table", id)
    assert.deepEqual(found?.input, { source }, id)
  }
  for (const source of manifest.sources) {
    assert.ok(manifest.methods[source.method] !== undefined, `${source.id} names a method the manifest does not declare`)
    assert.equal(manifest.methods[source.method]?.class, "read", `${source.id} is read by a method that is not a read`)
    const declared = new Set(manifest.methods[source.method]?.operations ?? [])
    for (const operation of source.operations ?? []) assert.ok(declared.has(operation), `${source.id} reads ${operation}, which ${source.method} does not declare`)
  }
})

test("two aliases resolve to the MCP servers OpenCode signs in to", () => {
  const plan = accountsOf(manifest, { accounts: { work: {}, personal: {} } })
  assert.equal(plan.ok, true)
  if (!plan.ok) return
  assert.deepEqual(plan.value.accounts.map((account) => account.alias), ["work", "personal"])
  assert.deepEqual(plan.value.accounts.map((account) => account.profile), [{}, {}])
  assert.equal(accountName(manifest.plugin.name, "work"), "linear-work")
  assert.equal(accountName(manifest.plugin.name, "personal"), "linear-personal")
  assert.equal(accountName(manifest.plugin.name, "default"), "linear")
})

test("the manifest declares every bus event, every action, and an action for each plugin-owned write", () => {
  assert.deepEqual(Object.keys(manifest.events).sort(), ["account", "changed", "status"])
  assert.deepEqual(
    manifest.actions.map((action) => action.id),
    [
      "linear.revoke",
      "linear.comment",
      "linear.issue-create",
      "linear.issue-update",
      "linear.status-update",
      "linear.document-save",
      "linear.review-submit",
      "linear.notification-mark",
      "linear.issue-share",
    ],
  )
  // Each action's preview is a read method and its commit is a write, and every commit names its preview.
  for (const action of manifest.actions) {
    assert.equal(manifest.methods[action.preview]?.class, "read", `${action.id}'s preview is not a read`)
    assert.notEqual(manifest.methods[action.commit]?.class, "read", `${action.id}'s commit is a read`)
    assert.equal(manifest.methods[action.commit]?.commits, action.preview, `${action.id}'s commit does not name its preview`)
  }
  const writing = Object.entries(manifest.methods).filter(([, item]) => item.class !== "read")
  assert.notDeepEqual(writing, [])
  for (const [name] of writing) {
    if (!name.startsWith("mcp:")) {
      assert.ok(manifest.actions.some((action) => action.commit === name), `${name} is a plugin-owned write and needs an action`)
    }
  }
})

test("an unknown profile field is refused by the empty profile schema", () => {
  const plan = accountsOf(manifest, { accounts: { work: { workspace: "acme" } } })
  assert.equal(plan.ok, false)
  if (plan.ok) return
  assert.ok(plan.problems[0]?.includes("options.accounts.work"))
})
