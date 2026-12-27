# Errors

Every failure reads `CODE: What happened. Next step: What to do.` The code is stable, so a script can branch on it; the
next step says what a person can do now.

The full table of codes is generated from the contract into the
[README](https://github.com/we-the-rebel-alliance/linear-plugin#errors), one line for each.

## The common ones

- **`NEEDS_SIGN_IN`**: the alias's MCP server has no sign-in. Run `/connect` and choose that server (`linear`,
  `linear-work`, ...), or run `opencode mcp auth linear-work`, then call again.
- **`ACCOUNT_REQUIRED`**: more than one alias is configured and the call named none. Pass `account`; the refusal's next
  step lists the aliases. `ACCOUNT_UNKNOWN` means the alias is not one `options.accounts` declares.
- **`ACCOUNT_MISMATCH`**: the item belongs to another account. Read it with the account that owns it.
- **`CURSOR_INVALID`**: a cursor belongs to the plugin, source and account that issued it. Pass it with the same
  `account`, or start again without it. A source with no declared scope keys refuses a scope it does not have, and a
  snapshot refuses an undeclared param.
- **`PLAN_USED`**: the plan is in flight or its write started and did not complete; an uncertain outcome stays reported
  and the same plan is not dispatched again.
- **`CURSOR_EXPIRED`**: Linear no longer keeps the history the cursor names. Read again without the cursor and accept
  the window that is gone.
- **`RATE_LIMITED`**: Linear asked the plugin to slow down. Wait, then retry; do not retry in a tight loop.
- **`HOST_UNTESTED`**: contract error code for an untested host. This plugin does not refuse other OpenCode versions: it
  starts and `status` reports them as untested. Only a missing required host function refuses, with `UNAVAILABLE` naming
  it; `allowUntestedHost` has no effect.
- **`UNAVAILABLE`**: Linear could not be reached, or its answer was not the shape the plugin expects. Try again, then
  check the plugin's status.
- **`SCHEMA_VIOLATION` from setup**: a bundled `skills/<id>/SKILL.md` has invalid YAML, a missing name or description,
  or an empty body. The error names the file and the next step; fix the skill file, then reload the plugin.
- **An alias that stays in error**: its MCP server is missing, disabled or failed. Check `options.accounts`, then reload
  the plugin; `status` (`tools.linear.status` in Code Mode) names the state and the next step.

## The skill loader

The plugin uses the contract's `SCHEMA_VIOLATION` code for a bundled `skills/<id>/SKILL.md` whose frontmatter is not
valid YAML, or has no name or description, or an empty body. Setup fails with the file's path and a next step. The
frontmatter is parsed as YAML, so `>` and `|` block-scalar descriptions register their text, not the marker.

## Next

- [Capabilities](../capabilities.md): the methods and the tools that can refuse.
- [Security](../security.md): the data that never appears in an error or in status.
