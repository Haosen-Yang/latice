import { chromium } from 'playwright'
import { createReaderServer } from '../server/index.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
mkdirSync('.verify', { recursive: true })
const server = createReaderServer({
  distDir: process.argv.includes('--harmony') ? 'harmony/entry/src/main/resources/rawfile/www' : 'dist',
  dataDir: '.verify/layout-db',
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port + '/'
const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage({
  locale: 'zh-CN',
  viewport: { width: 1280, height: 800 },
  hasTouch: true,
})
const $ = (s) => page.locator(s)
const icon = (t) => $('button[title="' + t + '"]')
const btn = (t) => page.getByRole('button', { name: t, exact: true })
const errors = []
page.on('pageerror', (e) => errors.push(e))
page.setDefaultTimeout(6500)
const size = (width, height) => page.setViewportSize({ width, height })
try {
  await page.goto(url, { timeout: 30000 })
  await $('.book-grid .edition').first().waitFor()
  await page.evaluate(() => document.fonts.ready)

  for (const [w, h] of [
    [320, 672],
    [360, 760],
    [390, 844],
    [600, 800],
    [601, 900],
    [800, 1140],
    [900, 770],
    [901, 740],
    [1024, 768],
    [1280, 800],
    [1440, 900],
  ]) {
    await size(w, h)
    const hidden = await page.evaluate(() => {
      const tools = document.querySelectorAll(
        '.app .library-bar button, .section-line button,.library-bar .tabs button',
      )
      const bad = []
      if (document.documentElement.scrollWidth > innerWidth) bad.push('overflow')
      for (const t of tools) {
        const rect = t.getBoundingClientRect()
        if (!rect.height || !rect.width) continue
        const midX = rect.x + rect.width / 2,
          midY = rect.y + rect.height / 2
        if (!t.contains(document.elementFromPoint(midX, midY))) bad.push(t.title || t.innerText)
      }
      return bad
    })
    assert.deepEqual(hidden, [], 'unreachable tools at ' + w + 'px ' + hidden.join(','))
  }
  await size(390, 844)
  await icon('菜单').tap()
  await icon('关闭').tap()
  await icon('菜单').tap()
  await btn('外观主题').tap()
  await $('.theme-grid').waitFor()
  await btn('完成').tap()
  await icon('搜索').tap()
  await $('.shelf-search input').fill('鲁迅')
  assert.equal(await $('.book-grid .book').count(), 1)
  await btn('取消').tap()
  await icon('导入书籍').tap()
  await $('.dropzone').waitFor()
  await icon('关闭').tap()
  await size(1280, 800)
  await icon('新建分组').click()
  await $('input[placeholder=分组名称]').fill('周末')
  await btn('保存分组').click()
  await $('.collection-nav nav button').filter({ hasText: '周末' }).click()
  await $('.empty').waitFor()
  await btn('我的书架').click()
  assert.equal(await $('.reading-desk').count(), 0, 'empty history')
  await icon('外观主题').click()
  await $('select[aria-label="界面字体"]').selectOption('sans')
  await $('html[data-ui-font="sans"]').waitFor()
  await btn('完成').click()
  await page.reload()
  await $('html[data-ui-font="sans"]').waitFor()
  await $('.book-body[title="浮生六记"]').click()
  await $('article').waitFor()
  assert.match(await $('article').evaluate((node) => getComputedStyle(node).fontFamily), /Noto Serif SC/)
  await icon('下一章').click()
  await icon('返回书架').click()
  await $('.continue-reading').filter({ hasText: '闲情记趣' }).waitFor()
  await icon('外观主题').click()
  await page.getByText('显示继续阅读').click()
  assert.equal(await $('.reading-desk').count(), 0)
  await page.getByText('显示继续阅读').click()
  await $('select[aria-label="界面字体"]').selectOption('system')
  await btn('完成').click()
  await $('.continue-reading').click()
  await $('article').filter({ hasText: '余忆童稚时' }).waitFor()
  await icon('返回书架').click()
  await page.waitForTimeout(300)
  assert.deepEqual(errors, [])
  console.log(
    '11 viewports + mobile actions, group navigation, appearance, search and reading position passed',
  )
} catch (e) {
  console.error(e)
  process.exitCode = 1
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
}
