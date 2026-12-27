import {
  all,
  archiveImages,
  content,
  decode,
  escapeText,
  first,
  localAttr,
  resolvePath,
  xml,
  type ContentsEntry,
  type ParsedDocument,
} from './common'
import { unpackEpub, unpackComic } from './epub-archive'
import { archiveCost } from '../reading-cache'
import { cleanMarkup, fragmentOf, inertMarkup } from './markup'
import { epubTypography, writingMode } from './epub-typography'
import { plainChapter } from './epub-prose'

export function parseComic(bytes: Uint8Array, title: string): ParsedDocument {
  return openComic(unpackComic(bytes), title)
}

export function openComic(files: Archive, title: string): ParsedDocument {
  const image = archiveImages(files)
  const sort = new Intl.Collator('zh-CN', { numeric: true })
  const paths = Object.keys(files)
    .filter((key) => files[key].length)
    .sort(sort.compare)
  if (!paths.length) throw new Error('压缩包中没有图片。支持 JPG、PNG、WebP、GIF、BMP 和 AVIF。')
  const pages = new Map<number, string>()
  let retained = 0
  // Never convert hundreds of full-resolution images to base64 at once.
  function page(i: number) {
    const cached = pages.get(i)
    if (cached) return cached
    const result = '<img src="' + image(paths[i]) + '" alt="第 ' + (i + 1) + ' 页">'
    pages.set(i, result)
    retained += result.length
    for (const [index, html] of pages) {
      if (pages.size === 1 || (pages.size <= 3 && retained <= 5 * 1024 * 1024)) break
      pages.delete(index)
      retained -= html.length
    }
    return result
  }
  const doc: ParsedDocument = {
    title,
    cover: image(paths[0]),
    layout: 'slides',
    chapters: paths.map((_, i) => ({
      title: '第 ' + (i + 1) + ' 页',
      get html() {
        return page(i)
      },
    })),
  }
  archiveCost.set(doc, paths.reduce((n, key) => n + files[key].length, 0) * 2)
  return doc
}

type Archive = ReturnType<typeof unpackEpub>
type Resolve = (base: string, ref: string) => string

// Resolve exact archive names first. A surprising number of PC-generated
// packages spell the same path with different casing or backslashes.
function archivePaths(files: Archive): Resolve {
  let aliases: Map<string, string> | undefined
  const canonical = (path: string) => path.replaceAll('\\', '/').normalize('NFC').toLowerCase()
  return (base, ref) => {
    const path = resolvePath(base.replaceAll('\\', '/'), ref.replaceAll('\\', '/'))
    if (!path || Object.hasOwn(files, path)) return path
    aliases ??= new Map(Object.keys(files).map((key) => [canonical(key), key]))
    return aliases.get(canonical(path)) ?? path
  }
}

// Ruby readings are meaningful on the page, but repeating them after each
// character in a chapter title makes navigation hard to scan.
function headingText(element: Element | null) {
  if (!element) return ''
  const skip =
    'rt,rp,rtc,script,style,[data-epub-style~="ruby-first"],[data-epub-style~="ruby-second"],[data-epub-style~="ruby-fallback"]'
  if (!element.querySelector(skip)) return content(element)
  const copy = element.cloneNode(true) as Element
  for (const item of copy.querySelectorAll(skip)) item.remove()
  return content(copy)
}
function hasText(root: Element) {
  const walker = root.ownerDocument.createTreeWalker(root, 4)
  let text: Node | null
  while ((text = walker.nextNode())) if (text.nodeValue?.trim()) return true
  return false
}
function navigation(
  file: Uint8Array | undefined,
  path: string,
  resolve: Resolve,
  positions: Map<string, number>,
) {
  const entries: ContentsEntry[] = []
  if (!file) return entries
  const seen = new Set<string>()
  function append(ref: string | null | undefined, title: string, depth: number) {
    if (!ref || !title) return
    const page = positions.get(resolve(path, ref))
    if (page === undefined) return
    const anchor = fragmentOf(ref)
    const key = page + '#' + (anchor || '')
    if (seen.has(key)) return
    seen.add(key)
    entries.push({ page, title: title.replace(/\s+/g, ' '), anchor, depth: Math.min(depth, 6) })
  }
  const source = decode(file)
  // NCX is XML. Parsing it as HTML nests siblings under self-closing content
  // tags and loses namespace-prefixed labels.
  if (/\.ncx$/i.test(path) || /<(?:[\w.-]+:)?navMap\b/i.test(source)) {
    const root = new DOMParser().parseFromString(source, 'application/xml')
    for (const point of all(root, 'navPoint')) {
      let depth = 0
      for (let parent = point.parentElement; parent?.localName === 'navPoint'; parent = parent.parentElement)
        depth++
      append(first(point, 'content')?.getAttribute('src'), content(first(point, 'navLabel')), depth)
    }
    if (entries.length) return entries
  }
  const root = inertMarkup(source)
  const navs = Array.from(root.querySelectorAll('nav'))
  const nav =
    navs.find(
      (el) =>
        el.getAttribute('epub:type')?.split(/\s+/).includes('toc') || el.getAttribute('role') === 'doc-toc',
    ) ??
    navs.find(
      (el) =>
        !/\b(?:page-list|landmarks)\b/.test(el.getAttribute('epub:type') || '') &&
        el.getAttribute('role') !== 'doc-pagelist',
    ) ??
    (navs.length ? undefined : root)
  if (!nav) return entries
  for (const item of nav.querySelectorAll('a[href],navpoint')) {
    const ref = item.getAttribute('href') || item.querySelector('content')?.getAttribute('src')
    let depth = 0
    for (let parent = item.parentElement; parent && parent !== nav; parent = parent.parentElement)
      if (parent.localName === 'li') depth++
    append(
      ref,
      headingText(item.querySelector('navlabel') ?? item) ||
        item.getAttribute('aria-label') ||
        item.getAttribute('title') ||
        item.querySelector('img')?.getAttribute('alt') ||
        '',
      Math.max(0, depth - 1),
    )
  }
  return entries
}

export function parseEpub(bytes: Uint8Array, fallback: string): ParsedDocument {
  const book = prepareEpub(unpackEpub(bytes), fallback)
  for (let i = 0; i < book.length; i++) book.add(i)
  if (book.empty()) throw new Error('EPUB 中没有可读取的章节，请检查文件是否完整或受保护。')
  return book.finish()
}

export function prepareEpub(files: Archive, fallback: string) {
  const resolve = archivePaths(files)
  const container = xml(files[resolve('', 'META-INF/container.xml')], 'META-INF/container.xml')
  const packagePath = all(container, 'rootfile')
    .map((entry) => resolve('', entry.getAttribute('full-path') || ''))
    .find((path) => Object.hasOwn(files, path))
  if (!packagePath) throw new Error('EPUB 中找不到书籍描述文件。')
  const opf = xml(files[packagePath], packagePath)
  const items = new Map<string, string>()
  let navPath = ''
  let ncx = ''
  let coverPath = ''
  const coverId = all(opf, 'meta')
    .find((el) => el.getAttribute('name') === 'cover')
    ?.getAttribute('content')
  const textFiles: string[] = []
  for (const entry of all(opf, 'item')) {
    const id = entry.getAttribute('id')
    const href = entry.getAttribute('href')
    if (!id || !href) continue
    const path = resolve(packagePath, href)
    if (!path || !Object.hasOwn(files, path) || !files[path].length) continue
    const type = entry.getAttribute('media-type')
    const props = entry.getAttribute('properties')?.split(/\s+/)
    if (props?.includes('nav')) navPath = path
    else if (type === 'application/x-dtbncx+xml' || /\.ncx$/i.test(path)) ncx = path
    else if (type === 'application/xhtml+xml' || type === 'text/html' || /\.x?html?$/i.test(path))
      textFiles.push(path)
    if (props?.includes('cover-image') || id === coverId) coverPath = path
    items.set(id, path)
  }
  const refs = all(opf, 'itemref')
  // Page progression alone also covers horizontal RTL languages. Only use an
  // explicit package writing-mode hint when a section has no direction.
  const mode = all(opf, 'meta').find((el) =>
    /^(?:primary-writing-mode|writing-mode)$/i.test(
      el.getAttribute('name') || el.getAttribute('property') || '',
    ),
  )
  const hint = (mode?.getAttribute('content') || mode?.textContent || '').trim()
  const preferred = hint === 'vertical-rl' || hint === 'vertical-lr' ? hint : undefined
  const ordered = refs
    .map((item) => items.get(item.getAttribute('idref') || ''))
    .filter((path): path is string => !!path)
  // Keep the publisher's chapter indices (and existing bookmarks) whenever possible.
  const spine = ordered.length ? ordered : textFiles
  const positions = new Map(spine.map((path, index) => [path, index]))
  // Some EPUBs place the notes in the manifest but outside the reading order.
  // Keep them out of the chapter collection, progress, search and narration.
  const supplements = textFiles.filter((path) => !positions.has(path))
  const noteFiles = new Map(supplements.map((path, i) => [path, i]))
  const tocId = first(opf, 'spine')?.getAttribute('toc')
  const ncxPath = (tocId && items.get(tocId)) || ncx
  let toc = navigation(files[navPath], navPath, resolve, positions)
  if (!toc.length && ncxPath) toc = navigation(files[ncxPath], ncxPath, resolve, positions)
  const titles = new Map<number, string>()
  for (const entry of toc) if (!titles.has(entry.page)) titles.set(entry.page, entry.title)
  // Font obfuscation is common even in books whose chapters are fully readable.
  const encryption = 'META-INF/encryption.xml'
  if (files[encryption]) {
    const references = all(xml(files[encryption], encryption), 'CipherReference')
    if (references.some((el) => positions.has(resolve('', el.getAttribute('URI') || ''))))
      throw new Error('此 EPUB 的正文已加密，请使用未加密的版本。')
  }
  const image = archiveImages(files)
  const typography = epubTypography(files, resolve)
  let lastNotes: { index: number; html: string } | undefined
  function resolveNoteFile(index: number) {
    const path = supplements[index]
    if (!path || !Number.isInteger(index)) return
    if (lastNotes?.index === index) return lastNotes.html
    const notes = cleanMarkup(decode(files[path]), {
      image: (src) => image(resolve(path, src)),
      chapter: (href) => positions.get(resolve(path, href)),
      noteFile: (href) => noteFiles.get(resolve(path, href)),
      typography: (root, source) => typography.applySheet(root, path, source),
    })
    const html = notes.innerHTML
    if (html.length <= 1024 * 1024) lastNotes = { index, html }
    return html
  }
  let cover = image(coverPath)
  let readable = false
  const chapters: ParsedDocument['chapters'] = []
  // The phone reads titles without sanitising entire chapters. Trim the peek
  // at a tag boundary to avoid splitting the last multibyte character.
  function titleAt(i: number) {
    if (titles.has(i)) return titles.get(i)!
    const bytes = files[spine[i]]
    if (!bytes?.length || /\.(?:png|jpeg|jpg|gif|webp|avif|bmp)$/i.test(spine[i])) return ''
    const head = bytes.subarray(0, 4096)
    const text = decode(head.length === bytes.length ? head : head.subarray(0, head.lastIndexOf(62) + 1))
    const heading = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/i.exec(text)?.[2] ?? ''
    const title = (/[<&]/.test(heading) ? headingText(inertMarkup(heading)) : heading.trim()).slice(0, 180)
    titles.set(i, title)
    return title
  }
  function add(i: number, retain = true): ParsedDocument['chapters'][number] {
    const path = spine[i]
    const illustration = image(path)
    if (illustration) {
      if (!i && !cover) cover = illustration
      readable = true
      const title = titles.get(i) || (i === 0 ? '封面' : '第 ' + (i + 1) + ' 页')
      const result = { title, html: '<img src="' + illustration + '" alt="">' }
      if (retain) chapters[i] = result
      return result
    }
    const source = decode(files[path])
    const prose = plainChapter(source)
    if (prose) {
      const title = titles.get(i) || prose.title || '第 ' + (i + 1) + ' 节'
      const result: ParsedDocument['chapters'][number] = {
        title,
        html: prose.html,
        ...(preferred ? { writing: preferred } : {}),
      }
      if (retain) chapters[i] = result
      readable = true
      return result
    }
    const root = cleanMarkup(source, {
      image: (src) => image(resolve(path, src)),
      chapter: (href) => (href.startsWith('#') ? i : positions.get(resolve(path, href))),
      noteFile: noteFiles.size ? (href) => noteFiles.get(resolve(path, href)) : undefined,
      typography: (root, source) => typography.applySheet(root, path, source),
    })
    const visible = hasText(root)
    const firstImage = visible ? null : root.querySelector('img')
    if (!cover && i === 0 && firstImage) cover = firstImage.getAttribute('src') || undefined
    const heading = headingText(root.querySelector('h1,h2,h3,h4,h5,h6'))
    const title = titles.get(i) || heading || (!i && cover && !visible ? '封面' : '第 ' + (i + 1) + ' 节')
    if (!visible && !firstImage) {
      root.textContent = '此页没有可显示的文字或图片。'
    } else readable = true
    const writing = writingMode(root, preferred)
    const result = { title, html: root.innerHTML, ...(writing ? { writing } : {}) }
    if (retain) chapters[i] = result
    return result
  }
  return {
    length: spine.length,
    add,
    empty: () => !readable,
    titleAt,
    finish(): ParsedDocument {
      return {
        title: content(first(opf, 'title')) || fallback,
        author: all(opf, 'creator').map(content).filter(Boolean).join('、') || undefined,
        cover,
        chapters,
        ...(noteFiles.size ? { resolveNoteFile } : {}),
        ...(Object.keys(files).some((key) => /\.(?:ttf|otf|woff2?)$/i.test(key))
          ? { resolveFont: typography.resolveFont }
          : {}),
        toc: toc.length ? toc : undefined,
        layout: 'flow',
        warnings:
          !ordered.length && textFiles.length
            ? ['未找到有效阅读顺序，已按文档清单排列。']
            : refs.length > spine.length
              ? ['部分章节文件缺失，已跳过。']
              : undefined,
      }
    },
  }
}

const fbTags: Record<string, string> = {
  p: 'p',
  emphasis: 'em',
  strong: 'strong',
  subtitle: 'h3',
  cite: 'blockquote',
  epigraph: 'blockquote',
  strikethrough: 's',
  code: 'code',
  sub: 'sub',
  sup: 'sup',
  v: 'p',
  'text-author': 'p',
  table: 'table',
  tr: 'tr',
  th: 'th',
  td: 'td',
  poem: 'section',
  stanza: 'section',
  section: 'section',
}

export function parseFb2(bytes: Uint8Array, fallback: string): ParsedDocument {
  const doc = xml(bytes, fallback + '.fb2')
  const info = first(doc, 'title-info')
  const author =
    info &&
    all(info, 'author')
      .map(
        (a) =>
          ['first-name', 'middle-name', 'last-name']
            .map((key) => content(first(a, key)))
            .filter(Boolean)
            .join(' ') || content(first(a, 'nickname')),
      )
      .filter(Boolean)
      .join('、')
  const images = new Map<string, string>()
  for (const el of all(doc, 'binary')) {
    const type = el.getAttribute('content-type') || ''
    const data = content(el).replace(/\s+/g, '')
    if (/^image\/(?:jpe?g|png|webp|gif|bmp|avif)$/i.test(type) && /^[a-z0-9+/]+=*$/i.test(data))
      images.set('#' + el.getAttribute('id'), 'data:' + type + ';base64,' + data)
  }
  const image = (el: Element) => images.get(localAttr(el, 'href') || el.getAttribute('href') || '')
  function render(node: Node): string {
    if (node.nodeType === 3 || node.nodeType === 4) return escapeText(node.textContent || '')
    if (node.nodeType !== 1) return ''
    const el = node as Element
    if (el.localName === 'image') {
      const src = image(el)
      return src ? '<img src="' + src + '" alt="">' : ''
    }
    if (el.localName === 'title') return '<h2>' + escapeText(content(el)) + '</h2>'
    if (el.localName === 'empty-line') return '<br>'
    const inner = Array.from(el.childNodes).map(render).join('')
    if (!Object.hasOwn(fbTags, el.localName)) return inner
    const tag = fbTags[el.localName]
    return '<' + tag + '>' + inner + '</' + tag + '>'
  }
  const chapters = all(doc, 'body')
    .flatMap((body) => {
      const groups: Element[][] = []
      for (const el of body.children) {
        if (el.localName === 'section' || !groups.length) groups.push([])
        groups[groups.length - 1].push(el)
      }
      return groups
    })
    .map((group, i) => ({
      title:
        content(group[0].localName === 'title' ? group[0] : first(group[0], 'title')) ||
        '第 ' + (i + 1) + ' 节',
      html: group.map(render).join(''),
    }))
    .filter((chapter) => chapter.html.trim())
  const coverpage = info && first(info, 'coverpage')
  const cover = coverpage && first(coverpage, 'image')
  return {
    title: (info && content(first(info, 'book-title'))) || fallback,
    author: author || undefined,
    cover: cover ? image(cover) : undefined,
    layout: 'flow',
    chapters,
  }
}
