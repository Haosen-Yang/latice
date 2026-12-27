import assert from 'node:assert/strict'
import { chromium, webkit, devices } from 'playwright'
import { createReaderServer } from '../server/index.mjs'
import { once } from 'node:events'
import { mkdirSync } from 'node:fs'
mkdirSync('.verify', { recursive: true })
const server = process.env.READER_URL
  ? null
  : createReaderServer({ localOnly: true, dataDir: '.verify/review-db' })
if (server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
}
const origin = process.env.READER_URL || 'http://127.0.0.1:' + server.address().port + '/'
try {
  for (const kit of [chromium, webkit]) {
    const browser = await kit.launch(
      kit === chromium && process.platform === 'win32' ? { channel: 'msedge' } : {},
    )
    try {
      const phone = kit === webkit
      const page = await browser.newPage({
        ...(phone ? { ...devices['iPhone 15 Pro'], deviceScaleFactor: 1 } : {}),
        locale: 'zh-CN',
        viewport: phone ? { width: 320, height: 650 } : { width: 1240, height: 850 },
      })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.setDefaultTimeout(15000)
      const l = (s) => page.locator(s)
      const button = (name) => page.getByRole('button', { name, exact: true })
      await page.goto(origin + '?quick=marks', { timeout: 60000 })
      await l('.mk-none').waitFor()
      await page.evaluate(async () => {
        const db = await new Promise((res) => {
          const req = indexedDB.open('moyu-library')
          req.onsuccess = () => res(req.result)
        })
        const tx = db.transaction('books', 'readwrite')
        const store = tx.objectStore('books')
        const now = Date.now()
        const mark = {
          label: '第一卷 闺房记乐',
          at: { chapter: 0, ratio: 0, percent: 0 },
          quote: '',
          note: '',
        }
        const req = store.get('classic-25192')
        req.onsuccess = () =>
          store.put({
            ...req.result,
            marks: [
              {
                ...mark,
                id: now,
                note: '问　《浮生六记》的作者是谁？\n答　沈复，字三白。 #文学 #阅读',
                quote: '余生乾隆癸未冬十一月二十有二日。',
              },
              {
                ...mark,
                id: now - 1,
                label: '第二卷 闲情记趣',
                note: '小时候看一群蚊子，也能想象成白鹤在云里飞。 #文学',
                quote: '余忆童稚时，能张目对日，明察秋毫。',
              },
              { ...mark, id: now - 2 },
            ],
          })
        store.put({
          id: 'notebook',
          title: '随手记',
          format: '笔记',
          added: 0,
          marks: [
            { ...mark, id: now - 3, label: '大气结构', note: '大气结构\n对流层、平流层、中间层等 #地理' },
          ],
        })
        await new Promise((res) => (tx.oncomplete = res))
        db.close()
      })
      await page.reload()
      await button('#文学').click()
      assert.equal(await l('.mk-entry').count(), 2)
      assert(await l('.mk-bar').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      await page.waitForTimeout(220)
      await page.screenshot({ path: '.verify/review-' + kit.name() + '-list.png' })
      await button('复习笔记').click()
      const dialog = l('dialog.mk-review')
      await dialog.waitFor()
      assert.equal(await l('.rv-prompt').textContent(), '《浮生六记》的作者是谁？')
      assert(!(await dialog.innerText()).includes('沈复'))
      await page.keyboard.press('Space')
      await l('.rv-answer').waitFor()
      assert((await dialog.innerText()).includes('沈复'))
      await page.waitForTimeout(220)
      await page.screenshot({ path: '.verify/review-' + kit.name() + '-card.png' })
      await page.keyboard.press('1')
      assert((await l('.rv-prompt').textContent()).includes('童稚'))
      await dialog.getByText('显示答案').click()
      await dialog.getByText('记住').click()
      assert((await l('.rv-prompt').textContent()).includes('作者'))
      await page.keyboard.press('Space')
      await page.keyboard.press('2')
      await l('.rv-finish').waitFor()
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached' })
      await page.reload()
      await button('#文学').click()
      await button('复习笔记').click()
      await page.getByText('今天已复习完').waitFor()
      await button('全部再练').click()
      await l('.rv-prompt').waitFor()
      await button('结束复习').click()
      await button('全部标签').click()
      await button('多选').click()
      assert(await button('复习笔记').isDisabled())
      await l('.mk-content').last().click()
      await button('复习笔记').click()
      assert.equal(await l('.rv-prompt').textContent(), '大气结构')
      await button('结束复习').click()
      await button('取消').click()
      await button('#阅读').click()
      await button('复习笔记').click()
      await button('全部再练').click()
      await l('.rv-source button').click()
      await l('article').waitFor()
      await button('目录和书签').click()
      await button('书签笔记').click()
      await button('复习笔记').click()
      await page.getByText('今天已复习完').waitFor()
      await button('全部再练').click()
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached' })
      await button('复习笔记').waitFor()
      assert.deepEqual(errors, [])
      console.log(
        kit.name(),
        'tag filtering, keyboard and tap, retries, schedule restore, practice, multi-select and original source passed',
      )
    } finally {
      await browser.close()
    }
  }
} finally {
  server?.closeAllConnections()
  server?.close()
}
