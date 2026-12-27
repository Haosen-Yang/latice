import { strToU8, zipSync, type Zippable } from 'fflate'
import type { Book, Content } from '../library'
import { escapeText } from '../formats/common'
import { cleanMarkup, inertMarkup } from '../formats/markup'

export type Format = 'txt' | 'md' | 'epub'
export type Selection = { first: number; last: number; format: Format }
const maxBytes = 80 * 1024 * 1024
const tooLarge = () => new Error('导出内容较大，请缩小范围分批导出。')
const xmlText = (s: string) => escapeText(s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1f\ufffe\uffff]/g, ''))
const markdown = (s: string) => escapeText(s).replace(/[\\\x60*_[\]~#|!-]/g, '\\$&')
const chapterFile = (i: number) => 'section-' + (i + 1) + '.xhtml'
const xhtml = (title: string, body: string) =>
  '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>' +
  xmlText(title) +
  '</title><meta charset="utf-8"/><style>img{max-width:100%;height:auto}table{border-collapse:collapse}th,td{border:1px solid;padding:.3em}</style></head><body>' +
  body +
  '</body></html>'

// Links can only point to included chapters. Strip all other destinations and document-provided attributes.
function sanitise(source: string, { first, last, format }: Selection) {
  if (format !== 'epub' || !source.includes('data-chapter')) return cleanMarkup(source)
  const sourceTree = inertMarkup(source)
  for (const link of sourceTree.querySelectorAll('a[data-chapter]')) {
    link.setAttribute('href', '#' + link.getAttribute('data-chapter'))
  }
  return cleanMarkup(sourceTree.innerHTML, {
    chapter: (ref) => {
      if (!/^#\d+$/.test(ref)) return
      const i = Number(ref.slice(1))
      return i >= first && i <= last ? i : undefined
    },
  })
}

function renderText(root: Element, md: boolean) {
  const literal = (s: string) => (md ? markdown(s) : s)
  function text(node: Node): string {
    if (node.nodeType === 3) return literal(node.textContent || '')
    if (node.nodeType !== 1) return ''
    const el = node as Element
    const tag = el.localName
    if (tag === 'br' || tag === 'hr') return '\n'
    if (tag === 'img') {
      const alt = el.getAttribute('alt') || '插图'
      return md ? '![' + literal(alt) + '](' + el.getAttribute('src') + ')' : '[' + alt + ']'
    }
    if (tag === 'table') {
      const rows = Array.from(el.querySelectorAll('tr'))
        .filter((r) => r.closest('table') === el)
        .map((r) =>
          Array.from(r.cells, (c) =>
            text(c)
              .trim()
              .replace(/\s*\n\s*/g, ' '),
          ),
        )
      const width = rows.reduce((max, row) => Math.max(max, row.length), 0)
      if (!width) return ''
      if (!md) return '\n' + rows.map((row) => row.join('\t')).join('\n') + '\n\n'
      if (width * rows.length > maxBytes / 3) throw tooLarge()
      const lines = rows.map((row) => '| ' + row.join(' | ') + ' |' + '   |'.repeat(width - row.length))
      lines.splice(1, 0, '|' + ' --- |'.repeat(width))
      return '\n' + lines.join('\n') + '\n\n'
    }
    const inner = Array.from(el.childNodes, text).join('')
    if (/^h[1-6]$/.test(tag))
      return (md ? '#'.repeat(Math.min(+tag[1] + 1, 6)) + ' ' : '') + inner.trim() + '\n\n'
    if (tag === 'li') return '- ' + inner.trim() + '\n'
    if (tag === 'blockquote' && md)
      return (
        inner
          .trim()
          .split('\n')
          .map((line) => '> ' + line)
          .join('\n') + '\n\n'
      )
    if (['b', 'strong', 'em', 'i'].includes(tag) && md) {
      const wrap = tag === 'b' || tag === 'strong' ? '**' : '*'
      return wrap + inner + wrap
    }
    if (
      ['section', 'p', 'blockquote', 'ol', 'ul', 'div', 'pre', 'figure', 'figcaption', 'dd', 'dt'].includes(
        tag,
      )
    )
      return inner + '\n\n'
    return inner
  }
  return text(root)
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// Keep the EPUB mimetype first and uncompressed. All archive paths are generated locally.
function epubBundle(book: Book, title: string) {
  const files: Zippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ),
  }
  const manifest: string[] = []
  const nav: string[] = []
  const spine: string[] = []
  const images = new Map<string, string>()
  let size = 0
  function add(path: string, bytes: Uint8Array, compress = true) {
    size += bytes.length
    if (size > maxBytes || images.size + nav.length > 29000) throw tooLarge()
    files['EPUB/' + path] = compress ? bytes : [bytes, { level: 0 }]
  }
  async function image(src: string, cover = false) {
    if (images.has(src)) return images.get(src)!
    const match = /^data:image\/(png|jpe?g|gif|webp|bmp|avif);base64,/i.exec(src)
    if (!match) throw Error('图片格式无法导出，请尝试导出文字。')
    if (src.length > (maxBytes * 4) / 3) throw tooLarge()
    let kind = match[1].toLowerCase().replace(/^jpg$/, 'jpeg')
    let encoded = src.slice(match[0].length)
    if (kind === 'bmp' || kind === 'avif') {
      const im = new Image()
      im.src = src
      await im.decode()
      if (im.naturalWidth * im.naturalHeight > 16000000) throw tooLarge()
      const canvas = document.createElement('canvas')
      canvas.width = im.naturalWidth
      canvas.height = im.naturalHeight
      canvas.getContext('2d')!.drawImage(im, 0, 0)
      kind = 'png'
      encoded = canvas.toDataURL().split(',')[1]
      canvas.width = canvas.height = 0
    }
    const binary = atob(encoded)
    const buffer = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) buffer[i] = binary.charCodeAt(i)
    const id = 'img' + images.size
    const path = 'images/' + id + '.' + kind
    add(path, buffer, false)
    images.set(src, path)
    manifest.push(
      '<item id="' +
        id +
        '" media-type="image/' +
        kind +
        '" href="' +
        path +
        '"' +
        (cover ? ' properties="cover-image"' : '') +
        '/>',
    )
    return path
  }
  return {
    async section(i: number, name: string, root: Element) {
      for (const img of root.querySelectorAll('img')) {
        img.setAttribute('src', await image(img.getAttribute('src')!))
        if (!img.hasAttribute('alt')) img.setAttribute('alt', '')
      }
      for (const a of root.querySelectorAll('a[data-chapter]')) {
        a.setAttribute('href', chapterFile(Number(a.getAttribute('data-chapter'))))
        a.removeAttribute('data-chapter')
      }
      const path = chapterFile(i)
      const body = new XMLSerializer().serializeToString(root)
      add(path, strToU8(xhtml(name, body)))
      manifest.push('<item id="ch' + i + '" href="' + path + '" media-type="application/xhtml+xml"/>')
      nav.push('<li><a href="' + path + '">' + xmlText(name) + '</a></li>')
      spine.push('<itemref idref="ch' + i + '"/>')
    },
    image,
    finish() {
      const metadata =
        '<dc:identifier id="book-id">latice:' +
        xmlText(book.id) +
        ':' +
        Date.now() +
        '</dc:identifier>' +
        '<dc:title>' +
        xmlText(title) +
        '</dc:title><dc:language>und</dc:language>' +
        (book.author ? '<dc:creator>' + xmlText(book.author) + '</dc:creator>' : '') +
        '<meta property="dcterms:modified">' +
        new Date().toISOString().replace(/\.\d+Z/, 'Z') +
        '</meta>'
      add(
        'nav.xhtml',
        strToU8(xhtml('目录', '<nav epub:type="toc"><h1>目录</h1><ol>' + nav.join('') + '</ol></nav>')),
      )
      add(
        'content.opf',
        strToU8(
          '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">' +
            '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">' +
            metadata +
            '</metadata>' +
            '<manifest><item id="nav" properties="nav" href="nav.xhtml" media-type="application/xhtml+xml"/>' +
            manifest.join('') +
            '</manifest>' +
            '<spine>' +
            spine.join('') +
            '</spine></package>',
        ),
      )
      return zipSync(files, { level: 4 })
    },
  }
}

export async function extractDocument(
  book: Book,
  content: Content,
  options: Selection,
  signal?: AbortSignal,
  progress?: (done: number) => void,
) {
  const { first, last, format } = options
  const { pdf, doc } = content
  const count = pdf?.count ?? doc!.chapters.length
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 0 || last >= count || last < first)
    throw Error('请选择有效的导出范围。')
  const unit = pdf || doc?.layout === 'slides' ? '页' : '章'
  const suffix =
    first === 0 && last + 1 === count
      ? ''
      : ' · 第 ' + (first + 1) + (first === last ? '' : '–' + (last + 1)) + ' ' + unit
  const title = book.title + suffix
  const file =
    (book.title
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
      .trim()
      .slice(0, 88)
      .replace(/[\uD800-\uDBFF]$/, '') || 'latice') +
    suffix +
    '.' +
    format
  const epub = format === 'epub' ? epubBundle(book, title) : null
  const md = format === 'md'
  const parts: string[] = []
  let skipped = 0,
    total = 0
  const cover = book.jacket || book.cover
  signal?.throwIfAborted()
  if (epub && cover && !pdf && first === 0 && last === count - 1 && cover.startsWith('data:image/'))
    await epub.image(cover, true)
  for (let index = first; index <= last; index++) {
    signal?.throwIfAborted()
    const chapter = doc?.chapters[index]
    const label = chapter?.title || '第 ' + (index + 1) + ' 页'
    const markup = pdf
      ? (await pdf.text(index))
          .split(/\r?\n/)
          .map((line) => '<p>' + xmlText(line) + '</p>')
          .join('')
      : chapter!.html
    if (markup.length > maxBytes) throw tooLarge()
    const root = sanitise(markup, options)
    const hasText = !!root.textContent?.trim()
    if (!hasText && (format === 'txt' || !root.querySelector('img'))) skipped++
    else if (epub) await epub.section(index, label, root)
    else {
      const head = root.firstElementChild
      if (head?.matches('h1,h2,h3,h4,h5,h6') && head.textContent?.trim() === label) head.remove()
      const section = (md ? '# ' + markdown(label) : label) + '\n\n' + renderText(root, md)
      total += strToU8(section).length
      if (total > maxBytes) throw tooLarge()
      parts.push(section.trim())
    }
    signal?.throwIfAborted()
    progress?.(index - first + 1)
    if ((index - first) % 8 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
  }
  signal?.throwIfAborted()
  if (skipped === last - first + 1)
    throw Error(
      pdf
        ? '所选页面没有文字层。当前不支持扫描件识别。'
        : format === 'txt'
          ? '所选范围没有可提取的文字。含图片的内容可导出为 Markdown 或 EPUB。'
          : '所选范围内没有可导出的内容。',
    )
  const bytes = epub ? epub.finish() : strToU8((md ? '' : '\ufeff') + parts.join('\n\n') + '\n')
  const mime = epub ? 'application/epub+zip' : md ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8'
  return { name: file, bytes, mime, skipped }
}
