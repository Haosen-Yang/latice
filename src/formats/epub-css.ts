// Extract simple, non-print rules without inserting author CSS into a live
// stylesheet. Quoted braces and nested media blocks must not change scope.
export function screenMedia(query: string) {
  if (!query.trim()) return true
  return query
    .toLowerCase()
    .split(',')
    .some((part) => {
      const type = part.trim().replace(/^only\s+/, '')
      if (/^not\s+print\b/.test(type)) return true
      if (/^not\b/.test(type) || /^\(/.test(type)) return false
      return /^(?:screen|all|handheld)\s*$/.test(type)
    })
}
type Sheet = { imports: string[]; rules: { header: string; body: string }[] }
export function authorRules(text: string): Sheet {
  const rules: Sheet['rules'] = [],
    imports: string[] = []
  function scan(css: string, depth: number) {
    let cursor = 0,
      start = 0,
      quote = '',
      braces = 0,
      body = 0
    for (; cursor < css.length && rules.length < 5000; cursor++) {
      const c = css[cursor]
      if (c === '\\') {
        cursor++
        continue
      }
      if (quote) {
        if (c === quote) quote = ''
        continue
      }
      if (c === '"' || c === "'") {
        quote = c
        continue
      }
      if (c === ';' && !braces) {
        // @charset and @namespace declarations are not part of the next selector.
        const statement = css.slice(start, cursor).trim()
        const m = /^@import\s+(?:url\(\s*)?(?:"([^"]+)"|'([^']+)'|([^\s;)]+))\s*\)?\s*([^;]*)$/i.exec(
          statement,
        )
        if (m && imports.length < 16 && screenMedia(m[4])) imports.push(m[1] || m[2] || m[3])
        start = cursor + 1
      } else if (c === '{' && braces++ === 0) body = cursor + 1
      else if (c === '}' && braces > 0 && --braces === 0) {
        const header = css.slice(start, body - 1).trim()
        const value = css.slice(body, cursor).trim()
        if (/^@media\b/i.test(header)) {
          if (depth < 3 && screenMedia(header.slice(6))) scan(value, depth + 1)
        } else if (header && value && (!header.startsWith('@') || /^@font-face$/i.test(header)))
          rules.push({ header, body: value })
        start = cursor + 1
      }
    }
  }
  scan(text.replace(/\/\*[\s\S]*?\*\//g, ''), 0)
  return { rules, imports }
}
