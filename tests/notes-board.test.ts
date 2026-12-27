import { expect, it } from 'vitest'
import { fitBoard, overview, toPaper, viewport, visible } from '../src/notes/board-view'
import { stylusForce } from '../src/notes/ink-dynamics'
import { shapePoints, transform } from '../src/notes/ink-edit'
import type { Stroke, InkSheet } from '../src/notes/ink'
import { readArticle, writeArticle, blocks, moveBlock } from '../src/notes/paragraphs'
import { insertInRun, moveImage } from '../src/notes/text-runs'
import { validMark } from '../src/notes/backup'
import { contentForSearch } from '../src/notes/link-index'

const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8m8AAAAASUVORK5CYII='
const page: InkSheet = {
  portrait: true,
  board: true,
  tint: 0,
  paper: 2,
  photo: { src: png, x: -7500, y: 1040, w: 200, h: 480 },
}
const stroke: Stroke = {
  points: [
    [40, 180, 1],
    [250, 330, 1],
  ],
  width: 4,
  color: '#222222',
  marker: false,
  portrait: true,
}
const mark = {
  id: 2,
  at: { chapter: 1, ratio: 0.7, percent: 0.9 },
  label: '古文',
  quote: '',
  note: '山海经\n大荒西经',
  photos: [png, png],
  photoLines: [0, 1],
  photoSizes: [45, 90],
  sheets: [page],
  ink: [stroke],
}

it('无限画布保留越界笔画，缩略图和适合屏幕视图同时容纳远端图片与笔迹', () => {
  const moved = transform([stroke], 4280, -980, 1, true)
  expect(moved[0].points[0]).toEqual([4320, -800, 1])
  expect(shapePoints('line', [-2400, 0, 1], [-90, 70, 1], 1400, true)[1][0]).toBe(-90)
  expect(visible(moved[0], { x: 0, y: 0, w: 1000, h: 1400 })).toBe(false)
  const camera = overview(moved, page, 1400, 360, 720)
  for (const frame of [viewport(camera, 360, 720, 1400), fitBoard(moved, page, 1400)]) {
    expect(frame.x).toBeLessThan(page.photo!.x)
    expect(frame.y).toBeLessThan(-800)
    expect(frame.x + frame.w).toBeGreaterThan(4530)
    expect(frame.y + frame.h).toBeGreaterThan(1520)
    expect(visible(moved[0], frame)).toBe(true)
  }
  const { ink, sheet } = toPaper(moved, page, 1400)
  expect(sheet.board).toBeUndefined()
  expect(ink[0].points.every(([x, y]) => x >= 0 && x <= 1000 && y >= 0 && y <= 1400)).toBe(true)
  expect(sheet.photo!.w / sheet.photo!.h).toBeCloseTo(200 / 480)
  expect(validMark({ ...mark, ink, sheets: [sheet] })).toBe(true)
  expect(toPaper([stroke], { ...page, photo: undefined }, 1400).ink[0]).toBe(stroke)
})
it('备份和图文调整保留图片大小与文章顺序，拒绝不匹配的宽度数组', () => {
  expect(validMark(mark)).toBe(true)
  expect(validMark({ ...mark, sheets: [{ ...page, board: false }] })).toBe(false)
  expect(validMark({ ...mark, photoSizes: [45] })).toBe(false)
  expect(validMark({ ...mark, photoSizes: [45, 145] })).toBe(false)
  const article = readArticle(mark, true)
  expect(writeArticle(article).photoSizes).toEqual([45, 90])
  expect(insertInRun(article, 1, 2, [png]).photoSizes).toEqual([45, 100, 90])
  expect(moveImage(article, 1, 0, 0).photoSizes).toEqual([90, 45])
  expect(moveBlock(blocks(article), 0, 2).photoSizes).toEqual([90, 45])
})
it('只在支持压感的笔尖模拟侧锋，力值保持在允许范围内', () => {
  const plain = stylusForce(0.48, 50, 'pencil')
  expect(stylusForce(0.48, 50, 'pencil', 61, 20)).toBeGreaterThan(plain)
  expect(stylusForce(0.48, 50, 'ball', 61, 20)).toBe(1)
  expect(stylusForce(1, 90, 'pencil', 90, 90)).toBe(2)
})
it('手写文本框纳入搜索并折叠全角拉丁字母', () => {
  expect(
    contentForSearch({ ...mark, ink: [{ ...stroke, text: '玄鸟 ＡＢＣ', textLines: ['玄鸟 ＡＢＣ'] }] }),
  ).toContain('玄鸟 abc')
})
