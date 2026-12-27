// node tests/dav-android.mjs [directory]  or  node tests/dav-android.mjs --apk [package.apk]
// Two isolated browser profiles. Their only shared state is this in-memory WebDAV server.
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { unzipSync } from 'fflate'
import { chromium, devices } from 'playwright'

const [target, file] = process.argv.slice(2)
const apk = target === '--apk' ? file || 'latice-Android.apk' : target?.endsWith('.apk') ? target : undefined
const base = resolve(apk || !target ? '.verify/android-build/assets/www' : target)
const assets =
  apk &&
  unzipSync(await readFile(apk), {
    filter: (e) => e.name.startsWith('assets/www/') || e.name === 'classes.dex',
  })
if (assets)
  for (const symbol of ['LaticeDav', 'takePairingLink', 'latice-pair'])
    assert(Buffer.from(assets['classes.dex']).includes(symbol), symbol)
const origin = 'https://appassets.androidplatform.net'
const java = await readFile('android/src/app/latice/reader/MainActivity.java', 'utf8')
const csp = java
  .match(/headers\.put\("Content-Security-Policy",\s*([\s\S]+?)\);/)[1]
  .split(/\s*\+\s*/)
  .map((s) => JSON.parse(s))
  .join('')
const mime = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json',
}
const account = 'offline-reader@example.test',
  password = 'offline-fake-secret'
const title = '双设备进度验证'
const book = Buffer.from(
  Array.from(
    { length: 96 },
    (_, i) => '第' + (i + 1) + '段 春水初生，柳丝渐长。午后雨停了，一只小船从桥下划过。',
  ).join('\n') + (process.env.LATICE_TEST_LIBRARY === '1' ? ' '.repeat(550000) : ''),
)
const errors = []
const requests = []
const rival = 'classic-998877'
const backups = new Map()
let retryLibrary = true
let pauseBackup = false,
  conflictIndex = true,
  backupUpdates = 0
let remote,
  revision = 0,
  offline = false,
  conflict = false,
  conflicts = 0
function mock(q, secrets) {
  const { id, space, url, user, action } = q
  const slot = JSON.stringify({ url, user, space })
  const etag = '"r' + revision + '"'
  requests.push(action)
  if (action === 'forget') {
    assert(secrets.delete(slot))
    return { id, status: 204 }
  }
  if (offline) return { id, status: 0, error: '模拟网络中断' }
  if (user !== account || (q.password ?? secrets.get(slot)) !== password) return { id, status: 401 }
  assert.equal(new URL(url).protocol, 'https:')
  assert.match(space, /^[0-9a-f]{32}$/)
  if (q.backup) {
    assert.equal(q.password, undefined)
    assert.match(q.backup, /^(index|library|[0-9a-f]{64})$/)
    const stored = backups.get(q.backup)
    if (action === 'get') return stored ? { id, status: 200, ...stored } : { id, status: 404 }
    assert.equal(action, 'put')
    assert(Buffer.byteLength(q.body) < 2 * 1024 * 1024)
    if (q.backup === 'library' && retryLibrary) {
      retryLibrary = false
      return { id, status: 412 }
    }
    if (q.backup === 'index' && conflictIndex) {
      conflictIndex = false
      return { id, status: 412 }
    }
    if (pauseBackup && backups.size > 0) return { id, status: 503 }
    if (q.etag !== (stored?.etag || '*')) return { id, status: 412 }
    backups.set(q.backup, { etag: '"backup' + ++backupUpdates + '"', body: q.body })
    return { id, status: 204 }
  }
  if (action === 'get') {
    if (q.password) secrets.set(slot, q.password)
    return remote ? { id, status: 200, etag, body: JSON.stringify(remote) } : { id, status: 404 }
  }
  assert.equal(action, 'put')
  assert.equal(q.password, undefined)
  if (conflict) {
    conflict = false
    conflicts++
    remote.entries[rival] = { progress: { chapter: 0, ratio: 0.42, percent: 0.42 }, updatedAt: Date.now() }
    revision++
    return { id, status: 412 }
  }
  if (q.etag !== (remote ? etag : '*')) return { id, status: 412 }
  const next = JSON.parse(q.body)
  assert.equal(next.space, space)
  assert.equal(next.version, 'latice-progress/1')
  assert(!q.body.includes(title) && !q.body.includes(password) && !q.body.includes(account))
  remote = next
  revision++
  return { id, status: 204 }
}
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
async function device(invite = '') {
  const ctx = await browser.newContext({
    ...devices['Pixel 7'],
    locale: 'zh-CN',
    viewport: { width: 360, height: 800 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  const secrets = new Map()
  await ctx.route('**/*', async (route) => {
    const uri = new URL(route.request().url())
    if (['data:', 'blob:'].includes(uri.protocol)) return route.continue()
    const name = decodeURIComponent(uri.pathname).replace(/^\/+/, '')
    const path = resolve(base, name)
    if (uri.origin !== origin || !path.startsWith(base + sep) || name.startsWith('api/')) {
      errors.push('Unexpected network request ' + uri.origin)
      return route.abort()
    }
    const headers = name.endsWith('.html') ? { 'Content-Security-Policy': csp } : {}
    try {
      const body = assets ? Buffer.from(assets['assets/www/' + name]) : await readFile(path)
      await route.fulfill({ headers, body, contentType: mime[extname(name)] || 'application/octet-stream' })
    } catch {
      errors.push('Missing ' + name)
      await route.fulfill({ status: 404 })
    }
  })
  await ctx.exposeFunction('mockDav', async (raw) => {
    const q = JSON.parse(raw)
    try {
      return mock(q, secrets)
    } catch (e) {
      errors.push(e.message)
      return { id: q.id, status: 500 }
    }
  })
  const page = await ctx.newPage()
  if (process.env.LATICE_TEST_BACKUP === '1')
    await page.addInitScript(() => {
      const schedule = window.setTimeout.bind(window)
      window.setTimeout = (run, ms, ...rest) => {
        if (ms === 90000 && typeof run === 'function') window.checkBackup = run
        return schedule(run, ms, ...rest)
      }
    })
  page.setDefaultTimeout(9500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.addInitScript((link) => {
    window.LaticeReading = {
      apply() {},
      takePairingLink() {
        const received = link
        link = ''
        return received
      },
    }
    window.LaticeDav = {
      request(raw) {
        window.mockDav(raw).then((response) => window.laticeDavReply(response))
      },
    }
  }, invite)
  await page.goto(origin + '/index.html')
  const el = (s) => page.locator(s)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const back = async () => assert(await page.evaluate(() => window.laticeSystemBack()))
  const position = async (id) =>
    page.evaluate((id) => JSON.parse(localStorage.getItem('moyu-positions') || '{}')[id], id)
  const flow = el('.read-area .flow').first()
  const at = async (expected) =>
    page.waitForFunction((n) => {
      const f = document.querySelector('.read-area .flow')
      return f && Math.round(f.scrollLeft / (f.clientWidth + 32)) === n
    }, expected)
  async function open() {
    await el('.book-grid').waitFor()
    await el('input[type=file]')
      .last()
      .setInputFiles({ name: title + '.txt', mimeType: 'text/plain', buffer: book })
    await flow.locator('article').waitFor()
    await page.evaluate(() => document.fonts.ready)
  }
  async function turn(index) {
    const r = await el('.read-area').boundingBox()
    await page.touchscreen.tap(r.x + 0.87 * r.width, r.y + 0.45 * r.height)
    await at(index)
  }
  async function menu() {
    await el('.book-grid').waitFor()
    await el('.tabs').getByRole('button', { name: '我的', exact: true }).tap()
    await el('.personal-page').getByText('进度同步', { exact: true }).tap()
    await el('dialog[data-kind="cloud-progress"]').waitFor()
  }
  async function connect() {
    await page.getByPlaceholder('网盘账号').fill(account)
    await page.getByPlaceholder('WebDAV 应用密码').fill(password)
    await button(invite ? '连接并同步' : '生成配对链接').tap()
    await el('.dav-code svg').waitFor()
    const link = await el('.dav-link').inputValue()
    assert(link.startsWith('latice://sync#v1.'))
    assert(!link.includes(password) && !decodeURIComponent(link).includes(account))
    assert(!(await page.evaluate((p) => JSON.stringify(localStorage).includes(p), password)))
    return link
  }
  return { ctx, page, secrets, el, at, open, turn, menu, connect, button, position, back }
}
async function liveLibrary(a, link, id) {
  assert.equal(backups.size, 0)
  const edit = (d, note, onlyRead = false) =>
    d.page.evaluate(
      async ({ id, note, onlyRead }) => {
        const db = await new Promise((resolve) => {
          const q = indexedDB.open('moyu-library')
          q.onsuccess = () => resolve(q.result)
        })
        const tx = db.transaction('books', 'readwrite')
        const store = tx.objectStore('books')
        const b = await new Promise((resolve) => {
          const q = store.get(id)
          q.onsuccess = () => resolve(q.result)
        })
        if (!onlyRead) {
          const img = document.createElement('canvas').toDataURL('image/png')
          const mark = {
            id: 1001,
            at: { chapter: 0, ratio: 0.1, percent: 0.1 },
            quote: '桥下',
            label: '第一章',
            note,
            photos: [img],
            photoLines: [0],
            ink: [
              {
                color: '#323235',
                width: 2,
                points: [
                  [20, 20, 1],
                  [27, 41, 0.75],
                ],
                marker: false,
                brush: 'pencil',
              },
            ],
          }
          b.marks = note !== null ? [mark] : []
          store.put(b)
        }
        await new Promise((resolve) => (tx.oncomplete = resolve))
        db.close()
        return (
          b?.marks?.map((m) => ({ id: m.id, note: m.note, lines: m.photoLines, brush: m.ink[0].brush })) ??
          null
        )
      },
      { id, note, onlyRead },
    )
  const read = (d) => edit(d, null, true)
  const auto = (d) => d.el('.dav-row').filter({ hasText: '自动同步内容' }).tap()
  const choose = (d, name) => d.el('.auto-library [aria-label="' + name + '"]').tap()
  const status = (d, text) => d.el('.auto-library .vault-status').filter({ hasText: text }).waitFor()
  const sync = async (d, button = '同步所选内容') => {
    const before = await d.page.evaluate(() => localStorage.getItem('latice-auto-library-last'))
    await d.button(button).tap()
    try {
      await d.page.waitForFunction(
        (before) => localStorage.getItem('latice-auto-library-last') !== before,
        before,
      )
    } catch (e) {
      console.log(await d.el('.auto-library').innerText(), errors)
      throw e
    }
  }
  await a.page.evaluate(() => {
    localStorage.setItem(
      'moyu-pref',
      JSON.stringify({ size: 24, publisherColors: false, apiKey: 'private-not-for-sync', brightness: 86 }),
    )
  })
  await edit(a, '第一版摘录')
  await auto(a)
  await a.button('开启自动同步').waitFor()
  assert(await a.button('开启自动同步').isDisabled())
  await a.page.setViewportSize({ width: 320, height: 680 })
  await a.page.screenshot({ path: '.verify/cloud-auto-043.png', scale: 'css' })
  assert(await a.el('.auto-library').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  for (const key of ['导入的图书', '笔记与书签', '阅读设置']) await choose(a, key)
  assert.equal(backups.size, 0)
  await sync(a, '开启自动同步')
  assert(backups.get('library'))
  const unpack = (ref) =>
    Buffer.concat(ref.parts.map((h) => Buffer.from(JSON.parse(backups.get(h).body).data, 'base64'))).toString(
      'utf8',
    )
  const head = () => JSON.parse(backups.get('library').body).versions[0]
  const catalog = JSON.parse(unpack(head().catalog))
  assert.equal(retryLibrary, false)
  assert(catalog.books[id].source.parts.length >= 2)
  assert.equal(unpack(catalog.books[id].source), book.toString('utf8'))
  const payload = JSON.parse(unpack(catalog.prefs.global))
  assert.equal(payload.size, 24)
  assert.equal(payload.publisherColors, false)
  assert.equal(payload.brightness, undefined)
  for (const [key, record] of backups) {
    const decoded =
      key === 'library' ? record.body : Buffer.from(JSON.parse(record.body).data, 'base64').toString('utf8')
    for (const secret of [account, password, 'private-not-for-sync']) assert(!decoded.includes(secret))
  }
  const c = await device(link)
  await c.connect()
  await auto(c)
  assert.equal(await read(c), null)
  await choose(c, '笔记与书签')
  await sync(c, '开启自动同步')
  assert.equal(await read(c), null, 'notes permission alone must not import a book')
  await choose(c, '导入的图书')
  await choose(c, '阅读设置')
  const photo = catalog.notes[id + '#1001'].parts[0]
  const original = backups.get(photo)
  backups.set(photo, { ...original, body: '{"data":"YQ=="}' })
  await c.button('保存并同步').tap()
  await status(c, '校验失败')
  assert.equal(await read(c), null, 'a failed chunk must not commit partial changes')
  backups.set(photo, original)
  await sync(c)
  const notes = await read(c)
  assert.equal(notes.length, 1)
  assert.equal(notes[0].note, '第一版摘录')
  assert.equal(notes[0].brush, 'pencil')
  assert.deepEqual(notes[0].lines, [0])
  assert.equal(await c.page.evaluate(() => JSON.parse(localStorage.getItem('moyu-pref')).size), 24)
  const automatic = async (d, trigger) => {
    const before = await d.page.evaluate(() => localStorage.getItem('latice-auto-library-last'))
    await d.page.evaluate((trigger) => window.dispatchEvent(new Event(trigger)), trigger)
    await d.page.waitForFunction(
      (before) => localStorage.getItem('latice-auto-library-last') !== before,
      before,
      { timeout: 18000 },
    )
  }
  await edit(a, '自动保存的修改')
  await automatic(a, 'latice-library-saved')
  await automatic(c, 'online')
  assert.equal((await read(c))[0].note, '自动保存的修改')
  await edit(a, '电脑的修改')
  await edit(c, '平板的修改')
  offline = true
  await c.button('同步所选内容').tap()
  await status(c, '模拟网络中断')
  offline = false
  await sync(a)
  await sync(c)
  await sync(a)
  const edited = await read(a)
  assert.deepEqual(edited.map((m) => m.note).sort(), ['电脑的修改', '平板的修改'].sort())
  assert.deepEqual(edited, await read(c))
  const count = backupUpdates
  await sync(c)
  assert.equal(backupUpdates, count, 'sync must not duplicate unchanged objects')
  await edit(c, null)
  await sync(c)
  assert.deepEqual(await read(c), [])
  await c.el('.auto-library .dav-row').filter({ hasText: '同步历史' }).tap()
  await c.el('.auto-library .dav-row').first().tap()
  await c.button('确认恢复').tap()
  await status(c, '更新 2 条笔记')
  assert.deepEqual(await read(c), edited)
  await c.el('.auto-library .dav-row').filter({ hasText: '关闭内容同步' }).tap()
  await c.button('仅同步进度').tap()
  assert.equal(await c.page.evaluate(() => localStorage.getItem('latice-auto-library')), null)
  await c.ctx.close()
  console.log(
    'Scoped automatic library transfer, note conflict copies, ink, settings, offline retry, integrity checks, no duplicate uploads and restore passed',
  )
}
async function backupFlow(a, link, id) {
  assert.equal(backups.size, 0, 'Pairing must not opt in')
  const vault = (dev) => dev.el('.dav-row').filter({ hasText: '网盘备份' }).tap()
  const status = (dev, text) => dev.el('.vault-status').filter({ hasText: text }).waitFor()
  const read = (dev, key) =>
    dev.page.evaluate(async (key) => {
      const db = await new Promise((resolve) => {
        const open = indexedDB.open('moyu-library')
        open.onsuccess = () => resolve(open.result)
      })
      const item = await new Promise((resolve) => {
        const q = db.transaction('books').objectStore('books').get(key)
        q.onsuccess = () => resolve(q.result)
      })
      db.close()
      return item ? { title: item.title, mark: item.marks?.[0], count: item.marks?.length } : null
    }, key)
  await a.page.evaluate(async () => {
    localStorage.setItem(
      'moyu-pref',
      JSON.stringify({ size: 26, apiKey: 'test-secret-must-not-travel', customFont: 'private-font' }),
    )
    const db = await new Promise((resolve) => {
      const q = indexedDB.open('moyu-library')
      q.onsuccess = () => resolve(q.result)
    })
    const tx = db.transaction('books', 'readwrite')
    tx.objectStore('books').put({
      id: 'notebook',
      title: '随手记',
      format: '笔记',
      added: 0,
      marks: [
        {
          id: 103,
          modifiedAt: 105,
          at: { chapter: 0, ratio: 0, percent: 0 },
          label: '随手记',
          quote: '',
          note: '春'.repeat(183000),
          sheets: [
            {
              paper: 1,
              tint: 0,
              portrait: true,
              photo: {
                src: document.createElement('canvas').toDataURL('image/png'),
                x: 50,
                y: 85,
                w: 500,
                h: 250,
              },
            },
          ],
          ink: [
            {
              color: '#303132',
              marker: false,
              width: 2,
              points: [
                [0, 0, 1],
                [5, 5, 1],
              ],
              brush: 'ball',
              layer: '重点',
              locked: true,
            },
          ],
        },
      ],
    })
    await new Promise((resolve) => (tx.oncomplete = resolve))
    db.close()
  })
  await vault(a)
  await a.button('立即备份').waitFor()
  await a.page.setViewportSize({ width: 320, height: 680 })
  await a.page.screenshot({ path: '.verify/sync27-vault.png', scale: 'css' })
  assert(await a.el('.vault').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  await a.page.setViewportSize({ width: 360, height: 800 })
  assert.equal(backups.size, 0)
  await a.button('导入的图书').tap()
  await a.el('.vault [aria-label="阅读设置"]').tap()
  pauseBackup = true
  await a.button('立即备份').tap()
  await status(a, '503')
  assert.equal(backups.size, 1)
  assert(!backups.has('index'))
  pauseBackup = false
  await a.button('立即备份').tap()
  await status(a, '已备份')
  assert.equal(conflictIndex, false)
  const head = JSON.parse(backups.get('index').body).versions[0]
  assert(head.assets.notes.parts.length >= 2)
  for (const asset of Object.values(head.assets)) {
    const plain = Buffer.concat(
      asset.parts.map((id) => Buffer.from(JSON.parse(backups.get(id).body).data, 'base64')),
    ).toString('utf8')
    for (const secret of [account, password, 'test-secret-must-not-travel', 'private-font'])
      assert(!plain.includes(secret), secret)
  }
  const old = backupUpdates
  await a.button('立即备份').tap()
  await status(a, '未重复上传')
  assert.equal(backupUpdates, old)
  await a.el('.dav-row').filter({ hasText: '每天自动备份笔记' }).tap()
  assert.equal(await a.page.evaluate(() => localStorage.getItem('latice-auto-notes')), null)
  await a.button('开启自动备份').tap()
  assert(await a.page.evaluate(() => localStorage.getItem('latice-auto-notes')))
  await a.page.evaluate(() => window.checkBackup())
  await a.page.waitForFunction(() => !!localStorage.getItem('latice-auto-notes-checked'))
  const versions = JSON.parse(backups.get('index').body).versions
  assert.equal(versions.length, 2)
  assert.deepEqual(Object.keys(versions[0].assets), ['notes'])
  assert.equal(backupUpdates, old + 1, 'Daily snapshot must reuse existing note chunks')
  await a.el('.dav-row').filter({ hasText: '每天自动备份笔记' }).tap()
  assert.equal(await a.page.evaluate(() => localStorage.getItem('latice-auto-notes')), null)
  const c = await device(link)
  await c.connect()
  await vault(c)
  await c.button('从网盘恢复').tap()
  await c.el('.vault .dav-row').filter({ hasText: '导入的图书' }).tap()
  await c.el('.vault [aria-label="阅读设置"]').tap()
  const sha = head.assets.notes.parts[0]
  const original = backups.get(sha)
  backups.set(sha, { ...original, body: '{"data":"YQ=="}' })
  await c.button('预览恢复内容').tap()
  await status(c, '校验失败')
  assert.equal(await read(c, id), null)
  backups.set(sha, original)
  await c.button('预览恢复内容').tap()
  await c.button('确认导入').waitFor()
  assert.equal(await read(c, id), null, 'Preview changed device before confirmation')
  await c.button('确认导入').tap()
  await status(c, '已添加 1 本图书')
  assert.equal((await read(c, id)).title, title)
  const { mark } = await read(c, 'notebook')
  assert.equal(mark.ink[0].brush, 'ball')
  assert.equal(mark.ink[0].layer, '重点')
  assert.equal(mark.ink[0].locked, true)
  assert.equal(mark.sheets[0].photo.y, 85)
  assert.match(mark.sheets[0].photo.src, /^data:image\/png;base64,/)
  assert.equal(mark.sheets[0].paper, 1)
  assert.equal(mark.modifiedAt, 105)
  assert.equal(mark.note.length, 183000)
  assert.equal(await c.page.evaluate(() => JSON.parse(localStorage.getItem('moyu-pref')).size), 26)
  await c.button('撤销上次阅读设置恢复').tap()
  await status(c, '已撤销')
  await c.button('从网盘恢复').tap()
  await c.el('.vault .dav-row').filter({ hasText: '导入的图书' }).tap()
  await c.button('预览恢复内容').tap()
  await c.button('确认导入').waitFor()
  assert(await c.button('确认导入').isDisabled())
  assert.equal((await read(c, 'notebook')).count, 1)
  await c.page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const q = indexedDB.open('moyu-library')
      q.onsuccess = () => resolve(q.result)
    })
    const tx = db.transaction('books', 'readwrite')
    const books = tx.objectStore('books')
    const item = await new Promise((resolve) => {
      const q = books.get('notebook')
      q.onsuccess = () => resolve(q.result)
    })
    item.marks[0].note = '本机更新的内容'
    books.put(item)
    await new Promise((resolve) => (tx.oncomplete = resolve))
    db.close()
  })
  await c.button('重新选择').tap()
  await c.button('预览恢复内容').tap()
  await c.el('.vault .hint').filter({ hasText: '另存为副本' }).waitFor()
  await c.button('确认导入').tap()
  await status(c, '已添加 0 本图书、1 条笔记')
  assert.equal((await read(c, 'notebook')).count, 2)
  await c.ctx.close()
  console.log(
    'Opt-in, scoped backup, interruption, 412 retry, incremental chunks, tamper rejection, preview, import and settings undo passed',
  )
}
try {
  const a = await device()
  await a.open()
  await a.turn(1)
  await a.turn(2)
  await a.back()
  await a.menu()
  const link = await a.connect()
  assert.equal(revision, 1)
  const [id] = Object.keys(remote.entries)
  assert.match(id, /^[0-9a-f]{64}$/)
  assert(remote.entries[id].progress.ratio > 0)
  if (process.env.LATICE_TEST_BACKUP === '1') await backupFlow(a, link, id)
  if (process.env.LATICE_TEST_LIBRARY === '1') await liveLibrary(a, link, id)
  await a.ctx.close()
  console.log('First device paired, uploaded and closed')
  const count = requests.length
  const b = await device(link)
  await b.el('input[aria-label="粘贴配对链接"]').waitFor()
  assert.equal(await b.el('input[aria-label="粘贴配对链接"]').inputValue(), link)
  assert.equal(await b.page.evaluate(() => window.LaticeReading.takePairingLink()), '')
  assert.equal(requests.length, count, 'Opening an invite must not contact a server')
  assert.equal(await b.connect(), link)
  assert.deepEqual((await b.position(id)).progress, remote.entries[id].progress)
  await b.button('完成').tap()
  await b.open()
  await b.at(2)
  console.log('Second device opened the same file at page 3')
  await b.turn(3)
  conflict = true
  await b.back()
  await b.el('.book-grid').waitFor()
  await b.page.waitForFunction(
    (id) => {
      const state = JSON.parse(localStorage.getItem('moyu-positions') || '{}')
      return !!state[id] && !state[id].dirty && !!state['classic-998877']
    },
    id,
    { timeout: 6500 },
  )
  assert.equal(conflicts, 1)
  assert.equal(revision, 3)
  assert.equal(remote.entries[rival].progress.ratio, 0.42)
  assert.deepEqual((await b.position(id)).progress, remote.entries[id].progress)
  console.log('412 retry preserved both remote and local changes')
  await b.el('.book-grid').waitFor()
  await b
    .el('.book-body[title="' + title + '"]')
    .first()
    .tap()
  await b.at(3)
  offline = true
  await b.turn(4)
  await b.back()
  await b.menu()
  await b.el('.dav-account strong').filter({ hasText: '等待重试' }).waitFor()
  const local = (await b.position(id)).progress
  assert((await b.position(id)).dirty)
  assert.notEqual(local.ratio, remote.entries[id].progress.ratio)
  offline = false
  await b.page.evaluate(() => window.dispatchEvent(new Event('online')))
  await b.el('.dav-account strong').filter({ hasText: '已同步' }).waitFor()
  assert.deepEqual(remote.entries[id].progress, local)
  await b.button('更新应用密码').tap()
  await b.page.getByPlaceholder('WebDAV 应用密码').fill('wrong-password')
  await b.button('验证并更新').tap()
  await b.el('.dav [role="alert"]').filter({ hasText: '无法登录' }).waitFor()
  await b.button('取消').tap()
  await b.button('立即同步').tap()
  await b.el('.dav-account strong').filter({ hasText: '已同步' }).waitFor()
  await b.button('断开本机').tap()
  await b.button('确认断开').tap()
  await b.button('加入空间').waitFor()
  assert.equal(await b.page.evaluate(() => localStorage.getItem('latice-webdav')), null)
  assert.deepEqual((await b.position(id)).progress, local)
  assert.equal(b.secrets.size, 0)
  assert.equal(requests.at(-1), 'forget')
  await b.button('完成').tap()
  const beforeHotLink = requests.length
  await b.page.evaluate((url) => {
    window.LaticeReading.takePairingLink = () => {
      const value = url
      url = ''
      return value
    }
    window.dispatchEvent(new Event('latice-pair'))
  }, link)
  await b.el('input[aria-label="粘贴配对链接"]').waitFor()
  assert.equal(await b.el('input[aria-label="粘贴配对链接"]').inputValue(), link)
  assert.equal(requests.length, beforeHotLink, 'A hot link must not reuse deleted credentials')
  assert.deepEqual(errors, [])
  console.log('Offline retry, disconnect, local progress, secret handling and network isolation passed')
} finally {
  await browser.close()
}
