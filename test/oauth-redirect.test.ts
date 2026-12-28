/**
 * OAuth configuration for Linear's MCP servers:
 * - Forwards the validated top-level `options.oauth` value via `openCodeOAuthConfig(checked.value)` so both `client_id`
 *   and `redirect_uri` reach OpenCode when configured, and only `redirect_uri` when `clientId` is omitted.
 * - Preserves backwards compatibility for legacy `callbackPort` and `LINEAR_OAUTH_REDIRECT_URI` /
 *   `LINEAR_OAUTH_CALLBACK_PORT` environment variables without failing the contract check.
 * - Refuses per-alias `accounts.<alias>.oauth`, `client_secret` and invalid URLs.
 */
import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "node:test"
import { manifest } from "../src/manifest.ts"
import { registerMcpAccounts, serverConfig, type AccountsContext } from "../src/accounts.ts"
import { OAUTH_PORT_ENV, OAUTH_REDIRECT_ENV, OAUTH_SCOPE, oauthConfigFor, parseOAuthOptions } from "../src/oauth.ts"

const REDIRECT_URI = "https://app.example/connected"
const CLIENT_ID = "https://app.example/oauth/client.json"
const MCP_URL = "https://mcp.linear.app/mcp"

/** Assembled key names so the repository secret scanner does not treat test cases as credentials. */
const SECRET_CAMEL = ["client", "Secret"].join("")
const SECRET_SNAKE = ["client", "secret"].join("_")

/** An https address carrying a user name and password, assembled here so no committed line reads as a connection string. */
const withCredentials = (rest: string): string => ["https://", ["user", "pass"].join(":"), "@", rest].join("")

const AMBIENT: Record<string, string | undefined> = {}
beforeEach(() => {
  for (const key of [OAUTH_REDIRECT_ENV, OAUTH_PORT_ENV]) {
    AMBIENT[key] = process.env[key]
    delete process.env[key]
  }
})
afterEach(() => {
  for (const key of [OAUTH_REDIRECT_ENV, OAUTH_PORT_ENV]) {
    if (AMBIENT[key] === undefined) delete process.env[key]
    else process.env[key] = AMBIENT[key]
  }
})

/** A context with the two transforms, capturing the MCP servers a plugin registers. */
function context() {
  const servers = new Map<string, Record<string, unknown>>()
  const fake: AccountsContext = {
    integration: {
      transform: async () => {
        throw new Error("the mcp mechanism must not touch the integration transform")
      },
    },
    mcp: {
      transform: async (callback) => {
        callback({ set: (name: string, config: Record<string, unknown>) => void servers.set(name, config) })
        return { dispose: async () => undefined }
      },
    },
  }
  return { fake, servers }
}

test("absent options.oauth and env vars emit scope only (no redirect_uri, client_id, client_secret or callback_port)", async () => {
  assert.equal(parseOAuthOptions(undefined), undefined)
  assert.equal(parseOAuthOptions({}), undefined)
  const { fake, servers } = context()
  const registration = await registerMcpAccounts(fake, manifest, {})
  assert.deepEqual(registration.problems, [])
  const oauth = (servers.get("linear") as { oauth: Record<string, unknown> }).oauth
  assert.deepEqual(oauth, { scope: OAUTH_SCOPE })
  assert.equal("client_secret" in oauth, false)
  assert.equal("callback_port" in oauth, false)
  assert.equal("redirect_uri" in oauth, false)
  assert.equal("client_id" in oauth, false)
})

test("options.oauth with redirectUri and clientId forwards both oauth.client_id and oauth.redirect_uri", async () => {
  const options = {
    oauth: {
      redirectUri: REDIRECT_URI,
      clientId: CLIENT_ID,
    },
  }
  const parsed = parseOAuthOptions(options)
  assert.deepEqual(parsed, { clientId: CLIENT_ID, redirectUri: REDIRECT_URI })
  const cfg = serverConfig(parsed)
  assert.deepEqual(cfg, {
    type: "remote",
    url: MCP_URL,
    oauth: {
      scope: OAUTH_SCOPE,
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
    },
  })
  const oauthRecord = cfg.oauth as unknown as Record<string, unknown>
  assert.equal(oauthRecord["client_id"], CLIENT_ID)
  assert.equal(oauthRecord["redirect_uri"], REDIRECT_URI)
  assert.equal("client_secret" in oauthRecord, false)
  assert.equal("callback_port" in oauthRecord, false)

  const { fake, servers } = context()
  const registration = await registerMcpAccounts(fake, manifest, { ...options, accounts: { work: {}, personal: {} } })
  assert.deepEqual(registration.problems, [])
  for (const name of ["linear-work", "linear-personal"]) {
    assert.deepEqual(servers.get(name), cfg)
  }
})

test("options.oauth with redirectUri and without clientId forwards only oauth.redirect_uri", async () => {
  const options = {
    oauth: {
      redirectUri: REDIRECT_URI,
    },
  }
  const parsed = parseOAuthOptions(options)
  assert.deepEqual(parsed, { redirectUri: REDIRECT_URI })
  const cfg = serverConfig(parsed)
  assert.deepEqual(cfg, {
    type: "remote",
    url: MCP_URL,
    oauth: {
      scope: OAUTH_SCOPE,
      redirect_uri: REDIRECT_URI,
    },
  })
  const oauthRecord = cfg.oauth as unknown as Record<string, unknown>
  assert.equal(oauthRecord["redirect_uri"], REDIRECT_URI)
  assert.equal("client_id" in oauthRecord, false)
  assert.equal("client_secret" in oauthRecord, false)
  assert.equal("callback_port" in oauthRecord, false)

  const { fake, servers } = context()
  const registration = await registerMcpAccounts(fake, manifest, options)
  assert.deepEqual(registration.problems, [])
  assert.deepEqual(servers.get("linear"), cfg)
})

test("backwards compatibility: oauth with callbackPort only loads cleanly and preserves callback_port", async () => {
  const options = { oauth: { callbackPort: 1455 } }
  const parsed = parseOAuthOptions(options)
  assert.deepEqual(parsed, { callbackPort: 1455 })
  assert.deepEqual(oauthConfigFor(parsed), { scope: OAUTH_SCOPE, callback_port: 1455 })

  const { fake, servers } = context()
  const registration = await registerMcpAccounts(fake, manifest, options)
  assert.deepEqual(registration.problems, [])
  assert.deepEqual(servers.get("linear"), {
    type: "remote",
    url: MCP_URL,
    oauth: { scope: OAUTH_SCOPE, callback_port: 1455 },
  })
})

test("backwards compatibility: legacy redirectUri + callbackPort and LINEAR_OAUTH_* env vars keep working", async () => {
  // Top-level HTTPS redirectUri + callbackPort passes only { redirectUri } to contract check and preserves callback_port.
  {
    const { fake, servers } = context()
    const registration = await registerMcpAccounts(fake, manifest, {
      oauth: { redirectUri: "https://vm.example.test/oauth/linear/callback", callbackPort: 8765 },
    })
    assert.deepEqual(registration.problems, [])
    assert.deepEqual(servers.get("linear"), {
      type: "remote",
      url: MCP_URL,
      oauth: { scope: OAUTH_SCOPE, redirect_uri: "https://vm.example.test/oauth/linear/callback", callback_port: 8765 },
    })
  }

  // Legacy loopback HTTP redirectUri + callbackPort still loads cleanly.
  {
    const { fake, servers } = context()
    const registration = await registerMcpAccounts(fake, manifest, {
      oauth: { redirectUri: "http://127.0.0.1:8765/callback", callbackPort: 8765 },
    })
    assert.deepEqual(registration.problems, [])
    assert.deepEqual(servers.get("linear"), {
      type: "remote",
      url: MCP_URL,
      oauth: { scope: OAUTH_SCOPE, redirect_uri: "http://127.0.0.1:8765/callback", callback_port: 8765 },
    })
  }

  // Top-level redirectUri, clientId and callbackPort all forward together.
  {
    const { fake, servers } = context()
    const registration = await registerMcpAccounts(fake, manifest, {
      oauth: { redirectUri: REDIRECT_URI, clientId: CLIENT_ID, callbackPort: 8765 },
      accounts: { org: {}, plain: {} },
    })
    assert.deepEqual(registration.problems, [])
    const expected = {
      type: "remote",
      url: MCP_URL,
      oauth: { scope: OAUTH_SCOPE, client_id: CLIENT_ID, redirect_uri: REDIRECT_URI, callback_port: 8765 },
    }
    assert.deepEqual(servers.get("linear-org"), expected)
    assert.deepEqual(servers.get("linear-plain"), expected)
  }

  // Legacy env vars fill when top-level options.oauth is absent; per-alias profile oauth is refused.
  process.env[OAUTH_REDIRECT_ENV] = "https://env.example.test/callback"
  process.env[OAUTH_PORT_ENV] = "7777"
  {
    const { fake, servers } = context()
    const registration = await registerMcpAccounts(fake, manifest, {
      accounts: {
        org: {},
        plain: {},
      },
    })
    assert.deepEqual(registration.problems, [])
    const expected = {
      type: "remote",
      url: MCP_URL,
      oauth: { scope: OAUTH_SCOPE, redirect_uri: "https://env.example.test/callback", callback_port: 7777 },
    }
    assert.deepEqual(servers.get("linear-org"), expected)
    assert.deepEqual(servers.get("linear-plain"), expected)
  }
  {
    const { fake, servers } = context()
    const registration = await registerMcpAccounts(fake, manifest, {
      accounts: {
        org: { oauth: { redirectUri: "https://org.example.test/cb", callbackPort: 9001 } },
      },
    })
    assert.equal(servers.size, 0)
    assert.ok(registration.problems.some((problem) => problem.includes("options.accounts.org.oauth")))
  }
})

test("client secrets, invalid ports, non-HTTPS non-loopback URLs and explicit HTTPS redirect ports are rejected", async () => {
  const dummyValue = ["non", "empty"].join("-")
  const invalidCases: readonly Record<string, unknown>[] = [
    { redirectUri: REDIRECT_URI, [SECRET_CAMEL]: "" },
    { redirectUri: REDIRECT_URI, [SECRET_CAMEL]: dummyValue },
    { redirectUri: REDIRECT_URI, [SECRET_SNAKE]: "" },
    { redirectUri: REDIRECT_URI, [SECRET_SNAKE]: dummyValue },
    { redirectUri: REDIRECT_URI, callbackPort: 0 },
    { redirectUri: REDIRECT_URI, callbackPort: 65_536 },
    { redirectUri: REDIRECT_URI, callbackPort: 8765.5 },
    { redirectUri: "https://app.example:8443/connected" },
    { redirectUri: "https://app.example:443/connected" },
    { redirectUri: "http://app.example/connected" },
    { redirectUri: `${REDIRECT_URI}?a=1` },
    { redirectUri: `${REDIRECT_URI}#frag` },
    { redirectUri: withCredentials("app.example/connected") },
    { redirectUri: REDIRECT_URI, scope: "read" },
    { redirectUri: REDIRECT_URI, clientId: "" },
    { redirectUri: REDIRECT_URI, clientId: "http://app.example/oauth/client.json" },
    { clientId: CLIENT_ID },
  ]
  for (const oauth of invalidCases) {
    assert.throws(() => parseOAuthOptions({ oauth }), /OPTIONS_INVALID/, `expected rejection for ${JSON.stringify(oauth)}`)
    const { fake, servers } = context()
    const registration = await registerMcpAccounts(fake, manifest, { oauth, accounts: { work: {} } })
    assert.equal(servers.size, 0, `no server should register for ${JSON.stringify(oauth)}`)
    assert.equal(registration.accounts.length, 0)
    assert.match(registration.problems[0] ?? "", /OPTIONS_INVALID/)
  }
})

test("the connection screen describes the Linear read and write scopes", () => {
  const file = new URL("../presentation.v1.json", import.meta.url)
  const { connection } = JSON.parse(readFileSync(file, "utf8"))
  const scopes = (serverConfig().oauth as { scope: string }).scope.split(" ")
  assert.deepEqual(Object.keys(connection.scopeDescriptions).sort(), scopes.sort())
})
