/**
 * The host-owned connection screen: the sidecar is static copy and local artwork, the host decides the brand, and a
 * callback or a mismatched observation never claims a verified connection. Every value in the fixture is synthetic.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { parsePresentation } from "@we-the-rebel-alliance/plugin-contract/presentation"
import { connectionPage, connectionView, type ConnectionInput } from "@we-the-rebel-alliance/plugin-contract/presentation"

const capabilities = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).capabilities as unknown
const presentation = parsePresentation(JSON.parse(readFileSync(new URL("../presentation.v1.json", import.meta.url), "utf8")), capabilities)
const screens = JSON.parse(readFileSync(new URL("./fixtures/screens.json", import.meta.url), "utf8")) as {
  readonly neutral: { readonly stage: "review"; readonly scopes: readonly string[]; readonly expected: Record<string, unknown> }
  readonly alternateBrand: ConnectionInput & { readonly brand: { readonly name: string; readonly accent: string }; readonly account: string; readonly expected: Record<string, unknown> }
  readonly wrongAccount: ConnectionInput
  readonly limitedScope: ConnectionInput & { readonly expectedStage: string; readonly expectedScopes: readonly string[] }
}
const providerIcon = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lk2qWQAAAABJRU5ErkJggg=="

test("the presentation sidecar is v1, matches manifest v2 and names no second auth flow", () => {
  assert.equal(presentation.schemaVersion, 1)
  assert.equal(presentation.provider.id, "linear")
  assert.equal(presentation.provider.label, "Linear")
  assert.equal(presentation.connection?.accountLabel, "Linear workspace")
  assert.equal(presentation.connection?.setup, undefined)
  assert.deepEqual(Object.keys(presentation.connection?.scopeDescriptions ?? {}).sort(), ["read", "write"])
})

test("neutral review and an alternate-brand connected screen render the host brand and requested scopes", () => {
  const neutral = connectionView({ presentation, stage: "review", scopes: screens.neutral.scopes })
  assert.deepEqual(neutral, screens.neutral.expected)
  const alternate = screens.alternateBrand
  const view = connectionView({ ...alternate, presentation, providerIcon })
  assert.deepEqual(view, alternate.expected)
  const page = connectionPage({ ...alternate, presentation, providerIcon })
  assert.ok(page.includes("Northwind Desk"), "the alternate deployment brand is missing")
  assert.ok(page.includes(providerIcon), "the provider artwork is missing")
  assert.ok(!page.includes("Sample host"), "the neutral example brand leaked into the alternate screen")
  assert.ok(!/<script/i.test(page), "the connection page contains a script tag")
})

test("a neutral screen carries no brand and no raw HTML from a long unknown scope", () => {
  const limited = screens.limitedScope
  const view = connectionView({ ...limited, presentation })
  assert.equal(view.stage, limited.expectedStage)
  assert.deepEqual(view.access.map((entry) => entry.scope), limited.expectedScopes)
  assert.equal(view.access[1]?.description, "<script>alert(1)</script>", "an unknown scope falls back to its own text")
  const page = connectionPage({ ...limited, presentation })
  assert.ok(page.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), "an unfamiliar scope was not escaped")
  assert.ok(!/<script>alert\(1\)<\/script>/.test(page), "an unfamiliar scope reached the page as HTML")
  assert.ok(!page.includes("Northwind"), "the neutral page named a deployment brand")
})

test("a wrong account or workspace never renders as connected", () => {
  const view = connectionView({ ...screens.wrongAccount, presentation })
  assert.equal(view.stage, "failed")
  assert.equal(view.access.length, 0)
  // A callback alone leaves verification pending, never connected.
  const pending = connectionView({ presentation, stage: "received" })
  assert.equal(pending.stage, "received")
})
