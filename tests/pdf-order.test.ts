import { expect, it } from 'vitest'
import { readingPage, sourceText } from '../src/pdf/reading-order'

const viewport = [1, 0, 0, -1, 0, 792]
const run = (str: string, x: number, y: number, width = 200) => ({
  str,
  width,
  height: 11,
  transform: [11, 0, 0, 11, x, 792 - y],
  dir: 'ltr',
  hasEOL: true,
})
function columns(count: number) {
  const rows = [run('A headline spanning the page', 20, 30, 540)]
  for (let line = 1; line <= 7; line++)
    for (let col = 0; col < count; col++)
      rows.push(
        run(
          ['左', '中', '右'][col] + '栏第' + line + '行。',
          20 + (540 * col) / count,
          80 + line * 14 + col * 2,
          540 / count - 20,
        ),
      )
  rows.push(run('Page one · copyright', 220, 740, 135))
  return rows
}
it.each([2, 3])('阅读时先左后右读 %i 栏，页眉页脚位置不变，标注坐标保留 PDF 原序', (count) => {
  const rows = columns(count)
  const before = sourceText(rows)
  const page = readingPage(rows, viewport)
  expect(page.columns).toBe(count)
  expect(page.text.indexOf('左栏第7行')).toBeLessThan(page.text.indexOf('中栏第1行'))
  if (count === 3) expect(page.text.indexOf('中栏第7行')).toBeLessThan(page.text.indexOf('右栏第1行'))
  expect(page.text.startsWith('A headline')).toBe(true)
  expect(page.text.endsWith('copyright')).toBe(true)
  expect(page.source).toEqual(before)
  expect(sourceText(rows)).toEqual(before)
})
it('多段分栏，中间跨栏小标题不能排到首段右栏之前', () => {
  const data = columns(2)
  const second = data
    .slice(1, -1)
    .map((x) => ({
      ...x,
      str: '后段' + x.str,
      transform: x.transform.map((n, i) => (i === 5 ? n - 260 : n)),
    }))
  data.splice(-1, 0, run('新小节', 20, 240, 530), ...second)
  const text = readingPage(data, viewport).text
  expect(text.indexOf('中栏第7行')).toBeLessThan(text.indexOf('新小节'))
  expect(text.indexOf('新小节')).toBeLessThan(text.indexOf('后段左栏第1行'))
})
it('单栏、稀疏的数字表格、竖排或无文字层的页面保留原顺序', () => {
  const rows = columns(2)
  for (const data of [
    [],
    columns(1),
    rows.map((x, i) => ({ ...x, str: String(i) })),
    rows.map((x) => ({ ...x, dir: 'ttb' })),
  ]) {
    const page = readingPage(data, viewport)
    expect(page.columns).toBe(1)
    expect(page.text).toBe(sourceText(data))
  }
})
it('完整应用旋转和裁边坐标', () => {
  const rows = columns(2)
  const rotated = rows.map((x) => ({
    ...x,
    transform: [0, 11, -11, 0, x.transform[5] + 7, x.transform[4] - 12],
  }))
  expect(readingPage(rotated, [0, -1, 1, 0, 12, 799])).toEqual(readingPage(rows, viewport))
})
