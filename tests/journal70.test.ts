import { describe, it, expect } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import type { Book, Mark } from '../src/library'
import { visible, viewport } from '../src/notes/board-view'
import { eraseAt } from '../src/notes/ink-edit'
import { transferSelection } from '../src/notes/ink-transfer'
import { baseLayer, moveToLayer } from '../src/notes/ink-layers'
import { matchExample, signature } from '../src/notes/ink-glyph'
import { EraserPass, InkIndex } from '../src/notes/ink-index'
import { objects, selectGroups, alignObjects, independentCopies, cameraFor } from '../src/notes/ink-objects'
import { recognitionFrame } from '../src/notes/ink-recognition'
import { linkIndex, routesFrom, noteClusters, searchNotes } from '../src/notes/link-index'
import { wordBytes } from '../src/notes/note-word'
import { documentParts, type PrintPart } from '../src/notes/note-document'
import {
  blockFor,
  findTables,
  formulas,
  parseFormula,
  tableText,
  writeBlock,
  type Table,
} from '../src/notes/study-blocks'
import type { Stroke } from '../src/notes/ink'

const line = (x: number, y: number, patch: Partial<Stroke> = {}): Stroke => ({
  color: '#000',
  width: 3,
  marker: false,
  points: [
    [x, y, 0.25],
    [x + 40, y, 0.78],
  ],
  ...patch,
})
const book = { id: 'notebook', title: '随手记', format: 'notes' } as Book
const mark = (id: number, to: number[] = [], extra: Partial<Mark> = {}): Mark => ({
  id,
  note: '笔记' + id,
  quote: '',
  label: '记录' + id,
  at: { chapter: 0, percent: 0, ratio: 0 },
  links: to.map((target) => ({ bookId: book.id, id: target })),
  ...extra,
})

describe('手写层、无限画布和可复用笔迹', () => {
  it('负坐标、跨越大量网格的笔画、撤回和重排都保持绘制次序', () => {
    const lines = Array.from({ length: 400 }, (_, i) =>
      line(((i % 20) - 10) * 77, (Math.floor(i / 20) - 10) * 80),
    )
    const wide = line(0, 0, {
      points: [
        [-300000, 0, 1],
        [299900, 0, 1],
      ],
    })
    const index = new InkIndex()
    const all = [...lines, wide]
    for (const strokes of [lines, all, all.toReversed(), all.slice(10)]) {
      index.sync(strokes)
      for (const view of [
        { x: -201, y: -65, w: 220, h: 200 },
        { x: -100000, y: -100, w: 330000, h: 200 },
        { x: 700000, y: 0, w: 500, h: 100 },
      ]) {
        expect(index.query(view)).toEqual(strokes.filter((item) => visible(item, view)))
      }
    }
  })
  it('高速擦除插值与全页逐样本一致，锁定层、其他层和文字不被擦掉', () => {
    const lines = Array.from({ length: 200 }, (_, i) => line(i % 2 ? 0 : 350, i * 7 - 100))
    const special = [
      line(5, 40, { locked: true }),
      line(5, 45, { layer: '批注' }),
      line(5, 50, { text: '保留' }),
    ]
    lines.push(...special)
    const index = new InkIndex().sync(lines)
    for (const whole of [true, false]) {
      const pass = new EraserPass(index, whole, baseLayer)
      pass.move([25, 0, 1], [25, 180, 1], 9)
      let reference = lines
      for (let i = 1; i <= 20; i++)
        reference = eraseAt(reference, [25, 180 * (i / 20), 1], 9, whole, baseLayer)
      const edited = pass.apply(lines)
      expect(edited).toEqual(reference)
      expect(edited.slice(-3)).toEqual(special)
      expect(edited).not.toBe(lines)
      expect(pass.dirty).toBeDefined()
    }
  })
  it('组内相对位置不变，复制项和其他图层可独立移动', () => {
    const one = line(20, 15, { group: 'a' }),
      two = line(48, 66, { group: 'a' }),
      other = line(2, 8, { group: 'a', layer: '图例' })
    const lines = [one, two, other]
    expect(selectGroups(lines, [two])).toEqual([one, two])
    expect(objects(lines)).toHaveLength(2)
    const duplicates = independentCopies([one, two])
    expect(duplicates[0].group).toBe(duplicates[1].group)
    expect(duplicates[0].group).not.toBe('a')
    const moved = moveToLayer([...lines, ...duplicates], duplicates, '图例')
    expect(objects(moved)).toHaveLength(3)
    expect(alignObjects(lines, 'left').map((item) => item.points[0][0])).toEqual([2, 30, 2])
  })
  it('副本页的组移回原页时不会和旧组粘连', () => {
    const sheet = { paper: 0, tint: 0, portrait: false }
    const source = [line(12, 12, { group: 'g' }), line(17, 15, { group: 'g' })]
    const copy = source.map((s) => ({ ...s, sheet: 1 }))
    const state = { page: 1, sheets: [sheet, sheet], ink: [...source, ...copy] }
    const moved = transferSelection(state, copy, 0, false)!
    expect(objects(moved.ink)).toHaveLength(2)
    expect(selectGroups(moved.ink, [source[0]])).toEqual(source)
    expect(moved.selected[0].group).not.toBe('g')
  })
  it('保存画布中心后换屏也能返回，识别选区不受纸张边界裁剪', () => {
    const view = { x: 3500, y: -790, k: 2.25 }
    for (const pixels of [340, 980]) {
      const frame = viewport(cameraFor(view, pixels, 1450), pixels, 750, 1450)
      expect(frame.x + frame.w / 2).toBeCloseTo(view.x)
      expect(frame.y + frame.h / 2).toBeCloseTo(view.y)
    }
    const box = recognitionFrame([line(view.x, view.y)])
    expect(box.y).toBeLessThan(view.y)
    expect(box.x + box.w).toBeGreaterThan(view.x + 40)
  })
  it('记忆写法对平移、缩放及采样率变化稳定，歧义时放弃自动猜测', () => {
    const source = [line(0, 10), line(0, 22)]
    const path = signature(source)!
    const next = [
      line(15, 30, {
        points: [
          [15, 30, 1],
          [16, 30, 0.7],
          [45, 30, 0.2],
          [95, 30, 0.8],
        ],
      }),
      line(15, 54, {
        points: [
          [15, 54, 1],
          [95, 54, 1],
        ],
      }),
    ]
    expect(matchExample(next, [{ text: '二', path }])).toBe('二')
    expect(
      matchExample(next, [
        { text: '二', path },
        { text: '乙', path },
      ]),
    ).toBeUndefined()
    expect(matchExample([next[0]], [{ text: '二', path }])).toBeUndefined()
  })
})
describe('图文笔记、公式、表格及导出', () => {
  const table: Table = {
    align: ['left', 'center', 'right'],
    rows: [
      ['名称', '公式', '注释'],
      ['甲|乙', '$\\frac{1}{2}$', '𠮷\\文'],
    ],
  }
  it('Markdown 表格往返保留管道、反斜杠、列对齐，代码围栏不识别为表格', () => {
    const source = tableText(table)
    const text = '前言\n' + source + '\n~~~\n' + source + '\n~~~'
    const found = findTables(text)
    expect(found.size).toBe(1)
    expect(found.get(1)?.data).toEqual(table)
    expect(blockFor(text, 7, 8, 'table')).toEqual(found.get(1))
    expect(writeBlock(text, found.get(1)!).value).toBe(text)
  })
  it('插入保留光标前后的文字，行内公式不换行', () => {
    const b = blockFor('甲乙', 1, 1, 'formula')
    if (b.kind !== 'formula') throw Error()
    const result = writeBlock('甲乙', { ...b, source: 'x^2' })
    expect(result).toEqual({ value: '甲$x^2$乙', at: 6 })
    expect(formulas(result.value)).toMatchObject([{ source: 'x^2', inline: true }])
    expect(formulas('报销 $5 和 $6')).toHaveLength(0)
    expect(formulas('`$value$` 和 $x$').map((m) => m.source)).toEqual(['x'])
    expect(() => blockFor('\n'.repeat(202), 0, 202, 'table')).toThrow(RangeError)
    const t = blockFor('前言摘要', 2, 2, 'table')
    expect(writeBlock('前言摘要', t).value).toMatch(/^前言\n\|[\s\S]*\|\n摘要$/)
  })
  it('公式非法及嵌套超深时保留字面内容', () => {
    for (const raw of ['\\sqrt{', 'x^2^2', '{'.repeat(40) + 'x' + '}'.repeat(40)])
      expect(parseFormula(raw)).toEqual({ type: 'text', value: raw })
  })
  it('按行交织图片、文字与手写校订，导出原生 Word 表格与复合数学对象', async () => {
    const item = mark(1, [], {
      hasTitle: true,
      note: '标题\n淼𠮷\n' + tableText(table) + '\n$$x_i^2=\\sqrt{y}$$',
      photos: ['图一', '图二'],
      photoLines: [1, 5],
      sheets: [{ paper: 0, portrait: true, tint: 0, transcript: '识别结果<>&' }],
    })
    const parts: PrintPart[] = []
    for await (const part of documentParts([{ book, mark: item, key: 'a' }], [book], {
      quote: true,
      ink: true,
      photos: true,
    }))
      parts.push(part)
    expect(parts.map((p) => p.kind)).toEqual([
      'text',
      'text',
      'image',
      'text',
      'table',
      'image',
      'text',
      'text',
      'text',
    ])
    const doc = unzipSync(await wordBytes(parts.filter((p) => p.kind !== 'image')))
    const body = strFromU8(doc['word/document.xml'])
    for (const tag of ['<w:tbl>', '<m:f>', '<m:rad>', '<m:sSubSup>', '淼𠮷', '识别结果&lt;&gt;&amp;'])
      expect(body).toContain(tag)
    expect(body).not.toContain('\\sqrt')
  })
})
describe('跨笔记关联', () => {
  it('双向沿边查找最短路径，孤立节点与无效链接不成组，手写可参与全文查询', () => {
    const items = [
      mark(1, [2, 4]),
      mark(2, [3]),
      mark(3, [4]),
      mark(4, [], { sheets: [{ paper: 0, portrait: false, tint: 0, transcript: '离线手写' }] }),
      mark(5, [999]),
      mark(6, [7]),
      mark(7),
    ]
    const index = linkIndex([{ ...book, marks: items }])
    expect(noteClusters(index).map((g) => g.length)).toEqual([4, 2])
    const routes = routesFrom(index, 'notebook/4')
    expect(routes.pathTo('notebook/1').map((n) => n.mark.id)).toEqual([4, 1])
    expect(routes.distance.get('notebook/2')).toBe(2)
    expect(routes.pathTo('notebook/5')).toEqual([])
    expect(searchNotes([...index.values()], '离线 手写')[0].mark.id).toBe(4)
  })
})
