import { strict as assert } from 'node:assert'

export async function checkSharing(page, back, origin) {
  const el = (s) => page.locator(s)
  const preview = el('dialog[data-kind="incoming-text"]')
  const save = preview.getByRole('button', { name: '保存到笔记' })
  const editor = el('dialog[data-kind="quick-note"] textarea[aria-label="笔记内容"]')
  const title = '海'.repeat(35) + '𠮷'
  const text = title + ' · 淼\n<b>仅按文字处理</b>\nhttps://example.invalid'
  await page.goto(origin + '/index.html?sharing')
  await preview.getByText('暂不保存').waitFor()
  await back()
  await preview.getByRole('alert').waitFor()
  assert.equal(await save.count(), 0)
  await back()
  await save.waitFor()
  await page.keyboard.press('Control+n')
  await page.keyboard.press('Control+i')
  assert.equal(await page.locator('dialog[open]').count(), 1)
  assert.ok(await preview.isVisible())
  assert.equal(await preview.locator('.incoming-excerpt').textContent(), text)
  assert.equal(await preview.locator('.incoming-excerpt :is(b, a)').count(), 0)
  // Fail only the first note write. Keep both the text and its queue ticket
  // until a successful retry, then confirm there is just one durable note.
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'books' && args[0]?.id === 'notebook') {
        IDBObjectStore.prototype.put = original
        throw new DOMException('Out of space', 'QuotaExceededError')
      }
      return original.apply(this, args)
    }
  })
  await save.tap()
  await preview.getByRole('alert').waitFor()
  assert.equal(await preview.locator('.incoming-excerpt').textContent(), text)
  assert.equal(await page.evaluate(() => window.offers[0][0]), 3)
  await save.tap()
  await editor.waitFor()
  assert.equal(await editor.inputValue(), text)
  const saved = await page.evaluate(async () => {
    const request = (operation) => new Promise((resolve, reject) => {
      operation.onsuccess = () => resolve(operation.result)
      operation.onerror = () => reject(operation.error)
    })
    const db = await request(indexedDB.open('moyu-library'))
    const journal = await request(db.transaction('books').objectStore('books').get('notebook'))
    db.close()
    return journal.marks.map(({ note, label }) => ({ note, label }))
  })
  assert.deepEqual(saved, [{ note: text, label: title }])
  assert.equal(await page.evaluate(() => window.offers.length), 0)
  await editor.fill('正在改这条笔记')
  await page.evaluate(() => {
    window.offers.push([4, 0, '', '下一条'])
    window.dispatchEvent(new Event('latice-incoming'))
  })
  assert.equal(await preview.count(), 0)
  assert.equal(await editor.inputValue(), '正在改这条笔记')
  await el('dialog[data-kind="quick-note"]').getByRole('button', { name: '保存笔记', exact: true }).tap()
  await preview.getByText('下一条').waitFor()
  await back()
  await preview.waitFor({ state: 'detached' })
  await page.goto(origin + '/index.html')
  await el('.book-grid').waitFor()
  await page.setViewportSize({ width: 320, height: 680 })
  await page.evaluate(() => {
    window.shared = []
    window.LaticeReading.excerptActions = (visible) => { window.excerptShown = visible }
    window.LaticeReading.shareText = (text) => window.shared.push(text)
  })
  const passage = '河面上的微光'
  await el('input[type="file"]').first().setInputFiles({
    name: '书名不能一起发出.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from((passage + '，沿着小路一直向前。\n').repeat(48)),
  })
  await el('.reader.focus article').first().waitFor()
  await page.evaluate((sample) => {
    const tree = document.createTreeWalker(document.querySelector('.reader article'), NodeFilter.SHOW_TEXT)
    while (tree.nextNode()) {
      const n = tree.currentNode
      const i = n.textContent.indexOf(sample)
      if (i === -1) continue
      window.getSelection().setBaseAndExtent(n, i, n, i + sample.length)
      return
    }
    throw Error('missing selection')
  }, passage)
  await el('.excerpt-actions [aria-label="更多选文操作"]').tap()
  assert.equal(await page.evaluate(() => window.excerptShown), true)
  assert.deepEqual(await page.evaluate(() => window.shared), [])
  await el('.excerpt-actions [aria-label="分享选文"]').tap()
  assert.deepEqual(await page.evaluate(() => window.shared), [passage])
  const bar = el('.excerpt-actions')
  async function fits() {
    assert.ok(await bar.evaluate((node) => {
      const box = node.getBoundingClientRect()
      return box.left >= 0 && box.right <= innerWidth &&
        Array.from(node.querySelectorAll('button')).every((b) =>
          b.scrollWidth <= b.clientWidth + 1 && (b.textContent.trim() ||
            (b.hasAttribute('aria-label') && b.querySelector('svg')?.getBoundingClientRect().width > 0)))
    }), 'The selection menu must stay readable at 320px')
  }
  await fits()
  await el('.excerpt-actions [aria-label="返回选文操作"]').tap()
  for (const lang of ['ru', 'de', 'fr', 'es', 'ja', 'ko', 'en', 'zh-Hant']) {
    await page.evaluate((language) => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: language })
      Object.defineProperty(navigator, 'languages', { configurable: true, value: [language] })
      window.dispatchEvent(new Event('languagechange'))
    }, lang)
    await el('html[lang="' + lang + '"]').waitFor({ state: 'attached' })
    await fits()
    await bar.locator('button').last().tap()
    await fits()
    await bar.locator('button').last().tap()
  }
  await page.evaluate(() => window.getSelection().removeAllRanges())
  await bar.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => window.excerptShown), false)
  console.log('Text preview, cancel, quota retry, title, drafts and nine-locale selection sharing passed')
}
