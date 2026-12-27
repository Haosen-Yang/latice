// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { sources, type Reading } from '../src/ai/sources'
import { relationLines, verifiedRelations } from '../src/ai/relations'

function example(id = 'one') {
  const at = { chapter: 1, ratio: 0, percent: 0.3 }
  const chapters = ['昨日过长桥。', '小青与白娘子同游。雷峰塔下藏有后文。', '结局的秘密。'].map(
    (body, i) => ({ title: '章' + i, html: '<p>' + body + '</p>' }),
  )
  const book = { id, title: id, marks: [{ id: 1, at, quote: '雷峰塔', note: '最后的秘密' }] }
  return { book, content: { doc: { chapters, layout: 'flow' } }, at, readEnd: 9 } as unknown as Reading
}
function controller() {
  return new AbortController().signal
}

describe('已读范围和可回看的依据', () => {
  it('不把本页之后的内容交给检索、工具或笔记列表', async () => {
    const q = sources([example()], 'through', true, controller())
    const results = await q.initial(false, '雷峰塔')
    expect(JSON.stringify(results)).toContain('昨日过长桥')
    expect(JSON.stringify(results)).not.toMatch(/雷峰塔|秘密|章2/)
    expect(await q.lookup('read_section', { section: 2 })).toMatchObject({ characters: 9 })
    expect(await q.lookup('read_section', { section: 3 })).toHaveProperty('error')
    expect(await q.lookup('search_text', { query: '雷峰塔' })).toEqual([])
    expect(await q.lookup('list_notes', {})).toHaveProperty('error')
    expect(q.relatedNotes('秘密')).toEqual([])
    expect(JSON.stringify(q.passages)).not.toMatch(/雷峰塔|秘密/)
  })
  it('只保留引自已有片段、出现过的人物', async () => {
    const q = sources([example()], 'through', false, controller())
    await q.initial()
    const source = q.passages.find((p) => p.text.includes('小青'))!.id
    const pair = { from: '小青', to: '白娘子', relation: '同游', source }
    expect(
      verifiedRelations([pair, pair, { ...pair, to: '许仙' }, { ...pair, source: 999 }], q.passages),
    ).toEqual([pair])
    expect(relationLines('小青 → 白娘子：同游 [' + source + ']', q.passages)).toEqual([pair])
  })
  it('跨书检索定位到具体章节，只有授权后才附笔记', async () => {
    const books = [example(), example('two')]
    const q = sources(books, 'library', false, controller())
    await q.initial(false, '比较两本书中的「长桥」')
    expect(
      q.passages.filter((s) => s.at.chapter === 0 && s.text.includes('长桥')).map((s) => s.bookId),
    ).toEqual(['one', 'two'])
    expect(q.relatedNotes('秘密')).toEqual([])
    expect(sources(books, 'library', true, controller()).relatedNotes('秘密')).toHaveLength(2)
  })
  it('空白页的已读截止位置不会退回整章', async () => {
    const q = sources([{ ...example(), readEnd: 0 }], 'through', false, controller())
    expect(JSON.stringify(await q.initial(true))).not.toContain('小青')
    expect(await q.lookup('read_section', { section: 2 })).toMatchObject({ characters: 0 })
  })
})
