import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chromium, webkit, devices } from 'playwright'
import { createReaderServer } from '../server/index.mjs'
const s = createReaderServer({
  dataDir: '.verify/transfer-db',
  distDir: process.env.TRANSFER_DIST || 'dist',
  localOnly: true,
})
s.listen(0, '127.0.0.1')
await once(s, 'listening')
const url = 'http://127.0.0.1:' + s.address().port + '/'
const first = '第一章 春天\n一颗种子。\n第二章 夏日\n树荫里的读书人。'
const at = { chapter: 1, ratio: 0.1, percent: 0.6 }
try {
  for (const engine of [webkit, chromium]) {
    const phone = engine === webkit
    const browser = await engine.launch(!phone && process.platform === 'win32' ? { channel: 'msedge' } : {})
    let page
    const $ = (selector) => page.locator(selector)
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const errors = []
    async function device() {
      page = await browser.newPage({
        ...(phone ? devices['iPhone 15 Pro'] : devices['Desktop Chrome']),
        locale: 'zh-CN',
        viewport: phone ? { width: 393, height: 852 } : { width: 1194, height: 834 },
        deviceScaleFactor: process.env.TRANSFER_SHOTS ? 2 : 1,
        reducedMotion: 'reduce',
      })
      page.setDefaultTimeout(11000)
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto(url)
      await $('.book-feature').first().waitFor()
    }
    async function shot(id) {
      await page.evaluate(() => document.fonts.ready)
      assert.equal(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth > innerWidth ||
            document.querySelector('.sheet-body').scrollWidth >
              document.querySelector('dialog').clientWidth + 2,
        ),
        false,
      )
      if (process.env.TRANSFER_SHOTS)
        await page.screenshot({
          path: '.verify/transfer-' + (phone ? 'phone' : 'desktop') + '-' + id + '.png',
        })
    }
    async function show() {
      await btn('菜单').click()
      await btn('手机、平板与笔记备份').click()
      await $('.enter-transfer').click()
    }
    const upload = (obj) =>
      $('input[aria-label="选择书库包"]').setInputFiles({
        name: 'sample.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(obj)),
      })
    const inventory = () =>
      page.evaluate(async () => {
        const db = await new Promise((resolve) => {
          const op = indexedDB.open('moyu-library')
          op.onsuccess = () => resolve(op.result)
        })
        const tx = db.transaction(['books', 'originals'])
        const a = tx.objectStore('books').getAll(),
          b = tx.objectStore('originals').getAllKeys()
        await new Promise((resolve) => (tx.oncomplete = resolve))
        db.close()
        return {
          books: a.result,
          originals: b.result,
          groups: localStorage.getItem('moyu-groups'),
          progress: JSON.parse(localStorage.getItem('moyu-positions') || '{}'),
        }
      })
    try {
      await device()
      await $('input[type=file]')
        .first()
        .setInputFiles([
          {
            name: '夏日随笔.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from(first),
          },
          {
            name: '远山.md',
            mimeType: 'text/markdown',
            buffer: Buffer.from('# 秋笺\n层林尽染。'),
          },
        ])
      await $('button[title="管理夏日随笔"]').waitFor()
      const id = await page.evaluate(async (at) => {
        const db = await new Promise((resolve) => {
          const op = indexedDB.open('moyu-library')
          op.onsuccess = () => resolve(op.result)
        })
        const tx = db.transaction('books', 'readwrite')
        const store = tx.objectStore('books')
        const source = await new Promise((resolve) => {
          const op = store.getAll()
          op.onsuccess = () => resolve(op.result.find((b) => b.format === 'TXT'))
        })
        const mark = {
          id: 111,
          note: '夏天的光',
          label: '第二章',
          quote: '树荫',
          at,
          ink: [
            {
              color: '#112233',
              marker: false,
              width: 3,
              points: [
                [1, 2, 1],
                [21, 22, 1],
              ],
            },
          ],
        }
        const image = document.createElement('canvas')
        image.width = 16
        image.height = 24
        store.put({
          ...source,
          title: '小城夏日',
          author: '许言',
          group: '散文',
          favorite: true,
          jacket: image.toDataURL('image/jpeg'),
          marks: [
            {
              ...mark,
              pinned: true,
              folder: '散文课',
              photos: [image.toDataURL('image/png')],
              links: [{ bookId: 'notebook', id: 123 }],
            },
          ],
          trash: [{ mark: { ...mark, id: 101, note: 'SECRET_DELETED' }, deletedAt: Date.now() }],
        })
        store.put({
          id: 'notebook',
          title: '随手记',
          format: '笔记',
          added: 0,
          marks: [{ ...mark, id: 123, note: '灵感', quote: '' }],
        })
        localStorage.setItem(
          'moyu-positions',
          JSON.stringify({
            [source.id]: { progress: at, updatedAt: 432, dirty: true },
          }),
        )
        localStorage.setItem('moyu-my-prompts', '["SECRET_PROMPT"]')
        localStorage.setItem('secret', 'SECRET_KEY')
        await new Promise((resolve) => (tx.oncomplete = resolve))
        db.close()
        return source.id
      }, at)
      await page.reload()
      await show()
      for (const t of ['小城夏日', '浮生六记', '随手记'])
        await $('.transfer-item').filter({ hasText: t }).click()
      await shot('export')
      const download = page.waitForEvent('download')
      await btn('打包所选 · 3 项').click()
      const file = await download
      assert.match(file.suggestedFilename(), /^latice-书库-.*\.json$/)
      const archive = readFileSync(await file.path(), 'utf8')
      const parsed = JSON.parse(archive)
      assert.equal(parsed.items.length, 3)
      assert.doesNotMatch(archive, /SECRET|远山|dirty|updatedAt|API_KEY/)
      await device()
      await show()
      await btn('导入书库').click()
      const invalid = structuredClone(parsed)
      invalid.items.find((row) => row.book.id === id).source.data = 'Zm9v'
      await upload(invalid)
      await $('.book-transfer [role=alert]').filter({ hasText: '校验失败' }).waitFor()
      const malicious = structuredClone(parsed)
      malicious.items.find((row) => row.source).source.name = '../a.txt'
      await upload(malicious)
      await $('.book-transfer [role=alert]').filter({ hasText: '文件名无效' }).waitFor()
      const brokenInk = structuredClone(parsed)
      brokenInk.items.find((row) => row.book.id === id).book.marks[0].pdfInk = 'true'
      await upload(brokenInk)
      await $('.book-transfer [role=alert]').filter({ hasText: '笔记损坏' }).waitFor()
      const copy = structuredClone(parsed.items.find((row) => row.book.id === 'classic-25192'))
      copy.book.id = createHash('sha256').update(Buffer.from(copy.source.data, 'base64')).digest('hex')
      parsed.items.push(copy)
      await upload(parsed)
      await btn('确认导入').waitFor()
      await shot('import')
      const start = await inventory()
      assert.equal(start.books.length, 6)
      await page.evaluate(() => {
        const setter = Storage.prototype.setItem
        Storage.prototype.setItem = function (k, v) {
          if (k === 'moyu-positions') {
            Storage.prototype.setItem = setter
            throw Error('模拟空间不足')
          }
          return setter.call(this, k, v)
        }
      })
      await btn('确认导入').click()
      await $('.book-transfer [role=alert]').filter({ hasText: '模拟空间不足' }).waitFor()
      assert.deepEqual(await inventory(), start)
      await btn('确认导入').click()
      await page.getByText('已新增 1 本书、2 条笔记和 1 条阅读进度。', { exact: true }).waitFor()
      const saved = await inventory(),
        book = saved.books.find((b) => b.id === id)
      assert.equal(saved.books.length, 8)
      assert.equal(book.title, '小城夏日')
      assert.equal(book.author, '许言')
      assert.equal(book.favorite, true)
      assert.equal(book.trash, undefined)
      assert.equal(book.marks[0].folder, '散文课')
      assert.equal(book.marks[0].pinned, true)
      assert.deepEqual(book.marks[0].links, [{ bookId: 'notebook', id: 123 }])
      assert.ok(book.marks[0].photos[0].startsWith('data:image/png;base64,'))
      assert.deepEqual(book.marks[0].ink[0].points, [
        [1, 2, 1],
        [21, 22, 1],
      ])
      assert.ok(book.jacket.startsWith('data:image/jpeg'))
      assert.ok(JSON.parse(saved.groups).includes('散文'))
      assert.deepEqual(saved.progress[id], { progress: at, updatedAt: 0 })
      assert.ok(saved.originals.includes(id))
      assert.ok(saved.originals.includes('classic-25192'))
      await btn('完成').click()
      await $('dialog button[title=关闭]').click()
      await $('.book-body[title="小城夏日"]').first().click()
      await $('article').filter({ hasText: '树荫里的读书人' }).waitFor()
      await $('button[title="返回书架"]').click()
      const previous = await inventory()
      const incoming = parsed.items.find((r) => r.book.id === id)
      incoming.book.title = '不应覆盖原书名'
      incoming.book.marks[0].note = '不应覆盖本机记录'
      incoming.book.marks.push({
        ...incoming.book.marks[0],
        id: 222,
        note: '新记录',
      })
      incoming.progress = { chapter: 0, ratio: 0, percent: 0 }
      await show()
      await btn('导入书库').click()
      await upload(parsed)
      await btn('确认导入').click()
      await page.getByText('已新增 0 本书、1 条笔记和 0 条阅读进度。', { exact: true }).waitFor()
      const latest = await inventory(),
        newBook = latest.books.find((b) => b.id === id)
      assert.equal(newBook.title, '小城夏日')
      assert.equal(newBook.marks.length, 2)
      assert.equal(newBook.marks.find((m) => m.id === 111).note, '夏天的光')
      assert.deepEqual(latest.progress[id], previous.progress[id])
      assert.deepEqual(errors, [])
      console.log(
        engine.name(),
        'transfer: exported originals, private fields, checksums, path safety, transaction rollback, tags, ink, progress, duplicate handling and source reopening passed',
      )
    } catch (e) {
      if (page) await page.screenshot({ path: '.verify/transfer-error.png' })
      throw e
    } finally {
      await browser.close()
    }
  }
} finally {
  s.closeAllConnections()
  s.close()
}
