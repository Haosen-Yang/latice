import type { Source } from './sources'

export type Relation = { from: string; to: string; relation: string; source: number }

export function verifiedRelations(edges: unknown, sources: Source[]): Relation[] {
  if (!Array.isArray(edges)) return []
  const result: Relation[] = []
  for (const item of edges.slice(0, 18)) {
    if (
      !item ||
      ![item.from, item.to, item.relation].every(
        (v) => typeof v === 'string' && v.trim() && v.length <= 32 && !/[\n<>]/.test(v),
      )
    )
      continue
    const from = item.from.trim(),
      to = item.to.trim(),
      relation = item.relation.trim()
    const evidence = sources.find((s) => s.id === item.source)
    if (from === to || !evidence || from.length > 18 || to.length > 18) continue
    if (evidence.note !== undefined || ![from, to].every((name) => evidence.text.includes(name))) continue
    if (result.some((edge) => edge.from === from && edge.to === to && edge.relation === relation)) continue
    result.push({ from, to, relation, source: evidence.id })
  }
  return result
}

// Single-request models can return the same graph as cited, human-readable lines.
export function relationLines(answer: string, sources: Source[]) {
  return verifiedRelations(
    answer.split('\n').flatMap((line) => {
      const pair =
        /^(?:\s*[-*•]\s*)?([^→]{1,20})\s*→\s*([^：:]{1,20})[：:]\s*([^\[\]]{1,34})\s*\[(\d{1,4})\]/.exec(
          line.replaceAll('**', ''),
        )
      return pair ? [{ from: pair[1], to: pair[2], relation: pair[3], source: Number(pair[4]) }] : []
    }),
    sources,
  )
}
export function includeRelations(answer: string, relations?: Relation[]) {
  if (!relations?.length || answer.includes('→')) return answer
  return [
    answer,
    '## 人物关系',
    ...relations.map((e) => e.from + ' → ' + e.to + '　' + e.relation + ' [' + e.source + ']'),
  ].join('\n')
}
