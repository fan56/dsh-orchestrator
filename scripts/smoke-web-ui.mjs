#!/usr/bin/env node
/**
 * Real Web UI smoke: boots a scratch `dsh` profile with `dsh-web-app` +
 * `@aiwayds/dsh-orchestrator`, opens the served Web UI in headless Chrome over
 * raw CDP (zero npm test dependencies), navigates to the Orchestrator sidebar
 * panel, and verifies that the Planner/Executor Provider dropdowns populate
 * from the real host `remote.models.catalog()` without `catalogError`.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(await readFile(path.join(repoRoot, 'package.json'), 'utf8'))
const ownName = pkg.name

function findChrome() {
  const candidates = []
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)
  for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    try {
      const resolved = execFileSync('which', [bin], { encoding: 'utf8' }).trim()
      if (resolved) candidates.push(resolved)
    } catch { /* not on PATH */ }
  }
  candidates.push(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  )
  const abBrowsers = path.join(homedir(), '.agent-browser', 'browsers')
  if (existsSync(abBrowsers)) {
    for (const dir of readdirSync(abBrowsers).sort().reverse()) {
      candidates.push(
        path.join(abBrowsers, dir, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
        path.join(abBrowsers, dir, 'chrome-linux64', 'chrome'),
      )
    }
  }
  return candidates.find(candidate => existsSync(candidate))
}

function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
  return new Promise((resolve) => {
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      resolve()
    }
    child.once('close', done)
    try { child.kill('SIGTERM') } catch { done(); return }
    const killTimer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch { /* already gone */ }
      done()
    }, 1500)
    if (typeof killTimer.unref === 'function') killTimer.unref()
  })
}

async function openCdpPage(chromeBin, userDataDir) {
  const chrome = spawn(chromeBin, [
    '--headless=new',
    '--window-size=1440,900',
    '--remote-debugging-port=0',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] })

  let chromeErr = ''
  const cdpUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Chrome did not expose DevTools within 15s:\n${chromeErr}`))
    }, 15000)
    chrome.stderr.setEncoding('utf8')
    chrome.stderr.on('data', (chunk) => {
      chromeErr += chunk
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(chromeErr)
      if (match) {
        clearTimeout(timer)
        resolve(match[1])
      }
    })
    chrome.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`Chrome exited early (${code}):\n${chromeErr}`))
    })
  })

  const cdpPort = new URL(cdpUrl).port
  let pageWsUrl
  const deadline = Date.now() + 10000
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`)
      if (res.ok) {
        const targets = await res.json()
        const page = Array.isArray(targets) ? targets.find(t => t.type === 'page' && t.webSocketDebuggerUrl) : undefined
        if (page) {
          pageWsUrl = page.webSocketDebuggerUrl
          break
        }
      }
    } catch { /* retry until CDP HTTP is ready */ }
    await delay(100)
  }
  if (!pageWsUrl) throw new Error('Chrome CDP exposed no page target')

  const ws = new WebSocket(pageWsUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true })
    ws.addEventListener('error', (event) => reject(new Error(`CDP WebSocket error: ${event.message ?? 'unknown'}`)), { once: true })
  })

  let nextId = 1
  const pending = new Map()
  const exceptions = []
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(String(event.data))
    if (msg.id !== undefined && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`))
      else resolve(msg.result)
      return
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const details = msg.params?.exceptionDetails
      const text = details?.exception?.description || details?.text || 'uncaught exception'
      exceptions.push(String(text))
    }
  })

  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })

  return { chrome, ws, call, exceptions }
}

const chromeBin = findChrome()
if (!chromeBin) {
  console.error('smoke-web-ui: FAIL — no Chrome/Chromium binary found (set CHROME_PATH)')
  process.exit(1)
}

const work = mkdtempSync(path.join(tmpdir(), 'dsh-orchestrator-web-smoke-'))
const home = path.join(work, 'dsh-home')
const profile = path.join(home, 'profiles', 'smoke-web')
const chromeProfile = path.join(work, 'chrome-profile')
mkdirSync(profile, { recursive: true })
mkdirSync(chromeProfile, { recursive: true })

function fail(message, detail = '') {
  console.error(`smoke-web-ui: FAIL — ${message}`)
  if (detail) console.error(detail.split('\n').slice(0, 40).join('\n'))
  console.error(`smoke-web-ui: scratch kept at ${work}`)
  process.exitCode = 1
}

let dshProc
let cdp

try {
  const build = spawnSync('pnpm', ['build'], { cwd: repoRoot, encoding: 'utf8' })
  if (build.status !== 0 || build.error) {
    fail('pnpm build failed', `${build.stdout}\n${build.stderr}`)
    process.exit(1)
  }

  const pack = spawnSync('npm', ['pack', '--pack-destination', work], { cwd: repoRoot, encoding: 'utf8' })
  if (pack.status !== 0 || pack.error) {
    fail('npm pack failed', `${pack.stdout}\n${pack.stderr}`)
    process.exit(1)
  }
  const tarball = path.join(work, pack.stdout.trim().split('\n').at(-1))

  writeFileSync(path.join(profile, 'cordis.yml'), '# dsh profile root\n[]\n')
  writeFileSync(path.join(profile, 'cordis.patch.yml'), '# scratch web smoke profile\n[]\n')
  writeFileSync(path.join(profile, 'pnpm-workspace.yaml'), 'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n')
  writeFileSync(path.join(profile, 'package.json'), JSON.stringify({
    name: 'dsh-profile-smoke-web',
    private: true,
    dependencies: {
      [ownName]: `file:${tarball}`,
    },
    dsh: {
      profile: {
        bundles: [
          '@deepseek-ai/dsh-base',
          '@deepseek-ai/dsh-web-app',
          ownName,
        ],
      },
    },
  }, null, 2) + '\n')

  const install = spawnSync('pnpm', ['install'], { cwd: profile, encoding: 'utf8' })
  if (install.status !== 0 || install.error) {
    fail('pnpm install in scratch web profile failed', `${install.stdout}\n${install.stderr}`)
    process.exit(1)
  }

  const dshEnv = {
    ...process.env,
    DSH_HOME: home,
    DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY || 'sk-smoke-dummy',
  }

  dshProc = spawn('dsh', ['--profile', 'smoke-web', '--no-open', '--host', '127.0.0.1', '--port', '0'], {
    cwd: profile,
    env: dshEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  let dshOut = ''
  let dshErr = ''
  const webUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`dsh web did not print a local URL within 45s.\nstdout:\n${dshOut}\nstderr:\n${dshErr}`))
    }, 45000)
    const inspect = () => {
      const match = /https?:\/\/127\.0\.0\.1:\d+\S*/.exec(`${dshOut}\n${dshErr}`)
      if (match) {
        clearTimeout(timer)
        resolve(match[0])
      }
    }
    dshProc.stdout.setEncoding('utf8')
    dshProc.stderr.setEncoding('utf8')
    dshProc.stdout.on('data', (chunk) => { dshOut += chunk; inspect() })
    dshProc.stderr.on('data', (chunk) => { dshErr += chunk; inspect() })
    dshProc.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`dsh web exited early (${code}).\nstdout:\n${dshOut}\nstderr:\n${dshErr}`))
    })
  })

  cdp = await openCdpPage(chromeBin, chromeProfile)
  await cdp.call('Page.enable')
  await cdp.call('Runtime.enable')
  await cdp.call('Page.navigate', { url: webUrl })

  const probeExpr = `(() => {
    const panel = document.querySelector('[data-orchestrator-panel]')
    if (!panel) {
      const entries = [...document.querySelectorAll('button, [role="button"], [role="tab"], [role="listitem"], a')]
      const labelOf = el => (el.getAttribute('aria-label') || el.textContent || '').trim()
      const target = entries.find(el => labelOf(el) === 'Orchestrator')
      if (target) {
        target.click()
        return { state: 'clicked_nav' }
      }
      const openSidebar = entries.find(el => /open sidebar|打开侧边栏/i.test(el.getAttribute('aria-label') || ''))
      if (openSidebar) {
        openSidebar.click()
        return { state: 'clicked_open_sidebar' }
      }
      return { state: 'waiting_nav', buttonSample: entries.slice(0, 15).map(labelOf).filter(Boolean) }
    }
    const text = panel.textContent || ''
    if (text.includes('模型目录读取失败') || text.includes('The model catalog failed to load')) {
      return { state: 'catalog_error', text: text.slice(0, 400) }
    }
    const planner = panel.querySelector('select[data-field="planner.provider"]')
    const executor = panel.querySelector('select[data-field="executor.provider"]')
    if (!planner || !executor) {
      return { state: 'waiting_selects', text: text.slice(0, 300) }
    }
    const plannerOptions = [...planner.options].map(o => o.value).filter(Boolean)
    const executorOptions = [...executor.options].map(o => o.value).filter(Boolean)
    if (plannerOptions.length === 0 || executorOptions.length === 0) {
      return { state: 'waiting_options', text: text.slice(0, 300) }
    }
    return { state: 'ok', plannerOptions, executorOptions }
  })()`

  let lastProbe = { state: 'init' }
  const deadline = Date.now() + 35000
  while (Date.now() < deadline) {
    const evalRes = await cdp.call('Runtime.evaluate', { expression: probeExpr, returnByValue: true })
    if (evalRes?.result?.value) {
      lastProbe = evalRes.result.value
      if (lastProbe.state === 'ok' || lastProbe.state === 'catalog_error') break
    }
    await delay(300)
  }

  const relevantExceptions = cdp.exceptions.filter(msg => /dsh-orchestrator|modelCatalog|remote\.models/i.test(msg))
  if (relevantExceptions.length > 0) {
    fail('uncaught browser exception in dsh-orchestrator', relevantExceptions.join('\n---\n'))
  } else if (lastProbe.state !== 'ok') {
    fail(
      `Orchestrator panel did not populate provider dropdowns (last state: ${lastProbe.state})`,
      JSON.stringify({ lastProbe, exceptions: cdp.exceptions, dshOutTail: dshOut.slice(-800), dshErrTail: dshErr.slice(-800) }, null, 2),
    )
  } else {
    console.log(`smoke-web-ui: OK (url=${webUrl}, planner=${lastProbe.plannerOptions.join(',')}, executor=${lastProbe.executorOptions.join(',')})`)
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
} finally {
  if (cdp?.ws) {
    try { cdp.ws.close() } catch { /* ignore */ }
  }
  await Promise.all([
    stopChild(cdp?.chrome),
    stopChild(dshProc),
  ])
  if (!process.exitCode) {
    rmSync(work, { recursive: true, force: true })
  }
}
