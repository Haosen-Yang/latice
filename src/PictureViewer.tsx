import { uiText } from './i18n'
import { useLayoutEffect, useRef, useState } from 'react'
import { controlTaps } from './control-taps'
import { ChevronLeft, ChevronRight, X, ZoomIn, Minimize2 } from 'lucide-react'
import type { ParsedDocument } from './formats/common'
import './picture-viewer.css'

type Photo = { src: string; title: string }
export type Pictures = { items: Photo[]; chapter: number; index: number }
const selector = 'img:not(a img,[data-epub-style~="inline-icon"])'
function images(root: ParentNode) {
  return Array.from(root.querySelectorAll<HTMLImageElement>(selector))
}
function photo(item: HTMLImageElement): Photo {
  return {
    src: item.getAttribute('src') || '',
    title: (item.closest('figure')?.querySelector('figcaption')?.textContent || item.alt || '')
      .trim()
      .slice(0, 160),
  }
}
export function selectedPicture(flow: HTMLElement, target: Element, chapter: number): Pictures | undefined {
  if (target.tagName !== 'IMG' || target.closest('a')) return
  const list = images(flow)
  const index = list.indexOf(target as HTMLImageElement)
  if (index < 0) return
  return { chapter, index, items: list.map(photo) }
}
type Point = { x: number; y: number }
type Transform = Point & { scale: number }
const identity = { x: 0, y: 0, scale: 1 }
function focus(points: Map<number, Point>) {
  const [a, b] = points.values()
  return b
    ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
    : { ...a, d: 1 }
}

export function PictureViewer({
  doc,
  initial,
  close,
}: {
  doc: ParsedDocument
  initial: Pictures
  close: (chapter: number) => void
}) {
  const [view, setView] = useState(initial)
  const [zoomed, showZoom] = useState(false)
  const [wide, offerWidth] = useState(false)
  const [quiet, hide] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const img = useRef<HTMLImageElement>(null)
  const transform = useRef<Transform>(identity)
  const { items, index, chapter } = view
  const onePerPage = doc.layout === 'slides' && items.length === 1
  const bounds = useRef({ width: 0, height: 0, w: 0, h: 0 })
  function fit() {
    const image = img.current!,
      root = dialog.current!
    if (!image.naturalWidth || !image.naturalHeight) return
    const w = root.clientWidth,
      h = root.clientHeight
    const k = Math.min(w / image.naturalWidth, h / image.naturalHeight)
    const width = k * image.naturalWidth,
      height = k * image.naturalHeight
    bounds.current = { width, height, w, h }
    offerWidth(width < w * 0.95)
    image.style.width = width + 'px'
    image.style.height = height + 'px'
    paint(identity)
  }
  const current = items[index]
  const total = onePerPage ? doc.chapters.length : items.length
  const [error, report] = useState('')
  function move(step: number) {
    if (items[index + step]) return setView({ ...view, index: index + step })
    if (!onePerPage || !doc.chapters[chapter + step]) return
    // Decode only the adjacent picture, never the entire illustrated book.
    const template = document.createElement('template')
    template.innerHTML = doc.chapters[chapter + step].html
    const next = images(template.content).map(photo)
    if (!next.length) return report('相邻章节没有插图')
    setView({ items: next, chapter: chapter + step, index: step > 0 ? 0 : next.length - 1 })
  }
  function paint(next: Transform, animate = false, elastic = false) {
    const image = img.current!
    const { width, height, w, h } = bounds.current
    const scale = Math.min(6, Math.max(1, next.scale))
    const clamp = (v: number, limit: number) => Math.min(limit, Math.max(-limit, v))
    const x = elastic ? next.x : clamp(next.x, Math.max(0, (width * scale - w) / 2))
    const y = elastic ? next.y : clamp(next.y, Math.max(0, (height * scale - h) / 2))
    if (scale > 1 !== transform.current.scale > 1) showZoom(scale > 1)
    transform.current = { x, y, scale }
    image.dataset.settle = String(animate)
    image.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + scale + ')'
  }
  function zoom(point: Point) {
    paint(
      zoomed
        ? identity
        : { x: (innerWidth / 2 - point.x) * 1.5, y: (innerHeight / 2 - point.y) * 1.5, scale: 2.5 },
      true,
    )
  }
  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    const reset = () => fit()
    window.addEventListener('resize', reset)
    return () => {
      window.removeEventListener('resize', reset)
      modal.close()
    }
  }, [])
  useLayoutEffect(() => {
    report('')
    paint(identity)
    fit()
    const surface = dialog.current!
    const held = new Map<number, Point>()
    let first = { x: 0, y: 0, d: 1 },
      base = identity,
      paired = false,
      lastTap = 0,
      timer = 0
    let moved = false
    function start(e: PointerEvent) {
      if ((e.target as Element).closest('button') || e.button || held.size >= 2) return
      surface.setPointerCapture(e.pointerId)
      held.set(e.pointerId, { x: e.clientX, y: e.clientY })
      first = focus(held)
      base = transform.current
      paired = held.size === 2
      moved = false
      if (paired) clearTimeout(timer)
    }
    function drag(e: PointerEvent) {
      if (!held.has(e.pointerId)) return
      held.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const next = focus(held)
      const dx = next.x - first.x,
        dy = next.y - first.y
      if (!moved && held.size === 1 && Math.hypot(dx, dy) < 5) return
      moved = true
      const scale = Math.max(1, Math.min(6, (base.scale * next.d) / first.d))
      const change = 1 - scale / base.scale
      if (held.size === 1 && base.scale === 1) {
        paint({ x: dx * 0.76, y: dy * 0.4, scale: 1 }, false, true)
      } else
        paint({
          x: base.x + dx + (first.x - innerWidth / 2 - base.x) * change,
          y: base.y + dy + (first.y - innerHeight / 2 - base.y) * change,
          scale,
        })
    }
    function end(e: PointerEvent) {
      if (!held.delete(e.pointerId)) return
      if (held.size) {
        first = focus(held)
        base = transform.current
        return
      }
      const dx = e.clientX - first.x,
        dy = e.clientY - first.y
      if (e.type === 'pointerup' && !paired) {
        if (!moved && Math.hypot(dx, dy) < 9) {
          if (lastTap && e.timeStamp - lastTap < 290) {
            clearTimeout(timer)
            lastTap = 0
            const point = { x: e.clientX, y: e.clientY }
            paint(
              transform.current.scale > 1
                ? identity
                : { scale: 2.5, x: (innerWidth / 2 - point.x) * 1.5, y: (innerHeight / 2 - point.y) * 1.5 },
              true,
            )
            return
          }
          lastTap = e.timeStamp
          timer = window.setTimeout(() => hide((v) => !v), 290)
        } else if (base.scale === 1) {
          if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.2) move(dx < 0 ? 1 : -1)
          else if (dy > 86 && dy > Math.abs(dx) * 1.25) return close(chapter)
        }
      }
      paint(transform.current.scale < 1.04 ? identity : transform.current, true)
    }
    const detachTaps = controlTaps(surface)
    surface.addEventListener('pointerdown', start)
    surface.addEventListener('pointermove', drag)
    surface.addEventListener('pointerup', end)
    surface.addEventListener('pointercancel', end)
    return () => {
      clearTimeout(timer)
      detachTaps()
      surface.removeEventListener('pointerdown', start)
      surface.removeEventListener('pointermove', drag)
      surface.removeEventListener('pointerup', end)
      surface.removeEventListener('pointercancel', end)
    }
  }, [view])
  return (
    <dialog
      className="picture-viewer"
      ref={dialog}
      aria-label={uiText('查看插图')}
      data-quiet={quiet}
      onCancel={(e) => {
        e.preventDefault()
        close(chapter)
      }}
      onKeyDown={(e) => {
        if (e.key === '0') paint(identity, true)
        if (e.key === '+' || e.key === '-' || e.key === '=') {
          const { x, y, scale } = transform.current
          const factor = e.key === '-' ? 0.8 : 1.25
          paint({ x: x * factor, y: y * factor, scale: scale * factor }, true)
        }
        if (e.key === 'ArrowRight') move(1)
        if (e.key === 'ArrowLeft') move(-1)
      }}
    >
      <img
        key={chapter + '-' + index}
        ref={img}
        onLoad={fit}
        onError={() => report('未能载入这幅插图')}
        alt={current.title}
        src={current.src}
        draggable={false}
      />
      <div className="pic-top">
        <button aria-label={uiText('关闭插图')} onClick={() => close(chapter)}>
          <X />
        </button>
        <span>{total > 1 ? (onePerPage ? chapter : index) + 1 + ' / ' + total : uiText('插图')}</span>
        {wide && !zoomed && (
          <button
            className="image-width"
            aria-label={uiText('插图适应宽度')}
            onClick={() => {
              const { w, h, width, height } = bounds.current
              const scale = Math.min(6, w / width)
              paint({ x: 0, y: (height * scale - h) / 2, scale }, true)
            }}
          >
            {uiText('等宽')}
          </button>
        )}
        <button
          aria-label={zoomed ? uiText('还原大小') : uiText('放大插图')}
          onClick={() => zoom({ x: innerWidth / 2, y: innerHeight / 2 })}
        >
          {zoomed ? <Minimize2 /> : <ZoomIn />}
        </button>
      </div>
      <div className="pic-bottom">
        {total > 1 && (
          <button
            aria-label={uiText('上一张插图')}
            disabled={!index && (!onePerPage || !chapter)}
            onClick={() => move(-1)}
          >
            <ChevronLeft />
          </button>
        )}
        <span aria-live="polite">{error || current.title}</span>
        {total > 1 && (
          <button
            aria-label={uiText('下一张插图')}
            disabled={index === items.length - 1 && (!onePerPage || chapter === doc.chapters.length - 1)}
            onClick={() => move(1)}
          >
            <ChevronRight />
          </button>
        )}
      </div>
    </dialog>
  )
}
