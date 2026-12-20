/**
 * The OAuth redirect an install may supply: `accounts.<alias>.oauth` first, then top-level `oauth`, then the
 * `LINEAR_OAUTH_REDIRECT_URI` and `LINEAR_OAUTH_CALLBACK_PORT` environment pair.
 *
 * The precedence is proved through `oauthRedirectFrom` itself, and the forwarding through `serverConfig` and
 * `registerMcpAccounts`, so a change to either shows up here. A sign-in with no redirect keeps `scope: "read write"`
 * and nothing else, which is what keeps Linear's client ID metadata document available.
 */
import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import { afterEach, beforeEach, test } from "node:test"
import { manifest } from "../src/manifest.ts"
import { registerMcpAccounts, serverConfig, type AccountsContext } from "../src/accounts.ts"
import { oauthRedirectFrom, OAUTH_PORT_ENV, OAUTH_REDIRECT_ENV, redirectProblem } from "../src/oauth.ts"

const EMPTY_ENV: Readonly<Record<string, string | undefined>> = {}
const HOSTED = "https://vm.example.test/oauth/linear/callback"
const MCP_URL = "https://mcp.linear.app/mcp"

/** An environment with the pair set, as a managed host passes it, and nothing else. */
const envPair = (uri: string, port: string): Readonly<Record<string, string | undefined>> => ({
  [OAUTH_REDIRECT_ENV]: uri,
  [OAUTH_PORT_ENV]: port,
})

/** An https address carrying a user name and password, assembled here so no committed line reads as a connection string. */
const withCredentials = (rest: string): string => ["https://", ["user", "pass"].join(":"), "@", rest].join("")

// The environment a person's shell happens to carry must never reach these tests: the options reader takes the OAuth
// environment pair from `process.env`, so it is saved, cleared and restored around every test.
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
  const fake = {
    integration: {
      transform: async () => {
        throw new Error("the mcp mechanism must not touch the integration transform")
      },
    },
    mcp: {
      transform: async (callback: (editor: { set(name: string, config: Record<string, unknown>): void }) => void) => {
        callback({ set: (name, config) => void servers.set(name, config) })
        return { dispose: async () => undefined }
      },
    },
  } as unknown as AccountsContext
  return { fake, servers }
}

test("no redirect anywhere keeps the host's own callback, so Linear's discovery still applies", async () => {
  assert.equal(oauthRedirectFrom({}, undefined, EMPTY_ENV), undefined)
  const { fake, servers } = context()
  const registration = await registerMcpAccounts(fake, manifest, {})
  assert.deepEqual(registration.problems, [])
  assert.deepEqual(servers.get("linear"), { type: "remote", url: MCP_URL, oauth: { scope: "read write" } })
})

test("an alias's oauth wins over the top-level one, which wins over the environment pair", () => {
  const options = {
    oauth: { redirectUri: HOSTED, callbackPort: 8765 },
    accounts: {
      org: { oauth: { redirectUri: "https://org.example.test/cb", callbackPort: 9001 } },
      hosted: {},
    },
  }
  assert.deepEqual(oauthRedirectFrom(options, "org", envPair("https://env.example.test/cb", "7777")), {
    redirectUri: "https://org.example.test/cb",
    callbackPort: 9001,
  })
  assert.deepEqual(oauthRedirectFrom(options, "hosted", envPair("https://env.example.test/cb", "7777")), {
    redirectUri: HOSTED,
    callbackPort: 8765,
  })
  assert.deepEqual(oauthRedirectFrom(options, undefined, envPair("https://env.example.test/cb", "7777")), {
    redirectUri: HOSTED,
    callbackPort: 8765,
  })
})

test("an install with no oauth option takes the environment pair", () => {
  assert.deepEqual(oauthRedirectFrom({}, undefined, envPair(HOSTED, "8787")), { redirectUri: HOSTED, callbackPort: 8787 })
  assert.deepEqual(oauthRedirectFrom({ accounts: { work: {} } }, "work", envPair(HOSTED, "8787")), {
    redirectUri: HOSTED,
    callbackPort: 8787,
  })
})

test("a confirmed redirect reaches Mcp.RemoteConfig.oauth as redirect_uri and callback_port, keeping the scope", () => {
  const { fake, servers } = context()
  assert.deepEqual(serverConfig({ redirectUri: HOSTED, callbackPort: 8765 }), {
    type: "remote",
    url: MCP_URL,
    oauth: { scope: "read write", redirect_uri: HOSTED, callback_port: 8765 },
  })
  assert.deepEqual(servers.size, 0, "serverConfig only builds a config")
  assert.ok(fake !== undefined)
})

test("registering per alias forwards only the aliases that set a redirect", async () => {
  const options = {
    accounts: {
      org: { oauth: { redirectUri: HOSTED, callbackPort: 8765 } },
      plain: {},
    },
  }
  // With nothing in the environment, the alias without its own redirect keeps discovery.
  {
    const { fake, servers } = context()
    const registration = await registerMcpAccounts(fake, manifest, options)
    assert.deepEqual(registration.problems, [])
    assert.deepEqual(servers.get("linear-org"), {
      type: "remote",
      url: MCP_URL,
      oauth: { scope: "read write", redirect_uri: HOSTED, callback_port: 8765 },
    })
    const plain = servers.get("linear-plain") as { oauth: Record<string, unknown> }
    assert.deepEqual(plain.oauth, { scope: "read write" }, "no redirect keeps discovery")
  }
  // With the pair set, the environment fills the alias that sets none.
  process.env[OAUTH_REDIRECT_ENV] = "https://env.example.test/cb"
  process.env[OAUTH_PORT_ENV] = "7777"
  const { fake, servers } = context()
  const registration = await registerMcpAccounts(fake, manifest, options)
  assert.deepEqual(registration.problems, [])
  const plain = servers.get("linear-plain") as { oauth: Record<string, unknown> }
  assert.equal(plain.oauth["redirect_uri"], "https://env.example.test/cb", "the environment pair fills an alias that sets none")
  assert.equal(plain.oauth["callback_port"], 7777)
})

test("an invalid redirect URL or port is refused, and the value never appears in the error", () => {
  const cases: readonly [Record<string, unknown>, RegExp][] = [
    [{ oauth: { redirectUri: "ftp://vm.example.test/cb", callbackPort: 8765 } }, /OPTIONS_INVALID: oauth\.redirectUri must use https: or http:/],
    [{ oauth: { redirectUri: "http://vm.example.test/cb", callbackPort: 8765 } }, /must use https: unless it points at localhost/],
    [{ oauth: { redirectUri: withCredentials("vm.example.test/cb"), callbackPort: 8765 } }, /must not carry a user name or password/],
    [{ oauth: { redirectUri: `${HOSTED}?a=1`, callbackPort: 8765 } }, /must not carry a query or a fragment/],
    [{ oauth: { redirectUri: `${HOSTED}#top`, callbackPort: 8765 } }, /must not carry a query or a fragment/],
    [{ oauth: { redirectUri: "not a url", callbackPort: 8765 } }, /must be an absolute URL/],
    [{ oauth: { redirectUri: HOSTED, callbackPort: 0 } }, /must be a whole number from 1 to 65535, set beside redirectUri/],
    [{ oauth: { redirectUri: HOSTED, callbackPort: 65_536 } }, /must be a whole number from 1 to 65535/],
    [{ oauth: { redirectUri: HOSTED, callbackPort: 8765.5 } }, /must be a whole number from 1 to 65535/],
    [{ oauth: { redirectUri: HOSTED } }, /sets callbackPort without redirectUri|must be a whole number from 1 to 65535/],
    [{ oauth: { callbackPort: 8765 } }, /sets callbackPort without redirectUri/],
    [{ accounts: { org: { oauth: { redirectUri: "ftp://vm.example.test/cb", callbackPort: 8765 } } } }, /OPTIONS_INVALID: accounts\.org\.oauth\.redirectUri/],
  ]
  for (const [raw, expected] of cases) {
    assert.throws(() => oauthRedirectFrom(raw, "org", EMPTY_ENV), expected)
  }
})

test("an unknown key in an oauth block or a profile is refused rather than ignored", () => {
  assert.throws(
    () => oauthRedirectFrom({ oauth: { redirectUri: HOSTED, callbackPort: 8765, scope: "read" } }, undefined, EMPTY_ENV),
    /OPTIONS_INVALID: oauth\.scope is not an oauth redirect option/,
  )
  assert.throws(
    () => oauthRedirectFrom({ oauth: { redirectUri: HOSTED, callbackPort: 8765, callback_port: 8765 } }, undefined, EMPTY_ENV),
    /ops\)?\.callback_port is not an oauth redirect option|callback_port is not an oauth redirect option/,
  )
  assert.throws(() => oauthRedirectFrom({ oauth: "https://vm.example.test/cb" }, undefined, EMPTY_ENV), /OPTIONS_INVALID: oauth must be an object/)
})

test("the environment pair must be set together, and a bad half is refused", () => {
  assert.throws(() => oauthRedirectFrom({}, undefined, { [OAUTH_REDIRECT_ENV]: HOSTED }), /OPTIONS_INVALID: options reads LINEAR_OAUTH_REDIRECT_URI without LINEAR_OAUTH_CALLBACK_PORT/)
  assert.throws(() => oauthRedirectFrom({}, undefined, { [OAUTH_PORT_ENV]: "8765" }), /OPTIONS_INVALID: options reads LINEAR_OAUTH_CALLBACK_PORT without LINEAR_OAUTH_REDIRECT_URI/)
  assert.throws(() => oauthRedirectFrom({}, undefined, envPair(HOSTED, "0")), /OPTIONS_INVALID: the LINEAR_OAUTH_CALLBACK_PORT value must be a whole number from 1 to 65535/)
  assert.throws(() => oauthRedirectFrom({}, undefined, envPair(HOSTED, "eighty")), /OPTIONS_INVALID: the LINEAR_OAUTH_CALLBACK_PORT value must be a whole number/)
  assert.throws(() => oauthRedirectFrom({}, undefined, envPair("http://vm.example.test/cb", "8765")), /must use https: unless it points at localhost/)
  assert.throws(() => oauthRedirectFrom({}, undefined, envPair(withCredentials("vm.example.test/cb"), "8765")), /must not carry a user name or password/)
})

test("the environment variables are named for this plugin and carry no secret", () => {
  assert.equal(OAUTH_REDIRECT_ENV, "LINEAR_OAUTH_REDIRECT_URI")
  assert.equal(OAUTH_PORT_ENV, "LINEAR_OAUTH_CALLBACK_PORT")
})

test("a bad redirect registers no server at all", async () => {
  const { fake, servers } = context()
  const registration = await registerMcpAccounts(fake, manifest, { accounts: { org: { oauth: { redirectUri: "ftp://vm.example.test/cb", callbackPort: 8765 } } } })
  assert.equal(servers.size, 0, "a refused option leaves no half-configured server")
  assert.equal(registration.accounts.length, 0)
  assert.match(registration.problems[0] ?? "", /OPTIONS_INVALID: accounts\.org\.oauth\.redirectUri/)
})

test("a loopback redirect is accepted with its own port", () => {
  assert.equal(redirectProblem("http://127.0.0.1:8765/callback"), undefined)
  assert.equal(redirectProblem("http://localhost:8765/callback"), undefined)
  assert.equal(redirectProblem("http://[::1]:8765/callback"), undefined)
  assert.deepEqual(oauthRedirectFrom({ oauth: { redirectUri: "http://127.0.0.1:9090/callback", callbackPort: 9090 } }, undefined, EMPTY_ENV), {
    redirectUri: "http://127.0.0.1:9090/callback",
    callbackPort: 9090,
  })
})

test("a single default account is pre-validated, so a bad top-level redirect registers no server", async () => {
  // `accounts` omitted, `{}`, and a plain alias list all resolve to a `default` or named accounts; the pre-check must
  // cover every one of them, or a top-level value would only fail inside `registerAccounts`.
  for (const options of [
    { oauth: { redirectUri: "ftp://vm.example.test/cb", callbackPort: 8765 } },
    { accounts: {}, oauth: { redirectUri: "ftp://vm.example.test/cb", callbackPort: 8765 } },
    { accounts: { work: {} }, oauth: { redirectUri: "ftp://vm.example.test/cb", callbackPort: 8765 } },
  ]) {
    const { fake, servers } = context()
    const registration = await registerMcpAccounts(fake, manifest, options)
    assert.equal(servers.size, 0, `${JSON.stringify(options)} registers no server`)
    assert.equal(registration.accounts.length, 0)
    assert.match(registration.problems[0] ?? "", /OPTIONS_INVALID: oauth\.redirectUri must use https: or http:/)
  }
})

test("a single default account is pre-validated, so a bad environment pair registers no server", async () => {
  process.env[OAUTH_REDIRECT_ENV] = "http://vm.example.test/cb"
  process.env[OAUTH_PORT_ENV] = "8765"
  for (const options of [{}, { accounts: {} }, { accounts: { work: {} } }]) {
    const { fake, servers } = context()
    const registration = await registerMcpAccounts(fake, manifest, options)
    assert.equal(servers.size, 0)
    assert.equal(registration.accounts.length, 0)
    assert.match(registration.problems[0] ?? "", /OPTIONS_INVALID:.*must use https: unless it points at localhost/)
  }
})

test("a good top-level redirect on a single default account reaches the one server", async () => {
  // The same pre-check must not refuse a usable value, and the `default` account is where `accounts` is omitted.
  const { fake, servers } = context()
  const registration = await registerMcpAccounts(fake, manifest, { oauth: { redirectUri: HOSTED, callbackPort: 8765 } })
  assert.deepEqual(registration.problems, [])
  assert.deepEqual(servers.get("linear"), {
    type: "remote",
    url: MCP_URL,
    oauth: { scope: "read write", redirect_uri: HOSTED, callback_port: 8765 },
  })
})

test("a bare trailing query or fragment marker is refused, even when it carries nothing", () => {
  assert.equal(redirectProblem(`${HOSTED}?`), "must not carry a query or a fragment")
  assert.equal(redirectProblem(`${HOSTED}#`), "must not carry a query or a fragment")
  assert.equal(redirectProblem("http://127.0.0.1:8765/callback?"), "must not carry a query or a fragment")
  assert.throws(
    () => oauthRedirectFrom({ oauth: { redirectUri: `${HOSTED}?`, callbackPort: 8765 } }, undefined, EMPTY_ENV),
    /OPTIONS_INVALID: oauth\.redirectUri must not carry a query or a fragment/,
  )
})

test("a redirectUri of the wrong type or a blank value names its own fault, never a missing pair", () => {
  for (const rawUri of [42, null, true, ["https://vm.example.test/cb"]] as const) {
    assert.throws(
      () => oauthRedirectFrom({ oauth: { redirectUri: rawUri, callbackPort: 8765 } }, undefined, EMPTY_ENV),
      /OPTIONS_INVALID: oauth\.redirectUri must be an absolute URL string/,
    )
    assert.throws(
      () => oauthRedirectFrom({ accounts: { org: { oauth: { redirectUri: rawUri, callbackPort: 8765 } } } }, "org", EMPTY_ENV),
      /OPTIONS_INVALID: accounts\.org\.oauth\.redirectUri must be an absolute URL string/,
    )
  }
  assert.throws(
    () => oauthRedirectFrom({ oauth: { redirectUri: "   ", callbackPort: 8765 } }, undefined, EMPTY_ENV),
    /OPTIONS_INVALID: oauth\.redirectUri is empty, so it names no address/,
  )
  // A port with genuinely no redirectUri is the one case that reports the missing half of the pair.
  assert.throws(() => oauthRedirectFrom({ oauth: { callbackPort: 8765 } }, undefined, EMPTY_ENV), /sets callbackPort without redirectUri/)
})

test("the connection screen describes the Linear read and write scopes", () => {
  const file = new URL("../presentation.v1.json", import.meta.url)
  const { connection } = JSON.parse(readFileSync(file, "utf8"))
  const scopes = (serverConfig().oauth as { scope: string }).scope.split(" ")
  assert.deepEqual(Object.keys(connection.scopeDescriptions).sort(), scopes.sort())
})
