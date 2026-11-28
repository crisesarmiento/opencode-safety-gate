# opencode-safety-gate

A configurable pre-execution safety gate for [OpenCode](https://opencode.ai).
Before an agent runs a **shell** command or an **edit**/**patch**, the gate
decides **allow**, **ask** (stop and prompt the user) or **deny** (refuse, with
a reason the model can read), using rules you control.

It hooks into OpenCode's V2 **permissions** system
(`ctx.permission.hook("evaluate")`). Native `permissions` and `policies` can
already hard-deny a pattern: a `tool.use` policy with a `shell:…` rule refuses
that command without this plugin. This gate adds what those rules do not:
testable allow/ask/deny defaults (force push, protected branches, recursive
deletes, writes to `.env` and plugin or config files), **ask** rather than
only deny, and a fail-closed path when a command cannot be parsed.

This is an independent, community project. It is not an official product of
OpenCode or of any other organization.

## Status

Pre-0.1. The package scaffold and V2 permission hook are implemented; the hook
currently leaves normal decisions unchanged. Rules, configuration validation,
the parser and path protection are not implemented yet. The behavior described
below is the planned MVP, not protection provided by this scaffold.
Implementation is split into small issues, one branch and one pull request each. See
[docs/SPEC.md](docs/SPEC.md) for the MVP contract,
[docs/TEST-CASES.md](docs/TEST-CASES.md) for the expected behavior, and
[docs/opencode-v2-api-notes.md](docs/opencode-v2-api-notes.md) for the V2 API
facts this contract is based on.

## Why

Agents run `git push --force`, `rm -rf $DIR/*` and edits to `.env` files at
machine speed. Permission prompts help, but they are coarse and easy to
approve by habit. This gate adds a narrow, testable layer on top:

- It **denies** the few commands that are almost never right for an agent
  (force push, deleting remote refs, `rm -rf` on broad targets).
- It **asks** for the commands that are sometimes right (push to a protected
  branch, `rm -r`, `reset --hard`).
- It **fails closed**: if it cannot understand a command or lacks the context
  to judge it, it asks instead of allowing. Invalid configuration does not
  disable the plugin; it keeps the evaluate hook and asks (or the host denies)
  on every `shell` and `edit`.
- It **never logs secrets**, and ships with no personal paths.

## Install

Installation is documented for npm after the first release (`0.1.0`). Until
then, do not install this repository from Git: OpenCode's installer runs with
install scripts disabled, so a `prepare` build would not produce `dist/`.
Alternatives for a Git install (committing `dist/` on tags, or exporting
TypeScript source) are listed in [docs/SPEC.md](docs/SPEC.md#install) and are
not supported yet.

Once published:

```sh
# Pin an exact version (does not auto-update).
opencode plugin add opencode-safety-gate@0.1.0
```

`opencode plugin add` writes the entry to the **global** OpenCode config.
Per-project options and the object form (`{ "package", "options" }`) are
edited by hand in `opencode.json(c)`.

A version range such as `opencode-safety-gate@^0.1.0`, or a Git `#semver:`
range, auto-updates on startup and every 24 hours. A Git tag is not a pin:
`opencode plugin update` will move it. The only pins are an **exact version**
or a **full commit hash**. While the version is `0.x`, a range may pick up
options-API changes; prefer an exact version until `1.0.0`.

List, check, update or remove the package with `opencode plugin list`,
`opencode plugin check`, `opencode plugin update` and
`opencode plugin remove`.

## Configure

Plugins are listed under `plugins` in `opencode.json(c)`. Use the object form
to pass options, and put this gate **last** so it can only tighten earlier
decisions:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "opencode-safety-gate@0.1.0",
      "options": {
        // Optional: extra rules in a file, merged over the defaults.
        "rulesFile": "./safety-gate.rules.json",

        // Branches where a push needs confirmation (these are the defaults).
        "protectedBranches": ["main", "master", "develop", "HEAD"],

        // Extra paths the agent may not write to (globs, relative to the
        // project directory, or absolute).
        "sensitivePaths": ["secrets/**", "**/*.pem"],

        // Extra shell patterns, evaluated after the built-in rules.
        "shell": {
          "deny": [{ "pattern": "^terraform\\s+destroy\\b", "reason": "destroy is manual" }],
          "ask": [{ "pattern": "^kubectl\\s+delete\\b" }],
          "allow": []
        }
      }
    }
  ]
}
```

The option names above are the planned MVP shape; the schema is defined in
[docs/SPEC.md](docs/SPEC.md) and is final only when `1.0.0` ships. Defaults
are safe without any options. Disable the plugin with
`"-crisesarmiento.safety-gate"` in `plugins` (the id is the storage key and
the disable switch).

## Threat model

### What it covers

- Agent **shell** commands that reach OpenCode's permission hook and match the
  built-in or configured rules: force pushes, remote ref deletion, pushes to
  protected branches, recursive deletes, hard resets.
- Agent **edit** and **patch** (and other file writes) to the paths the gate
  protects: `.env` files, OpenCode plugin and config files, and the globs you
  list in `sensitivePaths`.
- Commands it cannot parse or judge: these go to **ask**, not to allow.

### What it does not cover

- A determined or malicious agent. Shell is a programming language; pattern
  and parser checks can be evaded (encoded payloads, scripts the agent writes
  and then runs, tools that wrap other tools). The gate reduces accidents, it
  does not contain an adversary.
- User-typed `!cmd` shell in the TUI. Those commands do not go through
  permissions and are out of scope.
- Anything that does not pass through the permission hook: subprocesses
  started by an approved command, or actions you run yourself in a terminal.
- Reads. The gate does not stop an agent from reading a file; use a secret
  scanner or a read-deny permission rule for that.
- Network egress, resource limits, or privilege boundaries.

### It does not replace a sandbox

Run agents you do not fully trust in a container, a VM or a separate user
account with only the credentials they need. Treat this gate as a seatbelt,
not as a wall. A clean gate result is not evidence that a command is safe.
Native `permissions` and `policies` still apply; this plugin only tightens
them.

## Development

From the repository root:

```sh
npm ci
npm run verify
npm run build
npm pack --dry-run
```

`verify` runs lint, typecheck and tests in that order, stopping on failure.
The tests build the package, pack it and install the tarball in an isolated
temporary directory (not a workspace link). They check both exported
entrypoints, setup with missing or invalid options, and the evaluate hook's
error fallback to **ask**, without running OpenCode.

`build` emits `dist/server.js`. The package includes only `dist/`, `README.md`,
`LICENSE` and `package.json`; `dist/` is generated, not committed. Pull requests
run `npm ci` and `npm run verify` in CI. See [AGENTS.md](AGENTS.md) for the
verification and contribution contract.

## Contributing

Open an issue first, then one small pull request per issue. See
[CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md). Report security
problems privately, as described in [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).
