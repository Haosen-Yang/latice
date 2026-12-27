import type { Args, Source } from './sources'

export type Learning = {
  kind: 'quiz' | 'outline'
  title: string
  items: {
    prompt: string
    detail: string
    source: number
    parent?: number
    grade?: 'again' | 'known'
    saved?: boolean
  }[]
}
export type Usage = { total: number; input?: number; output?: number }
// Some compatible providers omit usage or return only the total. Keep partial
// reporting explicit. Never turn an absent count into a zero-cost claim.
export function reportedUsage(value: unknown): Usage | undefined {
  if (!value || typeof value !== 'object') return
  const read = (x: unknown) =>
    typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 && x < 1e10 ? x : undefined
  const data = value as Record<string, unknown>
  const input = read(data.prompt_tokens)
  const output = read(data.completion_tokens)
  const total =
    read(data.total_tokens) ?? (input !== undefined && output !== undefined ? input + output : undefined)
  if (total === undefined) return
  return { input, output, total }
}
const bounded = (x: unknown, maximum: number): x is string =>
  typeof x === 'string' && !!x.trim() && x.length <= maximum
export function learningSet(args: Args, sources: Source[]): Learning | undefined {
  const { title, kind, items } = args
  if (
    !bounded(title, 100) ||
    (kind !== 'quiz' && kind !== 'outline') ||
    !Array.isArray(items) ||
    !items.length ||
    items.length > 20
  )
    return
  const result: Learning = { title: title.trim(), kind, items: [] }
  const depths = [0]
  for (const x of items) {
    if (!x || !bounded(x.prompt, 240) || !bounded(x.detail, 800) || !sources.some((s) => s.id === x.source))
      return
    const parent =
      kind === 'outline' && Number.isInteger(x.parent) && x.parent > 0 && depths[x.parent] < 3 ? x.parent : 0
    depths.push(depths[parent] + 1)
    result.items.push({
      prompt: x.prompt.trim(),
      detail: x.detail.trim(),
      source: x.source,
      ...(parent ? { parent } : {}),
    })
  }
  return result
}
export function learningNote(set: Learning, sources: Source[]) {
  const lines = ['# ' + set.title]
  const refs = new Set<number>()
  for (const [index, item] of set.items.entries()) {
    const grade = item.grade === 'known' ? ' · 已掌握' : item.grade === 'again' ? ' · 待复习' : ''
    lines.push(
      '## ' + (index + 1) + '. ' + item.prompt + grade + (item.parent ? ' · 分支 ' + item.parent : ''),
      (set.kind === 'quiz' ? '答　' : '') + item.detail + ' [' + item.source + ']',
    )
    refs.add(item.source)
  }
  lines.push('## 出处')
  for (const ref of refs) {
    const s = sources.find((x) => x.id === ref)
    if (s) lines.push('[' + ref + '] 《' + s.title + '》 · ' + s.label + (s.note ? ' · 笔记' : ''))
  }
  return lines.join('\n\n')
}
export function referencedNote(answer: string, sources: Source[]) {
  const cited = sources.filter((s) => answer.includes('[' + s.id + ']'))
  if (!cited.length) return answer
  return [
    answer,
    '## 出处',
    ...cited.map((s) => '[' + s.id + '] 《' + s.title + '》 · ' + s.label + (s.note ? ' · 笔记' : '')),
  ].join('\n\n')
}
