import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { readFileSync, mkdirSync } from 'node:fs'
mkdirSync('.verify', { recursive: true })
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
const root = new URL(process.env.READER_URL || 'http://localhost:4173/')
let page
const errors = []
async function device(width, height) {
  const context = await browser.newContext({
    locale: 'zh-CN',
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
  })
  page = await context.newPage()
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => {
    console.error(e)
    errors.push(e)
  })
}
const el = (s) => page.locator(s)
const btn = (t) => page.getByRole('button', { name: t, exact: true })
const icon = (t) => el('button[title="' + t + '"]')
async function open() {
  await icon('菜单').click()
  await btn('手机、平板与笔记备份').click()
}
try {
  await device(1138, 800)
  await page.goto(new URL('?quick=ink', root).href)
  await el('.ink-canvas').waitFor()
  assert(await el('.quick-note textarea').evaluate((e) => document.activeElement !== e))
  await page.goto(new URL('?quick=note', root).href)
  await el('.quick-note textarea').fill('一条可以带走的笔记')
  await el('.quick-note input[type=file]').setInputFiles('public/latice-192.png')
  await btn('查看图片 1').waitFor()
  await btn('选择笔记本').click()
  await el('[aria-label="新笔记本名称"]').fill('离线笔记')
  await btn('使用').click()
  await btn('手写').tap()
  const rect = await el('.ink-canvas').boundingBox()
  await page.touchscreen.tap(rect.x + 63, rect.y + 55)
  await page.getByText(/1 笔/).waitFor()
  await btn('保存笔记').tap()
  await el('.book-body[title="浮生六记"]').tap()
  await el('article').waitFor()
  await page.keyboard.press('n')
  await el('.quick-note textarea').fill('仍然绑定着原文')
  await btn('关联笔记').click()
  await el('.nl-row').first().tap()
  await el('dialog[data-kind=note-links]').getByText('完成').tap()
  await btn('保存笔记').tap()
  await icon('返回书架').tap()
  await open()
  await el('dialog').getByText('随手记', { exact: true }).tap()
  const link = el('input[aria-label="设备访问地址"]')
  if (
    (await page.request.get(new URL('/api/network', root).href)).ok() &&
    (await (await page.request.get(new URL('/api/network', root).href)).json()).urls.length
  ) {
    await link.waitFor()
    assert((await link.inputValue()).endsWith('/?quick=note'))
    assert(!(await link.inputValue()).includes('pair='))
  }
  const dl = page.waitForEvent('download')
  await btn('导出备份').tap()
  const file = await (await dl).path()
  const data = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(data.items.length, 2)
  assert.equal(data.items[0].marks[0].ink.length, 1)
  assert(!data.items[1].cover)
  assert.equal(data.items[0].marks[0].photos.length, 1)
  assert.equal(data.items[0].marks[0].folder, '离线笔记')
  assert.equal(data.items[1].marks[0].links[0].id, data.items[0].marks[0].id)
  await device(375, 812)
  await page.goto(new URL('?quick=marks', root).href)
  await open()
  const load = () => el('input[aria-label="选择笔记备份"]').setInputFiles(file)
  await load()
  await btn('确认合入 2 条').click()
  await page.getByText('已合入 2 条笔记。').waitFor()
  await load()
  await page.getByText('可新增 0 条，跳过已有记录 2 条。').waitFor()
  await icon('关闭').click()
  await el('.ink-thumb').waitFor()
  await btn('查看图片 1').waitFor()
  assert.equal(await el('.nl-relations').count(), 2)
  assert.equal(await el('.mk-content').count(), 2)
  if (await page.evaluate(() => typeof BroadcastChannel !== 'undefined')) {
    const quick = await page.context().newPage()
    await quick.goto(new URL('?quick=note', root).href)
    await quick.locator('.quick-note textarea').fill('另一个标签页的笔记')
    await quick.keyboard.press('Control+Enter')
    await el('.mk-content').filter({ hasText: '另一个标签页的笔记' }).waitFor()
    await quick.close()
  }
  await el('.mk-content').filter({ hasText: '仍然绑定着原文' }).click()
  await el('article').waitFor()
  if (await page.evaluate(() => isSecureContext && 'serviceWorker' in navigator)) {
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    const keys = await page.evaluate(async () => {
      const names = await caches.keys()
      return (await (await caches.open(names.find((k) => k.startsWith('moyu-reader-')))).keys()).map(
        (r) => r.url,
      )
    })
    assert(
      !keys.some((path) => path.includes('/api/') || path.includes('pair=') || !path.startsWith(root.origin)),
    )
    await page.context().setOffline(true)
    await page.reload()
    await el('.ink-thumb').waitFor()
    await el('.mk-content').filter({ hasText: '仍然绑定着原文' }).click()
    await el('article').waitFor()
    await page.goto(new URL('?quick=note', root).href)
    await el('.quick-note textarea').fill('离线随手记')
    await btn('保存笔记').tap()
    await btn('书签笔记').tap()
    await el('.mk-content').filter({ hasText: '离线随手记' }).waitFor()
  }
  assert.deepEqual(errors, [])
  console.log(
    'Devices: desktop shortcuts, touch, note + ink backup to isolated mobile profile, deduplication and offline reload on secure contexts passed',
  )
} catch (e) {
  console.error(e)
  await page?.screenshot({ path: '.verify/device-error.jpg' })
  process.exitCode = 1
} finally {
  await browser.close()
}
