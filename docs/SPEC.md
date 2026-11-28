# MVP specification

Status: draft for the first implementation issues. Version line: `0.x`.

`opencode-safety-gate` is an OpenCode plugin that decides **allow**, **ask**
or **deny** for shell commands and file writes before they run, from rules
that come from plugin options and an optional rules file. It is an
independent project, not an official product of OpenCode.

## Goals

1. Stop the small set of agent actions that are almost never right (force
   push, deleting remote refs, broad `rm -rf`, writing `.env` or plugin
   files).
2. Ask before actions that are sometimes right (push to a protected branch,
   `rm -r`, `git reset --hard`).
3. Fail closed. When the gate cannot parse a command or lacks context, the
   decision is **ask**.
4. Be configurable with safe defaults and no personal paths in the package.
5. Keep the rules independent of OpenCode so another harness adapter can reuse
   them later.
6. Be testable by behavior: every default decision is a row in
   [TEST-CASES.md](TEST-CASES.md) and becomes a test.

## Non-goals (MVP)

- Containing a hostile agent. See the threat model in the
  [README](../README.md). This does not replace a sandbox.
- Read protection, network egress control, or resource limits.
- Reproducing a full shell interpreter. The parser is conservative: it
  understands common constructs and sends the rest to **ask**.
- A Claude Code `PreToolUse` adapter. The core is built so one can be added
  later (see [Architecture](#architecture)); it is not part of the MVP.
- Support for the OpenCode V1 plugin API. The MVP targets the V2 SDK only.

## Packaging

The plugin targets the OpenCode V2 plugin SDK.

- SDK: `@opencode/plugin`. Do not confuse it with `@opencode-ai/plugin`,
  which is the V1 SDK and still appears in older documentation.
- The default export of the `./server` entry is the result of
  `Plugin.define({ id: "safety-gate", setup })`. The id is neutral and must
  not collide with another plugin's id (OpenCode rejects duplicates).
- Options arrive in `ctx.options` during `setup`.

```ts
import { Plugin } from "@opencode/plugin"

export default Plugin.define({
  id: "safety-gate",
  async setup(ctx) {
    // read ctx.options, load the rules file, register the hook
  },
})
```

`package.json` (shape; the scaffold issue creates it):

```json
{
  "name": "opencode-safety-gate",
  "version": "0.1.0",
  "type": "module",
  "exports": { "./server": "./dist/server.js" },
  "main": "./dist/server.js",
  "files": ["dist", "README.md", "LICENSE"],
  "dependencies": { "@opencode/plugin": "<range compatible with the targeted OpenCode release>" }
}
```

- When `exports` exists, OpenCode resolves the named parts (`./server`, and
  `./tui`) and not `.`. `exports["./server"]` is therefore explicit and
  `main` stays as a fallback.
- Test the **installed** package, not only a linked or workspace copy.
- Versions stay `0.x` until the options API is stable.

## Architecture

Three layers, in this dependency order. Lower layers never import higher ones.

1. **Rules and engine (`src/core/`).** Pure functions with no OpenCode import
   and no I/O except reading a rules file at startup:
   - `parseCommand(text)` → list of simple commands, or `unparseable`.
   - `evaluateCommand(text, context, rules)` → `Decision`.
   - `evaluateWrite(path, context, rules)` → `Decision`.
   - `Decision` is `{ effect: "allow" | "ask" | "deny", ruleId, reason }`.
2. **OpenCode adapter (`src/adapter/opencode.ts`).** Maps an OpenCode event
   to a core call and a core decision to the OpenCode result.
3. **Plugin entry (`src/server.ts`).** `Plugin.define({ id: "safety-gate", setup })`;
   reads `ctx.options`, builds the rules, registers the adapter.

A future Claude Code `PreToolUse` adapter would be a fourth thin layer that
calls the same core with the same rules file. It is out of the MVP.

## Decisions and precedence

- A command line is split into simple commands at `;`, `&&`, `||`, `|`, `&`,
  newlines, subshells `( … )`, command substitution `$( … )` and backticks.
  Each simple command is evaluated; the result is the **strictest** one
  (`deny` over `ask` over `allow`).
- A rule from options or the rules file can add `deny`/`ask`/`allow`.
  A user `allow` never overrides a `deny` or `ask` from any rule that
  matches the same simple command.
- The adapter only ever **tightens** OpenCode's own decision: it can turn
  allow into ask or deny, and ask into deny; it never turns ask or deny into
  allow.
- `deny` returns a reason that names the rule id and the safe alternative
  (for example "push to a feature branch without --force"). It does not echo
  the full command.

## Fail closed

The decision is **ask** when any of these holds:

- the command cannot be parsed (unbalanced quotes, unsupported syntax,
  here-documents that contain command text, command text too long);
- the executable or its target is built from something the gate cannot
  resolve (`$CMD`, `eval`, `sh -c "$X"`, `xargs git push`);
- the adapter has no working directory and the rule needs one (relative
  paths, `git -C`, `cd … &&`);
- an internal error occurs while evaluating (the error is logged without the
  command text and the decision is **ask**).

If the host cannot show an **ask** prompt (for example a non-interactive
run), the adapter returns **deny** for that case.

## Default behavior

Ported from an existing private, local gate. Defaults need no configuration.
Rule ids are stable and appear in decisions and logs.

### Git push

A `git push` is evaluated after resolving `git -C <dir>` and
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
Paths are normalized before matching: made absolute against the project
directory, `..` collapsed, symlinks resolved when the target exists.

| Id | Condition | Decision |
| --- | --- | --- |
| `path.env` | `.env` or `.env.*`, except `.env.example`, `.env.sample`, `.env.template` | deny |
| `path.plugins` | anything under a `plugins/` directory of an OpenCode config directory (global or project `.opencode/`) | deny |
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
  wrappers are resolved first). Invalid patterns fail plugin load with a clear
  error; the gate does not start with half a ruleset.
- `overrides` changes the decision of a built-in rule by id. Loosening a
  built-in `deny` to `ask` or `allow` requires an explicit override and is
  logged once at startup (rule id only).
- Unknown keys are an error, so typos do not silently disable a rule.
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

Each of these needs a spike or a decision issue before the dependent work
starts. None blocks the scaffold issue.

1. **Which hook.** The V2 server API offers `ctx.permission.hook("evaluate")`
   (sees `action`, `resources`, `metadata`; can set `effect` to
   `allow | ask | deny` and a `message`), `ctx.tool.hook("execute.before")`
   (sees `tool` and `input`; the documentation shows no typed rejection) and
   `ctx.shell.hook("create.before")` (sees `command`, `cwd`, `env`). Verify
   which one carries the shell command and the file path for each tool and
   which one can deny. Note that a rule configured as `deny` in OpenCode is
   final and never reaches the permission hook.
2. **Working directory.** Does the chosen hook give the gate the effective
   working directory of the command (and the session's project directory)? If
   not, rules that depend on it ask. `ctx.location.directory` is the plugin
   instance's location, not necessarily the session's.
3. **`git -C`.** The MVP parses `git -C <dir>` and skips it: the decision
   depends on flags and destination branch, not on `<dir>`; a `<dir>` built
   from a variable is **ask**. Decide whether to also confine `<dir>` to the
   project directory (needs a reliable cwd, see question 2).
4. **Coexisting with other guard plugins** such as `envsitter-guard`. Checks
   should not overlap: this gate owns git push/reset/delete, `rm -r`, and
   write-path protection; a secrets-focused guard owns secret reads and
   environment access. Define the order of hooks, and make sure a command is
   not blocked or prompted twice for the same reason.
5. **`+refspec` pushes** are a force push in git semantics. Confirm that
   denying them is acceptable as a default (a behavior stricter than the
   private gate).
6. **Non-interactive hosts.** Confirm how `ask` behaves where no prompt can be
   shown, and that mapping it to `deny` is right.
7. **V1 compatibility.** Whether a combined V1/V2 default export is worth
   supporting after `0.1`.

## Delivery plan

Small issues, one branch and one pull request each. See the GitHub Project
for status.

1. Package scaffold, V2 plugin entry, `verify` script and CI.
2. Rules engine, default rules, options and rules-file schema.
3. Shell command parser hardening, with the TEST-CASES table as tests.
4. Path-write guard.
5. Install docs and a local migration guide (proposal only).
6. npm publish and the `v0.1.0` release checklist.
