import { strict as assert } from 'node:assert'
import { readFileSync as read, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { zipSync, unzipSync } from 'fflate'
import { chromium } from 'playwright'
import { notices } from './notices.mjs'
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const cache = resolve('.verify/mac-app')
mkdirSync(cache, { recursive: true })
const go = existsSync(cache + '/go/bin/go.exe') ? cache + '/go/bin/go.exe' : 'go'
const env = {
  ...process.env,
  GOOS: 'darwin',
  CGO_ENABLED: '0',
  GOENV: 'off',
  GOTOOLCHAIN: 'local',
  GOCACHE: cache + '/buildcache',
}
const version = '24.18.0'
const sha = {
  arm64: 'e1a97e14c99c803e96c7339403282ea05a499c32f8d83defe9ef5ec66f979ed1',
  x64: 'dfd0dbd3e721503434df7b7205e719f61b3a3a31b2bcf9729b8b91fea240f080',
}
const app = 'latice.app/Contents/'
const resource = app + 'Resources/'
const reader = resource + 'reader/'
const files = {}
function add(key, data, exe = false) {
  files[key] = [Buffer.from(data), { os: 3, attrs: (exe ? 0o100755 : 0o100644) << 16 }]
}
function inspect(binary, arch) {
  assert.equal(binary.readUInt32LE(0), 0xfeedfacf)
  assert.equal(binary.readUInt32LE(4), arch === 'arm64' ? 0x100000c : 0x1000007)
  assert.equal(binary.readUInt32LE(12), 2)
  let minimum, signature
  for (let i = 32; i < binary.readUInt32LE(20) + 32; i += binary.readUInt32LE(i + 4)) {
    const cmd = binary.readUInt32LE(i)
    if (cmd === 0x32) minimum = binary.readUInt32LE(i + 12)
    if (cmd === 0x1d) signature = binary.readUInt32LE(i + 12)
  }
  assert(minimum > 0 && minimum <= 0x0d0500)
  if (arch === 'arm64') assert(signature > 0)
}
function be(x) {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(x)
  return b
}
const slices = []
for (const arch of ['x64', 'arm64']) {
  const goarch = arch === 'x64' ? 'amd64' : arch
  const out = cache + '/latice-' + goarch
  execFileSync(
    go,
    ['build', '-p', '4', '-trimpath', '-ldflags=-s -w', '-o', out, 'scripts/mac-app/main.go'],
    { env: { ...env, GOARCH: goarch } },
  )
  const thin = read(out)
  inspect(thin, arch)
  slices.push(thin)
  const dir = 'node-v' + version + '-darwin-' + arch
  const src = cache + '/' + dir + '.tar.gz'
  if (!existsSync(src))
    execFileSync('curl', [
      '-fsSL',
      '--max-time',
      '210',
      'https://nodejs.org/dist/v' + version + '/' + dir + '.tar.gz',
      '-o',
      src,
    ])
  assert.equal(createHash('sha256').update(read(src)).digest('hex'), sha[arch])
  execFileSync('tar', ['-xzf', src, '-C', cache, dir + '/bin/node', dir + '/LICENSE'])
  const runtime = read(cache + '/' + dir + '/bin/node')
  inspect(runtime, arch)
  add(app + 'Helpers/' + arch + '/node', runtime, true)
  add(resource + 'Node-LICENSE.txt', read(cache + '/' + dir + '/LICENSE'))
}
const license = execFileSync(go, ['env', 'GOROOT'], { encoding: 'utf8', env }).trim() + '/LICENSE'
add(resource + 'Go-LICENSE.txt', read(license))
const alignment = 1 << 14
let cursor = alignment
const parts = [be(0xcafebabe), be(slices.length)]
for (const binary of slices) {
  parts.push(be(binary.readUInt32LE(4)), be(binary.readUInt32LE(8)), be(cursor), be(binary.length), be(14))
  cursor = Math.ceil((cursor + binary.length) / alignment) * alignment
}
const fat = Buffer.alloc(cursor)
Buffer.concat(parts).copy(fat)
slices.forEach((b, i) => b.copy(fat, fat.readUInt32BE(16 + 20 * i)))
add(app + 'MacOS/latice', fat, true)
const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>latice</string>
<key>CFBundleDisplayName</key><string>latice</string>
<key>CFBundleIdentifier</key><string>local.latice.reader</string>
<key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
<key>CFBundleExecutable</key><string>latice</string>
<key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
<key>CFBundleIconFile</key><string>latice.icns</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.1.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>13.5</string>
<key>LSUIElement</key><true/>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>`
add(app + 'Info.plist', plist)
const chunks = []
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
try {
  const page = await browser.newPage()
  const svg = read('public/latice.svg', 'utf8')
  for (const [tag, size] of Object.entries({
    icp4: 16,
    icp5: 32,
    icp6: 64,
    ic07: 128,
    ic08: 256,
    ic09: 512,
    ic10: 1024,
  })) {
    await page.setViewportSize({ width: size, height: size })
    await page.setContent(
      '<style>body{margin:0;display:grid;height:100%;place-items:center}body>svg{width:84%;filter:drop-shadow(0 2vh 2.5vh #0002)}</style>' +
        svg,
    )
    const image = await page.screenshot({ omitBackground: true })
    assert.equal(image.readUInt32BE(16), size)
    chunks.push(Buffer.from(tag), be(image.length + 8), image)
  }
} finally {
  await browser.close()
}
const icons = Buffer.concat(chunks)
add(resource + 'latice.icns', Buffer.concat([Buffer.from('icns'), be(8 + icons.length), icons]))
for (const file of readdirSync('dist', { recursive: true, withFileTypes: true })) {
  if (file.isDirectory()) continue
  assert(file.isFile())
  const path = file.parentPath.replaceAll('\\', '/') + '/' + file.name
  add(reader + path, read(path))
}
assert(files[reader + 'dist/index.html'])
assert(Object.keys(files).some((path) => path.startsWith(reader + 'dist/reader-pdf-')))
for (const file of ['server/index.mjs', 'server/progress.mjs']) add(reader + file, read(file))
add(reader + 'server/start.mjs', read('scripts/mac-app/start.mjs'))
add(resource + 'THIRD_PARTY_NOTICES.txt', notices())
add('局域网启动.command', read('scripts/mac-app/lan.command', 'utf8').replaceAll('\r\n', '\n'), true)
add('先读我.txt', read('scripts/mac-app/使用说明.txt'))
const name = 'latice-macOS-安装版.zip'
writeFileSync(name, zipSync(files, { level: 5 }))
const verified = unzipSync(read(name), {
  filter(entry) {
    assert(files[entry.name])
    assert.equal(entry.attrs >>> 16, files[entry.name][1].attrs >>> 16)
    return true
  },
})
assert.equal(Object.keys(verified).length, Object.keys(files).length)
for (const [path, [data]] of Object.entries(files)) assert(data.equals(verified[path]), path)
console.log(
  name,
  Object.keys(files).length,
  'files verified including mode, launchers and both official runtimes',
)
