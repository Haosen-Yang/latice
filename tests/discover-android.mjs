// node tests/discover-android.mjs [assets-directory] or --apk [path/to/latice-Android.apk]
// Serve only the files shipped to the WebView, without the desktop HTTP server.
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { unzipSync } from 'fflate'
import { chromium, devices } from 'playwright'

const [target, file] = process.argv.slice(2)
const apk = target === '--apk' ? file || 'latice-Android.apk' : target?.endsWith('.apk') ? target : undefined
const prefix = 'assets/www/'
const files =
  apk &&
  unzipSync(await readFile(apk), {
    filter: (entry) => entry.name === 'classes.dex' || entry.name.startsWith(prefix),
  })
const base = resolve(apk || !target ? '.verify/android-build/assets/www' : target)
const origin = 'https://appassets.androidplatform.net'
// Keep the HTML policy identical to the one delivered by WebViewClient.
const activity = await readFile('android/src/app/latice/reader/MainActivity.java', 'utf8')
const policy = activity
  .match(/headers\.put\("Content-Security-Policy",\s*([\s\S]+?)\);/)[1]
  .split(/\s*\+\s*/)
  .map((part) => JSON.parse(part))
  .join('')
if (files) {
  assert(Buffer.from(files['classes.dex']).includes(policy), 'Packaged WebView policy differs from source')
}
const types = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.epub': 'application/epub+zip',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
}
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
const context = await browser.newContext({
  ...devices['Pixel 7'],
  locale: 'zh-CN',
  viewport: { width: 360, height: 800 },
  reducedMotion: 'reduce',
  serviceWorkers: 'block',
})
const page = await context.newPage()
page.setDefaultTimeout(8000)
const errors = []
page.on('console', (message) => {
  if (/Content Security Policy|Setting up fake worker/i.test(message.text())) errors.push(message.text())
})
page.on('pageerror', (e) => errors.push(e.message))
page.on('download', (file) => errors.push('Unexpected browser download ' + file.suggestedFilename()))
await context.route('**/*', async (route) => {
  const url = new URL(route.request().url())
  if (['blob:', 'data:'].includes(url.protocol)) return route.continue()
  const name = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'
  const path = resolve(base, name)
  if (url.origin !== origin || !path.startsWith(base + sep) || name.startsWith('api/')) {
    errors.push('Unexpected request ' + url.href)
    return route.abort()
  }
  try {
    const body = files ? Buffer.from(files[prefix + name]) : await readFile(path)
    const headers = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }
    if (name.endsWith('.html')) headers['Content-Security-Policy'] = policy
    await route.fulfill({
      body,
      headers,
      contentType: types[extname(path)] || 'application/octet-stream',
    })
  } catch {
    errors.push('Missing ' + name)
    await route.fulfill({ status: 404 })
  }
})

await page.addInitScript(() => {
  window.LaticeReading = { apply() {} }
})
const el = (selector) => page.locator(selector)
const button = (name, within = page) => within.getByRole('button', { name, exact: true })
const sheet = (kind) => el('dialog[open][data-kind="' + kind + '"]')
const back = async () =>
  assert.equal(await page.evaluate(() => window.laticeSystemBack()), true, 'Android back')
const guide = sheet('feature-guide')
const settings = el('.personal-page')
const keyword = el('input[aria-label="搜索内容"]')
const tab = (name) => button(name, el('.tabs'))
async function startSearch() {
  await tab('书库').tap()
  await keyword.waitFor()
  assert.equal(await el('.shelf-search').count(), 0)
  const box = await keyword.boundingBox()
  assert(box && box.y > 0 && box.y < 250, 'Search must be visible at the top before activation')
  await keyword.tap()
  await el('.shelf-search').waitFor()
  await scope.waitFor()
  assert(await keyword.evaluate((input) => document.activeElement === input), 'First tap should focus search')
}
const scope = el('.find-scope')
const topic = (text) => el('.find-items button').filter({ has: page.getByText(text, { exact: true }) })
async function switchTo(name) {
  await button(name, scope).tap()
  await scope.locator('[aria-pressed=true]').filter({ hasText: name }).waitFor()
}
async function guideSearch(term, item, destination) {
  const field = guide.locator('input[type=search]')
  await field.fill(term)
  await topic(item).tap()
  await destination.waitFor()
  await back()
  await guide.waitFor()
  assert.equal(await field.inputValue(), term, 'Guide search must survive Android back')
}
try {
  await page.goto(origin + '/index.html')
  await el('.book-grid').waitFor()
  await tab('我的').tap()
  await settings.waitFor()
  await button('阅读记录', settings).tap()
  await sheet('stats').locator('.day-summary').waitFor()
  await back()
  await sheet('stats').waitFor({ state: 'detached' })
  assert.equal(await tab('我的').getAttribute('aria-current'), 'page')
  await button('查找功能与用法', settings).tap()
  await guideSearch('音量键', '翻页与手势', el('.turn-options label').filter({ hasText: '音量键翻页' }))
  await guideSearch('背景', '阅读背景', sheet('settings').locator('.swatches'))
  await guideSearch('背景', '界面背景与主题', sheet('appearance').locator('.wallpaper-settings'))
  await guideSearch('界面字体', '界面字体', sheet('appearance').locator('.ui-type[open] [role=group]'))
  await guideSearch('怎么换背景', '阅读背景', sheet('settings').locator('.swatches'))
  await guideSearch('我要听书', '目录、书签与听书', sheet('guide-books'))
  await guideSearch('改书名', '封面与图书信息', sheet('guide-books'))
  await guideSearch('PDF批注', '摘录与批注', sheet('guide-books'))
  await guideSearch('DeepSeek', 'AI 模型与接口', el('input[type=password]'))
  await button('清空关键词', guide).tap()
  await button('阅读', guide).tap()
  await topic('阅读界面与状态栏').tap()
  await sheet('settings').locator('.section-tabs [aria-pressed=true]').filter({ hasText: '界面' }).waitFor()
  await button('返回上一级', sheet('settings')).tap()
  await guide.locator('[aria-pressed=true]').filter({ hasText: '阅读' }).waitFor()
  await guide.locator('input[type=search]').fill('不可能匹配的功能abc123')
  await button('浏览常用功能', guide).tap()
  await button('同步', guide).tap()
  await topic('加入同步空间').tap()
  await sheet('cloud-progress').getByLabel('粘贴配对链接').waitFor()
  await back()
  await guide.locator('[aria-pressed=true]').filter({ hasText: '同步' }).waitFor()
  await back()
  await guide.waitFor({ state: 'detached' })
  await settings.waitFor()

  const devicesMenu = sheet('devices')
  await button('迁移与备份', settings).tap()
  await button('导入备份', devicesMenu).waitFor()
  await devicesMenu.getByText('迁移书库', { exact: true }).tap()
  await sheet('transfer').waitFor()
  await back()
  await devicesMenu.getByText('进度同步', { exact: true }).tap()
  await button('创建空间', sheet('cloud-progress')).waitFor()
  await back()
  await devicesMenu.waitFor()
  await back()
  await devicesMenu.waitFor({ state: 'detached' })
  await settings.waitFor()
  await settings.getByText('进度同步', { exact: true }).tap()
  await button('加入空间', sheet('cloud-progress')).tap()
  await sheet('cloud-progress').getByLabel('粘贴配对链接').waitFor()
  await back()
  await sheet('cloud-progress').waitFor({ state: 'detached' })
  await settings.waitFor()
  await back()
  await settings.waitFor({ state: 'detached' })
  await el('.book-grid').waitFor()
  await startSearch()
  await keyword.fill('试试取消')
  await button('取消', el('.shelf-search')).tap()
  await scope.waitFor({ state: 'detached' })
  assert.equal(await keyword.inputValue(), '')
  await back()
  await el('.book-grid').waitFor()

  // The notebook search has the same bar, but starts within notes.
  await tab('书签笔记').tap()
  await keyword.tap()
  await scope.locator('[aria-pressed=true]').filter({ hasText: '笔记' }).waitFor()
  await keyword.fill('草稿')
  await back()
  await scope.waitFor({ state: 'detached' })
  assert.equal(await keyword.inputValue(), '')
  assert.equal(await tab('书签笔记').getAttribute('aria-current'), 'page')
  await back()
  await el('.book-grid').waitFor()
  assert.equal(await tab('我的书架').getAttribute('aria-current'), 'page')

  // Both feature landing pages must actually select the correct notebook filter.
  for (const name of ['最近删除', '未完成待办']) {
    await startSearch()
    await switchTo('功能')
    await keyword.fill(name)
    await topic(name).tap()
    await el('.shelf-search').waitFor({ state: 'detached' })
    assert.equal(await tab('书签笔记').getAttribute('aria-current'), 'page')
    await button('笔记本与筛选').getByText(name, { exact: true }).waitFor()
    await el('.mk-feed')
      .getByText(name === '最近删除' ? '没有已删除的笔记' : '没有未完成的待办', { exact: true })
      .waitFor()
    await button('清除笔记筛选').tap()
    await back()
    await el('.book-grid').waitFor()
  }
  // A local fixture ensures the full-text result cannot come from a book title.
  const phrase = '木桥外的蓝风铃'
  await el('input[type=file]')
    .first()
    .setInputFiles({
      name: '寻书练习.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('清风吹过，' + phrase + '响了起来。'),
    })
  await el('.read-area article').filter({ hasText: phrase }).waitFor()
  await back()
  await tab('我的').tap()
  await button('最近阅读', settings).tap()
  await el('.library-bar h1').filter({ hasText: '最近阅读' }).waitFor()
  await el('.book-body[title="寻书练习"]').first().waitFor()
  await back()
  await settings.waitFor()
  await startSearch()
  await keyword.fill('寻书练习')
  await el('.book-body[title="寻书练习"]').first().waitFor()
  await switchTo('笔记')
  await el('.mk-feed').waitFor()
  assert.equal(await keyword.inputValue(), '寻书练习')
  await switchTo('功能')
  assert.equal(await keyword.inputValue(), '寻书练习')
  await el('.find-none').waitFor()
  await switchTo('书籍')
  await keyword.fill('音量键')
  await el('.find-proposal').tap()
  await topic('翻页与手势').tap()
  await el('.turn-options').waitFor()
  await back()
  await topic('翻页与手势').waitFor()
  assert.equal(await keyword.inputValue(), '音量键')
  await switchTo('书籍')
  await keyword.fill(phrase)
  await button('搜正文', scope).tap()
  const fulltext = sheet('allText')
  assert.equal(await fulltext.locator('input[type=search]').inputValue(), phrase)
  const result = fulltext.locator('.text-hits button.result').filter({ hasText: phrase })
  await result.waitFor()
  await back()
  await fulltext.waitFor({ state: 'detached' })
  assert.equal(await keyword.inputValue(), phrase)
  await switchTo('笔记')
  await button('搜正文', scope).tap()
  await result.tap()
  await el('.read-area article').filter({ hasText: phrase }).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    apk || base,
    'Personal settings, reading history, guide routes and return, backup and sync links, notebook filters, cross-scope search and automatic full-text results passed',
  )
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
}
