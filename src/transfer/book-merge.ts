import type { Book } from '../library'
import { catalogFields } from '../book-catalog'
import type { Asset } from './vault'

export type InfoConflict = {
  id: string
  title: string
  local: Asset
  remote: Asset
  fields: { name: string; here: string; there: string }[]
}
export type InfoDecision = InfoConflict & { prefer: 'here' | 'there' }
const describe = (value: unknown, name: string) => {
  if (name === '封面') return value ? '自定义封面' : '原书封面'
  if (name === '读完') return value ? new Date(Number(value)).toLocaleDateString('zh-CN') : '未读完'
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (Array.isArray(value)) return value.join('、')
  return String(value ?? '未设置')
}
// Compare against the exact metadata last shared by these devices. Distinct
// edits combine automatically. Conflicting edits require a deliberate choice.
export function mergeBookInfo(local: Book, remote: Book, base?: Book, prefer?: InfoDecision['prefer']) {
  const fields: InfoConflict['fields'] = []
  function merge<T>(name: string, a: T, b: T, old?: T): T {
    if (a === b || (Array.isArray(a) && JSON.stringify(a) === JSON.stringify(b))) return a
    if (a === old) return b
    if (b === old) return a
    if (!prefer) fields.push({ name, here: describe(a, name), there: describe(b, name) })
    return prefer === 'there' ? b : a
  }
  const here = local.catalog,
    there = remote.catalog,
    prior = base?.catalog
  function tags() {
    const a = here?.tags || [],
      b = there?.tags || [],
      before = prior?.tags || []
    if (JSON.stringify(a) === JSON.stringify(before)) return b
    if (JSON.stringify(b) === JSON.stringify(before)) return a
    const combined = [...new Set([...b, ...a])].filter(
      (t) => !before.includes(t) || (a.includes(t) && b.includes(t)),
    )
    return combined.length > 12 ? merge('标签', a, b) : combined
  }
  const catalog = catalogFields({
    series: merge('丛书', here?.series, there?.series, prior?.series),
    publisher: merge('出版社', here?.publisher, there?.publisher, prior?.publisher),
    year: merge('年份', here?.year, there?.year, prior?.year),
    isbn: merge('ISBN', here?.isbn, there?.isbn, prior?.isbn),
    tags: tags(),
  })
  const book: Book = {
    ...remote,
    title: merge('书名', local.title, remote.title, base?.title),
    author: merge('作者', local.author, remote.author, base?.author),
    group: merge('分组', local.group, remote.group, base?.group),
    jacket: merge('封面', local.jacket, remote.jacket, base?.jacket),
    want: merge('想读', local.want, remote.want, base?.want),
    favorite: merge('收藏', local.favorite, remote.favorite, base?.favorite),
    finishedAt: merge('读完', local.finishedAt, remote.finishedAt, base?.finishedAt),
    catalog,
  }
  return { book, fields }
}
