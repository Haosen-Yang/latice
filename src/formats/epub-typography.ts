import { publisherInk } from './epub-ink'
import { authorRules, screenMedia } from './epub-css'
import { glossTokens } from './epub-inline'
import { decode, type EpubFace, type VerticalWriting } from './common'

type Resolve = (base: string, ref: string) => string
type Fonts = { index: number; faces: EpubFace[] }
const fontName = (text: string) =>
  text
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim()
    .toLowerCase()
const localFont = /\.(?:ttf|otf|woff2?)$/i
const fontSignatures = new Set(['OTTO', '\x00\x01\x00\x00', 'true', 'wOFF', 'wOF2'])

// Only unencrypted, recognised font binaries in this archive can be handed
// to FontFace. Neither external URLs nor local() names reach the reader.
function registerFont(
  style: string,
  base: string,
  files: Record<string, Uint8Array>,
  resolve: Resolve,
  fonts: Map<string, Fonts>,
) {
  if (fonts.size >= 32) return
  const properties = new Map<string, string>()
  for (const property of style.split(';')) {
    const at = property.indexOf(':')
    if (at > 0) properties.set(property.slice(0, at).trim().toLowerCase(), property.slice(at + 1).trim())
  }
  const name = fontName(properties.get('font-family') || '')
  if (!name || name.length > 128) return
  const weight = (properties.get('font-weight') || 'normal').toLowerCase()
  const italic = properties.get('font-style')?.toLowerCase() === 'italic'
  for (const match of (properties.get('src') || '').matchAll(/url\(\s*['"]?([^'"()]+?)['"]?\s*\)/gi)) {
    const key = resolve(base, match[1])
    if (!key || !localFont.test(key) || !Object.hasOwn(files, key)) continue
    const data = files[key]
    if (
      data.length < 12 ||
      data.length > 20 * 1024 * 1024 ||
      !fontSignatures.has(String.fromCharCode(...data.subarray(0, 4)))
    )
      continue
    const family = fonts.get(name) ?? { index: fonts.size, faces: [] as EpubFace[] }
    if (family.faces.length < 8 && !family.faces.some((f) => f.data === data && f.weight === weight))
      family.faces.push({
        data,
        weight: /^(normal|bold|[1-9]00)$/.test(weight) ? weight : 'normal',
        style: italic ? 'italic' : 'normal',
      })
    fonts.set(name, family)
    return
  }
}

type RuleValue = { token?: string; detail?: string; ink?: string; family?: string; important?: boolean }
function lengthInEm(raw: string) {
  const m = raw.match(/^(-?\d{0,3}\.?\d{1,3})(em|rem|px|pt|%)?$/)
  if (!m) return
  const n = Number(m[1])
  return +(n / (m[2] === '%' ? 100 : m[2] === 'px' ? 16 : m[2] === 'pt' ? 12 : 1)).toFixed(3)
}
// All CSS is reduced to private tokens and numeric values before the
// publisher's DOM is sanitised. No rule is ever attached to the document.
function declarations(style: string) {
  const values = new Map<string, RuleValue>()
  for (const declaration of style.split(';')) {
    const colon = declaration.indexOf(':')
    if (colon < 1) continue
    let name = declaration
      .slice(0, colon)
      .trim()
      .toLowerCase()
      .replace(/^(?:-webkit-|-epub-)/, '')
    const important = /!\s*important\s*$/i.test(declaration)
    const value = declaration
      .slice(colon + 1)
      .replace(/!\s*important\s*$/i, '')
      .trim()
      .toLowerCase()
    if (value.length > 256) continue
    if (name.startsWith('margin-')) {
      name = name
        .replace(/^margin-(?:inline-start|start)$/, 'margin-left')
        .replace(/^margin-(?:inline-end|end)$/, 'margin-right')
        .replace(/^margin-block-start$/, 'margin-top')
        .replace(/^margin-block-end$/, 'margin-bottom')
    }
    if (values.get(name)?.important && !important) continue
    if (name === 'margin' || name === 'margin-inline' || name === 'margin-block') {
      const lengths = value.split(/\s+/).map(lengthInEm)
      if (lengths.length > (name === 'margin' ? 4 : 2) || lengths.some((v) => v === undefined)) continue
      const [a, b = a, c = a, d = b] = lengths
      const sides =
        name === 'margin'
          ? [a, b, c, d]
          : name === 'margin-inline'
            ? [undefined, b, undefined, a]
            : [a, undefined, b, undefined]
      for (const [i, n] of sides.entries()) {
        const key = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'][i]
        if (n === undefined || (values.get(key)?.important && !important)) continue
        values.set(key, { important, detail: ['before', 'end', 'after', 'start'][i] + '=' + n })
      }
      continue
    }
    const item: RuleValue = {}
    switch (name) {
      case 'color':
        item.ink = publisherInk(value)
        break
      case 'font-family':
        item.family = value
        break
      case 'text-align-last':
        if (value === 'justify') item.token = 'distribute'
        break
      case 'text-align':
        if (/^(left|start|center|right|end|justify)$/.test(value)) item.token = value
        break
      case 'text-indent': {
        const n = lengthInEm(value)
        if (n === 0) item.token = 'flush'
        else if (n !== undefined) item.detail = 'indent=' + n
        break
      }
      case 'font-weight':
        if (/^(bold|bolder|[6-9]00)$/.test(value)) item.token = 'bold'
        if (/^(normal|400)$/.test(value)) item.token = 'regular'
        break
      case 'font-style':
        if (/^(italic|oblique)$/.test(value)) item.token = 'italic'
        if (value === 'normal') item.token = 'roman'
        break
      case 'text-decoration':
      case 'text-decoration-line':
        if (/^(underline|line-through|overline)$/.test(value)) item.token = value
        break
      case 'vertical-align':
        if (/^(super|sub)$/.test(value)) item.token = value
        break
      case 'white-space':
        if (value === 'nowrap') item.token = 'compact-run'
        if (/^(pre-wrap|pre-line|break-spaces|pre)$/.test(value)) item.token = 'verse'
        break
      case 'font-size': {
        const n = lengthInEm(value)
        if (n !== undefined && n > 0) item.detail = 'size=' + n
        if (/^(small|smaller)$/.test(value) || (n !== undefined && n < 0.92)) item.token = 'small'
        if (/^(large|larger)$/.test(value) || (n !== undefined && n >= 1.15)) item.token = 'large'
        break
      }
      case 'line-height':
      case 'letter-spacing':
      case 'margin-left':
      case 'margin-right':
      case 'margin-top':
      case 'margin-bottom': {
        const n = lengthInEm(value)
        const key = {
          'line-height': 'line',
          'letter-spacing': 'spacing',
          'margin-left': 'start',
          'margin-right': 'end',
          'margin-top': 'before',
          'margin-bottom': 'after',
        }[name]
        if (n !== undefined) item.detail = key + '=' + n
        break
      }
      case 'width':
      case 'height':
        if (/^(?:[01](?:\.\d+)?|2(?:\.0+)?)r?em$/.test(value)) item.token = 'inline-icon'
        if (name === 'width' && /^\d{1,3}(?:\.\d+)?%$/.test(value)) item.detail = 'width=' + parseFloat(value)
        break
      case 'float':
        if (/^(left|right)$/.test(value)) item.token = 'float-' + value
        break
      case 'text-emphasis':
      case 'text-emphasis-style':
        if (/\b(?:dot|sesame|circle|filled)\b/.test(value)) item.token = 'emphasis'
        break
      case 'text-combine-upright':
      case 'text-combine':
        if (/^(?:all|horizontal|digits(?: [24])?)$/.test(value)) item.token = 'combine'
        break
      case 'writing-mode':
        if (/^(vertical-rl|vertical-lr|horizontal-tb)$/.test(value)) item.token = value
        else if (value === 'tb-rl' || value === 'tb') item.token = 'vertical-rl'
        else if (value === 'tb-lr') item.token = 'vertical-lr'
        else if (value === 'lr-tb' || value === 'rl-tb') item.token = 'horizontal-tb'
        break
      case 'text-orientation':
        if (value === 'upright') item.token = 'upright'
        break
      case 'ruby-position':
        if (/^(?:under|after)$/.test(value)) item.token = 'ruby-under'
        if (value === 'inter-character') item.token = 'ruby-inter'
        break
      case 'ruby-align':
        if (/^(?:start|space-between|space-around)$/.test(value)) item.token = 'ruby-' + value
        break
      case 'text-autospace':
        if (value === 'no-autospace') item.token = 'no-autospace'
        break
      case 'page-break-after':
      case 'break-after':
        if (/^(?:always|column|page)$/.test(value)) item.token = 'break-after'
        else if (/^(?:avoid|avoid-column|avoid-page)$/.test(value)) item.token = 'keep-next'
        break
      case 'orphans':
      case 'widows':
        if (/^[1-4]$/.test(value)) item.detail = name + '=' + value
        break
      case 'page-break-before':
      case 'break-before':
        if (/^(?:always|column|page)$/.test(value)) item.token = 'break-before'
        else if (/^(?:avoid|avoid-column|avoid-page)$/.test(value)) item.token = 'keep-previous'
        break
      case 'page-break-inside':
      case 'break-inside':
        if (/^(?:avoid|avoid-column|avoid-page)$/.test(value)) item.token = 'keep'
        break
    }
    if (item.token || item.detail || item.ink || item.family) values.set(name, { ...item, important })
  }
  return values
}

type Entry = { selector: string; rank: number; order: number; values: Map<string, RuleValue> }
type Rules = Map<string, Entry[]>
function classify(
  blocks: ReturnType<typeof authorRules>['rules'],
  base: string,
  files: Record<string, Uint8Array>,
  resolve: Resolve,
  fonts: Map<string, Fonts>,
) {
  const rules: Rules = new Map()
  let order = 0
  for (const { header: headers, body } of blocks) {
    order++
    if (/^@font-face$/i.test(headers)) {
      registerFont(body, base, files, resolve, fonts)
      continue
    }
    const values = declarations(body)
    if (!values.size) continue
    for (let selector of headers.split(',')) {
      if (selector.length > 180) continue
      selector = selector
        .trim()
        .replace(/\b(?:xhtml|html)\|(?=[a-z*])/gi, '')
        .replace(/^html((?:[.#][\w-]+)*)\s*>?\s*body\b/i, '[data-epub-root]$1')
        .replace(/^(?:html|body|:root)\b/i, '[data-epub-root]')
        .replace(/\[epub\|type\b/g, '[epub\\:type')
      const simple = selector
        .replace(/\[data-epub-root\]/g, '')
        .replace(/:lang\([\w-]{1,24}\)/gi, '')
        .replace(/\[(?:epub\\:type|role|lang)[~|]?=["'][\w-]{1,48}["']\]/gi, '')
        .replace(
          /:(?:first-child|last-child|first-of-type|last-of-type|only-child|nth-child\((?:even|odd|[0-9]{1,4})\))/gi,
          '',
        )
      if (!selector || (simple && !/^[*.#\w\-\u0080-\uffff>+\s]+$/.test(simple))) continue
      // Reject arbitrary pseudos and expensive chains. The HTML parser is
      // inert and matches() is only called on candidates selected by key.
      if (selector.split(/[\s>+]+/).length > 9) continue
      const last = selector.split(/[\s>+]+/).at(-1)!
      const key =
        last.match(/^[a-z][\w-]*/i)?.[0].toLowerCase() || last.match(/[.#][\w\-\u0080-\uffff]+/)?.[0] || '*'
      const rank =
        (selector.match(/#/g)?.length || 0) * 1000 +
        (selector.match(/[.:]/g)?.length || 0) * 10 +
        (selector.match(/(?:^|[\s>+])[a-z]/gi)?.length || 0)
      const list = rules.get(key) ?? []
      if (list.length >= 128) continue
      // If the selector itself is the key, no selector engine call is needed.
      const filter = selector === key ? '' : selector
      if (filter) {
        try {
          document.documentElement.matches(filter)
        } catch {
          continue
        }
      }
      list.push({ selector: filter, rank, order, values })
      rules.set(key, list)
    }
  }
  return rules
}

export function epubTypography(files: Record<string, Uint8Array>, resolve: Resolve) {
  const cache = new Map<string, { rules: Rules; imports: string[] }>()
  const fonts = new Map<string, Fonts>()
  function parse(css: string, base: string) {
    const { imports, rules } = authorRules(css)
    return { rules: classify(rules, base, files, resolve, fonts), imports }
  }
  function applySheet(root: HTMLElement, path: string, source: string) {
    const sheets: Rules[] = []
    const seen = new Set<string>()
    function append(base: string, ref: string, depth: number) {
      if (depth > 4 || seen.size >= 16) return
      const key = resolve(base, ref)
      if (
        !key ||
        seen.has(key) ||
        !key.toLowerCase().endsWith('.css') ||
        !Object.hasOwn(files, key) ||
        files[key].length > 524288
      )
        return
      seen.add(key)
      let sheet = cache.get(key)
      if (!sheet) {
        sheet = parse(decode(files[key]), key)
        if (cache.size < 32) cache.set(key, sheet)
      }
      for (const child of sheet.imports) append(key, child, depth + 1)
      if (sheet.rules.size) sheets.push(sheet.rules)
    }
    for (const style of root.querySelectorAll('link[rel~="stylesheet" i][href],style')) {
      if (sheets.length >= 16) break
      if (!screenMedia(style.getAttribute('media') || '')) continue
      if (style.localName === 'style') {
        const css = style.textContent
        if (!css || css.length > 524288) continue
        const local = parse(css, path)
        for (const child of local.imports) append(path, child, 1)
        if (local.rules.size) sheets.push(local.rules)
      } else append(path, style.getAttribute('href')!, 0)
    }
    // Template fragments lose the html and body elements. Mirror their
    // explicit direction, language and style on a single inert container.
    let bodyStyle = ''
    for (const tag of ['html', 'body']) {
      const part = source.match(tag === 'html' ? /<html\b([^>]{0,4096})>/i : /<body\b([^>]{0,4096})>/i)
      if (!part || !part[1].trim()) continue
      const template = root.ownerDocument.createElement('template')
      template.innerHTML = '<div ' + part[1] + '></div>'
      const el = template.content.firstElementChild
      if (!el) continue
      if (el.className) root.className = (root.className + ' ' + el.className).trim()
      if (el.id) root.id = el.id
      const lang = el.getAttribute('lang') || el.getAttribute('xml:lang')
      if (lang && /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(lang)) root.lang = lang
      const direction = el.getAttribute('dir')
      if (direction === 'ltr' || direction === 'rtl') root.dir = direction
      if (el.hasAttribute('style')) bodyStyle += ';' + el.getAttribute('style')
    }
    root.setAttribute('data-epub-root', '')
    function styleNode(node: Element) {
      const cascade = new Map<string, { rank: number; order: number; value: RuleValue }>()
      let sheetIndex = 0
      function put(key: string, value: RuleValue, rank: number, order: number) {
        if (value.important) rank += 100000
        const current = cascade.get(key)
        if (!current || rank > current.rank || (rank === current.rank && order >= current.order))
          cascade.set(key, { rank, order, value })
      }
      function apply(entries?: Entry[]) {
        if (!entries) return
        for (const rule of entries) {
          if (rule.selector && !node.matches(rule.selector)) continue
          for (const [key, value] of rule.values) put(key, value, rule.rank, sheetIndex * 10000 + rule.order)
        }
      }
      const align = node.getAttribute('align')?.toLowerCase()
      if (align && /^(?:left|center|right|justify)$/.test(align)) put('text-align', { token: align }, -1, 0)
      if (node.localName === 'font')
        put('color', { ink: publisherInk(node.getAttribute('color') || '') }, -1, 0)
      for (const rules of sheets) {
        apply(rules.get('*'))
        apply(rules.get(node.localName))
        for (const name of node.classList) apply(rules.get('.' + name))
        if (node.id) apply(rules.get('#' + node.id))
        sheetIndex++
      }
      const inline = node === root ? bodyStyle : node.getAttribute('style')
      if (inline) for (const [key, value] of declarations(inline.slice(0, 4096))) put(key, value, 10000, 0)
      const tokens = new Set<string>()
      const details: string[] = []
      for (const { value } of cascade.values()) {
        if (value.token) tokens.add(value.token)
        if (value.ink) node.setAttribute('data-epub-color', value.ink)
        if (value.detail) details.push(value.detail)
        if (value.family) {
          for (const name of value.family.split(',')) {
            const family = fonts.get(fontName(name))
            if (!family) continue
            details.push('face=' + family.index)
            break
          }
        }
      }
      if (
        node.localName === 'img' &&
        (node.closest('sup') ||
          ['height', 'width'].some((size) =>
            /^(?:[1-9]|[12]\d|3[0-2])(?:px)?$/.test(node.getAttribute(size) ?? ''),
          ))
      )
        tokens.add('inline-icon')
      if (
        tokens.has('compact-run') &&
        (!/^(?:span|strong|em|i|small)$/.test(node.localName) || (node.textContent?.length || 0) > 8)
      )
        tokens.delete('compact-run')
      glossTokens(node, tokens)
      if (tokens.size) node.setAttribute('data-epub-style', Array.from(tokens).join(' '))
      if (details.length) node.setAttribute('data-epub-detail', details.join(' '))
    }
    styleNode(root)
    // Large single-file novels often repeat the same paragraph class tens
    // of thousands of times. Reuse only context-free declarations.
    const local =
      source.length >= 65536 &&
      sheets.length > 0 &&
      sheets.every((sheet) =>
        [...sheet.values()].every((entries) =>
          entries.every(({ selector }) => !/[>+\s:\[]/.test(selector.replace(/\[data-epub-root\]/g, ''))),
        ),
      )
    const flat = new Map<string, [string, string][]>()
    const attrs = ['data-epub-style', 'data-epub-detail', 'data-epub-color']
    for (const node of root.querySelectorAll(
      sheets.length
        ? '*'
        : '[align],[style],font[color],sup img,img[width],img[height],span[class],small[class],i[class],em[class]',
    )) {
      if (/^(style|script|link|meta|title|head)$/i.test(node.localName)) continue
      if (
        local &&
        /^(?:p|div|section|li)$/.test(node.localName) &&
        !node.id &&
        !node.hasAttribute('style') &&
        !node.hasAttribute('align')
      ) {
        const key = node.localName + ' ' + node.className
        const cached = flat.get(key)
        if (cached) {
          for (const [name, value] of cached) node.setAttribute(name, value)
          continue
        }
        styleNode(node)
        if (flat.size < 256)
          flat.set(
            key,
            attrs.filter((a) => node.hasAttribute(a)).map((a) => [a, node.getAttribute(a)!]),
          )
      } else styleNode(node)
    }
    root.removeAttribute('class')
    root.removeAttribute('id')
    root.removeAttribute('data-epub-root')
  }
  return {
    applySheet,
    resolveFont(index: number) {
      for (const family of fonts.values()) if (family.index === index) return family.faces
      return []
    },
  }
}

export function writingMode(root: HTMLElement, preferred?: VerticalWriting): VerticalWriting | undefined {
  function mode(el: Element) {
    return el
      .getAttribute('data-epub-style')
      ?.split(' ')
      .find((s) => s === 'vertical-rl' || s === 'vertical-lr' || s === 'horizontal-tb')
  }
  for (let el: Element | null = root; el; el = el.children.length === 1 ? el.firstElementChild : null) {
    const explicit = mode(el)
    if (explicit) return explicit === 'horizontal-tb' ? undefined : explicit
    if (el.children.length > 1) {
      const first = mode(el.firstElementChild!)
      if (first && Array.from(el.children).every((child) => mode(child) === first))
        return first === 'horizontal-tb' ? undefined : first
    }
  }
  return preferred
}
