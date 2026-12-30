/**
 * The generated access rules cover the 153 declared Linear `mcp:<tool>` ids and every own method. Under `all` the
 * contract allows every method by default unless its `effect` is `deny`; `ask-changes` asks before each mutating
 * method, and `read-only` denies each mutating method. An unknown tool matches no rule and takes the contract's
 * default `ask`. A declared read runs under every level.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { evaluate, rulesFor } from "@we-the-rebel-alliance/plugin-contract/access"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { manifest } from "../src/manifest.ts"

const effect = (level: "read-only" | "ask-changes" | "all", action: string, aliases: readonly string[] = ["work"]) =>
  evaluate(rulesFor(manifest, level, aliases), action, "*")

test("an unknown Linear tool matches no rule and asks by default", () => {
  for (const action of ["linear-work_SaveTask", "linear-work_RenamedLater", "linear-work_SaveTaskLater"]) {
    assert.equal(effect("read-only", action), "ask", action)
    assert.equal(effect("ask-changes", action), "ask", action)
    assert.equal(effect("all", action), "ask", action)
  }
  assert.equal(effect("all", "linear_SaveTask", ["default"]), "ask")
  assert.equal(effect("all", "linear-personal_SaveTask", ["personal"]), "ask")
})

test("a declared read runs at every level, and a declared write follows the access level", () => {
  assert.equal(effect("read-only", "linear-work_ListIssues"), "allow")
  assert.equal(effect("read-only", "linear-work_RetrieveEntities"), "allow")
  assert.equal(effect("all", "linear-work_UpdateIssue"), "allow")
  assert.equal(effect("ask-changes", "linear-work_UpdateIssue"), "ask")
  assert.equal(effect("read-only", "linear-work_UpdateIssue"), "deny")
  assert.equal(effect("all", "linear-work_DeleteComment"), "allow")
  assert.equal(effect("ask-changes", "linear-work_DeleteComment"), "ask")
  assert.equal(effect("read-only", "linear-work_DeleteComment"), "deny")
  assert.equal(effect("all", "linear-work_ShareDocument"), "allow")
  assert.equal(effect("ask-changes", "linear-work_ShareDocument"), "ask")
  assert.equal(effect("read-only", "linear-work_ShareDocument"), "deny")
})

test("no mcp:* wildcard row is declared, and the 153 specific rows stay", () => {
  assert.equal(manifest.methods["mcp:*"], undefined)
  const rules = rulesFor(manifest, "read-only", ["work"])
  assert.equal(rules.findIndex((rule) => rule.action === "linear-work_*"), -1, "no server-level wildcard rule is emitted")
  assert.ok(rules.findIndex((rule) => rule.action === "linear-work_UpdateIssue") !== -1, "the specific rule is present")
  assert.equal(Object.keys(manifest.methods).filter((name) => name.startsWith("mcp:")).length, 153)
})

test("allow by default: mutating methods and raw MCP mutations run under all, ask under ask-changes and deny under read-only", () => {
  for (const action of manifest.actions) {
    assert.equal(effect("all", `linear.${action.commit}`), "allow", `${action.id} commit did not run under all`)
    assert.equal(effect("ask-changes", `linear.${action.commit}`), "ask", `${action.id} commit did not ask under ask-changes`)
    assert.equal(effect("read-only", `linear.${action.commit}`), "deny", `${action.id} commit did not deny under read-only`)
  }
  for (const [name, item] of Object.entries(manifest.methods)) {
    if (!name.startsWith("mcp:") || name === "mcp:*" || item.class === "read") continue
    if (item.effect !== "deny") assert.equal(effect("all", `linear-work_${name.slice("mcp:".length)}`), "allow", `${name} did not run under all`)
    assert.equal(effect("ask-changes", `linear-work_${name.slice("mcp:".length)}`), "ask", `${name} did not ask under ask-changes`)
    assert.equal(effect("read-only", `linear-work_${name.slice("mcp:".length)}`), "deny", `${name} did not deny under read-only`)
  }
  const rawRead = manifest.methods["mcp:ListIssues"]
  assert.equal(rawRead?.effect, undefined)
  assert.equal(effect("all", "linear-work_ListIssues"), "allow")
})

test("revoke and local action commits run under all, ask under ask-changes and deny under read-only", () => {
  const revoke = manifest.actions.find((action) => action.id === "linear.revoke")
  assert.deepEqual(revoke?.effects, ["local"])
  assert.equal(effect("all", "linear.revoke"), "allow")
  for (const commit of ["revoke", "commit_document_save", "commit_notification_mark"]) {
    assert.equal(effect("all", `linear.${commit}`), "allow", `${commit} must run under all`)
    assert.equal(effect("ask-changes", `linear.${commit}`), "ask", `${commit} must ask under ask-changes`)
    assert.equal(effect("read-only", `linear.${commit}`), "deny", `${commit} must deny under read-only`)
  }
})

test("effect deny is always denied at every level, and a user deny rule still applies", () => {
  const revoke = manifest.methods["revoke"]
  assert.ok(revoke !== undefined)
  const denied: Manifest = {
    ...manifest,
    methods: { ...manifest.methods, revoke: { ...revoke, effect: "deny" } },
  }
  for (const level of ["all", "ask-changes", "read-only"] as const) {
    const rules = rulesFor(denied, level, ["work"])
    assert.equal(evaluate(rules, "linear.revoke", "*"), "deny", level)
  }
  const userDenied = [...rulesFor(manifest, "all", ["work"]), { action: "linear.commit_comment", resource: "*", effect: "deny" as const }]
  assert.equal(evaluate(userDenied, "linear.commit_comment", "*"), "deny")
})
