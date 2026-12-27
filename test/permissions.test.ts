/**
 * The generated access rules cover the 153 declared Linear `mcp:<tool>` ids, each with its own class, so a known
 * write is denied at `read-only` and asked at `ask-changes`. An unknown tool matches no specific rule and takes the
 * contract's default `ask`. A declared read still runs under every level, and a declared write keeps its class at all.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { evaluate, rulesFor } from "@we-the-rebel-alliance/plugin-contract/access"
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

test("a declared read still runs at read-only, and a declared write keeps its class", () => {
  assert.equal(effect("read-only", "linear-work_ListIssues"), "allow")
  assert.equal(effect("read-only", "linear-work_RetrieveEntities"), "allow")
  assert.equal(effect("read-only", "linear-work_UpdateIssue"), "deny")
  assert.equal(effect("ask-changes", "linear-work_UpdateIssue"), "ask")
  assert.equal(effect("read-only", "linear-work_DeleteComment"), "deny")
  assert.equal(effect("ask-changes", "linear-work_ShareDocument"), "ask")
})

test("no mcp:* wildcard row is declared, and the 153 specific rows stay", () => {
  assert.equal(manifest.methods["mcp:*"], undefined)
  const rules = rulesFor(manifest, "read-only", ["work"])
  assert.equal(rules.findIndex((rule) => rule.action === "linear-work_*"), -1, "no server-level wildcard rule is emitted")
  assert.ok(rules.findIndex((rule) => rule.action === "linear-work_UpdateIssue") !== -1, "the specific rule is present")
  assert.equal(Object.keys(manifest.methods).filter((name) => name.startsWith("mcp:")).length, 153)
})

test("nonlocal action commits and raw MCP mutations require an ask even under all", () => {
  for (const action of manifest.actions) {
    if (action.effects.some((effect) => effect === "notify" || effect === "spend" || effect === "irreversible")) {
      assert.equal(manifest.methods[action.commit]?.effect, "ask", `${action.id} commit must ask under all`)
      assert.equal(effect("all", `linear.${action.commit}`), "ask", `${action.id} commit did not ask under all`)
    }
  }
  for (const [name, item] of Object.entries(manifest.methods)) {
    if (!name.startsWith("mcp:") || name === "mcp:*" || item.class === "read") continue
    assert.equal(item.effect, "ask", `${name} is a raw mutation without an ask`)
    assert.equal(effect("all", `linear-work_${name.slice("mcp:".length)}`), "ask", `${name} did not ask under all`)
  }
  const rawRead = manifest.methods["mcp:ListIssues"]
  assert.equal(rawRead?.effect, undefined)
  assert.equal(effect("all", "linear-work_ListIssues"), "allow")
})

test("revoke is local in effect yet its commit asks under all, while other local action commits run", () => {
  const revoke = manifest.actions.find((action) => action.id === "linear.revoke")
  assert.deepEqual(revoke?.effects, ["local"])
  assert.equal(manifest.methods.revoke?.effect, "ask")
  assert.equal(effect("all", "linear.revoke"), "ask")
  for (const commit of ["commit_document_save", "commit_notification_mark"]) {
    assert.equal(manifest.methods[commit]?.effect, undefined, `${commit} must not ask under all`)
    assert.equal(effect("all", `linear.${commit}`), "allow", `${commit} must run under all`)
  }
})
