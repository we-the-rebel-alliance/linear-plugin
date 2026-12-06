#!/usr/bin/env node
// The brand guard: no product brand appears in the plugin's source, docs, skills, tests, scripts or changelog.
//
//   node scripts/brand-guard.mjs [--root <directory>]
//
// The words are built from parts so this guard does not carry the names it refuses. The generated `dist/` bundle and
// the lockfile are skipped: `dist/` carries the contract's own default sign-in brand, which the plugin never calls,
// and the lockfile records the packages a build resolved.
import { readdirSync, readFileSync } from "node:fs"
import { dirname, extname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const WORDS = [["jel", "ly"].join(""), ["to", "qan"].join(""), ["ru", "ne"].join("")]
const PATTERN = new RegExp(`\\b(?:${WORDS.join("|")})\\b`, "i")
const SKIP_DIRECTORIES = new Set([".git", "node_modules", "dist", "release", "site", ".venv", "__pycache__"])
const SKIP_FILES = new Set(["package-lock.json", "bun.lock", "bun.lockb", "yarn.lock", "pnpm-lock.yaml"])
const BINARY = new Set([".png", ".jpg", ".jpeg", ".gif", ".ico", ".woff", ".woff2", ".ttf", ".otf", ".zip", ".gz", ".tgz", ".pdf", ".db", ".sqlite"])
const TEXT = new Set([".md", ".mdx", ".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".jsonc", ".yml", ".yaml", ".css", ".html", ".txt", ".py", ".sh", ".toml", ".xml", ".svg"])

const args = process.argv.slice(2)
const rootAt = args.indexOf("--root")
const root = rootAt >= 0 && args[rootAt + 1] !== undefined ? resolve(args[rootAt + 1]) : join(dirname(fileURLToPath(import.meta.url)), "..")

/** Every file the guard reads, relative to the root. */
function files(directory) {
  const found = []
  for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
    const path = directory === "" ? entry.name : `${directory}/${entry.name}`
    if (entry.isDirectory()) {
      if (!SKIP_DIRECTORIES.has(entry.name)) found.push(...files(path))
      continue
    }
    if (SKIP_FILES.has(entry.name) || BINARY.has(extname(entry.name).toLowerCase())) continue
    if (TEXT.has(extname(entry.name).toLowerCase())) found.push(path)
  }
  return found
}

/** The brand words in one text, with their line numbers. */
function findings(path, text) {
  const found = []
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    for (const match of line.matchAll(new RegExp(PATTERN.source, "gi"))) found.push(`${path}:${index + 1}: ${match[0]}`)
  }
  return found
}

const hits = files("").flatMap((path) => findings(path, readFileSync(join(root, path), "utf8")))
if (hits.length > 0) {
  console.error(`brand guard: ${hits.length} brand word${hits.length === 1 ? "" : "s"} found`)
  for (const hit of hits) console.error(`  ${hit}`)
  process.exit(1)
}
console.log(`brand guard: no brand word in ${root}`)
