/**
 * The embedded 2.6.7 host refuses an unknown Linear tool: the generated `linear-work_*` deny rule is what
 * `ctx.permission.assert` sees, so a tool outside the reviewed 153-tool expansion is refused rather than allowed by
 * the base rule. This test runs at `read-only`; the unit test covers `all` and `ask-changes` too.
 *
 * The unit test (`test/permissions.test.ts`) covers all three levels through `rulesFor`/`evaluate`; this host test
 * proves the same rule reaches the host's own permission engine. `ask-changes` would prompt, and no person is present,
 * so it stays in the unit test.
 */
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { createHost } from "@we-the-rebel-alliance/plugin-contract/kit"

const ROOT = fileURLToPath(new URL("../../", import.meta.url))
const OPTIONS = { access: "read-only", accounts: { work: {} } }

test("the real 2.6.7 host denies an unknown Linear tool at read-only", { timeout: 120_000 }, async () => {
  const stateHome = mkdtempSync(join(tmpdir(), "linear-perm-state-"))
  const previousStateHome = process.env["XDG_STATE_HOME"]
  process.env["XDG_STATE_HOME"] = stateHome
  let run: Awaited<ReturnType<typeof createHost>> | undefined
  try {
    run = await createHost({ directory: ROOT, version: "2.6.7", pluginId: "linear", options: OPTIONS, timeoutMs: 60_000 })
    assert.equal(run.failure, undefined, run.failure)
    assert.ok(run.sessionID !== undefined, "the host made no activation session")
    const unknown = await run.assert({ sessionID: run.sessionID, action: "linear-work_SaveTask", resources: ["*"] })
    assert.equal(unknown.ok, false)
    if (!unknown.ok) assert.equal(unknown.code, "PERMISSION_DENIED")
    const renamed = await run.assert({ sessionID: run.sessionID, action: "linear-work_RenamedLater", resources: ["*"] })
    assert.equal(renamed.ok, false)
    if (!renamed.ok) assert.equal(renamed.code, "PERMISSION_DENIED")
    const declaredWrite = await run.assert({ sessionID: run.sessionID, action: "linear-work_UpdateIssue", resources: ["*"] })
    assert.equal(declaredWrite.ok, false)
    const read = await run.assert({ sessionID: run.sessionID, action: "linear-work_ListIssues", resources: ["*"] })
    assert.equal(read.ok, true)
  } finally {
    await run?.close()
    if (previousStateHome === undefined) delete process.env["XDG_STATE_HOME"]
    else process.env["XDG_STATE_HOME"] = previousStateHome
    rmSync(stateHome, { recursive: true, force: true })
  }
})
