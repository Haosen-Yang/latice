// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { parseTable } from '../src/formats/tables'
function matrix(html: string) {
  const node = document.createElement('div')
  node.innerHTML = html
  return [...node.querySelectorAll('tr')].map((row) => [...row.cells].map((c) => c.textContent))
}
it('decodes multiline CSV, separator declarations, escaped quotes and literal markup', () => {
  const csv = parseTable(
    strToU8('sep=;\r\n姓名;内容;\r\n甲;"第一行\n""第二行""";<script>\r\n'),
    '随笔',
    'csv',
  ).chapters
  expect(matrix(csv[0].html)).toEqual([
    ['', 'A', 'B', 'C'],
    ['1', '姓名', '内容', ''],
    ['2', '甲', '第一行\n"第二行"', '<script>'],
  ])
  expect(csv[0].html).not.toContain('<script>')
  expect(() => parseTable(strToU8('"abc'), 'a', 'csv')).toThrow('引号')
})
it('preserves TSV tabs and row labels across chapters', () => {
  const doc = parseTable(strToU8('甲\t乙\n'.repeat(260)), '甲', 'tsv')
  expect(doc.chapters).toHaveLength(2)
  expect(matrix(doc.chapters[1].html)[1]).toEqual(['251', '甲', '乙'])
})
it('reads workbook order, hidden sheets, sparse columns, shared strings, boolean and formula cache safely', () => {
  const book = zipSync({
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="urn:r"><sheets><sheet name="账单" r:id="a"/><sheet state="hidden" name="隐私" r:id="a"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="a" Target="worksheets/second.xml"/></Relationships>',
    ),
    'xl/sharedStrings.xml': strToU8('<sst><si><r><t>北</t></r><r><t>京</t></r></si></sst>'),
    'xl/worksheets/second.xml': strToU8(
      '<worksheet><sheetData><row r="9"><c r="A9" t="s"><v>0</v></c><c r="C9" t="b"><v>1</v></c><c r="D9"><f>1+2</f><v>3</v></c><c r="E9" t="inlineStr"><is><t>&lt;img&gt;</t></is></c></row></sheetData></worksheet>',
    ),
  })
  const doc = parseTable(book, '表格', 'xlsx')
  expect(doc.chapters.map((c) => c.title)).toEqual(['账单'])
  expect(matrix(doc.chapters[0].html)[1]).toEqual(['9', '北京', '', 'TRUE', '3', '<img>'])
})
