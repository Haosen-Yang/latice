// node tests/android.mjs [assets-directory] or --apk [path/to/latice-Android.apk]
// Serve only the files shipped to the WebView, without the desktop HTTP server.
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { unzipSync } from 'fflate'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chromium, devices } from 'playwright'

const [target, file] = process.argv.slice(2)
const apk = target === '--apk' ? file || 'latice-Android.apk' : target?.endsWith('.apk') ? target : undefined
const prefix = 'assets/www/'
const files =
  apk &&
  unzipSync(await readFile(apk), {
    filter: (entry) => entry.name === 'classes.dex' || entry.name.startsWith(prefix),
  })
const base = resolve(apk || !target ? '.verify/android-build/assets/www' : target)
const origin = 'https://appassets.androidplatform.net'
// Keep the HTML policy identical to the one delivered by WebViewClient.
const activity = await readFile('android/src/app/latice/reader/MainActivity.java', 'utf8')
const policy = activity
  .match(/headers\.put\("Content-Security-Policy",\s*([\s\S]+?)\);/)[1]
  .split(/\s*\+\s*/)
  .map((part) => JSON.parse(part))
  .join('')
if (files) {
  assert(Buffer.from(files['classes.dex']).includes(policy), 'Packaged WebView policy differs from source')
}
const types = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.epub': 'application/epub+zip',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
}
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
const context = await browser.newContext({
  ...devices['Pixel 7'],
  locale: 'zh-CN',
  viewport: { width: 360, height: 800 },
  reducedMotion: 'reduce',
})
const page = await context.newPage()
page.setDefaultTimeout(8000)
const errors = []
const workers = []
page.on('worker', (worker) => workers.push(worker.url()))
page.on('console', (message) => {
  if (/Content Security Policy|Setting up fake worker/i.test(message.text())) errors.push(message.text())
})
page.on('pageerror', (e) => errors.push(e.message))
page.on('download', (file) => errors.push('Unexpected browser download ' + file.suggestedFilename()))
await context.route('**/*', async (route) => {
  const url = new URL(route.request().url())
  if (['blob:', 'data:'].includes(url.protocol)) return route.continue()
  const name = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'
  const path = resolve(base, name)
  if (url.origin !== origin || !path.startsWith(base + sep) || name.startsWith('api/')) {
    errors.push('Unexpected request ' + url.href)
    return route.abort()
  }
  try {
    const body = files ? Buffer.from(files[prefix + name]) : await readFile(path)
    const headers = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }
    if (name.endsWith('.html')) headers['Content-Security-Policy'] = policy
    await route.fulfill({
      body,
      headers,
      contentType: types[extname(path)] || 'application/octet-stream',
    })
  } catch {
    errors.push('Missing ' + name)
    await route.fulfill({ status: 404 })
  }
})
await page.addInitScript(() => {
  window.LaticeReading = {
    apply(...args) {
      window.controls = args
    },
  }
  window.exports = []
  let current
  window.LaticeFiles = {
    begin(name, size) {
      if (current || !name || !Number.isSafeInteger(size) || size < 1) return false
      current = { name, size, data: '' }
      return true
    },
    append(base64) {
      if (!current || base64.length > 256 * 1024) return false
      if (window.failWrite) {
        window.failWrite = false
        return false
      }
      current.data += atob(base64)
      return current.data.length <= current.size
    },
    finish() {
      if (!current || current.data.length !== current.size) return false
      window.exports.push(current)
      current = undefined
      return true
    },
    cancel() {
      current = undefined
      window.cancelled = true
    },
  }
})

const el = (s) => page.locator(s)
const icon = (title) => el('button[title="' + title + '"]')
const button = (name) => page.getByRole('button', { name, exact: true })
const tab = (name) => el('.tabs').getByRole('button', { name, exact: true })
const personal = el('.personal-page')
const keyword = el('input[aria-label="搜索内容"]')
const detached = (selector) => el(selector).waitFor({ state: 'detached' })
const back = async (handled = true) =>
  assert.equal(await page.evaluate(() => window.laticeSystemBack()), handled, 'Android back')
const shot = async (name) => page.screenshot({ path: '.verify/v030-' + name + '.png', scale: 'css' })
page.on('console', (m) => {
  if (m.type() === 'error') console.log(m.text().slice(0, 180))
})
page.on('requestfailed', (r) => console.log('requestfailed', r.url().slice(0, 80)))
await page.addInitScript(() => {
  window.LaticeVoice = {
    prepare() {
      window.laticeVoices?.([['本机模拟', 'zh-CN']])
    },
    speak(id, text) {
      window.spoken = text
    },
    stop() {},
  }
})
try {
  await page.goto(origin + '/index.html')
  await el('.book-grid').waitFor()
  await shot('home')
  await tab('书库').tap()
  await shot('lib')
  await tab('我的').tap()
  await personal.waitFor()
  await shot('mine')
  await button('阅读记录').tap()
  await button('月').tap()
  await el('.stats-month').waitFor()
  assert((await el('.stats-month button').count()) >= 28)
  await button('上一月').tap()
  await button('下一月').tap()
  await shot('month')
  await back()
  await tab('书签笔记').tap()
  await el('.nt-empty').waitFor()
  await shot('notes')
  await button('随手记').first().tap()
  const body = el('.quick-note textarea.field')
  const save = async () => {
    await button('保存笔记').tap()
    await detached('dialog[open]')
  }
  await body.fill('Recover me')
  await el('.en-title').fill('旧笔记')
  await save()
  const reopen = async () => {
    await el('.mk-heading').filter({ hasText: '旧笔记' }).first().tap()
    await body.waitFor()
  }
  await reopen()
  await body.fill('Second draft')
  await save()
  await reopen()
  await button('笔记选项').tap()
  await button('版本历史').tap()
  await el('.version-row').first().tap()
  await button('恢复到草稿').tap()
  assert.equal(await body.inputValue(), 'Recover me')
  await save()
  console.log('note edit and rollback OK')
  await tab('书库').tap()
  await icon('管理浮生六记').first().tap()
  await button('从书架移除').tap()
  await button('确认移除').tap()
  await detached('dialog[open]')
  assert.equal(await icon('管理浮生六记').count(), 0)
  await tab('我的').tap()
  await button('图书回收站').tap()
  await button('恢复浮生六记').tap()
  await el('.bin-clear').waitFor()
  await back()
  await tab('书库').tap()
  await icon('管理浮生六记').waitFor()
  console.log('book bin passed')
  await tab('书签笔记').tap()
  await button('随手记').first().tap()
  await body.fill('Image note')
  const png = await page.evaluate(() => {
    let c = document.createElement('canvas')
    c.width = 1160
    c.height = 205
    let x = c.getContext('2d')
    x.fillStyle = '#fff'
    x.fillRect(0, 0, c.width, c.height)
    x.fillStyle = '#000'
    x.font = '54px sans-serif'
    x.fillText('LATICE BOOKS 2026', 60, 85)
    x.fillText('读书笔记 文字识别', 60, 163)
    return c.toDataURL().split(',')[1]
  })
  await el('.quick-note input[type=file]').setInputFiles({
    name: 'study.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  })
  await button('查看图片 1').waitFor()
  await button('笔记选项').tap()
  await button('识别图片与手写').tap()
  await el('.scan-page').waitFor()
  await page.waitForFunction(() => !document.querySelector('.scan-page textarea').disabled, null, {
    timeout: 45000,
  })
  await shot('ocr')
  const result = await el('.scan-page textarea').inputValue()
  console.log('OCR', result)
  assert.match(result, /2026/)
  assert.match(result, /读书|笔记|识别/)
  await button('追加到笔记').tap()
  assert((await body.inputValue()).includes('2026'))
  await save()
  assert.deepEqual(errors, [])
  console.log('offline OCR and attachments passed')
  await page.route(origin + '/seed', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<div>Legacy data</div>' }),
  )
  await page.goto(origin + '/seed')
  await page.evaluate(async () => {
    const open = indexedDB.open('moyu-library')
    await new Promise((resolve) => (open.onsuccess = resolve))
    const db = open.result
    const tx = db.transaction('books', 'readwrite')
    for (let i = 0; i < 700; i++)
      tx.objectStore('books').put({
        id: 'book-' + i,
        title: 'Collection ' + i,
        added: Date.now() + i,
        format: 'EPUB',
      })
    await new Promise((resolve) => (tx.oncomplete = resolve))
    db.close()
  })
  await page.goto(origin + '/index.html')
  await tab('书库').tap()
  await el('.book-grid .book').first().waitFor()
  assert.equal(await el('.book-grid .book').count(), 48)
  await el('.shelf-more').scrollIntoViewIfNeeded()
  await el('.book-grid .book').nth(70).waitFor({ state: 'attached' })
  await keyword.fill('Collection 222')
  await icon('管理Collection 222').waitFor()
  assert.equal(await el('.book-grid .book').count(), 1)
  console.log('700-book shelf windowing, search OK')
  assert.deepEqual(errors, [])
} catch (e) {
  console.log('errors', errors)
  await shot('failure')
  throw e
} finally {
  await browser.close()
}
