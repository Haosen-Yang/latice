import { uiText } from '../i18n'
import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react'
import { FolderInput, Pin, PinOff, Trash2 } from 'lucide-react'

type Props = {
  children: ReactNode
  enabled: boolean
  pinned: boolean
  pin: () => void
  choose: (view: 'move' | 'remove') => void
}
const width = 168
export function SwipeNote({ children, enabled, pinned, pin, choose }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const [open, reveal] = useState(false)
  const start = useRef<{ x: number; y: number; dragging: boolean; offset: number } | undefined>(undefined)
  const blockTap = useRef(false)
  const press = useRef<{ x: number; y: number; button: HTMLButtonElement | null } | undefined>(undefined)
  function finish(show: boolean) {
    start.current = undefined
    const el = root.current
    if (el) {
      delete el.dataset.drag
      el.style.removeProperty('--drag')
    }
    reveal(show)
  }
  useEffect(() => {
    if (!enabled) {
      finish(false)
      return
    }
    if (!open) return
    function outside(e: Event) {
      if (!root.current?.contains(e.target as Node)) finish(false)
    }
    const hide = () => finish(false)
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('scroll', hide, { passive: true })
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('scroll', hide)
    }
  }, [open, enabled])
  if (!enabled) return children
  return (
    <div
      className="nt-swipe"
      data-open={open}
      style={{ '--tray': width + 'px' } as CSSProperties}
      ref={root}
      onTouchStart={(e) => {
        blockTap.current = false
        const t = e.touches[0]
        press.current =
          open && e.touches.length === 1
            ? {
                x: t.clientX,
                y: t.clientY,
                button: (e.target as Element).closest<HTMLButtonElement>('.nt-tray button'),
              }
            : undefined
        // Keep system navigation edges, text controls, ink and photo viewers untouched.
        if (
          e.touches.length !== 1 ||
          t.clientX < 30 ||
          t.clientX > innerWidth - 30 ||
          (e.target as Element).closest('button:not(.mk-heading),input,textarea,a,dialog,canvas')
        ) {
          start.current = undefined
          return
        }
        start.current = { x: t.clientX, y: t.clientY, dragging: false, offset: open ? -width : 0 }
      }}
      onTouchMove={(e) => {
        const s = start.current
        if (!s) return
        if (e.touches.length !== 1) {
          finish(false)
          return
        }
        const dx = e.touches[0].clientX - s.x,
          dy = e.touches[0].clientY - s.y
        if (!s.dragging) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 11) return
          if (Math.abs(dy) * 1.42 >= Math.abs(dx) || (!open && dx > 0)) {
            start.current = undefined
            return
          }
          s.dragging = true
          blockTap.current = true
          e.currentTarget.dataset.drag = 'true'
        }
        s.offset = Math.max(-width, Math.min(0, dx - (open ? width : 0)))
        e.currentTarget.style.setProperty('--drag', s.offset + 'px')
      }}
      onTouchEnd={(e) => {
        // Some WebViews consume the first click after a horizontal pan. Resolve
        // a stationary tap on the exposed row once, keeping native scroll intact.
        const tap = press.current
        press.current = undefined
        const t = e.changedTouches[0]
        if (tap && open && Math.hypot(t.clientX - tap.x, t.clientY - tap.y) < 9 && !start.current?.dragging) {
          e.preventDefault()
          if (tap.button) tap.button.click()
          else finish(false)
          return
        }
        const s = start.current
        if (s?.dragging) finish(s.offset < -width * (open ? 0.68 : 0.32))
        else start.current = undefined
      }}
      onTouchCancel={() => {
        press.current = undefined
        finish(false)
      }}
      onContextMenuCapture={() => finish(false)}
      onClickCapture={(e) => {
        if ((e.target as Element).closest('.nt-tray')) return
        if ((blockTap.current && e.detail !== 0) || open) {
          e.preventDefault()
          e.stopPropagation()
          finish(false)
        }
      }}
    >
      {children}
      <div className="nt-tray" aria-hidden={!open}>
        <button
          tabIndex={open ? 0 : -1}
          onClick={() => {
            finish(false)
            pin()
          }}
        >
          {pinned ? <PinOff /> : <Pin />}
          {pinned ? uiText('取消置顶') : uiText('置顶')}
        </button>
        <button
          tabIndex={open ? 0 : -1}
          onClick={() => {
            finish(false)
            choose('move')
          }}
        >
          <FolderInput />
          {uiText('移动')}
        </button>
        <button
          tabIndex={open ? 0 : -1}
          onClick={() => {
            finish(false)
            choose('remove')
          }}
        >
          <Trash2 />
          {uiText('删除')}
        </button>
      </div>
    </div>
  )
}
