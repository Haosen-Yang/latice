import { noteLines } from './writingText'

export type Table = { rows: string[][]; align: ('left' | 'center' | 'right')[] }
export type NoteBlock = { from: number; to: number } & (
  { kind: 'table'; data: Table } | { kind: 'formula'; source: string; inline: boolean }
)

function cells(s: string) {
  const body = s.trim()
  if (!body.startsWith('|') || !body.endsWith('|') || body.length < 3) return
  const parts: string[] = []
  let cell = ''
  for (let i = 1; i < body.length - 1; i++) {
    const c = body[i]
    if (c === '\\' && (body[i + 1] === '|' || body[i + 1] === '\\')) cell += body[++i]
    else if (c === '|') {
      parts.push(cell.trim())
      cell = ''
    } else cell += c
  }
  parts.push(cell.trim())
  return parts
}

export function tableText(data: Table) {
  const row = (values: string[]) =>
    '| ' +
    values
      .map((v) =>
        v
          .replace(/\\/g, '\\\\')
          .replace(/\|/g, '\\|')
          .replace(/[\r\n]+/g, ' '),
      )
      .join(' | ') +
    ' |'
  const body = data.rows.map(row)
  body.splice(1, 0, row(data.align.map((a) => (a === 'left' ? '---' : a === 'right' ? '---:' : ':---:'))))
  return body.join('\n')
}

export function findTables(text: string) {
  const tables = new Map<number, NoteBlock & { kind: 'table'; last: number }>()
  if (!text.includes('|') || !text.includes('---')) return tables
  const lines = [...noteLines(text)]
  for (let i = 0; i < lines.length - 1; i++) {
    const a = lines[i],
      b = lines[i + 1]
    if (
      b.row !== a.row + 1 ||
      a.code ||
      a.prefix ||
      b.code ||
      b.prefix ||
      !a.text.includes('|') ||
      !b.text.includes('---')
    )
      continue
    const head = cells(a.text),
      widths = cells(b.text)
    if (!head || !widths || head.length !== widths.length || !widths.every((v) => /^:?-{3,}:?$/.test(v)))
      continue
    const rows = [head]
    let j = i + 2
    for (; j < lines.length; j++) {
      const line = lines[j]
      if (line.row !== lines[j - 1].row + 1 || line.code || line.prefix) break
      const row = cells(line.text)
      if (!row || row.length !== head.length) break
      rows.push(row)
    }
    const last = lines[j - 1]
    tables.set(a.row, {
      kind: 'table',
      data: {
        rows,
        align: widths.map((v) => (!v.endsWith(':') ? 'left' : v.startsWith(':') ? 'center' : 'right')),
      },
      from: a.offset,
      to: last.offset + last.text.length,
      last: last.row,
    })
    i = j - 1
  }
  return tables
}
export function formulas(line: string, offset = 0) {
  const matches: (NoteBlock & { kind: 'formula' })[] = []
  if (!line.includes('$')) return matches
  for (const match of line.matchAll(/`[^`\n]*`|\\\$|(\${1,2})([^$`\r\n]{1,1800}?)\1/g)) {
    const { index } = match
    if (
      !match[1] ||
      index === undefined ||
      line[index - 1] === '\\' ||
      !match[2].trim() ||
      (match[1] === '$' && (/\s$/.test(match[2]) || /^\s/.test(match[2])))
    )
      continue
    const from = offset + index
    matches.push({
      from,
      to: from + match[0].length,
      kind: 'formula',
      inline: match[1] === '$',
      source: match[2].trim(),
    })
  }
  return matches
}
export function blockFor(text: string, from: number, to: number, kind: NoteBlock['kind']): NoteBlock {
  if (kind === 'table') {
    for (const block of findTables(text).values()) if (block.from <= from && block.to >= to) return block
    const source = text.slice(from, to)
    const items = source.split(/\r?\n/).map((s) => s.split('\t'))
    const n = items.reduce((max, row) => Math.max(max, row.length), 2)
    if (n > 20 || items.length > 200) throw new RangeError('表格编辑支持 200 行、20 列。请分段插入。')
    const rows = source
      ? items.map((row) => Array.from({ length: n }, (_, i) => row[i] || ''))
      : [
          ['', ''],
          ['', ''],
          ['', ''],
        ]
    if (rows.length === 1) rows.push(Array(n).fill(''))
    return { kind, from, to, data: { rows, align: Array(n).fill('left') } }
  }
  const start = from ? text.lastIndexOf('\n', from - 1) + 1 : 0
  const end = text.indexOf('\n', from)
  const hit = formulas(text.slice(start, end < 0 ? undefined : end), start).find(
    (f) => f.from <= from && f.to >= to,
  )
  return (
    hit ?? {
      kind,
      from,
      to,
      source: text.slice(from, to).trim(),
      inline: !!text.slice(start, from).trim() || !!text.slice(to, end < 0 ? undefined : end).trim(),
    }
  )
}
export function writeBlock(text: string, b: NoteBlock) {
  const body =
    b.kind === 'table'
      ? tableText(b.data)
      : b.inline
        ? '$' + b.source.trim() + '$'
        : '$$' + b.source.trim() + '$$'
  const inline = b.kind === 'formula' && b.inline
  const before = text.slice(0, b.from),
    after = text.slice(b.to)
  const left = before + (!inline && before && !before.endsWith('\n') ? '\n' : '')
  const right = (!inline && after && !after.startsWith('\n') ? '\n' : '') + after
  return { value: left + body + right, at: left.length + body.length }
}

export type Formula =
  | { type: 'text'; value: string }
  | { type: 'row'; items: Formula[] }
  | { type: 'root'; body: Formula }
  | { type: 'frac'; num: Formula; den: Formula }
  | { type: 'scripts'; base: Formula; sub?: Formula; sup?: Formula }
const symbols: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  phi: 'φ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Pi: 'Π',
  Sigma: 'Σ',
  Omega: 'Ω',
  Phi: 'Φ',
  sum: '∑',
  prod: '∏',
  int: '∫',
  infty: '∞',
  pm: '±',
  times: '×',
  div: '÷',
  cdot: '⋅',
  le: '≤',
  ge: '≥',
  leq: '≤',
  geq: '≥',
  neq: '≠',
  approx: '≈',
  to: '→',
  rightarrow: '→',
  Rightarrow: '⇒',
  in: '∈',
  notin: '∉',
  cup: '∪',
  cap: '∩',
  forall: '∀',
  exists: '∃',
  partial: '∂',
  nabla: '∇',
  ldots: '…',
  cdots: '⋯',
  sin: 'sin',
  cos: 'cos',
  tan: 'tan',
  ln: 'ln',
  log: 'log',
  lim: 'lim',
  left: '',
  right: '',
  quad: '　',
}
// A deliberately small source grammar shared by the editor and Word/PDF.
// Treat unsupported commands as text, never as HTML or executable input.
export function parseFormula(source: string): Formula {
  const text = (value: string): Formula => ({ type: 'text', value })
  if (source.length > 1800) return text(source)
  const tokens = source.match(/\\[A-Za-z]+|\\.|./gu) ?? []
  let p = 0
  function atom(depth: number): Formula {
    if (depth > 24) throw Error('depth')
    const t = tokens[p++]
    if (t === '{') return row(depth + 1)
    if (!t || t === '}') throw Error('missing atom')
    if (!t.startsWith('\\')) return text(t)
    const name = t.slice(1)
    if (name === 'sqrt') return { type: 'root', body: atom(depth + 1) }
    if (name === 'frac' || name === 'dfrac')
      return { type: 'frac', num: atom(depth + 1), den: atom(depth + 1) }
    if (['text', 'mathrm', 'mathbf'].includes(name)) return atom(depth + 1)
    return text(Object.hasOwn(symbols, name) ? symbols[name] : t)
  }
  function row(depth: number): Formula {
    const items: Formula[] = []
    while (p < tokens.length && tokens[p] !== '}') {
      let item = atom(depth)
      while (tokens[p] === '^' || tokens[p] === '_') {
        const key = tokens[p++] === '^' ? 'sup' : 'sub'
        const arg = atom(depth + 1)
        if (item.type !== 'scripts') item = { type: 'scripts', base: item }
        if (item[key]) throw Error('duplicate script')
        item[key] = arg
      }
      const prior = items.at(-1)
      if (item.type === 'text' && prior?.type === 'text') prior.value += item.value
      else items.push(item)
    }
    if (depth && tokens[p++] !== '}') throw Error('missing brace')
    return items.length === 1 ? items[0] : { type: 'row', items }
  }
  try {
    const tree = row(0)
    return p === tokens.length ? tree : text(source)
  } catch {
    return text(source)
  }
}
