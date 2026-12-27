// Exercise the Apple build and WKScriptMessageHandlerWithReply contract in WebKit.
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { devices, webkit } from 'playwright'
import { createReaderServer } from '../server/index.mjs'

const server = createReaderServer({
  localOnly: true,
  distDir: 'apple/Latice/www',
  dataDir: '.verify/apple-native/db',
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const root = 'http://127.0.0.1:' + server.address().port + '/'
const errors = []
let browser

async function run(profile, width, height, top, bottom) {
  const context = await browser.newContext({
    ...devices[profile],
    locale: 'zh-CN',
    viewport: { width, height },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  })
  let page
  async function start() {
    page = await context.newPage()
    page.setDefaultTimeout(9000)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript(() => {
      window.sent = []
      const latice = {
        async postMessage(value) {
          window.sent.push(structuredClone(value))
          return null
        },
      }
      Object.defineProperty(window, 'webkit', {
        value: { messageHandlers: { latice } },
      })
    })
    await page.goto(root)
    await waitFor('shelf')
    await page.evaluate(
      ([top, bottom]) => {
        const style = document.documentElement.style
        style.setProperty('--safe-top', top + 'px')
        style.setProperty('--safe-bottom', bottom + 'px')
      },
      [top, bottom],
    )
  }
  const receive = (value) => page.evaluate((message) => window.laticeApple.receive(message), value)
  const waitFor = (kind, count = 1) =>
    page.waitForFunction(
      ([kind, count]) => window.laticeApple && window.sent.filter((m) => m.kind === kind).length >= count,
      [kind, count],
    )
  const latest = (kind) => page.evaluate((k) => window.sent.filter((m) => m.kind === k).at(-1), kind)
  async function checkHeader(selector) {
    const back = page.locator(selector + ' button[title="返回书架"]')
    await back.waitFor()
    await back.tap({ trial: true })
    const issues = await back.evaluate(
      (node, [top, bottom]) => {
        const rect = node.getBoundingClientRect()
        const problems = []
        if (rect.left < 0 || rect.right > innerWidth || rect.top < top || rect.bottom > innerHeight - bottom)
          problems.push('back outside safe area ' + JSON.stringify(rect))
        for (const item of node.closest('header,.reader-header').querySelectorAll('button,h1')) {
          const b = item.getBoundingClientRect()
          if (!b.height || !b.width) continue
          const name = item.title || item.getAttribute('aria-label') || item.textContent
          const overlap = Math.min(rect.right, b.right) - Math.max(rect.left, b.left)
          if (node !== item && overlap > 1 && b.top < rect.bottom && b.bottom > rect.top)
            problems.push('back overlaps ' + name)
          const atCenter = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2)
          if (item.matches('button') && !item.contains(atCenter)) problems.push('blocked ' + name)
        }
        return problems
      },
      [top, bottom],
    )
    assert.deepEqual(issues, [], profile + ' ' + selector + ' ' + issues.join(', '))
    return back
  }
  const library = () => checkHeader('.library-bar')
  async function leaveReader(count) {
    await (await checkHeader('.reader-header')).tap()
    await waitFor('home', count)
    await page.locator('.reader').waitFor({ state: 'detached' })
    await library()
  }

  await start()
  await library()
  const sample = (await latest('shelf')).books.find((book) => book.title === '浮生六记')
  assert(sample?.id && sample.author)
  await receive({ kind: 'open', id: sample.id })
  await page.locator('article').waitFor()
  await leaveReader(1)

  const text = '风从海面吹过，远处有一座灯塔。'
  const data = Buffer.from(text)
  await receive({ kind: 'start', name: '海岛手记.txt' })
  for (const chunk of [data.subarray(0, 5), data.subarray(5)])
    await receive({ kind: 'chunk', data: chunk.toString('base64') })
  await receive({ kind: 'done' })
  await page.locator('article').filter({ hasText: text }).waitFor()
  await leaveReader(2)
  const book = (await latest('shelf')).books.find((b) => b.title === '海岛手记')
  assert(book?.id)
  assert.equal(book.format.toLowerCase(), 'txt')

  const pen = {
    color: '#305dd1',
    width: 4,
    marker: false,
    points: [
      [50, 100, 0.7],
      [550, 300, 1.3],
    ],
  }
  const marker = {
    color: '#edac25',
    width: 6,
    marker: true,
    points: [
      [50, 110, 1],
      [580, 310, 1],
    ],
  }
  await receive({ kind: 'ink' })
  await waitFor('ink')
  const first = await latest('ink')
  assert.deepEqual(first.lines, [])
  assert.equal(typeof first.reference, 'string')
  await receive({ kind: 'strokes', id: first.id, lines: [pen] })
  await receive({ kind: 'finish', save: false })
  await page.locator('.harmony-draw').filter({ hasText: '继续手写' }).tap()
  await waitFor('ink', 2)
  const second = await latest('ink')
  assert.notEqual(second.id, first.id)
  assert.deepEqual(second.lines, [pen])
  await receive({ kind: 'strokes', id: second.id, lines: [pen, marker] })
  await receive({ kind: 'strokes', id: first.id, lines: [] })
  await receive({ kind: 'finish', save: true })
  await page.locator('dialog[open]').waitFor({ state: 'detached' })

  // A fresh document keeps IndexedDB, but cannot reuse React state or message handlers.
  await page.close()
  await start()
  assert((await latest('shelf')).books.some((item) => item.id === book.id))
  await receive({ kind: 'open', id: book.id })
  await page.locator('article').filter({ hasText: text }).waitFor()
  await leaveReader(1)
  await receive({ kind: 'recover', lines: [marker], reference: '恢复测试' })
  await receive({ kind: 'notes' })
  await page.locator('.ink-thumb').first().waitFor()
  await (await library()).tap()
  await waitFor('home', 2)
  await receive({ kind: 'devices' })
  await page.getByRole('button', { name: '导出备份' }).tap()
  await waitFor('share')
  const file = await latest('export')
  assert.match(file.name, /\.json$/)
  const messages = await page.evaluate(() => window.sent.filter((m) => m.kind === 'write'))
  const bytes = Buffer.concat(messages.map((m) => Buffer.from(m.data, 'base64')))
  assert.equal(bytes.length, file.size)
  const backup = JSON.parse(bytes.toString())
  assert.equal(backup.version, 'moyu-notes/1')
  const saved = backup.items.flatMap((item) => item.marks)
  assert.equal(saved.length, 2)
  assert.deepEqual(saved.find((mark) => mark.quote === '恢复测试').ink, [marker])
  assert.deepEqual(saved.find((mark) => mark.quote !== '恢复测试').ink, [pen, marker])
  await context.close()
  console.log(profile, width, height, 'shelf, TXT, back, ink, persistence and backup passed')
}

try {
  browser = await webkit.launch()
  await run('iPhone 15 Pro', 375, 812, 44, 34)
  await run('iPad Pro 11', 1194, 834, 24, 20)
  assert.deepEqual(errors, [])
} finally {
  if (errors.length) console.error(errors)
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
