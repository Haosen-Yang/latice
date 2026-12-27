import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, dirname, resolve } from 'node:path'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const base = resolve('.verify/install-kit')
const folder = mkdtempSync(join(base, '验收 '))
const vars = { ...process.env, READER_DATA_DIR: join(folder, 'data') }
const exe = 'latice.exe'
const hashes = JSON.parse(readFileSync(join(base, 'output/manifest.json'), 'utf8'))
const mode = process.argv[2] || 'portable'
function check(root) {
  for (const [path, digest] of Object.entries(hashes)) {
    const data = readFileSync(join(root, path))
    assert.equal(createHash('sha256').update(data).digest('hex'), digest, path)
  }
  console.log(
    'All ' + Object.keys(hashes).length + ' package files are byte-identical, including the runtime',
  )
  execFileSync(join(root, exe), ['--verify'], { env: vars, cwd: folder, timeout: 35000, windowsHide: true })
  console.log('Native launcher started the embedded server and closed it after successful local-only checks')
}
let root
if (mode === 'msi') {
  // Administrative extraction only. No setup, shortcuts or registration for the current user.
  const msi = resolve('latice-Windows-x64.msi')
  const dest = join(folder, 'MSI')
  const log = join(folder, 'image.log')
  console.log('MSI administrative image log', log)
  execFileSync(
    join(process.env.WINDIR, 'System32', 'msiexec.exe'),
    ['/a', '"' + msi + '"', '/qn', '/norestart', '/L*v', '"' + log + '"', 'TARGETDIR="' + dest + '"'],
    { timeout: 90000, windowsHide: true, windowsVerbatimArguments: true },
  )
  const path = readdirSync(dest, { recursive: true }).find((p) => p.endsWith(exe))
  assert(path, 'No executable in administrative image')
  root = dirname(join(dest, path))
} else {
  const files = unzipSync(readFileSync('latice-Windows-x64-免安装.zip'))
  for (const [path, data] of Object.entries(files)) {
    assert(path.startsWith('latice/') && !path.includes('..') && !/[\\:]/.test(path))
    const target = join(folder, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, data)
  }
  root = join(folder, 'latice')
}
check(root)
const child = spawn(join(root, 'runtime/node.exe'), ['server/desktop.mjs', '--verify'], {
  cwd: root,
  windowsHide: true,
  env: vars,
  stdio: ['pipe', 'pipe', 'inherit'],
})
const end = once(child, 'exit')
const [chunk] = await once(child.stdout, 'data')
const match = /READY (\d+)/.exec(chunk.toString())
assert(match)
const origin = 'http://127.0.0.1:' + match[1]
let browser
try {
  assert.deepEqual(await (await fetch(origin + '/api/network')).json(), { localOnly: true, urls: [] })
  browser = await chromium.launch({ channel: 'msedge' })
  const page = await browser.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(origin + '/?quick=note')
  await page.locator('.quick-note textarea').fill('中文路径安装验收\n- [ ] 恢复清单')
  await page.keyboard.press('Control+Enter')
  await page.locator('.quick-note').waitFor({ state: 'detached' })
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller)
  await page.context().setOffline(true)
  await page.goto(origin + '/index.html?quick=marks')
  await page.getByText('中文路径安装验收', { exact: true }).waitFor()
  const task = page.getByRole('checkbox', { name: '恢复清单' })
  await task.click()
  await page.locator('.nb-meta').filter({ hasText: '1/1' }).waitFor()
  await page.reload()
  assert.equal(await task.getAttribute('aria-checked'), 'true')
  assert.deepEqual(errors, [])
  console.log(
    mode,
    'passed in Edge from extracted package: quick note, offline reload, task, save and reopen',
  )
} finally {
  await browser?.close()
  child.stdin.end()
  await end
}
assert.equal(child.exitCode, 0)
