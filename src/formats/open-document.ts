import {
  all,
  archiveImages,
  content,
  escapeText,
  first,
  localAttr,
  readArchive,
  resolvePath,
  xml,
  type ParsedDocument,
} from './common'
import { htmlChapters } from './markup'

// Only generate reader markup from recognised OpenDocument elements. Never
// transfer original XML tags, event handlers, external URLs or style strings.
export function parseOpenDocument(
  bytes: Uint8Array,
  fallback: string,
  extension: 'odt' | 'odp',
): ParsedDocument {
  const files = readArchive(
    bytes,
    (path) =>
      path === 'content.xml' || path === 'meta.xml' || /\.(?:png|jpe?g|gif|bmp|webp|avif)$/i.test(path),
  )
  const doc = xml(files['content.xml'], 'content.xml')
  const meta = files['meta.xml'] && xml(files['meta.xml'], 'meta.xml')
  const title = (meta && content(first(meta, 'title'))) || fallback
  const author =
    (meta && (content(first(meta, 'initial-creator')) || content(first(meta, 'creator')))) || undefined
  const slides = extension === 'odp'
  const body = first(doc, 'body')
  const root = body && first(body, slides ? 'presentation' : 'text')
  if (!root) throw Error('未找到 ' + extension.toUpperCase() + ' 正文，请检查文档格式。')
  const image = archiveImages(files)
  let missing = false
  const styles = new Map<string, Element>()
  for (const style of all(doc, 'style')) {
    const properties = first(style, 'text-properties')
    const name = localAttr(style, 'name')
    if (properties && name) styles.set(name, properties)
  }

  const children = (el: Element) => Array.from(el.children, render).join('')
  function inline(el: Element): string {
    let text = Array.from(el.childNodes, (node) => {
      if (node.nodeType === 1) return render(node as Element)
      return node.nodeType === 3 || node.nodeType === 4 ? escapeText(node.textContent || '') : ''
    }).join('')
    const style = styles.get(localAttr(el, 'style-name'))
    if (style && localAttr(style, 'font-weight') === 'bold') text = '<strong>' + text + '</strong>'
    if (style && localAttr(style, 'font-style') === 'italic') text = '<em>' + text + '</em>'
    return text
  }
  function render(el: Element): string {
    switch (el.localName) {
      case 'section':
      case 'frame':
      case 'text-box':
      case 'g':
      case 'custom-shape':
      case 'rect':
      case 'ellipse':
      case 'table-row-group':
      case 'table-rows':
        return children(el)
      case 'p': {
        const text = inline(el).trim()
        return text ? '<p>' + text + '</p>' : ''
      }
      case 'h': {
        const level = /^[1-6]$/.test(localAttr(el, 'outline-level')) ? localAttr(el, 'outline-level') : '1'
        return '<h' + level + '>' + inline(el) + '</h' + level + '>'
      }
      case 'span':
      case 'a':
      case 'date':
      case 'time':
      case 'sequence':
      case 'ruby-base':
      case 'chapter':
        return inline(el)
      case 's':
        return '\u00a0'.repeat(Math.min(80, Math.max(1, Number.parseInt(localAttr(el, 'c'), 10) || 1)))
      case 'tab':
        return '\u2003'
      case 'line-break':
        return '<br>'
      case 'list':
        return '<ul>' + children(el) + '</ul>'
      case 'list-item':
      case 'list-header':
        return '<li>' + children(el) + '</li>'
      case 'table':
        return '<table>' + children(el) + '</table>'
      case 'table-header-rows':
        return '<thead>' + children(el) + '</thead>'
      case 'table-row':
        return '<tr>' + children(el) + '</tr>'
      case 'table-cell': {
        const span = localAttr(el, 'number-columns-spanned')
        return (
          '<td' +
          (/^[1-9]\d{0,2}$/.test(span) ? ' colspan="' + span + '"' : '') +
          '>' +
          children(el) +
          '</td>'
        )
      }
      case 'image': {
        const path = resolvePath('content.xml', localAttr(el, 'href'))
        const src = path && image(path)
        if (!src) {
          missing = true
          return ''
        }
        return '<img alt="" src="' + src + '">'
      }
      case 'object':
      case 'plugin':
      case 'object-ole':
        missing = true
    }
    return ''
  }

  const chapters = slides
    ? Array.from(root.children)
        .filter((el) => el.localName === 'page')
        .map((page, i) => {
          // Speaker notes can also contain text boxes. Keep them out of chapter
          // labels as well as the rendered slide and the reader's search index.
          const frames = Array.from(page.children).filter((el) => el.localName === 'frame')
          const heading = frames.find((el) => localAttr(el, 'class') === 'title')
          const name =
            content(heading && first(heading, 'p')) ||
            localAttr(page, 'name') ||
            frames.map((el) => content(first(el, 'p'))).find(Boolean) ||
            ''
          const notes = Array.from(page.children).find((el) => el.localName === 'notes')
          const speakerNotes = notes
            ? all(notes, 'p')
                .map((p) => p.textContent?.trim())
                .filter(Boolean)
                .join('\n')
            : ''
          const html = children(page)
          if (!html) missing = true
          return {
            ...(speakerNotes ? { speakerNotes } : {}),
            title: name.slice(0, 100) || '第 ' + (i + 1) + ' 页',
            html: html || '<p>此页没有可提取的文字、图片或表格。</p>',
          }
        })
    : htmlChapters(children(root), '正文')
  if (!chapters.length) throw Error('文档中没有可读取的文字或图片。')
  return {
    title,
    author,
    chapters,
    layout: slides ? 'slides' : 'flow',
    warnings: missing ? ['部分图表、媒体或图片未显示。'] : undefined,
  }
}
