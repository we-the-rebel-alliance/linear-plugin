/**
 * OAuth configuration for Linear's MCP servers (dynamic client registration only).
 *
 * Linear registers OAuth clients dynamically (DCR), and OpenCode 2.6.7 always treats a configured `client_id` as a
 * static client. Therefore `options.oauth.clientId` is accepted for host compatibility and ignored: only `redirectUri`
 * is passed to `plugin-contract`'s `oauthClientOptions` and `openCodeOAuthConfig`.
 *
 * Existing Linear installs using `oauth.callbackPort`, per-alias `accounts.<alias>.oauth` or the
 * `LINEAR_OAUTH_REDIRECT_URI` / `LINEAR_OAUTH_CALLBACK_PORT` environment pair continue to load cleanly.
 * `callbackPort` is never sent to `plugin-contract`'s `oauthClientOptions` or `openCodeOAuthConfig`, and
 * `client_secret` is always rejected and omitted.
 */
import { oauthClientOptions, openCodeOAuthConfig, type OAuthClientConfig } from "@we-the-rebel-alliance/plugin-contract/accounts"

/** The scopes a Linear sign-in asks for: Linear's own read and write pair, which the MCP server advertises. */
export const OAUTH_SCOPE = "read write"

/** Legacy environment variables kept for backwards compatibility with existing installs. */
export const OAUTH_REDIRECT_ENV = "LINEAR_OAUTH_REDIRECT_URI"
export const OAUTH_PORT_ENV = "LINEAR_OAUTH_CALLBACK_PORT"

/** Hosts that may be reached over plain http for legacy loopback redirects. */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"])

/** Allowed keys inside a Linear `oauth` block. */
const OAUTH_KEYS: readonly string[] = ["clientId", "redirectUri", "callbackPort"]

/** Secret keys that are always refused. */
const FORBIDDEN_SECRET_KEYS: ReadonlySet<string> = new Set(["clientSecret", "client_secret"])

/** Resolved OAuth settings for one Linear MCP server alias. */
export interface LinearOAuthSettings {
  readonly redirectUri?: string | undefined
  readonly callbackPort?: number | undefined
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const isPort = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 65_535

const absent = (value: unknown): boolean => value === undefined || value === null || value === ""

function invalid(where: string, message: string, next: string): Error {
  return new Error(`OPTIONS_INVALID: ${where} ${message}. Next step: ${next}`)
}

/** Validate a legacy loopback HTTP redirect URI; returns a problem string or undefined. */
export function redirectProblem(value: string): string | undefined {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return "must be an absolute URL"
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "must use https: or http:"
  if (url.protocol === "http:" && !LOOPBACK_HOSTS.has(url.hostname)) return "must use https: unless it points at localhost, 127.0.0.1 or [::1]"
  if (url.username !== "" || url.password !== "") return "must not carry a user name or password"
  if (value.includes("?") || value.includes("#")) return "must not carry a query or a fragment"
  return undefined
}

function isLegacyLoopbackHttp(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname)
  } catch {
    return false
  }
}

/**
 * Validate `redirectUri` strictly via `plugin-contract`'s `oauthClientOptions` (passing only `{ redirectUri }`, never
 * `clientId` and never `callbackPort`), while preserving legacy loopback `http://localhost|127.0.0.1|[::1]` URLs.
 */
function validateRedirectUri(uri: string, where: string): void {
  if (isLegacyLoopbackHttp(uri)) {
    const problem = redirectProblem(uri)
    if (problem !== undefined) throw invalid(`${where}.redirectUri`, problem, `Set a valid redirectUri in ${where}.`)
    return
  }
  const checked = oauthClientOptions({ oauth: { redirectUri: uri } })
  if (!checked.ok) {
    throw new Error(`OPTIONS_INVALID: ${where}: ${checked.problems.join("; ")}. Next step: fix ${where}.`)
  }
}

function parseBlock(block: unknown, where: string): LinearOAuthSettings | undefined {
  if (block === undefined) return undefined
  if (!isRecord(block)) {
    throw invalid(where, "must be an object", `Set ${where} to an object with redirectUri and/or callbackPort, or remove it.`)
  }
  for (const key of Object.keys(block)) {
    if (FORBIDDEN_SECRET_KEYS.has(key)) {
      throw invalid(`${where}.${key}`, "is not supported; client_secret must be omitted", `Remove ${key} from ${where}.`)
    }
    if (!OAUTH_KEYS.includes(key)) {
      throw invalid(`${where}.${key}`, "is not an oauth option", `Remove it: ${where} accepts redirectUri, callbackPort and optional clientId.`)
    }
  }
  const rawUri = block["redirectUri"]
  const rawPort = block["callbackPort"]
  const rawClientId = block["clientId"]
  // Reject non-string clientId if present; valid clientId values are accepted for host compatibility and ignored (DCR).
  if (rawClientId !== undefined && typeof rawClientId !== "string") {
    throw invalid(`${where}.clientId`, "must be a string when present", `Fix or remove ${where}.clientId.`)
  }
  if (absent(rawUri) && absent(rawPort)) return undefined

  let redirectUri: string | undefined
  if (rawUri !== undefined) {
    if (typeof rawUri !== "string") {
      throw invalid(`${where}.redirectUri`, "must be an absolute URL string", `Fix or remove ${where}.redirectUri.`)
    }
    const trimmed = rawUri.trim()
    if (trimmed === "") {
      throw invalid(`${where}.redirectUri`, "is empty, so it names no address", `Fix or remove ${where}.redirectUri.`)
    }
    validateRedirectUri(trimmed, where)
    redirectUri = trimmed
  }

  let callbackPort: number | undefined
  if (rawPort !== undefined) {
    if (!isPort(rawPort)) {
      throw invalid(`${where}.callbackPort`, "must be a whole number from 1 to 65535", `Set ${where}.callbackPort to an integer from 1 to 65535.`)
    }
    callbackPort = rawPort
  }

  return {
    ...(redirectUri === undefined ? {} : { redirectUri }),
    ...(callbackPort === undefined ? {} : { callbackPort }),
  }
}

function settingsFromEnv(env: Readonly<Record<string, string | undefined>>): LinearOAuthSettings | undefined {
  const uri = env[OAUTH_REDIRECT_ENV]?.trim() ?? ""
  const portText = env[OAUTH_PORT_ENV]?.trim() ?? ""
  if (uri === "" && portText === "") return undefined
  let redirectUri: string | undefined
  if (uri !== "") {
    validateRedirectUri(uri, OAUTH_REDIRECT_ENV)
    redirectUri = uri
  }
  let callbackPort: number | undefined
  if (portText !== "") {
    const port = /^\d{1,5}$/u.test(portText) ? Number(portText) : undefined
    if (port === undefined || !isPort(port)) {
      throw invalid(`the ${OAUTH_PORT_ENV} value`, "must be a whole number from 1 to 65535", `Set ${OAUTH_PORT_ENV} to an integer from 1 to 65535, or unset it.`)
    }
    callbackPort = port
  }
  return {
    ...(redirectUri === undefined ? {} : { redirectUri }),
    ...(callbackPort === undefined ? {} : { callbackPort }),
  }
}

function profileOf(options: Readonly<Record<string, unknown>> | undefined, alias: string | undefined): Readonly<Record<string, unknown>> | undefined {
  if (options === undefined || alias === undefined) return undefined
  const accounts = options["accounts"]
  if (!isRecord(accounts)) return undefined
  const profile = accounts[alias]
  return isRecord(profile) ? profile : undefined
}

/**
 * Resolve validated OAuth settings for one alias in precedence order:
 * `accounts.<alias>.oauth`, top-level `options.oauth`, then legacy `LINEAR_OAUTH_REDIRECT_URI` /
 * `LINEAR_OAUTH_CALLBACK_PORT` environment variables. Always ignores `clientId` (DCR-only) and refuses `client_secret`.
 */
export function parseOAuthOptions(
  options: Readonly<Record<string, unknown>> | undefined,
  alias?: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): LinearOAuthSettings | undefined {
  const profile = profileOf(options, alias)
  const fromAlias = profile === undefined ? undefined : parseBlock(profile["oauth"], `accounts.${alias}.oauth`)
  if (fromAlias !== undefined) return fromAlias
  const fromTop = options === undefined ? undefined : parseBlock(options["oauth"], "oauth")
  if (fromTop !== undefined) return fromTop
  return settingsFromEnv(env)
}

/**
 * Build the `oauth` object for OpenCode's MCP server configuration.
 *
 * Always includes `scope: "read write"`. Passes **only** `{ redirectUri }` to `plugin-contract`'s
 * `openCodeOAuthConfig` (never `clientId` and never `callbackPort`), and omits `client_secret` and `client_id`.
 * Legacy `callback_port` is attached separately when configured.
 */
export function oauthConfigFor(oauth?: LinearOAuthSettings): { readonly scope: string; readonly callback_port?: number } & Partial<OAuthClientConfig> {
  if (oauth === undefined) return { scope: OAUTH_SCOPE }
  const contractConfig: Partial<OAuthClientConfig> =
    oauth.redirectUri === undefined
      ? {}
      : isLegacyLoopbackHttp(oauth.redirectUri)
        ? { redirect_uri: oauth.redirectUri }
        : openCodeOAuthConfig({ redirectUri: oauth.redirectUri })
  return {
    scope: OAUTH_SCOPE,
    ...contractConfig,
    ...(oauth.callbackPort === undefined ? {} : { callback_port: oauth.callbackPort }),
  }
}
