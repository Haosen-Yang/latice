import { notices } from './notices.mjs'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { zipSync, unzipSync, strToU8 } from 'fflate'
import assert from 'node:assert/strict'
const files = {}
for (const path of readdirSync('dist', { recursive: true, withFileTypes: true })) {
  if (!path.isFile()) continue
  const key = (path.parentPath + '/' + path.name).replaceAll('\\', '/').replace(/^dist\//, '')
  assert(!key.startsWith('.') && !key.includes('..'))
  files[key] = readFileSync('dist/' + key)
}
assert(files['index.html'] && files['reader-sw.js'] && files['manifest.webmanifest'])
files['THIRD_PARTY_NOTICES.txt'] = strToU8(notices())
const name = 'latice-iPhone-iPad-PWA.zip'
writeFileSync(name, zipSync(files, { level: 5, os: 3, attrs: 0o100644 << 16 }))
const unpacked = unzipSync(readFileSync(name))
assert.equal(Object.keys(files).length, Object.keys(unpacked).length)
for (const [key, data] of Object.entries(files)) assert(Buffer.from(unpacked[key]).equals(data))
console.log('Verified PWA ZIP', Object.keys(files).length, 'files')
