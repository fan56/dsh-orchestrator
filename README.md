# @aiwayds/dsh-orchestrator

Scaffold for a DSH **virtual orchestrator LLM provider**: a Host plugin that
registers the route `dsh-orchestrator` and exposes one selectable model
`orchestrator / Orchestrator`. At this stage `stream()` is a **passthrough** to
the configured planner route; the planner → executor → review loop is not
implemented yet.

## Layout

- `cordis.patch.yml` — bundle patch; inserts the Host row with `inject: [llm]`.
- `src/config.ts` — static `.volatile()` config schema (planner/executor route +
  effort, step caps, fail threshold, review rounds, interjection toggle).
- `src/index.ts` — `LlmAdapter` registration, catalog, model resolution and
  guarded passthrough stream.
- `docs/research/` — copied research reports: `agy-orchestrator.md`,
  `dsh-virtual-provider.md`.

## Build and typecheck

```sh
pnpm install          # .npmrc disables auto-install-peers: only typescript is installed
pnpm build            # tsc -p tsconfig.json -> lib/
pnpm typecheck        # tsc --noEmit -p tsconfig.json
```

`.npmrc` is required because pnpm otherwise auto-installs the optional
`@deepseek-ai` peers as physical copies, which the link-closure redline forbids.
After any fresh install, re-create the symlink described below.

## Host type closure (do not vendor)

`@deepseek-ai/*` are **peer** packages supplied by the running DSH. A physical
`node_modules/@deepseek-ai` copy would create a second cordis instance and break
the host's `declare module` augmentations. For local typechecking, symlink the
scope to the global host closure resolved from the `dsh` bin (as the
`link-dsh-closure` pattern in sibling plugins does):

```sh
mkdir -p node_modules
ln -s "$(dirname "$(dirname "$(realpath "$(which dsh)")")")/node_modules/@deepseek-ai" \
  node_modules/@deepseek-ai
```

On this machine that target is
`/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai`
(DSH 0.2.2-rc.5). The symlink is untracked (`.gitignore`), and no files were
installed into or changed under `~/.dsh`.

## Link-deploy (documented, NOT executed for this ticket)

The DSH guide `docs/user/develop/basic/publish.md` ("Install into a profile")
prescribes a pnpm link of the local checkout into a profile:

```sh
dsh plugin --profile desktop add ~/github/dsh-orchestrator
```

(From `~/github` the equivalent spelling is
`dsh plugin --profile desktop add ./dsh-orchestrator`.) This would modify the
desktop profile and was deliberately not run.

## Known limitations

- No orchestration loop, config page, locale/icon assets, or tests yet.
- Planner/executor provider + model default to `''` and must be configured
  before the passthrough route is usable; `effort` and the numeric limits are
  declared for the future loop.
- Runtime behavior (picker entry, streaming, recursion guard) has not been
  exercised in a live profile.
