import { all, escapeText, first } from './common'

type Rect = { x: number; y: number; w: number; h: number }
type Transform = { x: number; y: number; sx: number; sy: number }
const child = (el: Element | null | undefined, name: string) =>
  el && Array.from(el.children).find((c) => c.localName === name)
const num = (el: Element | null | undefined, name: string) => Number(el?.getAttribute(name))
const hex = (color?: string | null) => (color && /^[0-9a-f]{6}$/i.test(color) ? '#' + color : '')
function placeholder(shape: Element, layout?: Document) {
  const ph = first(shape, 'ph')
  if (!ph || !layout) return
  const slot = ph.getAttribute('idx')
  const type = ph.getAttribute('type') || 'title'
  return all(layout, 'sp').find((item) => {
    const p = first(item, 'ph')
    return !!p && (slot !== null ? p.getAttribute('idx') === slot : p.getAttribute('type') === type)
  })
}
function box(xfrm: Element | undefined | null, t: Transform) {
  const off = child(xfrm, 'off'),
    ext = child(xfrm, 'ext')
  return {
    x: t.x + num(off, 'x') * t.sx,
    y: t.y + num(off, 'y') * t.sy,
    w: num(ext, 'cx') * t.sx,
    h: num(ext, 'cy') * t.sy,
  }
}
function luminosity(rgb: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(rgb.slice(i, i + 2), 16))
  return r * 0.299 + g * 0.587 + b * 0.114
}

function pictureStyles(shape: Element, xfrm: Element | null | undefined) {
  const src = first(shape, 'srcRect')
  const fractions = ['l', 't', 'r', 'b'].map((side) => {
    const value = src?.getAttribute(side) ?? '0'
    return value.endsWith('%') ? Number(value.slice(0, -1)) / 100 : Number(value) / 100000
  })
  const [l, t, r, b] = fractions
  const w = 1 - l - r,
    h = 1 - t - b
  if (!fractions.every(Number.isFinite) || w < 0.025 || h < 0.025 || w > 3 || h > 3) return
  const transform = []
  const rot = num(xfrm, 'rot') / 60000
  if (rot && Number.isFinite(rot)) transform.push('rotate(' + (rot % 360) + 'deg)')
  if (/^(?:1|true)$/.test(xfrm?.getAttribute('flipH') || '')) transform.push('scaleX(-1)')
  if (/^(?:1|true)$/.test(xfrm?.getAttribute('flipV') || '')) transform.push('scaleY(-1)')
  return {
    css: transform.length ? 'transform:' + transform.join(' ') : '',
    crop: fractions.some(Boolean)
      ? 'position:absolute;left:' +
        (-100 * l) / w +
        '%;top:' +
        (-100 * t) / h +
        '%;width:' +
        100 / w +
        '%;height:' +
        100 / h +
        '%'
      : '',
  }
}
// Preserve the text fallback for unsupported geometry or overlap.

export function slideLayout(
  slide: Document,
  size: Element | null,
  shapes: Element,
  picture: (shape: Element) => string | undefined,
  layout?: Document,
  theme?: Document,
  graphic?: (shape: Element) => string | undefined,
  jump?: (el: Element) => number | undefined,
) {
  const w = num(size, 'cx'),
    h = num(size, 'cy')
  if (!(w > 0 && h > 0 && w / h >= 0.3 && w / h <= 4)) return
  const palette = new Map<string, string>()
  const scheme = theme && first(theme, 'clrScheme')
  if (scheme)
    for (const swatch of Array.from(scheme.children)) {
      const value = hex(
        first(swatch, 'srgbClr')?.getAttribute('val') || first(swatch, 'sysClr')?.getAttribute('lastClr'),
      )
      if (value) palette.set(swatch.localName, value)
    }
  function fill(root?: Element | null) {
    const solid = child(root, 'solidFill')
    const ref = child(solid, 'schemeClr')?.getAttribute('val') || ''
    const name =
      new Map([
        ['bg1', 'lt1'],
        ['bg2', 'lt2'],
        ['tx1', 'dk1'],
        ['tx2', 'dk2'],
      ]).get(ref) || ref
    return hex(child(solid, 'srgbClr')?.getAttribute('val')) || palette.get(name) || ''
  }
  const bg = fill(first(slide, 'bgPr')) || fill(layout && first(layout, 'bgPr')) || '#ffffff'
  const elements: string[] = []
  const textAreas: Rect[] = []
  function add(shape: Element, t: Transform, depth: number): boolean {
    if (depth > 20 || elements.length > 350) return false
    const type = shape.localName
    if (type === 'AlternateContent') return false
    const frame = type === 'graphicFrame'
    if (!frame && !['pic', 'sp', 'grpSp'].includes(type)) return true
    const props = frame ? shape : child(shape, type === 'grpSp' ? 'grpSpPr' : 'spPr')
    const master = placeholder(shape, layout)
    const xfrm = child(props, 'xfrm') || (master && first(master, 'xfrm'))
    const rect = box(xfrm, t)
    const { x, y, w: width, h: height } = rect
    const body = child(shape, 'txBody')
    const hasText = !!body?.textContent?.trim()
    if (!(x >= -1 && y >= -1 && width > 0 && height > 0 && x + width <= w + 1 && y + height <= h + 1))
      return type === 'sp' && !hasText
    if (type === 'grpSp') {
      const extent = child(xfrm, 'chExt'),
        offset = child(xfrm, 'chOff')
      if (!num(extent, 'cx') || !num(extent, 'cy')) return false
      const sx = width / num(extent, 'cx'),
        sy = height / num(extent, 'cy')
      const nested = { x: x - num(offset, 'x') * sx, y: y - num(offset, 'y') * sy, sx, sy }
      return Array.from(shape.children).every((s) => add(s, nested, depth + 1))
    }
    if (type !== 'pic' && (num(xfrm, 'rot') || num(xfrm, 'flipH') || num(xfrm, 'flipV'))) return false
    const background = fill(props)
    const css = [
      'left:' + (100 * x) / w + '%',
      'top:' + (100 * y) / h + '%',
      'width:' + (100 * width) / w + '%',
      'height:' + (100 * height) / h + '%',
    ]
    if (background) css.push('background:' + background)
    if (frame || type === 'pic' || hasText || background) {
      for (const other of textAreas) {
        const dx = Math.min(x + width, other.x + other.w) - Math.max(x, other.x)
        const dy = Math.min(y + height, other.y + other.h) - Math.max(y, other.y)
        if (dx > 0 && dy > 0 && dx * dy > 0.02 * Math.min(width * height, other.w * other.h)) return false
      }
    }
    if (frame) {
      const rendered = graphic?.(shape)
      if (!rendered) return false
      const table = rendered.startsWith('<table')
      textAreas.push(rect)
      const attr = table
        ? ' data-slide-font="' + Math.min(0.02, height / w / Math.max(1, all(shape, 'tr').length) / 1.7) + '"'
        : ''
      elements.push(
        '<div class="slide-graphic"' + attr + ' style="' + css.join(';') + '">' + rendered + '</div>',
      )
      return true
    }
    if (type === 'pic') {
      const src = picture(shape),
        style = pictureStyles(shape, xfrm)
      if (!src || !style) return false
      if (style.css) css.push(style.css)
      const geom = first(shape, 'prstGeom')?.getAttribute('prst')
      if (geom === 'ellipse') css.push('border-radius:50%')
      const alt = escapeText(first(shape, 'cNvPr')?.getAttribute('descr') || '').replaceAll('"', '&quot;')
      elements.push(
        '<div style="' +
          css.join(';') +
          '"><img alt="' +
          alt +
          '" src="' +
          src +
          '" style="' +
          style.crop +
          '"></div>',
      )
      return true
    }
    if (!body || !hasText) {
      if (background) elements.push('<div style="' + css.join(';') + '"></div>')
      return true
    }
    textAreas.push(rect)
    const title = /^(?:title|ctrTitle)$/.test(first(shape, 'ph')?.getAttribute('type') || '')
    const font = num(first(body, 'rPr'), 'sz') || num(first(body, 'defRPr'), 'sz') || (title ? 3000 : 1800)
    const scale = (font * 127 * Math.min(t.sx, t.sy)) / w
    if (!(scale > 0.001 && scale < 0.6)) return false
    const contrast = luminosity(background || bg) > 148 ? '#181818' : '#ffffff'
    css.push('color:' + contrast)
    const anchor = first(body, 'bodyPr')?.getAttribute('anchor')
    if (anchor === 'ctr') css.push('justify-content:center')
    if (anchor === 'b') css.push('justify-content:flex-end')
    const paragraphs = all(body, 'p')
      .map((p) => {
        const style = child(p, 'pPr')
        const align = style?.getAttribute('algn')
        const line = Array.from(p.children)
          .map((r) => {
            if (r.localName === 'br') return '<br>'
            const value = first(r, 't')?.textContent
            if (!value) return ''
            const run = child(r, 'rPr') || child(style, 'defRPr')
            const color = fill(run)
            const styleList: string[] = []
            if (color && Math.abs(luminosity(color) - luminosity(background || bg)) > 45)
              styleList.push('color:' + color)
            const ratio = num(run, 'sz') / font
            if (ratio > 0 && ratio < 8) styleList.push('font-size:' + ratio + 'em')
            if (run?.getAttribute('b') === '1') styleList.push('font-weight:700')
            if (run?.getAttribute('i') === '1') styleList.push('font-style:italic')
            const target = run && jump?.(run)
            const content =
              target == null
                ? escapeText(value)
                : '<a data-chapter="' + target + '">' + escapeText(value) + '</a>'
            return '<span style="' + styleList.join(';') + '">' + content + '</span>'
          })
          .join('')
        const bullet = child(style, 'buChar') ? '• ' : ''
        return (
          '<div style="text-align:' +
          (align === 'ctr' ? 'center' : align === 'r' ? 'right' : 'left') +
          '">' +
          bullet +
          line +
          '</div>'
        )
      })
      .join('')
    elements.push(
      '<div data-slide-font="' + scale + '" style="' + css.join(';') + '">' + paragraphs + '</div>',
    )
    return true
  }
  if (!Array.from(shapes.children).every((s) => add(s, { x: 0, y: 0, sx: 1, sy: 1 }, 0)) || !elements.length)
    return
  return (
    '<div class="latice-slide" style="aspect-ratio:' +
    w +
    '/' +
    h +
    ';background:' +
    bg +
    '">' +
    elements.join('') +
    '</div>'
  )
}
