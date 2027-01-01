// Serves the built game with Wrangler, as Cloudflare would, and opens every place in Chrome.
import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { chromium } from '@playwright/test'

const port = process.env.PORT ?? '8791'
const base = `http://127.0.0.1:${port}`
const server = spawn('pnpm', ['exec', 'wrangler', 'dev', '--local', '--ip', '127.0.0.1', '--port', port], { stdio: 'pipe', detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } })
let log = ''
for (const out of [server.stdout, server.stderr]) out.on('data', (d) => (log += d))

const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) process.exitCode = 1
}

let browser
try {
  const until = Date.now() + 30_000
  while (!(await fetch(base).then((r) => r.ok, () => false))) {
    if (Date.now() > until || server.exitCode !== null) throw new Error(`Wrangler did not start.\n${log}`)
    await new Promise((r) => setTimeout(r, 300))
  }
  const html = await (await fetch(base)).text()
  const script = await fetch(base + html.match(/src="([^"]+\.js)"/)[1])
  check(script.headers.get('cache-control')?.includes('immutable'), 'built files are cached for good')
  check((await fetch(`${base}/people/man.bin`)).headers.get('cache-control')?.includes('must-revalidate'), 'models are checked for changes')
  const lost = await fetch(`${base}/nowhere`)
  check(lost.status === 404 && (await lost.text()).includes('Nothing but water'), 'an unknown address gets the 404 page')

  browser = await chromium.launch({ channel: 'chrome', headless: false })
  for (const site of readdirSync('public/sites', { withFileTypes: true }).filter((d) => d.isDirectory())) {
    const page = await browser.newPage()
    const wrong = []
    page.on('pageerror', (e) => wrong.push(e.message))
    page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()))
    page.on('response', (r) => r.status() >= 400 && wrong.push(`${r.status()} ${r.url()}`))
    await page.goto(`${base}/?site=${site.name}`)
    const open = await page.waitForSelector('canvas.ready', { timeout: 45_000 }).then(() => true, () => false)
    await page.waitForTimeout(2500)
    check(open && !wrong.length, `${site.name} opens${wrong.length ? `: ${wrong.slice(0, 3).join(' | ')}` : ''}`)
    await page.close()
  }
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await browser?.close()
  try { process.kill(-server.pid) } catch {}
}
