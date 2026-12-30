/**
 * The handler table: one entry per method the manifest declares, by the method's name.
 *
 * A handler says what one method looks like and does the work; `register` adds the account selector, the doors, the
 * permission assertions and the answer checks. The provider is the only layer that talks to Linear.
 */
import type {
  AccountProfile,
  AccountStatus,
  DynamicAccountAddInput,
  DynamicAccountAddOutput,
  DynamicAccountRemoveInput,
  DynamicAccountRemoveOutput,
  DynamicAccountResult,
} from "@we-the-rebel-alliance/plugin-contract/accounts"
import type { Manifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import type { HandlerTable, MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { actionHandlers } from "./actions.ts"
import { accountsListHandler } from "./accounts-list.ts"
import { accountsAddHandler, accountsRemoveHandler } from "./accounts-manage.ts"
import { eventsListHandler } from "./events-list.ts"
import { issuesHandler } from "./issues.ts"
import { notificationsHandler } from "./notifications.ts"
import { probeHandler } from "./probe.ts"
import { cyclesHandler, documentsHandler, initiativesHandler, projectsHandler } from "./projects.ts"
import { planRevokeHandler, revokeHandler } from "./revoke.ts"
import { statusHandler } from "./status.ts"
import { createOwnerStore, type OwnerStore } from "../owners.ts"
import type { Provider } from "../provider/client.ts"

/** One MCP server as OpenCode lists it. Only the fields status reads. */
export interface PluginServer {
  readonly name: string
  readonly status:
    | { readonly status: "connected" }
    | { readonly status: "pending" }
    | { readonly status: "disabled" }
    | { readonly status: "failed"; readonly error?: string }
    | { readonly status: "needs_auth"; readonly error?: string }
}

/** The plugin state the handlers may read, built once in `setup`. */
export interface HandlerRuntime {
  /** The validated manifest. */
  readonly manifest: Manifest
  /** The plugin's id, as the manifest names it. */
  readonly plugin: string
  /** The package version, which `status` reports. */
  readonly version: string
  /** The OpenCode release the plugin runs on. */
  readonly hostVersion: string
  /** The accounts the options declare, in their order. */
  readonly accounts: readonly AccountProfile[]
  /** The alias's MCP server name, `<plugin>` or `<plugin>-<alias>`. */
  accountName(alias: string): string
  readonly provider: Provider
  /** The clock a page's `asOf` is stamped with; tests pass a fixed one. */
  readonly clock: () => number
  /** OpenCode's MCP servers as they are when status asks. */
  readonly servers: () => Promise<readonly PluginServer[]>
  /** Why the plugin is not ready before any account is asked, one line each. */
  problems(): readonly string[]
  /** Called whenever `status` computes fresh account states, so quiet skills track connection changes. */
  readonly onStatuses?: ((statuses: readonly AccountStatus[]) => void | Promise<void>) | undefined
  /** Add a dynamic account alias at runtime via `createDynamicAccountsManager`. */
  readonly addAccount?: ((input: DynamicAccountAddInput) => Promise<DynamicAccountResult<DynamicAccountAddOutput>>) | undefined
  /** Remove one dynamic account alias at runtime via `createDynamicAccountsManager`. */
  readonly removeAccount?: ((input: DynamicAccountRemoveInput) => Promise<DynamicAccountResult<DynamicAccountRemoveOutput>>) | undefined
  /** Called after a dynamic account is added or removed so quiet skills refresh immediately. */
  readonly onAccountsChanged?: (() => Promise<void>) | undefined
  /** Revoke one alias's MCP sign-in state without affecting other aliases; true only when a connection was cleared. */
  readonly revokeAccount?: ((alias: string, signal: AbortSignal) => Promise<boolean>) | undefined
  /** Ask the person before saving a workspace-visible document when the host has not already asked. */
  readonly confirmWorkspaceDocument?: ((call: MethodCall, details: { readonly account: string; readonly title: string }) => Promise<void>) | undefined
  /** Persistent per-alias owner cache read by `status` and updated on identity reads. */
  readonly owners?: OwnerStore | undefined
  /** Override the directory holding persisted owner files (defaults to `$XDG_STATE_HOME/linear`). */
  readonly stateDir?: string | undefined
}

/** Every method's handler. */
export function handlersFor(runtime: HandlerRuntime): HandlerTable {
  const owners = runtime.owners ?? createOwnerStore({ stateDir: runtime.stateDir })
  return {
    status: statusHandler(runtime, owners),
    accounts_list: accountsListHandler(runtime, owners),
    accounts_add: accountsAddHandler(runtime),
    accounts_remove: accountsRemoveHandler(runtime, owners),
    probe: probeHandler(runtime, owners),
    events_list: eventsListHandler(runtime, owners),
    issues: issuesHandler(runtime),
    notifications_read: notificationsHandler(runtime),
    projects_read: projectsHandler(runtime),
    cycles_read: cyclesHandler(runtime),
    documents_read: documentsHandler(runtime),
    initiatives_read: initiativesHandler(runtime),
    plan_revoke: planRevokeHandler(),
    revoke: revokeHandler(runtime, owners),
    ...actionHandlers(runtime),
  }
}
