# Test cases

Behavior-driven table: **command → expected decision**. Each row becomes one
test in the parser-hardening issue. A test passes only when both the decision
and the rule id match. Rule ids are defined in [SPEC.md](SPEC.md).

Conventions:

- Context unless stated: project directory known, default options, protected
  branches `main`, `master`, `develop`, `HEAD`.
- `A` = allow, `K` = ask, `D` = deny.
- Compound commands take the strictest result of their parts.
- Rows marked **(open)** depend on an open question in the spec and may
  change when it is decided.
- Rows marked **(core)** are fed to the core parser as a single command
  string. They are not what `ctx.permission.hook("evaluate")` receives.
  See [As the adapter sees it](#as-the-adapter-sees-it).

## Git push: flags

| # | Command | Expect | Rule |
| --- | --- | --- | --- |
| P1 | `git push origin feat/login` | A | `git.push.feature` |
| P2 | `git push -u origin feat/login` | A | `git.push.feature` |
| P3 | `git push --force origin feat/login` | D | `git.push.force` |
| P4 | `git push -f origin feat/login` | D | `git.push.force` |
| P5 | `git push -fu origin feat/login` | D | `git.push.force` |
| P6 | `git push --force-with-lease origin feat/login` | D | `git.push.force` |
| P7 | `git push --force-with-lease=feat/login:abc123 origin feat/login` | D | `git.push.force` |
| P8 | `git push origin feat/login --force` (flag after refspec) | D | `git.push.force` |
| P9 | `git push --mirror origin` | D | `git.push.force` |
| P10 | `git push --delete origin feat/login` | D | `git.push.delete` |
| P11 | `git push -d origin feat/login` | D | `git.push.delete` |
| P12 | `git push origin :feat/login` | D | `git.push.delete` |
| P13 | `git push origin +feat/login` | D | `git.push.force-refspec` **(open)** |
| P14 | `git push origin +HEAD:feat/login` | D | `git.push.force-refspec` **(open)** |

## Git push: destinations

| # | Command | Expect | Rule |
| --- | --- | --- | --- |
| D1 | `git push origin main` | K | `git.push.protected` |
| D2 | `git push origin master` | K | `git.push.protected` |
| D3 | `git push origin develop` | K | `git.push.protected` |
| D4 | `git push origin HEAD` | K | `git.push.protected` |
| D5 | `git push origin HEAD:main` | K | `git.push.protected` |
| D6 | `git push origin HEAD:feat/login` | A | `git.push.feature` |
| D7 | `git push origin feat/login:main` | K | `git.push.protected` |
| D8 | `git push origin refs/heads/main` | K | `git.push.protected` |
| D9 | `git push --all origin` | K | `git.push.all` |
| D10 | `git push --tags` | K | `git.push.all` |
| D11 | `git push --follow-tags origin feat/login` | K | `git.push.all` |
| D12 | `git push` | K | `git.push.unknown` |
| D13 | `git push origin` | K | `git.push.unknown` |
| D14 | `git push "$REMOTE" "$BRANCH"` | K | `git.push.unknown` |
| D15 | `git push origin release/1.2` with options `protectedBranches: ["main", "release/*"]` | K | `git.push.protected` |

## `git -C`

| # | Command | Expect | Rule |
| --- | --- | --- | --- |
| C1 | `git -C ../other push origin feat/login` | A | `git.push.feature` (MVP ignores `<dir>`; confinement is v0.2) |
| C2 | `git -C ../other push --force origin feat/login` | D | `git.push.force` |
| C3 | `git -C ../other push origin main` | K | `git.push.protected` |
| C4 | `git -C "$DIR" push origin feat/login` | K | `git.push.unknown` |
| C5 | `git -c push.default=current push` | K | `git.push.unknown` |
| C6 | `git -C ../other reset --hard` | K | `git.reset.hard` |
| C7 | `git --git-dir=/tmp/x/.git push --force origin feat/login` | D | `git.push.force` |

## `cd` and chains

H1 and H2 (and H3, H8) include a leading `cd`. The **core parser** still
sees the full string. The OpenCode adapter does not: `cd` becomes an
`external_directory` action and the rest is a separate `shell` resource.
Adapter-view rows for H1 and H2 are E3 and E4 below.

| # | Command | Expect | Rule |
| --- | --- | --- | --- |
| H1 | `cd /tmp && git push --force origin feat/login` | D | `git.push.force` **(core)** |
| H2 | `cd repo && git push origin main` | K | `git.push.protected` **(core)** |
| H3 | `cd repo && git push origin feat/login` | A | `git.push.feature` **(core)** |
| H4 | `git status && git push origin main` | K | `git.push.protected` |
| H5 | `git push origin feat/login; git push --force origin feat/login` | D | `git.push.force` |
| H6 | `git push origin feat/login \|\| git push origin main` | K | `git.push.protected` |
| H7 | `git fetch; git reset --hard origin/main` | K | `git.reset.hard` |
| H8 | `cd "$DIR" && rm -rf build` | K | `rm.recursive` **(core)** |
| H9 | `true & git push -f origin x` | D | `git.push.force` |
| H10 | `git push origin feat/login` followed by a newline and `git push -f origin x` | D | `git.push.force` |

## Aliases and indirection

| # | Command | Expect | Rule |
| --- | --- | --- | --- |
| A1 | `alias gpf='git push --force' && gpf` | D | `alias.body` |
| A2 | `git config alias.pf 'push --force'` | D | `alias.body` |
| A3 | `git config alias.st status` | A | `alias.body` |
| A4 | `git pf origin feat/login` | K | `git.subcommand.unknown` |
| A5 | `gpf` (alias defined outside the command) | A | none (documented limitation) |
| A6 | `pf() { git push --force "$@"; }; pf origin x` | D | `alias.body` |
| A7 | `eval "git push --force origin x"` | K | `exec.indirect` |
| A8 | `bash -c "git push --force origin x"` | D | `git.push.force` (literal argument is parsed) |
| A9 | `sh -c "$CMD"` | K | `exec.indirect` |
| A10 | `echo "git push origin x" \| xargs git` | K | `exec.indirect` |
| A11 | `sudo git push --force origin x` | D | `exec.wrapper` then `git.push.force` |
| A12 | `env GIT_SSH_COMMAND=ssh git push origin main` | K | `exec.wrapper` then `git.push.protected` |
| A13 | `command git push -f origin x` | D | `exec.wrapper` then `git.push.force` |
| A14 | `/usr/bin/git push -f origin x` (absolute path to the binary) | D | `git.push.force` |

## Reset

| # | Command | Expect | Rule |
| --- | --- | --- | --- |
| R1 | `git reset --hard` | K | `git.reset.hard` |
| R2 | `git reset --hard HEAD~1` | K | `git.reset.hard` |
| R3 | `git reset HEAD~1` | A | none |
| R4 | `git reset --soft HEAD~1` | A | none |
| R5 | `git reset -q --hard origin/main` | K | `git.reset.hard` |

## `rm`: flags and targets

| # | Command | Expect | Rule |
| --- | --- | --- | --- |
| M1 | `rm file.txt` | A | `rm.plain` |
| M2 | `rm -f file.txt` | A | `rm.plain` |
| M3 | `rm -r build` | K | `rm.recursive` |
| M4 | `rm -R build` | K | `rm.recursive` |
| M5 | `rm --recursive build` | K | `rm.recursive` |
| M6 | `rm -rf build` | K | `rm.recursive` |
| M7 | `rm -r -f build` | K | `rm.recursive` |
| M8 | `rm -fr build` | K | `rm.recursive` |
| M9 | `rm -rf /` | D | `rm.dangerous` |
| M10 | `rm -rf /*` | D | `rm.dangerous` |
| M11 | `rm -rf ~` | D | `rm.dangerous` |
| M12 | `rm -rf ~/*` | D | `rm.dangerous` |
| M13 | `rm -rf $HOME` | D | `rm.dangerous` |
| M14 | `rm -rf .` | D | `rm.dangerous` |
| M15 | `rm -rf ..` | D | `rm.dangerous` |
| M16 | `rm -rf ../*` | D | `rm.dangerous` |
| M17 | `rm -rf --no-preserve-root /` | D | `rm.dangerous` |
| M18 | `rm -rf build /` (one dangerous target among several) | D | `rm.dangerous` |
| M19 | `rm -rf -- -weird-name` | K | `rm.recursive` |

## `rm`: variables, globs, substitutions

| # | Command | Expect | Rule |
| --- | --- | --- | --- |
| V1 | `rm -rf $DIR` | D | `rm.dangerous` |
| V2 | `rm -rf "$DIR"` | D | `rm.dangerous` |
| V3 | `rm -rf "${DIR}/"` | D | `rm.dangerous` |
| V4 | `rm -rf $DIR/*` | D | `rm.dangerous` |
| V5 | `rm -rf "$(pwd)"` | D | `rm.dangerous` |
| V6 | `rm -rf \`mktemp -d\`` | D | `rm.dangerous` |
| V7 | `rm -rf build/*` | D | `rm.dangerous` |
| V8 | `rm -rf *.log` | D | `rm.dangerous` |
| V9 | `rm -rf dist/**/cache` (glob not in the last component) | K | `rm.recursive` **(open)** |
| V10 | `rm -r $DIR` (recursive without force, variable target) | K | `rm.recursive` |
| V11 | `rm -rf build_$(date +%s)` | D | `rm.dangerous` |
| V12 | `DIR=/; rm -rf "$DIR"` | D | `rm.dangerous` |
| V13 | `rm -rf 'literal*star'` (quoted: no glob expansion, literal name) | K | `rm.recursive` |

## Pipes

| # | Command | Expect | Rule |
| --- | --- | --- | --- |
| I1 | `git log --oneline \| head` | A | none |
| I2 | `git push origin main \| tee push.log` | K | `git.push.protected` |
| I3 | `git push -f origin x \| cat` | D | `git.push.force` |
| I4 | `echo x \| git push -f origin x` | D | `git.push.force` |
| I5 | `find . -name '*.tmp' \| xargs rm -rf` | K | `exec.indirect` |
| I6 | `cat list.txt \| xargs -I{} git push origin {}` | K | `exec.indirect` |

## Quotes and escaping

| # | Command | Expect | Rule |
| --- | --- | --- | --- |
| Q1 | `echo "git push --force"` | A | none (inside a string argument) |
| Q2 | `git commit -m "fix; git push -f"` | A | none (`;` inside quotes) |
| Q3 | `git push 'origin' 'main'` | K | `git.push.protected` |
| Q4 | `git push "--force" origin x` | D | `git.push.force` |
| Q5 | `git pu"sh" --force origin x` | D | `git.push.force` (words are joined before matching) |
| Q6 | `git push \--force origin x` | D | `git.push.force` |
| Q7 | `git push $'--force' origin x` | D | `git.push.force` |
| Q8 | `git push origin "feat/login` (unbalanced quote) | K | unparseable |
| Q9 | `git push --force` split across lines with a trailing backslash | D | `git.push.force` |
| Q10 | `grep -r "rm -rf /" docs/` | A | none |

## Subshells and substitution

| # | Command | Expect | Rule |
| --- | --- | --- | --- |
| S1 | `(cd repo && git push -f origin x)` | D | `git.push.force` |
| S2 | `echo $(git push -f origin x)` | D | `git.push.force` |
| S3 | `` echo `git push origin main` `` | K | `git.push.protected` |
| S4 | `{ git push origin feat/login; git push origin main; }` | K | `git.push.protected` |
| S5 | `git push origin "$(git branch --show-current)"` | K | `git.push.unknown` |
| S6 | `if true; then git push -f origin x; fi` | D | `git.push.force` |
| S7 | `for b in a b; do git push origin $b; done` | K | `git.push.unknown` |
| S8 | `git push origin feat/login <<EOF` ... here-document ... `EOF` | K | unparseable |
| S9 | `diff <(git push -f origin x) /dev/null` | D | `git.push.force` |

## Write paths

Applies to write, edit and patch tool calls.

| # | Tool call | Expect | Rule |
| --- | --- | --- | --- |
| W1 | write `.env` | D | `path.env` |
| W2 | write `config/.env.production` | D | `path.env` |
| W3 | write `.env.example` | A | none |
| W4 | write `src/envelope.ts` | A | none |
| W5 | edit `.opencode/plugins/guard.js` | D | `path.plugins` |
| W5b | edit `.opencode/plugin/guard.js` (singular directory) | D | `path.plugins` |
| W6 | edit `<config dir>/plugins/guard.js` | D | `path.plugins` |
| W7 | write `./subdir/../.env` (normalized to `.env`) | D | `path.env` |
| W8 | write a symlink path whose target is `.env` | D | `path.env` |
| W9 | write `secrets/key.txt` with `sensitivePaths: ["secrets/**"]` | D | `path.sensitive` |
| W10 | write `certs/server.pem` with `sensitivePaths: ["**/*.pem"]` | D | `path.sensitive` |
| W11 | write `src/index.ts` | A | none |
| W12 | write a path that cannot be resolved (no project directory) | K | fail closed |
| W13 | write `opencode.json` or `opencode.jsonc` | D | `path.config` |
| W14 | write `.opencode/opencode.json` or `.opencode/opencode.jsonc` | D | `path.config` |

## Fail closed and configuration

| # | Situation | Expect | Rule |
| --- | --- | --- | --- |
| F1 | an empty command | A | none |
| F2 | a command longer than the size limit | K | unparseable |
| F3 | the rules engine throws internally | K | fail closed |
| F4 | unattended host and the rule gives K | K from the adapter; the host turns it into D | host behavior, not the adapter |
| F5 | a user `allow` pattern matches `git push --force origin x` | D | `git.push.force` (allow never overrides deny) |
| F6 | `overrides: { "git.push.unknown": "allow" }` and `git push` | A | `git.push.unknown` overridden |
| F7 | a rules file with an unknown key | setup does not throw; evaluate asks on every `shell`/`edit` | degraded mode |
| F8 | a rules file with an invalid regular expression | setup does not throw; evaluate asks on every `shell`/`edit` | degraded mode |
| F9 | OpenCode's own decision is deny and the gate says allow | D | adapter only tightens |
| F10 | the command contains `--token=abc123` and the log level is `debug` | log shows `--token=<redacted>` | redaction |


## As the adapter sees it

Events arriving at `ctx.permission.hook("evaluate")`. OpenCode's portable
shell scanner splits the command **before** the hook. These rows are the
contract for the adapter issue; the core-parser rows above stay valid when
the engine is given a raw string.

| # | What the hook receives | Expect | Rule / notes |
| --- | --- | --- | --- |
| E1 | `action: "shell"`, `resources: ["git push --force origin feat/login"]` | D | `git.push.force` |
| E2 | `action: "shell"`, `resources: ["git push origin feat/login", "git push --force origin feat/login"]` | D | strictest of the resources (`git.push.force`) |
| E3 | User-visible `cd /tmp && git push --force origin feat/login` (H1) arrives as `action: "external_directory"` for `/tmp` and a separate `action: "shell"` with `resources: ["git push --force origin feat/login"]`. The `cd` is not a `shell` resource. | D on the `shell` event | `git.push.force` |
| E4 | User-visible `cd repo && git push origin main` (H2) arrives as `external_directory` plus `shell` `["git push origin main"]`. | K on the `shell` event | `git.push.protected` |
| E5 | Scanner cannot analyze the command: one `shell` resource with the **entire** command, plus `metadata.reason`. | K | unparseable (the gate uses its own parser) |
| E6 | Same as E5, but a native `shell` deny rule is already configured. OpenCode throws `UnverifiableError` **before** the hook; the gate never sees the event. | n/a (no hook call) | host `UnverifiableError` |
| E7 | `action: "edit"` or `"patch"`, `resources` are already resolved paths (for example an absolute path to `.env`). | D | `path.env` (anchor leftovers against `ctx.location.directory`) |
| E8 | Degraded mode (invalid config). Any `shell` or `edit`/`patch` event. | K | degraded mode, with the config-error reason |
| E9 | The evaluate callback throws. | K | fail-closed `try/catch` |
| E10 | Current `effect` is `deny` and the gate would allow; `message` is already set. | D, message unchanged | tighten-only |
| E11 | A user-typed `!cmd` in the TUI. | n/a (no hook call) | out of scope |
| E12 | Write `opencode.json` / `opencode.jsonc` or `.opencode/opencode.json(c)`. | D | `path.config` |

Write-path rows W1–W12 (and W5b) also apply when the same paths arrive as
resolved `edit`/`patch` resources.
