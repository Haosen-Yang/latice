import { planTrace } from './traces'

type Range = { chapter: number; from: number; to: number }
type Hit = { chapter: number; at: number; terms: number[]; length: number; close: number; direct: boolean }
type Query = {
  read: (chapter: number) => Promise<string>
  from: number
  to: number
  signal: AbortSignal
  plan: ReturnType<typeof planTrace>
  limit: number
  aliases?: string[]
  variants?: ReturnType<typeof import('./han-search').localVariants>
  exclude?: Range[]
  progress?: (section: number, total: number) => void
}

// Only explicit alias declarations in the authorized book expand a name.
// Synonyms are retrieval hints, never evidence that two people are identical.
function aliasCandidates(text: string, words: Map<string, number>, out: Set<string>) {
  if (out.size >= 6) return
  for (const match of text.matchAll(
    /(\p{Script=Han}{2,6})[，、,（(\s]\s{0,3}(?:表字|字|号|號|自号|自號|本名|原名|又名|别名|別名|亦名|又称|又稱|亦称|亦稱|笔名|筆名|小名)(?:为|曰)?[「“]?(\p{Script=Han}{2,6})(?=[」”，。、；;,)）\s]|$)/gu,
  )) {
    const [, name, alias] = match
    // Require an actual query term, not an incidental concept synonym.
    const direct = (term: string) => (words.get(term) || 0) >= 7
    if (direct(name) && !words.has(alias)) out.add(alias)
    if (direct(alias) && !words.has(name)) out.add(name)
    if (out.size >= 6) return
  }
}

// A sparse vector for the actual question, its local concepts and any
// alternate names proposed by the model. Only in-range read() supplies text.
// Term frequencies are kept in memory for this question only. No passage
// text, identifiers or index is sent to a separate embedding provider.
export async function rankPassages(
  query: Query,
  expanded = false,
): Promise<{ chapter: number; at: number; score: number }[]> {
  const { read, from, to, signal, plan, limit, aliases = [], exclude = [], progress } = query
  const names = new Set<string>()
  const words = new Map(plan.words)
  for (const alias of aliases.slice(0, 8)) {
    if (typeof alias !== 'string') continue
    const key = alias.trim().slice(0, 32).toLowerCase()
    if (key.length >= 2 && !words.has(key)) words.set(key, 7)
  }
  if (!words.size || limit <= 0) return []
  if (query.variants) for (const [word, weight] of await query.variants([...words])) words.set(word, weight)
  signal.throwIfAborted()
  const terms = [...words.keys()]
  const weights = [...words.values()]
  const seeds = terms.filter((term, i) => weights[i] >= 7 && /\p{Script=Han}/u.test(term))
  const frequency = terms.map(() => 0)
  const candidates: Hit[] = []
  let n = 0,
    totalLength = 0
  let lastPaint = performance.now(),
    lastProgress = lastPaint
  const skip = (chapter: number, pos: number) =>
    exclude.some((r) => r.chapter === chapter && r.from <= pos && pos < r.to)
  const earliest = { chapter: Infinity, at: Infinity }
  const advance = 380
  let bestAnchor = 0
  for (let c = from; c <= to; c++) {
    signal.throwIfAborted()
    const body = await read(c)
    if (!expanded && aliases.length < 8 && seeds.some((s) => body.includes(s)))
      aliasCandidates(body, words, names)
    for (let a = 0; a < body.length; a += advance) {
      if (performance.now() - lastPaint >= 6) {
        if (lastPaint - lastProgress >= 240) {
          progress?.(c - from + 1, to - from + 1)
          lastProgress = lastPaint
        }
        await new Promise<void>((done) => setTimeout(done, 0))
        signal.throwIfAborted()
        lastPaint = performance.now()
      }
      const part = body.slice(a, a + advance + 60)
      const lower = part.toLowerCase()
      const found: number[] = []
      const locations: { index: number; end: number }[] = []
      let close = 0
      let at = -1,
        strong = 0
      n++
      totalLength += part.length
      for (let i = 0; i < terms.length; i++) {
        const word = terms[i]
        let hits = 0,
          index = lower.indexOf(word)
        while (index >= 0 && index < advance && hits < 6) {
          // Some case folds (e.g. Turkish İ) insert a combining mark.
          // Preserve the original UTF-16 offset used by the selection engine.
          let original = index
          if (lower.length !== part.length) {
            original = 0
            let normalized = 0
            for (const char of part) {
              if (normalized >= index) break
              normalized += char.toLowerCase().length
              original += char.length
            }
          }
          const point = a + original
          if (!skip(c, point)) {
            hits++
            // Reward distinct concepts in the same brief passage rather than
            // a repeated word or an overlapping bigram of a longer name.
            if (weights[i] >= 5 && hits === 1) {
              for (const loc of locations) {
                const gap = Math.max(loc.index - index - word.length, index - loc.end)
                if (gap >= 0 && gap < 75) close = Math.max(close, 0.7 * (1 - gap / 75))
              }
              locations.push({ index, end: index + word.length })
            }
            const priority = weights[i] + Math.min(12, word.length) * 0.1
            if (priority > strong || (priority === strong && point < at)) {
              strong = priority
              at = point
            }
          }
          index = lower.indexOf(word, index + word.length)
        }
        if (hits) {
          found.push(i, hits)
          frequency[i]++
        }
      }
      if (at < 0) continue
      if (plan.early && strong > bestAnchor) {
        bestAnchor = strong
        earliest.chapter = c
        earliest.at = at
      }
      candidates.push({ chapter: c, at, terms: found, length: part.length, close, direct: strong >= 7 })
    }
  }
  signal.throwIfAborted()
  // A declaration can follow an earlier appearance of the alias. Re-score
  // once after discovery in either direction, using the local chapter cache.
  if (names.size) return rankPassages({ ...query, aliases: [...aliases, ...names] }, true)
  const mean = totalLength / Math.max(1, n)
  const idf = frequency.map((df) => Math.log1p((n - df + 0.5) / (df + 0.5)))
  // BM25 keeps repeated names in a dense paragraph from overwhelming a
  // multi-concept query. Prefer more distinct sections over adjacent hits.
  const ranked = candidates.map((hit) => {
    const k = 1.25 * (0.3 + (0.7 * hit.length) / mean)
    let score = 0
    for (let i = 0; i < hit.terms.length; i += 2) {
      const j = hit.terms[i],
        count = hit.terms[i + 1]
      score += (weights[j] * (0.5 + idf[j]) * 2.25 * count) / (count + k)
    }
    score *= 1 + hit.close
    if (hit.chapter === earliest.chapter && hit.at === earliest.at) score = Infinity
    return { chapter: hit.chapter, at: hit.at, score, direct: hit.direct }
  })
  ranked.sort(
    (a, b) =>
      b.score - a.score || (plan.early ? a.chapter - b.chapter : b.chapter - a.chapter) || a.at - b.at,
  )
  const picked: typeof ranked = []
  if (plan.spread && limit >= 3) {
    const direct = ranked.filter((h) => h.direct).sort((a, b) => a.chapter - b.chapter || a.at - b.at)
    const seen = new Set<number>()
    const mentions = direct.filter((h) => {
      if (seen.has(h.chapter)) return false
      seen.add(h.chapter)
      return true
    })
    // Cover the earliest, middle and latest evidenced mentions. Reserve the
    // remaining budget for high-scoring passages on the specific topic.
    if (mentions.length > limit)
      picked.push(mentions[0], mentions[Math.floor(mentions.length / 2)], mentions[mentions.length - 1])
  }
  for (const gap of [Infinity, 420]) {
    if (picked.length >= limit) break
    for (const candidate of ranked) {
      if (picked.some((h) => h.chapter === candidate.chapter && Math.abs(h.at - candidate.at) < gap)) continue
      if (picked.push(candidate) >= limit) break
    }
    if (picked.length >= limit) break
  }
  return picked.sort((a, b) => a.chapter - b.chapter || a.at - b.at)
}
