import { existsSync, lstatSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { chromium } from 'playwright'
import { notices } from './notices.mjs'
import { archiveFiles } from './archive-files.mjs'
import { zipSync, unzipSync } from 'fflate'

// Prerequisites are isolated in .verify. Compiler archive from WiX v3.14.1.
// https://github.com/wixtoolset/wix3/releases/download/wix3141rtm/wix314-binaries.zip
const base = resolve('.verify/install-kit')
const wix = process.env.WIX_BIN || join(base, 'wix')
const tmp = join(base, 'output')
mkdirSync(tmp, { recursive: true })
const sha = (data) => createHash('sha256').update(data).digest('hex')
const node = process.env.NODE_EXE || process.execPath
// https://nodejs.org/dist/v24.18.0/SHASUMS256.txt
assert.equal(
  sha(readFileSync(node)),
  '9a4eb5f1c29c6a2e93852ead46b999e284a6a5ca8bab4d4e241d587d025a52de',
  'Expected official Node 24.18.0 Windows x64 runtime',
)
const license =
  process.env.NODE_LICENSE ||
  [
    join(dirname(node), 'LICENSE'),
    join(dirname(node), 'LICENSE.txt'),
    '.verify/mac-app/node-v24.18.0-darwin-arm64/LICENSE',
  ].find(existsSync)
assert(license, 'Set NODE_LICENSE to the official Node.js 24.18.0 LICENSE file.')
assert(readFileSync(license, 'utf8').includes('Node.js is licensed'))
const run = (file, args) => execFileSync(file, args, { stdio: 'inherit', windowsHide: true })
const icon = join(tmp, 'latice.ico')
if (!existsSync(icon) || process.env.REBUILD_ICON) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const pieces = []
  try {
    for (const size of [16, 24, 32, 48, 64, 128, 256]) {
      const page = await browser.newPage({ viewport: { width: size, height: size } })
      await page.setContent(
        '<style>body{margin:0}svg{width:100%;height:100%}</style>' +
          readFileSync('public/latice.svg', 'utf8'),
      )
      pieces.push([size, await page.screenshot({ omitBackground: true })])
      await page.close()
    }
  } finally {
    await browser.close()
  }
  const head = Buffer.alloc(6 + 16 * pieces.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(pieces.length, 4)
  let offset = head.length
  pieces.forEach(([side, data], i) => {
    const start = 6 + i * 16
    head[start] = head[start + 1] = side % 256
    head.writeUInt16LE(1, start + 4)
    head.writeUInt16LE(32, start + 6)
    head.writeUInt32LE(data.length, start + 8)
    head.writeUInt32LE(offset, start + 12)
    offset += data.length
  })
  writeFileSync(icon, Buffer.concat([head, ...pieces.map((p) => p[1])]))
}
const exe = join(tmp, 'latice.exe')
run(join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), [
  '/nologo',
  '/codepage:65001',
  '/target:winexe',
  '/platform:x64',
  '/optimize+',
  '/win32icon:' + icon,
  '/out:' + exe,
  resolve('scripts/windows/Latice.cs'),
])
const info = join(tmp, 'THIRD_PARTY_NOTICES.txt')
writeFileSync(info, notices())
const files = {
  'latice.exe': exe,
  'runtime/node.exe': node,
  'runtime/LICENSE.txt': resolve(license),
  'server/index.mjs': resolve('server/index.mjs'),
  'server/progress.mjs': resolve('server/progress.mjs'),
  'server/desktop.mjs': resolve('scripts/windows/desktop.mjs'),
  'THIRD_PARTY_NOTICES.txt': info,
  'README.txt': resolve('scripts/windows/使用说明.txt'),
}
for (const key of archiveFiles(['dist'])) files[key] = resolve(key)
const archive = 'latice-Windows-x64-免安装.zip'
const portable = {}
for (const [key, path] of Object.entries(files)) {
  assert(lstatSync(path).isFile(), path)
  portable['latice/' + key] = readFileSync(path)
}
writeFileSync(archive, zipSync(portable, { level: 5 }))
const check = unzipSync(readFileSync(archive))
for (const key of Object.keys(portable)) assert(Buffer.from(check[key]).equals(portable[key]))
console.log('Portable verified', Object.keys(files).length)
const esc = (s) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
const id = (name) => 'L' + sha(name).slice(0, 24)
const code = (name) =>
  sha('latice-01/' + name)
    .slice(0, 32)
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
const groups = new Map()
for (const path of Object.keys(files).sort()) {
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
  if (!groups.has(dir)) groups.set(dir, [])
  groups.get(dir).push(path)
}
const root = { sub: new Map(), key: '' }
for (const path of groups.keys()) {
  let parent = root
  if (!path) continue
  for (const dir of path.split('/')) {
    if (!parent.sub.has(dir))
      parent.sub.set(dir, { sub: new Map(), key: parent.key ? parent.key + '/' + dir : dir })
    parent = parent.sub.get(dir)
  }
}
const components = []
function tree(dir) {
  const parts = []
  for (const [name, sub] of dir.sub) {
    parts.push('<Directory Id="D' + id(sub.key) + '" Name="' + esc(name) + '">' + tree(sub) + '</Directory>')
  }
  const paths = groups.get(dir.key) || []
  if (paths.length || dir.sub.size) {
    const comp = 'C' + id(dir.key)
    const batch = paths.map(
      (key) =>
        '<File Id="' +
        id(key) +
        '" Name="' +
        esc(key.split('/').at(-1)) +
        (key.endsWith('.ttf') ? '" DefaultLanguage="0' : '') +
        '" Source="' +
        esc(files[key]) +
        '"/>',
    )
    components.push('<ComponentRef Id="' + comp + '"/>')
    parts.push(
      '<Component Id="' +
        comp +
        '" Guid="' +
        code(dir.key) +
        '" Win64="yes"><RegistryValue Root="HKCU" Key="Software\\latice\\Components" Name="' +
        comp +
        '" Type="integer" Value="1" KeyPath="yes"/>' +
        batch.join('\n') +
        '<RemoveFolder Id="R' +
        id(dir.key) +
        '" On="uninstall"/></Component>',
    )
  }
  return parts.join('\n')
}
const directories = tree(root)
const terms = join(tmp, 'Readme.rtf')
const brief = readFileSync('scripts/windows/使用说明.txt', 'utf8')
  .replace(/^\uFEFF/, '')
  .replaceAll('\r', '')
const rtf = brief
  .replace(
    /[^\x00-\x7F]/g,
    (c) => '\\u' + (c.charCodeAt(0) > 32767 ? c.charCodeAt(0) - 65536 : c.charCodeAt(0)) + '?',
  )
  .replaceAll('\n', '\\par\n')
writeFileSync(terms, '{\\rtf1\\ansi\\uc1{\\fonttbl{\\f0 Microsoft YaHei UI;}}\\f0\\fs19 ' + rtf + '}')
const xml =
  '<?xml version="1.0" encoding="utf-8"?>' +
  '<Wix xmlns="http://schemas.microsoft.com/wix/2006/wi">' +
  '<Product Id="6CCA3FEB-599E-4F5E-9BAD-23C1A9E15014" Name="latice" Language="2052" Codepage="936" Version="0.1.0" Manufacturer="latice" UpgradeCode="0BDBC45B-EE2E-480E-912F-9AB05EF31C80">' +
  '<Package Compressed="yes" InstallerVersion="500" InstallScope="perUser" InstallPrivileges="limited" SummaryCodepage="936"/>' +
  '<MajorUpgrade DowngradeErrorMessage="已安装更新版本。请先从系统设置中卸载。"/>' +
  '<MediaTemplate EmbedCab="yes" CompressionLevel="medium"/>' +
  '<Icon Id="Latice.ico" SourceFile="' +
  esc(icon) +
  '"/><Property Id="ARPPRODUCTICON" Value="Latice.ico"/>' +
  '<Directory Id="TARGETDIR" Name="SourceDir"><Directory Id="LocalAppDataFolder"><Directory Id="APPROOT" Name="latice">' +
  directories +
  '<Component Id="Shortcuts" Guid="7C851186-25B1-432B-AC19-6BC52DA05104" Win64="yes">' +
  '<Shortcut Id="StartMenu" Directory="ProgramMenuFolder" Name="latice" Icon="Latice.ico" Target="[APPROOT]latice.exe" WorkingDirectory="APPROOT"/>' +
  '<Shortcut Id="Desktop" Directory="DesktopFolder" Name="latice" Icon="Latice.ico" Target="[APPROOT]latice.exe" WorkingDirectory="APPROOT"/>' +
  '<RegistryValue Root="HKCU" Key="Software\\latice" Name="Installed" Value="1" Type="integer" KeyPath="yes"/></Component>' +
  '</Directory></Directory><Directory Id="DesktopFolder"/><Directory Id="ProgramMenuFolder"/></Directory>' +
  '<Feature Id="Reader" Title="latice" Level="1">' +
  components.join('') +
  '<ComponentRef Id="Shortcuts"/></Feature>' +
  '<UIRef Id="WixUI_Minimal"/><WixVariable Id="WixUILicenseRtf" Value="' +
  esc(terms) +
  '"/>' +
  '</Product></Wix>'
const wxs = join(tmp, 'latice.wxs')
const obj = join(tmp, 'latice.wixobj')
writeFileSync(wxs, xml)
run(join(wix, 'candle.exe'), ['-nologo', '-arch', 'x64', '-out', obj, wxs])
run(join(wix, 'light.exe'), [
  '-nologo',
  '-ext',
  join(wix, 'WixUIExtension.dll'),
  '-cultures:zh-CN',
  '-pdbout',
  join(tmp, 'latice.wixpdb'),
  '-out',
  resolve('latice-Windows-x64.msi'),
  obj,
])
writeFileSync(
  join(tmp, 'manifest.json'),
  JSON.stringify(
    Object.fromEntries(Object.entries(files).map(([path, src]) => [path, sha(readFileSync(src))])),
  ),
)
console.log('MSI ready for extraction test.')
