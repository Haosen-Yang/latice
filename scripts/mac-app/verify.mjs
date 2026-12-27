import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { unzipSync } from 'fflate'
import { webkit } from 'playwright'
process.chdir(fileURLToPath(new URL('../../', import.meta.url)))
const prefix = 'latice.app/Contents/'
const packed = unzipSync(readFileSync(process.argv[2] || 'latice-macOS-安装版.zip'))
const launcher = Buffer.from(packed[prefix + 'MacOS/latice'])
assert.equal(launcher.readUInt32BE(0), 0xcafebabe)
assert.equal(launcher.readUInt32BE(4), 2)
for (const [n, cpu] of [0x1000007, 0x100000c].entries()) {
  const base = 8 + n * 20
  const offset = launcher.readUInt32BE(base + 8)
  const length = launcher.readUInt32BE(base + 12)
  assert.equal(launcher.readUInt32BE(base), cpu)
  assert.equal(offset % 16384, 0)
  assert.equal(launcher.readUInt32LE(offset), 0xfeedfacf)
  assert.equal(launcher.readUInt32LE(offset + 4), cpu)
  assert(offset + length <= launcher.length)
}
const scratch = resolve('.verify/mac-app')
mkdirSync(scratch, { recursive: true })
const dir = mkdtempSync(scratch + '/smoke-')
const folder = prefix + 'Resources/reader/'
for (const [path, data] of Object.entries(packed)) {
  if (!path.startsWith(folder)) continue
  const rel = path.slice(folder.length)
  assert(!rel.includes('..') && !/^[\\/]|:/.test(rel))
  const target = resolve(dir, rel)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, data)
}
const { host } = await import(pathToFileURL(dir + '/server/start.mjs'))
const dataDir = dir + '/test-data'
const server = await host({ port: 0, dataDir })
let browser
try {
  const { port, address } = server.address()
  assert.equal(address, '127.0.0.1')
  const url = 'http://127.0.0.1:' + port + '/'
  assert.equal(await host({ port, dataDir }), null)
  assert.deepEqual(await (await fetch(url + 'api/network')).json(), { localOnly: true, urls: [] })
  const other = createServer((req, res) => {
    const payload =
      req.url === '/index.html'
        ? readFileSync(dir + '/dist/index.html')
        : req.url === '/api/network'
          ? Buffer.from('{"localOnly":true}')
          : Buffer.from('older edition')
    res.writeHead(200, { 'content-length': payload.length })
    res.end(payload)
  }).listen(0, '127.0.0.1')
  await once(other, 'listening')
  try {
    await assert.rejects(host({ port: other.address().port, dataDir }), { code: 'EADDRINUSE' })
  } finally {
    other.close()
    other.closeAllConnections()
  }
  browser = await webkit.launch()
  const page = await browser.newPage({ viewport: { width: 1170, height: 770 } })
  page.setDefaultTimeout(12500)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(url)
  await page.locator('.book-body').first().waitFor()
  await page.keyboard.press('n')
  await page.locator('.quick-note textarea').fill('应用包离线笔记')
  await page.locator('.note-save').click()
  await page.locator('dialog').waitFor({ state: 'detached' })
  await page.goto(url + '?quick=marks')
  await page.locator('.mk-content').filter({ hasText: '应用包离线笔记' }).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Verified fat Mach-O, host, local-only reuse, port collision and WebKit note in extracted package',
    dir,
  )
} finally {
  server.close()
  server.closeAllConnections()
  if (browser) await browser.close()
}
