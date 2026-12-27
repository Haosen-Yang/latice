// node scripts/word-lexicon.mjs [.verify/lex70/ko.zip]
// The generated data is separate CC BY-SA content. No network on an ordinary
// Android build or when a word is selected on a device.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { unzipSync } from 'fflate'
import { Converter } from 'opencc-js'

const pronunciations = 'https://raw.githubusercontent.com/mozillazg/phrase-pinyin-data/master/'
async function phonetics(file, sha) {
  const data = process.argv[3]
    ? readFileSync(process.argv[3] + '/' + file)
    : Buffer.from(await (await fetch(pronunciations + file)).arrayBuffer())
  if (createHash('sha256').update(data).digest('hex') !== sha)
    throw new Error('Expected phrase-pinyin-data 0.20.1')
  return data.toString()
}
const phonetic = await phonetics(
  'pinyin.txt',
  '8dc18f4d07772759d8a96ca3a0882d5aa8b5db012fe654c71ed5e48a6a457aa8',
)
const mit = await phonetics('LICENSE', '89ac55df747e4776088c3e77531ef61b973a1a59dd8e6a4548a58996da9a4f70')

const url = 'https://github.com/DanielGregorini/koreader-dicts/releases/latest/download/zh-zh.zip'
const checksum = '7b01a1eab1e3cd0c69eb3faf3d476aeac696847f70d6e4e997f5d53134327bb5'
const bytes = process.argv[2]
  ? readFileSync(process.argv[2])
  : Buffer.from(await (await fetch(url)).arrayBuffer())
if (createHash('sha256').update(bytes).digest('hex') !== checksum)
  throw new Error('Use the 2026.12.18 release of zh-zh.zip. Review terms before updating sources.')
const files = unzipSync(bytes)
const read = (name) => Buffer.from(files['zh-zh/' + name])
const raw = gunzipSync(read('zh-zh.dict.dz'))
const index = read('zh-zh.idx')
const synonyms = read('zh-zh.syn')
const cn = Converter({ from: 'tw', to: 'cn' })
const entries = []
const native = new Map()
const redirects = new Map()
const alias = new Map()
const out = 'public/hanzi/words/'
const han = /^[\p{Script=Han}]{1,18}$/u
const entities = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'", nbsp: ' ' }
function parse(html) {
  const senses = new Set()
  for (const item of html.matchAll(/<span(?: style="color:#666666">&mdash; |>)(.*?)<\/span>/gs)) {
    const line = item[1]
      .replace(/<[^>]+>/g, '')
      .replace(/&(\w+);/g, (s, n) => entities[n] || s)
      .replace(/__\w+__/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (
      !line ||
      line.includes('{{') ||
      line.includes('[[Category:') ||
      line.includes('關於「') ||
      line.includes('模板:') ||
      !/\p{Script=Han}/u.test(line)
    )
      continue
    senses.add(cn(line))
  }
  return Array.from(senses)
}
for (let i = 0; i < index.length;) {
  const zero = index.indexOf(0, i)
  const word = index.toString('utf8', i, zero)
  const pos = index.readUInt32BE(zero + 1),
    size = index.readUInt32BE(zero + 5)
  i = zero + 9
  entries.push(word)
  if (!han.test(word)) continue
  const source = raw.toString('utf8', pos, pos + size)
  const meanings = parse(source)
  if (meanings.length) {
    native.set(word, meanings)
    const simplified = cn(word)
    if (word !== simplified && !alias.has(simplified)) alias.set(simplified, word)
  }
  const target = source.match(/發音和釋義，請見「([^」]+)」/)
  if (target && han.test(target[1])) redirects.set(word, target[1])
}
for (let i = 0; i < synonyms.length;) {
  const zero = synonyms.indexOf(0, i)
  const key = synonyms.toString('utf8', i, zero)
  const head = entries[synonyms.readUInt32BE(zero + 1)]
  i = zero + 5
  // Avoid treating an inflected or alternate form as a synonym.
  if (key !== head && han.test(key) && cn(key) === cn(head)) alias.set(key, head)
}
const shards = Array.from({ length: 128 }, () => Object.create(null))
const all = new Set([...native.keys(), ...alias.keys(), ...redirects.keys()])
let count = 0,
  multi = 0
for (const key of all) {
  const head = native.has(key) ? key : redirects.get(key) || alias.get(key)
  const senses = native.get(head)
  if (!senses) continue
  // Plain strings only, never retain upstream HTML. Keep the source headword
  // for attribution and polysemous forms that collapse under conversion.
  shards[key.codePointAt(0) % 128][key] = [head === key ? '' : head, ...senses]
  count++
  if (Array.from(key).length > 1) multi++
}
if (count < 40000 || !shards['银'.codePointAt(0) % 128]['银行']) throw new Error('Incomplete word data')
mkdirSync(out, { recursive: true })
shards.forEach((data, i) => writeFileSync(out + i + '.json', JSON.stringify(data)))
const sounds = Array.from({ length: 128 }, () => Object.create(null))
const traditional = Converter({ from: 'cn', to: 'tw' })
for (const line of phonetic.split(/\r?\n/)) {
  const [key, value] = line.split(': ')
  if (!value || !han.test(key)) continue
  for (const word of new Set([key, traditional(key)])) {
    if (value.split(' ').length !== Array.from(word).length) continue
    const part = sounds[word.codePointAt(0) % sounds.length]
    ;(part[word] ??= []).push(value)
  }
}
sounds.forEach((data, i) => writeFileSync(out + 'p' + i + '.json', JSON.stringify(data)))
const notice = [
  'latice 离线词义 · Chinese word definitions (CC BY-SA 4.0)',
  '中文维基词典贡献者 https://zh.wiktionary.org/wiki/ （条目名见释义，历史页可查作者）',
  'Via Wiktextract / https://kaikki.org/zhwiktionary/ and DanielGregorini/koreader-dicts zh-zh (2026.12.18).',
  'https://danielgregorini.github.io/koreader-dicts/en/zh-zh/',
  'Changes by latice: selected Han headwords, extracted glosses, simplified script via OpenCC-JS, indexed variants, JSON sharding.',
  'Adapted dictionary files in hanzi/words/ remain CC BY-SA 4.0. No affiliation or endorsement.',
  'https://creativecommons.org/licenses/by-sa/4.0/',
  read('ATTRIBUTION').toString(),
  read('LICENSE').toString(),
  'Pronunciations p*.json: https://github.com/mozillazg/phrase-pinyin-data 0.20.1, MIT. Indexed simplified and traditional forms.',
  mit,
].join('\n')
writeFileSync(out + 'NOTICE.txt', notice)
console.log({ count, multi, sourceHeadwords: native.size })
