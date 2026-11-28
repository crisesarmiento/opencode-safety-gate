# opencode-safety-gate

Commands and paths below are what this repository actually has. When a command
does not exist yet, it is written as such; do not invent a green result.

## Verify

- One command from the repository root: `npm run verify` (lint, typecheck and
  tests, in that order). **Not defined yet**: the scaffold issue adds it. Until
  then do not claim a green result.
- Focused verification: the same command, or the narrowest test file the issue
  names.
- Every PR pastes the command, its exit code and the result in the
  `Verification` block of the PR template. Name checks you could not run and
  why.
- Architecture and expected behavior: [docs/SPEC.md](docs/SPEC.md) and
  [docs/TEST-CASES.md](docs/TEST-CASES.md).
- OpenCode V2 API facts used by the spec:
  [docs/opencode-v2-api-notes.md](docs/opencode-v2-api-notes.md).

## Review

Look at evidence before the diff: command, exit status and observable result
for the changed behavior. Do not declare work done without that verification.

## Workflow

- One issue = one branch = one small pull request. Stay inside the issue's
  scope; if the work grows, stop and open another issue.
- Never push to the default branch (`main`). Open a PR instead.
- PRs are ready for review, never drafts (no `gh pr create --draft`).
- Merge, never rebase, a branch that is already pushed. No force-push to a
  pushed branch.
- Squash merge only, after the maintainer accepts the PR and CI is green.
- Use conventional commit messages (`feat:`, `fix:`, `docs:`, `test:`,
  `chore:`, `refactor:`, `ci:`).
- Tags and releases are created only by the maintainer (Cristian). Agents
  prepare the changelog and checklist, and do not tag, publish or release.
- Do not commit secrets, credentials, `.env` files, tokens, private keys or
  unredacted logs. No personal paths or machine-specific names in code,
  defaults, tests or docs.
- Do not install tools, dependencies or services unless the issue asked for
  them.
- Do not weaken, skip or delete tests just to go green. The rows of
  `docs/TEST-CASES.md` are the contract; change a row only in a PR that says
  why.

## Versioning

Semver, with a `CHANGELOG.md` entry under `Unreleased` in every PR that
changes behavior.

- Version stays `0.x` until the options API is stable.
- Loosening or tightening any rule (a case moves toward allow, or toward
  ask or deny) is at least a **minor** bump.
- Changing a default decision is a **major** bump once the version is `>=1.0`;
  while `0.x` it is a minor bump and is called out in the changelog.
- Fixes that do not change a decision are a patch.

## Shared guidance

- Pinned shared skills (cstack v0.1.1): `.agents/skills/correct` and
  `.agents/skills/sharpen` (see `.opencode/cstack.lock.json`).
- A project-specific verify skill is not generated yet. Do not vendor
  cstack's `verify-template`.

Checkable rules do not belong here: put them in types, lint, tests or CI. Keep
this file for context.

`AGENTS.md` is canonical. The relative symlink `CLAUDE.md -> AGENTS.md` is
committed at the repository root.
