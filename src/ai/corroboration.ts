import { sourceUrl, type WebSource } from './web'
import { sourceText } from './web-evidence'

function compact(s: string) {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}]/gu, '')
}
function shingles(s: string) {
  const grams = new Set<string>()
  const t = compact(s)
  if (t.length < 6) grams.add(t)
  for (let i = 0; i <= t.length - 6; i++) grams.add(t.slice(i, i + 6))
  return grams
}
function similar(a: Set<string>, b: Set<string>) {
  let shared = 0
  for (const gram of a) if (b.has(gram)) shared++
  return shared >= Math.min(a.size, b.size) * 0.8
}

// A domain is a useful clue, not proof that two reports are independent.
// Keep the original links and source numbers for inspection.
export function sourceGroups(results: WebSource[]) {
  const grams = results.map((r) => shingles(sourceText(r)))
  const hosts = results.map((r) => sourceUrl(r.url)?.hostname.replace(/^www\./, '') || '')
  return results.map((_, index) => {
    const copy = grams.findIndex((other, i) => i < index && similar(other, grams[index]))
    return { host: hosts[index], copy: copy >= 0 ? copy + 1 : undefined }
  })
}

export function checkWeb(answer: string, results: WebSource[]) {
  const groups = sourceGroups(results)
  const sites = new Set(
    groups
      .filter((g) => !g.copy)
      .map((g) => g.host)
      .filter(Boolean),
  )
  const used = new Set<string>()
  const conflicts = new Set<string>()
  let compared = 0,
    unsupported = 0
  for (const line of answer.split(/[\n；]/)) {
    const refs = Array.from(line.matchAll(/\[网(\d{1,5})\]/g), (m) => Number(m[1]) - 1).filter(
      (n) => results[n],
    )
    if (!refs.length) continue
    const unique = new Set(
      refs.map((i) => (groups[i].copy ? groups[groups[i].copy! - 1].host : groups[i].host)).filter(Boolean),
    )
    unique.forEach((host) => used.add(host))
    if (unique.size >= 2) compared++
    const claims =
      line
        .replace(/\[网?\d+\]/g, '')
        .match(/\b\d+(?:\.\d+)?(?:年|月|%|％|公里|万元|万|亿|人|千米|千克|岁)/g) || []
    if (claims.some((f) => !refs.some((i) => compact(sourceText(results[i])).includes(compact(f)))))
      unsupported++
    // Show raw differences only, since two dates can refer to different events.
    if (unique.size < 2) continue
    const years = refs.map((i) => sourceText(results[i]).match(/[12]\d{3}年/g) || [])
    if (years.every((list) => list.length === 1) && new Set(years.flat()).size > 1) {
      conflicts.add(refs.map((r, i) => '[网' + (r + 1) + '] ' + years[i][0]).join('、'))
    }
  }
  const cautions = [
    sites.size < 2
      ? '检索结果缺少可相互对照的不同站点。'
      : used.size < 2
        ? '本轮引用不足两个不同站点，可展开摘要交叉核对。'
        : '',
    groups.some((g) => g.copy) ? '部分摘要高度相似，可能为转载。' : '',
    unsupported ? '回答中的部分数字未在所引网页摘要中找到。' : '',
    ...[...conflicts].slice(0, 2).map((line) => '摘要年份不同，请确认是否指同一件事。' + line),
  ].filter(Boolean)
  return {
    sites: sites.size,
    used: used.size,
    compared,
    groups,
    cautions: results.some((s) => s.passages?.length)
      ? cautions.map((c) => c.replaceAll('摘要', '材料'))
      : cautions,
  }
}
