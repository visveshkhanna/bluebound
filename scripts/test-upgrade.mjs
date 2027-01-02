import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'

const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json',
  svg: 'image/svg+xml', webmanifest: 'application/manifest+json', webp: 'image/webp', png: 'image/png' }

export async function upgrade(browser, check) {
  const next = mkdtempSync(join(tmpdir(), 'bluebound-upgrade-'))
  let root = 'dist'
  let broken = ''
  const requests = []
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname
    const file = join(root, path === '/' ? 'index.html' : path)
    requests.push(path)
    if (path === broken) return res.destroy()
    if (!existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Type': types[file.split('.').pop()] ?? 'application/octet-stream', 'Cache-Control': 'no-store' })
    res.end(readFileSync(file))
  })
  const context = await browser.newContext()
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const origin = 'http://127.0.0.1:' + server.address().port
    const page = await context.newPage()
    page.setDefaultTimeout(90000)
    const explore = page.getByText('Explore', { exact: true })
    const row = page.locator('.destination').filter({ hasText: 'Waimea Bay' })
    await page.goto(origin + '/?site=hanauma-bay')
    await explore.click()
    await page.getByLabel(/On device/).first().waitFor()
    broken = '/sites/waimea-bay/height.dat'
    await row.getByLabel(/Download ·/).click()
    await row.getByLabel(/Retry/).waitFor({ timeout: 12000 })
    const count = () => page.evaluate(async () => {
      const cache = await caches.open('bluebound-offline-content')
      return (await cache.keys()).filter(r => r.url.includes('/sites/waimea-bay/')).length
    })
    check(requests.includes(broken) && await count() === 0, 'interrupted place download rolls back')
    broken = ''
    const devtools = await context.newCDPSession(page)
    await devtools.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 1 })
    await row.getByLabel(/Retry/).click()
    await row.getByLabel(/Retry/).waitFor({ timeout: 12000 })
    check(await count() === 0, 'full storage does not mark a place as saved')
    await devtools.send('Storage.overrideQuotaForOrigin', { origin })
    await row.getByLabel(/Retry/).click()
    await row.getByLabel(/On device/).waitFor()
    await page.reload()
    await page.getByText('Walk in', { exact: true }).click()
    await page.locator('.hud').waitFor()

    await build({ logLevel: 'error', build: { outDir: next }, plugins: [{
      name: 'upgrade-fixture',
      transformIndexHtml(html) { return html.replace('<html lang="en">', '<html lang="en" data-release="second">') },
      transform(code, id) {
        if (id.endsWith('/src/main.ts')) return code + '\ndocument.documentElement.dataset.code = "second"'
      },
    }] })
    root = next
    const preview = await browser.newPage()
    try {
      preview.setDefaultTimeout(60000)
      await preview.goto(origin + '/?site=hanauma-bay')
      await preview.getByText('Explore', { exact: true }).click()
      check(!await preview.locator('.download').count(), 'plain Vite build hides offline controls')
      const field = preview.getByRole('searchbox')
      await field.fill('whale')
      await preview.locator('.explore .primary').filter({ hasText: 'Travel to' }).waitFor()
      await field.press('ArrowDown')
      check(await preview.locator('.place:focus').getAttribute('data-site') === 'waimea-bay', 'search selects the matching place and moves focus')
      await preview.keyboard.press('Escape')
      check(await field.inputValue() === '' && await field.isVisible(), 'Escape clears the field first')
      await field.press('Tab')
      await preview.keyboard.press('Enter')
      await preview.keyboard.press('Enter')
      check(await preview.locator('.pins button:focus').getAttribute('data-site', { timeout: 2500 }).catch(() => null) === 'waimea-bay', 'zoom keeps the selected pin in focus')
      await preview.keyboard.press('Escape')
      await preview.getByText('Explore', { exact: true }).waitFor()
    } finally {
      await preview.close()
    }
    const site = join(next, 'sites/hanauma-bay/site.json')
    const data = JSON.parse(readFileSync(site, 'utf8'))
    writeFileSync(site, JSON.stringify({ ...data, name: 'Updated bay' }))
    execFileSync(process.execPath, ['scripts/offline.mjs', next])
    requests.length = 0
    const update = () => page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready
      await reg.update()
      if (reg.installing) await new Promise(resolve => {
        const worker = reg.installing
        worker.onstatechange = () => {
          if (worker.state === 'installed' || worker.state === 'redundant') resolve()
        }
      })
      return !!reg.waiting
    })
    broken = '/'
    check(!await update(), 'broken network keeps the working build active')
    broken = ''
    check(await update(), 'second build installs while swimming')
    check(await page.locator('.hud').isVisible() && !await page.locator('html').getAttribute('data-release'), 'an update never interrupts play')
    check(!requests.some(path => /^\/(sites|ground|people|life)\//.test(path)), 'install reuses unchanged assets and defers place downloads')
    let loads = 0
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) loads++ })
    await page.reload()
    await explore.waitFor()
    check(loads === 2 && await page.locator('html').getAttribute('data-release') === 'second' &&
      await page.locator('html').getAttribute('data-code') === 'second' && await page.locator('.where strong').first().innerText() === 'Updated bay',
    'ordinary reload applies the waiting build once, including the changed place')
    await explore.click()
    await row.getByLabel(/On device/).waitFor()
    check(requests.includes('/sites/hanauma-bay/site.json') && !requests.some(path => path.endsWith('height.dat')), 'only changed survey data is fetched')

    const second = await context.newPage()
    await second.goto(origin + '/reset.html')
    root = 'dist'
    check(await update(), 'another update can wait')
    await page.reload()
    const apply = page.getByRole('button', { name: 'Apply update' })
    await apply.waitFor()
    await apply.click()
    await page.getByText(/Close other Bluebound tabs, then/).waitFor()
    check(await page.locator('html').getAttribute('data-release') === 'second', 'other open tabs prevent switching')
    await second.close()
    await apply.click()
    await page.locator('html:not([data-release])').waitFor({ state: 'attached', timeout: 12000 })
    await explore.waitFor()
    check(true, 'the menu applies an update after the other tab closes')
  } finally {
    await context.close()
    server.close()
    rmSync(next, { recursive: true, force: true })
  }
}
