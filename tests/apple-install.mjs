import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
// Validate the packaged web application in WebKit. Supply the ZIP (or its dist folder)
// as the first argument, and optionally an older package as the second to check upgrades.
// This runs on loopback. It cannot certify a native installation or a physical Apple Pencil.
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { devices, webkit } from 'playwright'
import { unzipSync } from 'fflate'
import { createReaderServer } from '../server/index.mjs'

const temporary = '.verify/apple-install'
mkdirSync(temporary, { recursive: true })
function assets(input) {
  if (!input.endsWith('.zip')) return resolve(input)
  const body = readFileSync(input)
  const entries = unzipSync(body, { filter: ({ name }) => /(^|\/)index\.html$/.test(name) })
  const root =
    Object.keys(entries).find((key) =>
      new TextDecoder().decode(entries[key]).includes('<title>latice</title>'),
    ) || Object.keys(entries).find((key) => key.endsWith('/dist/index.html'))
  assert(root, 'no packaged web entry point')
  const prefix = root.slice(0, -'index.html'.length)
  const tree = unzipSync(body, { filter: ({ name }) => name.startsWith(prefix) })
  const dest = mkdtempSync(join(temporary, 'archive-'))
  for (const [key, data] of Object.entries(tree)) {
    if (!key.startsWith(prefix) || key.endsWith('/')) continue
    const file = key.slice(prefix.length)
    assert(!/[\\:]/.test(file) && file.split('/').every((v) => v && v !== '.' && v !== '..'))
    const path = join(dest, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, data)
  }
  return dest
}
const target = assets(process.argv[2] || 'dist')
const previous = process.argv[3] ? assets(process.argv[3]) : undefined
const shell = JSON.parse(readFileSync(join(target, 'manifest.webmanifest'), 'utf8'))
assert.equal(shell.name, 'latice')
assert.equal(shell.display, 'standalone')
assert.equal(shell.scope, '/')
assert.equal(shell.start_url, '/')
for (const icon of shell.icons) {
  const body = readFileSync(join(target, icon.src))
  assert.equal(body.subarray(1, 4).toString(), 'PNG')
  assert.equal(body.readUInt32BE(16) + 'x' + body.readUInt32BE(20), icon.sizes)
}
const files = [
  '/fonts/faces.css',
  '/fonts/noto-serif-sc.woff2',
  '/fonts/source-serif-4.woff2',
  '/manifest.webmanifest',
  ...shell.icons.map((i) => i.src),
  ...readdirSync(join(target, 'books'))
    .filter((name) => name.endsWith('.epub'))
    .map((n) => '/books/' + n),
]
const browser = await webkit.launch()
let active
// Change the build behind one stable origin to model an in-place upgrade.
const server = createServer((req, res) => {
  if (req.url === '/?transient') {
    res.writeHead(503)
    res.end()
    return
  }
  active.emit('request', req, res)
})
let base
async function serve(dir) {
  const before = active
  active = createReaderServer({
    distDir: dir,
    dataDir: join(temporary, 'db-' + process.pid),
    localOnly: true,
  })
  if (before) {
    before.close()
    return
  }
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = 'http://127.0.0.1:' + server.address().port
}
const errors = []
async function newPage(name) {
  const context = await browser.newContext({
    ...devices[name],
    locale: 'zh-CN',
    reducedMotion: 'reduce',
    deviceScaleFactor: 1,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(base + '/')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  return page
}
async function cachePaths(page) {
  return page.evaluate(async () => {
    const result = []
    for (const k of await caches.keys()) {
      if (k.startsWith('moyu-reader-'))
        for (const req of await (await caches.open(k)).keys()) {
          const u = new URL(req.url)
          if (u.origin !== location.origin || u.search || u.pathname.startsWith('/api/'))
            throw Error('private or foreign data was cached')
          result.push(u.pathname)
        }
    }
    return result
  })
}
try {
  await serve(target)
  const p = await newPage('iPhone 15 Pro')
  assert.equal(await p.locator('link[rel=apple-touch-icon]').getAttribute('href'), '/latice-192.png')
  assert.equal(await p.locator('meta[name=apple-mobile-web-app-capable]').getAttribute('content'), 'yes')
  await p.evaluate(() => fetch('/api/network'))
  const cached = await cachePaths(p)
  assert.deepEqual(
    files.filter((f) => !cached.includes(f)),
    [],
    'files missing from the offline shell',
  )
  assert.equal(
    (await p.goto(base + '/?transient')).status(),
    200,
    'navigation fallback during a server error',
  )
  await p.locator('.book-body').first().waitFor()
  await p.context().setOffline(true)
  await p.goto(base + '/index.html?quick=note')
  const input = p.locator('.quick-note textarea')
  await input.fill('旅途摘记\n- [ ] 重读本章')
  await p.keyboard.press('Meta+Enter')
  await p.locator('.quick-note').waitFor({ state: 'detached' })
  await p.goto(base + '/?quick=marks')
  await p.getByRole('checkbox', { name: '重读本章' }).tap()
  await p.locator('.nb-meta').filter({ hasText: '1/1' }).waitFor()
  await p.reload()
  await p.locator('.nb-meta').filter({ hasText: '1/1' }).waitFor()
  await p.goto(base + '/')
  await p.locator('.book-body[title="山海经"]').tap()
  await p.locator('article').waitFor()
  assert.deepEqual(
    await p.evaluate(async () =>
      Promise.all(
        ['Noto Serif SC', 'Source Serif 4'].map(async (f) => {
          const loaded = await document.fonts.load('20px "' + f + '"')
          return loaded.some((font) => font.status === 'loaded')
        }),
      ),
    ),
    [true, true],
  )
  console.log(
    'iPhone WebKit: PWA metadata, ' +
      cached.length +
      ' cached resources, offline index, shortcut, checklist, fonts and first use of a sample EPUB passed',
  )
  const parts = readdirSync(join(target, 'pdfjs'), { recursive: true })
    .filter((f) => /\.(ttf|pfb|bcmap|wasm|js|icc)$/i.test(f))
    .map((name) => '/pdfjs/' + name.replaceAll('\\', '/'))
  assert(parts.length > 0, 'no PDF.js resources')
  const checks = await p.evaluate(async (paths) => {
    const results = []
    for (const path of paths) {
      const r = await fetch(path)
      if (!r.ok) throw Error('cannot load ' + path)
      const hash = await crypto.subtle.digest('SHA-256', await r.arrayBuffer())
      results.push({
        path,
        type: r.headers.get('content-type')?.split(';')[0],
        digest: Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join(''),
      })
    }
    return results
  }, parts)
  for (const { path, type, digest } of checks) {
    const expected =
      { ttf: 'font/ttf', wasm: 'application/wasm', js: 'text/javascript' }[path.split('.').at(-1)] ||
      'application/octet-stream'
    assert.equal(type, expected, path + ' MIME')
    assert.equal(
      digest,
      createHash('sha256')
        .update(readFileSync(join(target, path)))
        .digest('hex'),
      path + ' data',
    )
  }
  console.log(
    'Offline PDF.js: ' +
      checks.length +
      ' binary, CMap, font, JS and WASM responses have exact bytes and MIME',
  )
  await p.context().close()
  const locker = await newPage('iPad Pro 11')
  const pad = await locker.context().newPage()
  pad.on('pageerror', (e) => errors.push(e.message))
  pad.setDefaultTimeout(15000)
  // Hold a competing transaction through the first paint. The pen must not accept
  // strokes until the draft has finished loading; otherwise the first stroke is lost.
  await locker.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('moyu-drafts')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const store = db.transaction('drafts', 'readwrite').objectStore('drafts')
    window.holding = true
    const start = Date.now()
    function hold() {
      if (window.holding && Date.now() - start < 10000) store.get('slow-test').onsuccess = hold
      else db.close()
    }
    hold()
  })
  await pad.context().setOffline(true)
  await pad.goto(base + '/?quick=ink')
  await pad.locator('.quick-note textarea[readonly]').waitFor()
  assert.equal(
    await pad.locator('.ink-canvas').count(),
    0,
    'canvas accepts strokes before the existing draft has loaded',
  )
  await locker.evaluate(() => {
    window.holding = false
  })
  await pad.locator('.quick-note textarea:not([readonly])').waitFor()
  await pad.locator('.ink-canvas').tap()
  await pad.getByText(/1 笔/).waitFor()
  await pad.locator('.quick-note textarea').fill('离线图文笔记')
  await pad.locator('.quick-note input[type=file]').setInputFiles(join(target, 'latice-192.png'))
  await pad.getByRole('button', { name: '查看图片 1' }).waitFor()
  await pad.locator('.quick-note textarea').press('Meta+Enter')
  await pad.locator('.quick-note').waitFor({ state: 'detached' })
  await pad.goto(base + '/?quick=marks')
  await pad.locator('.ink-thumb').waitFor()
  await pad.getByRole('button', { name: '查看图片 1' }).tap()
  await pad.getByRole('button', { name: '关闭图片' }).tap()
  await pad.setViewportSize({ width: 507, height: 834 })
  await pad.waitForTimeout(130)
  assert(await pad.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(
    'iPad WebKit: slow draft, first touch stroke, offline photo, save/reopen and split width passed',
  )
  await pad.context().close()
  if (previous) {
    await serve(previous)
    const old = await newPage('Desktop Safari')
    await old.locator('.book-body').first().waitFor()
    await old.keyboard.press('n')
    await old.locator('.quick-note textarea').fill('升级前保存的笔记')
    await old.keyboard.press('Meta+Enter')
    await old.locator('.quick-note').waitFor({ state: 'detached' })
    const prior = await cachePaths(old)
    const oldPdf = prior.find((path) => /^\/assets\/pdf-[^/]+\.js$/.test(path))
    await serve(target)
    await old.evaluate(async () => {
      const original = navigator.serviceWorker.controller
      const worker = await navigator.serviceWorker.getRegistration()
      await worker.update()
      if (original !== navigator.serviceWorker.controller) return
      await new Promise((resolve, reject) => {
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true })
        setTimeout(() => reject(Error('controller did not switch during update')), 20000)
      })
    })
    await old.context().setOffline(true)
    if (oldPdf)
      assert(
        await old.evaluate(async (path) => (await fetch(path)).ok, oldPdf),
        'previous tab cannot fetch its existing PDF chunk',
      )
    await old.goto(base + '/?quick=marks')
    assert.equal(await old.title(), 'latice')
    await old.locator('.mk-content').filter({ hasText: '升级前保存的笔记' }).waitFor()
    console.log('Safari WebKit: service-worker upgrade, old PDF asset and note retention passed')
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  active?.close()
  server?.closeAllConnections()
  server?.close()
}
