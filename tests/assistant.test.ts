// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sources, type Reading } from '../src/ai/sources'
import { ask, endpoint, initial, layout } from '../src/ai/agent'
import { backup, planRestore } from '../src/notes/backup'
import { touches } from '../src/notes/ink'
const at = { chapter: 0, ratio: 0, percent: 0 }
const item: Reading = {
  at,
  selection: '选中段落',
  offset: 4,
  book: {
    id: 'local-only-id',
    title: '样本',
    format: 'TXT',
    added: 0,
    marks: [
      { id: 1, at, label: '第一章', note: '私人记录', quote: '选中段落' },
      { id: 2, at: { ...at, chapter: 1 }, label: '结局', note: '未来记录', quote: '未来章节' },
    ],
  },
  content: {
    doc: {
      title: '样本',
      layout: 'flow',
      chapters: [
        { title: '第一章', html: '<p>片段之前选中段落</p><p>片段之后</p>' },
        { title: '结局', html: '<p>未来章节</p>' },
      ],
    },
  },
}
const signal = new AbortController().signal
afterEach(() => vi.unstubAllGlobals())
describe('Reading permissions', () => {
  it('limits selection and never serializes local ids, names or notes', async () => {
    const c = sources([item], 'selection', true, signal)
    expect(await c.initial()).toEqual([{ excerpts: [{ source: 1, text: '选中段落' }] }])
    expect(await c.lookup('read_section', { section: 1 })).toHaveProperty('error')
    expect(await c.lookup('list_notes', {})).toHaveProperty('error')
    expect(c.passages[0].offset).toBe(4)
  })
  it('keeps the scope boundary for outline, lookup, notes and PDF page calls', async () => {
    const text = vi.fn(async (i: number, original?: boolean) =>
      (original ? '原始文字层' : '前文')+'\r\n第'+(i+1)+'页',
    )
    const doc = { ...item, content: { pdf: { count: 10, text } } } as unknown as Reading
    const c = sources([doc], 'through', true, signal)
    const meta = JSON.stringify(await c.initial())
    expect(meta).not.toContain('local-only-id')
    expect(meta).not.toContain('未来')
    expect(await c.lookup('read_section', { section: 2 })).toHaveProperty('error')
    expect(await c.lookup('read_section', { section: 0 })).toHaveProperty('error')
    expect(await c.lookup('list_sections', { section: 1 })).toHaveLength(1)
    expect(await c.lookup('search_text', { query: '第2页' })).toEqual([])
    // This legacy scope explicitly permits notes. Include approved OCR
    // corrections for page one only, never the next page.
    expect(text.mock.calls).toEqual([[0, false]])
    expect(meta).toContain('前文')
    const privateScope = sources([doc], 'through', false, signal)
    const privatePage = JSON.stringify(await privateScope.initial())
    expect(privatePage).toContain('原始文字层')
    expect(privatePage).not.toContain('前文')
    expect(text.mock.calls).toEqual([[0, false], [0, true]])
    expect(await privateScope.lookup('list_notes', {})).toHaveProperty('error')
    expect(await c.lookup('list_notes', {})).toHaveLength(1)
    expect(await c.lookup('search_text', { document: 2, query: '前文' })).toHaveProperty('error')
  })
  it('ignores private notes without consent', async () => {
    const c = sources([item], 'book', false, signal)
    expect(await c.lookup('list_notes', {})).toHaveProperty('error')
    expect(JSON.stringify(await c.initial())).not.toContain('私人记录')
  })
  it('checks layout and rejects arbitrary settings, URLs with embedded credentials and plain remote HTTP', () => {
    expect(layout({ line: 2, theme: '暖纸' })).toEqual({ line: 2, theme: 1 })
    expect(layout({ fontId: 'fake' })).toBeUndefined()
    expect(layout({ size: 500 })).toBeUndefined()
    expect(() => endpoint('https://me:token@host.example/v1')).toThrow()
    expect(() => endpoint('http://host.example/')).toThrow()
    expect(endpoint('http://localhost:8080/v1')).toBe('http://localhost:8080/v1/chat/completions')
  })
  it('bounds recursion, pairs multiple tool calls and rejects untrusted actions', async () => {
    const messages: any[] = []
    vi.stubGlobal('fetch', async (_: string, req: RequestInit) => {
      const post = JSON.parse(req.body as string)
      messages.push(post)
      const tool_calls = [
        ['draft_note', '{"source":999,"note":"no"}'],
        ['removeBook', '{}'],
        ['search_text', '{bad-json}'],
      ].map(([name, args], i) => ({
        id: 't' + messages.length + '_' + i,
        type: 'function',
        function: { name, arguments: args },
      }))
      return {
        ok: true,
        json: async () => ({ choices: [{ message: post.tools ? { tool_calls } : { content: '已完成' } }] }),
      }
    })
    const result = await ask({
      config: initial,
      key: 'fake',
      question: '测试',
      signal,
      session: { scope: 'chapter', notes: false, readings: [item] },
      progress: () => {},
      history: [],
    })
    expect(result.actions).toEqual([])
    expect(messages).toHaveLength(4)
    expect(messages.at(-1).tools).toBeUndefined()
    const outputs = messages.at(-1).messages.filter((m: any) => m.role === 'tool')
    expect(outputs).toHaveLength(9)
    expect(outputs.every((m: any) => !!JSON.parse(m.content).error)).toBe(true)
  })
})
describe('Portable ink and notes', () => {
  const stroke = {
    marker: false,
    width: 3,
    color: '#334455',
    points: [
      [0, 20, 1],
      [490, 20, 1],
    ] as [number, number, number][],
  }
  it('erases even between two sparse samples', () => {
    expect(touches(stroke, [245, 21, 1])).toBe(true)
    expect(touches(stroke, [245, 90, 1])).toBe(false)
  })
  it('filters originals, checks stroke data and skips duplicates and absent books', () => {
    const raw = backup([
      { ...item.book, cover: 'not exported', marks: [{ ...item.book.marks![0], ink: [stroke] }] },
    ])
    expect(raw).not.toContain('not exported')
    expect(planRestore(raw, []).missing).toEqual([item.book.title])
    expect(planRestore(raw, [item.book]).duplicates).toEqual(1)
    expect(planRestore(raw, [{ ...item.book, marks: [] }]).total).toBe(1)
    expect(() => planRestore(raw.replace('#334455', 'bad-input'), [item.book])).toThrow()
  })
})
