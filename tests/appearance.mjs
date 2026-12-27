import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
mkdirSync('.verify', { recursive: true })
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1280, height: 800 } })
page.setDefaultTimeout(4800)
const errors = []
page.on('pageerror', (e) => errors.push(e))
page.on('response', (r) => {
  if (!r.ok()) errors.push(r.status() + ' ' + r.url())
})
const el = (s) => page.locator(s)
const btn = (t) => page.getByRole('button', { name: t, exact: true })
const icon = (t) => el('button[title="' + t + '"]')
try {
  await page.goto(process.env.READER_URL || 'http://localhost:4173')
  await el('.book-grid .edition').first().waitFor()
  assert.equal(await el('html').getAttribute('data-design'), 'paper')
  await icon('外观主题').click()
  await el('.theme-grid').waitFor()
  for (const name of ['薄荷绿', '暖杏橙', '石墨灰', '鸢尾紫', '水墨山色']) {
    await btn(name).click()
    assert.equal(await btn(name).getAttribute('aria-pressed'), 'true')
  }
  await btn('完成').click()
  await el('.painting').first().waitFor()
  await page.reload()
  await el('.painting').first().waitFor()
  assert.equal(await el('html').getAttribute('data-design'), 'ink')
  await icon('外观主题').click()
  await btn('极简蓝').click()
  await btn('紧凑').click()
  await btn('完成').click()
  await el('.book-body[title="浮生六记"]').click()
  await icon('阅读设置').click()
  const faces = JSON.parse(readFileSync('scripts/font-list.json', 'utf8'))
  for (const [lang, button] of [
    ['zh', '中文字体'],
    ['en', '英文与数字'],
  ]) {
    await el('.face-rows button').filter({ hasText: button }).click()
    await page.waitForTimeout(250)
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: '.verify/face-' + lang + '.jpg', quality: 90 })
    for (const { name, family } of faces.filter((f) => f.lang === lang)) {
      await el('.face-tile[aria-label="' + name + '"]').click()
      const actual = await el('.flow').evaluate(
        async (node, { family, lang }) => {
          const css = getComputedStyle(node).fontFamily
          const fonts = await document.fonts.load(
            '20px "' + family + '"',
            lang === 'zh' ? '阅读时光' : 'Reading 123',
          )
          return { css, loaded: fonts.length && fonts.every((f) => f.status === 'loaded') }
        },
        { family, lang },
      )
      assert(actual.css.includes(family), name + ' not applied')
      assert(actual.loaded, name + ' failed to load')
    }
  }
  await el('.face-tile[aria-label="Literata"]').click()
  await el('.face-rows button').filter({ hasText: '中文字体' }).click()
  await el('.face-tile[aria-label="霞鹜文楷"]').click()
  await btn('收起').click()
  const mixed = await el('.flow').evaluate((n) => getComputedStyle(n).fontFamily)
  assert(mixed.includes('Literata') && mixed.includes('LXGW WenKai Screen'))
  await btn('完成').click()
  await page.reload()
  await el('.book-body[title="浮生六记"]').click()
  assert.equal(await el('.flow').evaluate((n) => getComputedStyle(n).fontFamily), mixed)
  await icon('阅读设置').click()
  const files = ['C:/Windows/Fonts/simkai.ttf', 'C:/Windows/Fonts/simfang.ttf']
  if (files.every((file) => existsSync(file))) {
    await el('[aria-label=选择本地字体]').setInputFiles(files)
    await el('.font-select').nth(1).click()
    const family = await el('.flow').evaluate((n) => getComputedStyle(n).fontFamily)
    await el('.font-select').first().click()
    assert.notEqual(family, await el('.flow').evaluate((n) => getComputedStyle(n).fontFamily))
  }
  await btn('完成').click()
  assert.deepEqual(errors, [])
  console.log('All themes and 39 bundled typefaces plus mixed-font persistence passed')
} catch (e) {
  console.error(e)
  await page.screenshot({ path: '.verify/appearance-error.jpg' })
  process.exitCode = 1
} finally {
  await browser.close()
}
