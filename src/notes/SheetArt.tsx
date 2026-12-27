import { uiText } from '../i18n'
import { useState, useRef, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { Drawer } from '../Drawer'
import { initialSheets } from './leaf-order'
import { sheetAt } from './ink-edit'
import { render, sheetHeight, type InkSheet, type SheetPhoto, type Stroke } from './ink'
import './sheet-art.css'

export function SheetArt({
  ink,
  saved,
  photos = [],
  apply,
  close,
}: {
  ink: Stroke[]
  saved?: InkSheet[]
  photos?: string[]
  apply: (sheets: InkSheet[]) => void
  close: () => void
}) {
  const original = useRef(initialSheets(ink, saved, { portrait: true, paper: 0, tint: 0 })).current
  const [page, choose] = useState(0)
  const [sheets, modify] = useState(original)
  const layout = sheets[page]
  const photo = layout.photo
  const lines = sheetAt(ink, page)
  const height = sheetHeight(lines, layout)
  const background = useRef<HTMLCanvasElement>(null)
  const foreground = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ id: number; dx: number; dy: number } | undefined>(undefined)
  useLayoutEffect(() => {
    render(background.current!, [], true, height, { ...layout, photo: undefined })
    render(foreground.current!, lines, false, height)
  }, [page, height])
  function place(f?: SheetPhoto) {
    const photo = f && {
      ...f,
      x: Math.max(0, Math.min(1000 - f.w, f.x)),
      y: Math.max(0, Math.min(height - f.h, f.y)),
    }
    modify((previous) => previous.map((s, i) => (i === page ? { ...s, photo } : s)))
  }
  const ratio = photo ? photo.h / photo.w : 1
  const maxWidth = Math.min(1000, height / ratio)
  function resize(w: number) {
    if (!photo) return
    const h = ratio * w
    place({ ...photo, x: photo.x + (photo.w - w) / 2, y: photo.y + (photo.h - h) / 2, w, h })
  }
  return createPortal(
    <Drawer
      kind="sheet-art"
      title={uiText('在手写页放置图片')}
      close={close}
      action={
        <button className="phone-done" aria-label={uiText('应用图片位置')} onClick={() => apply(sheets)}>
          {uiText('完成')}
        </button>
      }
    >
      <div className="sheet-art">
        {sheets.length > 1 && (
          <select aria-label={uiText('手写页')} value={page} onChange={(e) => choose(Number(e.target.value))}>
            {sheets.map((s, i) => (
              <option key={i} value={i}>
                {uiText('第')} {i + 1} {uiText('页')}{s.photo ? uiText(' · 已有图片') : ''}
              </option>
            ))}
          </select>
        )}
        <p>{uiText('从附件选一张图，拖到合适的位置。笔迹会保留在图片上方。')}</p>
        <div className="art-choices">
          {photos.map((src, i) => (
            <button
              key={i}
              aria-label={uiText('放置图片 ') + (i + 1)}
              aria-pressed={src === photo?.src}
              onClick={(e) => {
                const img = e.currentTarget.querySelector('img')!
                if (!img.naturalWidth) return
                const r = img.naturalHeight / img.naturalWidth
                const w = Math.min(800, (height * 0.8) / r),
                  h = w * r
                place({ src, w, h, x: (1000 - w) / 2, y: (height - h) / 2 })
              }}
            >
              <img alt="" src={src} />
            </button>
          ))}
        </div>
        <div
          className="art-bed"
          style={{ aspectRatio: '1000/' + height, width: 'min(100%, ' + 44000 / height + 'dvh)' }}
        >
          <canvas ref={background} width={840} height={height * 0.84} />
          {photo && (
            <img
              alt={uiText('纸上图片')}
              src={photo.src}
              draggable={false}
              style={{
                left: photo.x / 10 + '%',
                top: (100 * photo.y) / height + '%',
                width: photo.w / 10 + '%',
                height: (100 * photo.h) / height + '%',
              }}
              onPointerDown={(e) => {
                const box = e.currentTarget.getBoundingClientRect()
                drag.current = { id: e.pointerId, dx: e.clientX - box.x, dy: e.clientY - box.y }
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={(e) => {
                const a = drag.current
                if (!a || a.id !== e.pointerId || !e.currentTarget.hasPointerCapture(e.pointerId)) return
                const b = e.currentTarget.parentElement!.getBoundingClientRect()
                place({
                  ...photo,
                  x: ((e.clientX - b.x - a.dx) * 1000) / b.width,
                  y: ((e.clientY - b.y - a.dy) * height) / b.height,
                })
              }}
              onLostPointerCapture={() => {
                drag.current = undefined
              }}
            />
          )}
          <canvas ref={foreground} width={840} height={height * 0.84} />
        </div>
        {photo && (
          <div className="art-controls">
            <label>
              {uiText('大小')}
              <input
                type="range"
                aria-label={uiText('图片大小')}
                value={Math.round((100 * photo.w) / maxWidth)}
                min={8}
                max={100}
                onChange={(e) => resize((maxWidth * Number(e.target.value)) / 100)}
              />
            </label>
            <button onClick={() => place()}>{uiText('从纸上移除')}</button>
          </div>
        )}
      </div>
    </Drawer>,
    document.body,
  )
}
