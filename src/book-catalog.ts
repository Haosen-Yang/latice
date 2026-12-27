export type BookCatalog = {
  series?: string
  publisher?: string
  year?: string
  isbn?: string
  tags?: string[]
}
export function compactISBN(raw = '') {
  return raw
    .normalize('NFKC')
    .replace(/[\s-]+/g, '')
    .toUpperCase()
}
// Suppress accidental "duplicates" from mistyped numbers or placeholders.
export function isbnKey(raw = '') {
  let code = compactISBN(raw)
  if (/^\d{9}[\dX]$/.test(code)) {
    const total = [...code].reduce((n, x, i) => n + (x === 'X' ? 10 : Number(x)) * (10 - i), 0)
    if (total % 11 || /^0+$/.test(code)) return ''
    code = '978' + code.slice(0, 9)
    const acc = [...code].reduce((n, x, i) => n + Number(x) * (i % 2 ? 3 : 1), 0)
    return code + ((10 - (acc % 10)) % 10)
  }
  if (!/^97[89]\d{10}$/.test(code)) return ''
  const total = [...code].reduce((n, x, i) => n + Number(x) * (i % 2 ? 3 : 1), 0)
  return total % 10 ? '' : code
}
export function catalogFields(item?: BookCatalog): BookCatalog | undefined {
  if (item === undefined) return
  if (!item || typeof item !== 'object' || Array.isArray(item)) throw Error('书目信息格式有误。')
  const { series, publisher, year, isbn, tags } = item
  if (
    [series, publisher].some(
      (v) => v !== undefined && (typeof v !== 'string' || v.length > 100 || /[\r\n]/.test(v)),
    )
  )
    throw Error('丛书名和出版社请各填写 100 字以内。')
  if (year !== undefined && (typeof year !== 'string' || (year && !/^\d{4}$/.test(year))))
    throw Error('出版年份请填写四位数字。')
  if (isbn !== undefined && (typeof isbn !== 'string' || isbn.length > 32 || (isbn && !isbnKey(isbn))))
    throw Error('请检查 ISBN 书号，支持 10 位和 13 位。')
  if (
    tags !== undefined &&
    (!Array.isArray(tags) ||
      tags.length > 12 ||
      tags.some((t) => typeof t !== 'string' || t.length > 24 || /[\r\n]/.test(t)))
  )
    throw Error('最多添加 12 个标签，每个不超过 24 字。')
  const labels = [...new Set(tags?.map((t) => t.trim()).filter(Boolean))]
  const value = {
    series: series?.trim() || undefined,
    publisher: publisher?.trim() || undefined,
    year: year || undefined,
    isbn: isbn?.trim() || undefined,
    tags: labels.length ? labels : undefined,
  }
  return Object.values(value).some(Boolean) ? value : undefined
}
