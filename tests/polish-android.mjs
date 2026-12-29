// node tests/polish-android.mjs --apk latice-Android.apk [--from previous.apk] [--stress]
// Serve only the files shipped to the WebView, without the desktop HTTP server.
import { strict as assert } from 'node:assert'
import { readFile, mkdir } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { unzipSync, zipSync, strToU8 } from 'fflate'
import { chromium, devices } from 'playwright'
import { readMarginDraft } from './margin-draft.mjs'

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
  '.txt': 'text/plain',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
}
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
await mkdir('.verify', { recursive: true })
async function run(test, reducedMotion = 'reduce') {
  let bundled = files
  const usePackage = (next) => {
    bundled = next
  }
  const context = await browser.newContext({
    ...devices['Pixel 7'],
    locale: 'zh-CN',
    viewport: { width: 360, height: 800 },
    reducedMotion,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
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
      const body = bundled ? Buffer.from(bundled[prefix + name]) : await readFile(path)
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
      fullscreen(enabled) {
        window.readingFullScreen = enabled
      },
      tint(color) {
        window.systemBarColor = 'rgb(' + [color >>> 16, (color >>> 8) & 255, color & 255].join(', ') + ')'
      },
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
  try {
    await test({
      usePackage,
      el,
      icon,
      button,
      tab,
      personal,
      keyword,
      detached,
      back,
      context,
      page,
      errors,
    })
  } finally {
    await context.close()
  }
}
try {
  await run(async function lookup({ el, button, detached, page, errors }) {
    const shot = async (name) => {
      await page.waitForTimeout(280)
      await page.screenshot({ path: '.verify/dict-' + name + '.png', scale: 'css' })
    }
    async function select(quote) {
      await page.evaluate((quote) => {
        const walk = document.createTreeWalker(document.querySelector('.flow article'), NodeFilter.SHOW_TEXT)
        let node
        while ((node = walk.nextNode())) {
          const pos = node.data.indexOf(quote)
          if (pos === -1) continue
          const range = new Range()
          range.setStart(node, pos)
          range.setEnd(node, pos + quote.length)
          getSelection().removeAllRanges()
          getSelection().addRange(range)
          return
        }
        throw Error('quote missing ' + quote)
      }, quote)
      await el('.excerpt-actions').waitFor()
    }
    try {
      await page.setViewportSize({ width: 320, height: 700 })
      await page.goto(origin + '/index.html')
      await el('.book-grid').waitFor()
      const text = '淼，水面的样子。风来，群山尽见。\n丽𪊨之水出焉。\n' + '清风入夜，水声淼淼。'.repeat(90)
      await el('input[type=file]')
        .first()
        .setInputFiles({ name: '问水.txt', mimeType: 'text/plain', buffer: Buffer.from(text) })
      await el('article p').first().waitFor()
      await page.waitForTimeout(460)
      await select('淼，水面的样子。风来')
      await shot('menu')
      await button('查字').tap()
      const line = el('.han-line')
      await line.getByText('miǎo').waitFor()
      assert.ok((await el('.han-sheet').innerText()).includes('大水也'))
      await button('繁体').tap()
      await el('.han-sheet blockquote').filter({ hasText: '風來' }).waitFor()
      assert.ok((await el('article').first().innerText()).includes('风来'))
      await shot('trad')
      await button('在本书中查「淼」').tap()
      await el('.han-hit').first().waitFor()
      await el('.han-hit').first().tap()
      await detached('.han-sheet')
      await page.waitForTimeout(360)
      await select('𪊨')
      await button('查字').tap()
      await el('.han-line strong').waitFor()
      assert.equal(await el('.han-line strong').innerText(), '𪊨')
      await shot('rare')
      await button('记入生字笔记').tap()
      await detached('.han-sheet')
      await page.waitForFunction(() =>
        [...CSS.highlights.keys()].some((s) => s.startsWith('moyu') && s !== 'moyu-target'),
      )
      console.log(
        'Dictionary, supplementary Han, simplified/traditional, occurrence jump and note OK',
        errors,
      )
      assert.deepEqual(errors, [])
    } catch (e) {
      await shot('failure')
      console.log(errors)
      throw e
    }
  })
  await run(async function cross({ el, button, page, errors }) {
    const shot = async (name) => {
      await page.waitForTimeout(280)
      await page.screenshot({ path: '.verify/cross60-' + name + '.png', scale: 'css' })
    }
    async function select(quote) {
      await page.evaluate((quote) => {
        const walk = document.createTreeWalker(document.querySelector('.flow article'), NodeFilter.SHOW_TEXT)
        let node
        while ((node = walk.nextNode())) {
          const pos = node.data.indexOf(quote)
          if (pos === -1) continue
          const range = new Range()
          range.setStart(node, pos)
          range.setEnd(node, pos + quote.length)
          getSelection().removeAllRanges()
          getSelection().addRange(range)
          return
        }
        throw Error('quote missing ' + quote)
      }, quote)
      await el('.excerpt-actions').waitFor()
    }
    try {
      await page.setViewportSize({ width: 320, height: 700 })
      await page.addInitScript(() => {
        const install = () => {
          if (!window.LaticeReading) return false
          LaticeReading.openedBook = (id) => sessionStorage.setItem('activeBook60', id)
          LaticeReading.takeInterruptedBook = () => sessionStorage.getItem('activeBook60')
          return true
        }
        if (!install()) document.addEventListener('DOMContentLoaded', install)
      })
      await page.goto(origin + '/index.html')
      await el('.book-grid').waitFor()
      const text =
        '起首，所谓淼淼，风来，群山尽见。' +
        Array.from({ length: 90 }, (_, i) => '清风入夜' + i + '，𪊨之水出焉。').join('')
      await el('input[type=file]')
        .first()
        .setInputFiles({ name: '越页手记.txt', mimeType: 'text/plain', buffer: Buffer.from(text) })
      await el('article p').first().waitFor()
      await page.waitForTimeout(510)
      await select('所谓淼淼')
      await button('更多选文操作').tap()
      await button('调整选文').tap()
      await button('向下一页扩选').tap()
      await page.waitForTimeout(360)
      const read = () =>
        page.evaluate(() => [getSelection().toString(), document.querySelector('.flow').scrollLeft])
      const [q, p] = await read()
      console.log('next', q.length, p, q.slice(0, 12), q.slice(-15))
      assert.ok(p > 215 && q.startsWith('所谓淼淼') && q.length > 128 && !/[\uD800-\uDBFF]$/.test(q))
      await shot('next')
      await button('向上一页扩选').tap()
      await page.waitForTimeout(290)
      const [q2, p2] = await read()
      console.log('prev', q2.length, p2)
      assert.ok(p2 === 0 && q2.length >= q.length)
      await button('向下一页扩选').tap()
      await button('完成调整').tap()
      await button('划线').tap()
      await page.waitForTimeout(370)
      console.log('session before', await page.evaluate(() => sessionStorage.getItem('activeBook60')))
      await page.reload()
      await el('.restore-reading').waitFor()
      await shot('recovery')
      await el('.resume-page').tap()
      await el('article p').first().waitFor()
      await page.waitForTimeout(600)
      const progress = await el('.flow').evaluate((e) => e.scrollLeft)
      console.log('recovered', progress)
      assert.ok(progress > 200)
      assert.deepEqual(errors, [])
    } catch (e) {
      await shot('fail')
      console.log(errors)
      throw e
    }
  })
  await run(async function pen({ el, button, back, context, page, errors }) {
    const shot = async (name) => {
      await page.waitForTimeout(230)
      await page.screenshot({ path: '.verify/pen60-' + name + '.png', scale: 'css' })
    }
    try {
      await page.setViewportSize({ width: 360, height: 790 })
      await page.goto(origin + '/index.html')
      await el('.book-grid').waitFor()
      await el('.book-body[title="浮生六记"]').first().tap()
      await el('article').waitFor()
      await page.waitForTimeout(440)
      const input = await context.newCDPSession(page)
      const trace = async (pointerType = 'pen', y = 119) => {
        for (let i = 0; i <= 20; ++i) {
          await input.send('Input.dispatchMouseEvent', {
            type: i === 0 ? 'mousePressed' : i === 20 ? 'mouseReleased' : 'mouseMoved',
            x: 75 + 6 * i,
            y: y + 3 * Math.sin(i / 3),
            pointerType,
            button: 'left',
            buttons: i === 20 ? 0 : 1,
            clickCount: 1,
            force: i === 20 ? 0 : 0.3 + 0.5 * (i / 20),
          })
        }
      }
      const preview = el('.read-ink-preview')
      const check = async () =>
        await preview.evaluate((c) => {
          const g = c.getContext('2d'),
            p = g.getImageData(0, 0, c.width, c.height).data
          let count = 0,
            x = 0,
            y = 0
          for (let i = 0; i < p.length; i += 4)
            if (p[i + 3] > 10) {
              count++
              x += (i / 4) % c.width
              y += Math.floor(i / 4 / c.width)
            }
          return {
            count,
            x: ((x / count) * c.offsetWidth) / c.width,
            y: ((y / count) * c.offsetHeight) / c.height,
          }
        })
      await trace()
      await button('保存原页手写').waitFor()
      await shot('active')
      await preview.waitFor({ timeout: 4200 })
      const p = await check()
      console.log('auto preview', p)
      assert.ok(p.count > 50 && Math.abs(p.x - 135) < 22 && Math.abs(p.y - 119) < 5)
      await shot('first')
      await page.touchscreen.tap(310, 360)
      await page.waitForTimeout(460)
      assert.equal(await preview.count(), 0)
      await page.touchscreen.tap(52, 360)
      await preview.waitFor()
      await back()
      await el('.book-grid').waitFor()
      await page.reload()
      await el('.book-grid').waitFor()
      await el('.book-body[title="浮生六记"]').first().tap()
      await preview.waitFor()
      await page.waitForTimeout(360)
      const resumed = await check()
      assert.ok(resumed.count > 50 && Math.abs(resumed.y - 119) < 5)
      await page.touchscreen.tap(180, 350)
      await button('更多').tap()
      await el('.study-tools button').filter({ hasText: '原页手写' }).tap()
      await el('.read-ink-sheet[data-manual=true]').waitFor()
      await trace('mouse', 195)
      await button('撤销本次笔画').tap()
      await trace('mouse', 241)
      await button('保存原页手写').tap()
      await el('.page-comment').nth(1).waitFor()
      await shot('edited')
      assert.deepEqual(errors, [])
      console.log('original-page pressure pen, automatic save, turn return, persisted, manual, undo OK')
    } catch (e) {
      await shot('fail')
      console.log(errors)
      throw e
    }
  })
  await run(async function inkedge({ el, button, detached, back, context, page, errors }) {
    const shot = async (name) => {
      await page.waitForTimeout(230)
      await page.screenshot({ path: '.verify/pen60-' + name + '.png', scale: 'css' })
    }
    try {
      await page.setViewportSize({ width: 360, height: 790 })
      await page.goto(origin + '/index.html')
      await el('.book-grid').waitFor()
      const text = Array.from({ length: 650 }, (_, i) => '清风' + i + '，𪊨之水出焉。').join('')
      await el('input[type=file]')
        .first()
        .setInputFiles({ name: '跨页笔迹.txt', mimeType: 'text/plain', buffer: Buffer.from(text) })
      await el('article p').first().waitFor()
      await page.waitForTimeout(490)
      const input = await context.newCDPSession(page)
      const xy = await el('article p')
        .first()
        .evaluate((p) => {
          const r = document.createRange()
          r.selectNodeContents(p)
          const line = [...r.getClientRects()]
            .filter((b) => b.right > 0 && b.left < innerWidth && b.bottom <= innerHeight)
            .at(-1)
          return [line.left + 120, line.top + line.height * 0.5]
        })
      const trace = async (x, y, w = 36) => {
        for (let i = 0; i <= 2; i++)
          await input.send('Input.dispatchMouseEvent', {
            type: i === 0 ? 'mousePressed' : i === 2 ? 'mouseReleased' : 'mouseMoved',
            x: x + (i * w) / 2,
            y,
            button: 'left',
            pointerType: 'pen',
            buttons: i === 2 ? 0 : 1,
            clickCount: 1,
            force: i === 2 ? 0 : 0.55,
          })
      }
      await trace(...xy)
      const preview = el('.read-ink-preview')
      await preview.waitFor()
      console.log('edge last line', xy)
      await shot('edge')
      await page.touchscreen.tap(319, 390)
      await page.waitForTimeout(510)
      assert.equal(await preview.count(), 0)
      await page.touchscreen.tap(30, 390)
      await preview.waitFor()
      await page.touchscreen.tap(180, 360)
      await button('更多').tap()
      await button('原页手写').tap()
      await button('荧光笔').tap()
      await trace(72, 187)
      const thickness = async (name) =>
        el(name).evaluate((c) => {
          const ctx = c.getContext('2d'),
            x = Math.floor((85 * c.width) / c.clientWidth)
          const pixels = ctx.getImageData(x, 0, 1, c.height).data
          let n = 0
          for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 30) n++
          return (n * c.clientHeight) / c.height
        })
      await page.waitForTimeout(250)
      const before = await thickness('.read-ink-sheet')
      await button('保存原页手写').tap()
      await el('.page-comment').nth(1).waitFor()
      const after = await thickness('.read-ink-preview')
      console.log('marker px', before, after)
      assert.ok(before > 12 && Math.abs(before - after) < 1.8)
      await page.touchscreen.tap(180, 366)
      await button('更多').tap()
      await button('原页手写').tap()
      await button('钢笔').tap()
      const begin = Date.now()
      await page.evaluate(() => {
        window.segmentCount = 0
        window.draftChars = 0
        const persist = Storage.prototype.setItem
        Storage.prototype.setItem = function (key, data) {
          if (key.startsWith('latice-margin-') || key.startsWith('latice-ink:')) window.draftChars += data.length
          return persist.call(this, key, data)
        }
        const move = CanvasRenderingContext2D.prototype.lineTo
        CanvasRenderingContext2D.prototype.lineTo = function (...a) {
          if (this.canvas.classList.contains('read-ink-sheet')) window.segmentCount++
          return move.apply(this, a)
        }
      })
      for (let i = 0; i < 100; i++)
        await trace(65 + Math.floor(i / 10) * 21, 280 + Math.floor(i % 10) * 25, 11)
      const count = await page.evaluate(() => window.segmentCount)
      console.log('100 strokes', Date.now() - begin, 'ms', count, 'segments')
      assert.equal(count, 200)
      const { ink: strokes } = await page.evaluate(readMarginDraft)
      assert.equal(strokes.length, 100)
      assert.ok(strokes.every((stroke) => stroke.points.length === 3))
      const chars = await page.evaluate(() => window.draftChars)
      console.log('draft journal writes', chars, 'chars for', JSON.stringify(strokes).length, 'chars of ink')
      assert(chars < 15 * JSON.stringify(strokes).length, 'Repeated full-draft rewrites on pen up')
      await shot('dense')
      await button('橡皮').tap()
      await trace(65, 280, 3)
      await button('撤销本次笔画').tap()
      await back()
      await detached('.read-ink-tools')
      await el('.page-comment').nth(2).waitFor()
      assert.equal(await page.evaluate(readMarginDraft), undefined)
      assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('latice-ink:')).length), 0)
      assert.deepEqual(errors, [])
      console.log('cross-edge, marker scale, 100 strokes, undo eraser, system back OK')
    } catch (e) {
      await shot('fail-edge')
      console.log(errors)
      throw e
    }
  })
  await run(async function ancient({ el, back, page, errors }) {
    {
      await page.setViewportSize({ width: 360, height: 800 })
      await page.goto(origin + '/index.html')
      await el('.book-grid').waitFor()
      for (const writing of ['horizontal-tb', 'vertical-rl']) {
        const files = {
          'META-INF/container.xml': '<container><rootfile full-path="OPS/book.opf"/></container>',
          'OPS/book.opf':
            '<package><metadata><title>双行小注</title></metadata><manifest><item id="ch" href="main.xhtml"/></manifest><spine><itemref idref="ch"/></spine></package>',
          'OPS/main.xhtml':
            '<html><head><link rel="stylesheet" href="v.css"/></head><body class="poem"><h2>南山经</h2><p>丽𪊨<span class="jiazhu">郭璞注音幾也</span>之水出焉，而西流注于海。</p><p>水声<ruby>淼<rp>（</rp><rt>miǎo</rt><rp>）</rp></ruby>淼，依稀可辨。<small class="warichu">此为双行排版试样文字</small>群山起伏，川流不息。</p>' +
            Array.from(
              { length: 120 },
              (_, i) =>
                '<p>行' +
                i +
                '。长江边的灯火在夜里渐渐变暗，<ruby>江<rt>jiāng</rt></ruby>面有一只船慢慢经过。</p>',
            ).join('') +
            '</body></html>',
          'OPS/v.css': 'body.poem {writing-mode:' + writing + ';} h2 {color:#38776d}',
        }
        const data = Buffer.from(
          zipSync(Object.fromEntries(Object.entries(files).map(([path, value]) => [path, strToU8(value)]))),
        )
        await el('input[type=file]')
          .first()
          .setInputFiles({ name: writing + '.epub', mimeType: 'application/epub+zip', buffer: data })
        await el('article h2').waitFor()
        await page.waitForTimeout(480)
        await page.screenshot({ path: '.verify/ancient60-' + writing + '.png', scale: 'css' })
        const ratio = await el('[data-epub-style~="gloss"]').evaluateAll((nodes) =>
          nodes.map((n) => {
            const a = getComputedStyle(n)
            return [
              a.writingMode,
              Math.round(parseFloat(a.blockSize) / parseFloat(a.lineHeight)),
              n.innerText,
            ]
          }),
        )
        console.log(ratio)
        assert.deepEqual(
          ratio.map((n) => n[1]),
          [2, 2],
        )
        assert.deepEqual(
          ratio.map((n) => n[0]),
          [writing, writing],
        )
        await page.touchscreen.tap(300, 370)
        await page.waitForTimeout(380)
        await back()
        await el('.book-grid').waitFor()
      }
      assert.deepEqual(errors, [])
    }
  })
  await run(async function desk({ el, icon, button, page, errors }) {
    const shot = async (name) => {
      await page.waitForTimeout(270)
      await page.screenshot({ path: '.verify/desk60-' + name + '.png', scale: 'css' })
    }
    async function selectText(start = 0) {
      const text = await page.evaluate((start) => {
        const root = document.querySelector('.flow article')
        const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        let n
        while ((n = walk.nextNode())) {
          if (n.length < start + 12) continue
          const r = new Range()
          r.setStart(n, start)
          r.setEnd(n, start + 8)
          const rect = r.getBoundingClientRect()
          if (rect.left < 0 || rect.right > innerWidth || rect.top < 0 || rect.bottom > innerHeight) continue
          getSelection().removeAllRanges()
          getSelection().addRange(r)
          return getSelection().toString()
        }
      }, start)
      assert.ok(text, 'visible text')
      await el('.excerpt-actions').waitFor()
      return text
    }
    try {
      await page.setViewportSize({ width: 360, height: 800 })
      await page.goto(origin + '/index.html')
      await el('.book-grid').waitFor()
      await el('.book-body[title="浮生六记"]').first().tap()
      await el('article').waitFor()
      await page.waitForTimeout(600)
      const text = await selectText()
      await shot('excerpt')
      await button('更多选文操作').tap()
      await button('调整选文').tap()
      const h = await button('调整选文终点').boundingBox()
      await page.mouse.move(h.x + 21, h.y + 21)
      await page.mouse.down()
      await page.mouse.move(h.x + 64, h.y + 21, { steps: 8 })
      await shot('lens')
      await page.mouse.up()
      const picked = await page.evaluate(() => getSelection().toString())
      assert.ok(picked.length > text.length, 'handle moved ' + picked)
      await button('完成调整').tap()
      await button('更多选文操作').tap()
      await button('摘到随读笔记').tap()
      await el('.study-pad blockquote').waitFor()
      assert.ok((await el('.study-pad blockquote').innerText()).includes(picked))
      await shot('pad')
      await el('.study-pad textarea').fill('正在写的草稿')
      await selectText(3)
      const drag = await el('.excerpt-drag').boundingBox(),
        dest = await el('.study-pad').boundingBox()
      await page.mouse.move(drag.x + 22, drag.y + 16)
      await page.mouse.down()
      await page.mouse.move(dest.x + 42, dest.y + 21, { steps: 7 })
      await shot('drag')
      await page.mouse.up()

      await el('.pad-citations blockquote').nth(1).waitFor()
      assert.equal(await el('.study-pad textarea').inputValue(), '正在写的草稿')
      await shot('cited')
      await icon('关闭随读笔记').tap()
      await page.waitForTimeout(360)
      await page.touchscreen.tap(180, 400)
      await button('更多').tap()
      await button('随读笔记').tap()
      await el('.pad-citations blockquote').nth(1).waitFor()
      await el('.study-pad textarea').press('Control+Enter')
      await el('.pad-entry').nth(1).waitFor()
      await shot('linked')
      assert.equal(await el('.study-pad blockquote').count(), 0)
      assert.ok((await el('.study-pad').innerText()).includes('正在写的草稿'))
      await icon('关闭随读笔记').tap()
      assert.deepEqual(errors, [])
      console.log(
        'Passed: selection magnifier, first excerpt, touch-drag second excerpt, draft, both linked sources saved ',
      )
    } catch (e) {
      await shot('fail')
      console.log(errors)
      throw e
    }
  })
  await run(async function about({ el, button, tab, personal, detached, back, page, errors }) {
    try {
      await page.setViewportSize({ width: 320, height: 650 })
      await page.addInitScript(() => {
        const setup = () => {
          if (window.LaticeReading) {
            LaticeReading.runtimeInfo = () => 'Android API 33 · WebView 131'
            LaticeReading.showDownloads = () => (window.downloadShown = true)
            return true
          }
        }
        if (!setup()) document.addEventListener('DOMContentLoaded', setup)
      })
      await page.goto(origin + '/index.html')
      await el('.book-grid').waitFor()
      await tab('我的').tap()
      await personal.waitFor()
      await button('关于 latice').tap()
      const about = el('.about-latice')
      await about.waitFor()
      await page.waitForTimeout(340)
      await page.screenshot({ path: '.verify/60-about.png', scale: 'css' })
      await button('打开系统下载列表').tap()
      assert.equal(await page.evaluate(() => window.downloadShown), true)
      await about.locator('summary').tap()
      await about.locator('pre').waitFor()
      const legal = await about.locator('pre').textContent()
      assert.ok(legal.includes('OpenCC-JS'))
      assert.ok(legal.includes('Unihan'))
      await about.getByRole('button', { name: '迁移与备份' }).tap()
      await detached('.about-latice')
      await el('dialog[open]').waitFor()
      await back()
      await personal.waitFor()
      await personal.getByText('查找功能与用法').tap()
      const search = el('dialog[open] input').first()
      await search.fill('生僻字')
      await el('dialog[open]').getByText('离线查字与繁简转换', { exact: true }).waitFor()
      await search.fill('原页手写')
      await el('dialog[open]').getByText('原页手写', { exact: true }).tap()
      await page.waitForTimeout(230)
      await page.screenshot({ path: '.verify/60-introduce.png', scale: 'css' })
      await el('.guide-books button').first().tap()
      await el('.read-ink-sheet[data-manual=true]').waitFor()
      await button('退出原页手写').tap()
      await detached('.read-ink-tools')
      assert.deepEqual(errors, [])
      console.log('release/guide, licenses, downloads, backup entry OK')
    } catch (e) {
      await page.screenshot({ path: '.verify/60-about-problem.png', scale: 'css' })
      console.log(errors)
      throw e
    }
  })
  if (process.argv.includes('--from')) {
    const from = process.argv[process.argv.indexOf('--from') + 1]
    assert.ok(from?.endsWith('.apk') && files, 'Pass --apk new.apk --from previous.apk')
    await run(async function upgrade({ el, button, back, detached, page, errors, usePackage }) {
      const prior = from
      const previous = unzipSync(await readFile(prior), {
        filter: (e) => e.name.startsWith(prefix) || e.name === 'classes.dex',
      })
      assert.ok(Buffer.from(previous['classes.dex']).includes(policy))
      assert.ok(files)
      const wait = async (ms = 430) => {
        await page.waitForTimeout(ms)
        await page.evaluate(() => document.fonts.ready)
      }
      const tap = (x, y) => page.touchscreen.tap(x, y)
      const source = Array.from(
        { length: 210 },
        (_, i) => '第' + i + '段。清风又绿，溪流淼淼，叶影下有一只小鹿，山中行人见水。',
      ).join('\n')
      const oldNote = '旧版页边笔记。淼，读 miǎo。'
      const note = el('.margin-editor textarea')
      const flow = el('.read-area .flow')
      const position = () =>
        flow.evaluate((f) => [Math.round(f.scrollLeft / (f.clientWidth + 32)), getComputedStyle(f).fontSize])
      const shot = (name) => page.screenshot({ path: '.verify/upgrade60-' + name + '.png', scale: 'css' })
      async function menu() {
        if (!(await el('[data-kind=reading-menu]').count())) await tap(180, 398)
        await el('[data-kind=reading-menu]').waitFor()
      }
      try {
        usePackage(previous)
        await page.addInitScript(() => {
          if (location.protocol !== 'https:') return
          if (!localStorage.getItem('upgrade-test')) {
            localStorage.setItem('upgrade-test', '1')
            localStorage.setItem('latice-taught-turns', '1')
            localStorage.setItem('moyu-pref', JSON.stringify({ size: 23, turnAxis: 'horizontal' }))
          }
        })
        await page.goto(origin + '/index.html')
        await el('.book-grid').waitFor()
        await el('input[type=file]')
          .first()
          .setInputFiles({ name: '覆盖升级样书.txt', mimeType: 'text/plain', buffer: Buffer.from(source) })
        await el('article p').first().waitFor()
        await wait()
        for (const _ of [1, 2, 3]) {
          await tap(316, 440)
          await wait(310)
        }
        const before = await position()
        assert.deepEqual(before, [3, '23px'])
        await menu()
        await button('添加书签').tap()
        await el('.page-flag').waitFor()
        await menu()
        await button('笔记').tap()
        await note.fill(oldNote)
        await button('保存笔记').tap()
        await el('.page-comment').waitFor()
        await wait()
        await shot('old')
        const body = await flow.textContent()
        console.log('old app', before, body.length)
        await back()
        await el('.book-grid').waitFor()
        await page.goto('about:blank')
        usePackage(files)
        await page.goto(origin + '/index.html')
        await el('.book-body[title="覆盖升级样书"]').first().tap()
        await el('article p').first().waitFor()
        await wait()
        await shot('new')
        assert.deepEqual(await position(), before)
        assert.equal(await flow.textContent(), body)
        await el('.page-flag').waitFor()
        await el('.page-comment').tap()
        await page.waitForFunction(
          (t) => document.querySelector('.margin-editor textarea')?.value === t,
          oldNote,
        )
        await note.fill(oldNote + '\n新版继续。')
        await button('保存笔记').tap()
        await detached('.margin-editor')
        await wait()
        await back()
        await el('.book-grid').waitFor()
        await page.reload()
        await el('.book-body[title="覆盖升级样书"]').first().tap()
        await el('.page-flag').waitFor()
        await el('.page-comment').tap()
        await page.waitForFunction(
          (t) => document.querySelector('.margin-editor textarea')?.value === t,
          oldNote + '\n新版继续。',
        )
        assert.deepEqual(errors, [])
        console.log(
          'same-origin update, imported text, page four, font size 23, bookmark, note and edit after reload OK',
        )
      } catch (e) {
        console.log(errors, (await page.locator('body').innerText()).slice(0, 130))
        await shot('problem')
        throw e
      }
    })
  }
  if (process.argv.includes('--stress')) {
    await run(async function stress({ el, button, back, page, context, errors }) {
      const source = Array.from(
        { length: 420 },
        (_, i) => '第' + i + '行。山岩承雨，远路生烟。行人到山顶时，看到远处水光淼淼。风吹动枝叶，地上斑驳。',
      ).join('\n')
      const flow = el('.read-area .flow')
      const wait = async (ms = 435) => {
        await page.waitForTimeout(ms)
        await page.evaluate(() => document.fonts.ready)
      }
      const tap = (x, y) => page.touchscreen.tap(x, y)
      const place = () =>
        flow.evaluate((f) => {
          const pitch = f.clientWidth + 32,
            x = f.scrollLeft / pitch
          const run = f.querySelector('article')
          const rect = f.getBoundingClientRect()
          const p = Array.from(run.querySelectorAll('p')).filter((p) =>
            [...p.getClientRects()].some((r) => r.right > rect.left + 1 && r.left < rect.right - 1),
          )
          return {
            page: Math.round(x),
            delta: Math.abs(x - Math.round(x)),
            visible: p.length,
            first: p[0]?.innerText.slice(0, 7),
          }
        })
      const assertPage = async (n) => {
        const p = await place()
        assert.ok(p.delta < 0.006 && p.visible > 0, JSON.stringify(p))
        if (n !== undefined) assert.equal(p.page, n)
        return p
      }
      const log = []
      try {
        await page.addInitScript(() => {
          localStorage.setItem('latice-taught-turns', '1')
        })
        await page.goto(origin + '/index.html')
        await el('.book-grid').waitFor()
        await el('input[type=file]')
          .first()
          .setInputFiles({ name: '连续翻页.txt', mimeType: 'text/plain', buffer: Buffer.from(source) })
        await el('article p').first().waitFor()
        await wait(610)
        await assertPage(0)
        const cdp = await context.newCDPSession(page)
        await cdp.send('Performance.enable')
        async function memory() {
          await cdp.send('HeapProfiler.collectGarbage')
          const metrics = Object.fromEntries(
            (await cdp.send('Performance.getMetrics')).metrics.map((k) => [k.name, k.value]),
          )
          return {
            heapMiB: Math.round(metrics.JSHeapUsedSize / (1024 * 1024)),
            nodes: metrics.Nodes,
            documents: metrics.Documents,
            listeners: metrics.JSEventListeners,
          }
        }
        for (let block = 0; block < 3; block++) {
          for (let index = 0; index < 12; index++) {
            // Consecutive physical taps override in-flight turns, including a reversal.
            await tap(index % 3 === 2 ? 40 : 315, 380)
            await page.waitForTimeout(55)
          }
          await wait()
          console.log('12 interrupted taps', await assertPage((block + 1) * 4))
        }
        await tap(180, 399)
        await button('添加书签').tap()
        await el('.page-flag').waitFor()
        if (await el('[data-kind=reading-menu]').count()) await tap(180, 399)
        await wait(410)
        await page.evaluate(() => window.dispatchEvent(new Event('latice-memory-pressure')))
        await page.setViewportSize({ width: 800, height: 360 })
        await wait(520)
        console.log('landscape', await assertPage())
        await page.setViewportSize({ width: 360, height: 800 })
        await wait(560)
        const current = await assertPage()
        console.log('portrait', current)
        await el('.page-flag').waitFor()
        await back()
        await el('.book-grid').waitFor()
        await wait(470)
        log.push(await memory())
        const names = ['浮生六记', '山海经', '唐诗三百首', '连续翻页']
        for (let i = 0; i < 24; i++) {
          const title = names[i % names.length]
          await el('.book-body[title="' + title + '"]')
            .first()
            .tap()
          await el('.reader article').waitFor()
          await wait(380)
          if (title === '连续翻页') {
            await el('.page-flag').waitFor()
            await assertPage(current.page)
          } else {
            await tap(315, 385)
            await wait(285)
          }
          await back()
          await el('.book-grid').waitFor()
          await wait(110)
          assert.equal(
            await el('.read-ink-sheet,.page-comment,.reader,.read-ink-preview,.read-ink-tools').count(),
            0,
          )
          if ((i + 1) % 8 === 0) {
            log.push(await memory())
            console.log('returned to library', i + 1, log.at(-1))
          }
        }
        await wait(650)
        console.log('heap and DOM', log, await memory())
        assert.deepEqual(errors, [])
      } catch (e) {
        console.error(e, errors)
        await page.screenshot({ path: '.verify/rapid60-fail.png', scale: 'css' })
        throw e
      }
    }, 'no-preference')
  }
} finally {
  await browser.close()
}
