import { mkdirSync, copyFileSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { compressFonts } from './compress-fonts.mjs'

const output = 'public/fonts/'
mkdirSync(output, { recursive: true })
const families = JSON.parse(readFileSync(new URL('font-list.json', import.meta.url), 'utf8'))
const wenkai = 'node_modules/lxgw-wenkai-screen-webfont/'
const ofl = readFileSync(wenkai + 'OFL.txt', 'utf8')
const generatedSubsets = []
const splitFonts = {
  'Smiley Sans Oblique': ['dyh', 'SmileySans-Oblique'],
  'LXGW Marker Gothic': ['lxgwmanhei', 'LXGWMarkerGothic'],
  Yozai: ['yozai', 'Yozai-Regular'],
  'Zhuque Fangsong': ['zqfs', 'ZhuqueFangsong-Regular'],
  'Xiaolai SC': ['xiaolai', 'Xiaolai'],
}

function chineseFont(family) {
  const [id, variant] = splitFonts[family]
  const pkg = 'node_modules/@chinese-fonts/' + id + '/'
  const path = pkg + 'dist/' + variant + '/'
  const source = readFileSync(path + 'result.css', 'utf8')
  const start = source.indexOf('@font-face')
  const notice = source.slice(0, start)
  if (start < 0 || !notice.includes('SIL Open Font License, Version 1.1'))
    throw new Error('请核对字体授权：' + family)
  // The package license covers the splitter output. Font copyright and OFL
  // declarations are embedded in the metadata at the beginning of result.css.
  copyFileSync(pkg + 'LICENSE', output + id + '-package-LICENSE.txt')
  writeFileSync(output + id + '-LICENSE.txt', notice + '\n' + ofl)
  return source
    .slice(start)
    .replaceAll(/font-family:"[^"]+"/g, 'font-family:"' + family + '"')
    .replaceAll(/local\("[^"]+"\),/g, '')
    .replaceAll(/url\("\.\/([\w.-]*\.woff2)"\)/g, (_, file) => {
      const target = output + id + '-' + file
      copyFileSync(path + file, target)
      generatedSubsets.push(target)
      return 'url("./' + id + '-' + file + '")'
    })
}

function fontsource(family, lang) {
  const key = family.toLowerCase().replaceAll(' ', '-')
  const dir = 'node_modules/@fontsource/' + key + '/'
  copyFileSync(dir + 'LICENSE', output + key + '-LICENSE.txt')
  const subset = lang === 'zh' ? 'chinese-simplified' : 'latin'
  // Include true UI weights for both scripts, even on systems without a local bold face.
  const styles =
    family === 'Noto Sans SC' || family === 'Noto Serif SC'
      ? ['400-normal', '500-normal', '600-normal', '700-normal']
      : family === 'Inter'
        ? ['400-normal', '500-normal', '600-normal', '700-normal', '400-italic', '700-italic']
        : lang === 'zh'
          ? ['400-normal']
          : ['400-normal', '700-normal', '400-italic', '700-italic']
  let css = ''
  for (const style of styles) {
    const file = dir + 'files/' + key + '-' + subset + '-' + style + '.woff2'
    // A few monospaced families have no italic variant.
    if (style.endsWith('italic') && !existsSync(file)) continue
    const [weight, slope] = style.split('-')
    const target = key + (style === '400-normal' ? '' : '-' + style) + '.woff2'
    copyFileSync(file, output + target)
    css +=
      '@font-face{font-family:"' +
      family +
      '";font-style:' +
      slope +
      ';font-weight:' +
      weight +
      ';font-display:swap;src:url("./' +
      target +
      '") format("woff2")}\n'
  }
  return css
}

let css = ''
for (const { family, lang } of families) {
  if (family === 'LXGW WenKai Screen') {
    for (const file of ['OFL.txt', 'LICENSE']) copyFileSync(wenkai + file, output + 'lxgw-' + file)
    const face = readFileSync(wenkai + 'lxgwwenkaigbscreen.css', 'utf8').replaceAll('./files/', './')
    for (const [, file] of face.matchAll(/url\('\.\/([\w.-]*\.woff2)'\)/g))
      copyFileSync(wenkai + 'files/' + file, output + file)
    css += face
  } else css += splitFonts[family] ? chineseFont(family) : fontsource(family, lang)
  css += '\n'
}
// Keep the offline CJK fallback reproducible without downloading fonts on
// install. Each face has disjoint Unicode ranges, including the FangSong
// supplement which extends the original family in place.
for (const pack of ['han', 'fang']) {
  const dir = 'assets/' + pack + '/'
  mkdirSync(output + pack, { recursive: true })
  for (const filename of readdirSync(dir)) {
    if (filename.endsWith('.css')) {
      const rules = readFileSync(dir + filename, 'utf8')
      css += pack === 'fang' ? rules.replaceAll('url("./', 'url("./fang/') : rules
    } else if (/\.(woff2|txt)$/.test(filename)) {
      copyFileSync(dir + filename, output + pack + '/' + filename)
    }
  }
}
await compressFonts(generatedSubsets)
writeFileSync(output + 'faces.css', css)
