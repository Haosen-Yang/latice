// Plain text rarely has a reliable encoding label. Prefer a BOM, then strict
// UTF-8. For legacy files compare decoded samples, not just byte validity:
// Big5 and Shift JIS can both be legal GB18030 byte streams.
const chinese = new Set(
  Array.from(
    '的一是不了在人有我他这這为為之来來上个個们們到说說大地子中出也时時年得你对對生能而着就那下过過会會自后後去可里裡以家多然于於心学學天其用身日两兩与與还還如成事只好见見当當小没沒起来起看经經十发發国國同作无無三所道面要知问問回意但声聲前水明向手已开開头頭想样樣点點从從此中书書文简簡体體繁字读讀者阅閱讀章第标题標題卷节節页頁目录錄结束結束故城山海世间間风風云雲龙龍长長闻聞行者古地西南北东東曰名又状狀食年百千萬万零二四五六七八九言语語世界测试測試中文你好欢迎歡迎台湾臺灣香港中国國汉漢编码編碼这是陳张張李王姓名诗詩集序作者开头第一部现代現代时间时间時間',
  ),
)
const punctuation = new Set(Array.from('，。、《》：“”！？「」『』…（）【】；'))
const sampleSize = 24576
const codec = (label: string) => new TextDecoder(label)
function score(s: string, kind: string) {
  let value = 0,
    letters = 0,
    latin = 0,
    kana = 0,
    total = 0
  for (const c of s) {
    if (/[ \r\t\n]/.test(c)) continue
    total++
    if (c === '\ufffd' || /[\u0000-\u001f\u007f-\u009f\ue000-\uf8ff]/.test(c)) value -= 11
    else if (/[\u3041-\u3096\u30a1-\u30fa]/.test(c)) {
      kana++
      value += kind === 'shift_jis' ? 2.2 : -0.45
    } else if (/[\uff61-\uff9f]/.test(c)) value -= 1.6
    else if (chinese.has(c)) value += 2.9
    else if (punctuation.has(c)) value += 2.4
    else if (/\p{Script=Han}/u.test(c)) value += 0.6
    else if (/[A-Za-z]/.test(c)) {
      letters++
      value += 0.25
    } else if (/[\u00c0-\u00ff]/.test(c)) {
      latin++
      value -= 0.15
    } else if (c.charCodeAt(0) <= 127) value += 0.08
    else value -= 1
  }
  if (kind === 'windows-1252') {
    if (letters < 2 || latin > letters * 0.8 || !/[a-z]{2}/i.test(s)) return -Infinity
    value += latin + 2
  }
  if (kind === 'shift_jis' && !kana) value -= 1
  return value / Math.max(total, 1)
}
function legacy(bytes: Uint8Array) {
  let start = 0
  // Skip a long ASCII-only preamble without shifting a multibyte sequence.
  while (start < bytes.length && bytes[start] < 128) start++
  const sample = bytes.subarray(Math.max(0, start - 256), start + sampleSize)
  const decode = (name: string) => codec(name).decode(sample, { stream: start + sampleSize < bytes.length })
  const utf8 = decode('utf-8')
  // One corrupted byte at the end of a long UTF-8 book must not turn the
  // entire document into mojibake.
  if (
    utf8.length > 200 &&
    (utf8.match(/\ufffd/g)?.length || 0) < utf8.length * 0.003 &&
    /[^\x00-\x7f\ufffd]/.test(utf8)
  )
    return 'utf-8'
  let winner = 'gb18030',
    best = -Infinity
  for (const candidate of ['gb18030', 'big5', 'shift_jis', 'windows-1252'] as const) {
    const quality = score(decode(candidate), candidate)
    if (quality > best) {
      best = quality
      winner = candidate
    }
  }
  return winner
}
function utf16(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le'
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be'
  const sample = bytes.subarray(0, sampleSize)
  if (sample.length < 4) return
  // LE and BE plain text usually put ASCII line breaks and spaces in a
  // consistent byte lane. Alternating NULs also occur in Latin-only books.
  let left = 0,
    right = 0
  for (let i = 0; i + 1 < sample.length; i += 2) {
    if (!sample[i] && sample[i + 1]) left++
    if (sample[i] && !sample[i + 1]) right++
  }
  if (left + right < 1) return
  const label = left > right ? 'utf-16be' : 'utf-16le'
  const strong =
    Math.max(left, right) >= Math.min(4, sample.length * 0.09) &&
    Math.max(left, right) > 4 * Math.min(left, right)
  const decoded = codec(label).decode(sample, { stream: true })
  if (strong && (Math.max(left, right) > sample.length * 0.15 || score(decoded, label) > 0.4)) return label
  if (/[\r\n]/.test(decoded) && score(decoded, label) > 1.15 && /[\u3400-\u9fff]{2}/.test(decoded))
    return label
}

export function plainText(bytes: Uint8Array, partial = false) {
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  const wide = bom ? 'utf-8' : utf16(bytes)
  if (wide) return { label: wide, text: codec(wide).decode(bytes, { stream: partial }) }
  try {
    return {
      label: 'utf-8',
      text: new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: partial }),
    }
  } catch {
    const label = legacy(bytes)
    return { label, text: codec(label).decode(bytes, { stream: partial }) }
  }
}

export const detectPlain = (bytes: Uint8Array, partial = false) => plainText(bytes, partial).label
export const decodePlain = (bytes: Uint8Array, partial = false) => plainText(bytes, partial).text
