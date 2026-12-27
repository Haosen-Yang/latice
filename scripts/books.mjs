// Rebuild bundled reading samples from the UTF-8 originals in .verify/{id}.txt.
// Use fixed ZIP dates so a rebuild does not change the book IDs used for syncing.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { Converter } from 'opencc-js'
import { strToU8, zipSync, unzipSync } from 'fflate'

const simplified = Converter({ from: 't', to: 'cn' })
const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const clean = (s) => escape(simplified(s))
const lines = (s) =>
  s
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
const paragraph = (s) => '<p>' + clean(s) + '</p>'
const verse = (rows) => '<p>' + rows.map(clean).join('<br/>') + '</p>'
const section = (s) => '<h2>' + clean(s) + '</h2>'

function splitAt(text, pattern) {
  const headings = [...text.matchAll(pattern)]
  return headings.map((match, i) => ({
    title: match[1].trim(),
    body: text.slice(match.index + match[0].length, headings[i + 1]?.index).trim(),
  }))
}

// The originals wrap long sentences at fixed column widths, sometimes leaving
// punctuation alone on the next line. Only break at complete sentence boundaries.
function prose(rows, minLength = 0) {
  let html = ''
  let buffer = ''
  for (const [i, row] of rows.entries()) {
    buffer += row
    if (row.length >= 30 && buffer.length < minLength) continue
    if (!/[。！？…：][」”’）]{0,2}(?:〔\d+〕)?$/.test(buffer)) continue
    if (/^[，。！？；、」”]/.test(rows[i + 1] ?? '')) continue
    html += paragraph(buffer)
    buffer = ''
  }
  return buffer ? html + paragraph(buffer) : html
}

function memoir(text) {
  return splitAt(text, /^(第[一二三四]卷[ \t]+.+)$/gm).map(({ title, body }) => ({
    title: title.replace(/\s+/, '　'),
    html: prose(lines(body), 150),
  }))
}

// The previous plain-text transcription contains literal squares and
// character descriptions. Use actual Unicode from a credited source for
// this sample only. The order matches existing chapter numbers on disk.
function mountains() {
  const chapters = JSON.parse(readFileSync(new URL('editions/shanhaijing.json', import.meta.url), 'utf8'))
  const credits = [
    '《山海经》简体横排本',
    '底本由中文维基文库贡献者整理，原著属公有领域。',
    'https://zh.wikisource.org/wiki/山海經',
    'latice 保留正文，去除注文、异文提示和网页导航，以 OpenCC 转为简体。篇序沿用应用旧版。',
    '本书整理及改编内容以知识共享署名—相同方式共享 4.0 国际许可协议（CC BY-SA 4.0）发布。',
    'https://creativecommons.org/licenses/by-sa/4.0/',
    ...chapters.map((c) => c.title + '　' + c.source),
  ]
  const pages = chapters.map(({ title, paragraphs }) => {
    const html = paragraphs.map(paragraph).join('')
    assert(!/[□?\uFFFD\uE000-\uF8FF]|【[^】]+】/u.test(html), title)
    return { title, html }
  })
  const attribution = credits.join('\n') + '\n'
  writeFileSync(new URL('../public/books/25288-source.txt', import.meta.url), attribution)
  writeBook(25288, '山海经', '佚名', pages, 18, attribution)
}

function stories(text) {
  const chapters = splitAt(
    text,
    /^ ?(《吶喊》自序|一件小事|狂人日記|鴨的喜劇|端午節|故鄉|孔乙己|藥|阿Q正傳|兔和貓|社戲|風波|頭發的故事|明天|白光)$/gm,
  )
  return chapters.map(({ title, body }) => {
    const [story, notes] = body
      .replace(/^《吶喊》自序/, '')
      .replace(/︰/g, '：')
      .split(/\n\s*□?注釋：?\s*\n/)
    // This edition encodes footnote references using a sequence of kana.
    // Retain references with the same number in the body and the notes.
    // Notes 11–20 of 阿Q正传 have lost their markers, leave them unnumbered.
    const marks =
      title === '《吶喊》自序' ? 'ヾゝゞ々ぁ' : 'ぇえぉおかがきぎくぐ..........ヾゝゞ々ぁあぃいぅう'
    const renumber = (s) =>
      s.replace(/[ぇえぉおかがきぎくぐヾゝゞ々ぁあぃいぅう]/g, (c) => '〔' + (marks.indexOf(c) + 1) + '〕')
    const html = renumber(story)
      .trim()
      .split(/^(?:[ \t]*)([一二三四五六七八九十]{1,2}|第[一二三四五六七八九]章.+)$/gm)
      .map((part, index) => (index % 2 ? section(part) : prose(lines(part))))
      .join('')
    return { title, html: html + section('注释') + prose(lines(renumber(notes).replace(/（　）/g, ''))) }
  })
}

function tang(text) {
  return splitAt(text, /^(\d{3})$/gm).map(({ title: number, body }, i) => {
    assert.equal(Number(number), i + 1)
    const rows = lines(body)
    const author = rows.findIndex((row) => row.startsWith('作者：'))
    assert(author > 0)
    const title = number + '　' + rows.slice(0, author).join('')
    let html = paragraph(rows[author].slice(3))
    const poem = rows.slice(author + 1)
    let start = 0
    for (let j = 0; j < poem.length; j++) {
      if (j - start >= 11 && poem.length - j > 4 && /[。？！]$/.test(poem[j])) {
        html += verse(poem.slice(start, j + 1))
        start = j + 1
      }
    }
    html += verse(poem.slice(start))
    return { title, html }
  })
}

function odes(text) {
  const result = []
  let group, chapter
  let stanza = []
  function flush() {
    if (stanza.length) chapter.html += verse(stanza)
    stanza = []
  }
  let poems = 0
  for (const raw of text.split('\n')) {
    const row = raw.replace(/\s/g, '')
    if (!row) {
      flush()
      continue
    }
    if (/^(國風|小雅|大雅|頌)$/.test(row)) {
      flush()
      group = row
      continue
    }
    if (!group || row === '說見小雅') continue
    if (/^(周南|召南|.風|.+之什|魯頌|商頌)$/.test(row)) {
      flush()
      chapter = { title: group === '頌' ? row : group + '·' + row, html: '' }
      if (row === '文王之什') chapter.html = paragraph('說見小雅')
      result.push(chapter)
      continue
    }
    if (/^\d+\.|^(南陔|白華|華黍|由庚|崇丘|由儀)$/.test(row)) {
      flush()
      if (/^\d/.test(row)) assert.equal(parseInt(row), ++poems)
      chapter.html += section(row.replace('.', '　'))
    } else stanza.push(row)
  }
  flush()
  assert.equal(poems, 305)
  return result
}

function histories(text) {
  const seen = new Set()
  return splitAt(text.replace(/^(本紀|表|書|世家|列傳)$/gm, ''), /^史記 (.+)$/gm)
    .filter(({ title, body }) => {
      // Three complete chapters appear twice in this source.
      const key = title + body.replace(/\s/g, '')
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .map(({ title, body }) => ({
      title,
      html: body
        .split(/\n\s*\n/)
        .map((p) => paragraph(lines(p).join('')))
        .join(''),
    }))
}

function xhtml(title, body) {
  return strToU8(
    '<?xml version="1.0" encoding="utf-8"?>' +
      '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-Hans" lang="zh-Hans">' +
      '<head><title>' +
      title +
      '</title></head><body><h1>' +
      title +
      '</h1>' +
      body +
      '</body></html>',
  )
}

function build(id, title, author, parse, count) {
  const source = readFileSync(new URL('../.verify/' + id + '.txt', import.meta.url), 'utf8').replace(
    /\r/g,
    '',
  )
  const text = source
    .split('***')[2]
    .replace(/^End of Project Gutenberg.*$/gm, '')
    .trim()
  writeBook(id, title, author, parse(text), count)
}

function writeBook(id, title, author, chapters, count, attribution) {
  assert.equal(chapters.length, count, title)
  const files = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
        '<rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ),
  }
  let manifest = '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
  let spine = ''
  let toc = ''
  chapters.forEach((chapter, index) => {
    const name = clean(chapter.title)
    const file = 'c' + (index + 1)
    assert(name && chapter.html.includes('<p>'))
    assert(!/Gutenberg|Produced by|〔0〕/i.test(chapter.html))
    files['EPUB/' + file + '.xhtml'] = xhtml(name, chapter.html)
    manifest += '<item id="' + file + '" href="' + file + '.xhtml" media-type="application/xhtml+xml"/>'
    spine += '<itemref idref="' + file + '"/>'
    toc += '<li><a href="' + file + '.xhtml">' + name + '</a></li>'
  })
  const colophon = attribution
    ? '<section><h2>版本说明</h2>' +
      lines(attribution)
        .map((s) => '<p>' + escape(s) + '</p>')
        .join('') +
      '</section>'
    : ''
  files['EPUB/nav.xhtml'] = xhtml('目录', '<nav epub:type="toc"><ol>' + toc + '</ol></nav>' + colophon)
  files['EPUB/package.opf'] = strToU8(
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">' +
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">' +
      '<dc:identifier id="bookid">moyu-zh-Hans-' +
      id +
      '</dc:identifier>' +
      '<dc:title>' +
      title +
      '</dc:title><dc:creator>' +
      author +
      '</dc:creator><dc:language>zh-Hans</dc:language>' +
      (attribution
        ? '<dc:source>https://zh.wikisource.org/wiki/山海經</dc:source>' +
          '<dc:rights>' +
          escape(attribution) +
          '</dc:rights>'
        : '') +
      '<meta property="dcterms:modified">' +
      (attribution ? '2026-12-27' : '2026-12-25') +
      'T00:00:00Z</meta></metadata>' +
      '<manifest>' +
      manifest +
      '</manifest><spine>' +
      spine +
      '</spine></package>',
  )
  const bytes = zipSync(files, { level: 6, mtime: new Date(2026, 11, 25) })
  assert.equal(Object.keys(unzipSync(bytes)).length, count + 4)
  writeFileSync(new URL('../public/books/' + id + '.epub', import.meta.url), bytes)
  console.log(id, title, chapters.length, simplified(chapters[0].title), bytes.length)
}

mkdirSync(new URL('../public/books/', import.meta.url), { recursive: true })
mountains()
if (process.argv.includes('--mountains')) process.exit(0)
build(25192, '浮生六记', '沈复', memoir, 4)
build(27166, '呐喊', '鲁迅', stories, 15)
build(52323, '唐诗三百首', '蘅塘退士 编', tang, 320)
build(23873, '诗经', '佚名', odes, 31)
build(24226, '史记', '司马迁', histories, 127)
