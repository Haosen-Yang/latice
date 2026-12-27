// Run after npm run build and npx playwright install webkit. No Apple hardware required.
import { webkit, devices } from 'playwright'
import { createReaderServer } from '../server/index.mjs'
import { once } from 'node:events'
import { strict as assert } from 'node:assert'
import { mkdirSync } from 'node:fs'
mkdirSync('.verify', { recursive: true })
const server = createReaderServer({ localOnly: true, dataDir: '.verify/apple-test' })
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const browser = await webkit.launch()
const root = 'http://127.0.0.1:' + server.address().port + '/'
const errors = []
let page
const el = (s) => page.locator(s)
const icon = (t) => el('button[title="' + t + '"]')
const button = (t) => page.getByRole('button', { name: t, exact: true })
async function device(profile, width, height) {
  const context = await browser.newContext({
    ...devices[profile],
    locale: 'zh-CN',
    deviceScaleFactor: 1,
    viewport: { width, height },
    colorScheme: 'light',
  })
  page = await context.newPage()
  page.setDefaultTimeout(13000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(root)
  await el('.book-body').first().waitFor()
  await el('html[data-system="apple"]').waitFor()
}
async function check(width, height, top = 0, inline = 0, bottom = 0) {
  await page.setViewportSize({ width, height })
  await page.evaluate(
    ([top, inline, bottom]) => {
      const s = document.documentElement.style
      for (const [key, px] of Object.entries({ top, left: inline, right: inline, bottom }))
        s.setProperty('--safe-' + key, px + 'px')
    },
    [top, inline, bottom],
  )
  await page.waitForTimeout(140)
  const problems = await page.evaluate(
    ([top, inline, bottom]) => {
      const dialog = document.querySelector('dialog[open]')
      const nodes = (dialog || document).querySelectorAll(
        'header button,.reader-header button,.reader-nav button,.section-line button,.sidebar button',
      )
      const bad = []
      for (const n of nodes) {
        const rect = n.getBoundingClientRect()
        if (!rect.width || !rect.height) continue
        const x = rect.left + rect.width / 2,
          y = rect.top + rect.height / 2
        if (
          x < inline ||
          x > innerWidth - inline ||
          y < top ||
          y > innerHeight - bottom ||
          !n.contains(document.elementFromPoint(x, y))
        )
          bad.push(n.title || n.innerText)
      }
      if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('page overflow')
      const scroller = dialog?.querySelector('.sheet-body')
      if (scroller && scroller.scrollWidth > scroller.clientWidth + 1) bad.push('sheet overflow')
      return bad
    },
    [top, inline, bottom],
  )
  assert.deepEqual(problems, [], width + 'x' + height + ' ' + problems.join(','))
}
try {
  assert.deepEqual(await (await fetch(root + 'api/network')).json(), { localOnly: true, urls: [] })
  await device('iPhone 15 Pro', 393, 852)
  for (const size of [
    [320, 568],
    [375, 812, 44, 0, 34],
    [852, 393, 0, 59, 21],
    [430, 932, 59, 0, 34],
    [393, 852, 59, 0, 34],
  ])
    await check(...size)
  await icon('搜索').tap()
  await el('.shelf-search input').fill('沈复')
  assert.equal(await el('.book-body').count(), 1)
  await button('取消').tap()
  await el('.book-body[title="浮生六记"]').tap()
  await el('article').waitFor()
  await check(393, 852, 59, 0, 34)
  await check(852, 393, 0, 59, 21)
  await check(393, 852, 59, 0, 34)
  await icon('阅读设置').tap()
  await button('界面').tap()
  await button('底部').tap()
  await button('完成').tap()
  await el('.reader[data-tools=bottom]').waitFor()
  await check(393, 852, 59, 0, 34)
  await check(852, 393, 0, 59, 21)
  await check(393, 852, 59, 0, 34)
  await icon('下一章').tap()
  await el('article').filter({ hasText: '闲情记趣' }).waitFor()
  await icon('添加书签或笔记').tap()
  const input = el('.quick-note textarea')
  await input.fill('重开后检查原文')
  await page.evaluate(() => {
    const v = window.visualViewport
    Object.defineProperty(v, 'height', { configurable: true, get: () => 396 })
    Object.defineProperty(v, 'offsetTop', { configurable: true, get: () => 59 })
    v.dispatchEvent(new Event('resize'))
  })
  await page.waitForTimeout(300)
  const box = await el('dialog').boundingBox()
  assert(box.y >= 58 && box.y + box.height <= 456, 'keyboard hides dialog ' + JSON.stringify(box))

  await page.setViewportSize({ width: 852, height: 393 })
  await page.evaluate(() => {
    const v = visualViewport
    Object.defineProperty(v, 'height', { configurable: true, get: () => 155 })
    Object.defineProperty(v, 'offsetTop', { configurable: true, get: () => 0 })
    v.dispatchEvent(new Event('resize'))
  })
  await page.waitForTimeout(300)
  assert(
    await input.evaluate((area) => {
      const r = area.getBoundingClientRect()
      return r.bottom <= 155 && document.elementFromPoint(r.x + 20, r.y + 20) === area
    }),
    'typing in landscape is obscured',
  )
  await button('保存笔记').tap()
  await page.setViewportSize({ width: 393, height: 852 })
  await el('dialog').waitFor({ state: 'detached' })
  await page.reload()
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller)
  await page.context().setOffline(true)
  await page.reload()
  await el('.continue-reading').first().tap()
  await el('article').filter({ hasText: '闲情记趣' }).waitFor()
  await icon('返回书架').tap()
  await button('书签笔记').tap()
  await el('.mk-content').filter({ hasText: '重开后检查原文' }).waitFor()
  await page.context().close()
  console.log(
    'iPhone safe areas, rotation, simulated keyboard, bottom tools, offline EPUB and note restore passed',
  )
  await device('iPad Pro 11', 1194, 834)
  for (const size of [
    [1194, 834, 24, 0, 20],
    [834, 1194, 24, 0, 20],
    [507, 1024],
    [744, 1133],
    [1024, 768],
  ])
    await check(...size)
  const file = { name: '手稿.txt', mimeType: 'text/plain', buffer: Buffer.from('冬天的海岸线。') }
  await el('input[type=file]').first().setInputFiles(file)
  await el('article').filter({ hasText: '冬天的海岸线' }).waitFor()
  await icon('阅读设置').tap()
  await page.getByLabel('选择本地字体').setInputFiles('public/fonts/bitter.woff2')
  await page.waitForFunction(() =>
    getComputedStyle(document.querySelector('.flow')).fontFamily.includes('MoyuLocal'),
  )
  await button('完成').tap()
  await page.reload()
  await el('.book-body[title="手稿"]').tap()
  await el('article').filter({ hasText: '冬天的海岸线' }).waitFor()
  await page.waitForFunction(() =>
    getComputedStyle(document.querySelector('.flow')).fontFamily.includes('MoyuLocal'),
  )
  await icon('添加书签或笔记').tap()
  await button('手写').tap()
  await el('.ink-canvas').tap()
  await page.getByText(/1 笔/).waitFor()
  await button('保存笔记').tap()
  await icon('返回书架').tap()
  await button('书签笔记').tap()
  await el('.ink-thumb').waitFor()
  await button('我的书架').tap()
  await el('input[type=file]')
    .first()
    .setInputFiles({ name: '两页.pdf', mimeType: 'application/pdf', buffer: twoPages() })
  await el('.moyu-pdf-text span').first().waitFor()
  await icon('下一页').tap()
  await page.getByText('Second', { exact: true }).waitFor()
  await icon('放大').tap()
  await icon('返回书架').tap()
  await page.context().close()
  console.log(
    'iPad split widths, imported TXT, custom font, touch ink, PDF paging, zoom and reopening passed',
  )
  await device('Desktop Safari', 1440, 900)
  await icon('隐藏边栏').click()
  await page.reload()
  await icon('显示边栏').click()
  await page.keyboard.press('Meta+k')
  await el('.shelf-search input').waitFor()
  await button('取消').click()
  await page.keyboard.press('n')
  await el('.quick-note textarea').fill('读到这里')
  await page.keyboard.press('Meta+Enter')
  await el('dialog').waitFor({ state: 'detached' })
  await page.keyboard.press('Meta+b')
  await el('.mk-content').filter({ hasText: '读到这里' }).waitFor()
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await el('html[data-mode=dark]').waitFor()
  await icon('外观主题').click()
  await button('浅色').click()
  await button('完成').click()
  await page.reload()
  await el('html[data-mode=light]').waitFor()

  const other = await page.context().newPage()
  await other.goto(root + '?quick=note')
  const second = other.locator('.quick-note textarea')
  await second.waitFor()
  await page.keyboard.press('n')
  await el('.quick-note textarea').fill('窗口一')
  await el('.quick-state').filter({ hasText: '草稿已保存' }).waitFor()
  await second.fill('窗口二')
  await other.locator('.quick-state').filter({ hasText: '草稿已保存' }).waitFor()
  await page.keyboard.press('Meta+Enter')
  await el('dialog').waitFor({ state: 'detached' })
  await other.reload()
  await other.getByText('已恢复草稿').waitFor({ timeout: 6000 })
  assert.equal(await second.inputValue(), '窗口二')
  await other.close()
  assert.deepEqual(errors, [])
  console.log(
    'Desktop Safari sidebar, Command shortcuts, dark mode, manual override and cross-window draft recovery passed',
  )
} catch (e) {
  console.log('Page errors', errors)
  if (page && !page.isClosed()) await page.screenshot({ path: '.verify/apple-failure.jpg' })
  throw e
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
}

// Two small text pages, so this suite only requires WebKit.
function twoPages() {
  const stream = (label) => {
    const code = 'BT /F1 22 Tf 48 512 Td (' + label + ') Tj ET'
    return '<< /Length ' + code.length + ' >>\nstream\n' + code + '\nendstream'
  }
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 420 600] /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Type /Page /Parent 2 0 R /Contents 6 0 R >>',
    '<< /Type /Page /Parent 2 0 R /Contents 7 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    stream('First'),
    stream('Second'),
  ]
  let data = '%PDF-1.4\n',
    offsets = '0000000000 65535 f \n'
  objects.forEach((item, i) => {
    offsets += String(data.length).padStart(10, '0') + ' 00000 n \n'
    data += i + 1 + ' 0 obj\n' + item + '\nendobj\n'
  })
  return Buffer.from(
    data +
      'xref\n0 8\n' +
      offsets +
      'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n' +
      data.length +
      '\n%%EOF',
  )
}
