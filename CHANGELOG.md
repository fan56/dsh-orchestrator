# Changelog

## 1.6.1 (2026-12-16)

### Changed

- **0.3.0-rc.2 wave (host adaptation)**: devDependencies exact pins `@deepseek-ai/dsh-*` `0.3.0-rc.1` → `0.3.0-rc.2` (9 entries); peer ranges unchanged; CI/release host pin moved to `0.3.0-rc.2` with a fail-closed `HOST_VERSION_ASSERT`/`CLOSURE_ASSERT` immediately after linking, before build/check/test; `pnpm-lock.yaml` regenerated for the rc.2 closure. No runtime/code changes in this adaptation.
- Carries the `1.6.0` runtime feature already published from PR #37: **client card reply display aligned with tui-pi rules** (every reply renders; earlier replies one-line previews, sealed card's last reply auto-expands as full Markdown; executor internal report starts expanded; direct done close keeps replies on the planner card; empty final summary backfilled from last reply with `dropLast` on the sealed planner card), plus the review follow-ups in `fe1098c` (dead replies-fold locale keys CSS removed, protocol premise documented, test hardening).

## 1.6.0 (2026-12-15)

### Added

- `feat(client): align card reply display with tui-pi rules` (PR #37, merged as `ae95105d`; published as npm 1.6.0 by tag workflow stamp before this changelog file existed). See 1.6.1 entry above for the feature set.
