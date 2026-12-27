import { uiText } from '../i18n'
import { useRef, type PointerEvent } from 'react'
import { Move, RotateCw } from 'lucide-react'
import type { Guide } from './ink-transfer'
import { limit } from './ink-edit'

export function InkRuler({
  guide,
  change,
  height,
  zoom,
}: {
  guide: Guide
  change: (g: Guide) => void
  height: number
  zoom: number
}) {
  const drag = useRef<
    | { id: number; box: DOMRect; x: number; y: number; source: Guide; rotate: boolean; offset: number }
    | undefined
  >(undefined)
  function start(e: PointerEvent<HTMLButtonElement>, rotate: boolean) {
    if (!e.isPrimary || e.button !== 0 || drag.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const box = e.currentTarget.closest('.mi-paper')!.getBoundingClientRect()
    const angle =
      (Math.atan2(
        e.clientY - box.y - (guide.y * box.height) / height,
        e.clientX - box.x - (guide.x * box.width) / 1000,
      ) *
        180) /
      Math.PI
    drag.current = {
      id: e.pointerId,
      box,
      x: e.clientX,
      y: e.clientY,
      source: guide,
      rotate,
      offset: guide.angle - angle,
    }
  }
  function slide(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const { box, source } = d
    if (d.rotate) {
      let angle = Math.round(
        (Math.atan2(
          e.clientY - box.y - (source.y * box.height) / height,
          e.clientX - box.x - (source.x * box.width) / 1000,
        ) *
          180) /
          Math.PI +
          d.offset,
      )
      const align = 15 * Math.round(angle / 15)
      if (Math.abs(angle - align) <= 2) angle = align
      change({ ...source, angle: ((angle + 540) % 360) - 180 })
    } else
      change({
        ...source,
        x: limit(source.x + ((e.clientX - d.x) * 1000) / box.width, 65, 935),
        y: limit(source.y + ((e.clientY - d.y) * height) / box.height, 65, height - 65),
      })
  }
  return (
    <div
      className="mi-ruler"
      style={{
        left: guide.x / 10 + '%',
        top: (guide.y * 100) / height + '%',
        transform: 'translateX(-50%) rotate(' + guide.angle + 'deg)',
      }}
    >
      <button
        type="button"
        aria-label={uiText('平移直尺')}
        onPointerDown={(e) => start(e, false)}
        onPointerMove={slide}
        onLostPointerCapture={() => {
          drag.current = undefined
        }}
        style={{ transform: 'translate(-50%,0) scale(' + 1 / zoom + ')' }}
        onKeyDown={(e) => {
          const m = e.shiftKey ? 45 : 12
          if (!e.key.startsWith('Arrow')) return
          e.preventDefault()
          change({
            ...guide,
            x: limit(guide.x + (e.key === 'ArrowLeft' ? -m : e.key === 'ArrowRight' ? m : 0), 65, 935),
            y: limit(guide.y + (e.key === 'ArrowUp' ? -m : e.key === 'ArrowDown' ? m : 0), 65, height - 65),
          })
        }}
      >
        <Move size={16} />
        {guide.angle}°
      </button>
      <button
        type="button"
        aria-label={uiText('旋转直尺')}
        onPointerDown={(e) => start(e, true)}
        onPointerMove={slide}
        onLostPointerCapture={() => {
          drag.current = undefined
        }}
        style={{ transform: 'translate(-50%,0) scale(' + 1 / zoom + ')' }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault()
            change({
              ...guide,
              angle: guide.angle + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 15 : 1),
            })
          }
        }}
      >
        <RotateCw size={16} />
      </button>
    </div>
  )
}
