#!/usr/bin/env node
// The brand guard: no product brand appears in a path, the source, docs, skills, tests, scripts or changelog.
//
//   node scripts/brand-guard.mjs [--root <directory>]
//   node scripts/brand-guard.mjs --self-test
//
// The words are built from parts so this guard does not carry the names it refuses. The first two words match inside a
// compound token or a camelCase name; the third matches with no adjacent letter or digit, so an underscored name or a
// plural is caught while an English word such as `prune` is not. The generated `dist/` bundle and the lockfile are
// skipped: `dist/` carries the contract's own default sign-in brand, which the plugin never calls, and the lockfile
// records the packages a build resolved.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, extname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const WORDS = [["jel", "ly"].join(""), ["to", "qan"].join(""), ["ru", "ne"].join("")]
const PATTERN = new RegExp(`(?:${WORDS[0]}|${WORDS[1]}|(?<![a-z0-9])${WORDS[2]}s?(?![a-z0-9]))`, "i")
const SKIP_DIRECTORIES = new Set([".git", "node_modules", "dist", "release", "site", ".venv", "__pycache__"])
const SKIP_FILES = new Set(["package-lock.json", "bun.lock", "bun.lockb", "yarn.lock", "pnpm-lock.yaml"])
const BINARY = new Set([".png", ".jpg", ".jpeg", ".gif", ".ico", ".woff", ".woff2", ".ttf", ".otf", ".zip", ".gz", ".tgz", ".pdf", ".db", ".sqlite"])

/** The token around one match, so a report names the whole compound or camelCase name. */
const TOKEN = /[A-Za-z0-9_-]/
function tokenAt(line, index, length) {
  let start = index
  let end = index + length
  while (start > 0 && TOKEN.test(line[start - 1])) start -= 1
  while (end < line.length && TOKEN.test(line[end])) end += 1
  return line.slice(start, end)
}

/** Every brand word in one text, with its line number and the token it sits in. */
function wordsIn(text) {
  const found = []
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    for (const match of line.matchAll(new RegExp(PATTERN.source, "gi"))) {
      found.push({ line: index + 1, word: tokenAt(line, match.index ?? 0, match[0].length) })
    }
  }
  return found
}

/** Every brand word in one path. */
function wordsInPath(path) {
  return [...new Set([...path.matchAll(new RegExp(PATTERN.source, "gi"))].map((match) => match[0]))]
}

/** Every finding below a root: a word in a path, or a word in a text file. */
function scan(root) {
  const hits = []
  const visit = (directory) => {
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      if (SKIP_DIRECTORIES.has(entry.name)) continue
      const path = directory === "" ? entry.name : `${directory}/${entry.name}`
      for (const word of wordsInPath(path)) hits.push(`${path}: ${word} in the path`)
      if (entry.isDirectory()) {
        visit(path)
        continue
      }
      if (SKIP_FILES.has(entry.name) || BINARY.has(extname(entry.name).toLowerCase())) continue
      for (const found of wordsIn(readFileSync(join(root, path), "utf8"))) hits.push(`${path}:${found.line}: ${found.word}`)
    }
  }
  visit("")
  return hits
}

/** A temporary tree that must fail on a compound token, a camelCase name, an underscored name, a plural, a path and an
 * extensionless file, and must leave `prune`, `pruned` and `pruning` alone. The names are built from parts, so this
 * check does not carry the words itself. */
function selfTest() {
  const directory = mkdtempSync(join(tmpdir(), "brand-guard-"))
  const failures = []
  try {
    const compound = `hey${WORDS[0]}-deploy`
    const camel = `${WORDS[1]}Client`
    const underscored = `work_${WORDS[2]}`
    const plural = `${WORDS[2]}s`
    writeFileSync(join(directory, "notes.md"), `A page names ${compound}, ${camel}, ${underscored} and ${plural}.\n`)
    writeFileSync(join(directory, "NOTICE"), `An extensionless file names ${WORDS[2]}.\n`)
    writeFileSync(join(directory, "clean.ts"), "const prune = true, pruned = true, pruning = true\n")
    mkdirSync(join(directory, compound))
    writeFileSync(join(directory, compound, "clean.md"), "clean\n")
    mkdirSync(join(directory, underscored))
    writeFileSync(join(directory, underscored, "clean.md"), "clean\n")
    const hits = scan(directory)
    for (const expected of [compound, camel, underscored, plural, WORDS[2]]) {
      if (!hits.some((hit) => hit.includes(expected))) failures.push(`${expected} was not found`)
    }
    if (!hits.some((hit) => hit.includes(`${compound}:`))) failures.push("a brand word in a path was not found")
    if (!hits.some((hit) => hit.includes(`${underscored}:`))) failures.push("an underscored brand word in a path was not found")
    for (const allowed of ["prune", "pruned", "pruning"]) if (hits.some((hit) => hit.includes(allowed))) failures.push(`${allowed} was reported`)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
  return failures
}

const args = process.argv.slice(2)
if (args.includes("--self-test")) {
  const failures = selfTest()
  if (failures.length > 0) {
    console.error(`brand guard self-test: ${failures.length} failure${failures.length === 1 ? "" : "s"}`)
    for (const failure of failures) console.error(`  ${failure}`)
    process.exit(1)
  }
  console.log("brand guard self-test: ok")
  process.exit(0)
}

const rootAt = args.indexOf("--root")
const root = rootAt >= 0 && args[rootAt + 1] !== undefined ? resolve(args[rootAt + 1]) : join(dirname(fileURLToPath(import.meta.url)), "..")
const hits = scan(root)
if (hits.length > 0) {
  console.error(`brand guard: ${hits.length} brand word${hits.length === 1 ? "" : "s"} found`)
  for (const hit of hits) console.error(`  ${hit}`)
  process.exit(1)
}
console.log(`brand guard: no brand word in ${root}`)
