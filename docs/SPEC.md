# MVP specification

Status: draft for the first implementation issues. Version line: `0.x`.

`opencode-safety-gate` is an OpenCode plugin that decides **allow**, **ask**
or **deny** for shell commands and file writes before they run, from rules
that come from plugin options and an optional rules file. It is an
independent project, not an official product of OpenCode.

V2 API facts, source links and the unverified spike list live in
[opencode-v2-api-notes.md](opencode-v2-api-notes.md).

## Goals

1. Stop the small set of agent actions that are almost never right (force
   push, deleting remote refs, broad `rm -rf`, writing `.env`, plugin or
   OpenCode config files).
2. Ask before actions that are sometimes right (push to a protected branch,
   `rm -r`, `git reset --hard`).
3. Fail closed. When the gate cannot parse a command or lacks context, the
   decision is **ask**. Invalid configuration must not disable the plugin.
4. Be configurable with safe defaults and no personal paths in the package.
5. Keep the rules independent of OpenCode so another harness adapter can reuse
   them later.
6. Be testable by behavior: every default decision is a row in
   [TEST-CASES.md](TEST-CASES.md) and becomes a test.

## Non-goals (MVP)

- Containing a hostile agent. See the threat model in the
  [README](../README.md). This does not replace a sandbox.
- Replacing native OpenCode `permissions` and `policies`. A `tool.use` policy
  with a `shell:…` rule already hard-denies without this plugin. The gate
  only tightens those decisions.
- Read protection, network egress control, or resource limits.
- Reproducing a full shell interpreter. The parser is conservative: it
  understands common constructs and sends the rest to **ask**.
- User-typed `!cmd` in the TUI. Those commands do not go through permissions
  and are out of scope.
- A Claude Code `PreToolUse` adapter. The core is built so one can be added
  later (see [Architecture](#architecture)); it is not part of the MVP.
- Support for the OpenCode V1 plugin API. A combined V1+V2 export is deferred
  until after `0.1`.
- Resolving `git -C <dir>` against the project directory, or correlating the
  effective command cwd. That is v0.2 (see [Working directory](#working-directory)).

## Packaging

The plugin targets the OpenCode V2 plugin SDK.

- SDK: `@opencode/plugin`. Do not confuse it with `@opencode-ai/plugin`,
  which is the V1 SDK and still appears in older documentation.
- `@opencode/plugin@2.4.2` pulls exact versions of `@opencode/*` packages
  plus `effect`. Keep `src/core/` free of those imports. The SDK versions
  with OpenCode; pin a range compatible with the targeted release and measure
  the installed size. Whether it should be a `peerDependency` or a
  `devDependency` is an open spike.
- The default export of the server entry is the result of
  `Plugin.define({ id: "crisesarmiento.safety-gate", setup })`. A bare
  `safety-gate` is too generic: the id is the storage key and the
  `-<id>` / `.*` disable switch, and a duplicate id fails the second plugin
  silently. This namespaced id is the working decision pending confirmation
  before `0.1.0`.
- Options arrive in `ctx.options` during `setup`.

```ts
import { Plugin } from "@opencode/plugin"

export default Plugin.define({
  id: "crisesarmiento.safety-gate",
  async setup(ctx) {
    // never throw: load options, or enter degraded mode, then always
    // register ctx.permission.hook("evaluate")
  },
})
```

`package.json` (shape; the scaffold issue creates it):

```json
{
  "name": "opencode-safety-gate",
  "version": "0.1.0",
  "type": "module",
  "exports": {
    ".": "./dist/server.js",
    "./server": "./dist/server.js"
  },
  "main": "./dist/server.js",
  "files": ["dist", "README.md", "LICENSE"],
  "dependencies": { "@opencode/plugin": "<range compatible with the targeted OpenCode release>" }
}
```

- The loader tries `<name>/server` and then `.`, honoring `exports`. When
  `exports` is present, Node ignores `main`. Both `"."` and `"./server"`
  must therefore point at the server entry. Without `exports`, the loader
  looks for `server` or `index` at the package root, with a `.ts`, `.tsx` or
  `.js` extension. A configured local path must be a **directory**.
- Load order is built-ins (pre), package plugins, built-ins (post). Plugin
  arrays from config files apply from lowest to highest precedence: the
  global config, `./opencode.jsonc`, then `./.opencode/opencode.jsonc`.
- Local development: a path to this repo after a build to `dist/`, or a
  directory under `.opencode/plugins/`. Watched paths reload; an unwatched
  dependency needs `opencode service restart`.
- Test the **installed** package, not only a linked or workspace copy:
  `npm pack`, install the tarball in a temporary directory, and load it from
  there.
- Contract tests can run without OpenCode: `Plugin.define` is the identity
  function, so `setup()` can be called with a fake `ctx` that captures the
  evaluate callback, then fed synthetic `PermissionEvaluation` events.
- Versions stay `0.x` until the options API is stable.

## Install

`opencode plugin add` writes the package into the **global** OpenCode config.
Options are added by editing `opencode.json(c)` by hand, using the object
form `{ "package", "options" }`. Put this plugin last in `plugins`.

Pins: only an exact npm version or a full Git commit hash stay fixed. A
version range (`@^0.1.0`) and a Git `#semver:` range auto-update on startup
and every 24 hours. A Git tag is not a pin; `opencode plugin update` moves
it.

Until the package is on npm, a `github:` install of this repository does not
work as written: OpenCode's installer uses Arborist with `ignoreScripts:
true`, so a `prepare` script never builds `dist/`. Options, not implemented
in the MVP:

- (a) **Chosen for the README:** document only the npm install, after the
  first release.
- (b) Commit `dist/` only on release tags.
- (c) Export TypeScript source, as in the official plugin example (must be
  proven to load from `node_modules` under Node).

## Architecture

Three layers, in this dependency order. Lower layers never import higher ones.

1. **Rules and engine (`src/core/`).** Pure functions with no OpenCode import
   (`@opencode/plugin` included) and no I/O except reading a rules file at
   startup:
   - `parseCommand(text)` → list of simple commands, or `unparseable`.
   - `evaluateCommand(text, context, rules)` → `Decision`.
   - `evaluateWrite(path, context, rules)` → `Decision`.
   - `Decision` is `{ effect: "allow" | "ask" | "deny", ruleId, reason }`.
2. **OpenCode adapter (`src/adapter/opencode.ts`).** Maps a
   `PermissionEvaluation` to a core call and a core decision back onto
   `event.effect` / `event.message`.
3. **Plugin entry (`src/server.ts`).**
   `Plugin.define({ id: "crisesarmiento.safety-gate", setup })`; reads
   `ctx.options`, builds the rules or enters degraded mode, always registers
   the adapter.

A future Claude Code `PreToolUse` adapter would be a fourth thin layer that
calls the same core with the same rules file. It is out of the MVP.

## Hooks

**Primary: `ctx.permission.hook("evaluate")`.** This is the MVP hook.

- The event carries `sessionID`, `agent`, `action`, `resources[]`,
  `metadata`, `source: { messageID, id }`, and mutable `effect` /
  `message`. The callback may leave `allow`, `ask` or `deny`.
- It runs after configured rules, permissions and saved approvals. An
  explicit configured **deny** is final and does not invoke the hook. A
  saved "allow always" does not skip it.
- It covers agent `shell`, `edit` and `patch`. MCP tools arrive as
  `action: "<server>_<tool>"` with resource `*`. Subagents are inferred to
  go through the same hook (unverified).
- For `action: "shell"`, `resources` is one string per subcommand, as
  produced by OpenCode's portable shell scanner. A leading `cd` is not in
  that list: it becomes a separate `external_directory` action. If the
  scanner cannot analyze the command, the hook receives a single `shell`
  resource with the entire command and `metadata.reason`, unless a native
  `shell` deny rule is already configured, in which case OpenCode throws
  `UnverifiableError` **before** the hook. The gate keeps its own parser
  for the `metadata.reason` path.
- For `edit` / `patch`, `resources` are already resolved paths. Anchor them
  against `ctx.location.directory`.
- `shell.create.before` runs earlier, so the command text the gate sees may
  already have been mutated by another plugin.

**Secondary, v0.2 only: `ctx.tool.hook("execute.before")`.** It sees the raw
`input` (including `input.workdir`) and can only block by throwing
`Tool.Error`; it cannot ask. The MVP does not register it. In v0.2 it may
record `input.workdir` by `event.id` so `evaluate` can read it via
`source.id`.

**Do not use `ctx.shell.hook("create.before")`.** It cannot block (its
failure channel is `never`) and it has no session. It is the only hook that
sees user-typed `!cmd`, but those commands do not go through permissions and
cannot be distinguished from the agent's. `!cmd` stays out of scope and is
documented as such.

## Fail-closed setup

`setup` must never throw. If it throws, OpenCode marks the plugin `failed`
and its hooks do not run, which removes the protection.

- On invalid options or a bad rules file (unknown key, invalid regular
  expression, bad `version`), log a reason that does not include file
  contents, and still register `permission.hook("evaluate")` in **degraded
  mode**: every `shell` and `edit`/`patch` decision is **ask**, with that
  reason (the host turns **ask** into **deny** when it is unattended).
- The evaluate callback is wrapped in `try/catch`. Any throw ends as
  **ask**, with no command text in the log.

## Decisions and precedence

- A command line is split into simple commands at `;`, `&&`, `||`, `|`, `&`,
  newlines, subshells `( … )`, command substitution `$( … )` and backticks.
  Each simple command is evaluated; the result is the **strictest** one
  (`deny` over `ask` over `allow`). At the hook, OpenCode may already have
  split the line (see [Hooks](#hooks) and the adapter table in
  [TEST-CASES.md](TEST-CASES.md)); the same strictest-wins rule applies
  across the `shell` resources of one event, and across related events for
  one user-visible command when they can be correlated.
- A rule from options or the rules file can add `deny`/`ask`/`allow`.
  A user `allow` never overrides a `deny` or `ask` from any rule that
  matches the same simple command.
- The adapter only ever **tightens**. Hooks run in sequence and each can
  overwrite the previous `effect` and `message`. Assign `event.effect` only
  when the new effect is stricter than the current one (`deny` > `ask` >
  `allow`). Never overwrite an existing `event.message`. Recommend putting
  this plugin last in `plugins` so earlier hooks cannot loosen it afterwards
  (hook order versus the `plugins` array is an unverified spike).
- `deny` returns a reason that names the rule id and the safe alternative
  (for example "push to a feature branch without --force"). It does not echo
  the full command.

## Fail closed

The decision is **ask** when any of these holds:

- the command cannot be parsed (unbalanced quotes, unsupported syntax,
  here-documents that contain command text, command text too long);
- the executable or its target is built from something the gate cannot
  resolve (`$CMD`, `eval`, `sh -c "$X"`, `xargs git push`);
- an internal error occurs while evaluating (the error is logged without the
  command text and the decision is **ask**);
- configuration is invalid (degraded mode, above).

MVP rules do not depend on the command's working directory, except write
paths, which arrive already resolved. `git -C` confinement and cwd
correlation are v0.2.

Unattended hosts: OpenCode itself turns **ask** into **deny**. The adapter
always leaves **ask** and does not map it to **deny**.

## Working directory

- `ctx.location.directory` is the location of this plugin instance, not of
  each session or command.
- `evaluate` does not include a cwd. `ctx.session.get({ sessionID })`
  exposes `location.directory`, but that does not reflect `cd` or
  `input.workdir`.
- The hook that carries the effective cwd is `shell.create.before` (it
  cannot block, and the path may be relative). v0.2 may instead store
  `input.workdir` from `execute.before` and read it in `evaluate` by
  `source.id`. In nested Code Mode, `source.id` becomes the parent's; if it
  does not correlate, the decision is **ask**.
- `git -C <dir>` is parsed in the MVP and then skipped: the decision
  depends on flags and the destination branch, not on `<dir>`. A `<dir>`
  built from a variable is **ask**. Confining `<dir>` to the project
  directory is v0.2.

## Default behavior

Ported from an existing private, local gate. Defaults need no configuration.
Rule ids are stable and appear in decisions and logs.

### Git push

A `git push` is evaluated after skipping `git -C <dir>` (MVP) and resolving
`git -c k=v` global options. Arguments are read as options, remote, and
refspecs.

| Id | Condition | Decision |
| --- | --- | --- |
| `git.push.force` | `--force`, `-f` (also inside a short-flag cluster such as `-fu`), `--force-with-lease` (any form), `--mirror` | deny |
| `git.push.delete` | `--delete`, `-d`, or a refspec of the form `:<ref>` | deny |
| `git.push.force-refspec` | a refspec starting with `+` (a per-ref force) | deny (hardening beyond the private gate; see Open questions) |
| `git.push.protected` | destination ref is a protected branch (default `main`, `master`, `develop`) or `HEAD` | ask |
| `git.push.all` | `--all`, `--tags`, `--follow-tags` | ask |
| `git.push.unknown` | no explicit destination (`git push`, `git push origin`), or a destination that cannot be resolved | ask |
| `git.push.feature` | explicit remote and a destination branch that is not protected | allow |

For `src:dst` the **destination** decides. `HEAD:feat/x` is a feature
push; `feat/x:main` is a push to `main`.

### Recursive delete

| Id | Condition | Decision |
| --- | --- | --- |
| `rm.dangerous` | recursive and force (`-rf`, `-fr`, `-r -f`, `--recursive --force`) where a target is `/`, `/*`, `~`, `~/*`, `$HOME`, `.`, `..`, `../*`, `*`, an unresolved variable or substitution (`$DIR`, `"${DIR}/"`, `$(…)`), a glob in the last path component, or `--no-preserve-root` is present | deny |
| `rm.recursive` | any other recursive `rm` (`-r`, `-R`, `--recursive`, with or without `-f`) with literal, non-glob targets | ask |
| `rm.plain` | `rm` without a recursive flag | allow |

### Reset

| Id | Condition | Decision |
| --- | --- | --- |
| `git.reset.hard` | `git reset --hard` (any arguments) | ask |

### Aliases, wrappers and indirection

The gate sees the command text, not the user's shell configuration, so it
cannot expand an alias or function defined elsewhere.

| Id | Condition | Decision |
| --- | --- | --- |
| `alias.body` | a definition (`alias x='…'`, `git config alias.x '…'`, `x() { …; }`) is evaluated by its body as if it were a command; the strictest result applies | per body |
| `git.subcommand.unknown` | `git <word>` where `<word>` is not a built-in git subcommand (it may be a git alias) | ask |
| `exec.indirect` | `eval`, `sh -c`, `bash -c` with a non-literal argument, `xargs` feeding a git or rm command | ask |
| `exec.wrapper` | `sudo`, `env`, `command`, `nohup`, `time`, `nice` are stripped, and the wrapped command is evaluated | per command |

A bare call to a shell alias that is not defined in the same command line
(`gpf`) is not a git or rm command to the gate and is not judged. This is a
documented limitation, not a guarantee.

### Path writes

The path guard applies to OpenCode's file-writing tools (write, edit, patch).
Paths in the hook's `resources` are already resolved; still normalize before
matching (`..` collapsed, symlinks resolved when the target exists) and
anchor relative leftovers against `ctx.location.directory`.

| Id | Condition | Decision |
| --- | --- | --- |
| `path.env` | `.env` or `.env.*`, except `.env.example`, `.env.sample`, `.env.template` | deny |
| `path.plugins` | anything under `.opencode/plugins/` or `.opencode/plugin/` (V2 also discovers the singular directory), in a project or global OpenCode config directory | deny |
| `path.config` | `opencode.json`, `opencode.jsonc`, `.opencode/opencode.json`, `.opencode/opencode.jsonc` (a write can disable the gate with `-<id>` and the config reloads on its own) | deny |
| `path.sensitive` | a glob from `sensitivePaths` (options or rules file) | deny |

Shell redirections and in-place editors (`>`, `>>`, `tee`, `sed -i`) aimed at
those paths are a best-effort extension in the path-guard issue; the rule is
still **ask** when the target cannot be resolved.

## Configuration

Sources, lowest to highest precedence for merging (deny always wins):

1. Built-in defaults.
2. The rules file (`options.rulesFile`), optional.
3. Inline `options`.

Arrays append. Scalars (`protectedBranches`) replace. A rules file is JSON
with the same shape as the `options` object, plus `"version": 1`. Relative
paths in the rules file resolve from the file; in `options`, from the
project directory.

```jsonc
{
  "version": 1,
  "protectedBranches": ["main", "master", "develop", "HEAD"],
  "sensitivePaths": ["secrets/**", "**/*.pem"],
  "shell": {
    "deny":  [{ "id": "custom.destroy", "pattern": "^terraform\\s+destroy\\b", "reason": "destroy is manual" }],
    "ask":   [{ "id": "custom.kube-delete", "pattern": "^kubectl\\s+delete\\b" }],
    "allow": []
  },
  "overrides": { "git.push.unknown": "ask" },
  "log": { "level": "decisions" }
}
```

- `pattern` is a regular expression matched against one **simple command**
  after normalization (leading `cd … &&`, env assignments and `command`/`env`
  wrappers are resolved first). Invalid patterns and unknown keys are a
  **degraded-mode** load (the evaluate hook still runs); they must not throw
  from `setup`.
- `overrides` changes the decision of a built-in rule by id. Loosening a
  built-in `deny` to `ask` or `allow` requires an explicit override and is
  logged once at startup (rule id only).
- The options schema is the public API of the package. Changes follow the
  versioning rules in [AGENTS.md](../AGENTS.md).

## Logging and secrets

- Log levels: `"none"` (default), `"decisions"`, `"debug"`.
- A log line carries: time, decision, rule id, tool name. At `"debug"` it also
  carries a **redacted, truncated** command.
- Redaction removes URL credentials (`https://user:token@host`), values of
  `--token`, `--password`, `--secret`, `--api-key` style flags, `Authorization`
  and `Bearer` values, and the value of any `NAME=value` assignment where the
  name contains `KEY`, `TOKEN`, `SECRET`, `PASSWORD` or `PASS`.
- The gate never logs environment variables, file contents, or the full
  options object.
- A denial message sent to the model never includes the matched command.

## Open questions

None of these block the scaffold issue. Resolved items are kept here so the
change is visible; work items are listed in follow-up issues.

1. **Which hook.** Resolved: primary `ctx.permission.hook("evaluate")`;
   `execute.before` only in v0.2 to record workdir; do not use
   `shell.create.before`. See [Hooks](#hooks).
2. **Working directory.** Resolved for the MVP: rules do not depend on cwd,
   except write paths, which arrive resolved. `git -C` confinement and
   workdir correlation are v0.2. See [Working directory](#working-directory).
3. **Coexisting with other guard plugins** such as `envsitter-guard`. Checks
   should not overlap: this gate owns git push/reset/delete, `rm -r`, and
   write-path protection; a secrets-focused guard owns secret reads and
   environment access. Tighten-only and "put this plugin last" are the
   current rules; whether hook order matches the `plugins` array is a spike.
4. **`+refspec` pushes** are a force push in git semantics. Confirm that
   denying them is acceptable as a default (a behavior stricter than the
   private gate).
5. **Non-interactive / unattended hosts.** Resolved: the host turns **ask**
   into **deny**. The adapter does not.
6. **V1 compatibility.** Deferred until after `0.1`.
7. **Plugin id.** Working decision: `crisesarmiento.safety-gate`, pending
   confirmation before `0.1.0`.

Unverified V2 behaviors (callback errors, `ask` in `opencode run` outside
automations, hook order, shell resource normalization, `edit` after `cd`,
subagents in another worktree, SDK dependency kind, loading `.ts` from
`node_modules`, `#semver:` / `::path:`, install size) are tracked as a
spike issue and listed in [opencode-v2-api-notes.md](opencode-v2-api-notes.md).

## Delivery plan

Small issues, one branch and one pull request each. See the GitHub Project
for status.

1. Package scaffold, V2 plugin entry, `verify` script and CI (id
   `crisesarmiento.safety-gate`, fail-closed `setup`, `exports` for `.` and
   `./server`).
2. Rules engine, default rules, options and rules-file schema (invalid
   config enters degraded mode; it does not throw).
3. Shell command parser hardening, with the TEST-CASES table as tests,
   including the adapter-view rows.
4. Path-write guard, including `path.config` and `.opencode/plugin/`.
5. Install docs and a local migration guide (proposal only).
6. npm publish and the `v0.1.0` release checklist.
7. Follow-up: V2 behavior spikes; CI `check-no-personal-paths`; CI skills
   and symlink-vs-lock check; Dependabot npm block; a
   `verify-opencode-safety-gate` skill after the scaffold and the hook
   wiring.
