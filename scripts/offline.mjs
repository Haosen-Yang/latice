import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const shell = [
  '/',
  '/fonts/faces.css',
  '/fonts/noto-serif-sc.woff2',
  '/fonts/noto-serif-sc-700-normal.woff2',
  '/fonts/source-serif-4.woff2',
  '/fonts/source-serif-4-700-normal.woff2',
  '/fonts/source-serif-4-400-italic.woff2',
  '/fonts/source-serif-4-700-italic.woff2',
  '/editions.png',
  '/manifest.webmanifest',
  '/latice.svg',
  '/latice-192.png',
  '/latice-512.png',
  '/latice-mask.png',
  ...readdirSync('dist/books')
    .filter((s) => s.endsWith('.epub'))
    .map((s) => '/books/' + s),
  ...readdirSync('dist/assets')
    .filter((s) => /\.(js|mjs|css)$/.test(s))
    .map((s) => '/assets/' + s),
]
// Keep binary PDF support files available on a cold offline start without 190 network requests.
const pdf = {}
const chunks = []
let offset = 0
for (const name of readdirSync('dist/pdfjs', { recursive: true }).sort()) {
  if (!name.includes('.')) continue
  const ext = name.split('.').pop()
  if (!['bcmap', 'icc', 'ttf', 'pfb', 'wasm', 'js'].includes(ext)) continue
  const path = '/pdfjs/' + name.replaceAll('\\', '/')
  const data = readFileSync('dist' + path)
  const type =
    { wasm: 'application/wasm', js: 'text/javascript', ttf: 'font/ttf' }[ext] || 'application/octet-stream'
  pdf[path] = [offset, data.length, type]
  chunks.push(data)
  offset += data.length
}
const buffer = Buffer.concat(chunks)
const pack = '/reader-pdf-' + createHash('sha256').update(buffer).digest('hex').slice(0, 16) + '.bin'
writeFileSync('dist' + pack, buffer)
shell.push(pack)
const source = readFileSync('scripts/worker.js', 'utf8')
  .replace('__MOYU_ASSETS__', JSON.stringify(shell))
  .replace('__PDF_FILES__', JSON.stringify(pdf))
  .replace('__PDF_PACK__', JSON.stringify(pack))
const hash = createHash('sha256').update(source)
for (const file of shell) hash.update(readFileSync('dist' + (file === '/' ? '/index.html' : file)))
writeFileSync('dist/reader-sw.js', source.replace('__MOYU_VERSION__', hash.digest('hex').slice(0, 16)))
