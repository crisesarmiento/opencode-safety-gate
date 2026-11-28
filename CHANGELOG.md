# Changelog

All notable changes are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/) with the rules in
[AGENTS.md](AGENTS.md#versioning).

## [Unreleased]

### Changed

- README install: npm after the first release only (the `github:` route is
  withdrawn until then). Pinning is an exact version or a full commit hash;
  ranges auto-update. `plugin add` writes the global config. The plugin id
  is `crisesarmiento.safety-gate`. The README uses V2 names (`permissions`,
  `shell`) and explains what the gate adds over native permissions and
  policies.
- `docs/SPEC.md` aligned with the OpenCode V2 permission hook: fail-closed
  `setup` (degraded mode), tighten-only, `exports` for both `"."` and
  `"./server"`, `path.config` and `.opencode/plugin/`, unattended **ask**
  handled by the host, `git -C` confinement deferred to v0.2.
- `docs/TEST-CASES.md`: H1/H2 marked as core-parser rows; new "As the
  adapter sees it" table; invalid config is degraded mode, not a failed load.

### Added

- Package scaffold at `0.0.0` with the OpenCode V2 SDK, built ESM entrypoints
  for both the package root and `/server`, and plugin id
  `crisesarmiento.safety-gate` (pending confirmation before `0.1.0`).
- Non-throwing setup and an evaluate hook with an **ask** error fallback.
  Normal decisions remain unchanged; rules and configuration validation are
  deferred to later issues.
- TypeScript build, lint and packed-and-installed package contract tests,
  coordinated by `npm run verify`, plus pull-request CI.
- `docs/opencode-v2-api-notes.md`: V2 API facts, official documentation and
  `anomalyco/opencode` v2.4.2 source links, each marked verified-from-code
  or inferred, plus the unverified spike list.
