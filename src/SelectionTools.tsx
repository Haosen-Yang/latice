import { interfaceLocale, uiText } from './i18n'
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import {
  BookOpenText, Check, ChevronLeft, ChevronRight, Copy, Ellipsis, GripVertical, Headphones,
  Highlighter, NotebookPen, Palette, Share, SquarePen, TextSelect, X,
} from 'lucide-react'
import { Glyph } from './Glyph'
import { extendPage } from './selection-page'

type Box = { x: number; y: number; above: boolean; first: DOMRect; last: DOMRect }
type Lens = { x: number; y: number; glyph: string; before: string; after: string; font: string }

export function SelectionTools({
  root,
  value,
  highlight,
  note,
  dictionary,
  pad,
  ai,
  voice,
  notify,
  inPad,
}: {
  root: HTMLElement
  value: string
  highlight: (color?: string) => void
  note: () => void
  dictionary: () => void
  pad: () => void
  ai: () => void
  voice: () => void
  notify: (text: string) => void
  inPad: boolean
}) {
  const [box, place] = useState<Box>()
  const [mode, show] = useState<'main' | 'more' | 'range' | 'color'>('main')
  const [lens, magnify] = useState<Lens>()
  const [drag, move] = useState<{ x: number; y: number; over: boolean }>()
  const quote = useRef<{ x: number; y: number } | undefined>(undefined)
  const bar = useRef<HTMLDivElement>(null)
  const sample = useRef<Range | undefined>(undefined)
  const host = window.LaticeReading as {
    shareText?: (text: string) => void
    excerptActions?: (visible: boolean) => void
  } | undefined
  const visible = !!box
  useLayoutEffect(() => {
    if (!visible || !host?.excerptActions) return
    host.excerptActions(true)
    return () => host.excerptActions?.(false)
  }, [visible, host])
  // Long translations cannot share a single line with six touch targets.
  const icons = !interfaceLocale().startsWith('zh')
  function dismiss() {
    window.getSelection()?.removeAllRanges()
  }
  useLayoutEffect(() => {
    let frame = 0
    function position() {
      frame = 0
      const sel = window.getSelection()
      if (
        !sel?.rangeCount ||
        sel.isCollapsed ||
        !root.contains(sel.anchorNode) ||
        !root.contains(sel.focusNode)
      )
        return
      const range = sel.getRangeAt(0)
      sample.current = range.cloneRange()
      const area = root.closest('.reader')!.getBoundingClientRect()
      const top = Math.max(area.top, 0),
        bottom = Math.min(area.bottom, innerHeight)
      const rects = Array.from(range.getClientRects()).filter(
        (r) =>
          r.height > 1 &&
          r.width > 0 &&
          r.left < area.right &&
          r.right > area.left &&
          r.top < bottom &&
          r.bottom > top,
      )
      if (!rects.length) {
        place(undefined)
        return
      }
      const first = rects[0],
        last = rects[rects.length - 1]
      const above = first.top - top >= 96 || first.top - top > bottom - last.bottom
      const ref = above ? first : last
      const half = (bar.current?.offsetWidth ?? 280) / 2
      const x = Math.max(half + 8, Math.min(innerWidth - half - 8, (ref.left + ref.right) / 2))
      const y = above ? Math.max(top + 22, first.top - 72) : Math.min(bottom - 66, last.bottom + 23)
      place({ x, y, above, first, last })
    }
    const resize = () => {
      if (!frame) frame = requestAnimationFrame(position)
    }
    position()
    document.addEventListener('selectionchange', resize)
    window.addEventListener('resize', resize)
    root.addEventListener('scroll', resize, true)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', resize)
      window.removeEventListener('resize', resize)
      root.removeEventListener('scroll', resize, true)
    }
  }, [root, value, mode])

  function adjust(e: PointerEvent<HTMLButtonElement>, head: boolean) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId) || !sample.current) return
    const x = e.clientX,
      y = e.clientY + (head ? 14 : -14)
    const caret = document.caretRangeFromPoint?.(x, y)
    if (!caret || caret.startContainer.nodeType !== 3 || !root.contains(caret.startContainer)) return
    const target = caret.startContainer as Text
    const body = target.data
    if (!body) return
    const next = sample.current.cloneRange()
    // Caret offsets are UTF-16. Never slice a supplementary Han glyph.
    let index = caret.startOffset
    if (/[\udc00-\udfff]/.test(body.charAt(index))) index--
    if (head) next.setStart(target, index)
    else next.setEnd(target, index)
    if (next.collapsed) return
    sample.current = next
    const sel = window.getSelection()
    if (!sel) return
    sel.removeAllRanges()
    sel.addRange(next)
    const before = Array.from(body.slice(Math.max(0, index - 12), index)).slice(-3)
    const after = Array.from(body.slice(index, index + 12)).slice(0, 3)
    const glyph = (head ? after.shift() : before.pop()) || ''
    magnify({
      x: Math.max(94, Math.min(innerWidth - 94, x)),
      y: y > 123 ? y - 108 : y + 43,
      before: before.join(''),
      after: after.join(''),
      glyph,
      font: getComputedStyle(target.parentElement!).fontFamily,
    })
  }
  function extend(step: -1 | 1) {
    if (!sample.current) return
    const result = extendPage(root, sample.current, step)
    if (typeof result === 'string') notify(result)
    else sample.current = result.cloneRange()
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      notify(uiText('已复制选文'))
      dismiss()
    } catch {
      notify(uiText('请用系统选文菜单复制'))
    }
  }
  const hold = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  return (
    <>
      <div
        ref={bar}
        className="selection-bar excerpt-actions"
        data-icons={icons && (mode === 'main' || mode === 'more')}
        data-below={!box?.above}
        role="group"
        aria-label={uiText('选文操作')}
        style={{ top: box?.y, left: box?.x, visibility: !box || lens || drag ? 'hidden' : undefined }}
        onMouseDown={(e) => e.preventDefault()}
        onPointerDown={(e) => e.preventDefault()}
      >
        {mode === 'main' && (
          <>
            <button aria-label={uiText('复制')} onClick={() => void copy()}>
              {icons ? <Copy /> : uiText('复制')}
            </button>
            <button aria-label={uiText('划线')} onClick={() => highlight()}>
              {icons ? <Highlighter /> : uiText('划线')}
            </button>
            {/\p{Script=Han}/u.test(value) && (
              <button aria-label={uiText('查字')} onClick={dictionary}>
                {icons ? <BookOpenText /> : uiText('查字')}
              </button>
            )}
            <button aria-label={uiText('记笔记')} onClick={note}>
              {icons ? <SquarePen /> : uiText('记笔记')}
            </button>
            <button aria-label={uiText('问 AI')} onClick={ai}>
              <Glyph name="assistant" />{!icons && uiText('问 AI')}
            </button>
            <button aria-label={uiText('更多选文操作')} onClick={() => show('more')}>
              <Ellipsis />
            </button>
          </>
        )}
        {mode === 'more' && (
          <>
            <button aria-label={uiText('调整选文')} onClick={() => show('range')}>
              {icons ? <TextSelect /> : uiText('调整')}
            </button>
            <button aria-label={uiText('划线颜色')} onClick={() => show('color')}>
              <Palette />
            </button>
            <button aria-label={uiText('朗读选文')} onClick={voice}>
              <Headphones />
            </button>
            {host?.shareText && (
              <button aria-label={uiText('分享选文')} onClick={() => host.shareText?.(value)}>
                <Share />
              </button>
            )}
            <button aria-label={uiText('摘到随读笔记')} onClick={pad}>
              <NotebookPen />
              {!icons && uiText('摘录')}
            </button>
            <button aria-label={uiText('返回选文操作')} onClick={() => show('main')}>
              <X />
            </button>
          </>
        )}
        {mode === 'range' && (
          <>
            {root.dataset.pages === 'true' && root.querySelector('article') ? (
              <>
                <button aria-label={uiText('向上一页扩选')} onClick={() => extend(-1)}>
                  {icons ? <ChevronLeft /> : uiText('‹ 上页')}
                </button>
                <span>{uiText('拖动两端')}</span>
                <button aria-label={uiText('向下一页扩选')} onClick={() => extend(1)}>
                  {icons ? <ChevronRight /> : uiText('下页 ›')}
                </button>
              </>
            ) : (
              <span>{uiText('拖动两端调整选文')}</span>
            )}
            <button aria-label={uiText('完成调整')} onClick={() => show('main')}>
              <Check />
            </button>
          </>
        )}
        {mode === 'color' && (
          <>
            {[
              ['琥珀', '#dea543'],
              ['绿松石', '#399880'],
              ['天蓝', '#5e92cb'],
              ['玫瑰', '#d97187'],
              ['紫藤', '#9765cf'],
            ].map(([name, color]) => (
              <button key={name} aria-label={name + uiText('划线')} onClick={() => highlight(color)}>
                <i style={{ background: color }} />
              </button>
            ))}
            <button aria-label={uiText('返回选文操作')} onClick={() => show('main')}>
              <X />
            </button>
          </>
        )}
      </div>
      {box &&
        mode === 'range' &&
        [true, false].map((head) => {
          const r = head ? box.first : box.last
          return (
            <button
              className="excerpt-handle"
              key={String(head)}
              aria-label={head ? uiText('调整选文起点') : uiText('调整选文终点')}
              style={{ left: (head ? r.left : r.right) - 21, top: head ? r.top - 32 : r.bottom - 9 }}
              onPointerDown={hold}
              onPointerMove={(e) => adjust(e, head)}
              onLostPointerCapture={() => magnify(undefined)}
            >
              <i />
            </button>
          )
        })}
      {lens && (
        <div className="excerpt-lens" style={{ left: lens.x, top: lens.y, fontFamily: lens.font }}>
          <span>{lens.before}</span>
          <b>{lens.glyph}</b>
          <span>{lens.after}</span>
        </div>
      )}
      {inPad && box && (
        <button
          className="excerpt-drag"
          aria-label={uiText('拖到随读笔记或轻点摘录')}
          style={{ left: drag?.x ?? box.x, top: drag?.y ?? (box.above ? box.y - 23 : box.y + 69) }}
          data-over={drag?.over}
          onPointerDown={(e) => {
            hold(e)
            quote.current = { x: e.clientX, y: e.clientY }
          }}
          onPointerMove={(e) => {
            if (!quote.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
            const rect = document.querySelector('.study-pad')?.getBoundingClientRect()
            const x = e.clientX,
              y = e.clientY
            if (!rect || Math.hypot(x - quote.current.x, y - quote.current.y) < 6) return
            move({ x, y, over: x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom })
          }}
          onPointerUp={() => {
            if (quote.current && (!drag || drag.over)) pad()
            quote.current = undefined
            move(undefined)
          }}
          onPointerCancel={() => {
            quote.current = undefined
            move(undefined)
          }}
        >
          <GripVertical size={16} />
          {drag ? (drag.over ? uiText('松开摘录') : Array.from(value).slice(0, 8).join('') + '…') : uiText('拖到笔记')}
        </button>
      )}
    </>
  )
}
