import { memo, useLayoutEffect, useMemo, useRef } from 'react'
import type { ParsedDocument } from './formats/common'

let fontId = 0
function publisherFaces(article: HTMLElement, source: ParsedDocument) {
  const active: FontFace[] = []
  let budget = 32 * 1024 * 1024
  const fonts = new Map<number, string>()
  function family(index: number) {
    if (!fonts.has(index)) {
      const name = 'LaticeEpub_' + ++fontId
      let loaded = false
      if (typeof FontFace !== 'undefined') {
        for (const face of source.resolveFont?.(index) ?? []) {
          const bytes = face.data
          if (bytes.length > budget || active.length >= 12) break
          budget -= bytes.length
          const data =
            bytes.buffer instanceof ArrayBuffer &&
            bytes.byteOffset === 0 &&
            bytes.byteLength === bytes.buffer.byteLength
              ? bytes.buffer
              : bytes.slice().buffer
          const font = new FontFace(name, data, { weight: face.weight, style: face.style, display: 'swap' })
          void font.loaded.catch(() => {})
          if (font.status !== 'error') {
            document.fonts.add(font)
            active.push(font)
            loaded = true
          }
        }
      }
      fonts.set(index, loaded ? name : '')
    }
    return fonts.get(index)!
  }
  // Values are bounded numbers or document-local face indexes. Never use
  // CSS text or family names from the archive in the rendering context.
  const styled = article.querySelectorAll<HTMLElement>('[data-epub-detail]')
  let fallback: string | undefined
  const generated = new Map<string, string>()
  for (const el of styled) {
    const keyOfStyle = el.localName + ' ' + el.dataset.epubDetail
    const cached = generated.get(keyOfStyle)
    if (cached !== undefined) {
      el.style.cssText = cached
      continue
    }
    let hanging = 0,
      indent = 0
    for (const token of el.dataset.epubDetail!.split(' ')) {
      const [key, value] = token.split('=')
      const n = Number(value)
      if (!Number.isFinite(n)) continue
      const clamp = (min: number, max: number) => Math.min(max, Math.max(min, n))
      switch (key) {
        case 'face': {
          const embedded = family(n)
          if (embedded)
            el.style.fontFamily = embedded + ', ' + (fallback ??= getComputedStyle(article).fontFamily)
          break
        }
        case 'size':
          el.style.fontSize = clamp(0.65, 2.4) + 'em'
          break
        case 'line':
          el.style.lineHeight = String(clamp(1.15, 2.7))
          break
        case 'indent':
          el.style.textIndent = clamp(-3, 6) + 'em'
          hanging = -clamp(-3, 0)
          break
        case 'spacing':
          el.style.letterSpacing = clamp(-0.05, 0.4) + 'em'
          break
        case 'start':
          indent = clamp(0, 5)
          el.style.marginInlineStart = indent + 'em'
          break
        case 'end':
          el.style.marginInlineEnd = clamp(0, 5) + 'em'
          break
        case 'before':
          el.style.marginBlockStart = clamp(0, 3) + 'em'
          break
        case 'after':
          el.style.marginBlockEnd = clamp(0, 3) + 'em'
          break
        case 'orphans':
        case 'widows':
          el.style.setProperty(key, String(Math.round(clamp(1, 4))))
          break
        case 'width':
          if (el.matches('figure,img,table')) el.style.width = clamp(10, 100) + '%'
          break
      }
    }
    if (hanging > indent) el.style.paddingInlineStart = hanging - indent + 'em'
    // Reuse strictly generated numeric styles; publisher text never enters CSS.
    if (generated.size < 256 && !el.style.color) generated.set(keyOfStyle, el.style.cssText)
  }
  return () => {
    for (const font of active) document.fonts.delete(font)
    for (const el of styled) el.removeAttribute('style')
  }
}

function luminance(rgb: number[]) {
  const linear = rgb.map((n) => (n <= 10 ? n / 3294.6 : ((n / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}
function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
}

// Preserve the published hue when legible. Otherwise find the least change
// toward white or black that gives small text 4.5:1 contrast on this paper.
export function readableInk(source: string, paper: string) {
  if (!/^#[\da-f]{6}$/i.test(source)) return ''
  const bg = luminance(
    paper.startsWith('#') ? rgb(paper) : (paper.match(/\d+/g) ?? []).slice(0, 3).map(Number),
  )
  const original = rgb(source)
  const meets = (candidate: number[]) => {
    const ink = luminance(candidate)
    return Math.max(ink, bg) + 0.05 >= (Math.min(ink, bg) + 0.05) * 4.5
  }
  if (meets(original) || !Number.isFinite(bg)) return source
  const edge = bg < 0.179 ? 255 : 0
  const mix = (t: number) => original.map((n) => Math.round(n + (edge - n) * t))
  let lo = 0,
    hi = 1
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2
    if (meets(mix(mid))) hi = mid
    else lo = mid
  }
  return (
    '#' +
    mix(hi)
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  )
}

export const BookArticle = memo(function BookArticle({
  html,
  paper,
  colors = true,
  source,
}: {
  html: string
  paper?: string
  colors?: boolean
  source?: ParsedDocument
}) {
  const ref = useRef<HTMLElement>(null)
  // React writes innerHTML again when its wrapper changes identity. A new
  // paper colour only needs the palette pass below, never new paragraph
  // nodes that detach selections, highlighting ranges or measured columns.
  const body = useMemo(() => ({ __html: html }), [html, source])
  useLayoutEffect(() => {
    const article = ref.current
    if (article && source && html.includes('data-epub-detail=')) return publisherFaces(article, source)
  }, [html, source])
  useLayoutEffect(() => {
    const article = ref.current
    if (!article || !html.includes('data-epub-color=')) return
    const background =
      paper ?? getComputedStyle(article.closest('.study-side, .sheet-body') ?? document.body).backgroundColor
    const palette = new Map<string, string>()
    for (const el of article.querySelectorAll<HTMLElement>('[data-epub-color]')) {
      const raw = el.dataset.epubColor!
      if (!palette.has(raw)) palette.set(raw, colors ? readableInk(raw, background) : '')
      el.style.color = palette.get(raw)!
    }
  }, [html, paper, colors, source])
  return (
    <article
      data-epub-original={source ? '' : undefined}
      ref={ref}
      dangerouslySetInnerHTML={body}
    />
  )
})
