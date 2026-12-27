import { notices } from './notices.mjs'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'

const base = 'harmony/entry/src/main/resources/rawfile/www'
const read = (file) => readFileSync(join(base, file), 'utf8')
const files = readdirSync(base, { recursive: true, withFileTypes: true }).filter((file) => file.isFile())
assert(
  files.some((f) => /^pdf\.worker.*\.mjs$/.test(f.name)),
  'PDF worker missing',
)
writeFileSync(join(base, 'THIRD_PARTY_NOTICES.txt'), notices())
const all = read('index.html')
for (const match of all.matchAll(/(?:href|src)="\/([^"]+)"/g)) {
  assert(existsSync(join(base, match[1])), match[1] + ' was not bundled')
}
assert(!all.includes('localhost:') && !all.includes('127.0.0.1:'))
for (const file of ['fonts/faces.css', 'books/25192.epub', 'pdfjs/cmaps/Adobe-CNS1-0.bcmap', 'editions.png'])
  assert(existsSync(join(base, file)), file)
const csp =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' https: data: blob:; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"
writeFileSync(
  join(base, 'index.html'),
  all.replace('<head>', '<head>\n    <meta http-equiv="Content-Security-Policy" content="' + csp + '"/>'),
)
console.log('Packaged local reader assets:', files.length + 1)
