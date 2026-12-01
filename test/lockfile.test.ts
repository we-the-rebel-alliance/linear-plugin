/**
 * GHSA-ghv9-86vm-4v8m: cross-spawn before 7.1.0 carries a critical command injection on Windows. `@opencode/util` pins
 * 7.0.6 exactly, so the root `overrides` entry is the way past it. This test reads the lockfile rather than the
 * installed tree, so a dependency update that resolves an old copy again fails the gate instead of drifting.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const FLOOR = "7.1.0"

interface Lockfile {
  readonly packages: Record<string, { readonly version?: string }>
}

const lockfile = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8")) as Lockfile

/** True when `version` is the same as, or later than, `floor`. The lockfile carries plain x.y.z versions. */
function atLeast(version: string, floor: string): boolean {
  const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number)
  const [floorMajor = 0, floorMinor = 0, floorPatch = 0] = floor.split(".").map(Number)
  if (major !== floorMajor) return major > floorMajor
  if (minor !== floorMinor) return minor > floorMinor
  return patch >= floorPatch
}

test("every cross-spawn in the lockfile is 7.1.0 or later", () => {
  const copies = Object.entries(lockfile.packages)
    .filter(([path]) => path === "node_modules/cross-spawn" || path.endsWith("/node_modules/cross-spawn"))
    .map(([path, entry]) => ({ path, version: entry.version ?? "" }))
  assert.ok(copies.length > 0, "the lockfile resolves no cross-spawn at all")
  for (const copy of copies) {
    assert.ok(atLeast(copy.version, FLOOR), `${copy.path} is ${copy.version}, below ${FLOOR}`)
  }
})
