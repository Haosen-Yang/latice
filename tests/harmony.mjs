import { existsSync } from 'node:fs'
import { zipSync, strToU8 } from 'fflate'
import { inspectHap, prefix, unsigned } from '../scripts/verify-hap.mjs'
import { chromium } from 'playwright'
import { readFile, mkdir } from 'node:fs/promises'
import { resolve, sep, extname } from 'node:path'
import { strict as assert } from 'node:assert'

const packaged = process.argv.includes('--hap') ? inspectHap(process.env.MOYU_HAP || unsigned) : null
await mkdir('.verify', { recursive: true })
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
const ctx = await browser.newContext({
  locale: 'zh-CN',
  viewport: { width: 1280, height: 800 },
  hasTouch: true,
  serviceWorkers: 'block',
})
const page = await ctx.newPage()
const base = resolve(process.env.MOYU_ASSET_DIR || 'harmony/entry/src/main/resources/rawfile/www')
const origin = 'https://moyu.invalid'
const errors = []
const resources = new Set()
const types = {
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.mjs': 'application/javascript',
  '.html': 'text/html',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
}
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.error(e)
})
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log('page:', msg.text().slice(0, 180))
})
await ctx.route('**/*', async (route) => {
  const url = new URL(route.request().url())
  if (url.protocol === 'data:' || url.protocol === 'blob:') return route.continue()
  if (url.origin !== origin) {
    errors.push('external request ' + url.origin)
    return route.abort()
  }
  const name = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'
  const path = resolve(base, name)
  if (!path.startsWith(base + sep) || name.startsWith('api/')) {
    errors.push(name)
    return route.abort()
  }
  try {
    const body = packaged ? Buffer.from(packaged[prefix + name]) : await readFile(path)
    resources.add(name)
    await route.fulfill({ body, contentType: types[extname(path)] || 'application/octet-stream' })
  } catch (e) {
    errors.push(name)
    await route.fulfill({ status: 404 })
  }
})
await page.addInitScript(() => {
  window.capture = { ink: null, files: [], layer: '', help: false }
  let current
  window.MoyuNative = {
    begin(kind, name) {
      if (kind === 'ink' && document.querySelector('.quick-note textarea')?.readOnly)
        window.capture.earlyInk = true
      current = { kind, name, body: '' }
      return true
    },
    append(str) {
      if (str.length > 48000) return false
      current.body += str
      return true
    },
    finish() {
      if (current.kind === 'ink') window.capture.ink = { session: current.name, ...JSON.parse(current.body) }
      else window.capture.files.push({ name: current.name, body: atob(current.body) })
      return true
    },
    setLayer(v) {
      window.capture.layer = v
    },
    help() {
      window.capture.help = true
    },
  }
})
page.setDefaultTimeout(8500)
const el = (s) => page.locator(s)
const icon = (s) => el('button[title="' + s + '"]')
const btn = (s) => page.getByRole('button', { name: s, exact: true })
const shot = (s) => page.screenshot({ path: '.verify/harmony-' + s + '.jpg', quality: 92 })
const receive = (kind, data = '') =>
  page.evaluate(([kind, data]) => window.moyuReceive(kind, data), [kind, data])
const key = (key, shiftKey = false) => receive('key', JSON.stringify({ key, shiftKey, ctrlKey: true }))
const cold = () => page.goto(origin + '/index.html')
try {
  await cold()
  await el('.book-grid').waitFor()
  const checkWindow = async (width, height, editor = false) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    )
    const result = await page.evaluate((editing) => {
      const bounds = document.querySelector(editing ? 'dialog[open]' : 'body').getBoundingClientRect()
      const hidden = [
        ...document.querySelectorAll(
          editing ? '.writing-bar,.sheet-body,.quick-note,.quick-actions' : 'body,.app,.library-bar',
        ),
      ].filter((el) => el.scrollWidth > el.clientWidth + 2)
      const save = document.querySelector('.note-save')?.getBoundingClientRect()
      return [
        document.documentElement.scrollWidth <= innerWidth + 1 &&
          bounds.left >= -1 &&
          bounds.right <= innerWidth + 1,
        !editing || (save && save.bottom <= innerHeight && save.top >= 0),
        hidden.map((el) => el.className),
      ]
    }, editor)
    assert.deepEqual(result, [true, true, []], JSON.stringify({ width, height, editor, result }))
  }
  for (const [w, h] of [
    [320, 650],
    [480, 1000],
    [768, 1024],
    [1024, 768],
    [1440, 900],
    [1280, 800],
  ])
    await checkWindow(w, h)
  assert(await page.evaluate(() => document.documentElement.dataset.system === 'harmony'))
  await icon('菜单').click()
  assert.equal(await btn('设备同步').count(), 0)
  await el('.library-tools button').filter({ hasText: '手写笔与键盘' }).click()
  assert(await page.evaluate(() => window.capture.help))
  await receive('back')
  await el('dialog').waitFor({ state: 'detached' })
  await shot('tablet')
  await key('p', true)
  await page.waitForFunction(() => !!window.capture.ink)
  const id = await page.evaluate(() => window.capture.ink.session)
  const patch = {
    session: id,
    index: 0,
    remove: 0,
    add: [
      {
        points: [
          [30, 30, 0.5],
          [400, 320, 1.2],
          [600, 20, 0.7],
        ],
        color: '#252831',
        marker: false,
        width: 4,
      },
    ],
  }
  await receive('ink', JSON.stringify(patch))
  await page.getByText(/1 笔/).waitFor()
  await receive('finish', 'save')
  await el('dialog').waitFor({ state: 'detached' })
  await cold()
  await el('.book-grid').waitFor()
  await key('b')
  await el('.ink-thumb').waitFor()
  await el('.mk-content').click()
  await page.waitForFunction(() => !!window.capture.ink)
  assert.equal(await page.evaluate(() => window.capture.ink.lines[0].points.length), 3)
  await receive('finish', 'close')
  await btn('导出图片').click()
  await page.waitForFunction(() => !!window.capture.files.length)
  assert((await page.evaluate(() => window.capture.files[0].body.slice(1, 4))) === 'PNG')
  await btn('保存').click()
  await btn('导出 Markdown').click()
  await page.waitForFunction(() => window.capture.files.length > 1)
  assert(await page.evaluate(() => window.capture.files[1].body.includes('data:image/png;base64,')))
  await btn('我的书架').click()
  await el('.book-body[title="浮生六记"]').click()
  await el('article').waitFor()
  await page.keyboard.press('ArrowRight')
  await el('article').filter({ hasText: '闲情记趣' }).waitFor()
  // Slow flash storage must not let the pen open on a pre-recovery draft.
  await page.evaluate(() => {
    const listen = IDBRequest.prototype.addEventListener
    IDBRequest.prototype.addEventListener = function (type, listener, ...args) {
      if (type === 'success' && this.source?.name === 'drafts') {
        IDBRequest.prototype.addEventListener = listen
        window.capture.delayed = true
        return listen.call(this, type, (event) => setTimeout(() => listener.call(this, event), 360), ...args)
      }
      return listen.call(this, type, listener, ...args)
    }
  })
  await key('n')
  await el('.quick-note textarea').waitFor()
  await key('p', true)
  await page.waitForFunction(() => window.capture.ink?.reference.includes('余忆童稚时'))
  assert(await page.evaluate(() => window.capture.delayed), 'Draft read delay was not exercised')
  assert(
    !(await page.evaluate(() => window.capture.earlyInk)),
    'Pen opened before the active draft was ready',
  )
  // Deliver the first keystroke and pen-up in the same task to exercise React batching.
  await page.evaluate((patch) => {
    patch.session = window.capture.ink.session
    window.moyuReceive('ink', JSON.stringify(patch))
    window.moyuReceive('finish', 'close')
    const editor = document.querySelector('.quick-note textarea')
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    setter.call(editor, '带键盘读书\n记下这一章最有意思的观察，回头和前文对照。')
    editor.dispatchEvent(new Event('input', { bubbles: true }))
  }, patch)
  await page.getByText(/1 笔/).waitFor()
  await page.getByText('草稿已保存').waitFor()
  await page.waitForTimeout(340)
  await shot('typing')
  await page.setViewportSize({ width: 800, height: 1280 })
  await page.waitForTimeout(260)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  assert.equal(await el('.note-helper').count(), 1)
  assert.equal(await el('.harmony-draw').count(), 1)
  await shot('portrait')
  for (const [w, h] of [
    [320, 650],
    [480, 1000],
    [768, 1024],
    [1024, 768],
    [1280, 480],
    [1440, 900],
  ])
    await checkWindow(w, h, true)
  console.log('HAP shelf and keyboard note layout checked in narrow, portrait, landscape and short windows')
  await page.setViewportSize({ width: 1280, height: 800 })
  await el('.quick-note textarea').press('Control+Shift+Enter')
  await page.getByText('上一条已保存').waitFor()
  assert.equal(await el('.quick-note textarea').inputValue(), '')
  assert.equal(await el('.note-helper').count(), 0)
  await el('.quick-note textarea').fill('第二条，连续记录。\n- [ ] 读下一章')
  const editor = el('.quick-note textarea')
  await editor.evaluate((input) => input.setSelectionRange(0, 3))
  await editor.press('Control+b')
  assert((await editor.inputValue()).startsWith('**第二条**'))
  await editor.press('Control+b')
  assert((await editor.inputValue()).startsWith('第二条'))
  await btn('选择笔记本').click()
  await el('[data-kind=note-folders]').waitFor()
  await receive('back')
  await el('[data-kind=note-folders]').waitFor({ state: 'detached' })
  await btn('选择笔记本').click()
  await el('[aria-label="新笔记本名称"]').fill('平板笔记')
  await btn('使用').click()
  await el('.quick-note input[type=file]').setInputFiles('public/latice-192.png')
  await btn('查看图片 1').click()
  await btn('放大图片').click()
  await receive('back')
  await el('dialog.photo-viewer').waitFor({ state: 'detached' })
  assert(await editor.isVisible())
  await btn('关联笔记').click()
  await el('.nl-row').first().click()
  await el('[data-kind=note-links]').getByText('完成').click()
  await el('.quick-note textarea').press('Control+Enter')
  await el('dialog').waitFor({ state: 'detached' })
  await key('b')
  await el('.mk-content').filter({ hasText: '带键盘读书' }).locator('.ink-thumb').waitFor()
  await el('.mk-content').filter({ hasText: '第二条，连续记录。' }).waitFor()
  await btn('查看图片 1').waitFor()
  await el('.nl-relations').first().waitFor()
  await page.getByRole('checkbox', { name: '读下一章' }).click()
  await el('.nb-meta').filter({ hasText: '1/1' }).waitFor()
  console.log('HAP nested back, folder assignment, offline image, task and linked notes passed')
  await receive('back')
  await el('dialog').waitFor({ state: 'detached' })
  await receive('back')
  await el('.book-grid').waitFor()
  await el('input[type=file]')
    .first()
    .setInputFiles({
      name: '离线阅读.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('离线文件测试，冷启动后还能打开。'),
    })
  await el('article').filter({ hasText: '离线文件测试' }).waitFor()
  await cold()
  await el('.book-body[title="离线阅读"]').click()
  await el('article').filter({ hasText: '离线文件测试' }).waitFor()
  await icon('返回书架').click()
  await icon('菜单').click()
  await el('.library-tools button').filter({ hasText: '导入和备份笔记' }).click()
  await btn('导出备份').click()
  await page.waitForFunction(() => window.capture.files.some((f) => f.name.endsWith('.json')))
  const json = await page.evaluate(() => window.capture.files.find((f) => f.name.endsWith('.json')))
  assert(json.name.endsWith('.json'))
  const backup = JSON.parse(Buffer.from(json.body, 'latin1').toString('utf8'))
  const saved = backup.items
    .flatMap((item) => item.marks)
    .find((mark) => mark.note.startsWith('第二条，连续记录。'))
  assert(saved.note.includes('- [x] 读下一章'))
  assert.equal(saved.folder, '平板笔记')
  assert.equal(saved.links.length, 1)
  assert(saved.photos[0].startsWith('data:image/'))
  assert.equal(
    backup.items.flatMap((item) => item.marks).find((mark) => mark.note.startsWith('带键盘读书')).ink.length,
    1,
  )
  await receive('back')
  await el('dialog').waitFor({ state: 'detached' })
  for (const [name, part, xml, text] of [
    [
      '阅读.docx',
      'word/document.xml',
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>离线文档正文</w:t></w:r></w:p></w:body></w:document>',
      '离线文档正文',
    ],
    [
      '课件.pptx',
      'ppt/slides/slide1.xml',
      '<p:sld xmlns:p="urn:s" xmlns:a="urn:a"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>离线课件内容</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
      '离线课件内容',
    ],
  ]) {
    const files = { [part]: strToU8(xml) }
    if (name.endsWith('.pptx')) {
      files['ppt/presentation.xml'] = strToU8(
        '<p:presentation xmlns:p="urn:s" xmlns:r="urn:rel"><p:sldIdLst><p:sldId id="300" r:id="a"/></p:sldIdLst></p:presentation>',
      )
      files['ppt/_rels/presentation.xml.rels'] = strToU8(
        '<Relationships><Relationship Id="a" Target="slides/slide1.xml"/></Relationships>',
      )
    }
    const buffer = Buffer.from(zipSync(files))
    await el('input[type=file]').first().setInputFiles({ name, mimeType: 'application/octet-stream', buffer })
    await el('article').filter({ hasText: text }).waitFor()
    await icon('返回书架').click()
  }
  for (const file of ['.verify/legacy/word97-test.doc', '.verify/legacy/powerpoint97-test.ppt']) {
    if (!existsSync(file)) continue
    await el('input[type=file]').first().setInputFiles(file)
    await el('article').waitFor()
    assert((await el('article').innerText()).trim())
    await icon('返回书架').click()
    console.log('Opened', file)
  }
  const doc = await browser.newPage()
  await doc.setContent('<h1>Harmony on device</h1>')
  const pdf = await doc.pdf()
  await doc.close()
  await el('input[type=file]')
    .first()
    .setInputFiles({ name: '平板.pdf', mimeType: 'application/pdf', buffer: pdf })
  await el('.moyu-pdf-text span').first().waitFor()
  // Verify the exact resources in the HAP against the native bridge's file types.
  await btn('更多阅读工具').click()
  await btn('对照阅读').click()
  await el('.ref-list button').filter({ hasText: '离线阅读' }).click()
  await el('.ref-body article').filter({ hasText: '离线文件测试' }).waitFor()
  await icon('关闭对照').click()
  await page.keyboard.press('j')
  await el('.study-pad textarea').fill('分栏读书笔记')
  await key('Enter')
  await el('.pad-entry').filter({ hasText: '分栏读书笔记' }).waitFor()
  await icon('关闭随读笔记').click()
  await btn('更多阅读工具').click()
  await btn('导出正文').click()
  await btn('导出为 Markdown').click()
  await page.waitForFunction(() =>
    window.capture.files.some((f) => f.name.endsWith('.md') && f.body.includes('Harmony on device')),
  )
  await receive('back')
  await icon('PDF 批注').click()
  const sheet = el('.moyu-pdf-sheet canvas.page-ink')
  await el('.page-ink[data-writing=true]').waitFor()
  const box = await sheet.boundingBox()
  await page.mouse.move(box.x + 45, box.y + 68)
  await page.mouse.down()
  await page.mouse.move(box.x + 170, box.y + 68, { steps: 10 })
  await page.mouse.up()
  await icon('笔色与导出').click()
  assert.equal(await btn('导出带批注的 PDF').count(), 0)
  await btn('导出当前页 PNG').click()
  await page.waitForFunction(() =>
    window.capture.files.some((f) => f.name.endsWith('.png') && f.body.slice(1, 4) === 'PNG'),
  )
  if (await el('dialog[open]').count()) await receive('back')
  await icon('完成批注').click()
  await icon('返回书架').click()
  await icon('菜单').click()
  await el('.library-tools button').filter({ hasText: '导入和备份笔记' }).click()
  await page.getByText('迁移书库', { exact: true }).click()
  await el('.transfer-item').filter({ hasText: /pdf/i }).first().click()
  await el('.transfer-footer button').click()
  await page.waitForFunction(() => window.capture.files.some((f) => f.name.startsWith('latice-书库-')))
  const packed = await page.evaluate(
    () => window.capture.files.find((f) => f.name.startsWith('latice-书库-')).body,
  )
  const content = Buffer.from(packed, 'latin1').toString('utf8')
  assert.ok(content.includes('分栏读书笔记'))
  assert.ok(JSON.parse(content).items.some((item) => item.book.marks?.some((m) => m.pdfInk && m.ink.length)))
  console.log('HAP offline reference, keyboard pad, Markdown, page ink, PNG and library archive passed')
  assert([...resources].some((r) => r.includes('pdf.worker')))
  assert.deepEqual(errors, [])
  console.log(
    'Offline package: no server, ' +
      resources.size +
      ' asset paths, keyboard, native pen bridge, book notes, save/reopen, JSON, Markdown, PNG, TXT, EPUB, DOCX, PPTX and PDF passed.',
  )
} catch (e) {
  console.error(e)
  console.log('Resource errors', errors)
  await shot('failed')
  process.exitCode = 1
} finally {
  await browser.close()
}
