# opencode-safety-gate

A configurable pre-execution safety gate for [OpenCode](https://opencode.ai).
Before an agent runs a shell command or writes a file, the gate decides
**allow**, **ask** (stop and prompt the user) or **deny** (refuse, with a
reason the model can read), using rules you control.

This is an independent, community project. It is not an official product of
OpenCode or of any other organization.

## Status

Pre-0.1. This repository contains the specification and the work plan only;
there is no runtime code in the tree yet. Implementation is split into small
issues, one branch and one pull request each. See
[docs/SPEC.md](docs/SPEC.md) for the MVP contract and
[docs/TEST-CASES.md](docs/TEST-CASES.md) for the expected behavior, written as
a command → decision table that will become the test suite.

## Why

Agents run `git push --force`, `rm -rf $DIR/*` and edits to `.env` files at
machine speed. Permission prompts help, but they are coarse and easy to
approve by habit. This gate adds a narrow, testable layer on top:

- It **denies** the few commands that are almost never right for an agent
  (force push, deleting remote refs, `rm -rf` on broad targets).
- It **asks** for the commands that are sometimes right (push to a protected
  branch, `rm -r`, `reset --hard`).
- It **fails closed**: if it cannot understand a command or lacks the context
  to judge it, it asks instead of allowing.
- It **never logs secrets**, and ships with no personal paths.

## Install

Planned. Neither route works until the first release is tagged.

From GitHub (before the package is on npm):

```sh
opencode plugin add github:crisesarmiento/opencode-safety-gate#main
```

A Git branch reference follows the branch and updates itself; use a tag or a
commit hash to pin a version.

From npm, once published (the first release is `0.1.0`):

```sh
opencode plugin add opencode-safety-gate@^0.1.0
```

A `^0.1.0` range moves within the `0.1.x` line only. While the version is
`0.x`, minor releases may change the options API.

## Configure

Plugins are listed under `plugins` in `opencode.json(c)`. Use the object form
to pass options:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "opencode-safety-gate@^0.1.0",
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
are safe without any options.

## Threat model

### What it covers

- Shell commands the agent runs through OpenCode's shell tool that match the
  built-in or configured rules: force pushes, remote ref deletion, pushes to
  protected branches, recursive deletes, hard resets.
- Agent file writes and edits to the paths the gate protects: `.env` files,
  plugin directories, and the globs you list in `sensitivePaths`.
- Commands it cannot parse or judge: these go to **ask**, not to allow.

### What it does not cover

- A determined or malicious agent. Shell is a programming language; pattern
  and parser checks can be evaded (encoded payloads, scripts the agent writes
  and then runs, tools that wrap other tools). The gate reduces accidents, it
  does not contain an adversary.
- Anything that does not pass through the hook it uses: other plugins, MCP
  servers, subprocesses started by an approved command, or actions you run
  yourself in a terminal.
- Reads. The gate does not stop an agent from reading a file; use a secret
  scanner or a read-deny permission rule for that.
- Network egress, resource limits, or privilege boundaries.

### It does not replace a sandbox

Run agents you do not fully trust in a container, a VM or a separate user
account with only the credentials they need. Treat this gate as a seatbelt,
not as a wall. A clean gate result is not evidence that a command is safe.

## Development

Not defined yet. The first issue adds a single `verify` command (lint,
typecheck and tests) that runs from the repository root; see
[AGENTS.md](AGENTS.md).

## Contributing

Open an issue first, then one small pull request per issue. See
[CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md). Report security
problems privately, as described in [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).
