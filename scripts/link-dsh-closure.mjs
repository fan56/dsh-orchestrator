/**
 * Closure linker: point every `node_modules/@deepseek-ai/*` entry at a real
 * dsh install's closure.
 *
 * Why this exists: this repo (a dsh plugin) is a package that runs *inside* the installed
 * dsh CLI, and its source imports the `@deepseek-ai/*` packages (cordis,
 * dsh-settings, dsh-commands, schemastery, …). package.json pins those as
 * devDependencies at the exact versions the target host (0.3.0-rc.1, the peerDependencies floor)
 * ships, so a plain install gives a working type/test baseline — but npm
 * registry copies are still a proxy for the real thing. This script re-points
 * every `@deepseek-ai/*` entry at the *dsh closure* —
 * `$(realpath $(which dsh))/../node_modules/@deepseek-ai` — via plain
 * symlinks, so typecheck and tests run against exactly the code the host
 * ships (one `@deepseek-ai/cordis` in the type graph, cordis `declare module`
 * augmentations intact).
 *
 * The contract: ALL `@deepseek-ai/*` resolve to that single closure instance.
 * pnpm treats the resulting links as extraneous — and, as it prunes entries
 * it once managed, the links can disappear after a later install — so CI runs
 * this script after `pnpm install`, and dev machines re-run it (or use the
 * DSH_CLOSURE_DIR override) when the closure changes.
 *
 * It is a no-op (exit 0) when no global dsh install is found — the
 * devDependency pins then remain the resolution.
 *
 * Guards (2026-12-01 incident): on npm's flat global layout the closure IS
 * `<npm root -g>/@deepseek-ai` (step 3 below), and if that tree is also the
 * link target, the old loop replaced every closure entry with a symlink to
 * itself — 339 self-referential links, `require.resolve` failing with
 * ELOOP, until a full `npm install -g @deepseek-ai/dsh` restored it. The
 * script now refuses to run when the closure resolves to the same tree as
 * the scope dir (or a path inside it), and refuses a per-entry target that
 * already resolves back to its own source (the self-reference shape).
 */

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))
// Guard: this postinstall is a dev-machine convenience for THIS repo. A
// published tarball carries scripts/ but no src/, and must never touch a
// consumer's node_modules (it would delete their @deepseek-ai packages and
// replace them with symlinks into their global dsh closure). pnpm ≥10 blocks
// dependency lifecycle scripts by default, but npm would run this — exit
// silently outside the repo.
if (!existsSync(join(repoRoot, 'src'))) {
  process.exit(0)
}
const scopeDir = join(repoRoot, 'node_modules', '@deepseek-ai')

/** The global dsh package's own `node_modules/@deepseek-ai` closure dir. */
function findDshClosure() {
  // 0) Explicit override for dev/typecheck against an unreleased dsh line,
  //    e.g. a scratch closure from: npm i --prefix ~/tmp/dsh-alpha-closure @deepseek-ai/dsh@alpha
  //    DSH_CLOSURE_DIR=~/tmp/dsh-alpha-closure/node_modules/@deepseek-ai node scripts/link-dsh-closure.mjs
  const override = process.env.DSH_CLOSURE_DIR
  if (override !== undefined && override !== "") {
    const dir = realpathSync(override)
    if (existsSync(join(dir, "cordis"))) return dir
    console.warn(`[link-dsh-closure] DSH_CLOSURE_DIR=${override} lacks @deepseek-ai/cordis — ignoring override`)
  }
  // 1) Follow the `dsh` bin — the most faithful pointer to the installed CLI
  //    (`/opt/homebrew/bin/dsh` → …/lib/bin.js → pkg dir → its node_modules).
  try {
    const bin = execFileSync('which', ['dsh'], { encoding: 'utf8' }).trim()
    if (bin !== '') {
      const real = realpathSync(bin)
      const closure = join(dirname(dirname(real)), 'node_modules', '@deepseek-ai')
      if (existsSync(join(closure, 'cordis'))) return closure
    }
  } catch { /* dsh not on PATH */ }
  // 2) Fall back to the global node_modules root — the dsh package's own
  //    nested closure (what current npm produces for a global install).
  try {
    const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
    const nested = join(root, '@deepseek-ai', 'dsh', 'node_modules', '@deepseek-ai')
    if (existsSync(join(nested, 'cordis'))) return nested
    // 3) Last resort: npm's flat global layout, where dsh's @deepseek-ai/*
    //    deps are hoisted straight into <npm root -g>/@deepseek-ai next to
    //    the dsh package itself.
    const flat = join(root, '@deepseek-ai')
    if (existsSync(join(flat, 'cordis'))) return flat
  } catch { /* npm unavailable */ }
  return undefined
}

const closure = findDshClosure()
if (closure === undefined) {
  console.warn('[link-dsh-closure] global dsh not found — skipping @deepseek-ai links (dev without dsh)')
  process.exit(0)
}
// Incident guard (2026-12-01): on a flat global npm layout the closure IS
// `<npm root -g>/@deepseek-ai` itself, and `scopeDir` here is this repo's
// node_modules — normally a different tree. But when this script is pointed
// at the global install (no DSH_CLOSURE_DIR, `which dsh` resolving through
// the global package), linking closure entries one by one replaced every
// entry with a symlink to itself and the CLI lost its own dependencies until
// a reinstall. Never link a scope dir onto itself: same realpath (or the
// scope path resolving INSIDE the closure) means nothing to do.
const closureReal = realpathSync(closure)
const scopeReal = existsSync(scopeDir) ? realpathSync(scopeDir) : undefined
if (scopeReal !== undefined
    && (scopeReal === closureReal || scopeReal.startsWith(closureReal + '/'))) {
  console.warn(`[link-dsh-closure] closure IS the target scope dir (${closure}) — nothing to link`)
  process.exit(0)
}

mkdirSync(scopeDir, { recursive: true })
let linked = 0
for (const name of readdirSync(closure)) {
  const target = join(scopeDir, name)
  const source = join(closure, name)
  try {
    // Every legitimate source lives INSIDE the closure (that is what a
    // closure entry is), so "source is under the closure" is not the test.
    // The only self-reference that matters is a target that already resolves
    // back to its own source — the shape the 2026-12-01 incident left behind
    // (entry → itself, ELOOP on resolve). Replace such a link; refuse only
    // when replacing would re-create it.
    if (!existsSync(source)) {
      console.warn(`[link-dsh-closure] skipping ${name}: closure source does not exist`)
      continue
    }
    if (existsSync(target) && realpathSync(target) === realpathSync(source)) {
      console.warn(`[link-dsh-closure] skipping ${name}: target already resolves to the source — refusing self-reference`)
      continue
    }
    // Replace any existing entry (stale symlink, or a local .pnpm copy a
    // previous install created) with the closure link.
    rmSync(target, { recursive: true, force: true })
    symlinkSync(source, target, 'junction')
    linked++
  } catch (error) {
    console.warn(`[link-dsh-closure] failed to link ${name}: ${(error instanceof Error ? error.message : String(error))}`)
  }
}
console.log(`[link-dsh-closure] linked ${linked} @deepseek-ai/* packages from ${closure}`)
