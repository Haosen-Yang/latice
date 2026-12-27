// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { strToU8 } from 'fflate'
import { openMobileEpub } from '../src/formats/lazy-epub'
import { forgetDocument, recentDocument, rememberDocument } from '../src/reading-cache'
import { parseDocument } from '../src/formats'

function archive(parts: string[]) {
  const manifest = parts.map((_, i) => '<item id="ch' + i + '" href="' + i + '.xhtml"/>').join('')
  const spine = parts.map((_, i) => '<itemref idref="ch' + i + '"/>').join('')
  return {
    'META-INF/container.xml': strToU8('<container><rootfile full-path="content.opf"/></container>'),
    'content.opf': strToU8(
      '<package><manifest>' + manifest + '</manifest><spine>' + spine + '</spine></package>',
    ),
    ...Object.fromEntries(parts.map((html, i) => [i + '.xhtml', strToU8(html)])),
  }
}

it('opens the saved chapter first and only sanitises chapters as needed, including after eviction', () => {
  const create = vi.spyOn(DOMImplementation.prototype, 'createHTMLDocument')
  try {
    const chapters = Array.from(
      { length: 22 },
      (_, i) => '<h1>章节' + i + '</h1><p onclick="evil()">正文' + i + '</p>',
    )
    const doc = openMobileEpub(archive(chapters), '例书', 18)
    expect(doc.chapters[18].html).toContain('正文18')
    rememberDocument('test', doc)
    expect(recentDocument('test')?.chapters.map((c) => c.title)).toEqual(chapters.map((_, i) => '章节' + i))
    expect(create).toHaveBeenCalledTimes(1)
    for (const [i, c] of doc.chapters.entries()) {
      expect(c.html).toContain('正文' + i)
      expect(c.html).not.toMatch(/evil|onclick/)
    }
    expect(doc.chapters[0].html).toContain('正文0')
    expect(doc.chapters[0].html).not.toContain('onclick')
  } finally {
    forgetDocument('test')
    create.mockRestore()
  }
})
it('preserves blank front matter and rejects a book with no readable chapter', () => {
  const doc = openMobileEpub(archive(['<body/>', '<p>文章</p>']), '例书')
  expect(doc.chapters).toHaveLength(2)
  expect(doc.chapters[1].html).toContain('文章')
  expect(() => openMobileEpub(archive(['<body/>', '<script>0</script>']), '例书')).toThrow('没有可读取的章节')
})
it('uses bytes already read for import', async () => {
  const read = vi.fn()
  const file = Object.assign(new File([], '海边.txt'), { arrayBuffer: read })
  const doc = await parseDocument(file, Uint8Array.from(strToU8('海边有光')).buffer)
  expect(doc.chapters[0].html).toContain('海边有光')
  expect(read).not.toHaveBeenCalled()
})
