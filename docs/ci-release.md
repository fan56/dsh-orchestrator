# CI and release

Both pipelines live in `.github/workflows/` and run on `ubuntu-latest` with Node 24 (`^24.22.3 || >=26.13.1`) and pnpm 10.

## CI — [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)

Runs on every push to `master` and every pull request:

- install dependencies from the committed lockfile (`pnpm install --frozen-lockfile`);
- install a DSH CLI into a scratch prefix, pinned to the explicit `SUPPORTED` host version constant (never floated across dist-tags), with every `@deepseek-ai/*` range pinned to that version's own closure;
- link the peer `@deepseek-ai/*` packages to the installed host with `scripts/link-dsh-closure.mjs`;
- `pnpm build && pnpm check` (tsc), then `pnpm test` (including `client-host-contract.test.ts` against the real linked host closure);
- `scripts/smoke-boot.mjs`: boot a real DSH host against a scratch profile;
- `scripts/smoke-web-ui.mjs` (`pnpm smoke:web`): boot a real `dsh web` scratch profile (`dsh-base` + `dsh-web-app` + `dsh-orchestrator`), open it in headless Chrome over CDP, open the Orchestrator panel, and assert the Planner/Executor Provider dropdowns populate without `catalogError`.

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

## Host upgrade checklist

When bumping `SUPPORTED` in `.github/workflows/ci.yml` and `.github/workflows/release.yml` (and `peerDependencies` / `devDependencies` in `package.json`), **`tsc` + `smoke-boot.mjs` alone do not catch browser-bundle drift** (`client/index.js` is plain JS outside TypeScript and `smoke-boot.mjs` only boots the Node host without a UI plugin). Complete all checks below in the same PR:

1. **Audit untyped browser surfaces in `client/index.js`**:
   - every `remote.<ns>` entry in `inject` and every `remote.<ns>.<method>` call against the target host's `@deepseek-ai/dsh-api-remotes` mounts (`models.catalog` vs `session.modelCatalog`, etc.);
   - every `ctx.remote.$on(...)` event against `API_REMOTE_FORWARDED_EVENTS`;
   - every `ctx.slots.inject(...)` slot name and `configForms` / `uiConversation` contract.
2. **Run tests against the target closure**: link the new `dsh` closure (`node scripts/link-dsh-closure.mjs`), then run `pnpm build && pnpm check && pnpm test` — confirm `src/test/client-host-contract.test.ts` runs and passes with zero skips.
3. **Real UI verification (`pnpm smoke:web` + Desktop check)**: run `node scripts/smoke-web-ui.mjs` (also gated in CI) and verify the plugin settings page in the target Desktop build populates the Planner/Executor Provider and Model pickers without `catalogError` before tagging.
