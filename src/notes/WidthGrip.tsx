import { uiText } from '../i18n'
import { useRef, type PointerEvent } from 'react'
import { MoveDiagonal2 } from 'lucide-react'

const clamp = (v: number) => Math.round(Math.max(20, Math.min(100, v)))
export function WidthGrip({
  index,
  size,
  change,
  disabled,
}: {
  index: number
  size: number
  change: (value: number) => void
  disabled: boolean
}) {
  const released = useRef(-Infinity)
  const pointer = useRef<{ id: number; span: number; x: number; last: number } | undefined>(undefined)
  function drag(e: PointerEvent<HTMLButtonElement>) {
    const active = pointer.current
    if (active?.id !== e.pointerId) return
    active.last = clamp(size + (100 * (e.clientX - active.x)) / active.span)
    const node = e.currentTarget
    node.parentElement!.style.width = active.last + '%'
    node.dataset.percent = active.last + '%'
  }
  return (
    <button
      type="button"
      disabled={disabled}
      className="en-width"
      aria-label={uiText('缩放图片 ') + (index + 1)}
      title={uiText('左右拖动缩放，轻点切换宽度')}
      onPointerDown={(e) => {
        if (pointer.current || e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        pointer.current = {
          id: e.pointerId,
          x: e.clientX,
          span: (e.currentTarget.parentElement!.getBoundingClientRect().width * 100) / size,
          last: size,
        }
      }}
      onPointerMove={drag}
      onPointerUp={(e) => {
        if (!pointer.current || e.pointerId !== pointer.current.id) return
        drag(e)
        const n = pointer.current.last
        released.current = performance.now()
        pointer.current = undefined
        delete e.currentTarget.dataset.percent
        change(n === size ? (size > 75 ? 50 : size > 50 ? 100 : 75) : n)
      }}
      onLostPointerCapture={(e) => {
        if (pointer.current?.id !== e.pointerId) return
        pointer.current = undefined
        e.currentTarget.parentElement!.style.width = size + '%'
        delete e.currentTarget.dataset.percent
      }}
      onClick={(e) => {
        if (e.detail === 0 && performance.now() - released.current > 400) change(size >= 100 ? 50 : 100)
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          change(clamp(size + (e.key === 'ArrowLeft' ? -5 : 5)))
        }
      }}
    >
      <MoveDiagonal2 size={15} />
    </button>
  )
}
