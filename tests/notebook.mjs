import { chromium, webkit, devices } from 'playwright'
import { createReaderServer } from '../server/index.mjs'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const server = createReaderServer({ localOnly: true, dataDir: '.verify/notebook-db' })
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port + '/?quick=marks'
try {
  for (const engine of [chromium, webkit]) {
    const phone = engine === webkit
    const browser = await engine.launch(!phone && process.platform === 'win32' ? { channel: 'msedge' } : {})
    const context = await browser.newContext({
      ...(phone ? devices['iPhone 15 Pro'] : devices['Desktop Chrome']),
      locale: 'zh-CN',
      viewport: phone ? { width: 393, height: 852 } : { width: 1440, height: 900 },
      reducedMotion: 'reduce',
      deviceScaleFactor: process.env.CAPTURE ? 2 : 1,
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(9500)
    const l = (s) => page.locator(s)
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const field = l('.quick-note textarea')
    const items = l('.mk-entry')
    const off = async (s) => l(s).waitFor({ state: 'detached' })
    const capture = async (name) => {
      if (!process.env.CAPTURE) return
      await page.waitForTimeout(270)
      await page.screenshot({ path: '.verify/notebook-' + engine.name() + '-' + name + '.png' })
    }
    const focusScope = async (name) => {
      if (phone) await btn('笔记本与筛选').click()
      await l('.nb-rows:visible button').filter({ hasText: name }).first().click()
    }
    const create = async (note) => {
      await page.keyboard.press('n')
      await field.fill(note)
    }
    const save = async () => {
      await btn('保存笔记').click()
      await off('.quick-note')
    }
    const all = async () => {
      await btn('多选').click()
      await btn('全选').click()
    }
    const stable = async () => {
      await off('.nb-batch')
    }
    async function trash() {
      await btn('删除').click()
      await btn('确认删除').click()
      await stable()
    }
    const fit = async (selector) =>
      assert.deepEqual(
        await l(selector).evaluateAll((els) =>
          els
            .filter((e) => e.scrollWidth > e.clientWidth + 2)
            .map((e) => [e.className, e.clientWidth, e.scrollWidth]),
        ),
        [],
      )
    try {
      await page.goto(url)
      await l('.mk-none').waitFor()
      await create('山中一夜雨\n树杪百重泉。雨停后，水声还在。 #山居')
      await btn('选择笔记本').click()
      await l('[aria-label="新笔记本名称"]').fill('山水小记')
      await btn('使用').click()
      await save()
      await items.first().waitFor()
      await create('## 周末重读\n- [x] 找到王维的原诗\n- [ ] 对读《山居秋暝》\n- [ ] 整理写雨声的句子')
      await btn('关联笔记').click()
      await l('.nl-row').first().click()
      await l('dialog[data-kind=note-links]').getByText('完成').click()
      await l('.quick-note input[type=file]').setInputFiles('public/lake.png')
      await btn('查看图片 1').waitFor()
      await btn('选择笔记本').click()
      await l('[data-kind=note-folders] .nb-rows button').filter({ hasText: '山水小记' }).click()
      await capture('compose')
      await btn('预览笔记').click()
      await l('.writing-preview .wt-task').first().waitFor()
      await capture('preview')
      await btn('继续编辑').click()
      await l('.quick-state').filter({ hasText: '草稿已保存' }).waitFor()
      await page.reload()
      await items.first().waitFor()
      await page.keyboard.press('n')
      await l('.quick-state').filter({ hasText: '已恢复草稿' }).waitFor()
      await btn('查看图片 1').click()
      await btn('关闭图片').click()
      await btn('清空草稿').click()
      await btn('撤销清空').click()
      await btn('查看图片 1').waitFor()
      assert.equal(await l('.nl-trigger span').textContent(), '1')
      await save()
      await l('.nl-relations').nth(1).waitFor()
      await page.getByRole('checkbox', { name: '整理写雨声的句子' }).click()
      await l('.nb-meta').filter({ hasText: '2/3' }).waitFor()
      await items.first().locator('.mk-tools button').click()
      const content = await l('.mk-editor textarea').inputValue()
      await l('.mk-editor textarea').fill(content + '\n临时补充')
      await btn('摘录').click()
      await off('.mk-editor')
      await btn('全部').click()
      assert.equal(await l('.mk-editor textarea').inputValue(), content + '\n临时补充')
      await l('.mk-editor textarea').fill(content)
      await page.getByTitle('置顶笔记').click()
      await l('.mk-editor button[type=submit]').click()
      await off('.mk-editor')
      await l('.mk-section-head h3').filter({ hasText: '已置顶' }).waitFor()
      await create('在湖上\n再读一遍写晚风的段落。\n> 先听见桨声，然后才看见船。')
      await save()
      await page.reload()
      await items.nth(2).waitFor()
      await btn('查看图片 1').waitFor()
      assert.equal(
        await page.getByRole('checkbox', { name: '整理写雨声的句子' }).getAttribute('aria-checked'),
        'true',
      )
      assert.equal(await l('.nl-relations').count(), 2)
      await capture('library')
      await fit('.mk-list,.mk-entry,.mk-feed,.mk-section,.mk-content,.mk-organisation')
      await l('.nl-relations').last().click()
      await l('.nl-detail').waitFor()
      await capture('relation')
      await l('[data-kind=note-links] .dismiss').click()
      await focusScope('未完成待办')
      assert.equal(await items.count(), 1)
      const download = page.waitForEvent('download')
      await btn('导出 Markdown').click()
      const text = await readFile(await (await download).path(), 'utf8')
      assert(
        text.includes('![图片 1](data:image/') &&
          text.includes('山水小记') &&
          text.includes('山中一夜雨') &&
          text.includes('- [x] 整理写雨声的句子'),
      )
      await l('.mk-content [role=checkbox][aria-checked=false]').click()
      await l('.mk-none').waitFor()
      await focusScope('山水小记')
      assert.equal(await items.count(), 2)
      await all()
      await btn('移动').click()
      await l('[aria-label="新笔记本名称"]').fill('读诗')
      await btn('使用').click()
      await stable()
      await focusScope('读诗')
      assert.equal(await items.count(), 2)
      await all()
      await trash()
      await items.first().waitFor()
      assert.equal(await items.count(), 1)
      await page.reload()
      await items.first().waitFor()
      await focusScope('最近删除')
      await items.nth(1).waitFor()
      await all()
      await btn('恢复').click()
      await stable()
      await items.nth(2).waitFor()
      assert.equal(await l('.nl-relations').count(), 2)
      await btn('查看图片 1').waitFor()
      if (phone) {
        await page.setViewportSize({ width: 320, height: 650 })
        await fit('.mk-list,.mk-entry,.mk-feed,.mk-section,.mk-content,.mk-organisation')
      }
      await all()
      await fit('.nb-batch,.mk-section-head')
      await trash()
      await focusScope('最近删除')
      await all()
      await btn('永久删除').click()
      await btn('确认永久删除').click()
      await l('.mk-none').waitFor()
      if (!phone) {
        await create('初稿')
        await l('.quick-state').filter({ hasText: '草稿已保存' }).waitFor()
        const other = await page.context().newPage()
        await other.goto(url.replace('quick=marks', 'quick=note'))
        await other.getByText('已恢复草稿').waitFor()
        await other.locator('.quick-note textarea').fill('另一个窗口已经修改')
        await other.getByText('草稿已保存').waitFor()
        await field.fill('本窗口另存')
        await btn('切换草稿').click()
        await page.waitForFunction(
          () => document.querySelector('.quick-note textarea').value === '另一个窗口已经修改',
        )
        await btn('切换草稿').click()
        await page.waitForFunction(
          () => document.querySelector('.quick-note textarea').value === '本窗口另存',
        )
        await save()
        await other.close()
        await page.reload()
        await items.first().waitFor()
        await page.keyboard.press('n')
        await l('.quick-state').filter({ hasText: '已恢复草稿' }).waitFor()
        assert.equal(await field.inputValue(), '另一个窗口已经修改')
      }
      assert.deepEqual(errors, [])
      console.log(
        engine.name(),
        'passed: note draft, photos, tasks, pin, links, batch operations, markdown, undo delete and purge',
      )
    } catch (e) {
      console.error(engine.name(), errors, (await l('body').innerText()).slice(-520))
      await page.screenshot({ path: '.verify/notebook-fail.png' })
      throw e
    } finally {
      await browser.close()
    }
  }
} finally {
  server.close()
}
