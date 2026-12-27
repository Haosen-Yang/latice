// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { parseDocument } from '../src/formats'
import { textChapters, autoText, decodeText } from '../src/formats/text'
import { trimStrength } from '../src/pdf/layout'
import { reflowText } from '../src/pdf/reflow'

function documentFile(name: string, files: Record<string, string>) {
  const packed = zipSync(Object.fromEntries(Object.entries(files).map(([key, xml]) => [key, strToU8(xml)])))
  return parseDocument(new File([], name), new Uint8Array(packed).buffer)
}

it('cleanup and custom headings leave source literal, bound long chapters and preserve ideographs', () => {
  const text = '卷一 开篇\n前一行未完，\n第二行\u200b。<script>\n\n卷 ２ 远行\nhello\nworld。\n下一段\n  缩进'
  const options = { ...autoText, headings: 'custom' as const, pattern: '卷#', clean: true, join: true }
  const chapters = textChapters(text, options)
  expect(chapters.map((c) => c.title)).toEqual(['卷一 开篇', '卷 ２ 远行'])
  expect(chapters[0].html).toContain('未完，第二行。&lt;script&gt;')
  expect(chapters[1].html).toContain('hello world。</p><p>下一段</p><p>缩进</p>')
  expect(
    textChapters('a'.repeat(11999) + '𠀀'.repeat(10000), options).every(
      (c) => !/\p{Surrogate}/u.test(c.html),
    ),
  ).toBe(true)
  expect(textChapters('.*一\n任意字符\n.*2', { ...options, pattern: '.*#' })).toHaveLength(2)
  expect(decodeText(Uint8Array.of(0xa4, 0xa4, 0xa4, 0xe5), { ...options, encoding: 'big5' })).toBe('中文')
  expect(decodeText(strToU8('中文预览').slice(0, 11), autoText, true)).toBe('中文预')
})

it('bounded trim only touches detected margins and joins soft PDF wraps', () => {
  expect(trimStrength({ x: 0.1, y: 0.16, width: 0.8, height: 0.7 }, 50)).toEqual({
    x: 0.05,
    y: 0.08,
    width: 0.9,
    height: 0.85,
  })
  expect(reflowText('Heading\nA paragraph printed with a hyphen-\nated word.\nNext page.\n')).toEqual([
    'Heading',
    'A paragraph printed with a hyphenated word.',
    'Next page.',
  ])
  expect(reflowText('古人云，\n山高水长。\n\n天边。')).toEqual(['古人云，山高水长。', '天边。'])
})

it('keeps Word fraction, superscript and literal XML text without executable markup', async () => {
  const t = (v: string) => '<m:r><m:t>' + v + '</m:t></m:r>'
  const doc = await documentFile('math.docx', {
    'word/document.xml':
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body>' +
      '<w:p><w:r><w:t>方程</w:t></w:r><m:oMath><m:f><m:num><m:sSup><m:e>' +
      t('x') +
      '</m:e><m:sup>' +
      t('2') +
      '</m:sup></m:sSup></m:num><m:den>' +
      t('&lt;img src="x" onerror=alert(1)&gt;') +
      '</m:den></m:f></m:oMath></w:p>' +
      '<m:oMathPara><m:oMath><m:rad><m:e>' +
      t('y') +
      '</m:e></m:rad></m:oMath></m:oMathPara></w:body></w:document>',
  })
  const body = document.createElement('div')
  body.innerHTML = doc.chapters[0].html
  expect(body.querySelector('img')).toBeNull()
  expect(body.querySelector('.om-frac sup')?.textContent).toBe('2')
  expect(body.querySelector('.om-root')?.textContent).toBe('y')
  expect(body.textContent).not.toContain('LATICEOM')
})

it('renders bounded PPTX geometry with safe colors and keeps reading order for overlapping slides', async () => {
  const shape = (x: number, color: string) =>
    '<p:sp><p:spPr><a:xfrm><a:off x="' +
    x +
    '" y="50000"/><a:ext cx="4000000" cy="3000000"/></a:xfrm><a:solidFill><a:srgbClr val="' +
    color +
    '"/></a:solidFill></p:spPr><p:txBody><a:p><a:r><a:t>&lt;img onerror=x&gt;</a:t></a:r></a:p></p:txBody></p:sp>'
  const slide = (x: number) =>
    '<p:sld xmlns:p="urn:s" xmlns:a="urn:a"><p:spTree>' +
    shape(0, '112233') +
    shape(x, 'a;url(http://example)') +
    '</p:spTree></p:sld>'
  const doc = await documentFile('talk.pptx', {
    'ppt/presentation.xml':
      '<p:presentation xmlns:p="urn:s" xmlns:r="urn:r"><p:sldIdLst><p:sldId r:id="x"/><p:sldId r:id="y"/></p:sldIdLst><p:sldSz cx="12000000" cy="6800000"/></p:presentation>',
    'ppt/_rels/presentation.xml.rels':
      '<Relationships><Relationship Id="x" Target="slides/x.xml"/><Relationship Id="y" Target="slides/y.xml"/></Relationships>',
    'ppt/slides/x.xml': slide(6000000),
    'ppt/slides/y.xml': slide(1200000),
  })
  expect(doc.chapters[0].slideHtml).toContain('left:50%')
  expect(doc.chapters[0].slideHtml).toContain('#112233')
  expect(doc.chapters[0].slideHtml).not.toMatch(/url\(|<img/)
  expect(doc.chapters[1].slideHtml).toBeUndefined()
  expect(doc.chapters[1].html.match(/&lt;img/g)).toHaveLength(2)
})
