import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { handlersFor, type PluginServer } from "../src/handlers/index.ts"
import { manifest, version } from "../src/manifest.ts"
import { callFor, runtimeFor } from "./support/handlers.ts"

interface RecordedEvent {
  readonly type: string
  readonly source: string
  readonly traceparent?: string
  readonly data: Readonly<Record<string, unknown>>
}

/** The account events status wrote to the plugin's data directory, in order. */
function recorded(data: string): RecordedEvent[] {
  const path = join(data, "opencode", "plugin-data", manifest.plugin.name, "events.jsonl")
  return readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as RecordedEvent)
}

test("status records one account event per change, and none for a repeated state", async (context) => {
  const data = mkdtempSync(join(tmpdir(), "linear-telemetry-"))
  const previous = process.env["XDG_DATA_HOME"]
  process.env["XDG_DATA_HOME"] = data
  context.after(() => {
    if (previous === undefined) delete process.env["XDG_DATA_HOME"]
    else process.env["XDG_DATA_HOME"] = previous
    rmSync(data, { recursive: true, force: true })
  })

  let servers: readonly PluginServer[] = [
    { name: "linear-work", status: { status: "connected" } },
    { name: "linear-personal", status: { status: "connected" } },
  ]
  const status = handlersFor(runtimeFor(undefined, { servers: async () => servers })).status
  assert.ok(status !== undefined)

  await status.run({}, callFor("work"))
  await status.run({}, callFor("work"))
  servers = [
    { name: "linear-work", status: { status: "connected" } },
    { name: "linear-personal", status: { status: "needs_auth" } },
  ]
  await status.run({}, callFor("work"))
  await status.run({}, callFor("work"))

  const events = recorded(data)
  assert.deepEqual(
    events.map((event) => [event.type, event.data["account"], event.data["state"]]),
    [
      ["account.signed_in@1", "work", "ready"],
      ["account.signed_in@1", "personal", "ready"],
      ["account.signed_out@1", "personal", "needs_sign_in"],
    ],
  )
  assert.ok(events.every((event) => event.source === `plugin://${manifest.plugin.name}/${version}`))
  assert.ok(
    events.every((event) => event.traceparent === callFor("work").traceparent),
    "an account event does not continue the call's trace",
  )
})
