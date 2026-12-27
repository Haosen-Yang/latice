import { chromium, webkit } from 'playwright'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createReaderServer } from '../server/index.mjs'
import { once } from 'node:events'

const server = process.env.READER_URL
  ? undefined
  : createReaderServer({ localOnly: true, dataDir: '.verify/chat-test' })
if (server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
}
const url = process.env.READER_URL || 'http://127.0.0.1:' + server.address().port + '/'
try {
  for (const kit of [chromium, webkit]) {
    const browser = await kit.launch(
      kit === chromium && process.platform === 'win32' ? { channel: 'msedge' } : {},
    )
    try {
      const page = await browser.newPage({
        locale: 'zh-CN',
        viewport: { width: 375, height: 812 },
        serviceWorkers: 'block',
      })
      const errors = []
      const calls = []
      page.setDefaultTimeout(16000)
      page.on('pageerror', (e) => errors.push(e))
      await page.route('https://api.deepseek.com/**', async (route) => {
        calls.push(route.request().postDataJSON())
        await route.fulfill({
          json: { choices: [{ message: { content: '核实语句 ' + calls.length + ' [1] <img src="foo">' } }] },
        })
      })
      const button = (name) => page.getByRole('button', { name, exact: true })
      const click = (name) => button(name).click()
      const input = page.getByLabel('输入你的问题')
      const open = async () => {
        await page.goto(url)
        await page.locator('.book-body[title="浮生六记"]').click()
        await page.locator('article').waitFor()
        await page.locator('button[title="AI 阅读助手"]').click()
      }
      const auth = async () => {
        await page.locator('input[placeholder="sk-…"]').fill('fake-test-key')
        await click('应用设置')
        await click('全书')
      }
      const send = async (text) => {
        await input.fill(text)
        await click('发送')
        await page.locator('.answer').last().waitFor()
        await button('新对话').waitFor()
        await page.waitForFunction(() => !document.querySelector('button[title="新对话"]')?.disabled)
      }
      await open()
      await auth()
      await input.fill('给我一个例子')
      await click('我的提示词')
      await click('新建提示词')
      await page.getByLabel('名称', { exact: true }).fill('举例')
      await click('保存提示词')
      await page.locator('.ai-prompt-row .ai-collection-row').click()
      assert.equal(await input.inputValue(), '给我一个例子')
      assert.equal(calls.length, 0)
      await send('问题甲')
      await click('新对话')
      assert.equal(await page.locator('.answer').count(), 0)
      await send('问题乙')
      assert(!JSON.stringify(calls.at(-1)).includes('问题甲'))
      await click('对话记录')
      await page.getByLabel('搜索对话').fill('语句 1')
      const results = page.locator('.ai-collection-row')
      await results.first().waitFor()
      assert.equal(await results.count(), 1)
      await results.first().click()
      await click('保留在本机')
      await page.getByText('已保留在本机', { exact: true }).waitFor()
      const snapshot = await page.evaluate(async () => {
        const rows = await new Promise((resolve, reject) => {
          const db = indexedDB.open('moyu-conversations')
          db.onerror = () => reject(db.error)
          db.onsuccess = () => {
            const get = db.result.transaction('chats').objectStore('chats').getAll()
            get.onsuccess = () => resolve(get.result)
            db.result.close()
          }
        })
        return JSON.stringify([rows, localStorage])
      })
      assert(
        snapshot.includes('问题甲') && !snapshot.includes('问题乙') && !snapshot.includes('fake-test-key'),
      )
      const download = page.waitForEvent('download')
      await click('导出 Markdown')
      const file = readFileSync(await (await download).path(), 'utf8')
      assert(file.includes('浮生六记') && file.includes('问题甲') && file.includes('本轮引用'))
      assert(!file.includes('问题乙') && !file.includes('fake-test-key') && !file.includes('<img'))
      await click('继续对话')
      await send('补问')
      assert(
        JSON.stringify(calls.at(-1)).includes('问题甲') && !JSON.stringify(calls.at(-1)).includes('问题乙'),
      )
      await click('对话记录')
      await results.first().waitFor()
      await open()
      await click('对话记录')
      await results.first().waitFor()
      assert.equal(await results.count(), 1)
      await results.first().click()
      await page.getByText('补问', { exact: true }).waitFor()
      assert.equal(await button('继续对话').count(), 0)
      assert.equal(await page.locator('.ai-snapshot img').count(), 0)
      await click('对话记录')
      await click('返回')
      await auth()
      assert.equal(await page.locator('.answer').count(), 0)
      await page.getByLabel('可查文字笔记').check()
      await click('对话记录')
      await click('全部对话')
      await results.first().click()
      assert.equal(await button('继续对话').count(), 0)
      await click('对话记录')
      await click('返回')
      await page.getByLabel('可查文字笔记').uncheck()
      await click('对话记录')
      await results.first().click()
      await click('继续对话')
      await send('再问')
      assert(JSON.stringify(calls.at(-1)).includes('问题甲'))
      await click('我的提示词')
      await page.locator('button[title="编辑提示词「举例」"]').click()
      await click('删除提示词')
      await click('确认删除提示词')
      await click('返回')
      await click('对话记录')
      await results.first().click()
      await click('删除对话')
      await click('确认删除对话')
      await page.getByText('还没有对话').waitFor()
      await click('返回')
      await send('另一个问题')
      assert(!JSON.stringify(calls.at(-1)).includes('问题甲'))
      await click('对话记录')
      await click('清空全部对话')
      await click('确认清空全部对话')
      await page.getByText('还没有对话').waitFor()
      assert.equal(await page.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth), true)
      await page.locator('button[title="关闭"]').click()
      await page.locator('button[title="返回书架"]').click()
      await page.locator('button[title="菜单"]').click()
      await click('AI 阅读助手')
      const pick = (name) => page.locator('.ai-library label').filter({ hasText: name }).locator('input')
      await pick('浮生六记').check()
      await pick('呐喊').check()
      await send('两本书一起看')
      await page.locator('.ai-range button').click()
      await pick('呐喊').uncheck()
      await send('只看一本书')
      assert(!JSON.stringify(calls.at(-1)).includes('两本书一起看'))
      await page.locator('.ai-range button').click()
      await pick('呐喊').check()
      await send('回到两本书')
      assert(JSON.stringify(calls.at(-1)).includes('两本书一起看'))
      assert(!JSON.stringify(calls.at(-1)).includes('只看一本书'))
      assert.deepEqual(errors, [])
      console.log(
        kit.name(),
        'private conversations, scoped recall, persistence, Markdown, templates, delete passed',
      )
    } finally {
      await browser.close()
    }
  }
} finally {
  server?.closeAllConnections()
  server?.close()
}
