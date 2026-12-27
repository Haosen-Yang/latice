// @vitest-environment jsdom
import { strToU8, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { parseOpenDocument } from '../src/formats/open-document'

function odf(body: string) {
  return zipSync({
    'content.xml': strToU8(`<office:document-content xmlns:office="urn:office" xmlns:t="urn:text"
      xmlns:d="urn:drawing" xmlns:tab="urn:table" xmlns:xlink="urn:xlink"
      xmlns:style="urn:style" xmlns:fo="urn:fo" xmlns:p="urn:presentation">
      <office:automatic-styles><style:style style:name="B">
      <style:text-properties fo:font-weight="bold"/></style:style></office:automatic-styles>
      <office:body>${body}</office:body></office:document-content>`),
    'meta.xml': strToU8('<meta><title>古诗选</title><initial-creator>编者</initial-creator></meta>'),
    'Pictures/a b.png': strToU8('abc'),
  })
}

it('ODT splits headings, keeps rich text and local images, strips external links and scripts', () => {
  const bytes = odf(`<office:text>
    <t:h t:outline-level="1">第一章</t:h>
    <t:p>文字<t:line-break/><t:span t:style-name="B">强调</t:span> &lt;script&gt;</t:p>
    <t:p><d:frame><d:image xlink:href="./Pictures/a%20b.png"/></d:frame></t:p>
    <t:h t:outline-level="1">第二章</t:h>
    <t:list><t:list-item><t:p><t:a xlink:href="javascript:unsafe()">第二段</t:a></t:p></t:list-item></t:list>
    <d:frame><d:image xlink:href="https://example.invalid/p.png"/></d:frame>
    <office:annotation><t:p>隐藏注释</t:p></office:annotation>
    </office:text>`)
  const doc = parseOpenDocument(bytes, 'sample', 'odt')
  expect([doc.title, doc.author, doc.layout]).toEqual(['古诗选', '编者', 'flow'])
  expect(doc.chapters.map((c) => c.title)).toEqual(['第一章', '第二章'])
  expect(doc.chapters[0].html).toContain('文字<br><strong>强调</strong> &lt;script&gt;')
  expect(doc.chapters[0].html).toContain('data:image/png;base64,YWJj')
  expect(doc.chapters[1].html).toContain('<li><p>第二段</p></li>')
  expect(doc.chapters[1].html).not.toMatch(/unsafe|https|script|隐藏注释/)
  expect(doc.warnings).toHaveLength(1)
})

it('ODP keeps page order, title, table, empty pages and skips speaker notes', () => {
  const bytes = odf(`<office:presentation>
   <d:page d:name="page1"><d:frame p:class="title"><d:text-box><t:p>主题</t:p></d:text-box></d:frame>
     <d:frame><tab:table><tab:table-row><tab:table-cell tab:number-columns-spanned="2">
       <t:p>甲 &amp; 乙</t:p></tab:table-cell></tab:table-row></tab:table></d:frame>
     <p:notes><d:frame><t:p>演讲提示</t:p></d:frame></p:notes>
   </d:page>
   <d:page d:name="空白页"/>
   <d:page><d:frame><d:image xlink:href="Pictures/a%20b.png"/></d:frame>
     <p:notes><d:frame><t:p>演讲提示</t:p></d:frame></p:notes></d:page>
 </office:presentation>`)
  const doc = parseOpenDocument(bytes, 'slide', 'odp')
  expect(doc.layout).toBe('slides')
  expect(doc.chapters.map((c) => c.title)).toEqual(['主题', '空白页', '第 3 页'])
  expect(doc.chapters[0].html).toContain('<td colspan="2"><p>甲 &amp; 乙</p></td>')
  expect(doc.chapters[0].html).not.toContain('演讲提示')
  expect(doc.chapters[2].html).toContain('data:image/png;base64,YWJj')
})

it('rejects empty and mismatched OpenDocument packages', () => {
  expect(() => parseOpenDocument(odf('<office:text/>'), 'empty', 'odt')).toThrow('没有可读取')
  expect(() => parseOpenDocument(odf('<office:text/>'), 'mismatch', 'odp')).toThrow('ODP')
  expect(() => parseOpenDocument(zipSync({}), 'broken', 'odt')).toThrow('content.xml')
})
