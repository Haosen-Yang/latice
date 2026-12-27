import { notices } from './notices.mjs'
import { archiveFiles, sourceRoots } from './archive-files.mjs'
import { harmonySources } from './harmony-sources.mjs'
import { zipSync, strToU8, unzipSync } from 'fflate'
import { readFileSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
const files = {}
const roots = [
  ...sourceRoots,
  '启动latice.cmd',
  '随手记.cmd',
  'dist',
  ...harmonySources().map((name) => 'harmony/' + name),
]
for (const path of archiveFiles(roots)) files['latice/' + path] = readFileSync(path)
files['latice/THIRD_PARTY_NOTICES.txt'] = strToU8(notices())
const zip = zipSync(files, { level: 5 })
const name = 'latice-Windows-源码及成品.zip'
writeFileSync(name, zip)
const unpacked = unzipSync(readFileSync(name))
assert.equal(Object.keys(unpacked).length, Object.keys(files).length)
for (const key of Object.keys(files)) assert(Buffer.from(unpacked[key]).equals(files[key]))
console.log(
  'Archive verified:',
  name,
  Object.keys(files).length,
  'files',
  Math.round(zip.byteLength / 1024 / 1024),
  'MiB',
)
