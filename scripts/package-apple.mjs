import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { zipSync, unzipSync } from 'fflate'
import { notices } from './notices.mjs'

const common = {}
function collect(path) {
  const full = 'apple/Latice/' + path
  if (lstatSync(full).isDirectory()) {
    for (const item of readdirSync(full)) collect(path + '/' + item)
  } else {
    assert(
      lstatSync(full).isFile() &&
        !/(^|\/)\.|\\|\.(p12|cer|mobileprovision|p7b|p8|key|log|pem|sqlite)$/i.test(path),
      path,
    )
    common[path] = readFileSync(full)
  }
}
for (const name of [
  'LaticeApp.swift',
  'ReaderModel.swift',
  'PencilSheet.swift',
  'ReaderServer.swift',
  'Assets.xcassets',
  'www',
  'PrivacyInfo.xcprivacy',
])
  collect(name)
common['www/THIRD_PARTY_NOTICES.txt'] = Buffer.from(notices())
const html = common['www/index.html'].toString()
for (const match of html.matchAll(/(?:src|href)="\/([^"]+)"/g)) assert(common['www/' + match[1]], match[1])
const js = common['www/' + html.match(/src="\/(assets\/index-.*?\.js)"/)[1]].toString()
assert(js.includes('laticeApple') && !js.includes('reader-sw.js'))
const pbx = 'Latice.xcodeproj/project.pbxproj'
const xcode = Object.fromEntries(Object.entries(common).map(([p, b]) => ['Latice/' + p, b]))
for (const name of [
  'Latice/Info.plist',
  'Latice/Catalyst.entitlements',
  pbx,
  'Latice.xcodeproj/xcshareddata/xcschemes/Latice.xcscheme',
  '安装到设备.command',
  '检查编译.command',
  'README.md',
]) {
  xcode[name] = readFileSync('apple/' + name)
}
for (const path of Object.keys(common).filter((p) => p.endsWith('.swift')))
  assert(xcode[pbx].toString().includes(path + ' in Sources'))
const info = xcode['Latice/Info.plist'].toString()
const start = info.indexOf('    <key>NSCameraUsageDescription')
assert(start > 0)
const playground = {
  ...common,
  'Package.swift': readFileSync('apple/Playground/Package.swift'),
  'AppSettings.plist': Buffer.from(info.slice(0, info.indexOf('<dict>') + 6) + '\n' + info.slice(start)),
}
function pack(file, dir, items) {
  const files = {}
  for (const [key, body] of Object.entries(items)) {
    const program = key.endsWith('.command')
    if (program) assert(body.toString().startsWith('#!/bin/bash\n') && !body.includes(13))
    files[dir + '/' + key] = [body, { os: 3, attrs: (program ? 0o100755 : 0o100644) * 65536 }]
  }
  const data = zipSync(files, { level: 5 })
  const archive = unzipSync(data)
  assert.equal(Object.keys(archive).length, Object.keys(items).length)
  for (const [key, body] of Object.entries(items)) assert(body.equals(archive[dir + '/' + key]), key)
  writeFileSync(file, data)
  console.log(
    file,
    Object.keys(items).length,
    'files',
    data.length,
    'bytes',
    createHash('sha256').update(data).digest('hex'),
  )
}
pack('latice-苹果原生版-Xcode工程.zip', 'latice-Apple', xcode)
pack('latice-iPad-Swift-Playground.zip', 'latice.swiftpm', playground)
