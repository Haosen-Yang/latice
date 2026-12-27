import { planTrace, traceScore } from './traces'
import type { WebSource } from './web'

export type WebPassage = { number: number; text: string }

function readable(value: string) {
  return value
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/!\[[^\]\n]{0,512}\]\([^)\n]{0,2048}\)/g, '')
    .replace(/\[([^\]\n]{1,512})\]\([^)\n]{0,2048}\)/g, '$1')
    .replace(/<\/?[a-z][^<>\n]{0,600}>/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Only inspect text already returned by the chosen search provider. No
// arbitrary destination is fetched, including links embedded in the article.
// Send the model a small number of relevant passages, never the full page.
export function articleEvidence(raw: unknown, query: string, summary: string) {
  if (typeof raw !== 'string' || !raw.trim()) return []
  const corpus = raw
    .slice(0, 180000)
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ')
  const plan = planTrace(query, '')
  const candidates: (WebPassage & { score: number })[] = []
  const seen = new Set<string>()
  let number = 0
  for (const row of corpus.split(/\r?\n/)) {
    const text = readable(row)
    if (!text) continue
    number++
    if (
      text.length < 16 ||
      seen.has(text) ||
      /^(版权声明|订阅更新|登录注册|隐私政策|cookie policy|all rights reserved)/i.test(text)
    )
      continue
    seen.add(text)
    const { at, score } = traceScore(text, plan)
    let start = Math.max(0, at - 150)
    if (start > 0 && start + 460 > text.length) start = Math.max(0, text.length - 460)
    const excerpt = text.slice(start, start + 460).replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g, '')
    candidates.push({ number, text: excerpt, score: score + Math.min(text.length, 170) / 170 })
  }
  const passages = candidates
    .sort((a, b) => b.score - a.score || a.number - b.number)
    .slice(0, 3)
    .sort((a, b) => a.number - b.number)
    .map(({ number, text }) => ({ number, text }))
  if (passages.length === 1 && readable(summary) === passages[0].text) return []
  return passages
}

export function sourceText(source: WebSource) {
  return source.passages?.length ? source.passages.map((p) => p.text).join('\n') : source.text
}

export function citedStatements(answer: string, sources: WebSource[]) {
  // A citation after punctuation belongs to the preceding statement. Keep
  // this heuristic local and explicitly separate exact quotes from claims.
  const rows = answer.replace(/([。！？])\s*((?:\[网\d+\]\s*)+)/g, '$2$1').split(/[\n；。！？]/)
  const checks = []
  for (const row of rows) {
    const refs = [
      ...new Set(
        Array.from(row.matchAll(/\[网(\d{1,4})\]/g), (m) => Number(m[1])).filter((n) => sources[n - 1]),
      ),
    ]
    if (!refs.length) continue
    const statement = row
      .replace(/\[网?\d+\]/g, '')
      .replace(/^[\s*#\-•]+/, '')
      .trim()
    if (!statement) continue
    const quotes = Array.from(statement.matchAll(/[“「]([^”」\n]{4,120})[”」]/gu), (m) => m[1])
    const numbers =
      statement.normalize('NFKC').match(/\d+(?:\.\d+)?(?:年|月|日|%|公里|万元|万|亿|人|千米|千克|岁)/g) || []
    const values = refs.map((n) =>
      sourceText(sources[n - 1])
        .normalize('NFKC')
        .replace(/\s+/g, ''),
    )
    const absent = quotes.filter(
      (q) => !values.some((v) => v.includes(q.normalize('NFKC').replace(/\s+/g, ''))),
    )
    const missing = numbers.filter(
      (n) => !values.some((v) => new RegExp('(?:^|[^\\d.])' + n.replace('.', '\\.')).test(v)),
    )
    const hits = refs.flatMap((n) =>
      (sources[n - 1].passages || [])
        .filter((p) => quotes.some((q) => p.text.replace(/\s+/g, '').includes(q.replace(/\s+/g, ''))))
        .map((p) => ({ ref: n, number: p.number })),
    )
    checks.push({
      statement: statement.slice(0, 220),
      refs,
      hits,
      missing: [...new Set([...absent, ...missing])].slice(0, 4),
    })
    if (checks.length === 12) break
  }
  return checks
}
