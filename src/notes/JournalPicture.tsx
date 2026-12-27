import { uiText } from '../i18n'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X, ChevronLeft, ChevronRight, Maximize2 } from 'lucide-react'
import { type InkSheet, type Stroke, render, sheetHeight } from './ink'
import { sheetAt, bounds } from './ink-edit'

type Props = {
  sheets?: InkSheet[]
  ink: Stroke[]
  image: ReactNode
  page: number
  count: number
  browse: (index: number) => void
}
export function JournalPicture({ sheets, ink, image, page, count, browse }: Props) {
  const [show, open] = useState(false)
  const [zoom, enlarge] = useState(false)
  const modal = useRef<HTMLDialogElement>(null)
  const ref = useRef<HTMLCanvasElement>(null)
  const start = useRef<number | null>(null)
  const lines = sheetAt(ink, page)
  const sheet = sheets?.[page]
  const height = sheetHeight(lines, sheet)
  const box = lines.length ? bounds(lines) : null
  const center = box ? (box.top + box.bottom) / 2 / height : 0.5
  useLayoutEffect(() => {
    if (!show) return
    const el = modal.current!
    el.showModal()
    return () => el.close()
  }, [show])
  useLayoutEffect(() => {
    if (show) render(ref.current!, sheetAt(ink, page), true, height, sheet)
  }, [show, ink, page, height, sheet])
  function close() {
    open(false)
    enlarge(false)
  }
  function jump(next: number) {
    if (next >= 0 && next < count) {
      browse(next)
      enlarge(false)
    }
  }
  return (
    <div className="mi-preview jp-picture">
      {count > 1 && (
        <button
          type="button"
          className="jp-leaf"
          onClick={(e) => {
            e.stopPropagation()
            browse((page + 1) % count)
          }}
        >
          {uiText('第')} {page + 1} / {count} {uiText('页')}<ChevronRight size={16} />
        </button>
      )}
      <button
        type="button"
        className="jp-open"
        aria-label={uiText('查看手写原页')}
        style={
          { '--crop': Math.max(0, Math.min(1, (center - 0.19) / 0.62)) * 100 + '%' } as React.CSSProperties
        }
        onClick={(e) => {
          e.stopPropagation()
          open(true)
        }}
      >
        {image}
        <span>
          <Maximize2 size={15} />
        </span>
      </button>
      {show &&
        createPortal(
          <dialog
            className="jp-view"
            ref={modal}
            aria-label={uiText('手写原页')}
            onCancel={(e) => {
              e.preventDefault()
              e.stopPropagation()
              close()
            }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') jump(page - 1)
              if (e.key === 'ArrowRight') jump(page + 1)
            }}
          >
            <div className="jp-title">
              <button aria-label={uiText('关闭手写原页')} type="button" onClick={close}>
                <X />
              </button>
              <strong>{uiText('手写笔记')}</strong>
              <button type="button" onClick={() => enlarge(!zoom)}>
                {zoom ? uiText('适合页面') : uiText('放大')}
              </button>
            </div>
            <div
              className="jp-paper"
              data-zoom={zoom}
              key={page}
              onTouchStart={(e) => {
                start.current = e.touches.length === 1 && !zoom ? e.touches[0].clientX : null
              }}
              onTouchEnd={(e) => {
                const delta = start.current === null ? 0 : start.current - e.changedTouches[0].clientX
                if (Math.abs(delta) > 55) jump(page + Math.sign(delta))
                start.current = null
              }}
            >
              <canvas ref={ref} aria-label={uiText('手写原稿')} width={1500} height={height * 1.5} />
            </div>
            <div className="jp-folio">
              <button
                type="button"
                aria-label={uiText('上一张纸')}
                disabled={page === 0}
                onClick={() => jump(page - 1)}
              >
                <ChevronLeft />
              </button>
              <span>
                {uiText('第')} {page + 1} / {count} {uiText('页')}
              </span>
              <button
                type="button"
                aria-label={uiText('下一张纸')}
                disabled={page === count - 1}
                onClick={() => jump(page + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          </dialog>,
          document.body,
        )}
    </div>
  )
}
