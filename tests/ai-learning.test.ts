// @vitest-environment jsdom
import { expect, it, vi, afterEach } from 'vitest'
import { learningSet, learningNote, reportedUsage } from '../src/ai/learning'
import { ask, initial } from '../src/ai/agent'
import { sources as corpus, type Reading, type Source } from '../src/ai/sources'

const at = { chapter: 0, ratio: 0, percent: 0 }
const sample = (id: number): Source => ({
  id,
  title: '书' + id,
  bookId: 'private-book-id-' + id,
  label: '序',
  text: '例句',
  quote: '例句',
  offset: 0,
  at,
})
const sources = [sample(1), sample(2)]
const readings: Reading[] = sources.map((s) => ({
  at,
  book: { id: s.bookId, title: s.title, added: 1, format: 'TXT' },
  content: { doc: { title: s.title, layout: 'flow', chapters: [{ title: '序', html: '<p>例句</p>' }] } },
}))
const args = {
  kind: 'quiz',
  title: '自测',
  items: sources.map((s) => ({
    source: s.id,
    prompt: '问题' + s.id,
    detail: '答案' + s.id,
    grade: 'known',
    saved: true,
  })),
}
afterEach(() => vi.unstubAllGlobals())
it('keeps distinct links even for two notes with identical text and location', async () => {
  const base = { at, label: '序', note: '相同文字', quote: '' }
  const reading = {
    ...readings[0],
    book: {
      ...readings[0].book,
      marks: [
        { ...base, id: 12, links: [{ bookId: readings[0].book.id, id: 16 }] },
        { ...base, id: 14 },
        { ...base, id: 16, note: '关联的笔记' },
      ],
    },
  }
  const index = corpus([reading], 'book', true, new AbortController().signal)
  const entries = (await index.lookup('list_notes', { query: '相同' })) as { source: number }[]
  expect(entries[0].source).not.toBe(entries[1].source)
  expect(await index.lookup('linked_notes', { source: entries[0].source })).toHaveLength(1)
  expect(await index.lookup('linked_notes', { source: entries[1].source })).toHaveLength(0)
})
it('keeps forward and backward links inside the permitted set, never sending local IDs', async () => {
  const linked = readings.map((r, i) => ({
    ...r,
    book: {
      ...r.book,
      marks: [
        {
          id: i + 1,
          at,
          label: '序',
          note: i ? '第二本中的证据' : '第一本中的主题 关键词',
          quote: '',
          links: i
            ? []
            : [
                { id: 2, bookId: readings[1].book.id },
                { id: 3, bookId: 'not-selected' },
              ],
        },
      ],
    },
  }))
  const signal = new AbortController().signal
  const context = corpus(linked, 'library', true, signal)
  await context.initial()
  const rows = (await context.lookup('list_notes', { query: '关键词 主题' })) as { source: number }[]
  expect(rows).toHaveLength(1)
  const related = (await context.lookup('linked_notes', { source: rows[0].source })) as { source: number }[]
  expect(related).toMatchObject([{ book: '书2', direction: '引用', note: '第二本中的证据' }])
  expect(JSON.stringify(related)).not.toContain('private-book-id-')
  expect(await context.lookup('linked_notes', { source: related[0].source })).toMatchObject([
    { book: '书1', direction: '被引用' },
  ])
  const single = corpus(linked.slice(0, 1), 'library', true, signal)
  await single.lookup('list_notes', {})
  expect(await single.lookup('linked_notes', { source: 1 })).toEqual([])
  expect(await corpus(linked, 'library', false, signal).lookup('linked_notes', { source: 1 })).toHaveProperty(
    'error',
  )
  expect(
    await corpus(linked, 'selection', true, signal).lookup('linked_notes', { source: 1 }),
  ).toHaveProperty('error')
})
it('builds bounded outlines and drops cyclic or forged branches', () => {
  const items = [1, 1, 2, 3, 7].map((parent, i) => ({ ...args.items[i % 2], parent }))
  const set = learningSet({ ...args, kind: 'outline', items }, sources)!
  expect(set.items.map((item) => item.parent)).toEqual([undefined, 1, 2, undefined, undefined])
  expect(learningNote(set, sources)).toContain('分支 2')
})
it('accepts grounded learning drafts with all and only real citations', () => {
  const lesson = learningSet(args, sources)!
  expect(lesson.items[0]).not.toHaveProperty('saved')
  expect(lesson.items[0]).not.toHaveProperty('grade')
  expect(learningNote(lesson, sources)).toContain('[2] 《书2》')
  expect(learningSet(args, [sources[0]])).toBeUndefined()
  expect(learningSet({ ...args, items: Array(21).fill(args.items[0]) }, sources)).toBeUndefined()
  expect(learningSet({ ...args, items: [{ ...args.items[0], detail: ' ' }] }, sources)).toBeUndefined()
  expect(learningSet({ ...args, kind: 'outline' }, sources)?.kind).toBe('outline')
})
it('never invents usage and preserves partial provider totals', () => {
  expect(reportedUsage({ total_tokens: '0' })).toBeUndefined()
  expect(reportedUsage({ total_tokens: -10 })).toBeUndefined()
  expect(reportedUsage({ prompt_tokens: 3, completion_tokens: 9 })?.total).toBe(12)
  expect(reportedUsage({ total_tokens: 0 })?.total).toBe(0)
  expect(reportedUsage(undefined)).toBeUndefined()
})
it('stages a multi-book review without writes, credentials in messages, or auto consent', async () => {
  const sent: string[] = []
  vi.stubGlobal('fetch', async (_: string, options: RequestInit) => {
    sent.push(String(options.body))
    const first = sent.length === 1
    const message = first
      ? {
          tool_calls: [
            {
              type: 'function',
              id: 'one',
              function: { name: 'draft_study', arguments: JSON.stringify(args) },
            },
          ],
        }
      : { content: '对比题 [1][2]' }
    return {
      ok: true,
      json: async () => ({ choices: [{ message }], usage: first ? { total_tokens: 102 } : undefined }),
    }
  })
  const turn = await ask({
    config: initial,
    key: 'only-in-header',
    history: [],
    question: '请出题',
    session: { scope: 'library', readings, notes: false },
    signal: new AbortController().signal,
    progress() {},
  })
  expect(turn.actions).toHaveLength(1)
  expect(turn.actions[0]).toMatchObject({ kind: 'note', learning: { kind: 'quiz' } })
  expect(turn.actions[0].status).toBeUndefined()
  expect(turn.report).toMatchObject({
    scope: 'library',
    books: 2,
    withNotes: false,
    history: 0,
    usage: [{ total: 102 }],
  })
  expect(sent.join()).not.toContain('private-book-id-')
  expect(sent.join()).not.toContain('only-in-header')
  expect(sent[1]).toContain('尚未保存')
})
