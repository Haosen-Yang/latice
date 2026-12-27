const task = /^([ \t]*(?:[-+*]|\d+[.)])[ \t]+\[)([ xX])\](?:[ \t]+|$)/
const list = /^([ \t]*)([-+*>]|(\d{1,9})[.)])[ \t]+/
const heading = /^[ \t]*#{1,6}[ \t]+/

export const shortcuts: Record<string, string> = {
  bold: 'b',
  italic: 'i',
  underline: 'u',
  numbered: 'Shift+7',
  list: 'Shift+8',
  task: 'Shift+9',
  strike: 'Shift+x',
}
export function keyboardFormat(e: KeyboardEvent, value: string, start: number, end: number) {
  if (e.defaultPrevented || e.repeat || e.isComposing || e.keyCode === 229) return
  if (!e.ctrlKey && !e.metaKey) {
    if (e.key !== 'Tab' && e.key !== 'Enter') return
    const newline = value.indexOf('\n', start)
    const row = value.slice(lineStart(value, start), newline < 0 ? undefined : newline)
    if (e.altKey && !e.shiftKey && e.key === 'Enter' && task.test(row)) return 'complete'
    if (e.key === 'Tab' && !e.altKey && (list.test(row) || value.slice(start, end).includes('\n')))
      return e.shiftKey ? 'outdent' : 'indent'
    return
  }
  if (e.altKey || e.ctrlKey === e.metaKey) return
  const key =
    (e.shiftKey ? 'Shift+' : '') + (e.code?.startsWith('Digit') ? e.code.slice(5) : e.key.toLowerCase())
  return Object.keys(shortcuts).find((id) => shortcuts[id] === key)
}

// Keep source offsets even for repeated tasks and CRLF text imported from Windows.
export function* noteLines(source: string) {
  let fence = ''
  let offset = 0
  let row = -1
  for (const line of source.split('\n')) {
    row++
    const text = line.replace(/\r$/, '')
    const delimiter = text.match(/^[ \t]*(`{3,}|~{3,})(.*)/)
    if (delimiter && (!fence || (delimiter[1].startsWith(fence) && !delimiter[2].trim()))) {
      fence = fence ? '' : delimiter[1]
    } else {
      const check = !fence ? task.exec(text) : null
      const marker = !fence && !check ? heading.exec(text) || list.exec(text) : null
      const prefix = (check || marker)?.[0] ?? ''
      yield {
        offset,
        row,
        code: !!fence,
        prefix: prefix.trim(),
        indent: prefix
          ? Math.min(6, (prefix.match(/^[ \t]*/)?.[0] || '').replaceAll('\t', '  ').length / 2)
          : 0,
        text: text.slice(prefix.length),
        checkbox: check ? offset + check[1].length : undefined,
        done: !!check && check[2] !== ' ',
      }
    }
    offset += line.length + 1
  }
}

export function taskCounts(text: string) {
  let total = 0,
    done = 0
  if (text.includes('[')) {
    for (const item of noteLines(text)) {
      if (item.checkbox === undefined) continue
      total++
      if (item.done) done++
    }
  }
  return { total, done }
}

function replace(from: number, to: number, insert: string, start = from + insert.length, end = start) {
  return { from, to, insert, start, end }
}

function lineStart(value: string, pos: number) {
  return pos ? value.lastIndexOf('\n', pos - 1) + 1 : 0
}

export function continueList(value: string, caret: number) {
  const from = lineStart(value, caret)
  const before = value.slice(from, caret)
  const check = task.exec(before)
  const marker = check || list.exec(before)
  if (!marker) return
  const previous = value.slice(0, caret)
  if ((previous.includes('```') || previous.includes('~~~')) && Array.from(noteLines(previous)).at(-1)?.code)
    return
  const rest = value.slice(caret).split('\n', 1)[0]
  if (!before.slice(marker[0].length).trim() && !rest.trim()) {
    const outer = marker[0].replace(/^(?: {1,2}|\t)/, '')
    return replace(from, caret + rest.length, outer === marker[0] ? '' : outer)
  }
  const prefix = check ? check[1] + ' ] ' : marker[0]
  const next = prefix.replace(/\d+/, (number) => String(Number(number) + 1))
  return replace(caret, caret, '\n' + next)
}

const lines: Record<string, string> = {
  title: '## ',
  body: '',
  list: '- ',
  numbered: '1. ',
  quote: '> ',
  task: '- [ ] ',
}
const styles: Record<string, string> = {
  bold: '**',
  italic: '*',
  strike: '~~',
  highlight: '==',
  underline: '++',
  code: '`',
}

export const templates = {
  读书札记: '## 书名\n\n### 核心观点\n\n### 我的理解\n\n### 待查证\n- [ ] ',
  问答卡: '## 问题\n\n**答案**\n\n**依据**\n> ',
  填空题: '## 填空题\n\n把要回忆的词设为==高亮==。',
  复习计划: '## 复习计划\n\n- [ ] 回顾原文\n- [ ] 用自己的话复述\n- [ ] 整理疑问',
}

export function formatText(value: string, start: number, end: number, action: string) {
  if (action === 'divider') {
    const insert = (end && value[end - 1] !== '\n' ? '\n' : '') + '---'
    return replace(end, end, insert + (value[end] === '\n' ? '' : '\n'), end + insert.length + 1)
  }
  const style = styles[action]
  if (style) {
    const selected = value.slice(start, end)
    const length = style.length
    // A pair of asterisks is bold, and a triple combines bold and italic.
    const hasStyle = (left: string, right: string) => {
      if (!left.endsWith(style) || !right.startsWith(style)) return false
      return (
        style !== '*' ||
        !left.endsWith('**') ||
        !right.startsWith('**') ||
        (left.endsWith('***') && right.startsWith('***'))
      )
    }
    const wrapped = hasStyle(value.slice(0, start), value.slice(end))
    if (wrapped) return replace(start - length, end + length, selected, start - length, end - length)
    if (selected.length >= length * 2 && hasStyle(selected, selected)) {
      return replace(start, end, selected.slice(length, -length), start, end - length * 2)
    }
    return replace(start, end, style + selected + style, start + length, end + length)
  }

  if (Object.hasOwn(templates, action)) {
    const content = templates[action as keyof typeof templates]
    const title = end + (end && value[end - 1] !== '\n' ? 2 : 0)
    const insert = (title > end ? '\n\n' : '') + content + (end < value.length ? '\n' : '')
    if (action === '填空题')
      return replace(end, end, insert, title + content.indexOf('\n') + 2, title + content.length)
    return replace(end, end, insert, title + 3, title + content.indexOf('\n'))
  }

  const from = lineStart(value, start)
  const newline = value.indexOf('\n', end > start ? end - 1 : end)
  const to = newline < 0 ? value.length : newline
  const rows = value.slice(from, to).split('\n')
  if (action === 'complete') {
    // Work on source offsets rather than matching visible text. Repeated tasks
    // and fenced examples in the same note must remain independent.
    const checks = [...noteLines(value)].filter(
      (r) => r.offset >= from && r.offset <= to && r.checkbox !== undefined,
    )
    const done = checks.some((r) => !r.done)
    const chars = value.slice(from, to).split('')
    for (const r of checks) chars[r.checkbox! - from] = done ? 'x' : ' '
    return replace(from, to, chars.join(''), start, end)
  }
  if (action === 'indent' || action === 'outdent') {
    let offset = from,
      a = start,
      b = end
    const parts = rows.map((row) => {
      const padding = action === 'indent' ? 2 : -(row.match(/^(?: {1,2}|\t)/)?.[0].length ?? 0)
      if (start >= offset) a += Math.max(padding, offset - start)
      if (end >= offset) b += Math.max(padding, offset - end)
      offset += row.length + 1
      return padding > 0 ? '  ' + row : row.slice(-padding)
    })
    return replace(from, to, parts.join('\n'), a, b)
  }
  const same = rows.every((row) =>
    action === 'task'
      ? task.test(row)
      : action === 'numbered'
        ? /^[ \t]*\d+\. /.test(row)
        : row.trimStart().startsWith(lines[action]) && !task.test(row),
  )
  const insert = rows
    .map((row, i) => {
      const prefix = same ? '' : action === 'numbered' ? i + 1 + '. ' : lines[action]
      const old = task.exec(row) || list.exec(row) || heading.exec(row)
      const indent = old && action !== 'body' ? (old[0].match(/^[ \t]*/)?.[0] ?? '') : ''
      return indent + prefix + row.slice(old?.[0].length ?? 0)
    })
    .join('\n')
  return start === end
    ? replace(from, to, insert, Math.max(from, start + insert.length - (to - from)))
    : replace(from, to, insert, from, from + insert.length)
}
