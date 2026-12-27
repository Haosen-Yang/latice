import type { Source } from './sources'
import { planTrace } from './traces'

export type EventAnchor = { source: number; subject: string; title: string; quote: string; offset: number }

const plain = (s: unknown, max: number): s is string =>
  typeof s === 'string' && !!s.trim() && s.length <= max && !/[\n<>]/.test(s)
export function chronology(items: unknown, passages: Source[]) {
  if (!Array.isArray(items)) return []
  const order = new Map([...new Set(passages.map((s) => s.bookId))].map((id, i) => [id, i]))
  const events: EventAnchor[] = []
  for (const item of items.slice(0, 24)) {
    if (!item || !plain(item.subject, 24) || !plain(item.title, 100) || !plain(item.quote, 160)) continue
    const passage = passages.find((s) => s.id === item.source)
    if (!passage || passage.note !== undefined) continue
    const subject = item.subject.trim(),
      title = item.title.trim(),
      quote = item.quote.trim()
    const pos = passage.text.indexOf(quote)
    if (pos < 0 || !quote.includes(subject) || quote.length < 4) continue
    const offset = (passage.start ?? passage.offset) + pos
    if (
      events.some(
        (e) =>
          e.subject === subject &&
          e.offset === offset &&
          passages[e.source - 1]?.bookId === passage.bookId &&
          passages[e.source - 1]?.at.chapter === passage.at.chapter,
      )
    )
      continue
    events.push({ source: passage.id, subject, title, quote, offset })
  }
  return events.sort((a, b) => {
    const x = passages.find((s) => s.id === a.source)!,
      y = passages.find((s) => s.id === b.source)!
    return order.get(x.bookId)! - order.get(y.bookId)! || x.at.chapter - y.at.chapter || a.offset - b.offset
  })
}

// Single-response models can still offer a passage index. This is entirely
// local extraction from authorized sources, without any timeline inference.
export function occurrences(question: string, passages: Source[], names: string[] = []) {
  const candidates = new Set<string>(names)
  const plan = planTrace(
    question.replace(/人物档案|时间线|生平|行踪|人物轨迹|请整理|事件|经历|梳理|按章节/g, ' '),
    '',
  )
  for (const [word, weight] of plan.words) if (weight >= 7 && word.length <= 24) candidates.add(word)
  // A broad "人物轨迹" request has no proper name. Prefer literal naming
  // phrases or speakers in the supplied text over guessed names.
  if (
    !candidates.size ||
    ![...candidates].some((word) => passages.some((p) => p.note === undefined && p.text.includes(word)))
  ) {
    candidates.clear()
    for (const p of passages) {
      if (p.note !== undefined) continue
      const hints = p.text.matchAll(
        /(?:名曰|名为|名叫|姓\p{Script=Han}名)(\p{Script=Han}{1,4})(?=[，。；、：\s])|(?:^|[。！？\n])(\p{Script=Han}{2,3})(?:曰|道|答|说道|问道|說道|問道)(?=[:：，「“])/gu,
      )
      for (const m of hints) if (candidates.size < 5) candidates.add(m[1] || m[2])
    }
  }
  return mentionTrail([...candidates], passages)
}

// Extract separate, literal mentions. This does not infer identities across
// books, assign pronouns, or treat the model's paraphrase as original text.
export function mentionTrail(names: string[], passages: Source[]) {
  const rows = []
  const ordered = names
    .filter(Boolean)
    .slice(0, 8)
    .sort((a, b) => b.length - a.length)
  for (const p of passages) {
    if (p.note !== undefined) continue
    for (const subject of ordered) {
      let start = p.text.indexOf(subject)
      for (let j = 0; j < 4 && start >= 0; j++) {
        const from = Math.max(
          start - 35,
          p.text.lastIndexOf('。', start) + 1,
          p.text.lastIndexOf('\n', start) + 1,
          0,
        )
        const stop = p.text.slice(start).search(/[。！？\n]/)
        const end = Math.min(start + 75, stop < 0 ? p.text.length : start + stop + 1)
        const quote = p.text
          .slice(from, end)
          .trim()
          .replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g, '')
        rows.push({ source: p.id, subject, title: '原文线索', quote })
        start = p.text.indexOf(subject, Math.max(end, start + subject.length))
      }
    }
  }
  return chronology(rows, passages)
}

export function extendedTrail(events: EventAnchor[], passages: Source[]) {
  const extras = mentionTrail([...new Set(events.map((e) => e.subject))], passages).filter((hit) => {
    const source = passages.find((p) => p.id === hit.source)
    return !events.some((e) => {
      const known = passages.find((p) => p.id === e.source)
      return (
        e.subject === hit.subject &&
        known?.bookId === source?.bookId &&
        known?.at.chapter === source?.at.chapter &&
        hit.offset < e.offset + e.quote.length &&
        e.offset < hit.offset + hit.quote.length
      )
    })
  })
  return chronology([...events, ...extras], passages)
}

export function timePhrase(quote: string) {
  return quote.match(
    /(?:公元前|公元)?[〇零一二三四五六七八九十百千元两兩\d]{1,5}年(?:[正腊冬一二三四五六七八九十\d]{1,3}月(?:初?[一二三四五六七八九十廿\d]{1,3}日?)?)?|[一二三四五六七八九十百两兩\d]{1,4}[岁歲]|次年|翌年|翌日|次日|多年(?:以)?后|当年/u,
  )?.[0]
}

export function eventNote(items: EventAnchor[], sources: Source[]) {
  const refs = new Set(items.map((x) => x.source))
  return [
    '# ' + [...new Set(items.map((x) => x.subject))].join('、') + ' · 原文轨迹',
    ...items.map((x, i) => i + 1 + '. ' + x.title + ' [' + x.source + ']\n「' + x.quote + '」'),
    '## 出处',
    ...sources.filter((s) => refs.has(s.id)).map((s) => '[' + s.id + '] 《' + s.title + '》 · ' + s.label),
  ].join('\n\n')
}

export type Comparison = { title: string; columns: string[]; rows: { cells: string[]; source: number }[] }

export function comparison(value: unknown, sources: Source[]): Comparison | undefined {
  if (!value || typeof value !== 'object') return
  const { title, columns, rows } = value as Partial<Comparison>
  if (
    !plain(title, 80) ||
    !Array.isArray(columns) ||
    columns.length < 2 ||
    columns.length > 5 ||
    !columns.every((x) => plain(x, 28))
  )
    return
  if (!Array.isArray(rows) || !rows.length || rows.length > 18) return
  const verified: Comparison['rows'] = []
  for (const row of rows) {
    if (
      !row ||
      !Array.isArray(row.cells) ||
      row.cells.length !== columns.length ||
      !row.cells.every((c: unknown) => plain(c, 220))
    )
      return
    const origin = sources.find((s) => s.id === row.source)
    if (!origin) return
    verified.push({ cells: row.cells.map((c) => c.trim()), source: origin.id })
  }
  return { title: title.trim(), columns: columns.map((c) => c.trim()), rows: verified }
}
export function comparisonNote(table: Comparison, sources: Source[]) {
  const refs = new Set(table.rows.map((x) => x.source))
  const join = (cells: string[]) => '| ' + cells.map((v) => v.replace(/[|\r\n]/g, ' ')).join(' | ') + ' |'
  const rows = [
    join([...table.columns, '出处']),
    join([...table.columns.map(() => '---'), '---']),
    ...table.rows.map((r) => join([...r.cells, '[' + r.source + ']'])),
  ]
  return [
    '# ' + table.title,
    rows.join('\n'),
    '## 出处',
    ...sources.filter((s) => refs.has(s.id)).map((s) => '[' + s.id + '] 《' + s.title + '》 · ' + s.label),
  ].join('\n\n')
}
