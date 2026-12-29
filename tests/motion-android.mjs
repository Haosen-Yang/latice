// node tests/motion-android.mjs [assets-directory] or --apk [path/to/latice-Android.apk] [--gestures | --first-open]
// Serve only the files shipped to the WebView, without the desktop HTTP server.
import { strict as assert } from 'node:assert'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { unzipSync } from 'fflate'
import { chromium, devices } from 'playwright'

const [target, file] = process.argv.slice(2).filter((arg) => !['--slow-cpu', '--gestures', '--first-open'].includes(arg))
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
const browser = await chromium.launch({
  channel: process.platform === 'win32' ? 'msedge' : undefined,
  args: process.env.LATICE_SOFTWARE === '1' ? ['--disable-gpu'] : [],
})
const context = await browser.newContext({
  ...devices['Pixel 7'],
  locale: 'zh-CN',
  viewport: { width: 360, height: 800 },
  reducedMotion: 'no-preference',
})
const page = await context.newPage()
if (process.argv.includes('--slow-cpu')) {
  const cpu = await context.newCDPSession(page)
  await cpu.send('Emulation.setCPUThrottlingRate', { rate: 4 })
}
page.setDefaultTimeout(8000)
const errors = []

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
// Sample rendered frames and count transitions even when an opening is cancelled
// before its first paint. Timings are diagnostics, never machine-dependent pass criteria.
await page.addInitScript(() => {
  if (location.search === '?first-open') return
  window.LaticeReading = { apply() {} }
  if (location.search === '?native' || location.search === '?slow-shelf') {
    window.intro = []
    if (location.search === '?slow-shelf') {
      document.addEventListener('latice-shelf-ready', (event) => {
        window.heldShelf = true
        event.stopImmediatePropagation()
      }, { capture: true, once: true })
    }
    // CSS may load the serif face for the visible shelf quotation. Only
    // explicit FontFaceSet.load calls are speculative reading warm-ups.
    window.warmedFonts = []
    const loadFont = document.fonts.load.bind(document.fonts)
    document.fonts.load = (...args) => {
      window.warmedFonts.push(args[0])
      return loadFont(...args)
    }
    window.LaticeReading.beginIntro = (dark) => {
      window.intro.push(dark ? 'dark' : 'light')
      return true
    }
    window.LaticeReading.endIntro = (animate) => {
      window.intro.push(animate ? 'fade' : 'stop')
      return true
    }
    document.addEventListener('latice-shelf-ready', () => window.intro.push('shelf'))
  }
  const probe = (window.motionProbe = {
    cold: [],
    longTasks: [],
    longFrames: [],
    opens: 0,
    plays: 0,
    style: '',
    frames: [],
    blank: [],
    cancel: false,
    duplicate: false,
    presses: [],
  })
  if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
    new PerformanceObserver((list) => {
      for (const task of list.getEntries())
        probe.longTasks.push({ startMs: Math.round(task.startTime), durationMs: Math.round(task.duration) })
    }).observe({ type: 'longtask', buffered: true })
  }
  // Distinguish slow app tasks from a compositor or off-screen WebView that
  // simply stops requesting frames. Only collect metadata for frames over 50 ms.
  if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
    new PerformanceObserver((list) => {
      for (const f of list.getEntries())
        probe.longFrames.push({
          startMs: Math.round(f.startTime),
          durationMs: Math.round(f.duration),
          renderMs: f.renderStart ? Math.round(f.startTime + f.duration - f.renderStart) : 0,
          scripts: f.scripts.map((s) => ({
            source: s.sourceURL?.split('/').at(-1),
            fn: s.sourceFunctionName || s.invokerType,
            durationMs: Math.round(s.duration),
            layoutMs: Math.round(s.forcedStyleAndLayoutDuration),
          })),
        })
    }).observe({ type: 'long-animation-frame', buffered: true })
  }
  document.addEventListener(
    'pointerdown',
    (event) => {
      probe.presses.push({
        time: event.timeStamp,
        target: event.target.closest('.book-body')
          ? 'book'
          : event.target.closest('.read-area')
            ? 'read'
            : 'other',
      })
    },
    true,
  )
  const query = (selector) => document.querySelector(selector)
  const first = new WeakSet()
  new MutationObserver((mutations) => {
    for (const change of mutations) {
      if (change.target.matches?.('.launch[data-playing]') && !first.has(change.target)) {
        first.add(change.target)
        probe.plays++
        probe.style = change.target.querySelector('.launch-book') ? 'book' : 'glow'
      }
      for (const node of change.addedNodes)
        if (node.matches?.('.phone-opening')) {
          probe.opens++
          if (probe.cancel) {
            probe.cancel = false
            probe.handled = window.laticeSystemBack()
          }
        }
    }
  }).observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-playing'],
  })
  let running = false
  function sample(time) {
    requestAnimationFrame(sample)
    const launch = query('.launch[data-playing]')
    const opening = query('.phone-opening')
    const shelf = query('.book-grid')
    const flow = query('.reader .read-area .flow[data-pages="true"]')
    if (!running && !(launch || shelf)) return
    running = true
    if (document.querySelectorAll('.launch,.phone-opening').length > 1) probe.duplicate = true
    if (!shelf && !opening && !launch && !flow) probe.blank.push(Math.round(time))
    if (launch) probe.cold.push(time)
    let position = null,
      faded = false
    if (flow?.clientWidth) {
      const style = getComputedStyle(flow.querySelector('article') || flow)
      const gap = parseFloat(style.columnGap)
      const pitch = flow.clientWidth + (Number.isFinite(gap) ? gap : 32)
      // During a composite turn, scrollLeft is the destination. Sample
      // the actual paper under the finger so a jumped frame is visible.
      const shift = style.transform === 'none' ? 0 : new DOMMatrixReadOnly(style.transform).m41
      position = Math.abs(flow.scrollLeft - shift) / pitch
      faded = getComputedStyle(flow).opacity < 0.99
    }
    probe.frames.push({
      time,
      callbackMs: Math.round(performance.now()),
      position,
      faded,
      opening: !!opening,
      edge: !!query('.page-seam:not([hidden])'),
    })
  }
  requestAnimationFrame(sample)
})

const el = (s) => page.locator(s)
const button = (name) => page.getByRole('button', { name, exact: true })
const back = async () =>
  assert(await page.evaluate(() => window.laticeSystemBack()), 'Android back not handled')
const layers = '.launch,.phone-opening,.book-transition,.page-seam:not([hidden])'
const metrics = {}
const out = resolve(process.env.LATICE_MOTION_OUT || '.verify/motion-android')
await mkdir(out, { recursive: true })
const probe = () => page.evaluate(() => window.motionProbe)
async function clearLayers() {
  await el(layers).first().waitFor({ state: 'detached' })
  await page.evaluate(() => document.fonts.ready)
}
async function shelf() {
  await el('.book-grid').waitFor()
  await el(layers).first().waitFor({ state: 'detached' })
  assert.equal(await el('.reader').count(), 0)
}
// Measure contrast inside the page, excluding headers and the OS status area.
// This catches an opaque paper layer even if all reader elements are mounted.
async function visible(name) {
  const bytes = await page.screenshot({ scale: 'css', path: resolve(out, name + '.png') })
  const contrast = await page.evaluate(async (b64) => {
    const bitmap = await createImageBitmap(
      new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' }),
    )
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    const pixels = ctx.getImageData(24, 150, canvas.width - 48, canvas.height - 300).data
    const shades = Array(256).fill(0)
    for (let i = 0; i < pixels.length; i += 4)
      shades[Math.round((pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3)]++
    let total = 0
    const dark = shades.findIndex((n) => (total += n) > 200)
    total = 0
    const bright = 255 - shades.reverse().findIndex((n) => (total += n) > 200)
    return bright - dark
  }, bytes.toString('base64'))
  assert(contrast > 30, name + ' looks blank, contrast ' + contrast)
}
function intervals(name, frames) {
  const gaps = frames
    .slice(1)
    .map((t, i) => Math.round(t - frames[i]))
    .sort((a, b) => a - b)
  metrics[name] = {
    frames: frames.length,
    elapsedMs: Math.round(frames.at(-1) - frames[0]),
    p95Ms: gaps[Math.floor(0.95 * gaps.length)],
    maxMs: gaps.at(-1),
  }
}
async function verifyPage(expected) {
  await el('.read-area .flow article').waitFor()
  await clearLayers()
  await page.waitForFunction((n) => {
    const frames = window.motionProbe.frames.slice(-5)
    return (
      frames.length === 5 &&
      frames.every(
        (f) => f.position !== null && Math.abs(n - f.position) < 0.01 && !f.faded && !f.edge && !f.opening,
      )
    )
  }, expected)
  assert.equal(await el('.reader').count(), 1)
  assert.equal(await el('dialog[open]').count(), 0)
  assert(
    await el('.flow article').evaluate((article) => {
      const bounds = article.parentElement.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(article)
      return Array.from(range.getClientRects()).some(
        (r) =>
          r.right > bounds.left &&
          r.left < bounds.right &&
          r.bottom > bounds.top &&
          r.top < bounds.bottom &&
          r.width > 1,
      )
    }),
    'No visible text on page ' + expected,
  )
}
async function tap(direction) {
  const box = await el('.reader .read-area').boundingBox()
  await page.touchscreen.tap(box.x + box.width * (0.5 + 0.36 * direction), box.y + 0.5 * box.height)
}
function openingFrames(name, state, start = 0) {
  const opening = state.frames.slice(start).filter((f) => f.opening)
  assert(opening.length, name + ' did not paint')
  intervals(
    name,
    opening.map((f) => f.time),
  )
  const click = state.presses.filter((p) => p.target === 'book').at(-1)
  assert(click, name + ' was not triggered by the book')
  metrics[name].firstFrameMs = Math.max(0, Math.round(opening[0].callbackMs - click.time))
}
async function burst(name, steps, expected, instant = false) {
  const from = await page.evaluate(() => window.motionProbe.frames.length)
  for (const step of steps) await tap(step)
  await verifyPage(expected)
  const frames = (await probe()).frames.slice(from)
  intervals(
    name,
    frames.map((f) => f.time),
  )
  if (instant)
    assert(
      !frames.some((f) => f.faded || f.edge || Math.abs(f.position - Math.round(f.position)) > 0.01),
      name + ' unexpectedly animated',
    )
  assert.equal(await el(layers).count(), 0)
}
async function effect(name) {
  await tap(0)
  await el('[data-kind="reading-menu"]').waitFor()
  await button('阅读设置').tap()
  await button('翻页').tap()
  const options = el('.turn-options [data-turn-choice="turnEffect"]')
  const active = await options.locator('button[aria-pressed=true]').innerText()
  await options.getByRole('button', { name, exact: true }).tap()
  await button('完成').tap()
  await el('dialog[open]').waitFor({ state: 'detached' })
  return active
}
async function checkTrace() {
  const state = await probe()
  assert(!state.duplicate, 'Overlapping launch/open layers')
  assert.deepEqual(state.blank, [], 'Frame lacked shelf, reader and transition')
  assert.deepEqual(errors, [])
}
async function measureMotion() {
  await page.goto(origin + '/index.html')
  await shelf()
  const cold = await probe()
  assert.equal(cold.plays, 1, 'Expected one launch')
  assert.equal(cold.style, 'book', 'Default entrance should open the book mark')
  assert(cold.cold.length >= 2, 'Launch never reached multiple display frames')
  intervals('launch', cold.cold)
  // Cold interaction is the first real tap. Screenshots can stall the browser
  // compositor for multiple frames, so defer pixel checks until all timings finish.
  await el('.book-feature').first().tap()
  await verifyPage(0)
  const first = await probe()
  assert.equal(first.opens, 1, 'First tap should open exactly one book')
  openingFrames('firstOpen', first)
  await burst('firstTurn', [1], 1)
  await burst('firstReturn', [-1], 0)
  await back()
  await shelf()

  const title = '翻页回归'
  const text = Array.from(
    { length: 180 },
    (_, i) => '段落' + (i + 1) + ' 山峰映入水中，春风轻轻吹过河面，远处的屋子也亮起了一盏灯。',
  ).join('\n')
  await el('input[type=file]')
    .first()
    .setInputFiles({ name: title + '.txt', mimeType: 'text/plain', buffer: Buffer.from(text) })
  await verifyPage(0)
  await back()
  await shelf()
  const book = el('.book-body[title="' + title + '"]').first()
  const before = await probe()
  await book.tap()
  await verifyPage(0)
  const opened = await probe()
  assert.equal(opened.opens, before.opens + 1, 'A tap should start exactly one opening')
  openingFrames('open', opened, before.frames.length)
  await burst('single', [1], 1)
  await burst('rapid', [1, 1, 1, 1], 5)
  await burst('reverse', [-1, -1, 1, -1], 3)
  const original = await effect('无')
  assert.notEqual(original, '无', 'Test requires motion enabled on first run')
  await burst('none', [1, 1, -1], 4, true)
  await effect(original)
  await back()
  await shelf()
  await checkTrace()
  const trace = await probe()
  await writeFile(resolve(out, 'trace.json'), JSON.stringify(trace, null, 2))
  console.log('Long tasks in the first navigation', trace.longTasks)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await shelf()
  await book.tap()
  await verifyPage(4)
  const reduced = await probe()
  assert.equal(reduced.plays + reduced.opens, 0, 'System reduced motion ignored')
  await burst('reduced', [1, -1, -1], 3, true)
  await checkTrace()

  await back()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  for (const legacy of [{ launch: 'off' }, { launchStyle: 'glow' }]) {
    await page.evaluate((value) => localStorage.setItem('moyu-design', JSON.stringify(value)), legacy)
    await page.reload()
    await shelf()
    assert.equal((await probe()).style, 'book', 'Legacy settings changed the Android entrance')
    await checkTrace()
  }
  // Fresh navigation keeps the timed trace independent of screen capture.
  await visible('shelf')
  const old = await probe()
  await page.evaluate(() => {
    window.motionProbe.cancel = true
  })
  await el('.book-feature').first().tap()
  await page.waitForFunction(() => window.motionProbe.handled !== undefined)
  assert((await probe()).handled, 'Opening did not consume Android back')
  await shelf()
  await visible('cancelled')
  const cancelled = await probe()
  assert.equal(cancelled.opens, old.opens + 1, 'Cancellation reopened the book')
  assert(
    !cancelled.frames.slice(old.frames.length).some((f) => f.position !== null),
    'Cancelled book appeared under transition',
  )
  await book.tap()
  await verifyPage(3)
  await visible('opened')
  await tap(-1)
  await verifyPage(2)
  await visible('reversed')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await tap(1)
  await verifyPage(3)
  await visible('reduced')
  await checkTrace()
  // The Android host must not fade its layer until the WebView has a shelf.
  // This checks the bridge contract. Only a device can time native rendering.
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.evaluate(() => {
    localStorage.setItem('moyu-design', JSON.stringify({ launchStyle: 'book' }))
    localStorage.setItem('moyu-night', 'true')
  })
  // On very cold Android starts the WebView can take longer than the old
  // four-second timeout. A time limit alone must not reveal an empty window.
  await page.goto(origin + '/index.html?slow-shelf')
  await page.waitForFunction(() => window.heldShelf === true)
  await page.waitForTimeout(4200)
  assert.deepEqual(await page.evaluate(() => window.intro), ['dark'])
  assert.equal(await el('.launch[data-native]').count(), 1)
  await page.evaluate(() => document.dispatchEvent(new Event('latice-shelf-ready')))
  await shelf()
  assert.deepEqual(await page.evaluate(() => window.intro), ['dark', 'shelf', 'fade'])
  await page.goto(origin + '/index.html?native')
  await shelf()
  assert.deepEqual(await page.evaluate(() => window.intro), ['dark', 'shelf', 'fade'])
  // Hold the native cover for several frames after the shelf is ready.
  // A WebView idle slot during that time is not an invitation to load the editor.
  await page.waitForTimeout(240)
  assert.deepEqual(await page.evaluate(() => window.warmedFonts), [])
  const speculative = await page.evaluate(() =>
    performance.getEntriesByType('resource')
      .map((r) => new URL(r.name).pathname)
      .filter((name) => /\/(Reader-|QuickNote-|openings\.json|xiaolai\.css)/.test(name)),
  )
  assert.deepEqual(speculative, [], 'Book and note preloads ran under the native intro')
  await page.evaluate(() => document.dispatchEvent(new Event('latice-intro-finished')))
  await page.waitForFunction(() => performance.getEntriesByType('resource').some((r) => /\/Reader-.*\.js$/.test(r.name)))
  // Tap in the same task as the handoff, before the first idle callback.
  // Keep the default text face pending until we know the tap requested it.
  await page.reload()
  await shelf()
  const requested = await page.evaluate(() => {
    const load = document.fonts.load.bind(document.fonts)
    const gate = new Promise((resolve) => { window.releaseFont = resolve })
    document.fonts.load = (...args) => {
      const pending = load(...args)
      return args[0].includes('Noto Serif SC') ? gate.then(() => pending) : pending
    }
    document.dispatchEvent(new Event('latice-intro-finished'))
    document.querySelector('.book-feature').click()
    return window.warmedFonts
  })
  assert(requested.some((font) => font.includes('Noto Serif SC')), 'An immediate tap missed the default font')
  await page.waitForFunction(() => performance.getEntriesByType('resource').some((r) => /\/Reader-.*\.js$/.test(r.name)))
  assert.equal(await el('.reader article').count(), 0, 'Chapter mounted before the reading font was ready')
  await page.evaluate(() => window.releaseFont())
  await el('.reader article').first().waitFor()
  await clearLayers()
  await back()
  await shelf()
  // A delayed Android button event from an earlier open must not close the
  // next book, even when the first parsing job has not yet resolved.
  await page.reload()
  await shelf()
  await page.evaluate(() => {
    const load = document.fonts.load.bind(document.fonts)
    const gate = new Promise((resolve) => { window.releaseFont = resolve })
    document.fonts.load = (...args) => gate.then(() => load(...args))
    window.opens = []
    window.endedOpens = []
    window.LaticeReading.beginBook = (ticket) => window.opens.push(ticket)
    window.LaticeReading.finishBook = (ticket, painted) => window.endedOpens.push([ticket, painted])
    window.cancelLift = (ticket) => document.dispatchEvent(new CustomEvent('latice-cancel-book', { detail: ticket }))
    document.dispatchEvent(new Event('latice-intro-finished'))
    document.querySelector('.book-feature').click()
  })
  await el('.busy').waitFor()
  const firstTicket = await page.evaluate(() => window.opens[0])
  assert(Number.isInteger(firstTicket), 'Expected native book opening')
  await page.evaluate(() => window.cancelLift(window.opens[0]))
  await shelf()
  assert.deepEqual(await page.evaluate(() => window.endedOpens), [[firstTicket, false]])
  await page.evaluate(() => document.querySelector('.book-feature').click())
  await el('.busy').waitFor()
  const nextTicket = await page.evaluate(() => window.opens[1])
  assert(nextTicket > firstTicket)
  await page.evaluate(() => {
    window.cancelLift(window.opens[0])
    window.releaseFont()
  })
  await el('.reader article').first().waitFor()
  await page.waitForFunction(() => window.endedOpens.length === 2)
  assert.deepEqual(await page.evaluate(() => window.endedOpens), [[firstTicket, false], [nextTicket, true]])
  await back()
  await shelf()
  // The optional font must be available even on an immediate first open.
  await page.evaluate(() => {
    const prefs = JSON.parse(localStorage.getItem('moyu-pref') || '{}')
    localStorage.setItem('moyu-pref', JSON.stringify({ ...prefs, font: '小赖字体' }))
  })
  await page.reload()
  await shelf()
  await page.evaluate(() => document.dispatchEvent(new Event('latice-intro-finished')))
  await el('.book-feature').first().tap()
  await el('article').first().waitFor()
  assert(await page.evaluate(async () => {
    const faces = await document.fonts.load('20px "Xiaolai SC"', '山')
    return faces.length > 0 && faces.every((face) => face.status === 'loaded')
  }), 'Selected typeface missing on the first page')
  assert.deepEqual(errors, [])
  console.table(metrics)
  await writeFile(resolve(out, 'frames.json'), JSON.stringify(metrics, null, 2))
}
try {
  await page.bringToFront()
  if (process.argv.includes('--first-open')) {
    const { measureFirstOpen } = await import('./measure-first-open.mjs')
    await measureFirstOpen(page, origin, process.argv.includes('--slow-cpu') ? 4 : 2)
    assert.deepEqual(errors, [])
  } else if (process.argv.includes('--gestures')) {
    const { checkGestures } = await import('./turn-gestures.mjs')
    await checkGestures({ page, origin, tap, back, shelf, verifyPage })
    assert.deepEqual(errors, [])
  } else await measureMotion()
} catch (error) {
  const state = await probe().catch(() => null)
  console.error({ errors, metrics, latest: state?.frames.slice(-6), blank: state?.blank.slice(0, 10) })
  await page.screenshot({ scale: 'css', path: resolve(out, 'failure.png') }).catch(() => {})
  throw error
} finally {
  await browser.close()
}
