import { uiText } from './i18n'
import { Check, Highlighter, PenLine, Undo2, Redo2, Eraser, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Book, Mark, Position } from './library'
import { nextMarkId } from './notes/id'
import { saveBook, errorMessage } from './library'
import { paint, paintFixed, type Stroke, type Point } from './notes/ink'
import {
  calibrated,
  eraserButton,
  handNearNib,
  onInkSurface,
  readerPenSettings,
  stylusForce,
  type PenLocation,
} from './notes/ink-dynamics'
import { adjacentPen, attachPen, findInkBase, markerAxis, markSpan } from './margin-anchor'
import { MarginDraft, pageRecord, type PendingInk } from './margin-draft'
import type { PagePin } from './highlights'
import {
  none,
  savedTargets,
  eraseSaved,
  erasePending,
  applyEraser,
  radius,
  type Erased,
} from './margin-erase'

const palette = ['#2465bc', '#be4646', '#148160', '#8055b1', '#38373a', '#f4dfa0']
function pageInk(stroke: Stroke, dark: boolean) {
  return dark && stroke.color === '#38373a' ? { ...stroke, color: '#e9e6db' } : stroke
}
function bitmap(canvas: HTMLCanvasElement, w: number, h: number) {
  const density = Math.min(2, devicePixelRatio, Math.sqrt(3200000 / Math.max(1, w * h)))
  const width = Math.max(1, Math.round(w * density)),
    height = Math.max(1, Math.round(h * density))
  const resized = width !== canvas.width || height !== canvas.height
  if (resized) {
    canvas.width = width
    canvas.height = height
  }
  const ctx = canvas.getContext('2d')!
  if (!resized) {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, width, height)
  }
  ctx.setTransform(density, 0, 0, density, 0, 0)
  return ctx
}
export function MarginPreview({ pins, dark, erased }: { pins: PagePin[]; dark: boolean; erased: Erased }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = ref.current!
    const box = canvas.parentElement!.getBoundingClientRect()
    const ctx = bitmap(canvas, box.width, box.height)
    for (const { mark, rects, inkRects } of pins) {
      const shape = mark.marginInk
      if (
        !shape ||
        !mark.ink?.length ||
        !(shape.scale > 0 && shape.scale <= 5) ||
        !Number.isFinite(shape.dx + shape.dy)
      )
        continue
      for (const [i, ink] of mark.ink.entries()) {
        if (ink.sheet || erased.get(mark)?.has(i)) continue
        const anchor = inkRects?.[i]
        const bounds = anchor ?? rects
        if (!bounds.length) continue
        const at = anchor && ink.margin ? ink.margin : shape
        const view = pageInk(ink, dark)
        ctx.save()
        if (anchor && ink.margin?.span && ink.marker) {
          // A single highlighter sweep becomes several bands after reflow.
          // Paint only this viewport's fragments, never the next page.
          ctx.fillStyle = view.color
          ctx.globalAlpha = 0.32
          const width = Math.max(2, ink.width * shape.scale * 4)
          for (const b of anchor) {
            const vertical =
              b.height > b.width * 1.35 ||
              (b.height >= b.width * 0.86 &&
                !!canvas.closest('.reader')?.querySelector('.flow[data-vertical]'))
            const w = vertical ? width : b.width
            const h = vertical ? b.height : width
            ctx.fillRect(b.left - box.left + (b.width - w) / 2, b.top - box.top + (b.height - h) / 2, w, h)
          }
        } else {
          ctx.translate(bounds[0].left - box.left + at.dx, bounds[0].top - box.top + at.dy)
          ctx.scale(shape.scale, shape.scale)
          paintFixed(ctx, view)
        }
        ctx.restore()
      }
    }
  }, [pins, dark, erased])
  return <canvas ref={ref} className="read-ink-preview" aria-label={uiText('原页墨迹')} />
}

type Props = {
  book: Book
  root: RefObject<HTMLDivElement | null>
  current: RefObject<Position>
  enabled: boolean
  manual: boolean
  edit: () => void
  pins: PagePin[]
  hideStrokes: (erased: Erased) => void
  label: string
  chapter: number
  dark: boolean
  close: () => void
  stop: () => void
  update: (book: Book) => void
  notify: (msg: string) => void
}
export function MarginWriting(props: Props) {
  const live = useRef(props)
  live.current = props
  const paper = useRef<HTMLCanvasElement>(null)
  const cursor = useRef<HTMLDivElement>(null)
  const [visible, show] = useState(false)
  const [n, count] = useState(0)
  const [canUndo, permitUndo] = useState(false)
  const [canRedo, permitRedo] = useState(false)
  const [color, choose] = useState(() => {
    const saved = Number(localStorage.getItem('latice-margin-ink') ?? -1)
    return Number.isInteger(saved) && palette[saved] ? saved : props.dark ? 5 : 0
  })
  const [weight, resize] = useState(() => {
    const index = Number(localStorage.getItem('latice-margin-width') ?? 1)
    return [0, 1, 2].includes(index) ? index : 1
  })
  const [options, expand] = useState<false | 'brush' | 'scope'>(false)
  const [atTop, flip] = useState(false)
  const [includeSaved, setScope] = useState(true)
  const canErase = props.pins.some((p) => p.mark.marginInk && p.mark.ink?.length)
  const [tool, set] = useState<'pen' | 'marker' | 'rubber'>('pen')
  const showScope = tool === 'rubber' && canErase && (options === 'scope' || (!options && !includeSaved))
  const [saving, busy] = useState(false)
  const actions = useRef({
    engage: () => {},
    done: () => {},
    undo: () => {},
    redo: () => {},
    cancel: () => {},
  })
  const tools = useRef({ tool, color, weight, options, includeSaved })
  tools.current = { tool, color, weight, options, includeSaved }
  const key = 'latice-margin-' + props.book.id
  useLayoutEffect(() => {
    cursor.current!.hidden = true
  }, [tool, props.manual, options])
  useLayoutEffect(() => {
    const layer = paper.current!
    const ring = cursor.current!
    const owner = layer.parentElement!
    const area = live.current.root.current!.parentElement!
    let pending: PendingInk | undefined
    let starts = new WeakMap<Text, number>()
    let draft: MarginDraft | undefined
    let recovery: ReturnType<MarginDraft['restore']>
    let nib: PenLocation | undefined
    let storageWarning = false
    let active:
      | {
          id: number
          pen: boolean
          stroke: Stroke
          erase: boolean
          origin: DOMRect
          undo: Stroke[]
          original: Erased
          targets: ReturnType<typeof savedTargets>
          painted: number
        }
      | undefined
    let prefs: ReturnType<typeof readerPenSettings>
    let dirty = false
    type Snapshot = { lines: Stroke[]; erased: Erased }
    const past: Snapshot[] = []
    const future: Snapshot[] = []
    let erased: Erased = none
    let paintedMask = none
    function refreshMask() {
      if (paintedMask === erased || leaving) return
      live.current.hideStrokes(erased)
      paintedMask = erased
    }
    let timer = 0,
      penTime = -1000,
      frame = 0,
      writing = false,
      leaving = false
    let ctx: CanvasRenderingContext2D | undefined
    function reset() {
      // Explicitly finishing a mark hands the very next tap back to the book.
      penTime = -1000
      nib = undefined
      ring.hidden = true
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      frame = 0
      dirty = false
      ctx = undefined
      layer.width = layer.height = 1
      delete area.dataset.stylus
      pending = undefined
      starts = new WeakMap()
      storageWarning = false
      erased = none
      refreshMask()
      past.length = 0
      future.length = 0
      active = undefined
      if (!leaving) {
        show(false)
        count(0)
        permitUndo(false)
        permitRedo(false)
        expand(false)
        flip(false)
        setScope(true)
        if (tools.current.tool === 'rubber') set('pen')
      }
    }
    function clearDraft(saved = false) {
      try {
        draft?.clear()
      } catch {
        live.current.notify(saved ? uiText('已保存，旧草稿清除失败。') : uiText('无法删除本机草稿。'))
      }
    }
    function draw() {
      frame = 0
      refreshMask()
      if (!ctx) return
      const point = active?.erase && active.stroke.points.at(-1)
      if (point) positionCursor(point[0], point[1])
      // The sheet is persistent between strokes. Only replay finished ink
      // for undo, erasure, and the translucent marker's single alpha pass.
      if (dirty || (active?.stroke.marker && !active.erase)) {
        dirty = false
        ctx.save()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.clearRect(0, 0, layer.width, layer.height)
        ctx.restore()
        for (const line of pending?.lines || []) paintFixed(ctx, pageInk(line, live.current.dark))
        if (active) active.painted = 0
      }
      if (active && !active.erase && active.stroke.points.length > active.painted) {
        paint(ctx, pageInk(active.stroke, live.current.dark), active.painted)
        active.painted = active.stroke.points.length
      }
    }
    function redraw() {
      if (!frame) frame = requestAnimationFrame(draw)
    }
    function change() {
      if (!pending) return
      if (!leaving) {
        count(pending.lines.length + erased.size)
        permitUndo(!!past.length)
        permitRedo(!!future.length)
      }
      try {
        if (draft) draft.write(pending, erased)
        else if (!storageWarning) live.current.notify(uiText('无法暂存，请先保存这条笔记。'))
        storageWarning = !draft
      } catch {
        if (!storageWarning) live.current.notify(uiText('无法暂存，请先保存这条笔记。'))
        storageWarning = true
      }
      clearTimeout(timer)
      if (!live.current.manual) timer = window.setTimeout(() => void finish(), 1450)
    }
    async function commit(record?: Mark) {
      if (writing) return
      const cuts = recovery?.erased ?? erased
      const stamp = recovery?.stamp ?? pending?.stamp ?? Date.now()
      writing = true
      if (!leaving) busy(true)
      try {
        const result = await saveBook(
          live.current.book.id,
          (latest) => {
            const current = applyEraser(latest, cuts, stamp)
            if (!record) return current
            if (
              current.marks?.some(
                (m) =>
                  m.marginInk &&
                  m.modifiedAt === record.modifiedAt &&
                  m.offset === record.offset &&
                  JSON.stringify(m.ink) === JSON.stringify(record.ink),
              )
            )
              return current
            return {
              ...current,
              marks: [{ ...record, id: nextMarkId(current, record.id) }, ...(current.marks || [])],
            }
          },
          cuts.size ? Array.from(cuts.keys()) : undefined,
        )
        clearDraft(true)
        live.current.update(result)
        const resumed = !!recovery
        recovery = undefined
        reset()
        if (!leaving && live.current.manual && !resumed) live.current.close()
      } catch (e) {
        live.current.notify(uiText('手写未保存，') + uiText(errorMessage(e)))
      } finally {
        writing = false
        if (!leaving) busy(false)
      }
    }
    function finish() {
      if (writing || active) return
      clearTimeout(timer)
      if (recovery) return commit(recovery.record)
      if (!pending?.lines.length || !pending.base) {
        if (erased.size) return commit()
        clearDraft()
        reset()
        if (live.current.manual && !leaving) live.current.close()
        return
      }
      return commit(pageRecord(pending.base, pending.lines, pending.stamp))
    }
    function history(forward = false) {
      const from = forward ? future : past
      if (!pending || writing || active || !from.length) return
      const to = forward ? past : future
      to.push({ lines: pending.lines, erased })
      const state = from.pop()!
      pending.lines = state.lines
      erased = state.erased
      dirty = true
      redraw()
      change()
    }
    actions.current = {
      // Selecting a tool is an explicit editing gesture. Keep the palette
      // open, even if this started with a quick pen stroke on the reader.
      engage: () => {
        if (active || writing) return
        penTime = -1000
        nib = undefined
        clearTimeout(timer)
        if (!live.current.manual) live.current.edit()
      },
      done: () => void finish(),
      undo: () => history(),
      redo: () => history(true),
      cancel: () => {
        if (writing || active || recovery) return
        clearDraft()
        reset()
        if (live.current.manual) live.current.close()
      },
    }
    function sample(e: PointerEvent) {
      if (!active || active.id !== e.pointerId || !pending) return
      const { stroke, origin } = active
      const inputs = e.getCoalescedEvents?.()
      for (const event of inputs?.length ? inputs : [e]) {
        if (active.erase && !onInkSurface(event, origin)) {
          stroke.points.length = 0
          ring.hidden = true
          continue
        }
        const x = event.clientX - origin.left,
          y = event.clientY - origin.top
        const last = stroke.points.at(-1)
        if (last && Math.hypot(x - last[0], y - last[1]) < 0.55) continue
        const force =
          prefs.pressure && event.pointerType === 'pen' && event.pressure > 0
            ? stylusForce(
                calibrated(event.pressure, prefs.calibration),
                prefs.sensitivity,
                'pen',
                event.tiltX,
                event.tiltY,
              )
            : (last?.[2] ?? 1)
        const pt: Point = [x, y, last ? last[2] * 0.35 + force * 0.65 : force]
        if (active.erase) {
          // Only the immediately preceding eraser sample is needed.
          stroke.points[0] = pt
          const previous = pending.lines
          pending.lines = erasePending(previous, pt, last)
          if (previous.length !== pending.lines.length) dirty = true
          if (active.targets.length) {
            const from: Point | undefined = last && [last[0] + origin.left, last[1] + origin.top, 1]
            erased = eraseSaved(erased, active.targets, [event.clientX, event.clientY, 1], from)
          }
        } else stroke.points.push(pt)
      }
      redraw()
    }
    function anchor(x: number, y: number) {
      const p = live.current
      const root = p.root.current
      if (!root) return
      if (p.manual) layer.style.pointerEvents = 'none'
      const hit = findInkBase(root, x, y, p.current.current, p.label, starts)
      if (p.manual) layer.style.removeProperty('pointer-events')
      return hit
    }
    function retractTouch() {
      if (!active || !pending) return
      pending.lines = active.undo
      erased = active.original
      active = undefined
      ring.hidden = true
      dirty = true
      redraw()
    }
    function start(e: PointerEvent) {
      const p = live.current
      const target = e.target as Element
      if (!p.enabled || target.closest('button,a,dialog,.read-ink-tools') || !p.root.current) return
      const pen = e.pointerType === 'pen'
      if (e.pointerType === 'touch' && handNearNib(e, nib) && (area.contains(target) || target === layer)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      if (pen) penTime = performance.now()
      if (!pen && !p.manual) {
        if (active || performance.now() - penTime < 360) {
          e.preventDefault()
          e.stopImmediatePropagation()
          return
        }
        if (pending) void finish()
        return
      }
      if (!p.manual && !area.contains(target)) return
      if (p.manual && target !== layer) return
      if (!pen && (e.button !== 0 || !e.isPrimary || performance.now() - penTime < 460)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (pen && active && !active.pen) retractTouch()
      if (writing || active) return
      if (recovery) {
        void finish()
        return
      }
      if (tools.current.options) expand(false)
      p.stop()
      const box = owner.getBoundingClientRect()
      const { tool, color, weight } = tools.current
      if (!pending) prefs = readerPenSettings()
      const erase = tool === 'rubber' || eraserButton(e, prefs.buttonErase)
      // Erasing uses the visible ink, even when the gesture starts in a
      // blank margin. Only a new stroke needs an anchor in the text.
      const x = e.clientX - box.left,
        y = e.clientY - box.top
      // A small stroke next to the preceding one already has a text anchor.
      // Avoid a WebView hit-test and forced layout for each stroke of a word.
      const adjacent = !erase && tool === 'pen' && adjacentPen(pending?.lines.at(-1), x, y)
      const base = erase
        ? undefined
        : adjacent
          ? pending?.base
          : (anchor(e.clientX, e.clientY) ?? pending?.base)
      if (!erase && !base) {
        p.notify(uiText('请从文字附近开始落笔'))
        return
      }
      if (!pending) {
        pending = { lines: [], stamp: nextMarkId(p.book) }
        ctx = bitmap(layer, box.width, box.height)
        show(true)
      }
      pending.base ??= base
      clearTimeout(timer)
      const stroke: Stroke = {
        points: [],
        color: palette[color],
        width: (tool === 'marker' ? [2.6, 3.8, 5.5] : [1.3, 2.1, 3.4])[weight],
        marker: tool === 'marker',
      }
      if (base) stroke.margin = adjacent || attachPen(base, undefined, x, y)
      const targets = erase && tools.current.includeSaved ? savedTargets(p.pins) : []
      active = {
        id: e.pointerId,
        pen,
        origin: box,
        stroke,
        erase,
        undo: pending.lines,
        original: erased,
        targets,
        painted: 0,
      }
      if (pen) area.dataset.stylus = '1'
      ;(p.manual ? layer : area).setPointerCapture(e.pointerId)
      sample(e)
    }
    function positionCursor(x: number, y: number) {
      ring.style.transform = 'translate(' + (x - radius) + 'px,' + (y - radius) + 'px)'
      ring.hidden = false
    }
    function move(e: PointerEvent) {
      if (e.pointerType === 'pen') {
        nib = { x: e.clientX, y: e.clientY, at: e.timeStamp }
        if (!active && tools.current.tool === 'rubber' && e.target === layer && (prefs ??= readerPenSettings()).hover)
          positionCursor(e.offsetX, e.offsetY)
      }
      if (!active || e.pointerId !== active.id) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.pointerType === 'touch' && handNearNib(e, nib)) {
        retractTouch()
        change()
        return
      }
      sample(e)
    }
    function end(e: PointerEvent) {
      if (!active || active.id !== e.pointerId || !pending) return
      if (e.type !== 'pointerup' && (!active.pen || active.erase)) {
        delete area.dataset.stylus
        retractTouch()
        change()
        return
      }
      if (e.type === 'pointerup') sample(e)
      const axis = markerAxis(active.stroke)
      const root = live.current.root.current
      if (axis && !active.erase && root && (axis === 'y') === !!root.dataset.vertical) {
        const to = anchor(e.clientX, e.clientY)
        const article = root.querySelector('article')
        if (to && article) markSpan(active.stroke, to, article)
      }
      if (e.pointerType === 'pen') penTime = performance.now()
      // The last segment may still be queued when a stroke finishes between two frames.
      if (frame) {
        cancelAnimationFrame(frame)
        draw()
      }
      e.stopImmediatePropagation()
      if (!active.erase || pending.lines.length !== active.undo.length || erased !== active.original) {
        future.length = 0
        past.push({ lines: active.undo, erased: active.original })
        if (past.length > 60) past.shift()
      }
      if (!active.erase && active.stroke.points.length) pending.lines = [...pending.lines, active.stroke]
      active = undefined
      ring.hidden = true
      delete area.dataset.stylus
      change()
    }
    function suppress(e: TouchEvent | MouseEvent) {
      if (!area.contains(e.target as Element)) return
      if (active || performance.now() - penTime < 350) {
        if (e.cancelable) e.preventDefault()
        e.stopImmediatePropagation()
      }
    }
    function back(e: KeyboardEvent) {
      if (!live.current.manual && !pending) return
      if (e.key === 'Escape' && tools.current.options) {
        e.preventDefault()
        e.stopImmediatePropagation()
        expand(false)
        return
      }
      if (e.isComposing) return
      if (
        e.key === 'Escape' ||
        ((e.key === 'Enter' || e.key.toLowerCase() === 's') && (e.ctrlKey || e.metaKey))
      ) {
        e.preventDefault()
        e.stopImmediatePropagation()
        void finish()
      } else if ((e.metaKey || e.ctrlKey) && ['z', 'y'].includes(e.key.toLowerCase())) {
        e.preventDefault()
        e.stopImmediatePropagation()
        history(e.shiftKey || e.key.toLowerCase() === 'y')
      }
    }
    const flush = () => {
      ring.hidden = true
      delete area.dataset.stylus
      if (active && pending) {
        if (active.erase || !active.pen) retractTouch()
        else {
          if (active.stroke.points.length) pending.lines = [...pending.lines, active.stroke]
          active = undefined
        }
        change()
      }
      if (pending) void finish()
    }
    const hidden = () => {
      if (document.hidden) flush()
    }
    // A quick pen edit may have changed saved ink without adding a stroke.
    // Retry a failed recovery before letting a later edit replace this draft.
    try {
      draft = new MarginDraft(localStorage, key)
      recovery = draft.restore(live.current.book)
      if (recovery) {
        if (recovery.changed) live.current.notify(uiText('笔迹已更新，请在原页重新擦除'))
        if (recovery.record || recovery.erased.size) void finish()
        else {
          clearDraft()
          recovery = undefined
        }
      }
    } catch {
      draft = undefined
      live.current.notify(uiText('无法读取本机草稿。'))
    }
    const preflight = (e: PointerEvent) => {
      if (e.pointerType === 'pen' && live.current.enabled && area.contains(e.target as Element))
        area.dataset.stylus = '1'
    }
    const leave = (e: PointerEvent) => {
      if (e.pointerType === 'pen' && !active) {
        delete area.dataset.stylus
        ring.hidden = true
      }
    }
    owner.addEventListener('pointerover', preflight, true)
    area.addEventListener('pointerleave', leave)
    layer.addEventListener('pointerleave', leave)
    owner.addEventListener('pointerdown', start, true)
    owner.addEventListener('pointermove', move, true)
    owner.addEventListener('pointerup', end, true)
    owner.addEventListener('pointercancel', end, true)
    owner.addEventListener('lostpointercapture', end, true)
    for (const event of ['touchstart', 'touchend', 'click'] as const)
      owner.addEventListener(event, suppress, { passive: false, capture: true })
    window.addEventListener('keydown', back, true)
    area.addEventListener('latice-will-turn', flush)
    window.addEventListener('pagehide', flush)
    window.addEventListener('resize', flush)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      leaving = true
      owner.removeEventListener('pointerover', preflight, true)
      area.removeEventListener('pointerleave', leave)
      layer.removeEventListener('pointerleave', leave)
      owner.removeEventListener('pointerdown', start, true)
      owner.removeEventListener('pointermove', move, true)
      owner.removeEventListener('pointerup', end, true)
      owner.removeEventListener('pointercancel', end, true)
      owner.removeEventListener('lostpointercapture', end, true)
      for (const event of ['touchstart', 'touchend', 'click'] as const)
        owner.removeEventListener(event, suppress, true)
      window.removeEventListener('keydown', back, true)
      area.removeEventListener('latice-will-turn', flush)
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('resize', flush)
      document.removeEventListener('visibilitychange', hidden)
      flush()
      clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [key])
  return (
    <>
      <canvas
        ref={paper}
        width={1}
        height={1}
        data-manual={props.manual}
        className="read-ink-sheet"
        aria-label={uiText('书页直写')}
      />
      <div
        ref={cursor}
        className="read-ink-cursor"
        aria-hidden="true"
        hidden
        style={{ width: radius * 2, height: radius * 2 }}
      />
      {(visible || props.manual) && (
        <div
          role="toolbar"
          aria-label={uiText('原页手写')}
          className="read-ink-tools"
          data-top={atTop}
          aria-busy={saving}
          onPointerDownCapture={() => actions.current.engage()}
        >
          {showScope && (
            <div className="ink-options ink-erase-range" role="group" aria-label={uiText('橡皮擦范围')}>
              <button aria-pressed={!includeSaved} onClick={() => setScope(false)}>
                {uiText('仅本次')}
              </button>
              <button
                aria-pressed={includeSaved}
                onClick={() => {
                  setScope(true)
                  expand(false)
                }}
              >
                {uiText('含已保存')}
              </button>
            </div>
          )}
          {options === 'brush' && (
            <div className="ink-options" role="group" aria-label={uiText('笔触设置')}>
              <div>
                {palette.map((hex, i) => (
                  <button
                    key={hex}
                    aria-label={uiText(['蓝墨', '朱红', '松绿', '葡萄紫', '石墨', '米黄'][i])}
                    aria-pressed={i === color}
                    onClick={() => {
                      choose(i)
                      if (tool === 'rubber') set('pen')
                      try {
                        localStorage.setItem('latice-margin-ink', String(i))
                      } catch {}
                    }}
                  >
                    <i style={{ background: hex }} />
                  </button>
                ))}
              </div>
              <div>
                {['细', '标准', '粗'].map((name, i) => (
                  <button
                    key={name}
                    aria-label={uiText(name + '笔触')}
                    aria-pressed={i === weight}
                    onClick={() => {
                      resize(i)
                      try {
                        localStorage.setItem('latice-margin-width', String(i))
                      } catch {}
                    }}
                  >
                    <span style={{ height: [1.5, 3, 5][i] }} />
                  </button>
                ))}
                <button
                  onClick={() => {
                    flip(!atTop)
                    expand(false)
                  }}
                >
                  {atTop ? uiText('移到底部') : uiText('移到顶部')}
                </button>
              </div>
            </div>
          )}
          <button
            aria-label={uiText('撤销本次笔画')}
            disabled={!canUndo || saving}
            onClick={() => actions.current.undo()}
          >
            <Undo2 />
          </button>
          <button
            aria-label={uiText('重做本次笔画')}
            disabled={!canRedo || saving}
            onClick={() => actions.current.redo()}
          >
            <Redo2 />
          </button>
          <button
            aria-label={uiText('切换墨色')}
            aria-expanded={options === 'brush'}
            onClick={() => expand(options === 'brush' ? false : 'brush')}
          >
            <i style={{ background: palette[color] }} />
          </button>
          <button
            aria-label={uiText('钢笔')}
            aria-pressed={tool === 'pen'}
            aria-expanded={tool === 'pen' && options === 'brush'}
            onClick={() => {
              expand(tool === 'pen' && options !== 'brush' ? 'brush' : false)
              set('pen')
            }}
          >
            <PenLine />
          </button>
          <button
            aria-label={uiText('荧光笔')}
            aria-pressed={tool === 'marker'}
            aria-expanded={tool === 'marker' && options === 'brush'}
            onClick={() => {
              expand(tool === 'marker' && options !== 'brush' ? 'brush' : false)
              set('marker')
            }}
          >
            <Highlighter />
          </button>
          <button
            aria-label={uiText('橡皮')}
            title={uiText('橡皮')}
            aria-pressed={tool === 'rubber'}
            aria-expanded={canErase ? showScope : undefined}
            onClick={() => {
              actions.current.engage()
              expand(tool === 'rubber' && canErase && !showScope ? 'scope' : false)
              set('rubber')
            }}
          >
            <Eraser />
          </button>
          {!n && props.manual ? (
            <button aria-label={uiText('退出原页手写')} onClick={() => actions.current.cancel()}>
              <X />
            </button>
          ) : (
            <button
              data-ui-label="保存原页手写"
              aria-label={uiText('保存原页手写')}
              disabled={saving}
              onClick={() => actions.current.done()}
            >
              <Check />
            </button>
          )}
        </div>
      )}
    </>
  )
}
