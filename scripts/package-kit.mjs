import { createHash } from 'node:crypto'
import { zipSync } from 'fflate'
import { readFileSync, writeFileSync, lstatSync, mkdirSync, copyFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { resolve, dirname, join } from 'node:path'
const out = resolve('交付/latice')
const contents = {}
function add(from, name) {
  assert(lstatSync(from).isFile(), from)
  const target = join(out, name)
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(from, target)
  contents[name] = readFileSync(target)
}
for (const [os, names] of Object.entries({
  'Android-鸿蒙4': ['latice-Android.apk'],
  Windows: ['latice-Windows-x64.msi', 'latice-Windows-x64-免安装.zip'],
  Mac: ['latice-macOS-安装版.zip', 'latice-macOS.zip'],
  'iPhone-iPad': [
    'latice-iPad-Swift-Playground.zip',
    'latice-苹果原生版-Xcode工程.zip',
    'latice-iPhone-iPad-PWA.zip',
  ],
  华为平板: ['latice-华为平板安装助手.exe', 'latice-鸿蒙平板-DevEco工程.zip'],
  '华为平板/开发文件': ['latice-鸿蒙平板-未签名.hap'],
})) {
  for (const name of names) add(name, os + '/' + name)
}
add('scripts/install-guide.html', '安装指南.html')
add('apple/README.md', 'iPhone-iPad/原生版说明.md')
add('android/README.md', 'Android-鸿蒙4/使用说明.md')
add('harmony/README.md', '华为平板/签名安装说明.md')
add('dist/latice-192.png', 'latice.png')
const index =
  Object.entries(contents)
    .map(([key, data]) => createHash('sha256').update(data).digest('hex') + '  ' + key)
    .join('\n') + '\n'
writeFileSync(join(out, 'SHA256SUMS.txt'), index)
contents['SHA256SUMS.txt'] = Buffer.from(index)
const zip = zipSync(
  Object.fromEntries(Object.entries(contents).map(([key, body]) => ['latice/' + key, body])),
  { level: 0 },
)
writeFileSync('latice-多端安装合集.zip', zip)
writeFileSync(
  'latice-多端安装合集.sha256',
  createHash('sha256').update(zip).digest('hex') + '  latice-多端安装合集.zip\n',
)
console.log(
  'kit',
  Object.keys(contents).length,
  zip.length,
  'SHA256',
  createHash('sha256').update(zip).digest('hex'),
)
