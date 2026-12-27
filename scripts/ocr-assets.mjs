import { copyFileSync, mkdirSync, appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
export function copyOcr(dir) {
  const out = join(dir, 'ocr')
  mkdirSync(out, { recursive: true })
  for (const lang of ['chi_sim', 'eng']) {
    const filename = lang + '.traineddata.gz'
    copyFileSync(
      'node_modules/@tesseract.js-data/' + lang + '/4.0.0_best_int/' + filename,
      join(out, filename),
    )
  }
  for (const [path, file] of [
    ['tesseract.js/dist', 'worker.min.js'],
    ['tesseract.js-core', 'tesseract-core-lstm.wasm.js'],
  ])
    copyFileSync('node_modules/' + path + '/' + file, join(out, file))
  for (const name of ['worker.min.js', 'tesseract.min.js'])
    appendFileSync(
      join(dir, 'THIRD_PARTY_NOTICES.txt'),
      '\n' + readFileSync('node_modules/tesseract.js/dist/' + name + '.LICENSE.txt', 'utf8'),
    )
}
