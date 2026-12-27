import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { readFileSync, mkdirSync } from 'node:fs'
mkdirSync('.verify', { recursive: true })
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
const page = await browser.newPage({
  locale: 'zh-CN',
  viewport: { width: 1280, height: 875 },
  hasTouch: true,
})
const origin = process.env.READER_URL || 'http://localhost:4173/'
const errors = []
page.on('pageerror', (e) => {
  console.error(e)
  errors.push(e)
})
page.setDefaultTimeout(6000)
const el = (s) => page.locator(s)
const btn = (t) => page.getByRole('button', { name: t, exact: true })
const icon = (t) => el('button[title="' + t + '"]')
const input = el('textarea[aria-label="笔记内容"]')
const board = el('.ink-canvas')
const shot = (name) => page.screenshot({ path: '.verify/' + name + '.jpg', quality: 90 })
async function pen(type, points, force = 0.7, buttons = 1) {
  await board.scrollIntoViewIfNeeded()
  const box = await board.boundingBox()
  const client = await page.context().newCDPSession(page)
  for (let i = 0; i <= points.length; i++) {
    const [x, y] = points[Math.min(i, points.length - 1)]
    const event = i === 0 ? 'mousePressed' : i === points.length ? 'mouseReleased' : 'mouseMoved'
    await client.send('Input.dispatchMouseEvent', {
      type: event,
      x: box.x + x * box.width,
      y: box.y + y * box.height,
      button: 'left',
      buttons: event === 'mouseReleased' ? 0 : buttons,
      clickCount: 1,
      pointerType: type,
      force: event === 'mouseReleased' ? 0 : force,
    })
  }
  await client.detach()
}
async function record() {
  return page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const req = indexedDB.open('moyu-library')
      req.onsuccess = () => resolve(req.result)
    })
    const book = await new Promise((resolve) => {
      const req = db.transaction('books').objectStore('books').get('notebook')
      req.onsuccess = () => resolve(req.result)
    })
    db.close()
    return book?.marks || []
  })
}
try {
  await page.goto(origin)
  await el('.book-body').first().waitFor()
  await page.keyboard.press('n')
  await input.waitFor()
  assert(await input.evaluate((node) => node === document.activeElement))
  await input.fill('复习计划\n看完这一章，回头对照前文。')
  await page.getByText('草稿已保存').waitFor()
  await page.keyboard.press('Escape')
  await page.reload()
  await el('.book-body').first().waitFor()
  await page.keyboard.press('n')
  await page.getByText('已恢复草稿').waitFor()
  assert((await input.inputValue()).includes('复习计划'))
  await btn('手写').click()
  await pen('pen', [
    [0.12, 0.47],
    [0.28, 0.24],
    [0.42, 0.48],
    [0.73, 0.18],
  ])
  await icon('笔色 · 蓝色').click()
  await pen(
    'pen',
    [
      [0.11, 0.1],
      [0.11, 0.72],
      [0.82, 0.72],
    ],
    0.3,
  )
  await icon('荧光笔').click()
  await pen('pen', [
    [0.21, 0.5],
    [0.47, 0.5],
  ])
  await icon('撤销笔画').click()
  await icon('重做笔画').click()
  await page.getByText(/3 笔/).waitFor()
  await board.focus()
  await page.keyboard.press('Control+z')
  await page.getByText(/2 笔/).waitFor()
  await page.keyboard.press('Control+Shift+z')
  await page.getByText(/3 笔/).waitFor()
  await icon('钢笔').click()
  assert.equal(await icon('笔色 · 蓝色').getAttribute('aria-pressed'), 'true')
  await icon('整笔橡皮').click()
  await pen('pen', [
    [0.16, 0.72],
    [0.17, 0.72],
  ])
  await page.getByText(/2 笔/).waitFor()
  await icon('撤销笔画').click()
  await page.getByLabel('忽略手指触摸').check()
  await icon('钢笔').click()
  const box = await board.boundingBox()
  await page.touchscreen.tap(box.x + 40, box.y + 60)
  await page.getByText(/3 笔/).waitFor()
  for (const [width, height] of [
    [1138, 768],
    [768, 1138],
    [1280, 875],
  ]) {
    await page.setViewportSize({ width, height })
    assert(
      await btn('保存笔记').evaluate((b) => b.getBoundingClientRect().bottom <= window.innerHeight),
      'Save must be in view',
    )
    assert(
      await board.evaluate(
        (b) =>
          b.getBoundingClientRect().bottom <=
          document.querySelector('.quick-actions').getBoundingClientRect().top,
      ),
      'Canvas is behind toolbar',
    )
  }
  await shot('ink-tablet')
  await input.press('Control+Enter')
  await el('dialog').waitFor({ state: 'detached' })
  const notes = await record()
  assert.equal(notes[0].ink.length, 3)
  assert(notes[0].ink[0].points[0][2] > notes[0].ink[1].points[0][2])
  assert(notes[0].ink[2].marker)
  await btn('书签笔记').click()
  await el('.ink-thumb').waitFor()
  await el('.mk-content').click()
  await input.fill('折线趋势图\n看完这一章，回头对照前文。')
  await pen('mouse', [
    [0.5, 0.35],
    [0.6, 0.45],
  ])
  await btn('保存').click()
  await el('.mk-editor').waitFor({ state: 'detached' })
  await page.reload()
  await btn('书签笔记').click()
  await el('.ink-thumb').waitFor()
  assert.equal((await record())[0].ink.length, 4)
  const download = page.waitForEvent('download')
  await btn('导出 Markdown').click()
  const md = readFileSync(await (await download).path(), 'utf8')
  assert(md.includes('data:image/png;base64,') && md.includes('折线趋势图'))
  await page.setViewportSize({ width: 390, height: 844 })
  await btn('随手记').click()
  await input.fill('手机随手记')
  await btn('手写').click()
  await page.getByLabel('忽略手指触摸').uncheck()
  await pen('pen', [
    [0.1, 0.25],
    [0.28, 0.65],
    [0.55, 0.17],
  ])
  await shot('ink-phone')
  await btn('存后新建').click()
  await page.getByText('上一条已保存').waitFor()
  await input.fill('连续输入')
  await input.press('Control+Enter')
  await el('dialog').waitFor({ state: 'detached' })
  assert.equal((await record()).length, 3)
  await page.setViewportSize({ width: 320, height: 655 })
  await shot('marks-phone')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await btn('我的书架').click()
  await el('.book-body[title="浮生六记"]').click()
  await el('article').waitFor()
  await page.keyboard.press('n')
  await input.fill('定位到本章')
  await input.press('Control+s')
  await el('dialog').waitFor({ state: 'detached' })
  await icon('目录和书签').click()
  await el('dialog').getByRole('button', { name: '书签笔记' }).click()
  await el('.mk-content').filter({ hasText: '定位到本章' }).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Notes: keyboard, draft recovery, pen pressure, touch rejection, eraser, undo/redo, export, edit, phone and chapter anchoring passed',
  )
} catch (e) {
  console.error(e)
  await shot('notes-error')
  process.exitCode = 1
} finally {
  await browser.close()
}
