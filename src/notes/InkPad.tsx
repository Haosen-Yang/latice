import { uiText } from '../i18n'
import { PenTip } from './PenTip'
import { JournalPicture } from './JournalPicture'
import { android } from '../android'
import { MobileInk } from '../Deferred'
import { sheetAt, sheetCount } from './ink-edit'
import { eraserButton, readerPenSettings } from './ink-dynamics'
import { nativeHandwriting } from '../harmony/platform'
import { command, editing } from '../keyboard'
import { InkPreview } from '../harmony/InkPreview'
import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as PenEvent } from 'react'
import { Check, Download, Redo2, Undo2 } from 'lucide-react'
import {
  type InkSheet,
  sheetHeight,
  render,
  paint,
  picture,
  touches,
  width,
  height,
  type Point,
  type Stroke,
} from './ink'
import './notes.css'
import './pen-tools.css'

export function Thumbnail({ ink, sheets }: { ink: Stroke[]; sheets?: InkSheet[] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [index, browse] = useState(0)
  const count = sheetCount(ink, sheets)
  const page = Math.min(count - 1, index)
  const sheet = sheets?.[page]
  const h = sheetHeight(sheetAt(ink, page), sheet)
  useLayoutEffect(() => render(ref.current!, sheetAt(ink, page), true, h, sheet), [ink, page, h, sheet])
  const image = <canvas aria-label={uiText('手写预览')} className="ink-thumb" width={600} height={h * 0.6} ref={ref} />
  if (android)
    return (
      <JournalPicture sheets={sheets} ink={ink} image={image} page={page} count={count} browse={browse} />
    )
  return count === 1 ? (
    image
  ) : (
    <div className="mi-preview">
      {image}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          browse((page + 1) % count)
        }}
      >
        {uiText('第')} {page + 1} / {count} {uiText('页 · 轻点切换')}
      </button>
    </div>
  )
}
type Draw = { id: number; pointerType: string; stroke: Stroke; erasing: boolean; snapshot: Stroke[]; last?: Point }
const colors = [
  ['墨黑', '#252831'],
  ['蓝色', '#305dd1'],
  ['红色', '#be3d41'],
  ['松绿', '#147965'],
  ['琥珀', '#edac25'],
]
const tools = [
  ['pen', '钢笔'],
  ['marker', '荧光笔'],
  ['erase', '整笔橡皮'],
] as const
type Tool = (typeof tools)[number][0]

export function InkPad(props: {
  ink: Stroke[]
  sheets?: InkSheet[]
  expand?: boolean
  initialPage?: number
  save?: () => void
  reference?: string
  change: (data: Stroke[], sheets?: InkSheet[]) => void
}) {
  if (android) return <MobileInk {...props} />
  return nativeHandwriting ? <InkPreview {...props} /> : <BrowserInk {...props} />
}
function BrowserInk({ ink, change }: { ink: Stroke[]; change: (data: Stroke[]) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const pending = useRef<Draw | undefined>(undefined)
  const lastPenUp = useRef(-Infinity)
  const undo = useRef<Stroke[][]>([])
  const redo = useRef<Stroke[][]>([])
  const [mode, tool] = useState<Tool>('pen')
  const [brushes, setBrushes] = useState({
    pen: { color: colors[0][1], size: 4 },
    marker: { color: colors[4][1], size: 4 },
  })
  const brush = mode === 'marker' ? 'marker' : 'pen'
  const { color, size } = brushes[brush]
  const [penOnly, restrict] = useState(() => localStorage.getItem('moyu-pen-only') === '1')
  const [penSettings] = useState(readerPenSettings)
  useLayoutEffect(() => {
    render(ref.current!, ink)
  }, [ink])
  function step(back: boolean) {
    const [src, target] = back ? [undo.current, redo.current] : [redo.current, undo.current]
    if (!src.length || pending.current) return
    target.push(ink)
    change(src.pop()!)
  }
  function move(e: PenEvent<HTMLCanvasElement>) {
    const draw = pending.current
    if (!draw || draw.id !== e.pointerId) return
    const canvas = ref.current!
    const box = canvas.getBoundingClientRect()
    const samples = e.nativeEvent.getCoalescedEvents?.()
    const { stroke } = draw
    const old = stroke.points.length
    for (const sample of samples?.length ? samples : [e.nativeEvent]) {
      const x = Math.round((((sample.clientX - box.left) * width) / box.width) * 10) / 10
      const y = Math.round((((sample.clientY - box.top) * height) / box.height) * 10) / 10
      const pressure =
        sample.pointerType === 'pen' && sample.pressure > 0
          ? Math.round((0.4 + 1.2 * sample.pressure) * 100) / 100
          : 1
      const p: Point = [x, y, pressure]
      if (draw.erasing) {
        const radius = ((sample.pointerType === 'touch' ? 12 : 8) * width) / box.width
        draw.snapshot = draw.snapshot.filter((s) => s.locked || s.text || !touches(s, p, draw.last, radius))
        draw.last = p
      } else {
        const prev = stroke.points.at(-1)
        if (!prev || Math.abs(prev[0] - x) + Math.abs(prev[1] - y) > 0.5) stroke.points.push(p)
      }
    }
    if (draw.erasing) render(canvas, draw.snapshot)
    else if (stroke.marker) render(canvas, [...ink, stroke])
    else paint(canvas.getContext('2d')!, stroke, old)
  }
  function finish(e: PenEvent<HTMLCanvasElement>) {
    const current = pending.current
    if (!current || current.id !== e.pointerId) return
    if (e.type === 'pointerup' && (current.erasing || e.pointerType !== 'touch')) move(e)
    pending.current = undefined
    if (current.pointerType === 'pen') lastPenUp.current = e.timeStamp
    if ((current.erasing || current.pointerType === 'touch') && e.type !== 'pointerup') {
      render(e.currentTarget, ink)
      return
    }
    if (current.erasing && ink.length === current.snapshot.length) return
    undo.current = [...undo.current.slice(-39), ink]
    redo.current = []
    change(current.erasing ? current.snapshot : [...ink, current.stroke])
  }
  return (
    <div
      className="ink-panel browser-ink"
      onKeyDown={(e) => {
        if (editing(e.target)) return
        const undoStroke = command(e.nativeEvent, 'z')
        if (!undoStroke && !command(e.nativeEvent, 'z', true) && !(e.ctrlKey && command(e.nativeEvent, 'y')))
          return
        e.preventDefault()
        step(undoStroke)
      }}
    >
      <div className="pen-tools" role="group" aria-label={uiText('手写工具')}>
        <div className="pen-kinds" role="group" aria-label={uiText('笔刷和橡皮')}>
          {tools.map(([v, name]) => (
            <button
              type="button"
              key={v}
              title={name}
              aria-label={name}
              aria-pressed={mode === v}
              onClick={() => {
                if (v === 'erase') lastPenUp.current = -Infinity
                tool(v)
              }}
            >
              <PenTip kind={v} color={v === 'erase' ? '#ff9f97' : brushes[v].color} />
            </button>
          ))}
        </div>
        <div className="pen-colors" role="group" aria-label={uiText('笔色')}>
          {colors.map(([name, value]) => (
            <button
              type="button"
              key={value}
              title={uiText('笔色 · ') + name}
              aria-label={uiText('笔色 · ') + name}
              style={{ color: value }}
              aria-pressed={mode !== 'erase' && color === value}
              onClick={() => {
                setBrushes({ ...brushes, [brush]: { color: value, size } })
                if (mode === 'erase') tool('pen')
              }}
            >
              <span>{mode !== 'erase' && color === value && <Check size={14} />}</span>
            </button>
          ))}
        </div>
        <label className="pen-width" title={mode === 'erase' ? uiText('整笔橡皮') : uiText('笔画粗细 · ') + size}>
          <span aria-hidden="true">{mode === 'erase' ? uiText('整笔擦除') : uiText('粗细')}</span>
          <input
            type="range"
            min="1"
            max="12"
            value={size}
            style={{ '--brush-fill': ((size - 1) * 100) / 11 + '%' } as CSSProperties}
            aria-label={uiText('笔画粗细')}
            disabled={mode === 'erase'}
            onChange={(e) => setBrushes({ ...brushes, [brush]: { color, size: +e.target.value } })}
          />
          <span className="pen-weight" aria-hidden="true">
            {size}
          </span>
        </label>
        <div className="pen-history">
          <button
            type="button"
            title={uiText('撤销笔画')}
            aria-keyshortcuts="Control+z Meta+z"
            disabled={!undo.current.length}
            onClick={() => step(true)}
          >
            <Undo2 size={20} />
          </button>
          <button
            type="button"
            title={uiText('重做笔画')}
            aria-keyshortcuts="Control+y Control+Shift+z Meta+Shift+z"
            disabled={!redo.current.length}
            onClick={() => step(false)}
          >
            <Redo2 size={20} />
          </button>
        </div>
      </div>
      <canvas
        ref={ref}
        className="ink-canvas"
        aria-label={uiText('手写板')}
        tabIndex={0}
        width={2000}
        height={1200}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return
          // Reject a resting palm between strokes. A pen can also take over
          // from an uncommitted touch without leaving a dot or erasing ink.
          if (e.pointerType === 'touch' && (penOnly || !e.isPrimary || e.timeStamp - lastPenUp.current < 450))
            return
          if (pending.current) {
            if (e.pointerType !== 'pen' || pending.current.pointerType !== 'touch') return
            pending.current = undefined
            render(e.currentTarget, ink)
          }
          e.preventDefault()
          e.currentTarget.focus({ preventScroll: true })
          e.currentTarget.setPointerCapture(e.pointerId)
          pending.current = {
            id: e.pointerId,
            pointerType: e.pointerType,
            erasing: mode === 'erase' || eraserButton(e, penSettings.buttonErase),
            snapshot: ink,
            stroke: { color, width: size, marker: mode === 'marker', points: [] },
          }
          move(e)
        }}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
      />
      <div className="ink-meta">
        <label className="inline" title={uiText('如果手写笔被浏览器识别为触摸，请关闭')}>
          <input
            type="checkbox"
            checked={penOnly}
            onChange={(e) => {
              restrict(e.target.checked)
              localStorage.setItem('moyu-pen-only', e.target.checked ? '1' : '0')
            }}
          />
          {uiText('忽略手指触摸')}
        </label>
        <button
          type="button"
          className="inline"
          disabled={!ink.length}
          onClick={() => {
            const a = document.createElement('a')
            a.href = picture(ink)
            a.download = 'latice-手写-' + Date.now() + '.png'
            a.click()
          }}
        >
          <Download size={17} />
          {uiText('导出图片')}
        </button>
      </div>
    </div>
  )
}
