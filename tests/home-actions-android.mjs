import { strict as assert } from 'node:assert'

export async function checkHomeActions(page, back, origin) {
  const el = (selector) => page.locator(selector)
  const book = el('.reader.focus article')
  const quick = el('dialog[data-kind="quick-note"]')
  const editor = quick.locator('textarea[aria-label="笔记内容"]')
  const annotation = el('dialog[data-kind="page-note"] textarea')
  const go = (key) => page.goto(origin + '/index.html?shortcut=' + key)
  const action = (key) => page.evaluate((value) => {
    window.nextAction = value
    window.dispatchEvent(new Event('latice-quick'))
  }, key)
  const position = () => el('.reader .flow').evaluate((node) => Math.round(node.scrollLeft))
  const input = '不要覆盖我正在编辑的笔记'

  await go('resume')
  await el('.book-grid').waitFor()
  assert.deepEqual(await page.evaluate(() => window.unavailable), [true])
  await action('note')
  await editor.waitFor()
  await page.waitForFunction(() => {
    const active = document.activeElement
    return active?.closest('.quick-note') &&
      (active.isContentEditable || (active instanceof HTMLTextAreaElement && !active.readOnly))
  }, null, { timeout: 3500 })
  await page.keyboard.insertText(input)
  assert.equal(await editor.inputValue(), input)
  await page.waitForFunction(() => window.keyboardRequests.length)
  assert.deepEqual(await page.evaluate(() => window.keyboardRequests), ['笔记内容'])
  await action('ink')
  await action('resume')
  assert.equal(await editor.inputValue(), input)
  assert.equal(await el('.ink-canvas').count(), 0)
  await quick.getByRole('button', { name: '保存笔记', exact: true }).tap()
  await quick.waitFor({ state: 'detached' })

  await el('input[type="file"]').first().setInputFiles({
    name: '续读验证.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(Array.from({ length: 96 }, (_, i) => '河面上的微光' + i + '，沿着小路一直向前。').join('\n')),
  })
  await book.first().waitFor()
  await page.touchscreen.tap(326, 420)
  await page.waitForFunction(() => document.querySelector('.reader .flow')?.scrollLeft > 100)
  const saved = await position()
  await back()
  await el('.book-grid').waitFor()
  await go('resume')
  await book.first().waitFor()
  await page.waitForFunction((x) => Math.round(document.querySelector('.reader .flow')?.scrollLeft) === x, saved)
  await action('resume')
  await action('note')
  await annotation.fill('快捷方式从正文保留位置')
  await action('resume')
  assert.equal(await annotation.inputValue(), '快捷方式从正文保留位置')
  await el('[data-kind="page-note"]').getByRole('button', { name: '保存笔记' }).tap()
  await annotation.waitFor({ state: 'detached' })
  assert.equal(await position(), saved)
  await action('ink')
  await el('.ink-canvas').waitFor()
  await go('note')
  await editor.waitFor()
  await editor.fill('后台草稿')
  await quick.getByText('草稿已保存', { exact: true }).waitFor()
  await page.reload()
  await editor.waitFor()
  assert.equal(await editor.inputValue(), '后台草稿')
  // A restored text draft can push the toolbar below the fold. It must
  // still be reachable without covering paper or opening the keyboard.
  await go('ink')
  await el('.ink-canvas').waitFor()
  await back()
  const canvas = el('.quick-note .mobile-ink[data-full="false"]')
  await canvas.waitFor()
  assert.equal(await editor.inputValue(), '后台草稿')
  assert.deepEqual(await page.evaluate(() => window.keyboardRequests), [])
  const toolbar = el('.quick-note .quick-actions')
  await toolbar.scrollIntoViewIfNeeded()
  const restoredPaper = await canvas.boundingBox()
  const restoredBar = await toolbar.boundingBox()
  assert.ok(restoredPaper.y + restoredPaper.height <= restoredBar.y + 1)
  assert.ok(restoredBar.y + restoredBar.height <= page.viewportSize().height + 1)
  await quick.getByRole('button', { name: '保存笔记', exact: true }).tap()
  await quick.waitFor({ state: 'detached' })
  await go('ink')
  await el('.ink-canvas').waitFor()
  assert.deepEqual(await page.evaluate(() => window.keyboardRequests), [])
  assert.equal(await page.evaluate(() => window.nextAction), '')
  await back()
  await canvas.waitFor()
  // The full canvas and the embedded canvas have different toolbars. Long
  // localized labels used to wrap on top of the lower part of the paper.
  for (const language of ['zh-Hans', 'zh-Hant', 'ja', 'ko', 'en', 'de', 'es', 'ru', 'fr']) {
    await page.evaluate((lang) => {
      Object.defineProperty(navigator, 'language', { configurable: true, value: lang })
      Object.defineProperty(navigator, 'languages', { configurable: true, value: [lang] })
      window.dispatchEvent(new Event('languagechange'))
    }, language)
    await el('html[lang="' + language + '"]').waitFor({ state: 'attached' })
    for (const [width, height] of [[320, 650], [360, 800], [412, 892], [680, 360], [768, 1024]]) {
      await page.setViewportSize({ width, height })
      const metrics = await canvas.evaluate(async (node) => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        const toolbar = node.closest('.quick-note').querySelector('.quick-actions')
        const tools = toolbar.getBoundingClientRect()
        return {
          gap: tools.y - node.getBoundingClientRect().bottom,
          height: tools.height,
          bottom: tools.bottom,
          paper: node.querySelector('.mi-stage').getBoundingClientRect().height,
          overflow: toolbar.scrollWidth - toolbar.clientWidth,
        }
      })
      const device = language + ' ' + width + '×' + height + ' ' + JSON.stringify(metrics)
      assert.ok(metrics.gap >= -1 && metrics.height <= 56 && metrics.overflow <= 1, device)
      assert.ok(metrics.paper >= 230, device)
      if (width === 360 || width === 412) assert.ok(metrics.bottom <= height + 1, device)
    }
  }
  console.log('Launcher cold/warm note, ink, reading position, active editor and draft recovery passed')
}
