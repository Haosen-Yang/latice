import { strToU8, zipSync } from 'fflate'
import { all, decode, escapeText, first, localAttr, readArchive, xml, type Chapter } from './common'

// Use our own small HTML vocabulary so older WebViews without MathML still
// display fractions and superscripts. No source elements or attributes pass through.
function math(node: Element, depth = 0): string {
  if (depth > 36) return escapeText(node.textContent || '')
  const nested = (el: Element) => math(el, depth + 1)
  const children = Array.from(node.children)
  const part = (tag: string) =>
    children
      .filter((c) => c.localName === tag)
      .map(nested)
      .join('')
  const character = (tag: string, fallback: string) => {
    const value = first(node, tag)
    return value ? escapeText(localAttr(value, 'val')) : fallback
  }
  switch (node.localName) {
    case 't':
      return escapeText(node.textContent || '')
    case 'f':
      return '<span class="om-frac"><span>' + part('num') + '</span><span>' + part('den') + '</span></span>'
    case 'rad':
      return (
        '<sup>' +
        part('deg') +
        '</sup><span class="om-radical"><span>√</span><span class="om-root">' +
        part('e') +
        '</span></span>'
      )
    case 'sSub':
    case 'sSup':
    case 'sSubSup':
    case 'nary': {
      const sub = part('sub'),
        sup = part('sup')
      const limits = (sub ? '<sub>' + sub + '</sub>' : '') + (sup ? '<sup>' + sup + '</sup>' : '')
      return node.localName === 'nary' ? character('chr', '∫') + limits + part('e') : part('e') + limits
    }
    case 'd':
      return (
        character('begChr', '(') +
        children
          .filter((c) => c.localName === 'e')
          .map(nested)
          .join(character('sepChr', '|')) +
        character('endChr', ')')
      )
    case 'm':
      return '<span class="om-matrix">' + part('mr') + '</span>'
    case 'mr':
      return (
        '<span>' +
        children
          .filter((c) => c.localName === 'e')
          .map((c) => '<span>' + nested(c) + '</span>')
          .join('') +
        '</span>'
      )
    case 'bar':
      return (
        '<span class="' +
        (character('pos', 'top') === 'bot' ? 'om-bottom' : 'om-root') +
        '">' +
        part('e') +
        '</span>'
      )
    case 'eqArr':
      return (
        '<span class="om-lines">' +
        children
          .filter((c) => c.localName === 'e')
          .map((c) => '<span>' + nested(c) + '</span>')
          .join('') +
        '</span>'
      )
    case 'sPre':
      return '<sub>' + part('sub') + '</sub><sup>' + part('sup') + '</sup>' + part('e')
    case 'limLow':
    case 'limUpp': {
      const limit = '<span class="om-limit">' + part('lim') + '</span>'
      const expr = '<span>' + part('e') + '</span>'
      return (
        '<span class="om-lines">' + (node.localName === 'limLow' ? expr + limit : limit + expr) + '</span>'
      )
    }
    case 'acc':
    case 'groupChr': {
      const accent = character('chr', node.localName === 'acc' ? '̂' : '⏟')
      const mark =
        '<span class="om-accent">' +
        (new Map([
          ['̂', 'ˆ'],
          ['⃗', '→'],
          ['̄', '¯'],
          ['̃', '˜'],
          ['̇', '˙'],
          ['̈', '¨'],
        ]).get(accent) || accent) +
        '</span>'
      const expr = '<span>' + part('e') + '</span>'
      const under = node.localName === 'groupChr' && character('pos', 'bot') === 'bot'
      return '<span class="om-lines">' + (under ? expr + mark : mark + expr) + '</span>'
    }
    case 'func':
      return part('fName') + ' ' + part('e')
    default:
      return children
        .filter((c) => !c.localName.endsWith('Pr'))
        .map(nested)
        .join('')
  }
}

export function prepareMath(buffer: ArrayBuffer, body?: Uint8Array, chartIds?: Map<string, number>) {
  if (!body || (!chartIds?.size && !decode(body).includes('oMath'))) return
  const doc = xml(body, 'word/document.xml')
  const eq = all(doc, 'oMath')
  const drawings = (chartIds?.size ? all(doc, 'drawing') : []).flatMap((drawing) => {
    const chart = first(drawing, 'chart')
    const index = chart && chartIds?.get(localAttr(chart, 'id'))
    return index != null && drawing.parentElement?.localName === 'r' ? [{ drawing, index }] : []
  })
  if (!eq.length && !drawings.length) return
  const prefix = 'LATICEOM' + Math.random().toString(36).slice(2) + 'X'
  const formulas: string[] = []
  const w = doc.documentElement.namespaceURI
  for (const item of eq) {
    const index = formulas.push('<span class="om-formula" role="math">' + math(item) + '</span>') - 1
    const run = doc.createElementNS(w, 'w:r')
    const t = doc.createElementNS(w, 'w:t')
    t.textContent = prefix + index + 'END'
    run.append(t)
    item.replaceWith(run)
  }
  for (const block of all(doc, 'oMathPara')) {
    const runs = Array.from(block.children).filter((child) => child.localName === 'r')
    if (block.parentElement?.localName === 'p') block.replaceWith(...runs)
    else {
      const p = doc.createElementNS(w, 'w:p')
      p.append(...runs)
      block.replaceWith(p)
    }
  }
  for (const { drawing, index } of drawings) {
    const t = doc.createElementNS(w, 'w:t')
    t.textContent = prefix + 'CHART' + index + 'END'
    drawing.replaceWith(t)
  }
  // Repack only documents containing equations or local chart references.
  // all relationships and Mammoth's external-file restrictions.
  const files = readArchive(new Uint8Array(buffer), (name) => name !== 'word/document.xml')
  files['word/document.xml'] = strToU8(new XMLSerializer().serializeToString(doc))
  const patched = zipSync(files, { level: 0 })
  const token = new RegExp(prefix + '(\\d+)END', 'g')
  const chartToken = new RegExp(prefix + 'CHART(\\d+)END', 'g')
  return {
    buffer: patched.buffer as ArrayBuffer,
    restore(chapters: Chapter[]) {
      for (const chapter of chapters) {
        chapter.html = chapter.html
          .replace(token, (_, id) => formulas[Number(id)] || '')
          .replace(
            chartToken,
            (_, id) =>
              '<a data-chapter="' +
              chapters.length +
              '" data-fragment="word-chart-' +
              id +
              '">图表 ' +
              (Number(id) + 1) +
              '</a>',
          )
        chapter.title = chapter.title.replace(token, '公式').replace(chartToken, '图表')
      }
    },
  }
}
