/**
 * The repository style, as `how-we-work/repository-style.md` states it: the README's sections, the docs site and its
 * job, and no legacy word in prose. `scripts/repository-check` checks the same rules from outside; this test keeps them
 * true between runs, so a pull request that breaks one fails the repository's own gate.
 */
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { parse as parseYaml } from "yaml"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const read = (path: string): string => readFileSync(join(root, path), "utf8")
const exists = (path: string): boolean => existsSync(join(root, path))
const sha256 = (path: string): string => createHash("sha256").update(readFileSync(join(root, path))).digest("hex")

const SECTIONS = ["What it does", "Contract", "Highlights", "30-second start", "Documentation", "Development", "Release", "Licence"] as const
const CONTRACT = ["For", "Not for", "Publishes", "Consumes", "Run by"] as const

/** The standard's legacy words, in prose: a fenced block, a comment and inline code are removed first. */
const APP = ["Jel", "ly"].join("")
const OLD_DEPLOY = `hey${APP.toLowerCase()}-deploy`
const LEGACY: readonly { readonly what: string; readonly pattern: RegExp }[] = [
  { what: "an old repository path", pattern: new RegExp(`(?<!@)\\bjoe-broadhead\\/(?:opencode-[a-z0-9-]+|messaging|${OLD_DEPLOY}|[a-z0-9-]+-plugin)\\b`) },
  { what: "an old package name", pattern: /(?<![\w/@])opencode-mem(?:ory)?\b/ },
  { what: "a package name outside code", pattern: /@joe-broadhead\/[a-z0-9-]+/ },
  { what: "the app's old name", pattern: new RegExp(`\\bhey[\\s-]*${APP}\\b`, "i") },
  { what: "the app's old name, capitalised", pattern: new RegExp(`\\b${APP}\\b`) },
  { what: "the messaging product's old name", pattern: /\bParley\b/ },
  { what: "the memory product's old name", pattern: /\bMneme\b/ },
  { what: "an old artifacts name", pattern: new RegExp(`\\b${["to", "qan artifacts"].join("")}\\b`, "i") },
  { what: "history", pattern: /\b(?:split from|formerly|moved from|renamed from)\b/i },
]

/**
 * The prose of a file, for a legacy word: code blocks, HTML comments and inline code say nothing about one, so a
 * blank line replaces each and the line numbers still name the line a person reads.
 */
function prose(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (block) => "\n".repeat((block.match(/\n/g) ?? []).length))
    .replace(/~~~[\s\S]*?~~~/g, (block) => "\n".repeat((block.match(/\n/g) ?? []).length))
    .replace(/<!--[\s\S]*?-->/g, (comment) => "\n".repeat((comment.match(/\n/g) ?? []).length))
    .replace(/`[^`\n]*`/g, "")
}

/**
 * A page without its fenced code blocks, keeping every line and the inline code a reader sees. A version number in a
 * code span is still documentation: `tested on `2.6.7`` is a claim about this tree, and a fenced block is an example.
 */
function withoutCodeBlocks(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (block) => "\n".repeat((block.match(/\n/g) ?? []).length))
    .replace(/~~~[\s\S]*?~~~/g, (block) => "\n".repeat((block.match(/\n/g) ?? []).length))
}

/** Every file below a directory with one of the extensions, relative to the repository root. */
function filesWithExtensions(directory: string, extensions: readonly string[]): string[] {
  const found: string[] = []
  for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`
    if (entry.isDirectory()) found.push(...filesWithExtensions(path, extensions))
    else if (extensions.some((extension) => entry.name.endsWith(extension))) found.push(path)
  }
  return found
}

/** Every Markdown file below a directory, relative to the repository root. */
function markdownFiles(directory: string): string[] {
  return filesWithExtensions(directory, [".md"])
}

/** The face pins in one ATTRIBUTION.md table: face name to SHA-256. */
function pinnedFaces(path: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const line of read(path).split(/\r?\n/)) {
    const match = /^\|\s*`([^`]+\.woff2)`\s*\|\s*[^|]+\|\s*[^|]+\|\s*`([0-9a-f]{64})`\s*\|/.exec(line)
    if (match?.[1] !== undefined && match[2] !== undefined) found.set(match[1], match[2])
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
  assert.match(pinned?.resolved ?? "", /^git\+https:\/\/github\.com\/we-the-rebel-alliance\/plugin-contract\.git#[0-9a-f]{40}$/, "the lockfile resolves the contract over https at one commit")
  const commit = (pinned?.resolved ?? "").split("#")[1] ?? ""
  assert.match(commit, /^[0-9a-f]{40}$/, "the lockfile pins the contract to a commit")
  assert.ok(readme.includes(commit), "the README names the locked commit")
  assert.ok(full.includes(commit), `${page} names the locked commit`)
  const nav = (parseYaml(read("mkdocs.yml")) as { readonly nav?: readonly Record<string, unknown>[] }).nav ?? []
  const reference = nav.find((entry) => "Reference" in entry)?.["Reference"]
  assert.ok(Array.isArray(reference), "the nav has a Reference section")
  assert.ok(
    (reference as readonly Record<string, string>[]).some((entry) => entry["Contract"] === "reference/contract.md"),
    "the nav lists the contract page under Reference",
  )
})

test("the package is private, its description fits, and the contract resolves over https", () => {
  const pkg = JSON.parse(read("package.json")) as {
    readonly private?: boolean
    readonly description?: string
    readonly devDependencies?: Record<string, string>
  }
  assert.equal(pkg.private, true, "package.json is not private")
  const description = pkg.description ?? ""
  assert.ok(description.length > 0 && description.length <= 120, `the description is ${description.length} characters`)
  assert.doesNotMatch(description, /\.$/, "the description ends with a full stop")
  const contract = pkg.devDependencies?.["@we-the-rebel-alliance/plugin-contract"] ?? ""
  assert.equal(contract, "git+https://github.com/we-the-rebel-alliance/plugin-contract.git#v0.8.3", "the package pins the contract at v0.8.3")
  assert.match(contract, /^git\+https:\/\/github\.com\/we-the-rebel-alliance\/plugin-contract\.git#v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, "the contract pin is a release tag, with an optional prerelease")
  for (const page of ["README.md", "docs/reference/contract.md", "docs/development/testing.md", "CONTRIBUTING.md"]) {
    assert.ok(read(page).includes(contract), `${page} names the contract pin`)
  }
  const lock = JSON.parse(read("package-lock.json")) as {
    readonly packages: Record<string, { readonly version?: string; readonly resolved?: string; readonly devDependencies?: Record<string, string> }>
  }
  assert.ok(lock.packages !== undefined, "package-lock.json lists packages")
  const pinned = lock.packages["node_modules/@we-the-rebel-alliance/plugin-contract"]
  assert.match(pinned?.version ?? "", /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, "the lockfile pins the contract version")
  assert.equal(lock.packages[""]?.devDependencies?.["@we-the-rebel-alliance/plugin-contract"], contract, "the lockfile root names the contract pin")
  const resolved = pinned?.resolved ?? ""
  assert.match(resolved, /^git\+https:\/\//, "the lockfile resolves the contract over no https URL")
  assert.doesNotMatch(resolved, /git\+ssh:/, "the lockfile resolves the contract over ssh")
  const commit = resolved.split("#")[1] ?? ""
  assert.match(commit, /^[0-9a-f]{40}$/, "the lockfile pins the contract to a commit")
  for (const page of ["README.md", "docs/reference/contract.md"]) {
    assert.ok(read(page).includes(commit), `${page} names the locked commit`)
  }
})

test("the manifest supports the exact beta host 2.6.7 with tested empty pending binary proof", () => {
  const manifest = JSON.parse(read("package.json")) as {
    readonly capabilities: { readonly version: number; readonly plugin: { readonly host: { readonly opencode: string; readonly tested: readonly string[] } } }
  }
  assert.equal(manifest.capabilities.version, 2)
  assert.deepEqual(manifest.capabilities.plugin.host, { opencode: "2.6.7", tested: [] })
})

test("the organisation's defaults are not copied here", () => {
  for (const path of [
    ".github/ISSUE_TEMPLATE/bug.yml",
    ".github/ISSUE_TEMPLATE/feature.yml",
    ".github/PULL_REQUEST_TEMPLATE.md",
    "SECURITY.md",
  ]) {
    assert.ok(!exists(path), `${path} is a copy of an organisation default`)
  }
})

test("AGENTS.md points the standard and the contract at docs/reference", () => {
  const agents = read("AGENTS.md")
  assert.match(agents, /plugin-contract\/blob\/master\/docs\/reference\/plugin-standard\.md/)
  assert.match(agents, /plugin-contract\/blob\/master\/docs\/reference\/contract\.md/)
  assert.doesNotMatch(agents, /plugin-contract\/blob\/master\/docs\/(?:plugin-standard|contract)\.md/)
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
  assert.match(config, /^strict: true$/m, "the site does not build strictly")
  assert.match(config, /^\s+- tables$/m, "the tables extension is missing")
  for (const section of ["Getting started:", "Guides:", "Reference:", "Development:"]) assert.ok(config.includes(section), `${section} is a nav section`)
  for (const asset of ["docs/stylesheets/extra.css"]) assert.ok(exists(asset), `${asset} exists`)
  assert.ok(!exists("docs/javascripts/mermaid-init.js"), "the site loads no unused Mermaid script")
  assert.doesNotMatch(config, /mermaid/, "mkdocs.yml keeps no unused Mermaid configuration")
})

test("the docs site sets code in OpenMono and text in Inter, from its own files", () => {
  const openMono = ["OpenMono-Regular.woff2", "OpenMono-Italic.woff2", "OpenMono-SemiBold.woff2", "OpenMono-Bold.woff2"]
  const inter = ["InterVariable.woff2", "InterVariable-Italic.woff2"]
  for (const face of openMono) assert.ok(exists(`docs/fonts/openmono/${face}`), `docs/fonts/openmono/${face} exists`)
  for (const face of inter) assert.ok(exists(`docs/fonts/inter/${face}`), `docs/fonts/inter/${face} exists`)
  for (const directory of ["openmono", "inter"]) {
    for (const file of ["OFL.txt", "ATTRIBUTION.md"]) assert.ok(exists(`docs/fonts/${directory}/${file}`), `docs/fonts/${directory}/${file} exists`)
  }

  const openMonoPin = pinnedFaces("docs/fonts/openmono/ATTRIBUTION.md")
  const interPin = pinnedFaces("docs/fonts/inter/ATTRIBUTION.md")
  for (const face of openMono) assert.equal(openMonoPin.get(face), sha256(`docs/fonts/openmono/${face}`), `${face} matches its pin`)
  for (const face of inter) assert.equal(interPin.get(face), sha256(`docs/fonts/inter/${face}`), `${face} matches its pin`)

  const openMonoAttribution = read("docs/fonts/openmono/ATTRIBUTION.md")
  assert.match(openMonoAttribution, /anomalyco\/openmono/)
  assert.match(openMonoAttribution, /v1\.001/)
  const interAttribution = read("docs/fonts/inter/ATTRIBUTION.md")
  assert.match(interAttribution, /rsms\/inter/)
  assert.match(interAttribution, /v4\.1/)

  const css = read("docs/stylesheets/extra.css")
  for (const face of openMono) assert.ok(css.includes(`url("../fonts/openmono/${face}")`), `${face} is declared from docs/fonts`)
  for (const face of inter) assert.ok(css.includes(`url("../fonts/inter/${face}")`), `${face} is declared from docs/fonts`)
  assert.match(css, /--md-code-font: "OpenMono"/)
  assert.match(css, /--md-text-font: "Inter"/)

  const config = read("mkdocs.yml")
  assert.match(config, /^\s{2}font: false$/m, "the theme's own font loader is off")

  const banned = [/fonts\.googleapis\.com/, /fonts\.gstatic\.com/, /use\.typekit\.net/, /fonts\.bunny\.net/, /fontsource/, /@fontsource/, /typeface-/, /fontsource-/]
  for (const path of [...filesWithExtensions("docs", [".md", ".css", ".html", ".js"]), "mkdocs.yml", "package.json"]) {
    const text = read(path)
    for (const pattern of banned) assert.doesNotMatch(text, pattern, `${path} names ${pattern}`)
  }
})

test("every docs requirement is pinned with ==", () => {
  const requirements = read("docs/requirements.txt")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
  assert.notDeepEqual(requirements, [])
  assert.deepEqual(requirements.filter((line) => !line.includes("==")), [])
})

test("CI calls the reusable plugin gate, with merge_group and a fail-closed ci over every job", () => {
  const workflow = parseYaml(read(".github/workflows/ci.yml")) as {
    readonly on?: {
      readonly pull_request?: unknown
      readonly push?: { readonly branches?: readonly string[] }
      readonly merge_group?: unknown
    }
    readonly concurrency?: { readonly group?: string; readonly "cancel-in-progress"?: string }
    readonly jobs?: Record<
      string,
      {
        readonly needs?: string | readonly string[]
        readonly if?: string
        readonly "runs-on"?: string
        readonly uses?: string
        readonly with?: Record<string, unknown>
        readonly env?: Record<string, string>
        readonly steps?: readonly { readonly run?: string; readonly env?: Record<string, string> }[]
      }
    >
  }
  assert.ok(workflow.on?.pull_request !== undefined, "ci.yml does not run on a pull request")
  assert.deepEqual(workflow.on?.push?.branches, ["master"])
  assert.ok(workflow.on?.merge_group !== undefined, "ci.yml has no merge_group trigger")
  assert.match(workflow.concurrency?.group ?? "", /^ci-\$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}$/)
  assert.match(workflow.concurrency?.["cancel-in-progress"] ?? "", /^\$\{\{ github\.ref != 'refs\/heads\/master' \}\}$/)

  const plugin = workflow.jobs?.["plugin"]
  assert.equal(
    plugin?.uses,
    "we-the-rebel-alliance/.github/.github/workflows/reusable-plugin-ci.yml@master",
    "the plugin job does not call the reviewed reusable plugin CI",
  )
  assert.deepEqual(plugin?.with, { runner: "boxd-public", install: true, "opencode-version": "2.6.7" })
  assert.equal(plugin?.["runs-on"], undefined, "the reusable call names its own runner")

  const pack = workflow.jobs?.["pack"]
  assert.equal(pack?.["runs-on"], "boxd-public")
  assert.ok(pack?.steps?.some((step) => step.run === "npm run pack"), "the pack step is not its own job")

  const brand = workflow.jobs?.["brand"]
  assert.equal(brand?.["runs-on"], "boxd-public")
  assert.ok(
    brand?.steps?.some((step) => step.run === "node scripts/brand-guard.mjs"),
    "the brand guard is not its own job",
  )
  assert.ok(
    brand?.steps?.some((step) => step.run === "node scripts/brand-guard.mjs --self-test"),
    "the brand guard does not prove its own compound-token, path and extensionless-file checks",
  )

  const docs = workflow.jobs?.["docs"]
  assert.equal(docs?.["runs-on"], "boxd-public")
  assert.ok(
    docs?.steps?.some((step) => (step.run ?? "").includes("mkdocs build --strict")),
    "the docs job does not build the site strictly",
  )
  assert.ok(
    docs?.steps?.some((step) => (step.run ?? "").includes(`test -f "site/fonts/openmono/\${file}"`)),
    "the docs job does not prove the built site carries OpenMono",
  )

  const repoCheck = workflow.jobs?.["repo-check"]
  const repoCheckCommit = "1d5cdcc4ce63e6419b3a53ed2f0ce13aa1f173d1"
  assert.equal(
    repoCheck?.uses,
    `we-the-rebel-alliance/.github/.github/workflows/reusable-repository-check-v2.yml@${repoCheckCommit}`,
    "the repo-check job does not call the organisation's repository check v2 at the reviewed commit",
  )
  assert.deepEqual(
    repoCheck?.with,
    {
      runner: "boxd-public",
      kind: "plugin",
      scripts_ref: repoCheckCommit,
      check_site_assets: true,
      check_llms: true,
    },
    "the repo-check job does not pin its scripts or enable the site asset and llms checks",
  )

  const ci = workflow.jobs?.["ci"]
  assert.equal(ci?.if, "always()")
  const needs = typeof ci?.needs === "string" ? [ci.needs] : [...(ci?.needs ?? [])]
  assert.deepEqual(needs.sort(), ["brand", "docs", "pack", "plugin", "repo-check"])
  assert.equal(ci?.["runs-on"], "boxd-public")
  const env = Object.assign({}, ci?.env, ...(ci?.steps ?? []).map((step) => step.env ?? {}))
  assert.match(env["PLUGIN_RESULT"] ?? "", /^\$\{\{ needs\.plugin\.result \}\}$/)
  assert.match(env["PACK_RESULT"] ?? "", /^\$\{\{ needs\.pack\.result \}\}$/)
  assert.match(env["BRAND_RESULT"] ?? "", /^\$\{\{ needs\.brand\.result \}\}$/)
  assert.match(env["DOCS_RESULT"] ?? "", /^\$\{\{ needs\.docs\.result \}\}$/)
  assert.match(env["REPO_CHECK_RESULT"] ?? "", /^\$\{\{ needs\.repo-check\.result \}\}$/)
  const script = ci?.steps?.map((step) => step.run ?? "").join("\n") ?? ""
  for (const result of ["PLUGIN_RESULT", "PACK_RESULT", "BRAND_RESULT", "DOCS_RESULT", "REPO_CHECK_RESULT"]) {
    assert.match(script, new RegExp(`\\[ "\\$${result}" != "success" \\]`))
  }
  assert.match(script, /exit 1/)
})

test("the docs workflow calls the reusable publisher, on a push to master only", () => {
  const workflow = parseYaml(read(".github/workflows/docs.yml")) as {
    readonly on?: { readonly push?: { readonly branches?: readonly string[] }; readonly workflow_dispatch?: unknown }
    readonly jobs?: Record<
      string,
      { readonly uses?: string; readonly with?: Record<string, unknown>; readonly permissions?: Record<string, string> }
    >
  }
  assert.deepEqual(workflow.on?.push?.branches, ["master"])
  assert.ok(workflow.on?.workflow_dispatch !== undefined)
  const pages = workflow.jobs?.["pages"]
  assert.equal(
    pages?.uses,
    "we-the-rebel-alliance/.github/.github/workflows/reusable-docs-publish.yml@9845d9676dc7424f09171cec82ebefa97e77b88a",
    "the docs job does not call the reviewed reusable publisher",
  )
  assert.deepEqual(pages?.with, { runner: "boxd-public" })
  assert.equal(pages?.permissions?.["pages"], "write")
  assert.equal(pages?.permissions?.["id-token"], "write")
})

test("the release workflow keeps the historic v* reusable plugin release path", () => {
  const workflow = parseYaml(read(".github/workflows/release.yml")) as {
    readonly on?: { readonly push?: { readonly tags?: readonly string[] } }
    readonly jobs?: Record<
      string,
      { readonly uses?: string; readonly with?: Record<string, unknown>; readonly permissions?: Record<string, string> }
    >
  }
  assert.deepEqual(workflow.on?.push?.tags, ["v*"])
  const release = workflow.jobs?.["release"]
  assert.equal(
    release?.uses,
    "we-the-rebel-alliance/.github/.github/workflows/reusable-plugin-release.yml@676c58ee37ae4d3661ffca68150f37bfe84adabc",
    "the release job does not call the reviewed reusable plugin release",
  )
  assert.deepEqual(release?.with, { runner: "boxd-public" })
  assert.equal(release?.permissions?.["contents"], "write")
  assert.equal(release?.permissions?.["checks"], undefined)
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
  // A link's target is not prose: the managed header links `#30-second-start`, which is an anchor, not issue 30.
  const lines = prose(read("README.md"))
    .replace(/\]\([^)\s]+\)/g, "]")
    .split(/\r?\n/)
  const hits = lines.flatMap((line, index) => (/#\d+/.test(line) || /\bD\d{3,4}\b/.test(line) ? [`README.md:${index + 1}`] : []))
  assert.deepEqual(hits, [])
})

test("every page names only the exact supported beta host, never another release", () => {
  const host = (JSON.parse(read("package.json")) as { readonly capabilities: { readonly plugin: { readonly host: { readonly opencode: string; readonly tested: readonly string[] } } } })
    .capabilities.plugin.host
  assert.deepEqual(host.tested, [], "the manifest must not claim tested hosts before stock binary proof")
  const allowed = new Set([host.opencode])
  const pages = ["README.md", "AGENTS.md", "CONTRIBUTING.md", ...markdownFiles("docs")]
  const RELEASE = /(?<![<>=~^])\b2\.\d+\.\d+\b/g
  const hits: string[] = []
  for (const path of pages) {
    for (const [index, line] of withoutCodeBlocks(read(path)).split(/\r?\n/).entries()) {
      for (const match of line.matchAll(RELEASE)) {
        if (!allowed.has(match[0])) hits.push(`${path}:${index + 1}: ${match[0]}`)
      }
    }
  }
  assert.deepEqual(hits, [], "a page names an OpenCode release other than the supported beta host")
})

test("every embedded host test runs the supported beta host, and never claims stock binary proof", () => {
  const host = (JSON.parse(read("package.json")) as { readonly capabilities: { readonly plugin: { readonly host: { readonly opencode: string; readonly tested: readonly string[] } } } })
    .capabilities.plugin.host
  const hits: string[] = []
  for (const path of filesWithExtensions("test/host", [".ts"])) {
    for (const match of read(path).matchAll(/version: "(\d+\.\d+\.\d+)"/g)) {
      const release = match[1] ?? ""
      if (release !== host.opencode) hits.push(`${path}: ${release}`)
    }
  }
  assert.deepEqual(hits, [], "an embedded host test runs a release other than the supported beta host")
  assert.deepEqual(host.tested, [], "embedded SDK tests do not establish stock binary proof")
})

test("every OpenCode package in devDependencies is imported, and no page names one that is not", () => {
  const pkg = JSON.parse(read("package.json")) as { readonly devDependencies: Record<string, string> }
  const declared = Object.keys(pkg.devDependencies).filter((name) => name.startsWith("@opencode/"))
  assert.notDeepEqual(declared, [], "the tree declares no OpenCode package")
  const sources = [...filesWithExtensions("src", [".ts"]), ...filesWithExtensions("test", [".ts"]), ...filesWithExtensions("scripts", [".mjs"])]
  const imported = new Set<string>()
  for (const path of sources) for (const match of read(path).matchAll(/["'](@opencode\/[a-z-]+)["'/]/g)) if (match[1] !== undefined) imported.add(match[1])
  assert.deepEqual(declared.filter((name) => !imported.has(name)), [], "a declared OpenCode package is imported nowhere")
  for (const path of ["README.md", "docs/reference/contract.md"]) {
    const named = new Set([...read(path).matchAll(/`(@opencode\/[a-z-]+)`/g)].flatMap((match) => (match[1] === undefined ? [] : [match[1]])))
    assert.deepEqual([...named].filter((name) => !declared.includes(name)), [], `${path} names an OpenCode package the tree does not declare`)
  }
})

test("the testing page names every suite in the tree", () => {
  const page = read("docs/development/testing.md")
  const suites = filesWithExtensions("test", [".test.ts"]).sort()
  assert.notDeepEqual(suites, [], "the tree holds no test")
  assert.deepEqual(
    suites.filter((suite) => !page.includes(`\`${suite}\``)),
    [],
    "a suite is missing from docs/development/testing.md",
  )
})

test("AGENTS.md names every suite the testing page names", () => {
  const agents = read("AGENTS.md")
  const suites = filesWithExtensions("test", [".test.ts"]).sort()
  assert.deepEqual(
    suites.filter((suite) => !agents.includes(`\`${suite}\``)),
    [],
    "a suite is missing from AGENTS.md's Tests list",
  )
})

test("every install snippet pins the beta tag this tree is, and no page calls an old tag latest", () => {
  const version = (JSON.parse(read("package.json")) as { readonly version: string }).version
  assert.equal(version, "0.0.14")
  const expectedTag = "v0.0.14"
  const pages = ["README.md", ...markdownFiles("docs")]
  const hits: string[] = []
  let snippets = 0
  for (const path of pages) {
    for (const match of read(path).matchAll(/linear-plugin#(beta-v[0-9.]+|v[0-9.]+(?:-beta(?:\.[0-9]+)?)?)/g)) {
      snippets++
      if (match[1] !== expectedTag) hits.push(`${path}: ${match[1] ?? ""}`)
    }
    if (/`v\d+\.\d+\.\d+` is the latest release/.test(withoutCodeBlocks(read(path)))) hits.push(`${path}: names an old latest release`)
  }
  assert.notEqual(snippets, 0, "no page shows how to install the plugin")
  assert.deepEqual(hits, [], `an install snippet pins something other than ${expectedTag}`)
})
