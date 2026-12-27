import { uiText } from '../i18n'
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { drawBoard, type InkSheet, type SheetPhoto } from './ink'
import { frameTransform, type Frame } from './board-view'
import { limit } from './ink-edit'
import './board-paper.css'

export function BoardPaper({
  frame,
  sheet,
  height,
  pixels,
}: {
  frame: Frame
  sheet: InkSheet
  height: number
  pixels: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const density = Math.min(2, 1550 / (pixels * Math.max(1, frame.h / frame.w)))
  useLayoutEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    frameTransform(ctx, frame)
    drawBoard(ctx, sheet, height, frame)
  }, [frame, sheet, height])
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="mi-background"
      width={Math.max(1, Math.round(pixels * density))}
      height={Math.max(1, Math.round((pixels * density * frame.h) / frame.w))}
    />
  )
}

export function photoStyle(f: SheetPhoto, b: Frame) {
  return {
    left: (100 * (f.x - b.x)) / b.w + '%',
    top: (100 * (f.y - b.y)) / b.h + '%',
    width: (100 * f.w) / b.w + '%',
    height: (100 * f.h) / b.h + '%',
  }
}

type Drag = { id: number; x: number; y: number; resize: boolean; start: SheetPhoto }
export function PhotoHandle({
  photo,
  box,
  free,
  zoom,
  apply,
  close,
}: {
  photo: SheetPhoto
  box: Frame
  free: boolean
  zoom: number
  apply: (f: SheetPhoto) => void
  close: () => void
}) {
  const [draft, set] = useState(photo)
  const active = useRef<Drag | undefined>(undefined)
  const changed = useRef(photo)
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = active.current
    if (!d || e.pointerId !== d.id) return
    const rect = e.currentTarget.parentElement!.getBoundingClientRect()
    const dx = ((e.clientX - d.x) * box.w) / rect.width,
      dy = ((e.clientY - d.y) * box.h) / rect.height
    const f = d.start
    let next: SheetPhoto
    if (d.resize) {
      const ratio = f.h / f.w,
        max = free ? Math.max(f.w, box.w * 1.5) : Math.min(1000 - f.x, (box.h - f.y) / ratio)
      const w = limit(f.w + (dx + dy * ratio) / (1 + ratio * ratio), Math.min(50, max), max)
      next = { ...f, w, h: w * ratio }
    } else
      next = {
        ...f,
        x: free ? f.x + dx : limit(f.x + dx, 0, 1000 - f.w),
        y: free ? f.y + dy : limit(f.y + dy, 0, box.h - f.h),
      }
    changed.current = next
    set(next)
  }
  return (
    <div
      className="mi-photo-handle"
      style={photoStyle(draft, box)}
      role="group"
      aria-label={uiText('调整图片位置')}
      onPointerDown={(e) => {
        if (active.current) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        active.current = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          resize: e.target !== e.currentTarget,
          start: changed.current,
        }
      }}
      onPointerMove={move}
      onPointerUp={(e) => {
        if (e.pointerId !== active.current?.id) return
        move(e)
        active.current = undefined
        const f = changed.current
        if (f.x !== photo.x || f.y !== photo.y || f.w !== photo.w) apply(f)
        else close()
      }}
      onLostPointerCapture={(e) => {
        if (active.current?.id === e.pointerId) close()
      }}
    >
      <img src={photo.src} alt="" draggable={false} />
      <i aria-label={uiText('缩放图片')} style={{ transform: 'translate(50%,50%) scale(' + 1 / zoom + ')' }} />
    </div>
  )
}
