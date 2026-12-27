// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { parseEpub, prepareEpub } from '../src/formats/ebooks'
import { documentOutline, currentEntry } from '../src/reader-outline'

function epub(manifest: string, spine: string, files: Record<string, string>) {
  return Object.fromEntries(
    Object.entries({
      'META-INF/container.xml': '<container><rootfile full-path="OPS/content.opf"/></container>',
      'OPS/content.opf':
        '<package><manifest>' + manifest + '</manifest><spine>' + spine + '</spine></package>',
      ...files,
    }).map(([path, body]) => [path, strToU8(body)]),
  )
}
const ref = '<itemref idref="book"/>'
const source = '<item id="book" href="Text/Book.xhtml"/>'

it('keeps nested EPUB 3 destinations within a single spine item and decodes Chinese fragments', () => {
  const files = epub(source + '<item id="nav" properties="nav" href="nav.xhtml"/>', ref, {
    'OPS/nav.xhtml':
      '<nav epub:type="landmarks"><a href="Text/Book.xhtml">错误标题</a></nav>' +
      '<nav epub:type="toc"><ol><li><a href="Text/Book.xhtml#intro">序章</a><ol>' +
      '<li><a href="Text/Book.xhtml#%E4%B9%99">乙</a></li></ol></li></ol></nav>',
    'OPS/Text/Book.xhtml':
      '<h1 id="intro">书</h1><h2 id="乙">第二节</h2><a epub:type="noteref" href="#%E6%B3%A81">1</a><aside id="注1">注解</aside>',
  })
  const doc = parseEpub(zipSync(files), 'book')
  expect(doc.chapters).toHaveLength(1)
  expect(doc.chapters[0].title).toBe('序章')
  const entries = documentOutline(doc)
  expect(entries).toEqual([
    { page: 0, depth: 0, title: '序章', anchor: 'intro' },
    { page: 0, depth: 1, title: '乙', anchor: '乙' },
  ])
  expect(doc.chapters[0].html).toContain('data-book-id="乙"')
  expect(doc.chapters[0].html).toContain('data-fragment="注1"')
  expect(doc.chapters[0].html).toContain('data-footnote="true"')
  expect(currentEntry(entries, 0, null)).toBe(entries[0])
})
it('reads prefixed NCX when a nav file is empty and the spine omits its toc pointer', () => {
  const files = epub(
    source + '<item id="nav" properties="nav" href="nav.xhtml"/><item id="legacy" href="toc.ncx"/>',
    ref,
    {
      'OPS/nav.xhtml': '<nav epub:type="toc"></nav>',
      'OPS/toc.ncx':
        '<n:ncx xmlns:n="urn:n"><n:navMap><n:navPoint><n:navLabel><n:text>旧书</n:text></n:navLabel>' +
        '<n:content src="text/book.xhtml"/></n:navPoint></n:navMap></n:ncx>',
      'OPS/Text/Book.xhtml': '<p>章节</p>',
    },
  )
  expect(parseEpub(zipSync(files), 'book').chapters[0].title).toBe('旧书')
})
it('restores only whitelisted publisher typography, never style URLs, network resources or forged attributes', () => {
  const files = epub(source, ref, {
    'OPS/Text/Book.xhtml':
      '<link rel="stylesheet" href="../css/main.css"/><p class="poem" onclick="boom()">诗</p>' +
      '<span style="font-style:italic;background:url(https://tracker.invalid)">小字</span>' +
      '<p data-epub-style="forged">正文<img width="18" src="../icon.png"></p>',
    'OPS/css/main.css':
      'p.poem {color:red;text-align:center; text-indent:0em;font-weight:700;background:url(https://bad.invalid)}',
    'OPS/icon.png': 'abc',
  })
  const html = parseEpub(zipSync(files), 'book').chapters[0].html
  expect(html).toContain('data-epub-style="center flush bold"')
  expect(html).toContain('data-epub-style="italic"')
  expect(html).toContain('data-epub-style="inline-icon"')
  expect(html).not.toMatch(/onclick|boom|tracker|\.invalid|<style| style=|forged|class=|<link/)
})
it('keeps existing chapter numbering when a ZIP contains an empty spine entry and resolves an illustration-only chapter', () => {
  const files = epub(
    source + '<item id="blank" href="empty.xhtml"/><item id="image" href="figure.png"/>',
    '<itemref idref="blank"/>' + ref + '<itemref idref="image"/>',
    {
      'OPS/empty.xhtml': '',
      'OPS/Text/Book.xhtml': '<h1><em>章</em> &amp; 节</h1><p>正文</p>',
      'OPS/figure.png': 'abc',
    },
  )
  const book = prepareEpub(files, 'book')
  expect(book.length).toBe(2)
  expect(book.empty()).toBe(true)
  expect(book.titleAt(0)).toBe('章 & 节')
  expect(book.add(1, false).html).toContain('data:image/png;base64,YWJj')
  expect(book.empty()).toBe(false)
  expect(book.finish().chapters).toHaveLength(0)
  expect(book.add(0).title).toBe('章 & 节')
  expect(book.finish().chapters[0].html).toContain('正文')
})
it('supports malformed books with a manifest but no reading order while ignoring scripts', () => {
  const files = epub(source + '<item id="script" href="test.js"/>', '', {
    'OPS/Text/Book.xhtml': '<p>正文</p>',
    'OPS/test.js': 'alert(1)',
  })
  const doc = parseEpub(zipSync(files), 'book')
  expect(doc.chapters).toEqual([{ title: '第 1 节', html: '<p>正文</p>' }])
  expect(doc.warnings).toHaveLength(1)
})
