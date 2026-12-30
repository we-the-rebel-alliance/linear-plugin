import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { accountName, accountsOf } from "@we-the-rebel-alliance/plugin-contract/accounts"
import { actSessionRules, evaluate } from "@we-the-rebel-alliance/plugin-contract/access"
import { canonicalJson, checkManifest, findSource, manifestHash } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { assertHost, methodEntries } from "@we-the-rebel-alliance/plugin-contract/register"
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
  assert.equal(version, "0.0.14")
  assert.equal(checkManifest(manifest).ok, true)
  assert.match(manifestHash(manifest), /^sha256:[0-9a-f]{64}$/)
  assert.deepEqual(manifest.plugin.host, { opencode: "2.6.7", tested: [] })
  assert.ok(manifest.plugin.summary.length <= 400, `the namespace line is ${manifest.plugin.summary.length} characters`)
  assert.deepEqual(manifest.toolList, { stable: true })
  assert.deepEqual(manifest.egress, { hosts: ["mcp.linear.app"], authorization: ["linear.app", "api.linear.app"] })
})

test("an untested host starts and reports untested status while a missing API refuses with its name", () => {
  const started = assertHost({ app: { version: "2.7.0" } } as never, manifest)
  assert.equal(started.tested, false)
  assert.match(started.note ?? "", /OpenCode 2\.7\.0 is untested/)
  assert.throws(
    () => assertHost({ app: { version: "2.6.7" }, tool: { transform() {} } } as never, manifest),
    /UNAVAILABLE: linear needs .*ctx\.agent\.list/,
  )
})

test("the methods table classifies all 193 callables and no method is pinned", () => {
  assert.equal(Object.keys(manifest.methods).length, 193)
  assert.deepEqual(classes(), { read: 73, send: 8, write: 69, delete: 27, share: 2, admin: 14 })
  for (const [name, item] of Object.entries(manifest.methods)) {
    assert.equal(item.pinned, undefined, `${name} is pinned`)
    if (name.startsWith("mcp:Delete")) assert.equal(item.class, "delete", name)
    if (name === "mcp:MergeIssueLabels" || name === "mcp:MergeProjectLabels" || name === "mcp:MergeInitiativeLabels") {
      assert.equal(item.class, "delete", name)
    }
    if (name === "mcp:CreateProjectSlackChannel") assert.equal(item.class, "send", name)
    if (name.startsWith("mcp:Share")) assert.equal(item.class, "share", name)
  }
  assert.equal(manifest.methods["status"]?.accounts, "none")
  assert.equal(manifest.methods["accounts_list"]?.accounts, "none")
  assert.equal(manifest.methods["accounts_add"]?.accounts, "none")
  assert.equal(manifest.methods["accounts_remove"]?.accounts, "none")
  // A commit takes only the planId the register mints, and the register names the plan's account: no commit takes one.
  const commitNames = ["commit_comment", "commit_issue_create", "commit_issue_update", "commit_status_update", "commit_document_save", "commit_notification_mark", "commit_issue_share", "commit_project_create", "commit_project_update", "commit_milestone_create", "commit_label_create", "commit_reminder_set", "commit_issue_delete", "revoke"]
  for (const name of commitNames) assert.equal(manifest.methods[name]?.accounts, "none", name)
  for (const [name, item] of Object.entries(manifest.methods)) {
    if (name === "status" || name === "accounts_list" || name === "accounts_add" || name === "accounts_remove" || commitNames.includes(name)) continue
    assert.equal(item.accounts, "optional", name)
  }
})

test("every live Linear tool is listed with its reviewed class", () => {
  assert.equal(manifest.methods["mcp:*"], undefined)
  assert.equal(recorded.count, 153)
  assert.equal(recorded.tools.length, 153)
  assert.equal(new Set(recorded.tools.map((tool) => tool.name)).size, 153, "the captured catalogue repeats a tool")
  const ours = Object.entries(manifest.methods)
    .filter(([name]) => name.startsWith("mcp:") && name !== "mcp:*")
    .map(([name, item]) => ({ name: name.slice("mcp:".length), class: item.class }))
    .sort((left, right) => left.name.localeCompare(right.name))
  assert.deepEqual(ours, [...recorded.tools].sort((left, right) => left.name.localeCompare(right.name)))
  // The reviewed expansion is pinned by digest: a renamed, added or reclassified concrete tool fails until reviewed.
  const reviewed = [...recorded.tools]
    .map((tool) => ({ name: tool.name, class: tool.class }))
    .sort((left, right) => left.name.localeCompare(right.name))
  assert.equal(
    `sha256:${createHash("sha256").update(canonicalJson(reviewed)).digest("hex")}`,
    "sha256:91a60d4cd9cc8dd43ad12641d1d64b68fcc6c29586f7c741683df6876ae11903",
  )
  for (const [name, item] of Object.entries(manifest.methods)) {
    if (!name.startsWith("mcp:") || name === "mcp:*") continue
    assert.equal(item.accounts, "optional", name)
    assert.deepEqual(item.operations, [name.slice("mcp:".length)], `${name} claims another operation`)
    assert.equal(item.effect, item.class === "read" ? undefined : "ask", `${name} does not keep its reviewed ask policy`)
  }
})

test("the handler table declares exactly the manifest's own methods", () => {
  const entries = methodEntries(manifest, handlersFor(runtimeFor()))
  const own = entries.map((entry) => entry.name).sort()
  assert.deepEqual(own, [
    "accounts_add",
    "accounts_list",
    "accounts_remove",
    "commit_comment",
    "commit_document_save",
    "commit_issue_create",
    "commit_issue_delete",
    "commit_issue_share",
    "commit_issue_update",
    "commit_label_create",
    "commit_milestone_create",
    "commit_notification_mark",
    "commit_project_create",
    "commit_project_update",
    "commit_reminder_set",
    "commit_status_update",
    "cycles_read",
    "documents_read",
    "events_list",
    "initiatives_read",
    "issues",
    "notifications_read",
    "plan_comment",
    "plan_document_save",
    "plan_issue_create",
    "plan_issue_delete",
    "plan_issue_share",
    "plan_issue_update",
    "plan_label_create",
    "plan_milestone_create",
    "plan_notification_mark",
    "plan_project_create",
    "plan_project_update",
    "plan_reminder_set",
    "plan_revoke",
    "plan_status_update",
    "probe",
    "projects_read",
    "revoke",
    "status",
  ])
  assert.equal(entries.find((entry) => entry.name === "events_list")?.item.class, "read")
  assert.deepEqual(entries.find((entry) => entry.name === "probe")?.item.operations, ["GetCurrentUser"])
  // `issues` reads only `list_issues`; the identity reads belong to `probe` (and the activity page), so asserting them
  // on `issues` would demand permissions for a call it never makes.
  assert.deepEqual(entries.find((entry) => entry.name === "issues")?.item.operations, ["ListIssues"])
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

test("every own tool description is one line of at most 300 characters", () => {
  const entries = methodEntries(manifest, handlersFor(runtimeFor()))
  for (const entry of entries) {
    assert.ok(entry.handler.description.length > 0, `${entry.name} has no description`)
    assert.ok(entry.handler.description.length <= 300, `${entry.name} description is ${entry.handler.description.length} characters`)
    assert.equal(entry.handler.description.includes("\n"), false, `${entry.name} description is not one line`)
  }
})

test("the sources read declared read methods, and their operations are among the method's", () => {
  const expected = ["linear.activity", "linear.issues", "linear.notifications", "linear.projects", "linear.cycles", "linear.documents", "linear.initiatives"]
  assert.deepEqual(manifest.sources.map((source) => source.id), expected)
  const activity = findSource(manifest, "linear.activity")
  assert.equal(activity?.kind, "events")
  assert.equal(activity?.method, "events_list")
  const issues = findSource(manifest, "linear.issues")
  assert.equal(issues?.kind, "snapshot")
  assert.equal(issues?.method, "issues")
  assert.equal(issues?.output, "x-linear/issues")
  assert.ok(issues?.outputSchema !== undefined)
  const notifications = findSource(manifest, "linear.notifications")
  assert.equal(notifications?.kind, "snapshot")
  assert.equal(notifications?.output, "x-linear/inbox")
  assert.ok(notifications?.outputSchema !== undefined)
  assert.equal(notifications?.method, "notifications_read")
  assert.deepEqual(notifications?.input, { source: "notifications" })
  assert.deepEqual(notifications?.signals, ["bus"])
  assert.equal(notifications?.private, true)
  assert.equal(notifications?.maxBytes, 65536)
  for (const [id, source] of [["linear.projects", "projects"], ["linear.cycles", "cycles"], ["linear.documents", "documents"], ["linear.initiatives", "initiatives"]] as const) {
    const found = findSource(manifest, id)
    assert.equal(found?.kind, "snapshot", id)
    assert.equal(found?.output, "table", id)
    assert.deepEqual(found?.input, { source }, id)
  }
  for (const source of manifest.sources) {
    assert.equal(source.category, "work", `${source.id} has no truthful category`)
    assert.equal(source.private, true, `${source.id} must stay personal`)
    assert.equal(source.scope, undefined, `${source.id} exposes no user filter, so it offers the whole source only`)
    assert.ok(manifest.methods[source.method] !== undefined, `${source.id} names a method the manifest does not declare`)
    assert.equal(manifest.methods[source.method]?.class, "read", `${source.id} is read by a method that is not a read`)
    const declared = new Set(manifest.methods[source.method]?.operations ?? [])
    for (const operation of source.operations ?? []) assert.ok(declared.has(operation), `${source.id} reads ${operation}, which ${source.method} does not declare`)
    if (source.signals?.includes("bus")) {
      assert.ok(
        manifest.actions.some((action) => action.appliesTo?.sources.includes(source.id)),
        `${source.id} advertises bus without a successful write that emits changed for it`,
      )
    }
  }
  assert.equal(activity?.identityService, "linear")
  assert.deepEqual(activity?.signals, ["bus"])
  assert.equal(issues?.signals?.[0], "bus")
  assert.equal(findSource(manifest, "linear.projects")?.signals?.[0], "bus")
  assert.equal(findSource(manifest, "linear.cycles")?.signals, undefined)
  assert.equal(findSource(manifest, "linear.documents")?.signals?.[0], "bus")
  assert.equal(findSource(manifest, "linear.initiatives")?.signals, undefined)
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
      "linear.notification-mark",
      "linear.issue-share",
      "linear.project-create",
      "linear.project-update",
      "linear.milestone-create",
      "linear.label-create",
      "linear.reminder-set",
      "linear.issue-delete",
    ],
  )
  // Each action's preview is a read method and its commit is a write, and every commit names its preview.
  for (const action of manifest.actions) {
    assert.equal(manifest.methods[action.preview]?.class, "read", `${action.id}'s preview is not a read`)
    assert.notEqual(manifest.methods[action.commit]?.class, "read", `${action.id}'s commit is a read`)
    assert.equal(manifest.methods[action.commit]?.commits, action.preview, `${action.id}'s commit does not name its preview`)
    assert.ok(action.title.length > 0 && action.title.length <= 80, `${action.id} needs a title`)
    assert.ok(action.description.length > 0 && action.description.length <= 500, `${action.id} needs a description`)
    assert.equal(action.reversible, false, `${action.id} has no separate tested undo action`)
    assert.equal(action.undo, undefined, `${action.id} claims an undo action`)
    assert.ok(action.effects.length > 0 && new Set(action.effects).size === action.effects.length, `${action.id} needs unique effects`)
  }
  const effectsOf = Object.fromEntries(manifest.actions.map((action) => [action.id, action.effects]))
  assert.deepEqual(effectsOf, {
    "linear.revoke": ["local"],
    "linear.comment": ["notify"],
    "linear.issue-create": ["notify"],
    "linear.issue-update": ["notify"],
    "linear.status-update": ["notify"],
    "linear.document-save": ["local"],
    "linear.notification-mark": ["local"],
    "linear.issue-share": ["notify"],
    "linear.project-create": ["notify"],
    "linear.project-update": ["notify"],
    "linear.milestone-create": ["notify"],
    "linear.label-create": ["local"],
    "linear.reminder-set": ["local"],
    "linear.issue-delete": ["irreversible"],
  })
  const writing = Object.entries(manifest.methods).filter(([, item]) => item.class !== "read")
  assert.notDeepEqual(writing, [])
  for (const [name] of writing) {
    if (!name.startsWith("mcp:") && name !== "accounts_add" && name !== "accounts_remove") {
      assert.ok(manifest.actions.some((action) => action.commit === name), `${name} is a plugin-owned write and needs an action`)
    }
  }
})

test("an unknown profile field is refused by the empty profile schema", () => {
  const properties = (manifest.options?.["properties"] ?? {}) as Record<string, Record<string, unknown>>
  const profileSchema = properties["accounts"]?.["additionalProperties"] as Record<string, unknown>
  assert.deepEqual(profileSchema["properties"], {})
  assert.equal(profileSchema["additionalProperties"], false)
  for (const profile of [
    { workspace: "acme" },
    { oauth: { redirectUri: "https://app.example.test/connected" } },
    { oauth: { clientId: "https://app.example.test/oauth/client.json" } },
  ]) {
    const plan = accountsOf(manifest, { accounts: { work: profile } })
    assert.equal(plan.ok, false)
    if (plan.ok) return
    assert.ok(plan.problems[0]?.includes("options.accounts.work"))
  }
})

test("an act's fenced session allows the signed-in user read of every preview and commit", () => {
  for (const action of manifest.actions) {
    if (action.id === "linear.revoke") continue
    for (const phase of ["preview", "commit"] as const) {
      const rules = actSessionRules(manifest, action, { action: action.id, account: "work" }, phase, ["work", "personal"])
      assert.equal(rules.ok, true, action.id)
      if (rules.ok) assert.equal(evaluate(rules.value, "linear-work_GetCurrentUser", "*"), "allow", `${action.id} ${phase}`)
    }
  }
})

test("an act's fenced session allows the identity read a commit resolves an identifier through", () => {
  // A commit resolves an identifier to a UUID through `RetrieveEntities` before it writes. `act` fences the commit to
  // exactly the action's declared operations, so a commit without `RetrieveEntities` would answer PERMISSION_DENIED
  // for the resolution before its write ever ran.
  for (const id of ["linear.comment", "linear.issue-update", "linear.status-update", "linear.issue-share", "linear.project-create", "linear.project-update", "linear.milestone-create", "linear.label-create", "linear.reminder-set", "linear.issue-delete"]) {
    const action = manifest.actions.find((entry) => entry.id === id)
    assert.ok(action !== undefined, id)
    const rules = actSessionRules(manifest, action, { action: id, account: "work" }, "commit", ["work", "personal"])
    assert.equal(rules.ok, true, id)
    if (!rules.ok) continue
    // The live tool's operation rule is `<server>_<tool>` on `*`, where the server is `linear-work` for the work alias.
    assert.equal(evaluate(rules.value, "linear-work_RetrieveEntities", "*"), "allow", `${id} cannot resolve an identifier`)
    const declared = manifest.methods[action.commit]?.operations ?? []
    assert.ok(declared.includes("RetrieveEntities"), `${action.commit} declares no RetrieveEntities`)
  }
})
