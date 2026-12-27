import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync } from 'node:fs'
mkdirSync('.verify', { recursive: true })
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
const page = await browser.newPage({
  locale: 'zh-CN',
  viewport: { width: 375, height: 812 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
})
page.setDefaultTimeout(4500)
const errors = []
page.on('pageerror', (e) => {
  errors.push(e)
  console.error(e)
})
const el = (s) => page.locator(s)
const btn = (t) => page.getByRole('button', { name: t, exact: true })
const icon = (t) => el('button[title="' + t + '"]')
const fit = async (s) =>
  assert(await el(s).evaluate((n) => n.scrollWidth <= n.clientWidth + 1), s + ' exceeds screen width')
try {
  await page.goto(process.env.READER_URL || 'http://localhost:4173/')
  await el('.book-grid').waitFor()
  await fit('body')
  await el('.book-body[title="浮生六记"]').tap()
  await el('article').waitFor()
  await icon('阅读设置').tap()
  await btn('楷体').tap()
  const font = 'C:/Windows/Fonts/simkai.ttf'
  if (existsSync(font)) {
    await el('[aria-label=选择本地字体]').setInputFiles(font)
    await btn('本地').waitFor()
    assert(await el('.flow').evaluate((n) => getComputedStyle(n).fontFamily.includes('MoyuLocal')))
  }
  await btn('背景').tap()
  await btn('夜读').tap()
  await fit('.sheet-body')
  await btn('界面').tap()
  await el('select[aria-label="电量位置"]').selectOption('tl')
  await el('select[aria-label="章节位置"]').selectOption('tc')
  await btn('底部').tap()
  await btn('完成').tap()
  assert.equal(await el('.reader').getAttribute('data-paper'), '夜读')
  await fit('.reader-header')
  await icon('下一章').tap()
  await icon('阅读设置').tap()
  await btn('排版').tap()
  await btn('翻动一屏').tap()
  await btn('完成').tap()
  await el('.read-area').dispatchEvent('touchstart', {
    touches: [{ identifier: 0, clientX: 308, clientY: 450 }],
  })
  await el('.read-area').dispatchEvent('touchend', {
    changedTouches: [{ identifier: 0, clientX: 110, clientY: 450 }],
  })
  await page.waitForTimeout(700)
  assert(await el('.read-area').evaluate((n) => n.scrollTop > 300))
  await icon('添加书签或笔记').tap()
  await el('textarea').fill('手机书签')
  await btn('保存笔记').tap()
  await icon('返回书架').tap()

  await btn('书签笔记').tap()
  await el('.mk-content').tap()
  await el('article').waitFor()
  assert((await el('article').innerText()).includes('闲情记趣'))
  await fit('.reader')
  await page.reload()
  await el('.book-body[title="浮生六记"]').tap()
  await el('article').waitFor()
  await page.waitForTimeout(300)
  if (existsSync(font))
    assert(await el('.flow').evaluate((n) => getComputedStyle(n).fontFamily.includes('MoyuLocal')))
  assert.equal(await el('.reader').getAttribute('data-tools'), 'bottom')
  assert.equal(await el('.reader').getAttribute('data-paper'), '夜读')
  await page.screenshot({ path: '.verify/phone-night.jpg' })
  await icon('阅读设置').tap()
  await btn('恢复默认设置').tap()
  await btn('完成').tap()
  assert.equal(await el('.reader').getAttribute('data-tools'), 'top')
  assert.deepEqual(errors, [])
  console.log('Mobile layout, font, settings, touch page turn and bookmark passed')
} catch (e) {
  console.error(e)
  await page.screenshot({ path: '.verify/mobile-error.jpg' })
  process.exitCode = 1
} finally {
  await browser.close()
}
