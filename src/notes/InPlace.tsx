import { uiText } from '../i18n'
import { Fragment, useRef, useState, useLayoutEffect, type RefObject } from 'react'
import { GripVertical, PenLine } from 'lucide-react'
import { LiveText, focusText } from './LiveText'
import { WidthGrip } from './WidthGrip'
import { PhotoStrip } from './Photos'
import { blocks, moveBlock, reorderedSizes, type Article } from './paragraphs'
import { atOffset, editRun, moveImage, textRuns } from './text-runs'
import { controlTaps } from '../control-taps'
import './in-place.css'

export const runNumber = (el: HTMLTextAreaElement | null) => Number(el?.dataset.noteRun ?? 0)
export const runStart = (el: HTMLTextAreaElement | null) => Number(el?.dataset.noteOffset ?? 0)
export function selectBody(field: HTMLTextAreaElement | null, from: number, to = from) {
  if (!field) return
  const siblings = field
    .closest('.quick-note')
    ?.querySelectorAll<HTMLTextAreaElement>('textarea[data-note-offset]')
  const next =
    (siblings &&
      Array.from(siblings).find((el) => runStart(el) <= from && from <= runStart(el) + el.value.length)) ||
    field
  const start = runStart(next)
  focusText(next, Math.max(0, from - start), Math.max(0, to - start))
  ;(next.dataset.live === 'true' ? next.nextElementSibling : next)?.scrollIntoView({ block: 'nearest' })
}
type Drop = { row: number; slot: number; y: number }
type Drag = {
  index: number
  id: number
  pointerY: number
  body: HTMLElement
  stops: Drop[]
  frame: number
  to?: Drop
}

// Measure wrapped paragraphs only while starting a drag. Once the gesture
// starts the hit test is against the scroll container's persisted coordinates.
function dropStops(root: HTMLElement, runs: ReturnType<typeof textRuns>) {
  const top = root.getBoundingClientRect().top - root.scrollTop
  const stops: Drop[] = []
  for (const el of root.querySelectorAll<HTMLElement>(':scope > .quick-note > [data-note-run]')) {
    const slot = Number(el.dataset.noteRun),
      run = runs[slot]
    const surface = el.dataset.live === 'true' ? (el.nextElementSibling as HTMLElement) : el
    const box = surface.getBoundingClientRect()
    if (el instanceof HTMLTextAreaElement && run.count > 1) {
      const proxy = document.createElement('div')
      const computed = getComputedStyle(surface)
      proxy.style.cssText =
        'position:fixed;top:0;visibility:hidden;white-space:pre-wrap;overflow-wrap:anywhere;'
      proxy.style.width = surface.clientWidth + 'px'
      proxy.style.font = computed.font
      proxy.style.lineHeight = computed.lineHeight
      for (const text of run.text.split('\n')) {
        const line = document.createElement('div')
        line.textContent = text || '\u200b'
        proxy.appendChild(line)
      }
      document.body.appendChild(proxy)
      let index = 0
      for (const line of proxy.children)
        stops.push({ slot, row: run.row + index++, y: box.top - top + line.getBoundingClientRect().top })
      proxy.remove()
    } else stops.push({ slot, row: run.row, y: box.top - top })
    stops.push({ slot, row: run.row + run.count, y: box.bottom - top })
  }
  return stops
}

type Props = {
  article: Article
  live?: boolean
  afterInsert: RefObject<number | null>
  editor: RefObject<HTMLTextAreaElement | null>
  change: (patch: Partial<Article>, at?: number) => void
  disabled: boolean
  title: () => void
  annotate?: (src: string, ratio: number) => void
}
export function InPlace({ article, live, afterInsert, editor, change, disabled, title, annotate }: Props) {
  const photos = article.photos!
  const runs = textRuns(article)
  const [active, activate] = useState(() => atOffset(runs, article.note.length))
  const fields = useRef<(HTMLTextAreaElement | null)[]>([])
  const indicator = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const willFocus = useRef<{ index: number; at: number } | null>(null)
  const index = Math.min(active, runs.length - 1)
  useLayoutEffect(() => {
    const body = indicator.current?.closest<HTMLElement>('.sheet-body')
    if (!body) return
    const remove = controlTaps(body)
    return () => {
      remove()
      if (drag.current) cancelAnimationFrame(drag.current.frame)
    }
  }, [])
  useLayoutEffect(() => {
    const next = fields.current[index]
    if (next) editor.current = next
    if (!CSS.supports('field-sizing', 'content')) {
      for (const el of fields.current) {
        if (!el) continue
        el.style.height = 'auto'
        el.style.height = el.scrollHeight + 'px'
      }
    }
    if (!disabled && afterInsert.current !== null && afterInsert.current < runs.length) {
      // Wait for decoding and React's commit. On a slow WebView a frame can
      // arrive while the old field is still mounted and the photo is pending.
      const dest = afterInsert.current
      afterInsert.current = null
      focus(dest, 0)
      return
    }
    const pending = willFocus.current
    if (!pending) return
    willFocus.current = null
    const el = fields.current[pending.index]
    if (el) {
      focusText(el, pending.at)
      ;(live ? el.nextElementSibling : el)?.scrollIntoView({ block: 'nearest' })
    }
  })
  function focus(i: number, at: number) {
    const el = fields.current[i]
    if (el) {
      focusText(el, at)
      ;(live ? el.nextElementSibling : el)?.scrollIntoView({ block: 'nearest' })
    } else {
      willFocus.current = { index: i, at }
      activate(i)
    }
  }
  function track() {
    const state = drag.current
    if (!state || !indicator.current) return
    const box = state.body.getBoundingClientRect(),
      p = state.pointerY
    const edge = p < box.top + 42 ? p - box.top - 42 : p > box.bottom - 68 ? p - box.bottom + 68 : 0
    if (edge) state.body.scrollTop += Math.sign(edge) * Math.min(12, Math.abs(edge) / 4)
    const top = box.top - state.body.scrollTop
    const line = state.stops.reduce((a, b) => (Math.abs(a.y + top - p) < Math.abs(b.y + top - p) ? a : b))
    state.to = line
    const marker = indicator.current
    marker.hidden = false
    const host = marker.offsetParent!.getBoundingClientRect()
    marker.style.top = line.y + top - host.top + 'px'
    state.frame = requestAnimationFrame(track)
  }
  function release(id: number, commit = false) {
    const state = drag.current
    if (!state || id !== state.id) return
    cancelAnimationFrame(state.frame)
    drag.current = null
    if (indicator.current) indicator.current.hidden = true
    state.body.removeAttribute('data-moving-image')
    const to = state.to
    if (
      commit &&
      to &&
      (runs[state.index + 1].row !== to.row || (to.slot !== state.index && to.slot !== state.index + 1))
    )
      change(moveImage(article, state.index, to.row, to.slot))
  }
  return (
    <>
      <div className="en-target" hidden ref={indicator} />
      {runs.map((run, i) => (
        <Fragment key={i}>
          {run.count || i === index ? (
            <>
              <textarea
                data-live={live}
                rows={1}
                ref={(el) => {
                  fields.current[i] = el
                }}
                className={'en-run' + (i === index ? ' field' : '')}
                aria-label={i === index ? uiText('笔记内容') : uiText('第 ') + (i + 1) + uiText(' 段文字')}
                data-note-run={i}
                data-note-offset={run.offset}
                readOnly={disabled}
                value={run.text}
                placeholder={!article.note ? uiText('写下想法…') : uiText('继续输入…')}
                onFocus={(e) => {
                  editor.current = e.currentTarget
                  activate(i)
                }}
                onChange={(e) => {
                  const value = e.currentTarget.value
                  const patch = editRun(article, runs, i, value)
                  const start = textRuns({ ...article, ...patch })[i].offset
                  change(patch, start + e.currentTarget.selectionStart)
                }}
                onKeyDown={(e) => {
                  const t = e.currentTarget
                  if (
                    e.nativeEvent.isComposing ||
                    e.shiftKey ||
                    e.altKey ||
                    e.metaKey ||
                    e.ctrlKey ||
                    t.selectionStart !== t.selectionEnd
                  )
                    return
                  if (
                    (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'Backspace') &&
                    t.selectionStart === 0
                  ) {
                    e.preventDefault()
                    if (i) focus(i - 1, runs[i - 1].text.length)
                    else if (e.key === 'Backspace') title()
                  }
                  if (
                    (e.key === 'ArrowRight' || e.key === 'ArrowDown') &&
                    t.selectionEnd === run.text.length &&
                    i < photos.length
                  ) {
                    e.preventDefault()
                    focus(i + 1, 0)
                  }
                }}
              />
              {live && (
                <LiveText
                  value={run.text}
                  label={i === index ? uiText('笔记内容') : uiText('第 ') + (i + 1) + uiText(' 段文字')}
                  placeholder={!article.note ? uiText('写下想法…') : uiText('继续输入…')}
                  disabled={disabled}
                  activate={(field) => {
                    editor.current = field
                    activate(i)
                  }}
                  boundary={(previous) => {
                    if (previous && i > 0) focus(i - 1, runs[i - 1].text.length)
                    else if (!previous && i < photos.length) focus(i + 1, 0)
                    else if (previous) title()
                    else return false
                    return true
                  }}
                  change={(value, at) => {
                    const patch = editRun(article, runs, i, value)
                    const start = textRuns({ ...article, ...patch })[i].offset
                    change(patch, at === undefined ? undefined : start + at)
                  }}
                />
              )}
            </>
          ) : (
            <button
              type="button"
              aria-label={uiText('在第 ') + (i + 1) + uiText(' 处插入文字')}
              className="en-gap"
              data-note-run={i}
              onClick={() => focus(i, 0)}
            >
              {i === photos.length ? uiText('继续输入…') : ''}
            </button>
          )}
          {i < photos.length && (
            <div className="en-illustration">
              <div className="en-image-frame" style={{ width: (article.photoSizes?.[i] ?? 100) + '%' }}>
                <PhotoStrip
                  photos={photos}
                  inline={i}
                  change={(photos, removed) => {
                    change({
                      photos,
                      photoSizes:
                        removed === undefined
                          ? reorderedSizes(article, photos)
                          : article.photoSizes?.filter((_, j) => j !== removed),
                      photoLines: runs
                        .slice(1)
                        .filter((_, j) => j !== removed)
                        .map((r) => r.row),
                    })
                  }}
                />
                <WidthGrip
                  index={i}
                  size={article.photoSizes?.[i] ?? 100}
                  change={(n) =>
                    change({
                      photoSizes: photos.map((_, j) => (j === i ? n : (article.photoSizes?.[j] ?? 100))),
                    })
                  }
                  disabled={disabled}
                />
              </div>
              <div>
                {annotate && (
                  <button
                    type="button"
                    className="en-annotate"
                    aria-label={uiText('手写批注图片 ') + (i + 1)}
                    onClick={(e) => {
                      const img = e.currentTarget.closest('.en-illustration')!.querySelector('img')
                      if (img?.naturalWidth) annotate(photos[i], img.naturalHeight / img.naturalWidth)
                    }}
                  >
                    <PenLine />
                  </button>
                )}
                <button
                  type="button"
                  className="en-grip"
                  disabled={disabled}
                  aria-label={uiText('移动图片 ') + (i + 1)}
                  title={uiText('拖动或按上下方向键移动图片')}
                  onKeyDown={(e) => {
                    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
                    e.preventDefault()
                    const list = blocks(article)
                    const from = list.findIndex((row) => 'src' in row && row.index === i)
                    const to = from + (e.key === 'ArrowUp' ? -1 : 1)
                    if (to >= 0 && to < list.length) change(moveBlock(list, from, to))
                  }}
                  onPointerDown={(e) => {
                    if (!e.isPrimary || e.button !== 0 || drag.current) return
                    const body = e.currentTarget.closest<HTMLElement>('.sheet-body')!
                    e.currentTarget.setPointerCapture(e.pointerId)
                    drag.current = {
                      id: e.pointerId,
                      index: i,
                      body,
                      pointerY: e.clientY,
                      stops: dropStops(body, runs),
                      frame: 0,
                    }
                    body.dataset.movingImage = ''
                    track()
                  }}
                  onPointerMove={(e) => {
                    if (drag.current?.id === e.pointerId) drag.current.pointerY = e.clientY
                  }}
                  onPointerUp={(e) => {
                    if (drag.current?.id !== e.pointerId) return
                    cancelAnimationFrame(drag.current.frame)
                    drag.current.pointerY = e.clientY
                    track()
                    release(e.pointerId, true)
                  }}
                  onPointerCancel={(e) => release(e.pointerId)}
                  onLostPointerCapture={(e) => release(e.pointerId)}
                >
                  <GripVertical />
                </button>
              </div>
            </div>
          )}
        </Fragment>
      ))}
    </>
  )
}
