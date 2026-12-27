import { chromium, webkit, devices } from 'playwright'
import { createReaderServer } from '../server/index.mjs'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const server = createReaderServer({ localOnly: true, dataDir: '.verify/collection-db' })
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port + '/'
try {
  for (const engine of [webkit, chromium]) {
    const phone = engine === webkit
    const b = await engine.launch(!phone && process.platform === 'win32' ? { channel: 'msedge' } : {})
    try {
      const page = await b.newPage({
        ...(phone ? devices['iPhone 15 Pro'] : devices['Desktop Chrome']),
        locale: 'zh-CN',
        viewport: phone ? { width: 393, height: 852 } : { width: 1280, height: 850 },
        reducedMotion: 'reduce',
        deviceScaleFactor: process.env.CAPTURE ? 2 : 1,
      })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.setDefaultTimeout(10000)
      const $ = (s) => page.locator(s),
        btn = (name) => page.getByRole('button', { name, exact: true }),
        icon = (t) => $('button[title="' + t + '"]')
      const shot = async (name) => {
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(140)
        assert.equal(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth > innerWidth ||
              [...document.querySelectorAll('dialog[open] .sheet-body')].some(
                (el) => el.scrollWidth > el.clientWidth + 1,
              ),
          ),
          false,
          name + ' overflows',
        )
        if (process.env.CAPTURE)
          await page.screenshot({
            path: '.verify/grow-' + (phone ? 'phone' : 'desktop') + '-' + name + '.png',
          })
      }
      const menu = async (item) => {
        await icon('菜单').click()
        await btn(item).click()
      }
      await page.goto(url)
      await $('.book-feature').first().waitFor()
      const text = '第一章 白昼\n窗外开满了花。\n第二章 夜色\n等到晚风吹来，书页轻轻翻动。'
      await $('input[type=file]')
        .first()
        .setInputFiles([
          { name: '夏夜.txt', mimeType: 'text/plain', buffer: Buffer.from(text) },
          { name: '临窗.md', mimeType: 'text/markdown', buffer: Buffer.from('# 秋天\n晚风吹来，落叶纷飞。') },
        ])
      await icon('管理夏夜').waitFor()
      await menu('整理书库')
      await $('.organize-row').filter({ hasText: '夏夜' }).click()
      await $('.organize-row').filter({ hasText: '临窗' }).click()
      await shot('organize')
      await $('select[aria-label="批量标记"]').selectOption('want')
      await btn('书库').click()
      await $('select[aria-label="阅读状态"]').selectOption('1')
      assert.equal(await $('.book').count(), 2)
      for (const width of phone ? [320, 360, 390, 430, 770, 393] : [860, 1080, 1280]) {
        await page.setViewportSize({ width, height: 852 })
        await shot('library')
      }
      await icon('管理夏夜').click()
      await btn('图书信息').click()
      await $('.edit-book label input').first().fill('夏夜读书')
      await $('.edit-book label input').last().fill('林溪')
      await $('.edit-book input[type=file]').setInputFiles({
        name: 'test.png',
        mimeType: 'image/png',
        buffer: Buffer.from(
          await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]),
          'base64',
        ),
      })
      await $('.edit-art img').waitFor()
      await btn('保存修改').click()
      await icon('管理夏夜读书').click()
      if (!phone) {
        await btn('图书信息').click()
        const download = page.waitForEvent('download')
        await btn('导出原文件').click()
        const file = await download
        assert.equal(readFileSync(await file.path(), 'utf8'), text)
      }
      await icon('关闭').click()
      await icon('搜索').click()
      await $('.shelf-search input').fill('晚风吹来')
      await btn('搜正文').click()
      await $('dialog button.primary').click()
      await page.getByText('在 2 本书中找到匹配', { exact: true }).waitFor()
      await shot('search')
      await $('.text-hits').filter({ hasText: '夏夜读书' }).locator('.result').first().click()
      await $('article').filter({ hasText: '等到晚风吹来' }).waitFor()
      await page.waitForFunction(() => !CSS.highlights || CSS.highlights.has('moyu-target'))
      await page.waitForTimeout(1150)
      await icon('返回书架').click()
      await btn('书库').click()
      await icon('管理夏夜读书').click()
      await btn('已读完').click()
      await $('select[aria-label="阅读状态"]').selectOption('4')
      await $('.book').filter({hasText:'夏夜读书'}).waitFor()
      assert.equal(await $('.book').count(), 1)
      await menu('阅读记录')
      await $('.time-title').filter({ hasText: '夏夜读书' }).waitFor()
      await $('select[aria-label="每日阅读目标"]').selectOption('30')
      await btn('上一周').click()
      await btn('下一周').click()
      await shot('time')
      await btn('完成').click()
      await page.reload()
      await menu('阅读记录')
      assert.equal(await $('select[aria-label="每日阅读目标"]').inputValue(), '30')
      await btn('清空本机时长').click()
      await btn('确认清空时长').click()
      await $('.time-title').waitFor({ state: 'detached' })
      await btn('完成').click()
      await btn('书库').click()
      await icon('管理夏夜读书').waitFor()
      assert.deepEqual(errors, [])
      console.log(
        engine.name(),
        'metadata and cover, statuses, bulk actions, search in two books, highlight, stats and erasure passed',
      )
    } finally {
      await b.close()
    }
  }
} finally {
  server.closeAllConnections()
  server.close()
}
