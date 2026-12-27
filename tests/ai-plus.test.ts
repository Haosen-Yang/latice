// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { sources, type Reading, type Source } from '../src/ai/sources'
import { chronology, comparison, comparisonNote } from '../src/ai/story'
import { checkWeb } from '../src/ai/corroboration'
import { estimate, price } from '../src/ai/pricing'

it('PDF 校订文字遵守文字笔记授权，防剧透和关掉笔记时均只取原始文字层', async () => {
  const r = {
    book: { id: 'pdf', title: '扫描件' },
    content: {
      pdf: {
        count: 1,
        corrections: new Map([[0, '私人校订']]),
        text: async (_page: number, original: boolean) => (original ? '文字层' : '私人校订'),
      },
    },
    at: { chapter: 0, ratio: 0, percent: 1 },
    readEnd: 1000,
  } as unknown as Reading
  for (const scope of ['through', 'chapter', 'book'] as const) {
    const shelf = sources([r], scope, scope === 'through', new AbortController().signal)
    expect(JSON.stringify(await shelf.initial())).toContain('文字层')
    expect(JSON.stringify(await shelf.lookup('read_section', { section: 1 }))).not.toContain('私人校订')
  }
  const approved = sources([r], 'chapter', true, new AbortController().signal)
  expect(JSON.stringify(await approved.initial())).toContain('私人校订')
})
function book() {
  const chapters = Array.from({ length: 96 }, (_, i) => ({
    html: '<p>平平无奇的一天。</p>',
    title: '第' + i + '回',
  }))
  chapters[1].html = '<p>早年李青和周衡在江边读书。</p>'
  chapters[72].html = '<p>李青食言，周衡赴京未果。</p>'
  chapters[94].html = '<p>清晨。不得发送后面的秘密。</p>'
  chapters[95].html = '<p>后来的结局里李青再度食言。</p>'
  return {
    book: { title: '无名', id: 'secret-id', marks: [] },
    content: { doc: { chapters } },
    at: { chapter: 94, ratio: 0, percent: 0.95 },
    readEnd: 3,
  } as unknown as Reading
}
it('防剧透扫描完整的已读 95 章，检索命中开头的名字，概念调用也不能读取下一屏', async () => {
  const shelf = sources([book()], 'through', false, new AbortController().signal)
  const result = await shelf.initial(false, '李青第一次出现在哪里？')
  expect(JSON.stringify(result)).toContain('和周衡在江边读书')
  const mentions = await shelf.lookup('search_context', { query: '失约', terms: ['结局', '秘密'] })
  expect(JSON.stringify(mentions)).toContain('李青食言')
  expect(JSON.stringify([mentions, result])).not.toMatch(/后来的|不得发送|秘密|secret-id/)
})
it('从第一页问全书也能找到第 73 章的同义表达和模型提出的别称', async () => {
  const r = book()
  r.at.chapter = 0
  const shelf = sources([r], 'book', false, new AbortController().signal)
  expect(JSON.stringify(await shelf.initial(false, '哪里提到了失约？'))).toContain('李青食言')
  expect(JSON.stringify(await shelf.lookup('search_context', { query: '会试', terms: ['赴京'] }))).toContain(
    '赴京未果',
  )
  expect(
    await shelf.lookup('search_context', { query: '会试', terms: ['赴京'], document: 2 }),
  ).toHaveProperty('error')
})
it('章内明确别名能召回更早片段，未授权的后文别名不能影响结果', async () => {
  const r = book()
  const chapters = r.content.doc!.chapters
  chapters[1].html = '子长在洛阳。'
  chapters[72].html = '司马迁，字子长。'
  const allowed = sources([r], 'through', false, new AbortController().signal)
  expect(JSON.stringify(await allowed.initial(false, '司马迁的生平'))).toContain('子长在洛阳。')
  r.at.chapter = 71
  const protectedBook = sources([r], 'through', false, new AbortController().signal)
  expect(JSON.stringify(await protectedBook.initial(false, '司马迁的生平'))).not.toContain('子长在洛阳。')
})
it('全书概览按授权章节取样，读取截止处不劈开生僻字', async () => {
  const r = book()
  const last = r.content.doc!.chapters[95]
  last.html = '本书的末尾。'
  const full = sources([r], 'book', false, new AbortController().signal)
  expect(JSON.stringify(await full.initial(false, '', '', undefined, true))).toContain('本书的末尾。')
  r.content.doc!.chapters[94].html = '晨。𠮷不可见'
  const scoped = sources([r], 'through', false, new AbortController().signal)
  expect(await scoped.lookup('read_section', { section: 95 })).toMatchObject({ characters: 2 })
})
it('时间线逐条核对原文姓名、来源、重复项和章节顺序，不能把笔记当书中事实', () => {
  const p = [
    { id: 1, at: { chapter: 2 }, bookId: 'a', text: '清晨，李青已赴京。', offset: 120, start: 105 },
    { id: 2, at: { chapter: 0 }, bookId: 'a', text: '周衡拜别李青。', offset: 55 },
    { id: 3, at: { chapter: 1 }, bookId: 'a', text: '李青已赴京。', note: '个人解读', offset: 0 },
  ] as Source[]
  const item = { source: 1, subject: '李青', title: '赴京', quote: '李青已赴京。' }
  const rows = chronology(
    [
      item,
      item,
      { ...item, source: 2, quote: '周衡拜别李青。' },
      { ...item, source: 3 },
      { ...item, quote: '未见的句子' },
      { ...item, subject: '周衡' },
    ],
    p,
  )
  expect(rows.map((x) => [x.source, x.offset])).toEqual([
    [2, 55],
    [1, 108],
  ])
  const table = { title: '对照', columns: ['人物', '去向'], rows: [{ cells: ['李青', '京|城'], source: 1 }] }
  expect(comparisonNote(comparison(table, p)!, p)).toContain('| 李青 | 京 城 | [1] |')
  expect(comparison({ ...table, rows: [{ cells: ['人物'], source: 1 }] }, p)).toBeUndefined()
  expect(comparison({ ...table, rows: [{ cells: ['人物', '未知'], source: 9 }] }, p)).toBeUndefined()
})
it('网页摘要识别近重复转载、年份分歧和无摘要支持的数值', () => {
  const sources = ['张三于1990年开始学习。', '张三于1990年开始学习！', '史书称那是1991年。'].map(
    (text, i) => ({ title: '简讯', url: 'https://example' + i + '.org/a', text }),
  )
  const result = checkWeb('他1992年开始读书。[网1][网2][网3]', sources)
  expect(result.used).toBe(2)
  expect(result.sites).toBe(2)
  expect(result.cautions.join('')).toMatch(/转载.*数字.*年份/)
})
it('只用服务商已报告的输入输出计数估价，标明部分费用', () => {
  const cost = estimate(
    { currency: '¥', input: 2, output: 5 },
    [{ input: 1000, output: 2000, total: 3000 }],
    2,
  )
  expect(cost).toMatchObject({ amount: 0.012, partial: true })
  expect(price(cost!)).toContain('已报告部分')
  expect(estimate(undefined, [], 1)).toBeUndefined()
})
