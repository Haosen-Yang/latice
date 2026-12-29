import { copyFileSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { build } from 'vite'
import { copyOcr } from './ocr-assets.mjs'
import { notices } from './notices.mjs'

const dir = process.argv[2] || '.verify/android-build/assets/www'
const textLicense = (path) => readFileSync(path, 'utf8')
writeFileSync(
  join(dir, 'THIRD_PARTY_NOTICES.txt'),
  [
    notices(),
    textLicense('public/hanzi/NOTICE.txt'),
    textLicense('public/hanzi/words/NOTICE.txt'),
    'pinyin-pro 3.29.5',
    textLicense('node_modules/pinyin-pro/LICENSE'),
    'OpenCC-JS 1.4.2',
    textLicense('node_modules/opencc-js/LICENSE'),
    textLicense('node_modules/opencc-js/THIRD_PARTY_LICENSES.md'),
    textLicense('node_modules/opencc-js/LICENSES/Apache-2.0.txt'),
  ].join('\n'),
)
copyOcr(dir)

// Large Unicode ranges for decorative reading faces aren't needed on the shelf.
// Keep the UI faces and the rare-character fallbacks in the base stylesheet.
function splitReadingFonts() {
  const catalog = JSON.parse(readFileSync(new URL('font-list.json', import.meta.url), 'utf8'))
  const core = join(dir, 'fonts/faces.css')
  let css = readFileSync(core, 'utf8')
  for (const { sheet, family } of catalog) {
    if (!sheet) continue
    const rules = []
    css = css.replace(/@font-face\s*\{[^}]*\}/g, (rule) => {
      if (!rule.includes('font-family:"' + family + '"')) return rule
      rules.push(rule)
      return ''
    })
    if (!rules.length) throw Error('Missing optional font: ' + family)
    writeFileSync(join(dir, 'fonts', sheet + '.css'), rules.join('\n'))
  }
  // Only two fixed public-domain excerpts need the display face before the
  // shelf is ready. Keep the complete typeface available for arbitrary text.
  copyFileSync(new URL('../assets/shelf.woff2', import.meta.url), join(dir, 'fonts/shelf.woff2'))
  css += '\n@font-face{font-family:"Latice Shelf";font-weight:600;font-display:swap;src:url("./shelf.woff2") format("woff2")}\n'
  writeFileSync(core, css)
}

// Only process generated Android assets. The source PNGs remain available
// for other targets and for rebuilding at a different quality.
async function compactArtwork(page) {
  if (resolve(dir) === resolve('public')) throw Error('Expected a build directory')
  for (const name of ['covers', 'editions', 'lake']) {
    const png = join(dir, name + '.png')
    const webp = await page.evaluate(async (data) => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + data
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      canvas.getContext('2d').drawImage(img, 0, 0)
      const encoded = canvas.toDataURL('image/webp', 0.96)
      if (!encoded.startsWith('data:image/webp;base64,')) throw Error('WebP encoder missing')
      img.src = encoded
      await img.decode()
      if (img.naturalWidth !== canvas.width || img.naturalHeight !== canvas.height)
        throw Error('Unexpected WebP dimensions')
      return encoded.split(',')[1]
    }, readFileSync(png).toString('base64'))
    writeFileSync(join(dir, name + '.webp'), Buffer.from(webp, 'base64'))
    unlinkSync(png)
  }
  const assets = join(dir, 'assets')
  for (const file of readdirSync(assets).filter((name) => /\.(css|js)$/.test(name))) {
    const path = join(assets, file)
    const source = readFileSync(path, 'utf8')
    const updated = source.replace(/\/(covers|editions|lake)\.png\b/g, '/$1.webp')
    if (updated !== source) writeFileSync(path, updated)
  }
  // No PDF scripting sandbox is shipped or enabled in this viewer.
  for (const ext of ['js', 'wasm']) unlinkSync(join(dir, 'pdfjs/wasm/quickjs-eval.' + ext))
}

// Use the exact EPUB parser and sanitiser shipped to the phone, in a browser
// DOM. Keep the original files for export. Only immutable bundled titles are
// prepared at build time; imported documents never leave the device.
const [{ output }] = await build({
  configFile: false,
  logLevel: 'error',
  build: {
    write: false,
    lib: { entry: 'src/formats/ebooks.ts', name: 'LaticeEpub', formats: ['iife'] },
  },
})
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
try {
  const page = await browser.newPage()
  await page.route('**/*', (route) => route.abort())
  await compactArtwork(page)
  splitReadingFonts()
  await page.addScriptTag({ content: output[0].code })
  const books = join(dir, 'books')
  for (const file of readdirSync(books).filter((name) => /^\d+\.epub$/.test(name))) {
    const parsed = await page.evaluate(
      ({ data, file }) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
        const doc = window.LaticeEpub.parseEpub(bytes, file)
        return JSON.stringify(doc)
      },
      { data: readFileSync(join(books, file)).toString('base64'), file },
    )
    let prepared = parsed
    if (file === '25288.epub') {
      const edition = JSON.parse(parsed)
      edition.oldOffsets = JSON.parse(readFileSync(new URL('shanhai-offsets.json', import.meta.url), 'utf8'))
      prepared = JSON.stringify(edition)
    }
    writeFileSync(join(books, file.replace('.epub', '.json')), prepared)
    console.log('Prepared', file, JSON.parse(parsed).chapters.length, 'chapters')
  }
} finally {
  await browser.close()
}
const html = join(dir, 'index.html')
// Queue the module for download and compilation while the mark is opening.
// Execution remains gated on the end of the turn or a skip.
const main = readdirSync(join(dir, 'assets')).find((name) => /^main-[\w-]+\.js$/.test(name))
if (!main) throw Error('Missing Android entry point')
const preload = '<link rel="modulepreload" crossorigin href="/assets/' + main + '">'
writeFileSync(
  html,
  readFileSync(html, 'utf8')
    .replace('<html lang=', '<html data-prepared-books lang=')
    .replace('</head>', preload + '\n  </head>'),
)
