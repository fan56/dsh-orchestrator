# CI and release

Both pipelines live in `.github/workflows/` and run on `ubuntu-latest` with Node 22 and pnpm 10.

## CI — [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)

Runs on every push to `master` and every pull request:

- install dependencies from the committed lockfile (`pnpm install --frozen-lockfile`);
- install a DSH CLI into a scratch prefix, resolving the newest of the `latest` and `next` dist-tags (never `alpha`), with every `@deepseek-ai/*` range pinned to that version's own closure — if a publish wave is incomplete it falls back to the other tag;
- link the peer `@deepseek-ai/*` packages to the installed host with `scripts/link-dsh-closure.mjs`;
- `pnpm build && pnpm check` (tsc), then `pnpm test`;
- `scripts/smoke-boot.mjs`: boot a real DSH host against a scratch profile.

`pnpm-lock.yaml` is committed and must be regenerated in the same commit as any `package.json` change — CI installs frozen and fails fast otherwise.

## Release — [`.github/workflows/release.yml`](../.github/workflows/release.yml)

Triggered by pushing a `v*` tag. Only the upstream repository (`fan56/dsh-orchestrator`) publishes; forks skip the job.

- Gate first: same build, check, test and boot smoke as CI.
- `package.json` is stamped to the tag version (`npm version --allow-same-version`), so a patch release needs no version-bump commit.
- Since 0.7.0 the published tarball excludes the compiled tests: `files` lists `lib` but also `"!lib/test"`, so the package ships only the plugin. Tests still build and run in the gate; they are just not packed.
- Publish to npm with provenance (`id-token: write`). The dist-tag follows the tag: `vX.Y.Z` → `latest`, `vX.Y.Z-rc.N` → `next`, `vX.Y.Z-alpha.N` → `alpha`.
- Publish is idempotent: an already-published version warns and skips instead of failing, and a 403/404 whose write may have landed is degraded to a warning.
- The release is only accepted once `npm view` sees the version (retried for ~5 minutes), because a green publish exit code is not proof.
- A GitHub Release is created from the annotated tag message; an existing release is left untouched.

## Development shortcuts

`scripts/link-dsh-closure.mjs` links the peer `@deepseek-ai/*` packages to the installed dsh CLI's own closure, so a local checkout runs against the host you actually have.
