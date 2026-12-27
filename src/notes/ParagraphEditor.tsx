import { uiText } from '../i18n'
import { useLayoutEffect, useRef, useState, useMemo } from 'react'
import { Check, GripVertical, Undo2 } from 'lucide-react'
import { Drawer } from '../Panels'
import { controlTaps } from '../control-taps'
import { command, composing } from '../keyboard'
import { PhotoPicker, PhotoStrip } from './Photos'
import { articleFrom, blocks, moveBlock, type Article, type Block } from './paragraphs'
import './paragraphs.css'

type Drag = { from: number; to: number; y: number; frame: number; pointer: number }
type Props = {
  article: Article
  change: (next: Article, typingAt?: number) => void
  close: () => void
  undo: () => void
  canUndo: boolean
}

// Keep the plain-text editor as the source of truth. A row is editable in
// place, and every drop goes through the same draft and undo path as typing.
export function ParagraphEditor({ article, change, close, undo, canUndo }: Props) {
  const rows = useMemo(
    () => blocks(article),
    [article.note, article.photos, article.photoLines, article.photoSizes],
  )
  const [active, select] = useState<number>()
  const [loading, busy] = useState(false)
  const [target, highlight] = useState<number>()
  const [message, say] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const caret = useRef<number>(-1)
  const drag = useRef<Drag | null>(null)
  const editing = active !== undefined && active <= rows.length
  const visible: Block[] = active === rows.length ? [...rows, { text: '' }] : rows

  function endDrag() {
    if (drag.current) cancelAnimationFrame(drag.current.frame)
    drag.current = null
    highlight(undefined)
  }
  useLayoutEffect(() => {
    const dialog = list.current?.closest('dialog')
    if (dialog) return controlTaps(dialog)
  }, [])
  useLayoutEffect(
    () => () => {
      if (drag.current) cancelAnimationFrame(drag.current.frame)
    },
    [],
  )
  useLayoutEffect(() => {
    const field = input.current
    if (!field) return
    if (document.activeElement !== field) {
      field.focus({ preventScroll: true })
      const at = caret.current < 0 ? field.value.length : caret.current
      field.setSelectionRange(at, at)
      field.scrollIntoView({ block: 'nearest' })
    }
    field.style.height = '0'
    field.style.height = field.scrollHeight + 'px'
  }, [active, article.note])

  function move(from: number, to: number) {
    if (to < 0 || to >= rows.length || to === from) return
    select(undefined)
    change(moveBlock(rows, from, to))
    say('已移到第 ' + (to + 1) + ' 项')
    requestAnimationFrame(() => {
      const next = list.current?.children[to]
      next?.scrollIntoView({ block: 'nearest' })
      next?.querySelector<HTMLButtonElement>('button.np-grip')?.focus({ preventScroll: true })
    })
  }

  function track() {
    const state = drag.current
    const body = list.current?.closest('.sheet-body')
    if (!state || !list.current || !body) return
    const box = body.getBoundingClientRect()
    const edge = 48
    if (state.y < box.top + edge) body.scrollTop -= Math.min(16, (box.top + edge - state.y) / 3)
    else if (state.y > box.bottom - edge) body.scrollTop += Math.min(16, (state.y - box.bottom + edge) / 3)
    const children = list.current.children
    let lo = 0,
      hi = rows.length - 1
    while (lo < hi) {
      const i = (lo + hi) >> 1
      if (children[i].getBoundingClientRect().bottom < state.y) lo = i + 1
      else hi = i
    }
    if (state.to !== lo) {
      state.to = lo
      highlight(lo)
    }
    state.frame = requestAnimationFrame(track)
  }

  function insert(next: string[]) {
    const added = next.slice(article.photos?.length ?? 0)
    const after = active === undefined ? rows.length : Math.min(rows.length, active + 1)
    const result = rows.slice()
    result.splice(after, 0, ...added.map((src, index) => ({ src, index })))
    change(articleFrom(result))
    select(undefined)
    say('图片已插入，拖动右侧手柄可调整顺序')
    requestAnimationFrame(() => list.current?.children[after]?.scrollIntoView({ block: 'nearest' }))
  }
  function goBack() {
    select(undefined)
    undo()
    say('已撤销')
  }
  return (
    <Drawer
      kind="paragraphs"
      title={uiText('图文排版')}
      close={() => {
        if (!loading) close()
      }}
      back={() => {
        if (!loading) close()
      }}
      action={
        <div className="np-tools">
          <PhotoPicker editor={input} value={article.photos} change={insert} busy={busy} />
          <button aria-label={uiText('撤销排版')} disabled={!canUndo || loading} onClick={goBack}>
            <Undo2 />
          </button>
          <button className="phone-done" aria-label={uiText('完成排版')} disabled={loading} onClick={close}>
            <Check />
          </button>
        </div>
      }
    >
      <div
        className="np"
        onKeyDown={(e) => {
          if (composing(e.nativeEvent)) return
          if (command(e.nativeEvent, 's') || command(e.nativeEvent, 'Enter')) {
            e.preventDefault()
            if (!loading) close()
          } else if (command(e.nativeEvent, 'z')) {
            e.preventDefault()
            if (canUndo && !loading) goBack()
          }
        }}
      >
        {article.title && <h3>{article.title}</h3>}
        <p role="status">{loading ? uiText('正在处理图片…') : message || uiText('轻点段落编辑，拖动右侧手柄调整顺序。')}</p>
        <div className="np-rows" ref={list}>
          {visible.map((item, index) => (
            <div
              className="np-row"
              key={index}
              data-moving={drag.current?.from === index}
              data-drop={
                target === index && target !== drag.current?.from
                  ? target > (drag.current?.from ?? 0)
                    ? 'below'
                    : 'above'
                  : undefined
              }
            >
              {'src' in item ? (
                <PhotoStrip
                  photos={article.photos}
                  inline={item.index}
                  size={item.size}
                  change={(photos, removed) => {
                    if (removed === undefined)
                      change({ note: article.note, photos, photoLines: article.photoLines })
                    else {
                      select(undefined)
                      change({
                        note: article.note,
                        photos,
                        photoSizes: article.photoSizes?.filter((_, i) => i !== removed),
                        photoLines: article.photoLines?.filter((_, i) => i !== removed),
                      })
                      say('已移除图片，可以撤销')
                    }
                  }}
                />
              ) : index === active ? (
                <textarea
                  ref={input}
                  rows={1}
                  aria-label={uiText('编辑第 ') + (index + 1) + uiText(' 段')}
                  placeholder={uiText('输入文字…')}
                  readOnly={loading}
                  value={item.text}
                  onChange={(e) => {
                    const field = e.currentTarget
                    const lines = field.value.slice(0, field.selectionStart).split('\n')
                    const result = visible.slice()
                    result[index] = { text: field.value }
                    const body = articleFrom(result)
                    const at =
                      body.note.length -
                      field.value.length +
                      field.selectionStart -
                      result
                        .slice(index + 1)
                        .reduce((n, row) => n + ('text' in row ? row.text.length + 1 : 0), 0)
                    change(body, at)
                    if (lines.length > 1) {
                      caret.current = lines.at(-1)!.length
                      select(index + lines.length - 1)
                    }
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="np-text"
                  disabled={loading}
                  onClick={() => {
                    caret.current = -1
                    select(index)
                    say('')
                  }}
                >
                  {item.text || <span>{uiText('空行')}</span>}
                </button>
              )}
              {index < rows.length && (
                <button
                  type="button"
                  className="np-grip"
                  aria-label={uiText('移动第 ') + (index + 1) + uiText(' 项')}
                  title={uiText('拖动或按上下方向键移动')}
                  disabled={rows.length < 2 || loading}
                  onKeyDown={(e) => {
                    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
                    e.preventDefault()
                    move(index, index + (e.key === 'ArrowUp' ? -1 : 1))
                  }}
                  onPointerDown={(e) => {
                    if (!e.isPrimary || e.button !== 0 || drag.current) return
                    if (e.pointerType !== 'touch') e.preventDefault()
                    input.current?.blur()
                    e.currentTarget.setPointerCapture(e.pointerId)
                    drag.current = { from: index, to: index, y: e.clientY, frame: 0, pointer: e.pointerId }
                    highlight(index)
                    track()
                  }}
                  onPointerMove={(e) => {
                    if (drag.current?.pointer === e.pointerId) drag.current.y = e.clientY
                  }}
                  onPointerUp={(e) => {
                    const state = drag.current
                    if (!state || state.pointer !== e.pointerId) return
                    cancelAnimationFrame(state.frame)
                    state.y = e.clientY
                    track()
                    endDrag()
                    move(state.from, state.to)
                  }}
                  onLostPointerCapture={endDrag}
                  onPointerCancel={endDrag}
                >
                  <GripVertical size={19} />
                </button>
              )}
            </div>
          ))}
        </div>
        {(!editing || active !== rows.length) && (
          <button
            type="button"
            className="np-next"
            disabled={loading}
            onClick={() => {
              caret.current = -1
              select(rows.length)
              say('')
            }}
          >
            {uiText('继续输入…')}
          </button>
        )}
      </div>
    </Drawer>
  )
}
