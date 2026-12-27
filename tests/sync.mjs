import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createReaderServer } from '../server/index.mjs'

const bookId = 'epub-abcdef123'
const progress = { chapter: 3, ratio: 0.1, percent: 0.38 }
const token = () => randomBytes(32).toString('hex')
const auth = (key) => ({ Authorization: 'Bearer ' + key })

async function fixture(t) {
  const dataDir = mkdtempSync(join(tmpdir(), 'reader-sync-'))
  const distDir = join(dataDir, 'dist')
  mkdirSync(distDir)
  writeFileSync(join(distDir, 'index.html'), '<h1>阅读器</h1>')
  writeFileSync(join(distDir, 'worker.mjs'), 'export {}')

  let server, root
  async function start() {
    server = createReaderServer({ dataDir, distDir })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    root = 'http://127.0.0.1:' + server.address().port
  }
  async function stop() {
    await new Promise((resolve) => server.close(resolve))
  }
  await start()
  t.after(async () => {
    if (server.listening) await stop()
    rmSync(dataDir, { recursive: true })
  })
  const send = (path, init) => fetch(root + path, init)
  const get = (key) => send('/api/sync', { headers: auth(key) })
  const put = (key, data) =>
    send('/api/sync', {
      method: 'PUT',
      headers: { ...auth(key), 'Content-Type': 'application/json', Origin: root },
      body: JSON.stringify(data),
    })
  return { send, get, put, dataDir, start, stop }
}

test('两端凭同一个令牌续读，其他空间隔离，重启后仍有进度', async (t) => {
  const { get, put, stop, start, dataDir } = await fixture(t)
  const key = token()
  const queued = await put(key, {
    bookId,
    title: 'private-title',
    progress: { ...progress, text: 'private-text' },
  })
  assert.equal(queued.status, 200)
  const entry = await queued.json()
  assert.deepEqual(entry.progress, progress)
  assert.ok(entry.updatedAt > 0)
  assert.deepEqual(await (await get(key)).json(), { entries: { [bookId]: entry } })
  assert.deepEqual(await (await get(token())).json(), { entries: {} })
  await stop()
  const raw = readFileSync(join(dataDir, 'progress.sqlite'))
  for (const secret of [key, 'private-title', 'private-text']) assert.equal(raw.includes(secret), false)
  await start()
  assert.deepEqual(await (await get(key)).json(), { entries: { [bookId]: entry } })
})

test('并发更新冲突时返回新位置，并支持主动回读', async (t) => {
  const { get, put } = await fixture(t)
  const key = token()
  const both = await Promise.all(
    [1, 2].map((chapter) => put(key, { bookId, progress: { ...progress, chapter }, baseUpdatedAt: 0 })),
  )
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409])
  const entry = await both[0].json()
  assert.deepEqual(await both[1].json(), entry)
  const restart = { chapter: 0, ratio: 0, percent: 0 }
  const saved = await (await put(key, { bookId, progress: restart, baseUpdatedAt: entry.updatedAt })).json()
  assert.ok(saved.updatedAt > entry.updatedAt)
  assert.deepEqual((await (await get(key)).json()).entries[bookId].progress, restart)
})

test('拒绝无效的令牌、位置、异常请求体和跨站更新', async (t) => {
  const { send, get, put } = await fixture(t)
  const key = token()
  assert.equal((await send('/api/sync?token=' + key)).status, 401)
  assert.equal((await get('abc')).status, 401)
  assert.equal(
    (await send('/api/sync', { headers: { ...auth(key), Origin: 'https://example.com' } })).status,
    403,
  )
  assert.equal((await send('/api/sync', { method: 'PUT', headers: auth(key), body: '!' })).status, 400)
  assert.equal((await put(key, { bookId, progress, junk: 'x'.repeat(3000) })).status, 413)
  assert.equal((await put(key, { bookId: '../other', progress })).status, 400)
  for (const bad of [
    { chapter: -1 },
    { chapter: 2.5 },
    { ratio: null },
    { ratio: '0' },
    { percent: 1.01 },
  ]) {
    assert.equal((await put(key, { bookId, progress: { ...progress, ...bad } })).status, 400)
  }
  assert.deepEqual(await (await get(key)).json(), { entries: {} })
})

test('读取网页、PDF worker 和局域网地址，静态文件范围仅限 dist', async (t) => {
  const { send } = await fixture(t)
  assert.equal(await (await send('/')).text(), '<h1>阅读器</h1>')
  const worker = await send('/worker.mjs?v=test')
  assert.match(worker.headers.get('content-type'), /javascript/)
  const { urls } = await (await send('/api/network')).json()
  assert.ok(Array.isArray(urls))
  for (const url of urls)
    assert.match(url, /^http:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)[\d.]+:\d+\/$/)
  assert.equal((await send('/..%2fprogress.sqlite')).status, 404)
  assert.equal((await send('/..%5cprogress.sqlite')).status, 404)
  assert.equal((await send('/api/missing')).status, 404)
})
