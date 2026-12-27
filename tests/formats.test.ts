// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { parseDocument } from '../src/formats'

function read(name: string, body: string | Uint8Array) {
  const bytes = typeof body === 'string' ? strToU8(body) : body
  // jsdom's File does not yet expose the standard Blob.arrayBuffer method.
  return parseDocument(
    Object.assign(new File([], name), { arrayBuffer: async () => Uint8Array.from(bytes).buffer }),
  )
}
function archive(files: Record<string, string>) {
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])))
}

it('decodes TXT, detects Chinese chapters and escapes literal HTML', async () => {
  const text = await read('读本.TXT', '第一章 起点\r\n<script>x()</script>\n第二章 回家\n正文')
  expect(text.chapters.map((c) => c.title)).toEqual(['第一章 起点', '第二章 回家'])
  expect(text.chapters[0].html).toContain('&lt;script&gt;')
  expect((await read('gbk.txt', Uint8Array.of(0xd6, 0xd0, 0xce, 0xc4))).chapters[0].html).toContain('中文')
  expect((await read('utf16.txt', Uint8Array.of(0xff, 0xfe, 0x2d, 0x4e))).chapters[0].html).toContain('中')
  await expect(read('empty.txt', '   \n ')).rejects.toThrow('没有可读取')
})

it('reads Markdown and drops executable markup, network URLs and forged chapter targets', async () => {
  const doc = await read(
    'safe.md',
    '# 一级\n\n**文字**\n\n# 二级\n\n' +
      '![alt](https://tracker.invalid/x)\n\n<p style="background:url(http://tracker.invalid)" onclick="evil()">保留</p>' +
      '<img srcset="https://tracker.invalid/x" src="data:image/svg+xml,abc" onerror="evil()">' +
      '<a href="javascript:evil()" data-chapter="3">链接</a><script>evil()</script><iframe src="https://tracker.invalid"></iframe>',
  )
  expect(doc.chapters).toHaveLength(2)
  expect(doc.chapters[0].html).toContain('<strong>文字</strong>')
  expect(doc.chapters[1].html).toContain('保留')
  expect(doc.chapters[1].html).not.toMatch(/tracker|style=|evil|iframe|data-chapter|<img|<script/)
})

it('honours the EPUB spine, resolves navigation, images and internal links, and never emits remote links', async () => {
  const doc = await read(
    'read.epub',
    archive({
      'META-INF/container.xml': '<container><rootfile full-path="OEBPS/book.opf"/></container>',
      'OEBPS/book.opf':
        '<package xmlns:dc="urn:dc"><metadata><dc:title>旅行</dc:title><dc:creator>小舟</dc:creator>' +
        '</metadata><manifest><item id="pre" href="text/pre.xhtml"/><item id="b" href="text/two.xhtml"/>' +
        '<item id="a" href="text/one.xhtml"/><item id="nav" properties="nav" href="nav.xhtml"/>' +
        '<item id="img" href="art%20work.png" properties="cover-image"/></manifest>' +
        '<spine><itemref idref="pre"/><itemref idref="a"/><itemref idref="b"/></spine></package>',
      'OEBPS/nav.xhtml':
        '<nav epub:type="toc"><a href="text/one.xhtml#t">第一节</a><a href="text/two.xhtml">第二节</a></nav>',
      'OEBPS/text/pre.xhtml': '<svg><image xlink:href="../art%20work.png"/></svg>',
      'OEBPS/text/one.xhtml':
        '<a href="two.xhtml#t">下一节</a><img src="//tracker.invalid/foo.png"><img src="../art%20work.png">',
      'OEBPS/text/two.xhtml': '<p>第二节正文</p>',
      'OEBPS/art work.png': 'abc',
    }),
  )
  expect([doc.title, doc.author]).toEqual(['旅行', '小舟'])
  expect(doc.chapters.map((c) => c.title)).toEqual(['封面', '第一节', '第二节'])
  expect(doc.cover).toBe('data:image/png;base64,YWJj')
  expect(doc.chapters[0].html).toContain(doc.cover)
  expect(doc.chapters[1].html).toContain('data-chapter="2"')
  expect(doc.chapters[1].html).not.toContain('tracker')
  expect(doc.chapters[1].html).toContain(doc.cover)
})

it('extracts FB2 metadata, paragraphs and embedded cover data', async () => {
  const doc = await read(
    'sample.fb2',
    '<FictionBook xmlns:l="urn:links"><description><title-info>' +
      '<author><first-name>A</first-name><last-name>B</last-name></author><book-title>故事</book-title>' +
      '<coverpage><image l:href="#cover"/></coverpage></title-info></description><body>' +
      '<section><title><p>序</p></title><p>&lt;img&gt;<emphasis>摘录</emphasis></p></section></body>' +
      '<binary content-type="image/png" id="cover">YWJj</binary></FictionBook>',
  )
  expect([doc.title, doc.author, doc.cover]).toEqual(['故事', 'A B', 'data:image/png;base64,YWJj'])
  expect(doc.chapters[0].html).toContain('&lt;img&gt;<em>摘录</em>')
})

it('resolves EPUB 2 NCX labels and rejects encrypted chapter content', async () => {
  const files = {
    'META-INF/container.xml': '<container><rootfile full-path="content.opf"/></container>',
    'content.opf':
      '<package><manifest><item id="toc" href="toc.ncx"/><item id="a" href="1.xhtml"/>' +
      '<item id="b" href="2.xhtml"/></manifest><spine toc="toc"><itemref idref="a"/><itemref idref="b"/></spine></package>',
    'toc.ncx':
      '<ncx><navMap><navPoint><navLabel><text>起</text></navLabel><content src="1.xhtml"/>' +
      '</navPoint><navPoint><navLabel><text>承</text></navLabel><content src="2.xhtml#abc"/></navPoint></navMap></ncx>',
    '1.xhtml': '<p>甲。</p>',
    '2.xhtml': '<p>乙。</p>',
  }
  const doc = await read('v2.epub', archive(files))
  expect(doc.chapters.map((c) => c.title)).toEqual(['起', '承'])
  const encrypted = archive({
    ...files,
    'META-INF/encryption.xml': '<encryption><CipherReference URI="1.xhtml"/></encryption>',
  })
  await expect(read('encrypted.epub', encrypted)).rejects.toThrow('加密')
})

it('orders CBZ pages numerically and ignores metadata, hidden files and executable images', async () => {
  const doc = await read(
    '画册.cbz',
    archive({
      'vol/10.png': 'abc',
      'vol/2.jpg': 'xyz',
      'vol/1.svg': '<svg onload="evil()"></svg>',
      '__MACOSX/vol/2.jpg': 'junk',
      'vol/._extra.jpg': 'junk',
      'ComicInfo.xml': '<info/>',
    }),
  )
  expect(doc.chapters).toHaveLength(2)
  expect(doc.cover).toBe('data:image/jpeg;base64,eHl6')
  expect(doc.chapters[0].html).toContain(doc.cover)
  expect(doc.chapters[1].html).toContain('data:image/png;base64,YWJj')
  await expect(read('empty.zip', archive({ 'file.txt': 'hi' }))).rejects.toThrow('压缩包中没有图片')
})

it('converts Word using the browser build of mammoth and preserves core metadata', async () => {
  const doc = await read(
    'sample.docx',
    archive({
      'docProps/core.xml': '<coreProperties><title>报告</title><creator>作者</creator></coreProperties>',
      'word/document.xml':
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:body><w:p><w:r><w:t>一段文字。</w:t></w:r></w:p></w:body></w:document>',
    }),
  )
  expect([doc.title, doc.author]).toEqual(['报告', '作者'])
  expect(doc.chapters[0].html).toContain('<p>一段文字。</p>')
})

it('uses PowerPoint relationship order and reads grouped text, tables and local images', async () => {
  const open = '<p:sld xmlns:p="urn:s" xmlns:r="urn:rel" xmlns:a="urn:a"><p:cSld><p:spTree>'
  const close = '</p:spTree></p:cSld></p:sld>'
  const line = (s: string) => '<a:p><a:r><a:t>' + s + '</a:t></a:r></a:p>'
  const doc = await read(
    'sample.pptx',
    archive({
      'ppt/presentation.xml':
        '<p:presentation xmlns:p="urn:s" xmlns:r="urn:rel"><p:sldIdLst>' +
        '<p:sldId id="300" r:id="b"/><p:sldId id="301" r:id="a"/></p:sldIdLst></p:presentation>',
      'ppt/_rels/presentation.xml.rels':
        '<Relationships><Relationship Id="a" Target="slides/slide1.xml"/>' +
        '<Relationship Id="b" Target="slides/slide2.xml"/></Relationships>',
      'ppt/slides/slide1.xml':
        open +
        '<p:graphicFrame><a:tbl><a:tr><a:tc>' +
        line('&lt;123&gt;') +
        '</a:tc></a:tr></a:tbl></p:graphicFrame>' +
        close,
      'ppt/slides/slide2.xml':
        open +
        '<p:grpSp><p:sp><p:ph type="title"/><p:txBody>' +
        line('首张') +
        '</p:txBody></p:sp></p:grpSp><p:pic><a:blip r:embed="pic"/></p:pic>' +
        close,
      'ppt/slides/_rels/slide2.xml.rels':
        '<Relationships><Relationship Id="pic" Target="../media/photo.jpg"/></Relationships>',
      'ppt/media/photo.jpg': 'abc',
    }),
  )
  expect(doc.layout).toBe('slides')
  expect(doc.chapters).toHaveLength(2)
  expect(doc.chapters[0].title).toBe('首张')
  expect(doc.chapters[0].html).toContain('data:image/jpeg;base64,YWJj')
  expect(doc.chapters[1].html).toContain('<td>&lt;123&gt;</td>')
})
