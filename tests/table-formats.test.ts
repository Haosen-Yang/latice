// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { parseTable } from '../src/formats/tables'
function cells(html: string) {
  const root = document.createElement('div')
  root.innerHTML = html
  return [...root.querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('td')].map((td) => td.textContent),
  )
}
it.each([';', '\t', '|'])('识别 CSV 导出中的分隔符 %s 并忽略引号里的标点和换行', (sep) => {
  const data = ['书名', '注释', '册数'].join(sep) + '\r\n' + ['古籍', '"含,;|\t\n换行"', '3'].join(sep)
  const sheet = parseTable(strToU8(data), '古籍', 'csv')
  expect(cells(sheet.chapters[0].html)).toEqual([
    ['书名', '注释', '册数'],
    ['古籍', '含,;|\t\n换行', '3'],
  ])
})
it.each([false, true])('工作表读取常用日期、时刻与百分比格式，不运算公式。1904 日历 %s', (use1904) => {
  const xml = (name: string) => strToU8(name)
  const bytes = zipSync({
    'xl/workbook.xml': xml(
      '<workbook xmlns:r="urn:r"><workbookPr date1904="' +
        Number(use1904) +
        '"/><sheets><sheet name="记录" r:id="x"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': xml(
      '<Relationships><Relationship Id="x" Target="worksheets/data.xml"/></Relationships>',
    ),
    'xl/styles.xml': xml(
      '<styleSheet><numFmts><numFmt numFmtId="166" formatCode="yyyy-mm-dd hh:mm:ss"/></numFmts><cellXfs><xf/><xf numFmtId="14"/><xf numFmtId="10"/><xf numFmtId="166"/><xf numFmtId="46"/></cellXfs></styleSheet>',
    ),
    'xl/worksheets/data.xml': xml(
      '<worksheet><sheetData><row><c s="1"><v>60</v></c><c s="2"><f>10/80</f><v>0.125</v></c><c s="3"><v>61.75</v></c><c s="4"><v>1.25</v></c><c><f>NO()</f></c></row></sheetData></worksheet>',
    ),
  })
  expect(cells(parseTable(bytes, '记录', 'xlsx').chapters[0].html)[0]).toEqual([
    use1904 ? '1904-03-01' : '1900-02-29',
    '12.50%',
    use1904 ? '1904-03-02 18:00:00' : '1900-03-01 18:00:00',
    '30:00:00',
    '（未缓存）',
  ])
})
