import { webkit, chromium, devices } from 'playwright'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createReaderServer } from '../server/index.mjs'

const server = createReaderServer({ localOnly: true, dataDir: '.verify/interior-tests' })
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port + '/'
try {
  for (const engine of [webkit, chromium]) {
    const phone = engine === webkit
    const browser = await engine.launch(!phone && process.platform === 'win32' ? { channel: 'msedge' } : {})
    try {
      const page = await browser.newPage({
        ...(phone ? devices['iPhone 15 Pro'] : devices['Desktop Chrome']),
        locale: 'zh-CN',
        reducedMotion: 'reduce',
        deviceScaleFactor: 1,
      })
      const $ = (s) => page.locator(s)
      const button = (name) => page.getByRole('button', { name, exact: true })
      const sheet = $('dialog[open]')
      const check = async (label) => {
        await page.evaluate(() => document.fonts.ready)
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        )
        const problems = await page.evaluate(() => {
          const elements = [
            document.documentElement,
            ...document.querySelectorAll(
              '.section-line,.filters,.sheet-body,.sheet-inside>header,.range-row,.pref-list,.face-rows,.management,.device-cluster',
            ),
          ]
          return elements
            .filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map((el) => [el.className, el.scrollWidth - el.clientWidth])
        })
        assert.deepEqual(problems, [], label)
      }
      page.setDefaultTimeout(10000)
      await page.goto(url, { timeout: 30000 })
      await $('.book-feature').first().waitFor()
      await button('我的收藏').click()
      await $('.empty').waitFor()
      assert.doesNotMatch(await $('.empty').innerText(), /\b0\b/)
      await button('浏览书库').click()
      for (const width of phone ? [320, 375, 393, 768] : [820, 1024, 1360]) {
        await page.setViewportSize({ width, height: width === 320 ? 640 : 840 })
        await check('library ' + width)
        await $('button[title="管理浮生六记"]').first().click()
        await sheet.locator('.book-identity').waitFor()
        await check('actions ' + width)
        await button('图书信息').click()
        await button('返回上一级').click()
        await sheet.locator('.book-identity').waitFor()
        await sheet.locator('[title="关闭"]').click()
      }
      await $('.book-body[title="浮生六记"]').first().click()
      await $('.reader article').waitFor()
      await button('更多阅读工具').click()
      await button('导出正文').click()
      await button('返回上一级').click()
      await button('对照阅读').click()
      await button('返回上一级').click()
      await sheet.locator('button[title="关闭"]').click()
      await button('阅读设置').click()
      await button('排版').click()
      for (const width of phone ? [320, 393, 768] : [960, 1360]) {
        await page.setViewportSize({ width, height: width === 320 ? 640 : 840 })
        await check('preferences ' + width)
        assert.equal(
          await $('.range-row>span')
            .first()
            .evaluate((el) => el.offsetHeight < 35),
          true,
        )
      }
      await button('界面').click()
      await check('status')
      await button('完成').click()
      console.log(
        engine.name(),
        'library, empty state, book actions, nested back navigation and preferences passed',
      )
    } finally {
      await browser.close()
    }
  }
} finally {
  server.closeAllConnections()
  server.close()
}
