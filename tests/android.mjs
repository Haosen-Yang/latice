// node tests/android.mjs [assets-directory] or --apk [path/to/latice-Android.apk] [--page-marks | --local-epub | --han | --keyboard | --preload | --first-page | --imports | --long-chapter | --margin-ink | --pdf-ink | --language | --reading-menu | --home-actions | --sharing]
// Serve only the files shipped to the WebView, without the desktop HTTP server.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { unzipSync, zipSync, strToU8 } from 'fflate'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chromium, devices } from 'playwright'
import { readMarginDraft } from './margin-draft.mjs'

const pageMarksOnly = process.argv.includes('--page-marks')
const localEpubOnly = process.argv.includes('--local-epub')
const hanOnly = process.argv.includes('--han')
const languageOnly = process.argv.includes('--language')
const [target, file] = process.argv
  .slice(2)
  .filter(
    (arg) =>
      ![
        '--page-marks',
        '--local-epub',
        '--han',
        '--keyboard',
        '--first-page',
        '--preload',
        '--reading-menu',
        '--home-actions',
        '--sharing',
        '--imports',
        '--long-chapter',
        '--margin-ink',
        '--pdf-ink',
        '--language',
      ].includes(arg),
  )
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
  '.webp': 'image/webp',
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
  locale: languageOnly ? 'fr-CA' : 'zh-CN',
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
  if (location.search === '?incoming' || location.search === '?sharing') {
    window.offers = location.search === '?sharing'
      ? [[1, 0, '', '暂不保存'], [2, 0, '', ''], [3, 0, '', '海'.repeat(35) + '𠮷 · 淼\n<b>仅按文字处理</b>\nhttps://example.invalid']]
      : [[1, 1, '先不打开.epub'], [2, 1, '临时文件.txt'], [3, 1, '随读.txt']]
    window.shared = []
    window.LaticeReading.shareText = (text) => window.shared.push(text)
    window.LaticeReading.incomingDocuments = () => JSON.stringify(window.offers[0]) || ''
    window.LaticeReading.finishIncoming = (id) => {
      if (id !== window.offers[0]?.[0]) throw new Error('Out of order import')
      window.offers.shift()
    }
  }
  if (location.search.startsWith('?shortcut=')) {
    window.keyboardRequests = []
    window.LaticeReading.noteInputReady = () => {
      window.keyboardRequests.push(document.activeElement?.getAttribute('aria-label'))
    }
    window.nextAction = new URLSearchParams(location.search).get('shortcut')
    window.unavailable = []
    window.LaticeReading.takeHomeAction = () => {
      const action = window.nextAction
      window.nextAction = ''
      return action
    }
    window.LaticeReading.homeActionUnavailable = (empty) => window.unavailable.push(empty)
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
async function exported(ext) {
  await page.waitForFunction((ext) => window.exports.some((f) => f.name.endsWith(ext)), ext)
  const file = await page.evaluate((ext) => window.exports.find((f) => f.name.endsWith(ext)), ext)
  return Buffer.from(file.data, 'latin1')
}
async function pen() {
  const board = el('.ink-canvas')
  await board.scrollIntoViewIfNeeded()
  const box = await board.boundingBox()
  const client = await context.newCDPSession(page)
  for (const [type, x, y, force] of [
    ['mousePressed', 0.12, 0.47, 0.25],
    ['mouseMoved', 0.28, 0.24, 0.5],
    ['mouseMoved', 0.42, 0.48, 0.8],
    ['mouseReleased', 0.42, 0.48, 0],
  ]) {
    await client.send('Input.dispatchMouseEvent', {
      type,
      x: box.x + x * box.width,
      y: box.y + y * box.height,
      button: 'left',
      buttons: force ? 1 : 0,
      clickCount: 1,
      pointerType: 'pen',
      force,
    })
  }
  await client.detach()
}

// Synthetic local EPUB, including enough compressed bytes to take the worker path.
// Gate on actual work, not the speed of the machine running the test.
async function checkLocalEpub() {
  const chapters = 360
  const title = '临江长卷'
  const fileset = {
    'META-INF/container.xml': strToU8(
      '<container><rootfiles><rootfile full-path="content.opf"/></rootfiles></container>',
    ),
  }
  const nums = Array.from({ length: chapters }, (_, i) => i)
  fileset['content.opf'] = strToU8(
    '<package><metadata><title>' +
      title +
      '</title></metadata><manifest><item id="nav" properties="nav" href="nav.xhtml"/>' +
      nums.map((n) => '<item id="id' + n + '" href="p' + n + '.xhtml"/>').join('') +
      '</manifest><spine>' +
      nums.map((n) => '<itemref idref="id' + n + '"/>').join('') +
      '</spine></package>',
  )
  fileset['nav.xhtml'] = strToU8(
    '<nav epub:type="toc">' +
      nums.map((n) => '<a href="p' + n + '.xhtml">章' + n + '</a>').join('') +
      '</nav>',
  )
  for (const n of nums)
    fileset['p' + n + '.xhtml'] = strToU8(
      '<h1>章' +
        n +
        '</h1>' +
        Array.from(
          { length: 65 },
          (_, i) =>
            '<p>第' +
            n +
            '段' +
            i +
            ' 小径连着江边，灯影在水波里晃动。<em>白沙堤</em>晴日有小船过，一只白鹭。</p>',
        ).join(''),
    )
  const data = Buffer.from(zipSync(fileset))

  const instrument = () => {
    const reader = File.prototype.arrayBuffer

    window.fileReads = 0
    File.prototype.arrayBuffer = function (...args) {
      window.fileReads++
      return reader.apply(this, args)
    }
    // The cancellable import path uses FileReader. A cold reopen may use
    // File.arrayBuffer instead. Count both to catch duplicate parsing.
    const read = FileReader.prototype.readAsArrayBuffer
    FileReader.prototype.readAsArrayBuffer = function (file) {
      if (file instanceof File) window.fileReads++
      return read.call(this, file)
    }
    const create = DOMImplementation.prototype.createHTMLDocument
    window.documents = 0
    DOMImplementation.prototype.createHTMLDocument = function (...args) {
      window.documents++
      return create.apply(this, args)
    }
    for (const action of ['change', 'click'])
      document.addEventListener(
        action,
        (e) => {
          if (e.target.matches('input[type=file]') || e.target.closest('.book-body'))
            window.readStart = performance.now()
        },
        true,
      )
    new MutationObserver(() => {
      if (document.querySelector('.reader article') && window.readStart) {
        window.elapsed = Math.round(performance.now() - window.readStart)
        window.readStart = 0
      }
    }).observe(document, { childList: true, subtree: true })
  }

  await page.addInitScript(instrument)
  await page.evaluate(instrument)
  const cover = el('.book-body[title="' + title + '"]').first()
  const result = async (label, number) => {
    await el('article h1')
      .filter({ hasText: '章' + number })
      .waitFor()
    const stats = await page.evaluate(() => ({
      ms: window.elapsed,
      reads: window.fileReads,
      htmlDocs: window.documents,
    }))
    console.log(label, stats)
    assert.equal(stats.reads, 1, 'Read the local file once, not once per parser')
    assert(stats.htmlDocs < 10, 'The first page should not materialise the entire spine')
  }
  await el('input[type=file]')
    .first()
    .setInputFiles({ name: title + '.epub', mimeType: 'application/epub+zip', buffer: data })
  await result('local import', 0)
  await back()
  await cover.tap()
  await result('warm open', 0)
  await page.touchscreen.tap(180, 410)
  await button('目录').tap()
  await page.getByText('章316', { exact: true }).last().tap()
  await el('article h1').filter({ hasText: '章316' }).waitFor()
  assert((await page.evaluate(() => window.documents)) < 10, 'Jump directly to the requested section')
  await back()
  await cover.waitFor()
  await page.reload()
  await cover.tap()
  await result('cold resume', 316)
  assert.deepEqual(errors, [])
}

async function checkPageMarks() {
  const checkSystemBars = async (selector) => {
    const [bar, background] = await page.evaluate(
      (selector) => [
        window.systemBarColor,
        getComputedStyle(document.querySelector(selector)).backgroundColor,
      ],
      selector,
    )
    assert.equal(bar, background, 'Android bar color must match ' + selector)
  }
  await checkSystemBars('html')
  // On an Android light-themed Activity WebView's media query can stay
  // light while the system UI is dark. Test startup, live changes and a
  // manual override independently of the simulated browser color scheme.
  await page.addInitScript(() => {
    window.deviceNight = true
    window.LaticeReading.systemDark = () => window.deviceNight
  })
  const changeTheme = (dark) => page.evaluate((value) => {
    window.deviceNight = value
    window.dispatchEvent(new Event('latice-color-scheme'))
  }, dark)
  const expectMode = async (mode) => {
    await el('html[data-mode="' + mode + '"] .book-grid').waitFor()
    await checkSystemBars('html')
  }
  await page.reload()
  await expectMode('dark')
  await changeTheme(false)
  await expectMode('light')
  await page.evaluate(() => localStorage.setItem('moyu-night', 'false'))
  await page.reload()
  await expectMode('light')
  await page.evaluate(() => localStorage.removeItem('moyu-night'))
  await page.reload()
  await expectMode('dark')
  await changeTheme(false)
  await expectMode('light')
  const text = Array.from(
    { length: 72 },
    (_, i) => '段落' + (i + 1) + '。树影落在纸上。翻过这一页，窗外的雨已经停了。',
  ).join('\n')
  await el('input[type=file]')
    .first()
    .setInputFiles({
      name: '页边笔记.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(text),
    })
  await el('.reader.focus article').waitFor()
  assert.equal(await el('.reader-header, .reader-footer, .status-line, .unfocus').count(), 0)
  assert(await page.evaluate(() => window.readingFullScreen))
  await checkSystemBars('.reader')
  // Simulate a camera cutout measured in physical pixels. The page paint must
  // still start at zero and only the first line should clear the unsafe area.
  await page.evaluate(() => window.laticeCutout(40 * devicePixelRatio, 0, 0, 0))
  const geometry = () =>
    page.evaluate(() => {
      const paper = document.querySelector('.reader')
      const page = document.querySelector('.read-area')
      const first = document.querySelector('article p').getBoundingClientRect()
      return [paper.getBoundingClientRect().top, first.top, page.scrollTop]
    })
  const rest = await geometry()
  assert.equal(rest[0], 0)
  assert(rest[1] >= 40 && rest[1] < 55)
  const client = await context.newCDPSession(page)
  // emulateMedia resolves before the document necessarily receives "change".
  // The reader deliberately cancels the old gesture at that boundary.
  const setMotion = async (reducedMotion) => {
    await page.evaluate((reduce) => {
      const media = matchMedia('(prefers-reduced-motion: reduce)')
      window.motionApplied = media.matches === reduce
      if (!window.motionApplied)
        media.addEventListener('change', (event) => { window.motionApplied = event.matches === reduce }, { once: true })
    }, reducedMotion === 'reduce')
    await page.emulateMedia({ reducedMotion })
    await page.waitForFunction(() => window.motionApplied)
  }
  const pull = async (x, distance, action, retreat = false, start = 120, interrupt = false) => {
    const touch = (type, y) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: y ? [{ x, y, id: 1 }] : [],
      })
    await touch('touchStart', start)
    for (const part of [0.25, 0.55, 1]) await touch('touchMove', start + distance * part)
    if (action) {
      await page.waitForFunction(
        (label) => document.querySelector('.flag-pull span')?.textContent === label,
        action,
      )
      const during = await geometry()
      assert.equal(during[0], 0)
      assert(during[1] > rest[1] + 50 && during[1] < rest[1] + distance)
      assert.equal(during[2], rest[2])
      if (retreat) await touch('touchMove', start + 25)
    }
    if (interrupt) await setMotion('no-preference')
    await touch('touchEnd')
    if (action) {
      await page.waitForFunction(
        () => getComputedStyle(document.querySelector('.read-area')).transform === 'none',
      )
      assert.deepEqual(await geometry(), rest)
    }
  }
  const tap = (x, y) => page.touchscreen.tap(x, y)
  const menu = async () => {
    await tap(180, 440)
    await el('[data-kind="reading-menu"]').waitFor()
  }
  const editor = el('[data-kind="page-note"]')
  const note = editor.locator('textarea')
  const flag = el('.page-flag')
  await pull(180, 38)
  assert.equal(await flag.count(), 0)
  await pull(180, 115, '松手添加书签', false, 120, true)
  assert.equal(await flag.count(), 0, 'Interrupting a pull must not insert a bookmark')
  await el('.flag-pull').waitFor({ state: 'hidden' })
  await pull(180, 115, '松手添加书签')
  await flag.waitFor()
  assert.equal(await el('.toast').filter({ hasText: '已添加书签' }).count(), 0)
  await pull(180, 115, '松手取消书签', true)
  assert(await flag.isVisible(), 'Retracting before release keeps the bookmark')
  const ribbon = await flag.locator('span').boundingBox()
  assert(ribbon.x >= 338 && ribbon.y === 0, 'The ribbon must stay in the page margin')
  assert(ribbon.height >= 60)
  await pull(350, 68, '松手取消书签', true, 36)
  assert(await flag.isVisible(), 'Dragging the ribbon back must cancel the gesture')
  await pull(350, 68, '松手取消书签', false, 36)
  await detached('.page-flag')
  await setMotion('reduce')
  await pull(180, 115)
  await flag.waitFor()
  await tap(300, 420)
  await detached('.page-flag')
  await tap(44, 420)
  await flag.waitFor()
  await menu()
  assert.equal(await el('dialog[open]').count(), 0)
  assert.deepEqual(await geometry(), rest)
  const bar = await el('.rbar-bottom').boundingBox()
  assert(bar.height <= 132 && bar.y > 650, 'Bottom toolbar should leave the text visible')
  await tap(180, 440)
  await detached('[data-kind="reading-menu"]')
  await menu()
  await tap(300, 420)
  await detached('[data-kind="reading-menu"]')
  await detached('.page-flag')
  await tap(44, 420)
  await flag.waitFor()
  await menu()
  await button('笔记').tap()
  await editor.waitFor()
  await button('选一句').tap()
  await el('.pick-sentence').waitFor()
  const point = await el('article p')
    .nth(1)
    .evaluate((p) => {
      const t = p.firstChild,
        start = t.textContent.indexOf('树影')
      const range = new Range()
      range.setStart(t, start)
      range.setEnd(t, start + 2)
      const r = range.getBoundingClientRect()
      return [r.left + r.width / 2, r.top + r.height / 2]
    })
  await tap(...point)
  await editor.waitFor()
  assert.equal(await editor.locator('blockquote').innerText(), '树影落在纸上。')
  assert((await editor.boundingBox()).height < 400, 'Keep the original readable')
  await note.fill('原文旁的想法')
  await button('湖蓝').tap()
  await button('保存笔记').tap()
  await el('.page-comment').waitFor()
  assert.equal(
    await page.evaluate(() => {
      const range = Array.from(CSS.highlights.get('moyu5e92cb'))[0]
      return range.startContainer.parentElement === document.querySelectorAll('article p')[1]
    }),
    true,
    'Highlight must be on the chosen instance of the sentence',
  )
  await tap(...point)
  await note.fill('原文旁修改的想法')
  await button('保存笔记').tap()
  await detached('dialog[open]')
  await menu()
  await button('阅读设置').tap()
  await button('夜间').tap()
  await button('日间').waitFor()
  await checkSystemBars('.reader')
  const nightColor = await page.evaluate(() => window.systemBarColor)
  await back()
  await detached('[data-kind="reading-menu"]')
  await back()
  await el('.book-grid').waitFor()
  assert.equal(await page.evaluate(() => window.readingFullScreen), false)
  await checkSystemBars('html')
  assert.notEqual(await page.evaluate(() => window.systemBarColor), nightColor)
  await el('.book-body[title="页边笔记"]').first().tap()
  await flag.waitFor()
  await el('.page-comment').tap()
  await page.waitForFunction(
    () => document.querySelector('.margin-editor textarea')?.value === '原文旁修改的想法',
  )
  await back()
  await flag.tap()
  await detached('.page-flag')
  assert.equal(await el('.page-comment').count(), 1)
  await menu()
  await button('阅读设置').tap()
  await button('翻页').tap()
  await button('纵向滚动').tap()
  await button('完成').tap()
  await detached('dialog[open]')
  await el('.read-area').evaluate((view) => {
    view.scrollTop = 1080
  })
  await page.waitForTimeout(160)
  await pull(288, 117)
  await flag.waitFor()
  assert.equal(await el('.read-area').evaluate((view) => view.scrollTop), 1080)
  await pull(288, 117)
  await detached('.page-flag')
  assert.equal(await el('.read-area').evaluate((view) => view.scrollTop), 1080)
  await client.detach()
  assert.deepEqual(errors, [])
  console.log(
    'Immersive bridge, taps, pull bookmarks, anchored notes, highlights, edit and reopen, vertical reading passed',
  )
}

// A browser can report that every font loaded even if it drew a system
// replacement glyph. Ask the renderer which face drew the actual text.
async function checkHan() {
  const name = 'books/25288.json'
  const book = JSON.parse(
    (files ? Buffer.from(files[prefix + name]) : await readFile(resolve(base, name))).toString(),
  )
  assert.equal(book.chapters.length, 18)
  const text = book.chapters.map((c) => c.html.replace(/<[^>]+>/g, '')).join('')
  assert.doesNotMatch(text, /[□?\uFFFD\uE000-\uF8FF]|【[^】]+】/u)
  assert.match(text, /狌狌/)
  assert.match(text, /𪊨/)
  const chars = Array.from(new Set(Array.from(text).filter((c) => /\p{Script=Han}/u.test(c))))
  assert(chars.length > 2000)
  const client = await context.newCDPSession(page)
  await client.send('DOM.enable')
  await client.send('CSS.enable')
  for (const font of ['思源宋体', '思源黑体', '朱雀仿宋', '霞鹜文楷']) {
    await page.evaluate((font) => localStorage.setItem('moyu-pref', JSON.stringify({ font })), font)
    await page.reload()
    await el('.book-body[title="山海经"]').first().tap()
    const para = el('.read-area .flow article p').first()
    await para.waitFor()
    await para.evaluate(async (p, chars) => {
      const probe = document.createElement('span')
      probe.style.cssText = 'position:absolute;left:-9000px;width:600px'
      for (const [id, value] of [
        ['han-body', chars.join('')],
        ['han-miao', '淼'],
        ['han-rare', '𠮷𪚥𰻞𱁬𳑹'],
      ]) {
        const span = document.createElement('span')
        span.id = id
        span.textContent = value
        probe.appendChild(span)
      }
      p.prepend(probe)
      void probe.offsetHeight
      await document.fonts.ready
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    }, chars)
    const { root } = await client.send('DOM.getDocument')
    for (const [selector, count] of [
      ['#han-body', chars.length],
      ['#han-miao', 1],
      ['#han-rare', 5],
    ]) {
      const { nodeId } = await client.send('DOM.querySelector', { nodeId: root.nodeId, selector })
      const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId })
      assert.equal(
        fonts.reduce((sum, f) => sum + f.glyphCount, 0),
        count,
        font + ' ' + selector,
      )
      assert(
        fonts.every((f) => f.isCustomFont),
        font + ' unexpected fallback ' + JSON.stringify(fonts),
      )
      if (font === '朱雀仿宋' && selector === '#han-miao')
        assert.match(fonts[0].familyName, /Fang Extension|Zhuque/)
    }
    console.log(font, chars.length, 'distinct book characters and 6 probes, all from local webfonts')
  }
  await client.detach()
  assert.deepEqual(errors, [])
}

async function checkLongChapter() {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const titlePrefix = '长章回归'
  const outcomes = []
  await page.addInitScript(() => {
    localStorage.setItem('latice-taught-turns', '1')
    localStorage.setItem(
      'moyu-pref',
      JSON.stringify({
        turnAxis: 'horizontal',
        turnEffect: 'slide',
        turnSpeed: 280,
        publisherLayout: false,
        mode: 'screen',
        reverseSwipe: false,
        size: 20,
      }),
    )
    localStorage.setItem(
      'latice-webdav',
      JSON.stringify({ url: 'https://test.invalid/dav/', space: 'c'.repeat(32), user: 'fixture' }),
    )
    window.LaticeDav = {
      request(raw) {
        const q = JSON.parse(raw)
        const payload = JSON.parse(sessionStorage.getItem('remote-fixture') || '{}')
        if (q.action === 'put')
          sessionStorage.setItem('remote-fixture', JSON.stringify(JSON.parse(q.body).entries))
        queueMicrotask(() =>
          window.laticeDavReply({
            id: q.id,
            status: q.action === 'put' ? 204 : 200,
            etag: '"fixture-v1"',
            body: JSON.stringify({ version: 'latice-progress/1', space: q.space, entries: payload }),
          }),
        )
      },
    }
    window.geometry = () => {
      const f = document.querySelector('.reader .flow')
      if (!f) return null
      const pitch = f.clientWidth + 32
      const first = f.querySelector('[data-column-run]')
      return {
        chapter: Number(f.dataset.chapterIndex),
        page: Math.round(f.scrollLeft / pitch),
        last: Math.round((f.firstElementChild.scrollWidth + 32) / pitch) - 1,
        groups: f.querySelectorAll('[data-column-run]').length,
        hidden: f.querySelectorAll('[data-column-run][hidden]').length,
        first: first ? Math.round((first.scrollWidth + 32) / pitch) : 0,
      }
    }
  })
  const fixture = (name) => {
    const paragraph = '水从山出，风生草木之间。山下有树，树下有石，行若千里，未见尽头。'
    const body = Array.from(
      { length: 6400 },
      (_, i) => '<p>第' + String(i + 1).padStart(4, '0') + '段。' + paragraph + '</p>',
    ).join('')
    const files = {
      'META-INF/container.xml': '<container><rootfile full-path="OPS/book.opf"/></container>',
      'OPS/book.opf':
        '<package><metadata><title>' +
        name +
        '</title></metadata><manifest><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>',
      'OPS/a.xhtml': '<html><body><h1>第一章 ' + name + '</h1>' + body + '</body></html>',
      'OPS/b.xhtml': '<html><body><h1>第二章</h1><p>不可提前跳入第二章。</p></body></html>',
    }
    const buffer = Buffer.from(
      zipSync(Object.fromEntries(Object.entries(files).map(([key, v]) => [key, strToU8(v)]))),
    )
    return { name: name + '.epub', mimeType: 'application/epub+zip', buffer }
  }
  async function settled() {
    await page.waitForFunction(
      () => {
        const g = window.geometry()
        return g && !g.hidden
      },
      null,
      { timeout: 20000 },
    )
    await page.waitForTimeout(440)
    return page.evaluate(() => window.geometry())
  }
  for (const mode of ['rapid', 'exit', 'percent']) {
    const name = titlePrefix + mode
    const file = fixture(name)
    const id = createHash('sha256').update(file.buffer).digest('hex')
    await page.goto(origin + '/index.html')
    await el('.book-grid').waitFor()
    await page.evaluate(
      ({ mode, id }) => {
        window.acted = null
        const observer = new MutationObserver(() => {
          const article = document.querySelector('.reader article[data-column-runs]')
          if (!article) return
          observer.disconnect()
          const before = window.geometry()
          const result = (window.acted = { before })
          if (mode === 'percent') {
            const payload = JSON.parse(sessionStorage.getItem('remote-fixture') || '{}')
            payload[id] = {
              updatedAt: Date.now() + 1e5,
              progress: { chapter: 0, ratio: 0.71, percent: 0.355 },
            }
            sessionStorage.setItem('remote-fixture', JSON.stringify(payload))
            window.dispatchEvent(new Event('online'))
            return
          }
          const count = mode === 'rapid' ? Math.max(48, before.first + 1) : 2
          let accepted = 0
          for (let i = 0; i < count; i++) {
            const key = new KeyboardEvent('keydown', {
              key: 'ArrowRight',
              code: 'ArrowRight',
              bubbles: true,
              cancelable: true,
            })
            if (!document.body.dispatchEvent(key)) accepted++
          }
          result.accepted = accepted
          result.target = count
          result.immediate = window.geometry()
          if (mode === 'exit') {
            window.dispatchEvent(new Event('pagehide'))
            result.exited = window.laticeSystemBack()
          }
        })
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['data-column-runs'],
        })
      },
      { mode, id },
    )
    await el('input[type=file]').first().setInputFiles(file)
    await page.waitForFunction(() => !!window.acted, null, { timeout: 20000 })
    const report = await page.evaluate(() => window.acted)
    const result = { mode, ...report }
    if (mode === 'exit') {
      await el('.book-grid').waitFor()
      await page.waitForTimeout(180)
      result.saved = await page.evaluate(
        (id) => JSON.parse(localStorage.getItem('moyu-positions') || '{}')[id]?.progress,
        id,
      )
      await page.reload()
      await el('.book-grid').waitFor()
      const item = el('.book-body[title="' + name + '"]').first()
      if (await item.count()) await item.tap()
      else await el('input[type=file]').first().setInputFiles(file)
    }
    const after = await settled()
    result.after = after
    if (mode === 'percent') {
      result.target = Math.round(0.71 * after.last)
      result.saved = await page.evaluate(
        (id) => JSON.parse(localStorage.getItem('moyu-positions') || '{}')[id]?.progress,
        id,
      )
    }
    result.pass =
      report.before.hidden > 0 &&
      after.chapter === 0 &&
      after.page === result.target &&
      (mode === 'percent' ? result.saved?.ratio === 0.71 : report.accepted === result.target) &&
      (mode !== 'exit' ||
        (report.exited && result.saved && Math.round(result.saved.ratio * after.last) === result.target))
    console.log(JSON.stringify(result))
    outcomes.push(result)
    await back()
    await el('.book-grid').waitFor()
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(
    outcomes.filter((r) => !r.pass).map((r) => r.mode),
    [],
    'long chapter pre-layout navigation',
  )
}

// A captured pen can leave the page and re-enter far from its last point.
// The samples on either side of the gap are not an eraser sweep.
async function leaveAndReenter(input, board, across) {
  const box = await board.boundingBox()
  for (const [type, y] of [
    ['mousePressed', .07], ['mouseMoved', -.1], ['mouseMoved', .83], ['mouseReleased', .83],
  ]) {
    await input.send('Input.dispatchMouseEvent', {
      type, pointerType: 'pen', button: 'left', buttons: type === 'mouseReleased' ? 0 : 1,
      x: box.x + across * box.width, y: box.y + y * box.height,
      clickCount: 1, force: type === 'mouseReleased' ? 0 : .65,
    })
  }
}

async function checkPdfInk() {
  const pdf = await PDFDocument.create()
  pdf.addPage([400, 500]).drawText('Ink', { x: 48, y: 405 })
  await el('input[type=file]').first().setInputFiles({
    name: '擦除测试.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  })
  const canvas = el('.page-ink')
  const openTools = async () => {
    await el('.moyu-pdf-text span').filter({ hasText: 'Ink' }).waitFor()
    const area = await el('.reader .read-area').boundingBox()
    await page.touchscreen.tap(area.x + area.width / 2, area.y + area.height / 2)
    await button('批注').tap()
    await el('.page-ink[data-writing=true]').waitFor()
  }
  const hasInk = () => canvas.evaluate((c) =>
    c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v),
  )
  const waitForInk = async (count) => {
    await page.waitForFunction(() => document.querySelector('.page-ink-status')?.textContent !== '保存中…')
    const actual = await page.evaluate(async () => {
      const rows = await new Promise((resolve) => {
        const db = indexedDB.open('moyu-library')
        db.onsuccess = () => {
          const q = db.result.transaction('books').objectStore('books').getAll()
          q.onsuccess = () => {
            db.result.close()
            resolve(q.result)
          }
        }
      })
      return rows.flatMap((b) => b.marks || []).filter((m) => m.pdfInk).flatMap((m) => m.ink).length
    })
    assert.equal(actual, count, 'PDF stroke count on disk')
    assert.equal(await hasInk(), !!count, 'PDF preview must match storage')
  }
  const input = await context.newCDPSession(page)
  const swipe = async (dx, dy, barrel = false) => {
    const box = await canvas.boundingBox()
    for (const [type, sign] of [['mousePressed', -1], ['mouseMoved', 1], ['mouseReleased', 1]]) {
      await input.send('Input.dispatchMouseEvent', {
        type,
        x: box.x + box.width / 2 + sign * dx,
        y: box.y + box.height / 2 + sign * dy,
        pointerType: 'pen',
        button: barrel ? 'right' : 'left',
        buttons: type === 'mouseReleased' ? 0 : barrel ? 2 : 1,
        force: 0.65,
        clickCount: 1,
      })
    }
  }
  await openTools()
  await swipe(50, 0)
  await waitForInk(1)
  await page.evaluate(() => { window.LaticeReading.stylusButton = () => 1 })
  await leaveAndReenter(input, canvas, .5)
  await waitForInk(1)
  await swipe(0, 54)
  await waitForInk(0)
  await button('撤销笔迹').tap()
  await waitForInk(1)
  await page.evaluate(() => { delete window.LaticeReading.stylusButton })
  await button('完成批注').tap()
  await back()
  await el('.book-grid').waitFor()
  await el('.book-body[title="擦除测试"]').first().tap()
  await openTools()
  await button('橡皮').tap()
  // The two pointer samples both miss the pen line, but the sweep crosses it.
  await swipe(0, 54)
  await waitForInk(0)
  await button('撤销笔迹').tap()
  await waitForInk(1)
  await button('钢笔').tap()
  await swipe(0, 54, true)
  await waitForInk(0)
  assert.equal(await button('钢笔').getAttribute('aria-pressed'), 'true')
  await button('撤销笔迹').tap()
  await waitForInk(1)
  await button('橡皮').tap()
  const box = await canvas.boundingBox()
  const x = box.x + box.width / 2, y = box.y + box.height / 2 + 8
  await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  assert.equal(await hasInk(), false, 'The stroke disappears while touching it')
  await input.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
  await waitForInk(1)
  await page.touchscreen.tap(x, y)
  await waitForInk(0)
  await button('完成批注').tap()
  await back()
  await el('.book-grid').waitFor()
  await page.evaluate(() => localStorage.setItem('latice-brushes', JSON.stringify({ buttonErase: false })))
  await page.reload()
  await el('.book-body[title="擦除测试"]').first().tap()
  await openTools()
  await waitForInk(0)
  await page.evaluate(() => { window.LaticeReading.stylusButton = () => 1 })
  await swipe(50, 0)
  await waitForInk(1)
  await swipe(0, 54)
  await waitForInk(2)
  await page.evaluate(() => { window.LaticeReading.stylusButton = () => 2 })
  await swipe(20, 25)
  await waitForInk(0)
  await input.detach()
  assert.deepEqual(errors, [])
  console.log('PDF saved ink, fast sweep, undo, barrel, touch and reload OK')
}

async function checkMarginInk() {
  await page.setViewportSize({ width: 360, height: 790 })
  await page.goto(origin + '/index.html')
  await el('.book-grid').waitFor()
  await el('.book-body[title="浮生六记"]').first().tap()
  await el('article').waitFor()
  await page.waitForTimeout(460)
  const input = await context.newCDPSession(page)
  const line = async (x, y, w = 32, barrel = false) => {
    for (let i = 0; i <= 8; i++)
      await input.send('Input.dispatchMouseEvent', {
        type: i === 0 ? 'mousePressed' : i === 8 ? 'mouseReleased' : 'mouseMoved',
        x: x + (w * i) / 8,
        y,
        pointerType: 'pen',
        button: barrel ? 'right' : 'left',
        buttons: i === 8 ? 0 : barrel ? 2 : 1,
        clickCount: 1,
        force: i === 8 ? 0 : 0.64,
      })
  }
  async function begin() {
    const size = page.viewportSize()
    await page.touchscreen.tap(size.width / 2, Math.floor(size.height * 0.61))
    await button('更多').tap()
    await button('原页手写').tap()
    await el('.read-ink-sheet[data-manual=true]').waitFor()
  }
  const saved = () => page.evaluate(readMarginDraft)
  const preview = el('.read-ink-preview')
  const centers = () =>
    preview.evaluate((canvas) => {
      const { width, height } = canvas
      const data = canvas.getContext('2d').getImageData(0, 0, width, height).data
      const groups = [[], []]
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 10) continue
        groups[data[i] > data[i + 2] ? 1 : 0].push([
          (((i / 4) % width) * canvas.clientWidth) / width,
          (Math.floor(i / 4 / width) * canvas.clientHeight) / height,
        ])
      }
      return groups.map((a) =>
        a.length
          ? [a.reduce((s, b) => s + b[0], 0) / a.length, a.reduce((s, b) => s + b[1], 0) / a.length]
          : null,
      )
    })
  await begin()
  await line(84, 137)
  // Writing the next short stroke of the same character must not hit-test
  // the entire chapter again. A later stroke far away still gets its own link.
  await page.evaluate(() => {
    window.hitTests = 0
    const caret = document.caretRangeFromPoint.bind(document)
    document.caretRangeFromPoint = (...args) => { window.hitTests++; return caret(...args) }
  })
  await line(88, 140, 9)
  assert.equal(await page.evaluate(() => window.hitTests), 0)
  const joined = await saved()
  assert.equal(joined.ink[1].margin.offset, joined.ink[0].margin.offset)
  await button('撤销本次笔画').tap()
  await page.evaluate(() => { delete document.caretRangeFromPoint })
  const inkOrigin = () => el('.read-ink-sheet').evaluate((c) => c.getBoundingClientRect().top)
  const originY = await inkOrigin()
  await button('切换墨色').tap()
  assert.equal(await inkOrigin(), originY, 'The hidden reading toolbar shifted the ink sheet')
  await button('朱红').tap()
  await button('粗笔触').tap()
  await page.waitForTimeout(210)
  await button('移到顶部').tap()
  await line(186, 294)
  const record = await saved()
  assert.equal(record.ink.length, 2)
  const margins = record.ink.map((i) => i.margin)
  assert.notEqual(margins[0].offset, margins[1].offset)
  await button('撤销本次笔画').tap()
  assert.equal((await saved()).ink.length, 1)
  await page.keyboard.press('Control+Shift+z')
  assert.equal((await saved()).ink.length, 2)
  await button('保存原页手写').tap()
  await preview.waitFor()
  const at = async () => {
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(420)
    const coords = await centers()
    const points = await page.evaluate((margins) => {
      const text = document.querySelector('.flow article')
      return margins.map((a) => {
        const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT)
        let offset = a.offset,
          node
        while ((node = walker.nextNode())) {
          if (offset < node.length) {
            const r = new Range()
            r.setStart(node, offset)
            r.setEnd(node, offset + 1)
            const box = r.getBoundingClientRect()
            return [box.left, box.top]
          }
          offset -= node.length
        }
      })
    }, margins)
    console.log('centers', coords, points)
    return coords.map((p, i) => p && [p[0] - points[i][0], p[1] - points[i][1]])
  }
  const before = await at()
  await page.waitForTimeout(210)
  await page.touchscreen.tap(180, 432)
  await button('阅读设置').tap()
  for (let i = 0; i < 3; i++) await button('增大字号').tap()
  await page.touchscreen.tap(180, 432)
  const after = await at()
  for (let i = 0; i < 2; i++) {
    assert(before[i] && after[i])
    assert(Math.hypot(before[i][0] - after[i][0], before[i][1] - after[i][1]) < 2.5)
  }
  const [first] = await centers()
  await page.waitForTimeout(210)
  await begin()
  await line(first[0] - 3, first[1], 9, true)
  await page.waitForTimeout(120)
  assert.equal((await centers())[0], null, 'Pen button erases saved strokes by default')
  assert.equal((await saved()).erased.length, 1, 'An eraser-only edit must have a recovery record')
  await button('撤销本次笔画').tap()
  assert.equal(await saved(), undefined, 'Undo cleared the pending erasure')
  await button('橡皮').tap()
  // A second tap shows scope options. Explicit protection must still work.
  await button('橡皮').tap()
  assert.equal(await button('含已保存').getAttribute('aria-pressed'), 'true')
  await button('仅本次').tap()
  await line(first[0] - 3, first[1], 9)
  await page.waitForTimeout(120)
  assert.ok((await centers())[0], 'Respect the user-selected scope')
  await button('退出原页手写').tap()
  await detached('.read-ink-tools')
  await begin()
  await button('橡皮').tap()
  await page.touchscreen.tap(...first)
  await page.waitForTimeout(210)
  assert.equal((await centers())[0], null)
  await button('撤销本次笔画').tap()
  await page.waitForTimeout(150)
  assert.ok((await centers())[0])
  await button('重做本次笔画').tap()
  await button('保存原页手写').tap()
  await detached('.read-ink-tools')
  await back()
  await el('.book-grid').waitFor()
  await page.reload()
  await el('.book-grid').waitFor()
  await el('.book-body[title="浮生六记"]').first().tap()
  await preview.waitFor()
  await page.waitForTimeout(210)
  const final = await centers()
  assert(!final[0] && final[1])
  // A pen stroke can be the first action in ordinary reading mode. Tapping
  // the eraser must keep editing open beyond the normal quick-save timeout.
  await line(96, 358)
  await button('橡皮').tap()
  await page.waitForTimeout(1600)
  assert.equal(await button('橡皮').getAttribute('aria-pressed'), 'true')
  await page.touchscreen.tap(109, 358)
  assert.equal(await saved(), undefined, 'Finger can erase a fresh stylus stroke')
  await button('撤销本次笔画').tap()
  assert.equal((await saved()).ink.length, 1)
  await button('重做本次笔画').tap()
  await button('退出原页手写').tap()
  await detached('.read-ink-tools')
  assert.ok((await centers())[1], 'Unrelated ink remains')
  // Direct pen input in reading mode auto-saves. A hardware eraser must
  // still work without opening a menu or finding a fresh text anchor.
  const inkAt = (x, y) => preview.evaluate((c, [x, y]) => {
    const box = c.getBoundingClientRect()
    const i = (x - box.left) * c.width / box.width
    const j = (y - box.top) * c.height / box.height
    return c.getContext('2d').getImageData(i - 3, j - 3, 6, 6).data.some((v, k) => k % 4 === 3 && v)
  }, [x, y])
  await line(122, 232)
  await button('橡皮').waitFor()
  await detached('.read-ink-tools')
  assert(await inkAt(134, 232))
  // Simulate a process kill before commit. Restore the journal after undoing
  // the visible edit so the database still has the original pair of marks.
  await begin()
  await button('橡皮').tap()
  await page.touchscreen.tap(134, 232)
  await button('钢笔').tap()
  await line(110, 254)
  const interrupted = await page.evaluate(() => Object.entries(localStorage).filter(([key]) =>
    key.startsWith('latice-ink:') || (key.startsWith('latice-margin-') && !/-(width|ink)$/.test(key)),
  ))
  assert((await saved()).ink.length === 1 && (await saved()).erased.length === 1)
  await button('撤销本次笔画').tap()
  await button('撤销本次笔画').tap()
  await button('退出原页手写').tap()
  await detached('.read-ink-tools')
  await back()
  await el('.book-grid').waitFor()
  await page.evaluate((entries) => { for (const [key, value] of entries) localStorage.setItem(key, value) }, interrupted)
  await page.reload()
  await el('.book-grid').waitFor()
  await el('.book-body[title="浮生六记"]').first().tap()
  await preview.waitFor()
  await page.waitForFunction(() => !Object.keys(localStorage).some((key) =>
    key.startsWith('latice-ink:') || (key.startsWith('latice-margin-') && !/-(width|ink)$/.test(key)),
  ))
  await page.waitForTimeout(400)
  assert.equal(await inkAt(134, 232), false, 'Recovered the interrupted erasure')
  assert(await inkAt(122, 254), 'Recovered the stroke made after the erasure')
  await page.evaluate(() => { document.caretRangeFromPoint = undefined })
  await line(119, 254, 8, true)
  await el('.read-ink-tools').waitFor()
  await detached('.read-ink-tools')
  await page.evaluate(() => { delete document.caretRangeFromPoint })
  assert.equal(await inkAt(122, 254), false)
  assert.ok((await centers())[1])
  await begin()
  await page.evaluate(() => {
    localStorage.setItem('latice-brushes', JSON.stringify({ buttonErase: false }))
    window.penChecks = []
    window.nativeButton = 1
    window.LaticeReading.stylusButton = (x, y, when) => {
      window.penChecks.push({ x, y, when })
      return window.nativeButton
    }
    document.querySelector('.read-ink-sheet').dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 300,
      isPrimary: true, clientX: 120, clientY: 240, width: 70, height: 50,
    }))
  })
  await line(128, 252)
  assert.equal((await saved()).ink.length, 1, 'Disabling the barrel button keeps a regular pen')
  await page.evaluate(() => { window.nativeButton = 2 })
  await leaveAndReenter(input, el('.read-ink-sheet'), .38)
  assert.equal((await saved())?.ink.length, 1, 'An excursion off the page must not erase ink on return')
  await input.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: 137, y: 252, button: 'left', pointerType: 'pen',
    buttons: 1, clickCount: 1, force: 0.65,
  })
  await el('.read-ink-cursor').waitFor()
  await input.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: 137, y: 252, button: 'left', pointerType: 'pen',
    buttons: 0, clickCount: 1, force: 0,
  })
  await el('.read-ink-cursor').waitFor({ state: 'hidden' })
  assert.equal(await saved(), undefined, 'A native inverted pen can erase even when barrel is disabled')
  const checks = await page.evaluate(() => window.penChecks)
  assert.equal(checks.length, 3, 'Only pen down gets a native tool check')
  assert(Math.abs(checks[0].x - 128 / 360) < .01 && Math.abs(checks[0].y - 252 / 790) < .01)
  assert(Number.isFinite(checks[0].when) && checks[1].when >= checks[0].when)
  await button('撤销本次笔画').tap()
  await page.keyboard.press('Control+s')
  await detached('.read-ink-tools')
  assert(await inkAt(137, 252))
  await back()
  await el('.book-grid').waitFor()
  await tab('书签笔记').tap()
  await button('回到原文').first().tap()
  await el('.read-ink-preview').waitFor()
  await page.waitForTimeout(350)
  assert(await inkAt(137, 252), 'The note list should lead back to the actual ink')
  await back()
  await el('.mk-content').first().waitFor()
  await page.setViewportSize({ width: 800, height: 360 })
  const row = await el('.mk-content').first().boundingBox()
  assert(row.y < 230, 'A landscape journal should show the first note above the tab bar')
  await button('手写笔记').first().tap()
  const board = el('.ink-canvas')
  await board.waitFor()
  await page.waitForFunction(() => {
    const box = document.querySelector('.ink-canvas').getBoundingClientRect()
    return box.width > box.height && box.width > 300
  })
  await page.evaluate(() => { window.nativeButton = 1 })
  const expectDrawing = (drawn) => page.waitForFunction((drawn) => {
    const c = document.querySelector('.ink-canvas')
    if (!c || c.width < 20 || c.height < 20) return false
    const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    return pixels.some((alpha, i) => i % 4 === 3 && alpha > 96) === drawn
  }, drawn)
  await pen()
  await expectDrawing(true)
  await page.evaluate(() => { window.nativeButton = 2 })
  await leaveAndReenter(input, board, .3)
  await expectDrawing(true)
  await pen()
  await expectDrawing(false)
  await button('撤销笔画').tap()
  await expectDrawing(true)
  // Rotation adjusts fit only. The drawn sheet keeps its original dimensions.
  await page.setViewportSize({ width: 360, height: 790 })
  await page.waitForFunction(() => {
    const box = document.querySelector('.ink-canvas').getBoundingClientRect()
    return box.width > box.height && box.width <= 360
  })
  await expectDrawing(true)
  await input.detach()
  assert.deepEqual(errors, [])
  console.log('2 independently linked lines, palette, width, dock, undo/redo and saved erasure OK')
}

async function checkKeyboard() {
  const press = (key) => page.keyboard.press(key)
  const currentTab = (name) => tab(name).and(el('[aria-current="page"]')).waitFor()
  for (const [key, name] of [
    ['2', '书库'],
    ['3', '书签笔记'],
    ['4', '我的'],
    ['1', '我的书架'],
  ]) {
    await press('Control+' + key)
    await currentTab(name)
  }
  await el('input[type=file]')
    .first()
    .setInputFiles({
      name: '外接键盘.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        Array.from({ length: 128 }, (_, i) => '段落' + i + '。水从山出，风生草木之间。').join('\n'),
      ),
    })
  await el('.reader.focus article p').first().waitFor()
  const size = () =>
    el('article p')
      .first()
      .evaluate((e) => parseFloat(getComputedStyle(e).fontSize))
  const initial = await size()
  await press('Control+d')
  await el('.page-flag').waitFor()
  await press('Control+d')
  await detached('.page-flag')
  await press('Control+=')
  await page.waitForFunction(
    (s) => parseFloat(getComputedStyle(document.querySelector('article p')).fontSize) > s,
    initial,
  )
  await press('Control+-')
  await page.waitForFunction(
    (s) => parseFloat(getComputedStyle(document.querySelector('article p')).fontSize) === s,
    initial,
  )
  await press('End')
  await page.waitForFunction(() => {
    const f = document.querySelector('.flow')
    return f.scrollLeft > 0 && f.scrollLeft >= f.scrollWidth - f.clientWidth - 2
  })
  await press('Home')
  await page.waitForFunction(() => document.querySelector('.flow').scrollLeft === 0)
  await press('Control+n')
  const editor = el('[data-kind="page-note"] textarea')
  await editor.waitFor()
  await editor.fill('在正文旁记一笔。')
  await press('Home')
  assert(await editor.evaluate((e) => e.selectionStart === 0))
  await button('保存笔记').tap()
  await detached('[data-kind="page-note"]')
  await el('.page-comment').waitFor()
  await back()
  await el('.book-grid').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Four sections, toggle bookmark, zoom, chapter bounds, anchored note and input shortcut isolation passed',
  )
}

async function checkLanguage() {
  const locales = ['zh-Hans', 'zh-Hant', 'ja', 'ko', 'en', 'fr', 'de', 'es', 'ru']
  const options = el('[data-kind="language"] .language-options')
  const option = (tag) => options.locator('[data-language="' + tag + '"]')
  const active = (tag) => el('html[lang="' + tag + '"]').waitFor({ state: 'attached' })
  const selected = async (tag) => {
    await option(tag).and(el('[aria-pressed="true"]')).waitFor()
    assert.equal(await options.locator('[aria-pressed="true"]').count(), 1)
  }
  const open = async () => {
    await el('.tabs button:visible').last().tap()
    await personal.locator('[data-action="language"]').tap()
    await options.waitFor()
  }
  const changeDevice = async (tag, expected) => {
    await page.evaluate((tag) => {
      Object.defineProperties(navigator, {
        language: { configurable: true, value: tag },
        languages: { configurable: true, value: [tag] },
      })
      window.dispatchEvent(new Event('languagechange'))
    }, tag)
    await option('system').locator('small[lang="' + expected + '"]').waitFor()
  }

  // No language methods on the mock bridge. Start with the browser locale and no saved preference.
  await active('fr')
  await open()
  assert.deepEqual(
    (await options.locator('button').evaluateAll((buttons) => buttons.map((b) => b.dataset.language))).sort(),
    ['system', ...locales].sort(),
  )
  await selected('system')
  for (const [tag, expected] of [
    ['zh-HK', 'zh-Hant'],
    ['zh-Hans-HK', 'zh-Hans'],
    ['zh-Hant-CN', 'zh-Hant'],
    ['it-IT', 'en'],
  ]) {
    await changeDevice(tag, expected)
    await active(expected)
    await selected('system')
  }

  for (const locale of locales) {
    await option(locale).tap()
    await active(locale)
    await selected(locale)
    const title = await el('[data-kind="language"] h2').innerText()
    assert.equal(title === '界面语言', locale === 'zh-Hans', 'Language sheet title for ' + locale)
  }
  await changeDevice('ja-JP', 'ja')
  await active('ru')
  await selected('ru')
  await page.reload()
  await active('ru')
  await open()
  await selected('ru')
  await option('system').tap()
  await selected('system')
  await active('fr')
  await changeDevice('ko-KR', 'ko')
  await active('ko')
  await page.reload()
  await active('fr')
  await el('.book-grid').waitFor()

  // Content can exactly match a translated control. A global text replacement would corrupt it.
  await el('input[type=file]')
    .first()
    .setInputFiles({
      name: '书库.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('界面语言\n\n跟随系统\n\n书签'),
    })
  await el('.reader.focus article').getByText('界面语言', { exact: true }).first().waitFor()
  await page.touchscreen.tap(180, 380)
  await el('.reading-bars[data-kind="reading-menu"]').waitFor()
  assert.equal(await el('.rbar-title strong').innerText(), '书库')
  assert.match(await el('.rbar-title .rbar-sub').innerText(), /Page 1/)
  await button('Notes').tap()
  const draft = el('[data-kind="page-note"]')
  await draft.locator('textarea').fill('草稿已保存')
  await draft.getByRole('heading', { name: 'Brouillon enregistré' }).waitFor()
  assert.equal(await draft.locator('textarea').inputValue(), '草稿已保存')
  await draft.getByRole('button', { name: 'Enregistrer', exact: true }).tap()
  await detached('[data-kind="page-note"]')
  await back()
  await el('.book-body[title="书库"]').first().waitFor()
  assert.match(await el('.resume-info').first().innerText(), /Texte/)
  // Android can report a different device locale from the embedded browser.
  await page.evaluate(() => {
    const bridge = window.LaticeReading
    bridge.systemLanguage = () => 'zh-TW'
    bridge.language = () => window.nativeChoice || 'system'
    bridge.setLanguage = (tag) => {
      window.nativeChoice = tag
      return true
    }
    window.dispatchEvent(new Event('languagechange'))
  })
  await active('zh-Hant')
  await open()
  await option('es').tap()
  await active('es')
  assert.equal(await page.evaluate(() => window.nativeChoice), 'es')
  await option('system').tap()
  await active('zh-Hant')
  assert.equal(await page.evaluate(() => window.nativeChoice), 'system')
  assert.deepEqual(errors, [])
  console.log('System locale, native bridge, nine language choices, persistence, reset and original text passed')
}

async function runChecks() {
  if (process.argv.includes('--margin-ink')) return checkMarginInk()
  if (process.argv.includes('--long-chapter')) return checkLongChapter()
  const response = await page.goto(origin + '/index.html')
  assert.equal(response.headers()['content-security-policy'], policy)
  await el('.book-grid').waitFor()
  if (process.argv.includes('--reading-menu')) {
    const { checkReadingMenu } = await import('./reading-menu-android.mjs')
    await checkReadingMenu(page, back, origin)
    assert.deepEqual(errors, [])
    return
  }
  if (process.argv.includes('--sharing')) {
    const { checkSharing } = await import('./sharing-android.mjs')
    await checkSharing(page, back, origin)
    assert.deepEqual(errors, [])
    return
  }
  if (process.argv.includes('--home-actions')) {
    const { checkHomeActions } = await import('./home-actions-android.mjs')
    await checkHomeActions(page, back, origin)
    assert.deepEqual(errors, [])
    return
  }
  if (process.argv.includes('--preload')) {
    // Hold the idle book read across a tap, native cancellation and a retry.
    // Both opens must use the same bytes and only the second can mount.
    await page.addInitScript(() => {
      const fetch = window.fetch.bind(window)
      const paused = new Promise((resolve) => { window.releaseSample = resolve })
      window.sampleReads = []
      window.fetch = async (resource, init) => {
        if (/^\/books\/\d+\.json$/.test(String(resource))) {
          window.sampleReads.push(resource)
          await paused
        }
        return fetch(resource, init)
      }
    })
    await page.reload()
    await page.waitForFunction(() => window.sampleReads.length)
    const feature = el('.book-feature').first()
    await feature.tap()
    await el('dialog.library-progress[open]').waitFor()
    await page.evaluate(() => document.dispatchEvent(new Event('latice-cancel-open')))
    await detached('dialog.library-progress')
    await feature.tap()
    await el('dialog.library-progress[open]').waitFor()
    await page.evaluate(() => window.releaseSample())
    await el('.reader.focus article').first().waitFor()
    assert.equal(await page.evaluate(() => window.sampleReads.length), 1)
    await back()
    await el('.book-grid').waitFor()
    assert.equal(await el('.reader, .phone-opening, dialog.library-progress').count(), 0)
    // The PDF has mounted but its first paint has not reached the native
    // cover. Cancel must exit the reader here too, just like Android Back.
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.evaluate(() => {
      window.LaticeReading.beginBook = (id) => { window.coverTicket = id }
      window.LaticeReading.finishBook = (id, painted) => { window.coverEnd = [id, painted] }
      document.addEventListener('latice-pdf-ready', (event) => {
        event.stopPropagation()
        window.cancelledPdf = window.coverTicket
        document.dispatchEvent(new CustomEvent('latice-cancel-book', { detail: window.coverTicket }))
      }, { capture: true, once: true })
    })
    const samplePdf = await PDFDocument.create()
    samplePdf.addPage([400, 500]).drawText('Cancel on first paint')
    await el('input[type=file]').first().setInputFiles({
      name: '取消打开.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(await samplePdf.save()),
    })
    await page.waitForFunction(() => window.cancelledPdf && window.coverEnd)
    assert.deepEqual(await page.evaluate(() => window.coverEnd), [await page.evaluate(() => window.cancelledPdf), false])
    await el('.book-grid').waitFor()
    assert.equal(await el('.reader').count(), 0)
    assert.deepEqual(errors, [])
    console.log('Idle sample read, immediate reopen, cancel during parsing and during PDF paint passed')
    return
  }
  if (process.argv.includes('--imports')) {
    const { checkImports } = await import('./import-android.mjs')
    await checkImports(page, back)
    assert.deepEqual(errors, [])
    return
  }
  if (process.argv.includes('--first-page')) {
    const { checkFirstPage } = await import('./first-page.mjs')
    await checkFirstPage(page, back)
    assert.deepEqual(errors, [])
    return
  }
  if (process.argv.includes('--pdf-ink')) return checkPdfInk()
  if (languageOnly) return checkLanguage()
  if (process.argv.includes('--keyboard')) return checkKeyboard()
  if (pageMarksOnly) return checkPageMarks()
  if (hanOnly) return checkHan()
  if (localEpubOnly) return checkLocalEpub()
  await back(false)
  assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0)
  // The shelf quotation uses 23 characters of the original face. The whole
  // reading font is intentionally loaded only once the cover is gone.
  const quote = await el('.title-excerpt').first().evaluate(async (node) => {
    const faces = await document.fonts.load('600 23px "Latice Shelf"', node.textContent)
    return [getComputedStyle(node).fontFamily, faces[0]?.status]
  })
  assert.match(quote[0], /Latice Shelf/)
  assert.equal(quote[1], 'loaded')
  // The app and sheets must share an interface face. Reader typography is independent.
  const uiFace = (selector) =>
    el(selector)
      .first()
      .evaluate((e) => getComputedStyle(e).fontFamily)
  const initialFace = await uiFace('.library-bar h1')
  assert.deepEqual(
    (await el('.tabs button:visible').allInnerTexts()).map((s) => s.trim()),
    ['首页', '书库', '笔记', '我的'],
  )
  assert.equal(await icon('菜单').count(), 0, 'Home no longer uses a settings popup')
  await button('导入书籍').waitFor()
  await tab('书签笔记').tap()
  const penButton = el('.utilities .write-now')
  await penButton.waitFor()
  const centered = await penButton.evaluate((button) => {
    const icon = button.querySelector('svg').getBoundingClientRect()
    const box = button.getBoundingClientRect()
    return (
      box.width >= 44 &&
      box.height >= 44 &&
      Math.abs(icon.left + icon.right - box.left - box.right) < 2 &&
      Math.abs(icon.top + icon.bottom - box.top - box.bottom) < 2
    )
  })
  assert(centered, 'The pen icon should be centered in its circular control')
  await tab('我的').tap()
  await personal.waitFor()
  assert.equal(await el('dialog[open]').count(), 0, 'Personal settings should be a primary page')
  assert.equal(await uiFace('.personal-page button'), initialFace)
  await personal.getByText('外观与主题', { exact: true }).tap()
  await el('.ui-type summary').tap()
  for (const [name, id] of [
    ['思源黑体 · Inter', 'sans'],
    ['自动', 'system'],
  ]) {
    await el('.ui-type').getByRole('button', { name, exact: true }).tap()
    await page.waitForFunction((id) => document.documentElement.dataset.uiFont === id, id)
    assert.equal(await uiFace('.phone-head h2'), await uiFace('.library-bar h1'))
  }
  assert.equal(await uiFace('.phone-head h2'), initialFace)
  await back()
  await detached('dialog[open]')
  await personal.waitFor()
  await back()
  await el('.book-grid').waitFor()
  await el('[title="管理浮生六记"]').first().tap()
  await button('图书信息').tap()
  await button('保存修改').tap()
  await detached('dialog[open]')
  await el('[title="管理浮生六记"]').first().tap()
  await button('加入收藏').tap()
  await detached('dialog[open]')
  await tab('书库').tap()
  await keyword.waitFor()
  const statusFilter = el('select[aria-label="阅读状态"]')
  await statusFilter.selectOption({ label: '已收藏' })
  await el('.book-body[title="浮生六记"]').waitFor()
  assert.equal(await el('.book-body').count(), 1, 'Only favourites should remain')
  await statusFilter.selectOption({ index: 0 })
  await keyword.tap()
  await el('.shelf-search input').fill('沈复')
  await el('.book-body[title="浮生六记"]').waitFor()
  assert.equal(await el('.book-body').count(), 1, 'Author search must narrow the library')
  await back()
  await detached('.shelf-search')
  assert.equal(await keyword.inputValue(), '', 'Android back should retain the empty search bar')
  await back()
  await el('.book-grid').waitFor()
  await el('.book-body[title="浮生六记"]').tap()
  await el('article').waitFor()
  await page.touchscreen.tap(180, 400)
  await button('阅读设置').tap()
  await button('全部阅读设置').tap()
  await el('dialog[open]').waitFor()
  await button('完成').tap()
  await detached('dialog[open]')
  assert(await el('article').isVisible())
  await back()
  await el('.book-grid').waitFor()

  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (const label of ['First', 'Second'])
    pdf.addPage([400, 500]).drawText(label, { x: 40, y: 350, font, size: 24 })
  await el('input[type=file]')
    .first()
    .setInputFiles({
      name: '手机阅读.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(await pdf.save()),
    })
  await el('.moyu-pdf-text span').filter({ hasText: 'First' }).waitFor()
  assert(
    workers.some((url) => url.includes('/pdf.worker.')),
    'PDF.js must start a dedicated worker',
  )
  const pdfBox = await el('.reader .read-area').boundingBox()
  const tapPdf = (x) => page.touchscreen.tap(pdfBox.x + x * pdfBox.width, pdfBox.y + pdfBox.height * 0.5)
  await tapPdf(0.87)
  await el('.moyu-pdf-text span').filter({ hasText: 'Second' }).waitFor()
  await tapPdf(0.12)
  await el('.moyu-pdf-text span').filter({ hasText: 'First' }).waitFor()
  await tapPdf(0.5)
  await button('批注').tap()
  await el('.page-ink-bar').waitFor()
  await button('完成批注').tap()
  await detached('.page-ink-bar')
  await tapPdf(0.87)
  await el('.moyu-pdf-text span').filter({ hasText: 'Second' }).waitFor()
  await back()
  await el('.book-grid').waitFor()

  const text = '离线导入测试。桌上有一本翻开的书。'
  await el('input[type=file]')
    .first()
    .setInputFiles({
      name: '随读随记.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(text),
    })
  await el('article').filter({ hasText: text }).waitFor()
  await page.touchscreen.tap(180, 400)
  await button('笔记').tap()
  await button('展开编辑器').tap()
  const input = el('.quick-note textarea')
  const note = '随手记下测试笔迹'
  await input.fill(note)
  await button('选择笔记本').tap()
  await el('[data-kind=note-folders]').waitFor()
  await back()
  await detached('[data-kind=note-folders]')
  assert.equal(await input.inputValue(), note)
  // Include a photo so the backup crosses the Android bridge in multiple writes.
  await el('.quick-note input[type=file]').setInputFiles('public/covers.png')
  await button('查看图片 1').waitFor()
  await button('手写').tap()
  await pen()
  await page.getByText(/1 笔/).waitFor()
  await icon('撤销笔画').tap()
  await icon('重做笔画').tap()
  await page.getByText(/1 笔/).waitFor()
  await button('导出图片').tap()
  assert.equal((await exported('.png')).subarray(1, 4).toString(), 'PNG')
  // An inline image splits the note into the original paragraph and a
  // focused continuation field below the image. Save from the latter.
  assert.equal(await input.count(), 2)
  assert.equal(await input.first().inputValue(), note)
  const afterPhoto = el('.quick-note textarea[aria-label="笔记内容"]')
  assert.equal(await afterPhoto.inputValue(), '')
  await afterPhoto.press('Control+Enter')
  await detached('dialog[open]')
  await back()
  await el('.book-grid').waitFor()

  await page.reload()
  await el('.book-body[title="随读随记"]').tap()
  await el('article').filter({ hasText: text }).waitFor()
  await back()
  await tab('书签笔记').tap()
  await el('.mk-content').filter({ hasText: note }).locator('.ink-thumb').waitFor()
  await tab('我的').tap()
  await personal.waitFor()
  assert.equal(await button('设备同步').count(), 0)
  await personal.getByText('迁移与备份', { exact: true }).tap()
  await page.evaluate(() => {
    window.failWrite = true
  })
  await button('导出备份').tap()
  await page.waitForFunction(() => window.cancelled)
  assert.equal(await page.evaluate(() => window.exports.length), 0)
  await button('导出备份').tap()
  const bytes = await exported('.json')
  assert(bytes.length > 192 * 1024, 'Backup should require multiple writes')
  const backup = JSON.parse(bytes.toString())
  assert.equal(backup.version, 'moyu-notes/1')
  const saved = backup.items.find((b) => b.title === '随读随记').marks.find((item) => item.note === note)
  assert.equal(saved.ink.length, 1)
  assert(saved.photos[0].startsWith('data:image/'))
  const points = saved.ink[0].points
  assert(points.length >= 3 && points[0][2] < points.at(-1)[2], 'Pen pressure should survive export')
  await page.reload()
  await el('.book-grid').waitFor()

  const longText = Array.from(
    { length: 64 },
    (_, i) =>
      '段落' +
      (i + 1) +
      ' 春风轻轻吹过山坡，远处的房子也亮起了一盏灯。我放下手里读了一半的书，起身去窗边看雨。',
  ).join('\n')
  await el('input[type=file]')
    .first()
    .setInputFiles({ name: '雨夜.txt', mimeType: 'text/plain', buffer: Buffer.from(longText) })
  const flow = el('.read-area .flow').first()
  await flow.locator('article').waitFor()
  await page.evaluate(() => document.fonts.ready)
  const tap = async (x = 0.5, y = 0.5) => {
    const r = await el('.reader .read-area').first().boundingBox()
    await page.touchscreen.tap(r.x + r.width * x, r.y + r.height * y)
  }
  const pos = () => flow.evaluate((f) => Math.round(f.scrollLeft / (f.clientWidth + 32)))
  const waitPos = (i) =>
    page.waitForFunction(
      (expected) => {
        const f = document.querySelector('.read-area .flow')
        return f && Math.round(f.scrollLeft / (f.clientWidth + 32)) === expected
      },
      i,
      { timeout: 3500 },
    )
  const readingMenu = async (y = 0.5) => {
    await tap(0.5, y)
    const menu = el('[data-kind="reading-menu"]')
    await menu.waitFor()
    await menu.getByRole('button', { name: '阅读设置', exact: true }).waitFor()
    assert.equal(await el('dialog[open]').count(), 0)
    assert.equal(
      await page.evaluate(() => window.controls?.[0]),
      false,
      'System volume should work while the menu is open',
    )
  }
  const submenu = async () => {
    await readingMenu()
    await button('阅读设置').tap()
    await button('翻页').tap()
    await el('.turn-options').waitFor()
  }
  const control = (label) => el('.turn-options label').filter({ hasText: label }).locator('input')
  const volume = (d) => page.evaluate((step) => window.laticeVolume(step), d)
  const closeSettings = async () => {
    await button('完成').tap()
    await detached('dialog[open]')
  }
  const volumeEnabled = (expected) =>
    page.waitForFunction((value) => window.controls?.[0] === value, expected)
  const rows = [0.12, 0.5, 0.88]
  const clickColumns = async (index, keys) => {
    await volumeEnabled(keys)
    for (const y of rows) {
      await tap(0.87, y)
      await waitPos(index + 1)
      await tap(0.12, y)
      await waitPos(index)
      await readingMenu(y)
      await back()
      await detached('dialog[open]')
      await volumeEnabled(keys)
      assert.equal(await pos(), index, 'The middle column must not turn a page')
    }
  }
  assert.equal(await pos(), 0)
  assert(await flow.evaluate((f) => f.scrollWidth > 5 * f.clientWidth), 'Long book must be paginated')
  await clickColumns(0, false)
  await submenu()
  await control('音量键翻页').check()
  await volume(1)
  assert.equal(await pos(), 0, 'Volume key bypass in settings')
  await closeSettings()
  await clickColumns(0, true)
  await volume(1)
  await waitPos(1)
  await volume(1)
  await waitPos(2)
  const client = await context.newCDPSession(page)
  const touches = async (type, coords) =>
    client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: coords.map(([x, y], i) => ({ x, y, id: i + 1 })),
    })
  const swipe = async (from, to) => {
    await touches('touchStart', [from])
    for (let i = 1; i <= 5; i++) {
      await page.waitForTimeout(40)
      await touches('touchMove', [from.map((n, k) => n + ((to[k] - n) * i) / 5)])
    }
    await page.waitForTimeout(150)
    await touches('touchEnd', [])
  }
  await swipe([285, 414], [78, 414])
  await waitPos(3)
  await back()
  await el('.book-grid').waitFor()
  assert.equal(await page.evaluate(() => window.controls[0]), false)
  // Simulate an upgrade from every retired zone map. Read preferences from
  // storage on a cold start, including one override belonging to this book.
  for (const zones of ['reverse', 'both', 'vertical', 'menu']) {
    await page.evaluate((tapZones) => {
      const pref = JSON.parse(localStorage.getItem('moyu-pref') || '{}')
      if (tapZones === 'menu') {
        const { id } = JSON.parse(localStorage.getItem('moyu-last-section'))
        localStorage.setItem('moyu-book-prefs', JSON.stringify({ [id]: { ...pref, tapZones } }))
      } else localStorage.setItem('moyu-pref', JSON.stringify({ ...pref, tapZones }))
    }, zones)
    await page.reload()
    await el('.book-body[title="雨夜"]').first().tap()
    await waitPos(3)
    await clickColumns(3, true)
    await submenu()
    await control('音量键翻页').uncheck()
    await closeSettings()
    await clickColumns(3, false)
    await volume(1)
    assert.equal(await pos(), 3, 'Volume key bypass when disabled')
    await submenu()
    await control('音量键翻页').check()
    await closeSettings()
    await volumeEnabled(true)
    if (zones !== 'menu') {
      await back()
      await el('.book-grid').waitFor()
    }
  }
  await submenu()
  await control('对调音量加减键').check()
  await closeSettings()
  await volumeEnabled(true)
  await volume(1)
  await waitPos(2)
  await clickColumns(2, true)
  await submenu()
  await button('纵向滚动').tap()
  await button('无').tap()
  await closeSettings()
  await flow.locator('article').waitFor()
  const top = () =>
    el('.read-area')
      .first()
      .evaluate((v) => v.scrollTop)
  const clickScroll = async (keys) => {
    await volumeEnabled(keys)
    for (const y of rows) {
      const prev = await top()
      await tap(0.86, y)
      await page.waitForFunction((n) => document.querySelector('.read-area').scrollTop > n + 200, prev)
      await tap(0.14, y)
      await page.waitForFunction(
        (n) => Math.abs(document.querySelector('.read-area').scrollTop - n) < 2,
        prev,
      )
      await readingMenu(y)
      await back()
      await detached('dialog[open]')
      await volumeEnabled(keys)
      assert(Math.abs((await top()) - prev) < 2, 'Opening the menu must not move the text')
    }
  }
  await clickScroll(true)
  await submenu()
  await control('音量键翻页').uncheck()
  await closeSettings()
  await clickScroll(false)
  await submenu()
  await control('音量键翻页').check()
  await closeSettings()
  await volumeEnabled(true)
  const beforeSwipe = await top()
  await swipe([170, 600], [172, 420])
  await page.waitForFunction((n) => document.querySelector('.read-area').scrollTop > n + 50, beforeSwipe)
  await page.waitForTimeout(440)
  await submenu()
  await button('横向翻页').tap()
  await button('推移').tap()
  await control('音量键翻页').uncheck()
  await back()
  await el('[data-kind="reading-menu"]').waitFor()
  await button('手写').tap()
  await el('dialog.ink-window[open]').waitFor()
  const choosePaper = async (color, template) => {
    await button('纸张样式').tap()
    await button(color).tap()
    await button(template).tap()
    await el('dialog.paper-chooser').getByRole('button', { name: '完成' }).tap()
    await detached('dialog.paper-chooser')
  }
  const sheet = el('.mi-paper .ink-canvas')
  const rect = await sheet.boundingBox()
  assert(rect.height > rect.width, 'Portrait sheet expected')
  const mid = [rect.x + rect.width * 0.5, rect.y + rect.height * 0.5]
  await touches('touchStart', [
    [mid[0] - 15, mid[1]],
    [mid[0] + 15, mid[1]],
  ])
  await touches('touchMove', [
    [mid[0] - 47, mid[1]],
    [mid[0] + 47, mid[1]],
  ])
  await touches('touchEnd', [])
  await page.waitForFunction(() => document.querySelector('.mi-level').textContent !== '100%')
  await button('缩放选项').tap()
  await button('复位画布').tap()
  await page.setViewportSize({ width: 800, height: 360 })
  await button('缩放选项').tap()
  await el('.mi-zoom').waitFor()
  const tools = await el('.mi-tools').boundingBox()
  const zoomStrip = await el('.mi-zoom').boundingBox()
  assert(zoomStrip.y >= tools.y + tools.height, 'Zoom must not cover landscape tools')
  await button('缩放选项').tap()
  await page.setViewportSize({ width: 360, height: 800 })
  await page.waitForFunction(() => {
    const b = document.querySelector('.ink-canvas').getBoundingClientRect()
    return b.width > 340 && b.height > b.width
  })
  assert(await icon('撤销笔画').isDisabled(), 'Pinching should not draw a dot')
  await choosePaper('暖米', '康奈尔')
  await pen()
  await button('套索').tap()
  const where = (x, y) => [rect.x + x * rect.width, rect.y + y * rect.height]
  await page.mouse.move(...where(0.06, 0.16))
  await page.mouse.down()
  for (const p of [
    [0.55, 0.16],
    [0.55, 0.53],
    [0.06, 0.53],
    [0.06, 0.16],
  ])
    await page.mouse.move(...where(...p), { steps: 4 })
  await page.mouse.up()
  await button('复制选区').tap()
  await button('取消选择').tap()
  await button('橡皮').tap()
  await button('局部擦').tap()
  await page.mouse.click(...where(0.28, 0.24))
  await icon('撤销笔画').tap()
  await icon('加一页').tap()
  await choosePaper('雾蓝', '待办')
  await button('图形').tap()
  await button('矩形').tap()
  await pen()
  await button('导出图片').tap()
  const png = await exported('.png')
  assert.equal(png.readUInt32BE(16), 1600)
  assert.equal(png.readUInt32BE(20), 2240)
  await button('保存').tap()
  await detached('dialog[open]')
  await client.detach()
  await back()
  await el('.book-grid').waitFor()
  await page.reload()
  await tab('书签笔记').tap()
  await el('.mi-preview button').first().tap()
  await el('.mi-preview button').filter({ hasText: '第 2 / 2 页' }).waitFor()
  assert(
    await el('.mi-preview .ink-thumb')
      .first()
      .evaluate((c) => c.clientWidth >= 125),
  )
  await tab('我的').tap()
  await personal.getByText('迁移与备份', { exact: true }).tap()
  await button('导出备份').tap()
  const stored = JSON.parse((await exported('.json')).toString())
  const ink = stored.items.find((b) => b.title === '雨夜').marks[0].ink
  assert.equal(ink.length, 3)
  assert.deepEqual(
    ink.map((s) => [s.sheet || 0, s.paper, s.tint, s.portrait]),
    [
      [0, 6, 1, true],
      [0, 6, 1, true],
      [1, 7, 2, true],
    ],
  )
  assert.equal(ink[2].points.length, 5)

  assert.deepEqual(errors, [])
  console.log(
    apk || base,
    'Android WebView assets, CSP, four-tab navigation, favourite filtering, library search, back, offline EPUB/TXT, PDF worker and paging, keyboard, full-height tap columns, legacy zones, vertical taps, swipe, chapter position, volume bridge, pressure ink, pinch, lasso, templates and multi-page exports passed',
  )
}

try {
  await runChecks()
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
}
