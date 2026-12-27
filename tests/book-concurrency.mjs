// Run with node tests/book-concurrency.mjs [dist directory] after installing Playwright WebKit.
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { devices, webkit } from 'playwright'
import { createReaderServer } from '../server/index.mjs'

const server = createReaderServer({
  localOnly: true,
  dataDir: '.verify/book-tabs',
  distDir: process.argv[2],
})
const browser = await webkit.launch()
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/'
  const context = await browser.newContext({
    ...devices['iPhone 15 Pro'],
    locale: 'zh-CN',
    serviceWorkers: 'block',
  })
  context.setDefaultTimeout(7000)
  // Keep the other tab's UI stale, just as when a background tab misses a notification.
  await context.addInitScript(() => {
    delete window.BroadcastChannel
  })
  const shelf = await context.newPage()
  const reader = await context.newPage()
  await Promise.all([shelf.goto(url), reader.goto(url)])
  const menu = shelf.locator('button[title="管理浮生六记"]')
  const notes = shelf.getByRole('button', { name: '书签笔记', exact: true })
  async function add(text) {
    await reader.locator('button[title="添加书签或笔记"]').tap()
    await reader.locator('.quick-note textarea').fill(text)
    await reader.locator('.note-save').tap()
    await reader.locator('dialog').waitFor({ state: 'detached' })
  }
  await menu.tap()
  await reader.locator('.book-body[title="浮生六记"]').tap()
  await add('第一条')
  await shelf.getByText('加入收藏', { exact: true }).tap()
  await shelf.locator('.book-body[title="浮生六记"] .heart').waitFor()
  await shelf.reload()
  await shelf.locator('.book-body[title="浮生六记"] .heart').waitFor()
  await notes.tap()
  const entries = shelf.locator('.mk-entry')
  await entries.first().waitFor({ timeout: 4000 })
  assert.equal(await entries.count(), 1)

  await shelf.locator('button[title="编辑笔记和颜色"]').tap()
  await shelf.locator('.mk-editor textarea').fill('第一条改写')
  await add('第二条')
  await shelf.locator('.mk-editor button[type="submit"]').tap()
  await shelf.locator('.mk-editor').waitFor({ state: 'detached' })
  await shelf.reload()
  await notes.tap()
  await entries.first().waitFor()
  assert.deepEqual(await entries.locator('.mk-note').allTextContents(), ['第二条', '第一条改写'])
  console.log('WebKit two-tab favorite and note edits preserve concurrent annotations')
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
}
