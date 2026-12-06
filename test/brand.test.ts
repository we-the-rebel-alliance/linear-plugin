/**
 * The brand guard: no product brand in a path, the source, docs, skills, tests, scripts or changelog.
 *
 * The guard reads the tree relative to this checkout, and temporary trees prove it fails on a compound token, a
 * camelCase name, a path and an extensionless file. The names are built from parts so this test does not carry them.
 */
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const guard = join(root, "scripts", "brand-guard.mjs")
const BRANDS: readonly [string, string, string] = [["jel", "ly"].join(""), ["to", "qan"].join(""), ["ru", "ne"].join("")]

function run(directory: string, extra: readonly string[] = []): { readonly status: number | null; readonly output: string } {
  const result = spawnSync(process.execPath, [guard, "--root", directory, ...extra], { encoding: "utf8" })
  return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

test("the tree carries no brand word", () => {
  const result = run(root)
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /no brand word/)
})

test("the guard fails on a compound token, a camelCase name and an extensionless file", () => {
  const directory = mkdtempSync(join(tmpdir(), "brand-guard-"))
  try {
    const compound = `hey${BRANDS[0]}-deploy`
    const camel = `${BRANDS[1]}Client`
    writeFileSync(join(directory, "notes.md"), `A page names ${compound} and ${camel}.\n`)
    writeFileSync(join(directory, "NOTICE"), `An extensionless file names ${BRANDS[2]}.\n`)
    writeFileSync(join(directory, "clean.ts"), "const prune = true\n")
    const result = run(directory)
    assert.equal(result.status, 1, result.output)
    for (const word of [compound, camel, BRANDS[2]]) assert.ok(result.output.includes(word), `${word} is reported`)
    assert.doesNotMatch(result.output, /prune/, "an English word that contains the third brand is reported")
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("the guard fails on a compound or underscored brand word in a path", () => {
  const directory = mkdtempSync(join(tmpdir(), "brand-guard-"))
  try {
    const compound = `hey${BRANDS[0]}-deploy`
    const underscored = `work_${BRANDS[2]}`
    for (const path of [compound, underscored]) {
      mkdirSync(join(directory, path))
      writeFileSync(join(directory, path, "clean.md"), "clean\n")
    }
    const result = run(directory)
    assert.equal(result.status, 1, result.output)
    for (const path of [compound, underscored]) assert.ok(result.output.includes(`${path}:`), `${path} is reported`)
    assert.match(result.output, /in the path/)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("the guard fails on an underscored name and a plural, and leaves prune alone", () => {
  const directory = mkdtempSync(join(tmpdir(), "brand-guard-"))
  try {
    const underscored = `work_${BRANDS[2]}`
    const plural = `${BRANDS[2]}s`
    writeFileSync(join(directory, "notes.md"), `A page names ${underscored} and ${plural}.\n`)
    writeFileSync(join(directory, "clean.ts"), "const prune = true, pruned = true, pruning = true\n")
    const result = run(directory)
    assert.equal(result.status, 1, result.output)
    for (const word of [underscored, plural]) assert.ok(result.output.includes(word), `${word} is reported`)
    assert.doesNotMatch(result.output, /prun/, "prune, pruned and pruning are reported")
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("the guard's self-test catches a compound token, an underscored name, a plural, a path and an extensionless file", () => {
  const result = spawnSync(process.execPath, [guard, "--self-test"], { encoding: "utf8" })
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`)
  assert.match(result.stdout, /self-test: ok/)
})
