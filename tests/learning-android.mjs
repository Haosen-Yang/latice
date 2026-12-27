// Offline AI simulator, using the assets of a built Android WebView.
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { unzipSync } from 'fflate'
import { chromium, devices } from 'playwright'

const [target, file] = process.argv.slice(2)
const apk = target === '--apk' ? file || 'latice-Android.apk' : undefined
const base = resolve(apk || !target ? '.verify/android-build/assets/www' : target)
const data = apk && unzipSync(await readFile(apk), { filter: (e) => e.name.startsWith('assets/www/') })
const origin = 'https://appassets.androidplatform.net'
const java = await readFile('android/src/app/latice/reader/MainActivity.java', 'utf8')
const csp = java
  .match(/headers\.put\("Content-Security-Policy",\s*([\s\S]+?)\);/)[1]
  .split(/\s*\+\s*/)
  .map((s) => JSON.parse(s))
  .join('')
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
const ctx = await browser.newContext({
  ...devices['Pixel 7'],
  locale: 'zh-CN',
  viewport: { width: 320, height: 680 },
  reducedMotion: 'reduce',
  serviceWorkers: 'block',
})
const page = await ctx.newPage()
const e = (s) => page.locator(s)
const btn = (name) => page.getByRole('button', { name, exact: true })
const shot = async (name) => page.screenshot({ path: '.verify/learning27-' + name + '.png', scale: 'css' })
const mime = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.epub': 'application/epub+zip',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}
const errors = []
const calls = []
page.on('pageerror', (err) => errors.push(err.message))
page.setDefaultTimeout(8000)
await ctx.route('**/*', async (route) => {
  const u = new URL(route.request().url())
  if (u.hostname === 'api.deepseek.com') {
    const request = route.request().postDataJSON()
    calls.push(request)
    const kind = calls.length <= 2 ? 'quiz' : 'outline'
    const items = [
      { source: 1, prompt: '如何从细节认识自然？', detail: '从观察微小事物入手。' },
      { source: 2, prompt: '另一部作品的叙述视角？', detail: '由叙述者交代那段经历。', parent: 1 },
    ]
    const message =
      calls.length % 2
        ? {
            tool_calls: [
              {
                id: 'lesson',
                type: 'function',
                function: {
                  name: 'draft_study',
                  arguments: JSON.stringify({ kind, title: '从观察到叙述', items }),
                },
              },
            ],
          }
        : { content: '阅读这两本书的开头，比较作者如何构建叙述。[1][2]' }
    return route.fulfill({
      json: {
        usage: { prompt_tokens: 200, completion_tokens: 30, total_tokens: 230 },
        choices: [{ message }],
      },
    })
  }
  if (['blob:', 'data:'].includes(u.protocol)) return route.continue()
  const name = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html'
  const path = resolve(base, name)
  if (u.origin !== origin || !path.startsWith(base + sep)) {
    errors.push('Unexpected network ' + u.hostname)
    return route.abort()
  }
  try {
    const body = data ? Buffer.from(data['assets/www/' + name]) : await readFile(path)
    const headers = name.endsWith('.html') ? { 'Content-Security-Policy': csp } : {}
    return route.fulfill({ body, headers, contentType: mime[extname(name)] || 'application/octet-stream' })
  } catch {
    errors.push('Missing ' + name)
    return route.abort()
  }
})
try {
  await page.goto(origin + '/?quick=ai')
  await page.getByLabel('API Key', { exact: true }).fill('mock-local')
  await btn('应用设置').tap()
  await e('.ai-panel').waitFor()
  await btn('指定书籍').tap()
  if (!(await e('.ai-library').isVisible())) await e('.ai-range button').tap()
  for (const name of ['浮生六记', '呐喊'])
    await e('.ai-library label').filter({ hasText: name }).locator('input').check()
  await e('.ai-range button').tap()
  await btn('章节自测').tap()
  await e('.ai-compose textarea').press('Enter')
  if (await e('.ai-compose textarea').inputValue())
    await e('.ai-compose button[type=submit],.ai-compose button[aria-label=发送]').last().tap()
  await btn('查看答案与解析').waitFor()
  assert.equal(calls.length, 2)
  assert(!JSON.stringify(calls).includes('山海经'))
  assert(calls[0].tools.some((t) => t.function.name === 'draft_study'))
  assert.equal(await e('.ai-cite').count(), 2)
  await e('.ai-audit summary').tap()
  assert((await e('.ai-audit').innerText()).includes('460 tokens'))
  assert((await e('.ai-audit').innerText()).includes('输入 400 · 输出 60'))
  await shot('usage')
  await e('.ai-audit summary').tap()
  await btn('查看答案与解析').tap()
  await btn('待复习').tap()
  assert((await e('.study-question').innerText()).includes('另一部作品'))
  await btn('查看答案与解析').tap()
  await btn('已掌握').tap()
  await btn('重练薄弱题').tap()
  await btn('查看答案与解析').tap()
  assert((await e('.study-question').innerText()).includes('如何从细节'))
  await btn('将这道题存为复习卡').tap()
  await btn('已加入复习').waitFor()
  await shot('card')
  await btn('整份存为笔记').tap()
  await page.getByText('已保存到书签笔记').waitFor()
  await e('.ai-compose textarea').fill('请再做对照提纲。')
  await e('.ai-compose textarea').press('Enter')
  if (await e('.ai-compose textarea').inputValue())
    await e('.ai-compose button[type=submit],.ai-compose button[aria-label=发送]').last().tap()
  await e('.ai-material').nth(1).waitFor()
  await btn('思维导图').tap()
  await e('.ai-map li li .map-topic').waitFor()
  await btn('展开全部分支').tap()
  assert.equal(await e('.ai-map .study-origin').count(), 2)
  assert((await e('.ai-map li li .study-origin').innerText()).includes('呐喊'))
  assert(await e('.ai-map').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await e('.map-root').evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await shot('mind')
  await btn('收起全部分支').tap()
  assert.equal(await e('.ai-map li li').count(), 0)
  await e('.map-topic').first().tap()
  await e('.ai-map li li .map-topic').waitFor()
  await btn('文字提纲').tap()
  await btn('整份存为笔记').tap()
  await page.getByText('已保存到书签笔记').nth(1).waitFor()
  const notes = await page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const q = indexedDB.open('moyu-library')
      q.onsuccess = () => resolve(q.result)
    })
    const books = await new Promise((resolve) => {
      const q = db.transaction('books').objectStore('books').getAll()
      q.onsuccess = () => resolve(q.result)
    })
    db.close()
    return books.flatMap((b) => (b.marks || []).map((m) => m.note))
  })
  assert.equal(notes.length, 3)
  assert(notes.some((n) => n.startsWith('问　如何') && n.includes('答　从观察')))
  assert(notes.some((n) => n.includes('待复习') && n.includes('已掌握')))
  assert.equal(notes.filter((n) => n.includes('《浮生六记》') && n.includes('《呐喊》')).length, 2)
  assert(
    await e('.ai-material').evaluateAll((nodes) => nodes.every((el) => el.scrollWidth <= el.clientWidth + 2)),
  )
  assert.deepEqual(errors, [])
  await shot('outline')
  await btn('思维导图').tap()
  await e('.ai-map li li .map-topic').tap()
  await e('.ai-map li li .study-origin').tap()
  await e('.read-area article').first().waitFor()
  console.log(
    'Mock AI: real source IDs, two-book quiz & outline, usage, self-assessment, revision, card and note save passed at 320 px.',
  )
} catch (err) {
  console.error(errors)
  console.error(
    await e('dialog[open]')
      .innerText()
      .catch(() => null),
  )
  await shot('failure')
  throw err
} finally {
  await browser.close()
}
