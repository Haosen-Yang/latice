import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1280, height: 750 } })
page.setDefaultTimeout(25000)
const errors = []
page.on('pageerror', (e) => errors.push(e))
page.on('request', (r) => {
  if (r.url().includes('latice-invalid.example')) errors.push(r.url())
})
const button = (name) => page.getByRole('button', { name, exact: true })
const field = page.getByRole('textbox', { name: '笔记内容' })
const bar = page.locator('.writing-bar')
try {
  await page.goto(process.env.READER_URL || 'http://localhost:4173/')
  await page.locator('.book-body').first().waitFor()
  await page.keyboard.press('n')
  await field.fill('笔记')
  await field.press('Control+a')
  await field.press('Control+b')
  assert.equal(await field.inputValue(), '**笔记**')
  await field.press('Control+b')
  assert.equal(await field.inputValue(), '笔记')
  await field.press('Control+i')
  assert.equal(await field.inputValue(), '*笔记*')
  await field.press('End')
  await field.press('Enter')
  await button('待办清单').click()
  await page.keyboard.insertText('核对原文')
  await field.press('Enter')
  assert.equal(await field.inputValue(), '*笔记*\n- [ ] 核对原文\n- [ ] ')
  await field.press('Enter')
  assert.equal(await field.inputValue(), '*笔记*\n- [ ] 核对原文\n')
  await button('预览笔记').click()
  await page.getByRole('checkbox', { name: '核对原文' }).click()
  await button('继续编辑').click()
  assert.equal(await field.inputValue(), '*笔记*\n- [x] 核对原文\n')
  const unsafe =
    '<img src=https://latice-invalid.example/tracker> ![x](https://latice-invalid.example/x)\n```\n- [x] 代码\n```'
  await field.fill(unsafe)
  await button('预览笔记').click()
  assert.equal(await page.locator('.writing-preview :is(img,a,button)').count(), 0)
  await button('继续编辑').click()
  for (const width of [320, 375, 390, 430, 768, 1280]) {
    await page.setViewportSize({ width, height: 710 })
    await button('更多格式与模板').click()
    for (const name of [
      '标题',
      '加粗',
      '待办清单',
      '无序列表',
      '引用',
      '行内代码',
      '斜体',
      '有序列表',
      '删除线',
    ]) {
      assert.equal(await button(name).count(), 1, name + ' ' + width)
    }
    assert(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientHeight <= 48))
    assert(await page.locator('.writing-options').evaluate((el) => el.scrollWidth <= el.clientWidth))
    if (process.env.WRITING_SCREENSHOTS) await page.screenshot({ path: '.verify/writing-' + width + '.png' })
    await button('更多格式与模板').click()
  }
  await field.fill('原有笔记')
  await field.press('End')
  await button('更多格式与模板').click()
  await button('复习计划').click()
  await page.keyboard.insertText('新计划')
  assert((await field.inputValue()).startsWith('原有笔记\n\n## 新计划\n\n- [ ]'))
  await field.press('Control+Enter')
  await page.locator('.quick-note').waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
  console.log(
    'Writing passed: shortcuts, lists, preview, task toggling, safe rendering, templates, compact layouts and save',
  )
} catch (e) {
  console.error(errors)
  throw e
} finally {
  await browser.close()
}
