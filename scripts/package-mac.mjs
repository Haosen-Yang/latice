import { strict as assert } from 'node:assert'
import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { notices } from './notices.mjs'
import { archiveFiles } from './archive-files.mjs'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const name = 'latice-macOS'
const launcher = '启动latice.command'
const files = {}
for (const path of archiveFiles([
  'README.md',
  'ARTWORK.md',
  'server/index.mjs',
  'server/progress.mjs',
  'dist',
])) {
  files[name + '/' + path] = readFileSync(path)
}
assert(files[name + '/dist/index.html'], '请先运行 npm run build。')
files[name + '/THIRD_PARTY_NOTICES.txt'] = strToU8(notices())

// Windows 检出时可能带有 CRLF。解压到 macOS 后首行须为有效的 shebang，并保留执行位。
assert(lstatSync(launcher).isFile(), launcher)
const script = readFileSync(launcher, 'utf8').replaceAll('\r\n', '\n')
assert(script.startsWith('#!/bin/sh\n'))
files[name + '/' + launcher] = [strToU8(script), { os: 3, attrs: 0o100755 << 16 }]
const archive = name + '.zip'
writeFileSync(archive, zipSync(files, { level: 5, os: 3, attrs: 0o100644 << 16 }))
const unpacked = unzipSync(readFileSync(archive), {
  filter({ name: path, attrs }) {
    if (path === name + '/' + launcher) assert.equal(attrs >>> 16, 0o100755)
    return true
  },
})
assert.equal(Object.keys(unpacked).length, Object.keys(files).length)
for (const [path, data] of Object.entries(files)) {
  assert(Buffer.from(unpacked[path]).equals(Array.isArray(data) ? data[0] : data), path)
}
console.log('已校验', archive, Object.keys(files).length, '个文件及启动脚本权限。')
