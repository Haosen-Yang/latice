import { cpSync } from 'node:fs'
for (const dir of ['iccs', 'cmaps', 'standard_fonts', 'wasm']) {
  cpSync('node_modules/pdfjs-dist/' + dir, 'public/pdfjs/' + dir, { recursive: true })
}
