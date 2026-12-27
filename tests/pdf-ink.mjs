import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium, webkit, devices } from 'playwright'
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib'
import { createReaderServer } from '../server/index.mjs'

async function sample() {
  const doc = await PDFDocument.create()
  const serif = await doc.embedFont(StandardFonts.TimesRoman)
  const sans = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const page = doc.addPage([600, 800])
  const ink = rgb(0.1, 0.15, 0.21),
    teal = rgb(0.05, 0.39, 0.42)
  const text = (s, y, size, font = serif, x = 60, color = ink) =>
    page.drawText(s, { font, x, y, size, color })
  text('FIELD NOTES    /    PHYSICS', 752, 10, bold, 60, teal)
  text('01', 752, 10, bold, 525, teal)
  page.drawLine({ start: { x: 60, y: 736 }, end: { x: 540, y: 736 }, thickness: 0.8, color: teal })
  text('The path of light', 666, 40)
  text('When a ray of light crosses the boundary between two transparent', 622, 17)
  text('materials, its speed changes. At an angle, its path bends as well.', 597, 17)
  text('This bending is called refraction.', 572, 17)
  text('01     Refraction at a plane surface', 512, 17, bold)
  page.drawRectangle({ x: 60, y: 293, width: 480, height: 96, color: rgb(0.88, 0.95, 0.96) })
  page.drawLine({ start: { x: 60, y: 389 }, end: { x: 540, y: 389 }, thickness: 1, color: teal })
  page.drawLine({
    start: { x: 300, y: 471 },
    end: { x: 300, y: 307 },
    thickness: 1,
    color: teal,
    dashArray: [3, 4],
  })
  const ray = (x, y) =>
    page.drawLine({ start: { x, y }, end: { x: 300, y: 389 }, thickness: 2.3, color: rgb(0.84, 0.31, 0.12) })
  ray(207, 474)
  ray(343, 305)
  text('Air', 409, 13, sans, 73)
  text('Water', 315, 13, sans, 73)
  text('As light enters the water, the ray bends toward the normal.', 252, 17)
  const other = doc.addPage([460, 680])
  other.setCropBox(30, 40, 400, 600)
  other.setRotation(degrees(90))
  other.drawText('A closer look', { x: 90, y: 80, font: serif, size: 20, rotate: degrees(90) })
  return Buffer.from(await doc.save())
}

mkdirSync('.verify', { recursive: true })
const server = createReaderServer({
  localOnly: true,
  distDir: process.env.PDF_INK_DIST,
  dataDir: '.verify/test-pdf-ink',
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const root = 'http://127.0.0.1:' + server.address().port + '/'
const fixture = await sample()
const errors = []
async function check(browser, mobile) {
  const page = await browser.newPage(
    mobile
      ? {
          ...devices['iPhone 15 Pro'],
          locale: 'zh-CN',
          viewport: { width: 375, height: 812 },
          deviceScaleFactor: 2,
          reducedMotion: 'reduce',
        }
      : { locale: 'zh-CN', viewport: { width: 1230, height: 960 }, reducedMotion: 'reduce' },
  )
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e)
  })
  const $ = (s) => page.locator(s)
  const icon = (t) => $('button[title="' + t + '"]')
  const load = async (buffer, name = '光学笔记.pdf') => {
    await $('input[type=file]').first().setInputFiles({ name, mimeType: 'application/pdf', buffer })
    await $('.moyu-pdf-text').filter({ hasText: 'The path of light' }).waitFor()
    await page.waitForFunction(() => document.querySelector('.moyu-pdf-page canvas')?.width > 1)
  }
  const write = async (coords, pointerType = 'pen') => {
    await $('.page-ink[data-writing=true]').evaluate(
      (c, { coords, pointerType }) => {
        const box = c.getBoundingClientRect()
        function fire(type, [u, v], pressure) {
          c.dispatchEvent(
            new PointerEvent(type, {
              pointerId: 88,
              isPrimary: true,
              buttons: 1,
              pointerType,
              pressure,
              bubbles: true,
              cancelable: true,
              clientX: box.x + (u * box.width) / 600,
              clientY: box.y + (v * box.height) / 800,
            }),
          )
        }
        fire('pointerdown', coords[0], 0.25)
        coords.slice(1).forEach((p) => fire('pointermove', p, 0.8))
        fire('pointerup', coords.at(-1), 0)
      },
      { coords, pointerType },
    )
  }
  const stored = async (count, chapter = 0) => {
    const result = await page.waitForFunction(
      async ([n, index]) => {
        const records = await new Promise((resolve) => {
          const r = indexedDB.open('moyu-library')
          r.onsuccess = () => {
            const request = r.result.transaction('books').objectStore('books').getAll()
            request.onsuccess = () => {
              r.result.close()
              resolve(request.result)
            }
          }
        })
        const strokes = records
          .flatMap((b) => b.marks || [])
          .filter((mark) => mark.pdfInk && mark.at.chapter === index)
          .flatMap((mark) => mark.ink)
        return strokes.length === n && strokes
      },
      [count, chapter],
    )
    return result.jsonValue()
  }
  const pixel = (selector, x, y) =>
    $(selector).evaluate(
      (c, [x, y]) => [...c.getContext('2d').getImageData(c.width * x, c.height * y, 1, 1).data],
      [x, y],
    )
  const shot = (s) =>
    page.screenshot({ path: '.verify/pdf-page-ink' + (mobile ? '-phone' : '') + s + '.png' })
  const next = async () => {
    await icon('下一页').click()
    await $('.moyu-pdf-text').filter({ hasText: 'A closer look' }).waitFor()
  }
  const download = async (label) => {
    await icon('笔色与导出').click()
    const event = page.waitForEvent('download')
    await page.getByRole('button', { name: label, exact: true }).click()
    const d = await event
    return readFileSync(await d.path())
  }
  try {
    await page.goto(root)
    await $('.book-body').first().waitFor()
    await load(fixture)
    assert.equal(await $('.page-ink').evaluate((c) => getComputedStyle(c).pointerEvents), 'none')
    await icon('PDF 批注').click()
    await $('.page-ink-bar').waitFor()
    assert.ok(await $('.page-ink-bar').evaluate((el) => el.scrollWidth <= innerWidth))
    await write([
      [335, 272],
      [340, 274],
      [344, 279],
      [348, 286],
      [353, 277],
      [363, 264],
      [373, 254],
    ])
    const [stroke] = await stored(1)
    assert.ok(stroke.points[0][2] < stroke.points[1][2])
    await icon('荧光笔').click()
    await write([
      [57, 223],
      [120, 223],
      [201, 222],
      [285, 222],
    ])
    assert.equal((await stored(2))[1].marker, true)
    await icon('撤销笔迹').click()
    await stored(1)
    await icon('重做笔迹').click()
    await stored(2)
    await icon('橡皮').click()
    await write([[99, 223]])
    await stored(1)
    await page.keyboard.press('Control+z')
    await stored(2)
    await icon('钢笔').click()
    await write([
      [61, 142],
      [89, 141],
      [114, 141],
      [138, 140],
      [172, 140],
      [197, 141],
      [227, 141],
      [252, 141],
      [279, 142],
      [310, 144],
    ])
    await stored(3)
    await page.waitForFunction(() => document.querySelector('.page-ink-status')?.textContent === '已自动保存')
    await page.evaluate(() => document.fonts.ready)
    await shot('')
    const w = await $('.page-ink').evaluate((c) => c.width)
    await icon('放大').click()
    await page.waitForFunction((w) => document.querySelector('.page-ink')?.width > w, w)
    assert.ok((await pixel('.page-ink', 0.15, 223 / 800))[3] > 0)
    await icon('适应宽度').click()
    await page.waitForFunction((w) => document.querySelector('.page-ink')?.width === w, w)
    await icon('笔色与导出').click()
    await $('.page-ink-options').waitFor()
    await shot('-options')
    await icon('红色').click()
    await page.keyboard.press('Escape')
    await $('.page-ink-options').waitFor({ state: 'detached' })
    // Real mouse/touch input also passes through the Reader's gesture handlers.
    const rect = await $('.page-ink').boundingBox()
    if (mobile) {
      await page.waitForTimeout(430) // pen palm-rejection interval
      await page.touchscreen.tap(rect.x + rect.width * 0.8, rect.y + rect.width * 0.38)
    } else {
      await page.mouse.move(rect.x + rect.width * 0.7, rect.y + rect.width * 0.38)
      await page.mouse.down()
      await page.mouse.move(rect.x + rect.width * 0.8, rect.y + rect.width * 0.38, { steps: 5 })
      await page.mouse.up()
    }
    assert.equal((await stored(4))[3].color, '#ce363e')
    await icon('撤销笔迹').click()
    await stored(3)
    await icon('笔色与导出').click()
    await icon('蓝色').click()
    await icon('关闭').click()
    await next()
    await write([
      [200, 345],
      [400, 345],
    ])
    await stored(1, 1)
    await icon('上一页').click()
    await $('.moyu-pdf-text').filter({ hasText: 'The path of light' }).waitFor()
    await icon('完成批注').click()
    await icon('返回书架').click()
    await $('.book-body[title="光学笔记"]').first().click()
    await $('.moyu-pdf-text').filter({ hasText: 'The path of light' }).waitFor()
    assert.ok((await pixel('.page-ink', 0.15, 223 / 800))[3] > 0)
    await page.getByRole('button', { name: '更多阅读工具' }).click()
    await page.getByRole('button', { name: '对照阅读', exact: true }).click()
    await $('.ref-list button').first().click()
    await $('.ref-body .moyu-pdf-text').filter({ hasText: 'The path of light' }).waitFor()
    await page.waitForFunction(() => document.querySelector('.ref-body .page-ink')?.width > 1)
    assert.ok((await pixel('.ref-body .page-ink', 0.15, 223 / 800))[3] > 0)
    assert.equal(await $('.ref-body .page-ink').evaluate((c) => getComputedStyle(c).pointerEvents), 'none')
    await icon('关闭对照').click()
    if (!mobile) {
      await page.keyboard.press('p')
      const image = await download('导出当前页 PNG')
      assert.equal(image.subarray(1, 4).toString(), 'PNG')
      assert.ok(image.readUInt32BE(16) > 1500)
      const copy = await download('导出带批注的 PDF')
      assert.equal((await PDFDocument.load(copy)).getPageCount(), 2)
      await icon('完成批注').click()
      await icon('返回书架').click()
      await load(copy, '光学笔记-批注.pdf')
      const golden = await pixel('.moyu-pdf-page canvas', 0.15, 223 / 800)
      assert.ok(golden[0] > golden[2] + 35, JSON.stringify(golden))
      await next()
      const blue = await pixel('.moyu-pdf-page canvas', 0.5, 345 / 800)
      assert.ok(blue[2] > blue[0] + 35, JSON.stringify(blue))
      console.log(
        'PNG and PDF exports verified, including rotated crop box, original text and vector highlighter',
      )
    }
    assert.deepEqual(errors, [])
    console.log(
      mobile ? 'WebKit phone' : 'Edge desktop',
      'pressure, eraser, undo, redo, zoom, page switch, re-open OK',
    )
  } catch (e) {
    await shot('-failure')
    console.error(await $('body').innerText())
    throw e
  } finally {
    await browser.close()
  }
}
try {
  await check(await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {}), false)
  await check(await webkit.launch(), true)
} finally {
  server.closeAllConnections()
  server.close()
}
