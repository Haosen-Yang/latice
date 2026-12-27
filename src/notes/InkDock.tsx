import { uiText } from '../i18n'
import { useRef, type PointerEvent, type ReactNode } from 'react'
import { Minus } from 'lucide-react'

export function InkDock({
  top,
  move,
  collapse,
  children,
}: {
  children: ReactNode
  top: boolean
  move: (v: boolean) => void
  collapse: () => void
}) {
  const current = useRef<{
    id: number
    tool: HTMLElement
    x: number
    y: number
    wide: boolean
    start: number
    distance: number
  } | null>(null)
  function start(e: PointerEvent<HTMLButtonElement>) {
    if (!e.isPrimary || e.button !== 0) return
    e.preventDefault()
    const tool = e.currentTarget.closest<HTMLElement>('.mi-toolset')!
    const wide = matchMedia('(max-height:490px) and (orientation:landscape)').matches
    const rect = tool.getBoundingClientRect()
    current.current = {
      id: e.pointerId,
      tool,
      x: e.clientX,
      y: e.clientY,
      wide,
      start: wide ? rect.left : rect.top,
      distance: 0,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function drag(e: PointerEvent<HTMLButtonElement>) {
    const d = current.current
    if (!d || d.id !== e.pointerId) return
    d.distance = d.wide ? e.clientX - d.x : e.clientY - d.y
    d.tool.style.transform = d.wide ? 'translateX(' + d.distance + 'px)' : 'translateY(' + d.distance + 'px)'
  }
  function stop(e: PointerEvent<HTMLButtonElement>, commit = false) {
    const d = current.current
    if (!d || d.id !== e.pointerId) return
    current.current = null
    d.tool.style.transform = ''
    if (!commit || Math.abs(d.distance) < 12) return
    const pivot = d.start + d.distance + (d.wide ? d.tool.offsetWidth : d.tool.offsetHeight) / 2
    move(pivot < (d.wide ? innerWidth : innerHeight) / 2)
  }
  return (
    <div className="mi-grab">
      <div>{children}</div>
      <button
        type="button"
        data-ui-label="拖动工具栏" aria-label={uiText('拖动工具栏')}
        title={uiText('拖到另一边停靠')}
        onPointerDown={start}
        onPointerMove={drag}
        onPointerUp={(e) => stop(e, true)}
        onLostPointerCapture={(e) => stop(e)}
        onKeyDown={(e) => {
          if (e.key.startsWith('Arrow')) {
            e.preventDefault()
            move(['ArrowLeft', 'ArrowUp'].includes(e.key))
          }
        }}
        onClick={(e) => {
          if (!e.detail) move(!top)
        }}
      >
        <i />
      </button>
      <button type="button" aria-label={uiText('收起工具栏')} onClick={collapse}>
        <Minus />
      </button>
    </div>
  )
}
