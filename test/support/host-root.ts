/**
 * The environment a real-host test needs before `@opencode/sdk` loads: every host directory in one fresh temp root,
 * so a host test never reads or writes the machine's own HOME, config, state or database.
 *
 * `test/host/mcp.test.ts` records why the order matters: the SDK reads these variables as it loads, so a test calls
 * `hostRoot` at its module's top level, above the dynamic `import("@opencode/sdk")` inside the test.
 */
import { mkdirSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** One host test's root: the directories it may use, and the environment that points the host at them. */
export interface HostRoot {
  readonly root: string
  readonly home: string
  readonly config: string
  /** Create one more directory below the root, as a test's project or work folder. */
  directory(name: string): string
}

/**
 * Make a fresh temp root named for the test, create `directories` below it, and point HOME, the XDG folders, TMPDIR and
 * the OpenCode test home at it. Returns the root, so a test names only the folders it needs.
 */
export function hostRoot(prefix: string, directories: readonly string[] = []): HostRoot {
  const root = mkdtempSync(join(tmpdir(), `${prefix}-`))
  const home = join(root, "home")
  const config = join(root, "config")
  for (const directory of [home, config, ...directories.map((name) => join(root, name))]) mkdirSync(directory, { recursive: true })
  mkdirSync(join(root, "tmp"), { recursive: true })
  Object.assign(process.env, {
    HOME: home,
    OPENCODE_TEST_HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_DATA_HOME: join(home, ".local", "share"),
    XDG_CACHE_HOME: join(home, ".cache"),
    XDG_STATE_HOME: join(home, ".local", "state"),
    TMPDIR: join(root, "tmp"),
  })
  return {
    root,
    home,
    config,
    directory: (name: string) => {
      const path = join(root, name)
      mkdirSync(path, { recursive: true })
      return path
    },
  }
}
