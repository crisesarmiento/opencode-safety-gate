# OpenCode V2 API notes

Facts used by [SPEC.md](SPEC.md). Collected 2026-11-28 against the official
docs and `anomalyco/opencode` tag **v2.4.2** (`fc31a48`). A later `dev`
commit (`3436a8e`) was also read where noted; no difference was found in the
paths cited below. OpenCode was not executed: every row is from documentation
or from reading source.

Status values:

- **verified-from-code** — read in the file at v2.4.2 (or in the official
  docs, when the row says so).
- **inferred** — follows from the code or docs but was not exercised.
- **unverified** — not confirmed; listed at the end as a spike.

## Sources

Official documentation (https://opencode.ai):

- https://opencode.ai/docs/build/plugins
- https://opencode.ai/docs/plugins
- https://opencode.ai/docs/build/plugins/server
- https://opencode.ai/docs/build/plugins/migrate-v1
- https://opencode.ai/docs/permissions

Code and types:

- `anomalyco/opencode` tag v2.4.2 (`fc31a48`)
- `@opencode/plugin@2.4.2`

## Loader and package shape

| Fact | Source | Status |
| --- | --- | --- |
| `Host.resolve` tries `<name>/server` and then `.` (`entry(["server", ""])`). | `packages/plugin/src/host.ts` | verified-from-code |
| When `exports` is present, Node ignores `main`. Export both `"."` and `"./server"`. | Node `exports` rules; docs at `/docs/build/plugins` | verified-from-code (docs + resolve behavior) |
| Without `exports`, a package or local directory uses `server` or `index` at its root, with `.ts`, `.tsx` or `.js`. | `packages/plugin/src/host.ts`; `/docs/plugins` | verified-from-code |
| A configured local path must be a directory. A path to a single file is skipped. | `/docs/plugins` | verified-from-code (docs) |
| Load order: built-ins (pre), package plugins, built-ins (post). Config arrays apply from lowest to highest precedence: global config, `./opencode.jsonc`, `./.opencode/opencode.jsonc`. | `/docs/plugins` | verified-from-code (docs) |
| A local directory under `.opencode/plugins/` is discovered automatically. Watched paths reload; an unwatched dependency needs `opencode service restart`. | `/docs/plugins` | verified-from-code (docs) |
| OpenCode's installer uses Arborist with `ignoreScripts: true`, so a `prepare` script does not run and `dist/` will be missing from a Git checkout that builds on install. | `packages/util/src/npm.ts` | verified-from-code |
| `plugin add` writes the package into the global OpenCode config. Options in the object form are edited by hand. | `/docs/plugins` | verified-from-code (docs) |
| Only an exact npm version or a full Git commit hash is pinned. A range (`@^x.y.z`) and a Git `#semver:` range auto-update on startup and every 24 hours. A Git tag is not a pin: `plugin update` moves it. | `/docs/plugins` | verified-from-code (docs) |
| If a newly auto-updated version fails to load, the previous one keeps running. | `/docs/plugins` | verified-from-code (docs) |

## Plugin id, setup and hooks

| Fact | Source | Status |
| --- | --- | --- |
| The server part's `Plugin.define({ id, setup })` supplies the plugin id. A duplicate id fails the second plugin with `failed: Duplicate plugin ID: …`, silently (the first one in boot order wins). The id is the storage key and the `-<id>` / `.*` disable switch. | `packages/core/src/plugin/supervisor.ts`; `/docs/plugins` | verified-from-code |
| If `setup` throws, the plugin is `failed` and its hooks do not run. | `packages/core/test/plugin-failure.test.ts` | verified-from-code |
| `Plugin.define` is the identity function, so contract tests can call `setup()` with a fake `ctx` and synthetic `PermissionEvaluation` events, without running OpenCode. | `@opencode/plugin` types and the define helper | verified-from-code |
| Primary hook: `ctx.permission.hook("evaluate")`. The event has `sessionID`, `agent`, `action`, `resources`, `metadata`, `source`, and mutable `effect` / `message`. A hook may set `effect` to `allow`, `ask` or `deny`. | `/docs/build/plugins/server`; `packages/plugin/src/promise/permission.ts` (and the Effect counterpart) | verified-from-code |
| The evaluate hook runs after configured rules, permissions and saved approvals. An explicit configured **deny** is final and does not invoke the hook. A hook may change `allow` or `ask`. | `/docs/build/plugins/server`; `packages/core/src/permission.ts` | verified-from-code |
| A saved "allow always" does not skip the evaluate hook. | `packages/core/src/permission.ts` | verified-from-code |
| Hooks in a domain run in sequence; each callback can overwrite `effect` and `message` of the previous one (`PluginHooks.trigger`). | `packages/core/src/plugin/hooks.ts` | verified-from-code |
| Therefore "tighten only" must be implemented in the callback (assign `effect` only when stricter; never overwrite an existing `message`). Putting this plugin last in `plugins` is recommended so a later hook cannot loosen it. | follows from `PluginHooks.trigger` | inferred |
| `ctx.tool.hook("execute.before")` sees raw `input` (including `workdir`). It can only block by throwing `Tool.Error`; it cannot ask. Only `execute.before` has a failure channel. | `packages/core/src/plugin/hooks.ts`; `packages/plugin/src/promise/tool.ts` | verified-from-code |
| `ctx.shell.hook("create.before")` cannot fail (failure channel `never`) and has no session. It can mutate `command`, `cwd`, `timeout`, `shell` and `env`. | `packages/core/src/plugin/hooks.ts`; `/docs/build/plugins/server` | verified-from-code |
| `shell.create.before` runs before permission evaluate, so the command text the gate sees may already have been mutated by another plugin. | hook registration and the permission assert path | inferred |
| User-typed `!cmd` is seen by `shell.create.before` but does not go through permissions and is not distinguished from the agent's shell. It is out of scope for this plugin. | shell vs permission paths in core | verified-from-code (commands do not go through `permission.assert`); inferred that they cannot be distinguished |
| In an unattended context, the host turns **ask** into **deny**. The plugin should leave **ask**. | `packages/core/src/permission.ts` (`Unattended`) | verified-from-code |
| `@opencode/plugin@2.4.2` depends on exact `@opencode/*` packages (`@opencode/ai`, `@opencode/client`, `@opencode/protocol`, `@opencode/schema`, `@opencode/util`) plus `effect` and `@ai-sdk/provider`. The SDK versions with OpenCode. | `packages/plugin/package.json` | verified-from-code |

## Shell resources, cwd and writes

| Fact | Source | Status |
| --- | --- | --- |
| For `action: "shell"`, `resources` is one string per subcommand produced by the portable shell scanner (`ShellParse.scan`). | `packages/core/src/shell/permissions.ts`; `packages/core/src/shell/parse.ts` | verified-from-code |
| A `cd` is not a `shell` resource. Directory targets become `action: "external_directory"`. | `packages/core/src/shell/permissions.ts`; `packages/core/src/file-access.ts` | verified-from-code |
| If the scanner cannot analyze the command: when a native `shell` **deny** rule is configured, OpenCode throws `ShellPermissions.UnverifiableError` and the evaluate hook is not called. Otherwise the hook receives one `shell` resource (the entire command) and `metadata.reason`. | `packages/core/src/shell/permissions.ts` | verified-from-code |
| `ctx.location.directory` is the plugin instance's location, not each session or command. | `/docs/build/plugins/server` | verified-from-code (docs) |
| `evaluate` does not include a cwd. `ctx.session.get({ sessionID })` has `location.directory`, which does not reflect `cd` or `input.workdir`. | server session typings; permission event shape | verified-from-code |
| The hook that carries the effective cwd is `shell.create.before` (`cwd` on the event). It may be relative. | `/docs/build/plugins/server` | verified-from-code (docs) |
| `execute.before` exposes `input.workdir`. Correlating it with `evaluate` via `event.id` / `source.id` is a v0.2 plan. In nested Code Mode, `source.id` becomes the parent's. | tool input typings; Code Mode source wiring | inferred (correlation) / unverified (nested Code Mode, listed as a spike) |
| `edit` / `patch` resources arrive already resolved. Anchor leftovers against `ctx.location.directory`. | file-access and write tools | verified-from-code (resolved paths) / inferred (anchor rule) |
| Writes to `opencode.json(c)` or `.opencode/opencode.json(c)` can disable a plugin (`-<id>`) and the config reloads. V2 also discovers `.opencode/plugin/` (singular) as well as `.opencode/plugins/`. | `/docs/plugins`; plugin discovery | verified-from-code (docs) |
| MCP tools arrive as `action: "<server>_<tool>"` with resource `*`. | permission assert for MCP | inferred (from typings and docs; not exercised) |
| Subagents go through the same evaluate hook. | — | inferred, not tested (spike) |

## Unverified (spikes)

These need a spike before they are written into the contract as guarantees.
None of them block the package scaffold.

1. What happens if an evaluate (or other) hook callback throws: whether the
   host converts that into a deny, swallows it, or fails the plugin, beyond
   the plugin's own `try/catch`.
2. How **ask** behaves in `opencode run` outside automations.
3. Whether hook order matches the `plugins` array order.
4. How the shell scanner normalizes a `shell` resource (wrappers, environment
   assignments) before it reaches the hook.
5. What `edit` / `patch` resources look like after a `cd`.
6. Subagents running in another worktree: which location and cwd the hook
   sees.
7. Whether `@opencode/plugin` should be a `dependency`, a `peerDependency`,
   or a `devDependency`.
8. Whether a TypeScript source entry (option (c) for Git installs) actually
   loads from `node_modules` under Node.
9. End-to-end behavior of `#semver:` and `::path:` Git install specs.
10. The real installed size of `@opencode/plugin` and its exact
    `@opencode/*` + `effect` dependency tree.
