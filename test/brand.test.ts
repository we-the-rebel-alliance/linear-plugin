/**
 * The brand guard: no product brand in the source, docs, skills, tests, scripts or changelog.
 *
 * The guard reads the tree relative to this checkout, and a temporary tree proves it fails on a real hit. The names
 * are built from parts so this test does not carry them either.
 */
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const guard = join(root, "scripts", "brand-guard.mjs")
const BRANDS = [["jel", "ly"].join(""), ["to", "qan"].join(""), ["ru", "ne"].join("")]

function run(directory: string): { readonly status: number | null; readonly output: string } {
  const result = spawnSync(process.execPath, [guard, "--root", directory], { encoding: "utf8" })
  return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

test("the tree carries no brand word", () => {
  const result = run(root)
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /no brand word/)
})

test("the guard fails on a brand word in the source, docs, skills, tests, scripts or changelog", () => {
  const directory = mkdtempSync(join(tmpdir(), "brand-guard-"))
  try {
    writeFileSync(join(directory, "notes.md"), `A page names ${BRANDS[0]} and ${BRANDS[1]}.\n`)
    writeFileSync(join(directory, "source.ts"), `const name = "${BRANDS[2]}"\n`)
    const result = run(directory)
    assert.equal(result.status, 1, result.output)
    for (const brand of BRANDS) assert.ok(result.output.includes(brand), `${brand} is reported`)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
