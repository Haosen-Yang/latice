import DOMPurify from 'dompurify'
import { normalizeRuby } from './epub-inline'
import type { Chapter } from './common'
import { isNoteReference, isReturnLink, markNoteBodies, noteLabel } from '../footnotes'

const tags = (
  'div section article p aside header footer main span h1 h2 h3 h4 h5 h6 hr br a img figure figcaption ' +
  'table caption thead tbody tfoot tr th td blockquote ol ul li dl dt dd strong b i em u s del ins ' +
  'mark pre code kbd samp sup sub small big ruby rt rp rb bdi bdo abbr cite q time address wbr'
).split(' ')
const safeImage = /^data:image\/(?:png|jpe?g|webp|gif|bmp|avif);base64,[a-z0-9+/]+=*$/i

interface References {
  image?: (ref: string) => string | undefined
  chapter?: (ref: string) => number | undefined
  noteFile?: (ref: string) => number | undefined
  typography?: (root: HTMLElement, source: string) => void
}

export function fragmentOf(ref: string) {
  const hash = ref.indexOf('#')
  if (hash < 0 || hash + 1 === ref.length) return
  const fragment = ref.slice(hash + 1)
  try {
    return decodeURIComponent(fragment)
  } catch {
    return fragment
  }
}

// Keep images and custom elements inert until URLs and markup are sanitised.
export function inertMarkup(source: string) {
  const doc = document.implementation.createHTMLDocument('')
  const template = doc.createElement('template')
  template.innerHTML = source
  const root = doc.createElement('div')
  root.appendChild(template.content)
  return root
}

export function cleanMarkup(source: string, refs: References = {}) {
  const root = inertMarkup(source)
  const doc = root.ownerDocument
  for (const el of root.querySelectorAll(
    '[data-epub-style],[data-epub-color],[data-epub-detail],[data-epub-root]',
  )) {
    el.removeAttribute('data-epub-detail')
    el.removeAttribute('data-epub-root')
    el.removeAttribute('data-epub-style')
    el.removeAttribute('data-epub-color')
  }
  refs.typography?.(root, source)
  if (refs.typography && /<(?:rtc|rb)\b/i.test(source)) normalizeRuby(root)
  // Keep only extracted attributes, including on legacy <font> elements.
  const accents = ['data-epub-color', 'data-epub-style', 'data-epub-detail']
  for (const font of root.querySelectorAll('font')) {
    const span = doc.createElement('span')
    for (const key of [...accents, 'id', 'lang'])
      if (font.hasAttribute(key)) span.setAttribute(key, font.getAttribute(key)!)
    span.append(...font.childNodes)
    font.replaceWith(span)
  }
  root
    .querySelectorAll('head,base,title,script,style,iframe,object,embed,template,link,meta,noscript')
    .forEach((el) => el.remove())
  for (const svg of root.querySelectorAll('svg')) {
    // A number of EPUB cover pages wrap a single JPEG in an SVG viewport.
    for (const image of svg.querySelectorAll('image')) {
      const img = doc.createElement('img')
      img.setAttribute('src', image.getAttribute('href') || image.getAttribute('xlink:href') || '')
      svg.before(img)
    }
    svg.remove()
  }
  for (const el of root.querySelectorAll(
    '[data-chapter],[data-book-id],[data-fragment],[data-footnote],[data-note-file],[data-note-label],[data-note-body],[data-note-back],[src]:not(img)',
  )) {
    el.removeAttribute('data-book-id')
    el.removeAttribute('data-fragment')
    el.removeAttribute('data-footnote')
    el.removeAttribute('data-note-body')
    el.removeAttribute('data-note-back')
    el.removeAttribute('data-note-file')
    el.removeAttribute('data-note-label')
    el.removeAttribute('data-chapter')
    if (el.localName !== 'img') el.removeAttribute('src')
  }
  for (const img of root.querySelectorAll('img')) {
    const ref = img.getAttribute('src')?.trim() || img.getAttribute('data-src')?.trim() || ''
    const src = safeImage.test(ref) ? ref : refs.image?.(ref)
    if (src && safeImage.test(src)) img.setAttribute('src', src)
    else img.replaceWith(img.getAttribute('alt') || '')
  }
  // Keep publisher anchors as inert text attributes, never as live IDs or URLs.
  if (refs.chapter) {
    for (const el of root.querySelectorAll('[id],a[name]')) {
      const value = el.id || el.getAttribute('name')
      if (value) el.setAttribute('data-book-id', value)
    }
  }
  const localNotes = refs.chapter ? markNoteBodies(root) : new Set<string>()
  let serial = 0
  for (const link of root.querySelectorAll('a')) {
    const ref = link.getAttribute('href')?.trim()
    const destination = ref && refs.chapter ? refs.chapter(ref) : undefined
    const anchor = ref && fragmentOf(ref)
    const back = !!ref && isReturnLink(link, anchor || '')
    const isNote =
      !!ref &&
      !back &&
      (isNoteReference(link, ref, anchor || '') ||
        (ref.startsWith('#') && !!anchor && localNotes.has(anchor)))
    const file = isNote && destination === undefined ? refs.noteFile?.(ref!) : undefined
    if (back) link.setAttribute('data-note-back', 'true')
    if (destination === undefined && file === undefined) {
      const attributes = ['data-book-id', 'data-note-back', ...accents].filter((key) =>
        link.hasAttribute(key),
      )
      if (attributes.length) {
        const anchor = doc.createElement('span')
        for (const key of attributes) anchor.setAttribute(key, link.getAttribute(key)!)
        anchor.append(...link.childNodes)
        link.replaceWith(anchor)
      } else link.replaceWith(...link.childNodes)
      continue
    }
    if (file !== undefined) link.setAttribute('data-note-file', String(file))
    else link.setAttribute('data-chapter', String(destination))
    if (anchor) link.setAttribute('data-fragment', anchor)
    if (isNote) {
      link.setAttribute('data-footnote', 'true')
      serial++
      // Keep generated markers out of textContent so bookmarks, narration and
      // saved selection offsets still refer to the original publisher text.
      if (!link.textContent?.trim() && !link.querySelector('img')) {
        const label = noteLabel(link, anchor || '') || String(serial)
        link.setAttribute('data-note-label', label)
        link.setAttribute('title', '脚注 ' + label)
      }
    }
  }
  DOMPurify.sanitize(root, {
    IN_PLACE: true,
    ALLOWED_TAGS: tags,
    ALLOWED_ATTR: [
      'src',
      'alt',
      'title',
      'lang',
      'dir',
      'colspan',
      'rowspan',
      'start',
      'data-chapter',
      'data-book-id',
      'data-fragment',
      'data-footnote',
      'data-note-body',
      'data-note-back',
      'data-note-file',
      'data-note-label',
      'data-epub-style',
      'data-epub-color',
      'data-epub-detail',
    ],
    // EPUB IDs such as "fn:12" are opaque keys, never href/src values.
    ADD_URI_SAFE_ATTR: ['data-book-id', 'data-fragment'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  })
  const bodyAttrs = [...accents, 'lang', 'dir']
  if (refs.typography && bodyAttrs.some((key) => root.hasAttribute(key))) {
    const wrapper = doc.createElement('div')
    for (const key of bodyAttrs)
      if (root.hasAttribute(key)) wrapper.setAttribute(key, root.getAttribute(key)!)
    // append(...nodes) overflows the argument stack on very long chapters.
    while (root.firstChild) wrapper.appendChild(root.firstChild)
    root.append(wrapper)
  }
  return root
}

export function hasBody(el: Element) {
  return !!(el.textContent?.trim() || el.querySelector('img'))
}

export function htmlChapters(source: string, fallback: string): Chapter[] {
  // Mammoth emits ordinary local fragment links for Word footnotes, endnotes
  // and TOC entries. Resolve them after heading-based chapter splitting. No
  // external address, source ID or link handler survives sanitisation.
  const anchors = /<a\s[^>]*href\s*=\s*["']?#/i.test(source)
  const root = cleanMarkup(
    source,
    anchors ? { chapter: (ref) => (ref.startsWith('#') && fragmentOf(ref) ? 0 : undefined) } : {},
  )
  const heading = root.querySelector(':scope > h1') ? 'h1' : 'h2'
  const blocks: { title: string; body: HTMLElement }[] = []
  let block = root.ownerDocument.createElement('div')
  let title = fallback
  function flush() {
    if (hasBody(block)) blocks.push({ title, body: block })
    block = root.ownerDocument.createElement('div')
  }
  for (const node of Array.from(root.childNodes)) {
    if (node.nodeName.toLowerCase() === heading && node.textContent?.trim()) {
      flush()
      title = node.textContent.trim().slice(0, 140)
    }
    block.appendChild(node)
  }
  flush()
  if (anchors) {
    const chapters = new Map<string, number>()
    blocks.forEach(({ body }, i) => {
      for (const el of body.querySelectorAll('[data-book-id]')) {
        const name = el.getAttribute('data-book-id')!
        if (!chapters.has(name)) chapters.set(name, i)
      }
    })
    for (const { body } of blocks)
      for (const a of body.querySelectorAll('a[data-fragment]')) {
        const dest = chapters.get(a.getAttribute('data-fragment')!)
        if (dest === undefined) a.replaceWith(...a.childNodes)
        else a.setAttribute('data-chapter', String(dest))
      }
  }
  return blocks.map(({ title, body }) => ({ title, html: body.innerHTML }))
}

export { textChapters } from './text'
