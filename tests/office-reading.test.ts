// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { parseDocument } from '../src/formats'
import { footnotePreview } from '../src/footnotes'
import { htmlChapters } from '../src/formats/markup'
import { scanRegions } from '../src/pdf/scan'

const read = (name: string, files: Record<string, string>) =>
  parseDocument(
    new File([], name),
    Uint8Array.from(
      zipSync(Object.fromEntries(Object.entries(files).map(([key, value]) => [key, strToU8(value)]))),
    ).buffer,
  )
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

it('DOCX 高亮与跨章脚注可回看，外部关系不成为可点击网址', async () => {
  const doc = await read('文章.docx', {
    'word/document.xml':
      '<w:document xmlns:w="' +
      word +
      '" xmlns:r="' +
      rel +
      '"><w:body>' +
      '<w:p><w:pPr><w:pStyle w:val="head"/></w:pPr><w:r><w:t>第一章</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:highlight w:val="yellow"/></w:rPr><w:t>正文</w:t></w:r><w:r><w:footnoteReference w:id="3"/></w:r></w:p>' +
      '<w:p><w:pPr><w:pStyle w:val="head"/></w:pPr><w:r><w:t>第二章</w:t></w:r></w:p>' +
      '<w:p><w:hyperlink r:id="outside"><w:r><w:t>链接文字</w:t></w:r></w:hyperlink></w:p>' +
      '</w:body></w:document>',
    'word/_rels/document.xml.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="n" Type="' +
      rel +
      '/footnotes" Target="footnotes.xml"/>' +
      '<Relationship Id="s" Type="' +
      rel +
      '/styles" Target="styles.xml"/>' +
      '<Relationship Id="outside" Type="' +
      rel +
      '/hyperlink" TargetMode="External" Target="https://example.org/unsafe"/></Relationships>',
    'word/footnotes.xml':
      '<w:footnotes xmlns:w="' +
      word +
      '"><w:footnote w:id="3"><w:p><w:r><w:t>注释的文字。</w:t></w:r></w:p></w:footnote></w:footnotes>',
    'word/styles.xml':
      '<w:styles xmlns:w="' +
      word +
      '"><w:style w:type="paragraph" w:styleId="head"><w:name w:val="標題1"/></w:style></w:styles>',
  })
  expect(doc.chapters.map((c) => c.title)).toEqual(['第一章', '第二章'])
  expect(doc.chapters[0].html).toContain('<mark>正文</mark>')
  expect(doc.chapters[1].html).not.toContain('example.org')
  const root = document.createElement('div')
  root.innerHTML = doc.chapters[0].html
  const target = root.querySelector<HTMLElement>('a[data-footnote]')!
  expect(target?.dataset.chapter).toBe('1')
  expect(footnotePreview(doc, target, 0)?.html).toContain('注释的文字。')
})
it('本地 HTML 目录只解析文档内的锚点', () => {
  const chapters = htmlChapters(
    '<a href="#p">目录</a><a href="#missing">未找到</a><a href="https://example.org/#p">外部</a><h1 id="p">题目</h1><p>正文</p>',
    '引言',
  )
  expect(chapters[0].html).toContain('data-chapter="1"')
  expect(chapters[0].html).not.toMatch(/missing|example.org|href=/)
  expect(chapters[1].html).toContain('data-book-id="p"')
})
it('PPTX 中演讲者备注与正文分开，不混入搜索、朗读与 AI 来源', async () => {
  const doc = await read('演讲.pptx', {
    'ppt/presentation.xml':
      '<p:presentation xmlns:p="urn:s" xmlns:r="urn:r"><p:sldIdLst><p:sldId id="1" r:id="s"/></p:sldIdLst></p:presentation>',
    'ppt/_rels/presentation.xml.rels':
      '<Relationships><Relationship Id="s" Target="slides/slide1.xml"/></Relationships>',
    'ppt/slides/slide1.xml':
      '<p:sld xmlns:p="urn:s" xmlns:a="urn:a"><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>页面文字</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:sld>',
    'ppt/slides/_rels/slide1.xml.rels':
      '<Relationships><Relationship Id="notes" Target="../notesSlides/notesSlide1.xml"/></Relationships>',
    'ppt/notesSlides/notesSlide1.xml':
      '<p:notes xmlns:p="urn:s" xmlns:a="urn:a">' +
      '<p:sp><p:ph type="body"/><p:txBody><a:p><a:r><a:t>演讲者私有注释</a:t></a:r></a:p></p:txBody></p:sp>' +
      '<p:sp><p:ph type="sldNum"/><p:txBody><a:p><a:r><a:t>1</a:t></a:r></a:p></p:txBody></p:sp></p:notes>',
  })
  expect(doc.chapters[0].speakerNotes).toBe('演讲者私有注释')
  expect(doc.chapters[0].title).toBe('页面文字')
  expect(doc.chapters[0].html).not.toContain('私有')
})
it.each([2, 3] as const)('扫描件按 %i 栏顺序切出跨栏页眉与页脚，所有像素严格覆盖一次', (count) => {
  const w = 300,
    h = 450
  const source = new Uint8ClampedArray(w * h * 4).fill(255)
  for (let y = 10; y < 445; y += 10)
    for (let x = 15; x < 285; x++) {
      const heading = y === 10 || y === 440
      const gap = count === 2 ? x > 154 && x < 174 : (x > 95 && x < 105) || (x > 195 && x < 205)
      if (heading || !gap) source[(y * w + x) * 4] = 0
    }
  const parts = scanRegions(source, w, h, count)
  expect(parts.length).toBe(count + 2)
  expect(parts[1].width).toBeCloseTo(count === 2 ? 164 : 100, 0)
  expect(parts[0].width).toBe(w)
  expect(parts.at(-1)!.width).toBe(w)
  const coverage = new Uint8Array(w * h)
  for (const { top, left, width, height } of parts)
    for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) coverage[y * w + x]++
  expect(coverage.every((v) => v === 1)).toBe(true)
})
