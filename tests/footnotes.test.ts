// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { parseEpub } from '../src/formats/ebooks'
import { openMobileEpub } from '../src/formats/lazy-epub'
import { footnotePreview } from '../src/footnotes'
import type { ParsedDocument } from '../src/formats/common'

function epub(text: string, notes = '', inSpine = true) {
  const files = {
    'META-INF/container.xml': '<container><rootfile full-path="OPS/content.opf"/></container>',
    'OPS/content.opf':
      '<package><manifest><item id="body" href="book.xhtml"/><item id="notes" href="Notes.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="body"/>' +
      (inSpine ? '<itemref idref="notes"/>' : '') +
      '</spine></package>',
    'OPS/book.xhtml': text,
    'OPS/Notes.xhtml': notes || '<p>注释</p>',
  }
  return Object.fromEntries(Object.entries(files).map(([path, html]) => [path, strToU8(html)]))
}
function references(doc: ParsedDocument) {
  const root = document.createElement('div')
  root.innerHTML = doc.chapters[0].html
  return [...root.querySelectorAll<HTMLElement>('a')]
}

it('keeps the note number, multiple paragraphs and typography while excluding return links, adjacent notes and remote content', () => {
  const doc = parseEpub(
    zipSync(
      epub(
        '<p>内容<a id="src" role="doc-noteref" href="Notes.xhtml#%E7%94%B2"><sup>〔三〕</sup></a></p>',
        '<section role="doc-endnotes"><ol><li id="甲"><p><a epub:type="backlink" href="book.xhtml#src">原文</a><b>第一段</b></p><p><em>第二段</em> <a href="book.xhtml#src">↩</a><img src="https://remote.invalid/image" alt="图片"><script>秘密</script></p></li><li id="乙">下一条</li></ol></section>',
      ),
    ),
    'test',
  )
  const note = footnotePreview(doc, references(doc)[0], 0)!
  expect(note.label).toBe('三')
  expect(note.dest).toMatchObject({ chapter: 1, anchor: '甲' })
  expect(note.html).toContain('<b>第一段</b>')
  expect(note.html).toContain('<em>第二段</em>')
  expect(note.html).toContain('图片')
  expect(note.html).not.toMatch(/<a |http|原文|秘密|↩|下一条|data-book-id/)
})

it('reads manifest-only notes lazily without adding chapters, changing text offsets or persisting generated links', () => {
  const files = epub(
    '<p>甲<a role="doc-noteref" aria-label="注 ⑦" href="notes.xhtml#n7"></a>乙</p>',
    '<aside id="n7" epub:type="footnote"><p>注释的第一段</p><p>第二段<a role="doc-backlink" href="book.xhtml#src">返回上文</a></p></aside>',
    false,
  )
  for (const doc of [openMobileEpub(files, 'test'), parseEpub(zipSync(files), 'test')]) {
    expect(doc.chapters).toHaveLength(1)
    const [a] = references(doc)
    expect(a.parentNode?.textContent).toBe('甲乙')
    expect(a.dataset.noteLabel).toBe('⑦')
    expect(a.dataset.chapter).toBeUndefined()
    expect(a.dataset.noteFile).toBe('0')
    const note = footnotePreview(doc, a, 0)!
    expect(note.label).toBe('⑦')
    expect(note.dest).toBeUndefined()
    expect(note.html).toContain('<p>第二段</p>')
    expect(note.html).not.toContain('返回上文')
    expect(doc.chapters[0].html).not.toContain('注释的第一段')
  }
})

it('handles empty local anchors, strips numeric return links, stops before the following note and preserves normal navigation', () => {
  const doc = parseEpub(
    zipSync(
      epub(
        '<p><a href="#fn:12" id="here"></a><a href="#plain">正常跳转</a></p><h2 id="plain">正文</h2>' +
          '<a id="fn:12"></a><p><a href="#here">12</a>第一行</p><p>补充</p><a name="fn:13"></a><p>下一条</p>',
      ),
    ),
    'test',
  )
  const [a, plain] = references(doc)
  const note = footnotePreview(doc, a, 0)!
  expect(a.dataset.noteLabel).toBe('12')
  expect(note.html).toBe('<p>第一行</p><p>补充</p>')
  expect(footnotePreview(doc, plain, 0)).toBeUndefined()
})

it('retains a complete final entry and handles an anchor placed before a note container', () => {
  const doc = openMobileEpub(
    epub(
      '<a role="doc-noteref" href="notes.xhtml#first">①</a><a href="notes.xhtml#second">②</a>',
      '<a id="first"></a><aside epub:type="footnote"><p>注一</p><p>详解</p></aside>' +
        '<p id="second">末注</p><p>末注续段</p>',
      false,
    ),
    'test',
  )
  const [first, second] = references(doc)
  expect(footnotePreview(doc, first, 0)?.html).toContain('<p>注一</p><p>详解</p>')
  expect(footnotePreview(doc, second, 0)?.html).toContain('<p>末注</p><p>末注续段</p>')
})

it('infers semantic bodies and ignores forged note flags or unsafe URLs in imported HTML', () => {
  const doc = parseEpub(
    zipSync(
      epub(
        '<a href="#ordinary" data-footnote="true" data-note-file="0" data-note-label="999">普通</a><p id="ordinary" data-note-body="true">内容</p>' +
          '<a href="#a" title="注释 1">[1]</a><section role="doc-footnote" id="a"><p>注解</p><p>第二行<a href="javascript:alert(1)">文字</a></p></section>' +
          '<a href="https://remote.invalid/notes.xhtml#fn1" role="doc-noteref">外部</a>',
      ),
    ),
    'test',
  )
  const [plain, a] = references(doc)
  expect(references(doc)).toHaveLength(2)
  expect(plain.dataset.noteFile).toBeUndefined()
  expect(plain.dataset.noteLabel).toBeUndefined()
  expect(footnotePreview(doc, plain, 0)).toBeUndefined()
  expect(footnotePreview(doc, a, 0)?.html).toContain('第二行文字')
  expect(doc.chapters[0].html).not.toMatch(/javascript|https?:|alert\(/)
})
