import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { mkdirSync } from 'node:fs'
mkdirSync('.verify', { recursive: true })
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1350, height: 884 } })
const errors = []
page.on('pageerror', (e) => {
  console.error(e)
  errors.push(e)
})
const base = process.env.READER_URL || 'http://localhost:4173/'
page.setDefaultTimeout(5000)
const el = (s) => page.locator(s)
const btn = (t) => page.getByRole('button', { name: t, exact: true })
const icon = (t) => el('button[title="' + t + '"]')
const close = () => icon('关闭').click()
const shot = (name) => page.screenshot({ path: '.verify/' + name + '.jpg', quality: 90 })
const question = el('.ai-compose textarea')
const send = async (text) => {
  await question.fill(text)
  await btn('发送').click()
}
const calls = []
const queue = []
const task = (name, args, id = 'tool1') => ({
  type: 'function',
  id,
  function: { name, arguments: JSON.stringify(args) },
})
const tools = (...items) => ({ tool_calls: items, content: null })
let release
const gate = new Promise((resolve) => (release = resolve))
await page.route('https://api.deepseek.com/**', async (route) => {
  const req = route.request()
  calls.push(req.postDataJSON())
  const job = queue.shift()
  if (job === 'hold') {
    await gate
    await route.abort().catch(() => {})
    return
  }
  await route.fulfill({ json: { choices: [{ message: typeof job === 'string' ? { content: job } : job }] } })
})
try {
  await page.goto(base)
  await el('.book-body[title="浮生六记"]').click()
  await el('article').waitFor()
  await page.keyboard.press('n')
  await el('.quick-note textarea').fill('私人记录 不要外发')
  await btn('保存笔记').click()
  await page.getByRole('button', { name: '关闭提示' }).click()
  await icon('AI 阅读助手').click()
  await el('input[placeholder="sk-…"]').fill('fake-agent-secret')
  await btn('应用设置').click()
  await btn('全书').click()
  await page.waitForTimeout(250)
  await shot('ai-ask')
  queue.push(
    tools(task('search_text', { query: '闲情记趣' })),
    tools(task('draft_note', { source: 3, note: '第二卷从儿时回忆谈到观察细节。' })),
    '模拟回答 · 见第二卷《闲情记趣》[3]。',
  )
  await send('帮我找《闲情记趣》的出处，整理成一条笔记。')
  await btn('确认保存').waitFor()
  assert.equal(calls.length, 3)
  assert(!JSON.stringify(calls).includes('私人记录'))
  assert(!calls[0].tools.some((t) => t.function.name === 'list_notes'))
  const match = JSON.parse(calls[1].messages.at(-1).content)[0]
  assert.equal(match.section, 2)
  assert.equal(match.source, 3)
  assert.equal(calls[0].thinking.type, 'disabled')
  await shot('ai-action')
  await el('textarea[aria-label="修改 AI 笔记"]').fill('已核对的文字')
  await btn('确认保存').click()
  await page.getByText('已保存到书签笔记').waitFor()
  queue.push('可结合前文理解。[1]')
  await send('换一个角度呢？')
  await el('.answer').nth(1).waitFor()
  assert(calls.at(-1).messages.some((m) => m.role === 'assistant' && m.content.includes('第二卷')))
  await el('.ai-cite').first().click()
  await el('article').filter({ hasText: '闲情记趣' }).waitFor()
  await page.waitForTimeout(250)
  assert(await page.evaluate(() => CSS.highlights.has('moyu-target')))
  await icon('AI 阅读助手').click()
  assert.equal(await el('.answer').count(), 2)
  await btn('截至本章').click()
  await page.getByLabel('可查文字笔记').check()
  queue.push(
    tools(task('list_notes', {}), task('read_section', { document: 1, section: 3 }, 'outside')),
    tools(
      task('draft_card', { source: 1, question: '问题示例', answer: '答案示例' }),
      task('draft_layout', { size: 24, line: 2 }, 'style'),
    ),
    '已经准备好一张卡片和排版建议。[1]',
  )
  await send('检查笔记并出题，调大字号。')
  await btn('确认应用').waitFor()
  const toolResults = calls.at(-2).messages.filter((m) => m.role === 'tool')
  assert(toolResults[0].content.includes('已核对的文字') && toolResults[0].content.includes('私人记录'))
  assert(toolResults[1].content.includes('授权范围'))
  assert.equal(await el('.flow').evaluate((e) => getComputedStyle(e).fontSize), '20px')
  await btn('确认应用').click()
  assert.equal(await el('.flow').evaluate((e) => getComputedStyle(e).fontSize), '24px')
  await page.getByText('揭晓答案').click()
  await page.getByText('答案示例').waitFor()
  await btn('保存为问答笔记').click()
  await page.getByText('已保存到书签笔记').waitFor()
  await btn('只发问题').click()
  queue.push('回答')
  await send('只发送这句话')
  await el('.answer').waitFor()
  assert.equal(calls.at(-1).messages.length, 2)
  assert.equal(calls.at(-1).messages[1].content, '只发送这句话')
  assert(!calls.at(-1).tools)
  queue.push('hold')
  await send('请停止')
  await page.waitForTimeout(150)
  await btn('停止').click()
  await page.getByText(/已停止/).waitFor()
  release()
  await close()
  await icon('返回书架').click()
  await icon('菜单').click()
  await btn('AI 阅读助手').click()
  for (const name of ['浮生六记', '呐喊'])
    await el('.ai-library label').filter({ hasText: name }).locator('input').check()
  queue.push(
    tools(task('search_text', { document: 2, query: '狂人日记' })),
    '对比结果 **[1][2]**，异常引用 [999]，<img src="https://invalid.example">',
  )
  await send('对照这两部作品')
  await el('.answer').waitFor()
  assert(calls.at(-1).messages[1].content.includes('呐喊'))
  assert(!JSON.stringify(calls.at(-1)).includes('山海经'))
  assert(JSON.parse(calls.at(-1).messages.at(-1).content)[0].book === '呐喊')
  assert.equal(await el('.answer img').count(), 0)
  assert.equal(await el('.ai-unverified').count(), 1)
  await el('.ai-cite').nth(1).click()
  await el('.reader-header').filter({ hasText: '呐喊' }).waitFor()
  await page.keyboard.press('n')
  await el('textarea[aria-label="笔记内容"]').fill('测试校对草稿')
  await btn('AI 整理').click()
  queue.push('校对后的内容')
  await btn('校对文字').click()
  await btn('替换文字').click()
  assert.equal(await el('.quick-note textarea').inputValue(), '校对后的内容')
  assert(!JSON.stringify(calls.at(-1)).includes('呐喊'))
  assert(!calls.at(-1).tools)
  await btn('撤销整理').click()
  assert.equal(await el('.quick-note textarea').inputValue(), '测试校对草稿')
  await close()
  await page.setViewportSize({ width: 375, height: 812 })
  await icon('AI 阅读助手').click()
  await page.waitForTimeout(300)
  await shot('ai-phone')
  assert(await el('dialog').evaluate((n) => n.scrollWidth <= n.clientWidth))
  assert(!(await page.evaluate(() => JSON.stringify(localStorage))).includes('fake-agent-secret'))
  assert.deepEqual(errors, [])
  console.log(
    'Agent: lookup, references, isolation, opt-in notes, approved changes, cards, navigation, stop, multi-document and phone passed',
  )
} catch (e) {
  console.error(e)
  await shot('agent-error')
  process.exitCode = 1
} finally {
  release()
  await browser.close()
}
