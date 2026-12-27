import type { ParsedDocument } from './formats/common'
import type { Target } from './Find'

export type FootnotePreview = {
  label: string
  html: string
  dest?: Target
}

const typeWords = (el: Element) =>
  [el.getAttribute('epub:type'), el.getAttribute('role'), el.getAttribute('class')]
    .join(' ')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
const noteId =
  /^_?(?:fn|ftn|en|footnote|endnote|rearnote|note|zhushi|脚注|注释?|尾注)[._:-]*[0-9０-９一二三四五六七八九十]/i
const number =
  /^(?:注释?|脚注|尾注|note|footnote)?\s*[[［【(（〔〈]?\s*([\d０-９]{1,6}|[一二三四五六七八九十百零〇]{1,6}|[①-⑳❶-❿]|[*†‡※]{1,4})\s*[\]］】)）〕〉.、]?$/i
const backText =
  /^(?:[↩↪↵⤴⤶↑⇧⇑⬆⮌⮍⟲⤒←⇠^︎️\s]+|返回(?:原文|正文|本文|上文)?|回到(?:原文|正文)|back(?: to (?:text|reference))?)$/i

/** Called while the original EPUB semantics are available. Classes and roles
 * themselves are discarded by cleanMarkup, only the derived flags survive. */
export function markNoteBodies(root: HTMLElement) {
  const ids = new Set<string>()
  const mark = (item: Element) => {
    if (item.localName === 'a') return
    item.setAttribute('data-note-body', 'true')
  }
  for (const item of root.querySelectorAll('[epub\\:type],[role],[class*="note" i],.注释,.脚注,.尾注')) {
    const words = typeWords(item)
    if (words.some((word) => /^(?:doc-)?(?:footnote|endnote|rearnote|note|注释|脚注|尾注)$/.test(word)))
      mark(item)
    else if (words.some((word) => /^(?:doc-)?(?:footnotes|endnotes|rearnotes|notes)$/.test(word))) {
      for (const entry of item.querySelectorAll(
        ':scope > :is(li,aside,dd), :scope > :is(ol,ul) > li, :scope > [data-book-id]',
      ))
        mark(entry)
    }
  }
  for (const item of root.querySelectorAll('[data-note-body][data-book-id],[data-note-body] [data-book-id]'))
    ids.add(item.getAttribute('data-book-id')!)
  return ids
}

export function isReturnLink(link: Element, anchor: string) {
  return (
    typeWords(link).some((word) =>
      /^(?:doc-)?(?:backlink|backref|(?:fn|footnote|endnote)[_-]?back(?:link|ref)?)$/.test(word),
    ) ||
    /^_?(?:fn|ftn|en|note|footnote|endnote)[-_:]?ref[-_:]?\d/i.test(anchor) ||
    backText.test(link.textContent?.trim() || '')
  )
}

export function isNoteReference(link: Element, ref: string, anchor: string) {
  const words = typeWords(link)
  if (
    words.some((word) =>
      /^(?:doc-)?(?:noteref|footnoteref|endnoteref|fnref|reference-noteref|(?:foot|end|rear)?note[-_]?(?:ref|link)?|脚注|尾注|注释)$/.test(
        word,
      ),
    )
  )
    return true
  if (
    anchor &&
    /(?:^|[\\/])(?:footnotes?|endnotes?|rearnotes?|notes?|注释|脚注|尾注)(?:[-_]\d+)?\.x?html?(?:[#?]|$)/i.test(
      ref,
    )
  )
    return true
  return (
    !!anchor &&
    (noteId.test(anchor) ||
      !!link.querySelector('sup') ||
      !!link.closest('sup,[role="doc-noteref"],[epub\\:type~="noteref"]') ||
      /^[[［【〔][0-9０-９一二三四五六七八九十]+[\]］】〕]$/.test(link.textContent?.trim() || ''))
  )
}

export function noteLabel(link: Element, anchor: string) {
  for (const value of [
    link.getAttribute('data-note-label'),
    link.textContent,
    link.getAttribute('aria-label'),
    link.querySelector('img')?.getAttribute('alt'),
    link.getAttribute('title'),
  ]) {
    const label = value?.trim().match(number)?.[1]
    if (label) return label
  }
  return anchor.match(/(?:^|[^\d])([\d０-９]{1,6}|[一二三四五六七八九十百零〇]{1,6})$/)?.[1] || ''
}

const wrapper = 'aside,li,dd,section,article,blockquote,div'
const entry = '[data-note-body],aside,li,dd'
const visible = (el: Element) => !!el.textContent?.trim() || !!el.querySelector('img')

// Older books often place a named, empty anchor immediately before a paragraph.
// Walk only as far as the next note, heading or section boundary.
function noteContent(start: Element, standalone: boolean) {
  const root = start.ownerDocument.createElement('div')
  let block = start.closest(entry) || start.closest('p,dt') || start
  if (!block.matches(wrapper + ',p,dt')) block = block.closest('p,dt') || block
  const next = block.nextSibling
  const numbered = number.test(block.textContent?.trim() || '')
  const empty = !visible(block)
  const structured = block.matches(wrapper) && !empty && !numbered
  const following = block.nextElementSibling
  root.append(block)
  if (structured) return root
  const extra: Node[] = []
  let foundNext = false
  for (let sibling = next; sibling; sibling = sibling.nextSibling) {
    if (sibling.nodeType === 1) {
      const el = sibling as Element
      if (
        el === following &&
        (numbered || empty) &&
        el.matches(wrapper) &&
        !el.hasAttribute('data-book-id')
      ) {
        root.append(el)
        return root
      }
      if (el.matches('h1,h2,h3,h4,h5,h6,hr,header,footer,section,article')) break
      if (
        el.matches('[data-book-id],[data-note-body],aside,li,dt') ||
        el.querySelector('[data-note-body],[data-book-id]')
      ) {
        foundNext = true
        break
      }
    }
    extra.push(sibling)
  }
  if (standalone || numbered || empty || foundNext || block.matches('dt,[data-note-body]')) {
    for (const node of extra) root.append(node)
  }
  return root
}

const allowed = new Set(
  'div span p blockquote aside section article strong b em i u s del ins code pre kbd sub sup mark small abbr q cite ruby rb rt rp ul ol li dl dt dd br wbr img figure figcaption table caption thead tbody tfoot th td tr'.split(
    ' ',
  ),
)
const safeImage = /^data:image\/(?:png|jpe?g|webp|gif|bmp|avif);base64,[a-z0-9+/]+=*$/i

// The source is sanitised chapter HTML. Reuse only text, inert typesetting,
// already embedded raster images and normalised colours in the preview.
// Internal nested notes become local buttons. No href, publisher URLs, styles,
// handlers or IDs are copied.
function cleanPreview(root: HTMLElement, source: number, ref: string | null, label: string) {
  for (const element of root.querySelectorAll(
    'script,style,template,iframe,object,embed,svg,math,link,meta,[data-note-back]',
  ))
    element.remove()
  const nested = new Map<Element, HTMLButtonElement>()
  for (const link of root.querySelectorAll('a')) {
    const text = link.textContent?.trim() || ''
    if (
      isReturnLink(link, link.getAttribute('data-fragment') || '') ||
      (Number(link.getAttribute('data-chapter')) === source &&
        link.hasAttribute('data-chapter') &&
        ((ref && link.getAttribute('data-fragment') === ref) ||
          (!link.dataset.footnote && number.test(text))))
    ) {
      link.remove()
      continue
    }
    if (
      link.dataset.footnote &&
      (link.dataset.chapter !== undefined || link.dataset.noteFile !== undefined)
    ) {
      const control = root.ownerDocument.createElement('button')
      control.type = 'button'
      control.dataset.footnote = 'true'
      for (const key of ['chapter', 'noteFile', 'fragment', 'noteLabel'] as const) {
        if (link.dataset[key] !== undefined) control.dataset[key] = link.dataset[key]
      }
      const title = noteLabel(link, link.dataset.fragment || '')
      control.textContent = text || (title ? '[' + title + ']' : '注')
      control.setAttribute('aria-label', '查看脚注 ' + (title || text))
      nested.set(link, control)
    } else link.replaceWith(...link.childNodes)
  }
  for (const item of root.querySelectorAll('*')) {
    const control = nested.get(item)
    if (control) {
      item.replaceWith(control)
      continue
    }
    if (!allowed.has(item.localName) || item.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
      item.replaceWith(...item.childNodes)
      continue
    }
    const color = item.getAttribute('data-epub-color')
    const src = item.getAttribute('src'),
      alt = item.getAttribute('alt') || ''
    for (const key of item.getAttributeNames()) item.removeAttribute(key)
    if (color && /^#[a-f\d]{6}$/i.test(color)) item.setAttribute('data-epub-color', color)
    if (item.localName === 'img') {
      if (src && safeImage.test(src)) {
        item.setAttribute('src', src)
        item.setAttribute('alt', alt)
      } else item.replaceWith(alt)
    }
  }
  if (label) {
    const first = root.querySelector('sup,span,dt')
    if (
      first &&
      number.exec(first.textContent?.trim() || '')?.[1] === label &&
      root.textContent?.trimStart().startsWith(first.textContent?.trim() || '')
    )
      first.remove()
  }
  for (const p of root.querySelectorAll('p,dt,span,sup'))
    if (!visible(p) && !p.querySelector('br')) p.remove()
}

export function footnotePreview(
  doc: ParsedDocument,
  link: HTMLElement,
  source: number,
): FootnotePreview | undefined {
  const { fragment: anchor, noteFile, footnote } = link.dataset
  if ((!footnote && !anchor) || link.dataset.noteBack) return
  const chapter = Number(link.dataset.chapter)
  const html = noteFile === undefined ? doc.chapters[chapter]?.html : doc.resolveNoteFile?.(Number(noteFile))
  if (!html || (!footnote && !html.includes('data-note-body'))) return
  const template = document.createElement('template')
  template.innerHTML = html
  const content = template.content
  // Never interpolate publisher-controlled IDs into selectors.
  const target = anchor
    ? Array.from(content.querySelectorAll('[data-book-id]')).find(
        (el) => el.getAttribute('data-book-id') === anchor,
      )
    : content.querySelector('[data-note-body],aside,li,dd') ||
      content.querySelector('p,div') ||
      content.firstElementChild
  if (!target || (!footnote && !target.closest('[data-note-body]'))) return
  const label = noteLabel(link, anchor || '')
  const body = noteContent(target, noteFile !== undefined || !anchor)
  const ref =
    link.closest('[data-book-id]')?.getAttribute('data-book-id') ||
    link.querySelector('[data-book-id]')?.getAttribute('data-book-id') ||
    null
  cleanPreview(body, source, ref, label)
  if (!visible(body)) return
  return {
    label,
    html: body.innerHTML,
    dest: noteFile === undefined ? { chapter, anchor, quote: '', offset: 0 } : undefined,
  }
}
