// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { parseDocument } from '../src/formats'
import { wordOutline } from '../src/formats/word-outline'
import { chartPreview } from '../src/formats/chart-preview'
import type { PdfBook } from '../src/pdf'
import { pointers, paperPage, paperIndex, scanPaper } from '../src/pdf/paper'
import { internalLinks, destination } from '../src/pdf/InternalLinks'
import { readingPage } from '../src/pdf/reading-order'
import { scanTilt, scanTones } from '../src/pdf/enhance'

const read = (name: string, files: Record<string, string>) =>
  parseDocument(
    new File([], name),
    Uint8Array.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))))
      .buffer,
  )
const chart =
  '<c:chartSpace xmlns:c="urn:c"><c:chart><c:title><c:t>&lt;text&gt; Rainfall</c:t></c:title><c:plotArea><c:barChart><c:barDir val="col"/><c:ser><c:tx><c:v>Rain</c:v></c:tx><c:cat><c:pt idx="0"><c:v>May</c:v></c:pt><c:pt idx="1"><c:v>June</c:v></c:pt></c:cat><c:val><c:pt idx="0"><c:v>20</c:v></c:pt><c:pt idx="1"><c:v>45</c:v></c:pt></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>'

it('中文图表与英文章节标号可对应；相邻数字范围有上限', () => {
  const rows = paperPage(
    '图 2-1　试验台架\n表3.1 观测结果\nFigure 4: Rain\nTable IV. Cost\n图4显示了不同参数',
    5,
  )
  expect(rows.entries.map((e) => e.code)).toEqual(['figure:2-1', 'table:3.1', 'figure:4', 'table:iv'])
  const hits = pointers('请参见圖2-1，表3.1 和 Table IV [2,4–6]。')
  expect(hits.map((h) => h.codes[0])).toEqual(['figure:2-1', 'table:3.1', 'table:iv', 'reference:2'])
  expect(hits.at(-1)?.codes).toEqual(['reference:2', 'reference:4', 'reference:5', 'reference:6'])
  expect(pointers('不可信范围 [1-9999]')[0].codes).toHaveLength(1)
})
it('跨页参考文献、DOI、附录与普通列表分开', () => {
  const a = paperPage('1. 先查资料\n参考文献\n[1] 张某. 测试题名\n来源，2017年。', 2)
  expect(a.entries).toHaveLength(1)
  expect(a.entries[0].title).toContain('测试题名 来源')
  const b = paperPage('2. Wu. Wind\nDOI:10.2244/ab.cd.\n附录 A\n3. 收尾', 3, a.references)
  expect(b.entries.map((e) => e.code)).toEqual(['reference:2', 'doi:10.2244/ab.cd'])
  expect(b.references).toBe(false)
})
it('论文索引中止后从断点继续；OCR 校订后清除旧缓存；坏页不影响其他页', async () => {
  const controller = new AbortController()
  const readingText = vi.fn(async (n: number) => {
    if (n === 1) throw Error('坏页')
    return n === 2 ? '' : '图1 样本分布'
  })
  const book = { count: 4, readingText } as unknown as PdfBook
  const data = paperIndex(book)
  await scanPaper(book, data, controller.signal, () => controller.abort())
  expect(data.next).toBe(1)
  await scanPaper(book, data, new AbortController().signal, () => {})
  expect(data).toMatchObject({ next: 4, empty: 1, skipped: 1 })
  expect(readingText).toHaveBeenCalledTimes(4)
  expect(paperIndex(book)).toBe(data)
  book.corrections = new Map([[2, '图表']])
  expect(paperIndex(book)).not.toBe(data)
})
it('原版热点只接受当前 PDF 目标，拒绝外链、脚本和整页遮挡', async () => {
  const link = { subtype: 'Link', rect: [100, 300, 150, 310], dest: [1, 'Fit'] }
  const doc = {
    numPages: 3,
    getPage: async () => ({
      getViewport: () => ({ width: 200, height: 400, convertToViewportRectangle: (a: number[]) => a }),
      getAnnotations: async () => [
        link,
        { ...link, url: 'https://example.invalid/' },
        { ...link, actions: { X: 'bad' } },
        { ...link, rect: [0, 0, 200, 400] },
      ],
    }),
    getDestination: async () => [{ num: 2, gen: 0 }, 'Fit'],
    getPageIndex: async () => 2,
  } as unknown as PdfBook['document']
  const hits = await internalLinks(doc, 0)
  expect(hits).toHaveLength(1)
  expect(hits[0]).toMatchObject({ left: 0.5, top: 0.75, width: 0.25 })
  expect(await destination(doc, hits[0].dest)).toBe(1)
  expect(await destination(doc, 'heading')).toBe(2)
  expect(await destination(doc, [99])).toBeUndefined()
})
it('长通栏摘要不阻碍正文双栏识别，保持原文流坐标', () => {
  const run = (str: string, x: number, y: number, width: number) => ({
    str,
    width,
    height: 11,
    transform: [11, 0, 0, 11, x, y],
    dir: 'ltr',
    hasEOL: true,
  })
  const items = Array.from({ length: 14 }, (_, i) => run('摘要的第' + i + '行', 20, 12 + i * 15, 500))
  for (let i = 0; i < 8; i++)
    items.push(
      run('左栏第' + i + '行内容', 20, 310 + i * 15, 228),
      run('右栏第' + i + '行内容', 284, 310 + i * 15, 227),
    )
  const page = readingPage(items, [1, 0, 0, 1, 0, 0])
  expect(page.columns).toBe(2)
  expect(page.source.indexOf('右栏第0行')).toBeLessThan(page.source.indexOf('左栏第7行'))
  expect(page.text.indexOf('右栏第0行')).toBeGreaterThan(page.text.indexOf('左栏第7行'))
  expect(page.text.indexOf('摘要的第13行')).toBeLessThan(page.text.indexOf('左栏第0行'))
})
it('淡字图像增强识别亮度范围与基线偏角，空白图不盲目旋转', () => {
  const w = 400,
    h = 350
  const pixels = new Uint8ClampedArray(w * h * 4).fill(235)
  expect(scanTilt(pixels, w, h)).toBe(0)
  for (let y = 42; y < 300; y += 16)
    for (let x = 45; x < 354; x++)
      for (let d = 0; d < 3; d++) {
        const row = y + d + Math.round(Math.tan((2 * Math.PI) / 180) * x)
        pixels.fill(125, (row * w + x) * 4, (row * w + x + 1) * 4)
      }
  expect(scanTones(pixels)).toEqual({ dark: 125, light: 235 })
  expect(scanTilt(pixels, w, h)).toBeCloseTo(-2, 1)
})
it('Word 多级标题使用局部锚点，不重分章也不改已有标题编号', () => {
  const chapters = [
    { title: '卷一', html: '<h1>卷一</h1><h2 data-book-id="authored">一节</h2><h3>一目</h3>' },
  ]
  const toc = wordOutline(chapters)
  expect(toc?.map((e) => [e.depth, e.page])).toEqual([
    [0, 0],
    [1, 0],
    [2, 0],
  ])
  expect(toc?.[1].anchor).toBe('authored')
  expect(chapters[0].html).toContain('data-book-id="word-heading-0-2"')
})
it('DOCX 公式上下限与图表锚点在原文显示，图表链接指向同文档数据表', async () => {
  const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const doc = await read('论文.docx', {
    'word/document.xml':
      '<w:document xmlns:w="' +
      word +
      '" xmlns:r="' +
      rel +
      '"><w:body>' +
      '<w:p><m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:limLow><m:e><m:r><m:t>lim</m:t></m:r></m:e><m:lim><m:r><m:t>n→∞</m:t></m:r></m:lim></m:limLow></m:oMath></w:p>' +
      '<w:p><w:r><w:drawing><c:chart xmlns:c="urn:c" r:id="c"/></w:drawing></w:r></w:p></w:body></w:document>',
    'word/_rels/document.xml.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="c" Type="' +
      rel +
      '/chart" Target="charts/chart1.xml"/></Relationships>',
    'word/charts/chart1.xml': chart,
  })
  expect(doc.chapters[0].html).toContain('om-limit')
  expect(doc.chapters[0].html).toContain('data-chapter="1" data-fragment="word-chart-0"')
  expect(doc.chapters[1].html).toContain('data-book-id="word-chart-0"')
  expect(doc.chapters[1].html).toContain('June')
})
it('带数据缓存的柱状图生成可放大本地图片，堆叠或缺值时保留表格路径', () => {
  const draw = (s: string) => chartPreview(new DOMParser().parseFromString(s, 'application/xml'))
  const rendered = draw(chart)
  expect(rendered).toContain('data:image/svg+xml')
  expect(decodeURIComponent(rendered!)).toContain('&lt;text&gt; Rainfall')
  expect(draw(chart.replace('val="col"/>', 'val="col"/><c:grouping val="stacked"/>'))).toBeUndefined()
  expect(draw(chart.replace('>45<', '>NaN<'))).toBeUndefined()
})
it('幻灯片内链按演示顺序定位，不能将外站伪装成文件内跳转', async () => {
  const slide =
    '<p:sld xmlns:p="urn:s" xmlns:a="urn:a" xmlns:r="urn:r"><p:spTree><p:sp><p:spPr><a:xfrm><a:off x="100000" y="200000"/><a:ext cx="4000000" cy="3000000"/></a:xfrm></p:spPr><p:txBody><a:p><a:r><a:rPr><a:hlinkClick r:id="j"/></a:rPr><a:t>下一页</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:sld>'
  const doc = await read('讲义.pptx', {
    'ppt/presentation.xml':
      '<p:presentation xmlns:p="urn:s" xmlns:r="urn:r"><p:sldIdLst><p:sldId r:id="x"/><p:sldId r:id="y"/></p:sldIdLst><p:sldSz cx="12000000" cy="6800000"/></p:presentation>',
    'ppt/_rels/presentation.xml.rels':
      '<Relationships><Relationship Id="x" Target="slides/x.xml"/><Relationship Id="y" Target="slides/y.xml"/></Relationships>',
    'ppt/slides/x.xml': slide,
    'ppt/slides/y.xml': slide,
    'ppt/slides/_rels/x.xml.rels': '<Relationships><Relationship Id="j" Target="y.xml"/></Relationships>',
    'ppt/slides/_rels/y.xml.rels':
      '<Relationships><Relationship Id="j" Target="x.xml" TargetMode="External"/></Relationships>',
  })
  expect(doc.chapters[0].html).toContain('data-chapter="1"')
  expect(doc.chapters[0].slideHtml).toContain('data-chapter="1"')
  expect(doc.chapters[1].html).not.toContain('data-chapter')
})
