// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { parseEpub } from '../src/formats/ebooks'
import { extractDocument } from '../src/export/convert'
import type { Book, Content } from '../src/library'
const img =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const book: Book = {
  id: 'abc',
  title: '旅途 / 雨 & 书',
  author: '甲 <乙>',
  format: 'HTML',
  added: 0,
  cover: img,
}
const sample: Content = {
  doc: {
    title: '旅途',
    layout: 'flow',
    chapters: [
      {
        title: '甲 & 乙',
        html:
          '<h1>甲 &amp; 乙</h1><p>清晨 <strong>出发</strong>。</p><a data-chapter="1">下一章</a><img src="' +
          img +
          '" alt="封面"><br>',
      },
      {
        title: '文字 <测试>',
        html:
          '<p>车窗外 &lt;script&gt; &amp;</p><img src="' +
          img +
          '"><a data-chapter="0">上一章</a><script>alert(1)</script><img src="https://example.invalid/test.png"><a href="javascript:bad()">保留</a>',
      },
      {
        title: '统计',
        html: '<table><tr><td>一</td><td>二</td></tr><tr><td>甲</td><td>乙</td></tr></table>',
      },
    ],
  },
}
describe('local document extraction', () => {
  it('writes the uncompressed mimetype first, valid XHTML and a re-importable EPUB', async () => {
    const result = await extractDocument(book, sample, { first: 0, last: 2, format: 'epub' })
    expect(result.name).not.toContain('/')
    const bytes = result.bytes
    expect(strFromU8(bytes.slice(30, 38))).toBe('mimetype')
    expect(strFromU8(bytes.slice(38, 58))).toBe('application/epub+zip')
    expect(bytes[8]).toBe(0)
    const archive = unzipSync(bytes)
    expect(Object.keys(archive).filter((f) => f.endsWith('.png'))).toHaveLength(1)
    for (const [key, data] of Object.entries(archive)) {
      if (!/\.(?:xml|opf|xhtml)$/.test(key)) continue
      const markup = strFromU8(data)
      expect(markup).not.toMatch(/javascript:|example\.invalid|<script|data:image|alert\(1\)/)
      expect(
        new DOMParser().parseFromString(markup, 'application/xml').querySelector('parsererror'),
      ).toBeNull()
    }
    const back = parseEpub(bytes, '重开')
    expect(back.title).toBe(book.title)
    expect(back.author).toBe(book.author)
    expect(back.cover).toBe(img)
    expect(back.chapters.map((c) => c.title)).toEqual(sample.doc!.chapters.map((c) => c.title))
    expect(back.chapters[0].html).toContain('data-chapter="1"')
    expect(back.chapters[1].html).toContain(img)
    expect(back.chapters[2].html).toContain('<td>甲</td>')
  })
  it('extracts a range and excludes outbound references', async () => {
    const result = await extractDocument(book, sample, { first: 1, last: 1, format: 'epub' })
    const back = parseEpub(result.bytes, '重开')
    expect(back.chapters).toHaveLength(1)
    expect(back.chapters[0].html).not.toContain('data-chapter')
    expect(back.chapters[0].html).toContain('上一章')
    expect(back.chapters[0].html).not.toContain('出发')
  })
  it('preserves rows, headings and paragraph breaks and escapes Markdown input', async () => {
    const result = await extractDocument(book, sample, { first: 0, last: 2, format: 'md' })
    const md = strFromU8(result.bytes)
    expect(md).toContain('**出发**')
    expect(md).toContain('| 甲 | 乙 |')
    expect(md).toContain(img)
    expect(md).not.toMatch(/javascript:|alert\(1\)|<script>|example\.invalid/)
    const txt = strFromU8((await extractDocument(book, sample, { first: 0, last: 2, format: 'txt' })).bytes)
    expect(txt.match(/甲 & 乙/g)).toHaveLength(1)
    expect(txt).toContain('甲\t乙')
    expect(txt).not.toContain('data:image')
  })
  it('uses only the selected PDF text pages, handles scans, cancellation and invalid ranges', async () => {
    const calls: number[] = []
    const pdf = {
      pdf: {
        count: 8,
        text: async (i: number) => {
          calls.push(i)
          return i === 3 ? '太阳升起。' : ''
        },
      },
    } as Content
    const result = await extractDocument(book, pdf, { first: 2, last: 3, format: 'txt' })
    expect(calls).toEqual([2, 3])
    expect(result.skipped).toBe(1)
    expect(strFromU8(result.bytes)).toContain('第 4 页\n\n太阳升起。')
    await expect(extractDocument(book, pdf, { first: 1, last: 1, format: 'md' })).rejects.toThrow('文字层')
    await expect(extractDocument(book, pdf, { first: 5, last: 3, format: 'epub' })).rejects.toThrow('范围')
    const controller = new AbortController()
    await expect(
      extractDocument(book, pdf, { first: 1, last: 4, format: 'md' }, controller.signal, () =>
        controller.abort(),
      ),
    ).rejects.toThrow()
  })
})
