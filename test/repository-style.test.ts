/**
 * The repository style, as `how-we-work/repository-style.md` states it: the README's sections, the docs site and its
 * job, and no legacy word in prose. `scripts/repository-check` checks the same rules from outside; this test keeps them
 * true between runs, so a pull request that breaks one fails the repository's own gate.
 */
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { parse as parseYaml } from "yaml"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const read = (path: string): string => readFileSync(join(root, path), "utf8")
const exists = (path: string): boolean => existsSync(join(root, path))

const SECTIONS = ["What it does", "Contract", "Highlights", "30-second start", "Documentation", "Development", "Release", "Licence"] as const
const CONTRACT = ["For", "Not for", "Publishes", "Consumes", "Run by"] as const

/** The standard's legacy words, in prose: a fenced block, a comment and inline code are removed first. */
const APP = ["Jel", "ly"].join("")
const LEGACY: readonly { readonly what: string; readonly pattern: RegExp }[] = [
  { what: "an old repository path", pattern: /(?<!@)\bjoe-broadhead\/(?:opencode-[a-z0-9-]+|messaging|heyjelly-deploy|[a-z0-9-]+-plugin)\b/ },
  { what: "an old package name", pattern: /(?<![\w/@])opencode-mem(?:ory)?\b/ },
  { what: "a package name outside code", pattern: /@joe-broadhead\/[a-z0-9-]+/ },
  { what: "the app's old name", pattern: new RegExp(`\\bhey[\\s-]*${APP}\\b`, "i") },
  { what: "the app's old name, capitalised", pattern: new RegExp(`\\b${APP}\\b`) },
  { what: "the messaging product's old name", pattern: /\bParley\b/ },
  { what: "the memory product's old name", pattern: /\bMneme\b/ },
  { what: "an old artifacts name", pattern: new RegExp(`\\b${["to", "qan artifacts"].join("")}\\b`, "i") },
  { what: "history", pattern: /\b(?:split from|formerly|moved from|renamed from)\b/i },
]

/** The prose of a file: code blocks, HTML comments and inline code say nothing about a legacy word. */
function prose(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/~~~[\s\S]*?~~~/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/`[^`\n]*`/g, "")
}

/** The `run` scripts of a workflow's steps, in order across its jobs. */
function stepScripts(path: string): string[] {
  const workflow = parseYaml(read(path), { logLevel: "error" }) as {
    readonly jobs?: Record<string, { readonly steps?: readonly { readonly run?: string }[] }>
  }
  return Object.values(workflow.jobs ?? {}).flatMap((job) => (job.steps ?? []).map((step) => step.run ?? ""))
}

/** The first step script and trimmed line that match the pattern, with the script's place in the workflow. */
function findLine(path: string, pattern: RegExp): { readonly at: number; readonly line: string } | undefined {
  for (const [at, script] of stepScripts(path).entries()) {
    for (const line of script.split("\n")) {
      if (pattern.test(line.trim())) return { at, line: line.trim() }
    }
  }
  return undefined
}

/** Every Markdown file below a directory, relative to the repository root. */
function markdownFiles(directory: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`
    if (entry.isDirectory()) found.push(...markdownFiles(path))
    else if (entry.name.endsWith(".md")) found.push(path)
  }
  return found
}

/** The file that a relative link in a page names, or nothing when it leaves the repository. */
function localTarget(target: string): string | undefined {
  if (target.startsWith("http://") || target.startsWith("https://") || target.startsWith("mailto:") || target.startsWith("#")) return undefined
  const path = target.split("#")[0]?.split("?")[0] ?? ""
  return path === "" ? undefined : path
}

test("the README has the product's title, the standard's sections in order, and links that resolve", () => {
  const readme = prose(read("README.md"))
  const title = /^#\s+(.+)$/m.exec(readme)?.[1]?.trim() ?? ""
  assert.equal(title, "Linear plugin for OpenCode")
  const heads = [...readme.matchAll(/^##\s+(.+)$/gm)].map((match) => (match[1] ?? "").trim().toLowerCase())
  const at = SECTIONS.map((section) => heads.findIndex((head) => head.startsWith(section.toLowerCase())))
  assert.deepEqual(at.filter((index) => index < 0), [], "every standard section is present")
  assert.deepEqual([...at].sort((left, right) => left - right), at, "the sections are in the standard's order")
  const links = [...readme.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((match) => match[1] ?? "")
    .map(localTarget)
    .filter((target): target is string => target !== undefined)
  assert.ok(links.length > 0)
  assert.deepEqual(links.filter((target) => !exists(target)), [])
})

test("the contract has its five lines in the README, and the docs page says the same in full", () => {
  const readme = read("README.md")
  const at = readme.search(/^##\s+Contract\s*$/m)
  const section = at < 0 ? "" : (readme.slice(at).split(/^##\s/m)[1] ?? "")
  assert.notEqual(section.trim(), "", "the README has a Contract section")
  for (const label of CONTRACT) {
    const line = new RegExp(`^\\s*[-*]\\s+\\*\\*${label}:\\*\\*(.*)$`, "m").exec(section)
    assert.ok(line, `the contract has a **${label}:** line`)
    assert.notEqual((line?.[1] ?? "").trim(), "", `the **${label}:** line says something`)
  }
  const positions = CONTRACT.map((label) => section.search(new RegExp(`^\\s*[-*]\\s+\\*\\*${label}:\\*\\*`, "m")))
  assert.deepEqual([...positions].sort((left, right) => left - right), positions, "the five lines are in the standard's order")
  const page = "docs/reference/contract.md"
  assert.ok(exists(page), `${page} exists`)
  const full = read(page)
  for (const label of CONTRACT) assert.match(full, new RegExp(`^##\\s+${label}\\s*$`, "m"), `${page} says ${label} in full`)
  const lock = JSON.parse(read("package-lock.json")) as {
    readonly packages?: Record<string, { readonly resolved?: string; readonly integrity?: string }>
  }
  const pinned = lock.packages?.["node_modules/@we-the-rebel-alliance/plugin-contract"]
  const commit = (pinned?.resolved ?? "").split("#")[1] ?? ""
  assert.match(commit, /^[0-9a-f]{40}$/, "the lockfile pins the contract to a commit")
  assert.match(pinned?.integrity ?? "", /^sha512-/, "the lockfile pins the contract to an integrity")
  assert.ok(readme.includes(commit), "the README names the locked commit")
  assert.ok(full.includes(commit), `${page} names the locked commit`)
  assert.ok(full.includes(pinned?.integrity ?? ""), `${page} names the locked integrity`)
  const nav = (parseYaml(read("mkdocs.yml")) as { readonly nav?: readonly Record<string, unknown>[] }).nav ?? []
  const reference = nav.find((entry) => "Reference" in entry)?.["Reference"]
  assert.ok(Array.isArray(reference), "the nav has a Reference section")
  assert.ok(
    (reference as readonly Record<string, string>[]).some((entry) => entry["Contract"] === "reference/contract.md"),
    "the nav lists the contract page under Reference",
  )
})

test("the docs site has the four sections, the README's pages, and a Material config with its own nav", () => {
  for (const directory of ["docs/getting-started", "docs/guides", "docs/reference", "docs/development"]) {
    assert.notDeepEqual(markdownFiles(directory), [], `${directory} holds a page`)
  }
  for (const page of [
    "docs/index.md",
    "docs/getting-started/installation.md",
    "docs/getting-started/quickstart.md",
    "docs/guides/changes.md",
    "docs/reference/errors.md",
    "docs/development/testing.md",
    "docs/development/ci.md",
    "docs/development/release.md",
  ]) {
    assert.ok(exists(page), `${page} exists`)
  }
  const config = read("mkdocs.yml")
  assert.match(config, /name: material/)
  assert.match(config, /site_name: linear-plugin/)
  assert.match(config, /repo_url: https:\/\/github\.com\/we-the-rebel-alliance\/linear-plugin/)
  for (const section of ["Getting started:", "Guides:", "Reference:", "Development:"]) assert.ok(config.includes(section), `${section} is a nav section`)
  for (const asset of ["docs/stylesheets/extra.css", "docs/javascripts/mermaid-init.js"]) assert.ok(exists(asset), `${asset} exists`)
})

test("every docs requirement is pinned with ==", () => {
  const requirements = read("docs/requirements.txt")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
  assert.notDeepEqual(requirements, [])
  assert.deepEqual(requirements.filter((line) => !line.includes("==")), [])
})

test("CI builds the site strictly on boxd-public, and the required ci check fails closed over docs and check", () => {
  const workflow = parseYaml(read(".github/workflows/ci.yml")) as {
    readonly jobs?: Record<
      string,
      {
        readonly needs?: string | readonly string[]
        readonly if?: string
        readonly "runs-on"?: string
        readonly env?: Record<string, string>
        readonly steps?: readonly { readonly run?: string; readonly env?: Record<string, string> }[]
      }
    >
  }
  const docs = workflow.jobs?.["docs"]
  assert.equal(docs?.["runs-on"], "boxd-public")
  assert.ok(docs?.steps?.some((step) => step.run?.includes("mkdocs build --strict")))
  assert.equal(workflow.jobs?.["check"]?.["runs-on"], "boxd-public")
  const ci = workflow.jobs?.["ci"]
  assert.equal(ci?.if, "always()")
  const needs = typeof ci?.needs === "string" ? [ci.needs] : [...(ci?.needs ?? [])]
  assert.deepEqual(needs.sort(), ["check", "docs"])
  const env = Object.assign({}, ci?.env, ...(ci?.steps ?? []).map((step) => step.env ?? {}))
  assert.equal(env["DOCS_RESULT"], "${{ needs.docs.result }}")
  assert.equal(env["CHECK_RESULT"], "${{ needs.check.result }}")
  const script = ci?.steps?.map((step) => step.run ?? "").join("\n") ?? ""
  assert.match(script, /\[ "\$DOCS_RESULT" != "success" \]/)
  assert.match(script, /\[ "\$CHECK_RESULT" != "success" \]/)
  assert.match(script, /exit 1/)
})

test("the docs workflow publishes on a push to master only", () => {
  const workflow = parseYaml(read(".github/workflows/docs.yml")) as {
    readonly on?: { readonly push?: { readonly branches?: readonly string[] } }
    readonly permissions?: Record<string, string>
    readonly jobs?: Record<string, { readonly if?: string }>
  }
  assert.deepEqual(workflow.on?.push?.branches, ["master"])
  assert.equal(workflow.permissions?.["pages"], "write")
  const deploy = workflow.jobs?.["deploy"]?.if ?? ""
  assert.match(deploy, /github\.event_name == 'push'/)
  assert.match(deploy, /github\.ref == 'refs\/heads\/master'/)
})

test("the Release's SHA256SUMS names bare files, so sha256sum -c passes on a download", () => {
  const write = findLine(".github/workflows/release.yml", /sha256sum\b.*> .*SHA256SUMS\)?$/)
  assert.ok(write !== undefined, "release.yml writes no SHA256SUMS")
  assert.equal(
    write.line,
    "(cd release && sha256sum ./*.tgz ./conformance.json > SHA256SUMS)",
    "release.yml writes SHA256SUMS with a folder in each name",
  )
  const check = findLine(".github/workflows/release.yml", /sha256sum -c SHA256SUMS\)?$/)
  assert.ok(check !== undefined, "release.yml does not check SHA256SUMS")
  assert.equal(check.line, "(cd release && sha256sum -c SHA256SUMS)", "release.yml checks SHA256SUMS somewhere else")
  assert.ok(check.at > write.at, "release.yml checks SHA256SUMS before it writes them")

  const directory = mkdtempSync(join(tmpdir(), "release-sums-"))
  const download = mkdtempSync(join(tmpdir(), "release-download-"))
  const tarball = "linear-plugin-0.0.1.tgz"
  const report = "conformance.json"
  try {
    mkdirSync(join(directory, "release"))
    writeFileSync(join(directory, "release", tarball), "the tarball")
    writeFileSync(join(directory, "release", report), "{}\n")
    execFileSync("bash", ["-c", `set -euo pipefail\n${write.line}\n${check.line}`], { cwd: directory, stdio: "pipe" })
    const sums = readFileSync(join(directory, "release", "SHA256SUMS"), "utf8").trim().split("\n")
    assert.equal(sums.length, 2, "SHA256SUMS does not name both release files")
    for (const line of sums) {
      const name = line.split(/\s+/).slice(1).join(" ")
      assert.match(name, /^\.\/[^/]+$/, `SHA256SUMS names ${name}, not a file beside it`)
    }
    for (const file of [tarball, report, "SHA256SUMS"]) {
      copyFileSync(join(directory, "release", file), join(download, file))
    }
    execFileSync("sha256sum", ["-c", "SHA256SUMS"], { cwd: download, stdio: "pipe" })
  } finally {
    rmSync(directory, { recursive: true, force: true })
    rmSync(download, { recursive: true, force: true })
  }
})

test("no legacy word appears in the README, the docs or the metadata files", () => {
  const metadata = ["README.md", "mkdocs.yml", "AGENTS.md", "CONTRIBUTING.md", "SECURITY.md", "package.json"].filter(exists)
  const docs = markdownFiles("docs").filter((path) => !/^docs\/(?:decisions|adr|adrs)\//.test(path))
  const hits: string[] = []
  for (const path of [...metadata, ...docs]) {
    const lines = prose(read(path)).split(/\r?\n/)
    for (const { what, pattern } of LEGACY) {
      const at = lines.findIndex((line) => pattern.test(line))
      if (at >= 0) hits.push(`${path}:${at + 1}: ${what}`)
    }
  }
  assert.deepEqual(hits, [])
})

test("the README names no issue, decision or pull request number", () => {
  const lines = prose(read("README.md")).split(/\r?\n/)
  const hits = lines.flatMap((line, index) => (/#\d+/.test(line) || /\bD\d{3,4}\b/.test(line) ? [`README.md:${index + 1}`] : []))
  assert.deepEqual(hits, [])
})
