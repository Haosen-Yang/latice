// Multi-tier ruby is not consistently laid out by Android's HTML engine.
// Keep the original text nodes and document order, including hidden fallback
// parentheses, because selections, search and annotations count those offsets.
const styleKey = 'data-epub-style'
function extra(element: Element, name: string) {
  const current = element.getAttribute(styleKey)
  element.setAttribute(styleKey, current ? current + ' ' + name : name)
}
function inline(source: Element, style: string) {
  const el = source.ownerDocument.createElement('span')
  for (const attr of ['id', 'lang', 'dir', 'title', styleKey, 'data-epub-detail', 'data-epub-color']) {
    const value = source.getAttribute(attr)
    if (value !== null) el.setAttribute(attr, value)
  }
  extra(el, style)
  el.appendChild(extract(source))
  source.replaceWith(el)
  return el
}
function extract(node: Element) {
  const root = node.ownerDocument.createDocumentFragment()
  while (node.firstChild) root.appendChild(node.firstChild)
  return root
}
export function normalizeRuby(root: HTMLElement) {
  for (const ruby of root.querySelectorAll('ruby')) {
    const bases = Array.from(ruby.querySelectorAll(':scope > rb'))
    const tiers = Array.from(ruby.querySelectorAll(':scope > rtc'))
    const plain = Array.from(ruby.querySelectorAll(':scope > rt'))
    if (!tiers.length && bases.length < 2) continue
    if (tiers.length + (plain.length ? 1 : 0) > 2 || ruby.querySelector('ruby,img,br,table')) continue
    const rows = tiers.map((r) => Array.from(r.querySelectorAll(':scope > rt')))
    if (plain.length) rows.unshift(plain)
    if (!rows.length || !rows.every((r) => r.length) || bases.length > 12) continue
    if (bases.length) {
      // A free text node outside the explicit bases is meaningful. Let
      // native ruby handle a mixed or malformed sequence instead.
      if (Array.from(ruby.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim())) continue
      if (Array.from(ruby.children).some((n) => !['rb', 'rt', 'rtc', 'rp'].includes(n.localName))) continue
    }
    const count = bases.length || 1
    const spans = rows.map((row) =>
      row.map((rt) => Number(rt.getAttribute('rbspan') || (row.length === 1 ? count : 1))),
    )
    if (
      !spans.every(
        (row) =>
          row.every((n) => Number.isInteger(n) && n > 0 && n <= count) &&
          row.reduce((a, b) => a + b, 0) === count,
      )
    )
      continue
    if (!bases.length) {
      // <ruby>漢<rtc>...</rtc><rtc>...</rtc></ruby>
      const start = ruby.ownerDocument.createElement('span')
      for (const node of Array.from(ruby.childNodes)) {
        if (node.nodeType === 1 && ['rt', 'rtc', 'rp'].includes((node as Element).localName)) break
        start.appendChild(node)
      }
      ruby.prepend(start)
      bases.push(start)
    }
    for (const base of bases) inline(base, 'ruby-base')
    for (const [i, row] of rows.entries())
      for (const [j, rt] of row.entries()) {
        const n = spans[i][j]
        inline(rt, (i ? 'ruby-second' : 'ruby-first') + (n === 1 ? '' : ' ruby-span-' + n))
      }
    for (const tier of tiers) inline(tier, 'ruby-tier')
    for (const rp of ruby.querySelectorAll(':scope > rp')) inline(rp, 'ruby-fallback')
    inline(ruby, 'ruby-grid')
  }
}
const namedGloss =
  /(?:^|\s)(?:wari[-_]?chu|jia[-_]?zhu|shuang[-_]?hang[-_]?(?:jia[-_]?)?zhu|雙行夾註|双行夹注|雙行註|双行注|夾註|夹注|interlinear[-_]note)(?=\s|$)/i
const cjk = /^[\p{Script=Han}\u3000-\u303F\uFF01-\uFF60\uFE00-\uFE0F\u{E0100}-\u{E01EF}]+$/u
function columns(text: string) {
  const trimmed = text.trim()
  if (trimmed.length > 64 || !cjk.test(trimmed)) return 0
  return Array.from(trimmed.replace(/[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu, '')).length
}
export function glossTokens(node: Element, tokens: Set<string>) {
  if (
    !/^(span|small|i|em)$/.test(node.localName) ||
    !namedGloss.test(node.getAttribute('class') || '') ||
    node.closest('ruby,a,sup,sub') ||
    node.querySelector('img,ruby,table')
  )
    return
  const gloss = node.textContent?.trim()
  if (!gloss) return
  tokens.add('gloss')
  const br = node.querySelectorAll('br')
  if (br.length === 1 && br[0].parentElement === node) {
    const text = ['', '']
    let line = 0
    for (const part of node.childNodes)
      if (part === br[0]) line++
      else text[line] += part.textContent || ''
    const sizes = text.map(columns)
    if (sizes.every((n) => n > 0 && n <= 12)) {
      tokens.add('gloss-' + Math.max(2, ...sizes))
      tokens.add('gloss-lines')
    }
  } else if (!br.length) {
    const count = columns(gloss)
    if (count >= 4 && count <= 24) tokens.add('gloss-' + Math.ceil(count / 2))
  }
}
