import { uiText } from '../i18n'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as Pointer } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  Ellipsis,
  Eraser,
  FileDown,
  Hand,
  Highlighter,
  ImageDown,
  PenLine,
  Redo2,
  Undo2,
} from 'lucide-react'
import { command, composing, editing } from '../keyboard'
import { errorMessage, saveBook, type Book } from '../library'
import { Drawer } from '../Panels'
import { harmony } from '../harmony/platform'
import { paint, touches, width, height, type Stroke, type Point } from '../notes/ink'
import { eraserButton, onInkSurface, readerPenSettings } from '../notes/ink-dynamics'
import type { PdfBook } from './index'
import { projected, paintPage, pageInk, withPageInk } from './ink'
import { exportDocument, exportImage } from './export'
import './ink.css'

const colors = [
  ['黑', '#202226'],
  ['蓝', '#285ed1'],
  ['红', '#ce363e'],
  ['绿', '#198350'],
  ['黄', '#ffb100'],
  ['紫', '#8c52bc'],
]
const tools = [
  ['pen', '钢笔', PenLine],
  ['marker', '荧光笔', Highlighter],
  ['eraser', '橡皮', Eraser],
  ['hand', '移动页面', Hand],
] as const
type Tool = (typeof tools)[number][0]
type Pending = {
  id: number
  stroke: Stroke
  kept: Stroke[]
  erase?: Map<Stroke, Stroke>
  last?: Point
}
interface Props {
  sheet: PdfBook
  page: number
  record: Book
  update: (book: Book) => void
  notify: (message: string) => void
  active: boolean
  toggle: () => void
  dims: { width: number; height: number } | undefined
}

function matches(a: Stroke[], b: Stroke[]) {
  return (
    a.length === b.length && (a.every((line, i) => line === b[i]) || JSON.stringify(a) === JSON.stringify(b))
  )
}

function usePalette() {
  const [tool, choose] = useState<Tool>('pen')
  const [brushes, customize] = useState({
    pen: { color: colors[1][1], width: 3 },
    marker: { color: colors[4][1], width: 6 },
  })

  const [finger, allow] = useState(() => localStorage.getItem('moyu-pen-only') !== '1')
  return { tool, choose, brushes, customize, finger, allow }
}

// Keep the selected tool and its settings when changing pages. Only the strokes
// and undo history belong to an individual page.
export function PageInk(props: Props) {
  const palette = usePalette()
  return <PageLayer key={props.page} {...props} {...palette} />
}

function PageLayer({
  sheet,
  page,
  record,
  update,
  notify,
  active,
  toggle,
  dims,
  tool,
  choose,
  brushes,
  customize,
  finger,
  allow,
}: Props & ReturnType<typeof usePalette>) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [host, attach] = useState<Element | null>(null)
  const brush = tool === 'marker' ? 'marker' : 'pen'
  const [options, show] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pending, saving] = useState(0)
  const [ink, setInk] = useState(() => pageInk(record, page))
  const current = useRef<Pending | null>(null)
  const undo = useRef<Stroke[][]>([])
  const redo = useRef<Stroke[][]>([])
  const palm = useRef(-Infinity)
  const [penSettings] = useState(readerPenSettings)
  const scroll = useRef<{ id: number; x: number; y: number; left: number; top: number } | undefined>(
    undefined,
  )
  const mounted = useRef(true)
  const drawing = active && !!dims
  const visible = drawing || !!ink.length
  useLayoutEffect(() => {
    mounted.current = true
    attach(canvas.current?.closest('.reader') || null)
    return () => {
      mounted.current = false
    }
  }, [])
  useLayoutEffect(() => {
    if (!pending) {
      const latest = pageInk(record, page)
      if (!matches(latest, ink)) {
        undo.current = []
        redo.current = []
        setInk(latest)
      }
    }
  }, [record, pending])
  useLayoutEffect(() => {
    if (dims && visible) {
      current.current = null
      paintPage(canvas.current!, ink)
    }
  }, [ink, dims, active])
  function commit(next: Stroke[]) {
    setInk(next)
    saving((n) => n + 1)
    void saveBook(record.id, (b) => withPageInk(b, page, sheet.count, ink, next))
      .then(update)
      .catch((e) => notify(uiText('批注未保存。') + errorMessage(e)))
      .finally(() => {
        if (mounted.current) saving((n) => n - 1)
      })
  }
  function step(back: boolean) {
    const from = back ? undo.current : redo.current
    const to = back ? redo.current : undo.current
    if (!from.length || current.current) return
    to.push(ink)
    commit(from.pop()!)
  }
  useEffect(() => {
    if (!active) return
    function key(e: KeyboardEvent) {
      if (options) {
        if (e.key === 'Escape' && !composing(e)) {
          e.preventDefault()
          show(false)
        }
        e.stopPropagation()
        return
      }
      if (
        composing(e) ||
        editing(e.target) ||
        e.defaultPrevented ||
        document.querySelector('dialog[open]') ||
        (e.target instanceof Element && e.target.closest('.study-side,.study-grip'))
      )
        return
      if (e.key === 'Escape') toggle()
      else if (command(e, 'z')) step(true)
      else if (command(e, 'z', true) || command(e, 'y')) step(false)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  const editTool = (mode: Tool) => {
    palm.current = -Infinity
    if (mode === tool && (mode === 'pen' || mode === 'marker')) show(true)
    else choose(mode)
  }

  function move(event: Pointer<HTMLCanvasElement>) {
    const pan = scroll.current
    if (pan?.id === event.pointerId) {
      const area = event.currentTarget.closest('.read-area')
      if (area) {
        area.scrollTop = pan.top + pan.y - event.clientY
        area.scrollLeft = pan.left + pan.x - event.clientX
      }
      return
    }
    const draft = current.current
    if (!draft || event.pointerId !== draft.id) return
    const surface = event.currentTarget
    const rect = surface.getBoundingClientRect()
    const aspect = surface.height / surface.width
    const samples = event.nativeEvent.getCoalescedEvents?.()
    const points = draft.stroke.points
    const start = points.length
    const kept = draft.kept.length
    // Store coordinates in page units, but keep the hit area stable on a
    // narrow screen, at fit-to-width and after zooming in.
    const radius = ((event.pointerType === 'touch' ? 12 : 8) * width) / rect.width
    for (const sample of samples?.length ? samples : [event.nativeEvent]) {
      if (draft.erase && !onInkSurface(sample, rect)) {
        draft.last = undefined
        continue
      }
      const x =
        Math.round(Math.max(0, Math.min(1, (sample.clientX - rect.left) / rect.width)) * width * 10) / 10
      const y =
        Math.round(Math.max(0, Math.min(1, (sample.clientY - rect.top) / rect.height)) * height * 10) / 10
      const pressure = sample.pointerType === 'pen' && sample.pressure > 0 ? 0.4 + 1.2 * sample.pressure : 1
      const p: Point = [x, y, Math.round(pressure * 100) / 100]
      if (draft.erase) {
        const pos: Point = [x, (y * width * aspect) / height, 1]
        const projectedInk = draft.erase
        draft.kept = draft.kept.filter((line) =>
          line.locked || line.text || !touches(projectedInk.get(line)!, pos, draft.last, radius),
        )
        draft.last = pos
      } else {
        const prev = points.at(-1)
        if (!prev || Math.abs(prev[0] - x) + Math.abs(prev[1] - y) > 0.36) points.push(p)
      }
    }
    if (draft.erase) {
      if (kept !== draft.kept.length) paintPage(surface, draft.kept)
    } else if (draft.stroke.marker) paintPage(surface, [...ink, draft.stroke])
    else if (points.length > start) {
      const segment = { ...draft.stroke, points: points.slice(Math.max(0, start - 1)) }
      paint(surface.getContext('2d')!, projected(segment, aspect), start ? 1 : 0)
    }
  }
  function start(e: Pointer<HTMLCanvasElement>) {
    e.stopPropagation()
    if (!drawing || current.current) return
    const hardwareErase = eraserButton(e, penSettings.buttonErase)
    if (e.button !== 0 && !hardwareErase) return
    if (e.pointerType === 'pen') scroll.current = undefined
    if (e.pointerType === 'touch' && (!e.isPrimary || e.timeStamp - palm.current < 400)) return
    e.preventDefault()
    if (e.nativeEvent.isTrusted) e.currentTarget.setPointerCapture(e.pointerId)
    if ((tool === 'hand' && !hardwareErase) || (!finger && e.pointerType === 'touch')) {
      const area = e.currentTarget.closest('.read-area')
      if (area)
        scroll.current = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          left: area.scrollLeft,
          top: area.scrollTop,
        }
      return
    }
    const aspect = e.currentTarget.height / e.currentTarget.width
    current.current = {
      id: e.pointerId,
      kept: ink,
      // Project only once per eraser pass, leaving the originals intact for undo.
      erase: tool === 'eraser' || hardwareErase
        ? new Map(ink.map((line) => [line, projected(line, aspect)]))
        : undefined,
      stroke: { ...brushes[brush], marker: tool === 'marker', points: [] },
    }
    move(e)
  }
  function finish(e: Pointer<HTMLCanvasElement>) {
    if (e.pointerId === scroll.current?.id) scroll.current = undefined
    const draft = current.current
    if (!draft || draft.id !== e.pointerId) return
    if (e.type === 'pointerup' && (draft.erase || e.pointerType !== 'touch')) move(e)
    current.current = null
    if (e.pointerType === 'pen') palm.current = e.timeStamp
    if (e.type !== 'pointerup' && (draft.erase || e.pointerType === 'touch')) {
      paintPage(e.currentTarget, ink)
      return
    }
    if (draft.erase && draft.kept.length === ink.length) return
    undo.current = [...undo.current.slice(-39), ink]
    redo.current = []
    commit(draft.erase ? draft.kept : [...ink, draft.stroke])
  }
  async function save(pdf: boolean) {
    if (pending || busy) return
    setBusy(true)
    try {
      if (pdf) await exportDocument(sheet, record)
      else await exportImage(sheet, record.title, page, ink)
      show(false)
    } catch (e) {
      show(false)
      notify(uiText('导出失败。') + errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <canvas
        ref={canvas}
        className="page-ink"
        aria-label={uiText('第 ') + (page + 1) + uiText(' 页的原页批注')}
        width={visible && dims ? dims.width : 1}
        height={visible && dims ? dims.height : 1}
        data-writing={drawing}
        data-tool={tool}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
      />
      {active &&
        host &&
        createPortal(
          <div
            className="page-ink-bar"
            role="toolbar"
            aria-label={uiText('PDF 批注工具')}
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {tools.map(([id, title, Icon]) => (
              <button
                type="button"
                key={id}
                aria-pressed={tool === id}
                aria-label={uiText(title)}
                title={uiText(title)}
                onClick={() => editTool(id)}
              >
                <Icon />
                {(id === 'pen' || id === 'marker') && <i style={{ background: brushes[id].color }} />}
              </button>
            ))}
            <button
              aria-label={uiText('撤销笔迹')}
              title={uiText('撤销笔迹')}
              disabled={!undo.current.length}
              onClick={() => step(true)}
            >
              <Undo2 />
            </button>
            <button
              aria-label={uiText('重做笔迹')}
              title={uiText('重做笔迹')}
              disabled={!redo.current.length}
              onClick={() => step(false)}
            >
              <Redo2 />
            </button>
            <button title={uiText('笔色与导出')} aria-label={uiText('笔色与导出')} onClick={() => show(true)}>
              <Ellipsis />
            </button>
            <span className="page-ink-status" role="status">
              {pending ? uiText('保存中…') : ink.length ? uiText('已自动保存') : uiText('在原页书写')}
            </span>
            <button className="page-ink-done" title={uiText('完成批注')} aria-label={uiText('完成批注')} onClick={toggle}>
              <Check />
            </button>
          </div>,
          host,
        )}
      {options && active && (
        <Drawer title={uiText('PDF 批注')} close={() => show(false)} short done>
          <div
            className="page-ink-options"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
          >
            <div className="choices">
              {(['pen', 'marker'] as const).map((k) => (
                <button className={brush === k ? 'chosen' : ''} key={k} onClick={() => choose(k)}>
                  {k === 'pen' ? uiText('钢笔') : uiText('荧光笔')}
                </button>
              ))}
            </div>
            <div className="page-ink-colors">
              {colors.map(([name, color]) => (
                <button
                  key={color}
                  title={name + uiText('色')}
                  aria-label={name + uiText('色')}
                  aria-pressed={brushes[brush].color === color}
                  style={{ color }}
                  onClick={() => {
                    customize({ ...brushes, [brush]: { ...brushes[brush], color } })
                    choose(brush)
                  }}
                >
                  <i />
                </button>
              ))}
            </div>
            <label className="row">
              {uiText('粗细')}
              <input
                type="range"
                min="1"
                max="12"
                value={brushes[brush].width}
                onChange={(e) => {
                  customize({ ...brushes, [brush]: { ...brushes[brush], width: +e.target.value } })
                  choose(brush)
                }}
              />
              <span>{brushes[brush].width}</span>
            </label>
            <label className="row">
              {uiText('允许手指书写')}
              <input
                type="checkbox"
                checked={finger}
                onChange={(e) => {
                  allow(e.target.checked)
                  localStorage.setItem('moyu-pen-only', e.target.checked ? '0' : '1')
                }}
              />
            </label>
            <p className="hint">
              {uiText('批注自动存入笔记，原文件保留。')}
              {finger ? uiText('选手掌可移动页面。') : uiText('可用手指拖动页面，使用触控笔书写。')}
            </p>
            <button
              className="secondary full"
              disabled={!dims || !!pending || busy}
              onClick={() => save(false)}
            >
              <ImageDown size={18} />
              {uiText('导出当前页 PNG')}
            </button>
            {!harmony && (
              <button
                className="primary full"
                disabled={!!pending || busy || !record.marks?.some((m) => m.pdfInk && m.ink?.length)}
                onClick={() => save(true)}
              >
                <FileDown size={18} />
                {uiText('导出带批注的 PDF')}
              </button>
            )}
            {busy && <p role="status">{uiText('正在生成副本…')}</p>}
          </div>
        </Drawer>
      )}
    </>
  )
}
