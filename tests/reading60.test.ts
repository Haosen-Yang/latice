// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { inkRecord, type InkBase } from '../src/margin-anchor'
import { validMark } from '../src/notes/backup'
import { completeSlice, decodeEntry } from '../src/hanzi'
import { indexText } from '../src/page-anchors'
import { phraseEdge } from '../src/selection-page'
const base: InkBase = {
  at: { chapter: 3, ratio: 0.2, percent: 0.25, textOffset: 5 },
  quote: '𪊨之水出焉',
  offset: 5,
  x: 33,
  y: 48,
  label: '南山经',
}
it('书页笔迹在编辑器内居中，原页回放位置、笔宽、压感和备份一致', () => {
  for (const [x, y] of [
    [72, 88],
    [322, 699],
    [42, 63],
  ]) {
    const m = inkRecord(
      base,
      [
        {
          width: 3.8,
          color: '#be4646',
          marker: true,
          points: [
            [42, 63, 0.25],
            [x, y, 1.2],
          ],
        },
      ],
      17000,
    )
    const { dx, dy, scale } = m.marginInk!
    const stroke = m.ink![0]
    const [px, py, p] = stroke.points[1]
    expect(base.x + dx + px * scale).toBeCloseTo(x, 5)
    expect(base.y + dy + py * scale).toBeCloseTo(y, 5)
    expect(stroke.width * scale).toBeCloseTo(3.8)
    expect(p).toBe(1.2)
    expect(validMark(JSON.parse(JSON.stringify(m)))).toBe(true)
    expect(validMark({ ...m, marginInk: { dx, dy, scale: -1 } })).toBe(false)
    expect(validMark({ ...m, marginInk: { dx: Infinity, dy, scale } })).toBe(false)
  }
})
it('扩展汉字不在截取、定位和跨页摘录时被拆开', () => {
  const text = '水'.repeat(35) + '𪊨' + '淼'.repeat(35)
  expect(completeSlice(text, 36, 40)).toBe('𪊨淼淼淼')
  expect(phraseEdge(text, 0, 1)).toBe(37)
  expect(phraseEdge(text, text.length, -1)).toBe(35)
  const article = document.createElement('article')
  article.innerHTML = '<p>山𪊨<span>淼淼</span>水</p>'
  expect(indexText(article)('', 1)?.toString()).toBe('𪊨')
  expect(indexText(article)('', 2)?.toString()).toBe('𪊨')
  expect(indexText(article)('𪊨淼', 1)?.toString()).toBe('𪊨淼')
})
it('原文选区遇到逗号、句尾和本章边界时适度延长', () => {
  const quote = '山海经，丽𪊨之水出焉。清风。'
  expect(quote.slice(0, phraseEdge(quote, 0, 1))).toBe('山海经，')
  expect(quote.slice(phraseEdge(quote, quote.length, -1))).toBe('清风。')
  expect(phraseEdge(quote, 0, -1)).toBe(0)
  expect(phraseEdge(quote, quote.length, 1)).toBe(quote.length)
})
it('同一字的异体和简繁映射按完整字符去重，空条目不生成假读音', () => {
  const result = decodeEntry('经', ['jīng', '纟8', '', '經', '經𪊨经'])
  expect(result.forms).toEqual(['經', '𪊨'])
  expect(result.strokes).toBe('8')
  expect(decodeEntry('𪊨', undefined).sound).toBe('')
})
