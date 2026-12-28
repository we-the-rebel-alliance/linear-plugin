/**
 * Persistent per-alias owner cache for `status`: stores only `{ id, label }` under `$XDG_STATE_HOME/linear/owners/`
 * with mode `0600` using atomic temp-file renames. It holds no credentials and never calls Linear.
 */
import { createHash, randomUUID } from "node:crypto"
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join } from "node:path"
import { secretKinds } from "@we-the-rebel-alliance/plugin-contract/events"

/** The minimal owner identity persisted per account alias for `status`. */
export interface CachedOwner {
  readonly id: string
  readonly label: string
}

/** Options for locating the persisted owner directory. */
export interface OwnerStoreOptions {
  /** Override the plugin state directory (defaults to `$XDG_STATE_HOME/linear`). */
  readonly stateDir?: string | undefined
}

/** Operations over the per-alias persisted owner cache. */
export interface OwnerStore {
  get(alias: string): CachedOwner | undefined
  set(alias: string, owner: CachedOwner): void
  delete(alias: string): void
}

const OWNER_PREFIX = "linear:"
const MAX_ID_LENGTH = 320
const MAX_LABEL_LENGTH = 200
const MAX_FILE_BYTES = 4096
const LINEAR_SECRET = /lin_(?:api|oauth)_[A-Za-z0-9_-]+/i

function hasControlChars(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f)) return true
  }
  return false
}

function isSafeOwnerText(value: string): boolean {
  return !hasControlChars(value) && !LINEAR_SECRET.test(value) && secretKinds(value).length === 0
}

function normaliseOwner(value: unknown): CachedOwner | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  const data = value as Record<string, unknown>
  const id = data["id"]
  const label = data["label"]
  if (typeof id !== "string" || typeof label !== "string") return undefined
  if (!id.startsWith(OWNER_PREFIX) || id.length <= OWNER_PREFIX.length || id.length > MAX_ID_LENGTH || /\s/.test(id)) return undefined
  if (label.trim() === "" || label.length > MAX_LABEL_LENGTH) return undefined
  if (!isSafeOwnerText(id) || !isSafeOwnerText(label)) return undefined
  return { id, label }
}

function isRealDirectory(path: string): boolean {
  try {
    return lstatSync(path).isDirectory()
  } catch {
    return false
  }
}

function isAbsentOrRealDirectory(path: string): boolean {
  try {
    return lstatSync(path).isDirectory()
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
  }
}

/** Resolve the Linear plugin's state directory from an explicit absolute override, absolute `XDG_STATE_HOME`, or `~/.local/state/linear`. */
export function ownerStateDir(stateDir?: string): string {
  if (stateDir !== undefined && isAbsolute(stateDir)) return stateDir
  const xdg = process.env["XDG_STATE_HOME"]
  if (xdg !== undefined && isAbsolute(xdg)) return join(xdg, "linear")
  return join(homedir(), ".local", "state", "linear")
}

/** Map an alias to a collision-resistant filename that cannot traverse outside the owners directory. */
function aliasHash(alias: string): string | undefined {
  if (alias.trim() === "" || alias !== alias.trim()) return undefined
  return createHash("sha256").update(alias, "utf8").digest("hex")
}

/** Create a disk-backed per-alias owner cache. Every read checks disk so separate instances observe updates immediately. */
export function createOwnerStore(options: OwnerStoreOptions = {}): OwnerStore {
  const fixedStateDir = options.stateDir !== undefined && isAbsolute(options.stateDir) ? options.stateDir : undefined
  const baseDir = (): string => ownerStateDir(fixedStateDir)
  const fileFor = (alias: string): { readonly base: string; readonly dir: string; readonly hash: string; readonly path: string } | undefined => {
    const hash = aliasHash(alias)
    if (hash === undefined) return undefined
    const base = baseDir()
    const dir = join(base, "owners")
    return { base, dir, hash, path: join(dir, `${hash}.json`) }
  }

  const get = (alias: string): CachedOwner | undefined => {
    const entry = fileFor(alias)
    if (entry === undefined || !isRealDirectory(entry.base) || !isRealDirectory(entry.dir)) return undefined
    let fd: number | undefined
    try {
      fd = openSync(entry.path, constants.O_RDONLY | constants.O_NOFOLLOW)
      const stat = fstatSync(fd)
      if (!stat.isFile() || stat.size === 0 || stat.size > MAX_FILE_BYTES) return undefined
      const raw = readFileSync(fd, "utf8")
      return normaliseOwner(JSON.parse(raw) as unknown)
    } catch {
      return undefined
    } finally {
      if (fd !== undefined) {
        try {
          closeSync(fd)
        } catch {
          // Ignore close errors after reading.
        }
      }
    }
  }

  const set = (alias: string, owner: CachedOwner): void => {
    const clean = normaliseOwner(owner)
    if (clean === undefined) return
    const entry = fileFor(alias)
    if (entry === undefined) return
    if (!isAbsentOrRealDirectory(entry.base) || !isAbsentOrRealDirectory(entry.dir)) return
    const existing = get(alias)
    if (existing !== undefined && existing.id === clean.id && existing.label === clean.label) return
    const tmp = join(entry.dir, `.${entry.hash}.${process.pid}.${randomUUID()}.tmp`)
    try {
      mkdirSync(entry.dir, { recursive: true, mode: 0o700 })
      if (!isRealDirectory(entry.base) || !isRealDirectory(entry.dir)) return
      writeFileSync(tmp, `${JSON.stringify(clean)}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" })
      renameSync(tmp, entry.path)
    } catch {
      try {
        unlinkSync(tmp)
      } catch {
        // Ignore cleanup errors for a temporary file that may not exist.
      }
    }
  }

  const remove = (alias: string): void => {
    const entry = fileFor(alias)
    if (entry === undefined || !isRealDirectory(entry.base) || !isRealDirectory(entry.dir)) return
    try {
      unlinkSync(entry.path)
    } catch {
      // Ignore missing files or unwritable state directories.
    }
  }

  return { get, set, delete: remove }
}
