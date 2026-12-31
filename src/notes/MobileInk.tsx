import { uiText } from '../i18n'
import { controlTaps } from '../control-taps'
import { Drawer } from '../Drawer'
import { InkIndex, EraserPass } from './ink-index'
import { listenForInkInterruption } from './ink-interruption'
import { PenTip } from './PenTip'
import {
  useState,
  useMemo,
  useRef,
  useEffectEvent,
  useLayoutEffect,
  type PointerEvent as PenEvent,
  type ReactNode,
} from 'react'
import { rollPosition, nearby } from './roll'
import { RollTile } from './RollTile'
import { createPortal, flushSync } from 'react-dom'
import {
  Eraser,
  Shapes,
  Lasso,
  Undo2,
  Redo2,
  RotateCcw,
  RotateCw,
  X,
  Maximize2,
  Trash2,
  Copy,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Minus,
  MoveUpRight,
  Square,
  Circle,
  Slash,
  Download,
  Check,
  Hand,
  Ellipsis,
  Grid2x2,
  Expand,
  BookOpen,
  Type,
  BringToFront,
  SendToBack,
  Layers,
  Ruler,
  ArrowRightLeft,
  ScanText as ScanIcon,
  PenLine,
} from 'lucide-react'
import { saveFile } from '../harmony/platform'
import { command } from '../keyboard'
import { PaperPicker, PaperLayer } from './PaperPicker'
import { portraitHeight, type PaperGuide } from './paper'
import { visible, viewport, overview, toPaper, frameTransform, type Frame } from './board-view'
import { BoardPaper, PhotoHandle, photoStyle } from './BoardPaper'
import {
  stylusForce,
  eraserButton,
  onInkSurface,
  inkSample,
  isPalm,
  handNearNib,
  calibrated,
  finishNib,
  type PressureRange,
  type PenLocation,
} from './ink-dynamics'
import {
  width,
  sheetHeight,
  maxSheets,
  paint,
  render,
  paintFixed,
  prepareSheet,
  refreshStroke,
  repaintArea,
  type Stroke,
  type Point,
} from './ink'
import { mergePick, type AlignMode } from './ink-edit'
import { Group, Ungroup, MapPinned } from 'lucide-react'
import { InkNavigator } from './InkNavigator'
import { InkSearch } from './InkSearch'
import { selectGroups, groupKey, independentCopies, alignObjects, cameraFor } from './ink-objects'
import { cropToWindow } from './ink-crop'
import { InkExport } from './InkExport'
import { InkCalibration } from './InkCalibration'
import './journal-detail.css'
import { heldShape } from './ink-shapes'
import { InkText } from './InkText'
import { InkLayers } from './InkLayers'
import { baseLayer, layerOf, addToLayer } from './ink-layers'
import { LockKeyhole } from 'lucide-react'
import {
  bounds,
  lasso,
  sheetAt,
  limit,
  shapePoints,
  transform,
  rotateInk,
  type Tool,
  type Shape,
} from './ink-edit'
import { PageGallery } from './PageGallery'
import { arrange, initialSheets, type PageState } from './leaf-order'
import type { InkSheet } from './ink'
import './mobile-ink.css'
import { InkDock } from './InkDock'
import { InkRuler } from './InkRuler'
import { transferSelection, alongGuide, meetsGuide, type Guide } from './ink-transfer'
import { ScanText } from './ScanText'
import './ink-workspace.css'

type Props = {
  ink: Stroke[]
  sheets?: InkSheet[]
  change: (ink: Stroke[], sheets?: InkSheet[]) => void
  reference?: string
  expand?: boolean
  initialPage?: number
  save?: () => void
}

type Event = PenEvent<HTMLElement>
type Drawing = {
  rect: DOMRect
  erase?: EraserPass
  offPaper?: boolean
  radius: number
  guide?: Guide
  snap?: ReturnType<typeof heldShape>
  idlePoint?: Point
  time: number
  id: number
  kind: Tool | 'move'
  extend: boolean
  pointer: string
  start: Point
  stroke: Stroke
  box?: ReturnType<typeof bounds>
  last: Point
  selection: Stroke[]
}
const colors = ['#252831', '#305dd1', '#be3d41', '#147965', '#edac25']
const shapes: [Shape, string, typeof Square][] = [
  ['line', '直线', Slash],
  ['arrow', '箭头', MoveUpRight],
  ['rectangle', '矩形', Square],
  ['ellipse', '椭圆', Circle],
]

const reset = { k: 1, x: 0, y: 0 }
const layerNames = ['全部', '笔迹与图形', '荧光笔', '文本框']
const initial = {
  pen: '#252831',
  marker: '#edac25',
  width: 4,
  highlightWidth: 6,
  eraser: 24,
  paper: 3,
  tint: 0,
  pressure: true,
  smoothing: 55,
  sensitivity: 50,
  calibration: undefined as PressureRange | undefined,
  buttonErase: true,
  undoTap: true,
  guide: undefined as PaperGuide | undefined,
  straighten: true,
  hover: true,
  nib: 'pen' as 'pen' | 'ball' | 'pencil',
  partial: false,
  roll: false,
}
const round = (x: number) => Math.round(x * 10) / 10

function drawingPoint(
  e: PointerEvent,
  rect: DOMRect,
  pressure: boolean,
  height: number,
  frame?: Frame,
  sensitivity = 50,
  nib: 'pen' | 'ball' | 'pencil' = 'pen',
  calibration?: PressureRange,
): Point {
  const x = frame
    ? round(frame.x + ((e.clientX - rect.left) * frame.w) / rect.width)
    : limit(round(((e.clientX - rect.left) * width) / rect.width), 0, width)
  const y = frame
    ? round(frame.y + ((e.clientY - rect.top) * frame.h) / rect.height)
    : limit(round(((e.clientY - rect.top) * height) / rect.height), 0, height)
  const w =
    pressure && e.pointerType === 'pen' && e.pressure > 0
      ? stylusForce(calibrated(e.pressure, calibration), sensitivity, nib, e.tiltX, e.tiltY)
      : 1
  return [x, y, w]
}
function outline(ctx: CanvasRenderingContext2D, lines: Stroke[], box?: ReturnType<typeof bounds>) {
  if (!lines.length) return
  const b = box ?? bounds(lines)
  ctx.save()
  ctx.setLineDash([13, 8])
  ctx.lineWidth = 3
  ctx.strokeStyle = '#2073df'
  ctx.fillStyle = '#378aec0d'
  ctx.beginPath()
  ctx.rect(b.left - 9, b.top - 9, b.right - b.left + 18, b.bottom - b.top + 18)
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

export function MobileInk({
  ink,
  sheets: saved,
  change,
  reference,
  expand = false,
  initialPage = 0,
  save,
}: Props) {
  const [full, fullscreen] = useState(expand)
  const dialog = useRef<HTMLDialogElement>(null)
  const board = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const cursor = useRef<HTMLDivElement>(null)
  const hold = useRef<number>(0)
  const stage = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState(() => (initialPage < (saved?.length ?? 1) ? initialPage : 0))

  const [selected, select] = useState<Stroke[]>([])
  const [adding, extend] = useState(false)
  const [crop, cropView] = useState<Frame>()
  const [dockTop, dock] = useState(() => localStorage.getItem('latice-ink-dock') === 'start')
  const [folded, fold] = useState(false)
  const [guide, straightedge] = useState<Guide>()
  const [placement, place] = useState<Point>()
  const tapped = useRef<Point | undefined>(undefined)
  const [recognized, prefill] = useState('')
  const [destination, target] = useState(-1)
  const [message, report] = useState('')
  const [angle, setAngle] = useState(0)
  const [layer, filter] = useState(0)
  const [config, setConfig] = useState(() => ({
    ...initial,
    ...(JSON.parse(localStorage.getItem('latice-brushes') ?? '{}') as Partial<typeof initial>),
  }))
  const [sheets, setSheets] = useState(() =>
    initialSheets(ink, saved, {
      paper: config.paper,
      tint: config.tint,
      guide: config.guide,
      // Only choose the first blank page's orientation. Rotating a device
      // must not resize saved paper or move ink already on the page.
      portrait: !(expand && !ink.length && !saved?.length &&
        matchMedia('(orientation: landscape) and (max-height: 490px)').matches),
    }),
  )
  const count = sheets.length
  const [tip, hint] = useState(false)
  const hintShown = useRef(false)
  useLayoutEffect(() => {
    if (!tip) return
    const timer = window.setTimeout(() => hint(false), 2500)
    return () => clearTimeout(timer)
  }, [tip])
  const [penOnly, restrict] = useState(() => localStorage.getItem('moyu-pen-only') === '1')
  const [tool, choose] = useState<Tool>('pen')
  const [more, options] = useState<
    | 'export'
    | 'rotation'
    | 'across'
    | 'navigator'
    | 'inkSearch'
    | 'recognize'
    | 'place'
    | 'image'
    | 'gallery'
    | 'paper'
    | 'clear'
    | 'shape'
    | 'remove'
    | 'settings'
    | 'zoom'
    | 'nib'
    | 'text'
    | 'edit'
    | 'layers'
    | 'stack'
    | ''
  >('')
  const free = !!sheets[page].board
  const rotated = useMemo(
    () => (more === 'rotation' ? rotateInk(selected, angle, free) : selected),
    [more, angle, selected, free],
  )
  const [pan, hand] = useState(false)
  const [showRef, toggleRef] = useState(false)
  const [view, viewAt] = useState(reset)
  const [scale, setScale] = useState(1)
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{
    x: number
    y: number
    span: number
    view: typeof reset
  } | null>(null)
  const dualTap = useRef<{ x: number; y: number; span: number; at: number } | null>(null)
  const firstTouch = useRef(0)
  const pending = useRef<Drawing | null>(null)
  const lastPen = useRef(-Infinity)
  const nibLocation = useRef<PenLocation | undefined>(undefined)
  const undo = useRef<PageState[]>([])
  const redo = useRef<PageState[]>([])
  const lines = useMemo(() => sheetAt(ink, page), [ink, page])
  const spatial = useRef<InkIndex | null>(null)
  function index() {
    return (spatial.current ??= new InkIndex()).sync(lines)
  }
  const previewFrame = useRef(0)
  const [active, activate] = useState(() => lines.at(-1)?.layer ?? baseLayer)
  const current = useMemo(() => lines.filter((s) => layerOf(s) === active), [lines, active])
  const locked = current.some((s) => s.locked)
  const multiple = current.length !== lines.length
  function inLayer(i: number) {
    if (locked) return []
    return i === 0 ? current : current.filter((s) => (s.text ? 3 : s.marker ? 2 : 1) === i)
  }
  const layout = sheets[page]
  const height = sheetHeight(lines, layout)
  const hasBoard = sheets.some((s) => s.board)
  const roll = full && config.roll && !hasBoard
  const [stageHeight, setStageHeight] = useState(0)
  const frame = useMemo(
    () => (free ? viewport(view, scale, Math.max(stageHeight, 1), height) : undefined),
    [free, view, scale, stageHeight, height],
  )
  const windowBox = frame ?? { x: 0, y: 0, w: width, h: height }
  const raster = frame ? Math.min(2.5, 1900 / Math.max(1, stageHeight, scale)) : 1.5
  const minZoom = free ? 0.02 : 1,
    maxZoom = free ? 8 : 5
  const pendingView = useRef<number | undefined>(undefined)
  function zoomCenter(target: number) {
    const k = limit(target, minZoom, maxZoom)
    const scale = free ? k / view.k : 1
    zoomAt(k, view.x * scale, view.y * scale)
  }
  function showAll() {
    const box = stage.current!.getBoundingClientRect()
    viewAt(overview(lines, layout, height, box.width, box.height))
  }
  function switchBoard(enabled: boolean) {
    const next = enabled ? { ink: lines, sheet: { ...layout, board: true } } : toPaper(lines, layout, height)
    commit(
      [...ink.filter((s) => (s.sheet ?? 0) !== page), ...next.ink],
      [],
      page,
      sheets.map((s, i) => (i === page ? next.sheet : s)),
    )
    straightedge(undefined)
  }
  const pressHere = useRef(begin)
  useLayoutEffect(() => {
    pressHere.current = begin
  })
  // Switch before the first sample, keeping the live canvas mounted for capture.
  function neighbor(e: PenEvent<HTMLDivElement>, index: number, offset: number) {
    if (
      pending.current ||
      fingers.current.size ||
      more === 'rotation' ||
      (e.pointerType === 'touch' && (isPalm(e.width, e.height) || penOnly || pan))
    ) {
      if (e.pointerType === 'touch') begin(e)
      return
    }
    flushSync(() => {
      switchTile(index)
      viewAt({ ...view, y: view.y + offset })
    })
    pressHere.current(e)
  }
  function switchTile(index: number) {
    activate(ink.findLast((s) => (s.sheet ?? 0) === index)?.layer ?? baseLayer)
    setPage(index)
    select([])
    if (more !== 'place') options('')
  }
  const painted = useRef<Stroke | null>(null)
  const marker = tool === 'marker'
  const erasing = tool === 'erase' || tool === 'partial'
  const shape = shapes.find(([id]) => id === tool)
  const color = marker ? config.marker : config.pen
  const penSize = marker ? config.highlightWidth : config.width
  function toggleRuler() {
    if (guide) {
      straightedge(undefined)
      return
    }
    if (tool !== 'pen' && tool !== 'marker') chooseTool('pen')
    options('')
    straightedge({ x: width / 2, y: height / 2, angle: 0 })
  }
  function textMode() {
    if (locked) return options('stack')
    select([])
    hand(false)
    place(undefined)
    prefill('')
    options(more === 'place' ? '' : 'place')
  }
  useLayoutEffect(() => {
    straightedge(undefined)
    place(undefined)
    prefill('')
  }, [page])
  const nibs = { pen: '钢笔', ball: '圆珠笔', pencil: '铅笔' }

  function adjust(v: Partial<typeof initial>) {
    const next = { ...config, ...v }
    setConfig(next)
    localStorage.setItem('latice-brushes', JSON.stringify(next))
  }
  function drawPage() {
    if (!board.current) return
    render(board.current, frame ? index().query(frame) : lines, false, height, undefined, frame)
    outline(board.current.getContext('2d')!, selected)
  }
  function clearOverlay() {
    cancelAnimationFrame(previewFrame.current)
    previewFrame.current = 0
    const surface = overlay.current
    if (surface && surface.width > 1) surface.width = surface.height = 1
    if (cursor.current) cursor.current.hidden = true
  }
  function preview() {
    const canvas = overlay.current!
    if (canvas.width === 1) {
      canvas.width = board.current!.width
      canvas.height = board.current!.height
    }
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
    ctx.clearRect(0, 0, width, height)
    if (frame) frameTransform(ctx, frame)
    return ctx
  }
  function pointerAt(point: Point, size: number, erase: boolean) {
    const el = cursor.current!
    el.hidden = false
    const r = Math.max(size, (8 * width) / (view.k * scale))
    el.style.width = (r / windowBox.w) * 100 + '%'
    el.style.left = ((point[0] - windowBox.x) / windowBox.w) * 100 + '%'
    el.style.top = ((point[1] - windowBox.y) / windowBox.h) * 100 + '%'
    el.style.borderColor = erase ? '#727783' : color
    el.style.backgroundColor = erase ? '#ffffff88' : color + '33'
  }
  function holdShape(d: Drawing, rect: DOMRect) {
    if (d.guide || !config.straighten || d.stroke.points.length < 2) return
    const tolerance = (windowBox.w / rect.width) * 4
    if (d.idlePoint && Math.hypot(d.idlePoint[0] - d.last[0], d.idlePoint[1] - d.last[1]) < tolerance) return
    d.idlePoint = d.last
    clearTimeout(hold.current)
    if (d.snap) {
      d.snap = undefined
      render(board.current!, lines, false, height, undefined, frame)
      paint(board.current!.getContext('2d')!, d.stroke)
    }
    hold.current = window.setTimeout(() => {
      if (pending.current !== d || !board.current) return
      d.snap = heldShape(d.stroke.points, height, tolerance * 7, free)
      if (!d.snap) return
      render(board.current, lines, false, height, undefined, frame)
      paint(board.current.getContext('2d')!, {
        ...d.stroke,
        points: d.snap.points,
      })
    }, 450)
  }
  const rotating = more === 'rotation'
  useLayoutEffect(() => {
    if (rotating) {
      // Keep the rest of the page still while the angle changes.
      const moving = new Set(selected)
      render(
        board.current!,
        lines.filter((s) => !moving.has(s)),
        false,
        height,
        undefined,
        frame,
      )
      return clearOverlay
    }
    if (!pending.current && !(painted.current && lines.at(-1) === painted.current && !selected.length))
      drawPage()
    painted.current = null
  }, [lines, selected, full, rotating, frame])
  useLayoutEffect(() => {
    if (!rotating) return
    const ctx = preview()
    for (const item of rotated) paint(ctx, item)
    outline(ctx, rotated)
  }, [rotating, rotated, full, frame])
  useLayoutEffect(() => {
    const modal = dialog.current
    if (full && !modal?.open) modal?.showModal()
    const remove = modal ? controlTaps(modal) : undefined
    return () => {
      remove?.()
      modal?.close()
    }
  }, [full])
  const interrupt = useEffectEvent(() => {
    fingers.current.clear()
    dualTap.current = null
    gesture.current = null
    tapped.current = undefined
    if (cursor.current) cursor.current.hidden = true
    if (pending.current) complete(pending.current, false, performance.now())
  })
  useLayoutEffect(() => listenForInkInterruption(interrupt), [])
  useLayoutEffect(() => {
    const root = stage.current!
    let lastWidth = 0
    function resize() {
      const box = root.getBoundingClientRect()
      setScale(
        Math.max(
          1,
          free ? box.width : Math.min(box.width, roll ? box.height * 1.25 : (box.height * width) / height),
        ),
      )
      setStageHeight(box.height)
      if (lastWidth !== box.width) {
        if (lastWidth) interrupt()
        viewAt(free ? overview(lines, layout, height, box.width, box.height) : reset)
        hand(false)
        lastWidth = box.width
      }
    }
    const observer = new ResizeObserver(resize)
    observer.observe(root)
    resize()
    return () => {
      observer.disconnect()
      if (pendingView.current !== undefined) cancelAnimationFrame(pendingView.current)
      pendingView.current = undefined
      clearTimeout(hold.current)
      clearOverlay()
      fingers.current.clear()
      dualTap.current = null
      gesture.current = null
      pending.current = null
    }
  }, [full, roll, roll ? 0 : height, free ? page : -1])
  function restore(state: PageState) {
    setPage(state.page)
    setSheets(state.sheets)
    change(state.ink, state.sheets)
    select([])
    options('')
  }
  function commit(next: Stroke[], highlight: Stroke[] = [], index = page, pages = sheets) {
    undo.current = [...undo.current.slice(-47), { ink, page, sheets }]
    redo.current = []
    restore({ ink: next, page: index, sheets: pages })
    select(highlight)
  }
  function applyOrder(state: PageState) {
    if (state.ink !== ink || state.sheets !== sheets) commit(state.ink, [], state.page, state.sheets)
    movePage(state.page)
  }
  function replaceSheet(next: Stroke[], highlight: Stroke[] = []) {
    commit([...ink.filter((s) => (s.sheet ?? 0) !== page), ...next], highlight)
  }
  function history(back: boolean) {
    if (pending.current) return
    const [src, target] = back ? [undo.current, redo.current] : [redo.current, undo.current]
    const state = src.pop()
    if (!state) return
    target.push({ ink, page, sheets })
    const prev = sheetAt(state.ink, state.page)
    if (state.page !== page || !prev.some((s) => layerOf(s) === active))
      activate(prev.at(-1)?.layer ?? baseLayer)
    restore(state)
  }
  function replacePicked(items: Stroke[]) {
    if (items.length !== selected.length) return
    const replacements = new Map(selected.map((s, i) => [s, items[i]]))
    replaceSheet(
      lines.map((s) => replacements.get(s) ?? s),
      items,
    )
  }
  function recolor(c: string) {
    if (selected.length) {
      const replacement = selected.map((s) => ({ ...s, color: c }))
      replacePicked(replacement)
    } else {
      if (erasing || tool === 'lasso') choose('pen')
      adjust(marker ? { marker: c } : { pen: c })
    }
  }
  function movePage(i: number) {
    activate(ink.findLast((s) => (s.sheet ?? 0) === i)?.layer ?? baseLayer)
    setPage(i)
    select([])
    extend(false)
    options('')
    viewAt(reset)
    hand(false)
  }
  function chooseTool(kind: Tool) {
    if (kind === 'erase' || kind === 'partial') {
      lastPen.current = -Infinity
      nibLocation.current = undefined
    }
    extend(false)
    select([])
    options('')
    choose(kind)
    filter(0)
    hand(false)
  }
  function closeFull() {
    options('')
    fullscreen(false)
    viewAt(reset)
    hand(false)
  }
  function zoomAt(k: number, x: number, y: number) {
    const rect = stage.current!.getBoundingClientRect()
    if (free) {
      if (pendingView.current !== undefined) cancelAnimationFrame(pendingView.current)
      pendingView.current = requestAnimationFrame(() => {
        pendingView.current = undefined
        if (!pending.current) viewAt({ x, y, k })
      })
      return
    }
    const boundX = Math.max(0, (scale * k - rect.width) / 2),
      boundY = Math.max(0, ((scale * k * height) / width - rect.height) / 2)
    const next = roll
      ? rollPosition(sheets, page, y, scale * k, rect.height)
      : { page, y: limit(y, -boundY, boundY), shift: 0 }
    if (next.page !== page) {
      switchTile(next.page)
      const g = gesture.current
      if (g) g.view = { ...g.view, y: g.view.y + (next.shift * g.view.k) / k }
    }
    viewAt({ k, x: limit(x, -boundX, boundX), y: next.y })
  }
  function pair() {
    const [a, b = a] = Array.from(fingers.current.values())
    const rect = stage.current!.getBoundingClientRect()
    return {
      x: (a.x + b.x) / 2 - rect.left - rect.width / 2,
      y: (a.y + b.y) / 2 - rect.top - rect.height / 2,
      span: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
    }
  }
  function begin(e: Event) {
    const surface = board.current!
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (e.pointerType === 'touch' && handNearNib(e, nibLocation.current)) return
    if (e.pointerType === 'pen') nibLocation.current = { x: e.clientX, y: e.clientY, at: e.timeStamp }
    if (more === 'rotation') return
    if (more === 'image') {
      options('')
      return
    }
    if (more === 'place') {
      if (e.pointerType === 'touch' && (penOnly || e.timeStamp - lastPen.current < 380)) return
      surface.setPointerCapture(e.pointerId)
      tapped.current =
        e.isPrimary && !(e.pointerType === 'touch' && isPalm(e.width, e.height))
          ? drawingPoint(e.nativeEvent, surface.getBoundingClientRect(), false, height, frame)
          : undefined
      return
    }
    if (e.pointerType === 'touch') {
      if (pending.current?.pointer === 'pen') return
      if (fingers.current.size >= 2) {
        dualTap.current = null
        return
      }
    }
    e.preventDefault()
    clearOverlay()
    surface.setPointerCapture(e.pointerId)
    if (e.pointerType === 'touch' || (pan && e.pointerType === 'mouse')) {
      if (!fingers.current.size) firstTouch.current = e.timeStamp
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (
        fingers.current.size >= 2 ||
        ((pan || (penOnly && (free || roll || view.k > 1))) &&
          (e.pointerType !== 'touch' || e.timeStamp - lastPen.current >= 380))
      ) {
        const moving = pending.current
        const moved =
          moving &&
          (Math.hypot(moving.start[0] - moving.last[0], moving.start[1] - moving.last[1]) * scale * view.k) /
            width >
            7
        pending.current = null
        clearTimeout(hold.current)
        drawPage()
        const origin = pair()
        gesture.current = { ...origin, view }
        dualTap.current =
          config.undoTap &&
          fingers.current.size === 2 &&
          !moved &&
          e.timeStamp - firstTouch.current < 140 &&
          e.timeStamp - lastPen.current > 380 &&
          origin.span > 16 &&
          origin.span < 195
            ? { ...origin, at: firstTouch.current }
            : null
        return
      }
      // After a pen stroke, reserve the first finger for a possible pinch.
      if (penOnly || e.timeStamp - lastPen.current < 380 || !e.isPrimary || gesture.current) return
    }
    if (pending.current) {
      if (e.pointerType !== 'pen' || pending.current.pointer !== 'touch') return
      clearTimeout(hold.current)
      pending.current = null
      drawPage()
    }
    if (e.pointerType === 'pen') {
      if (tip) hint(false)
      gesture.current = null
      dualTap.current = null
      fingers.current.clear()
    }
    if (locked) {
      fingers.current.delete(e.pointerId)
      options('stack')
      return
    }
    options('')
    surface.focus({ preventScroll: true })
    const rect = surface.getBoundingClientRect()
    const a = drawingPoint(
      e.nativeEvent,
      rect,
      config.pressure,
      height,
      frame,
      config.sensitivity,
      config.nib,
      config.calibration,
    )
    let kind: Drawing['kind'] = eraserButton(e, config.buttonErase)
      ? config.partial ? 'partial' : 'erase'
      : tool
    const append = kind === 'lasso' && (adding || e.shiftKey)
    let box: ReturnType<typeof bounds> | undefined
    if (selected.length && kind === 'lasso' && !append) {
      const b = bounds(selected)
      const margin = limit((11 * windowBox.w) / rect.width, 3, 55)
      if (
        a[0] >= b.left - margin &&
        a[0] <= b.right + margin &&
        a[1] >= b.top - margin &&
        a[1] <= b.bottom + margin
      ) {
        kind = 'move'
        box = b
      }
    }
    if (kind !== 'move' && !append && selected.length) {
      select([])
      render(surface, lines, false, height, undefined, frame)
    }
    if (kind === 'move') {
      const set = new Set(selected)
      const visibleLines = frame ? index().query(frame) : lines
      render(
        surface,
        visibleLines.filter((s) => !set.has(s)),
        false,
        height,
        undefined,
        frame,
      )
    }
    const ruler =
      guide && frame
        ? { ...guide, x: frame.x + (guide.x * frame.w) / width, y: frame.y + (guide.y * frame.h) / height }
        : guide
    const guideHere =
      ruler &&
      (kind === 'pen' || kind === 'marker') &&
      meetsGuide(a, ruler, height, (view.k * scale) / width, free)
        ? { ...ruler }
        : undefined
    pending.current = {
      rect,
      radius: Math.max(config.eraser, (5 * windowBox.w) / rect.width),
      erase:
        kind === 'erase' || kind === 'partial'
          ? new EraserPass(index(), kind === 'erase', active)
          : undefined,
      guide: guideHere,
      time: e.timeStamp,
      id: e.pointerId,
      extend: append,
      kind,
      pointer: e.pointerType,
      stroke: {
        ...(active === baseLayer ? {} : { layer: active }),
        color,
        width: penSize,
        marker,
        ...(kind === 'pen' && config.nib !== 'pen' ? { brush: config.nib } : {}),
        paper: layout.paper,
        tint: layout.tint,
        portrait: height === portraitHeight,
        points: [],
        ...(page ? { sheet: page } : {}),
      },
      start: a,
      last: a,
      box,
      selection: selected,
    }
    move(e)
  }
  function move(e: Event) {
    if (e.pointerType === 'pen') {
      nibLocation.current = { x: e.clientX, y: e.clientY, at: e.timeStamp }
      if (
        !e.buttons &&
        e.type === 'pointermove' &&
        pending.current?.pointer === 'touch' &&
        !gesture.current
      ) {
        pending.current = null
        fingers.current.clear()
        clearTimeout(hold.current)
        clearOverlay()
        drawPage()
      }
    }
    if (fingers.current.has(e.pointerId)) {
      if (e.pointerType === 'touch' && handNearNib(e, nibLocation.current)) {
        fingers.current.clear()
        gesture.current = null
        dualTap.current = null
        if (pending.current?.pointer === 'touch') {
          clearTimeout(hold.current)
          pending.current = null
          clearOverlay()
          drawPage()
        }
        return
      }
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const g = gesture.current
      if (g) {
        const next = pair(),
          k = limit((g.view.k * next.span) / g.span, Math.min(g.view.k, minZoom), maxZoom)
        const tap = dualTap.current
        if (tap) {
          if (
            fingers.current.size === 2 &&
            Math.hypot(next.x - tap.x, next.y - tap.y) < 5 &&
            Math.abs(next.span - tap.span) < 6
          )
            return
          dualTap.current = null
        }
        zoomAt(k, next.x + ((g.view.x - g.x) * k) / g.view.k, next.y + ((g.view.y - g.y) * k) / g.view.k)
        return
      }
    }
    const d = pending.current,
      canvas = board.current
    if (!d && canvas && e.pointerType === 'pen' && e.buttons === 0) {
      lastPen.current = e.timeStamp
      if (config.hover)
        pointerAt(
          drawingPoint(e.nativeEvent, canvas.getBoundingClientRect(), false, height, frame),
          erasing ? config.eraser * 2 : penSize * (marker ? 4 : 1),
          erasing,
        )
      return
    }
    if (!d || !canvas || e.pointerId !== d.id) return
    const rect = d.rect
    const ctx = canvas.getContext('2d')!
    const coalesced = e.nativeEvent.getCoalescedEvents?.()
    const from = d.stroke.points.length
    const spacing = Math.max(0.06, (0.18 * windowBox.w) / rect.width)
    for (const sample of coalesced?.length ? coalesced : [e.nativeEvent]) {
      if (d.erase && !onInkSurface(sample, rect)) {
        d.offPaper = true
        continue
      }
      const point = drawingPoint(
        sample,
        rect,
        config.pressure,
        height,
        frame,
        config.sensitivity,
        config.nib,
        config.calibration,
      )
      const b = d.guide ? alongGuide(point, d.guide, height, free) : point
      if (d.kind === 'erase' || d.kind === 'partial') {
        d.erase!.move(d.offPaper ? b : d.last, b, d.radius)
        d.offPaper = false
      } else if (d.kind === 'move') {
        // Translate a cached outline while moving. Rewrite coordinates once on pen-up.
      } else if (d.kind === 'pen' || d.kind === 'marker' || d.kind === 'lasso') {
        const prev = d.stroke.points.at(-1)
        if (!prev || Math.abs(prev[0] - b[0]) + Math.abs(prev[1] - b[1]) > spacing) {
          if (d.kind === 'pen' && prev) {
            inkSample(
              b,
              prev,
              sample.timeStamp - d.time,
              rect.width / windowBox.w,
              config.smoothing,
              config.nib,
              config.pressure,
              e.type === 'pointerup' && sample.pressure === 0,
            )
          }
          if (d.stroke.brush === 'ball') b[2] = 1
          d.stroke.points.push(b)
          d.time = sample.timeStamp
        }
      } else d.stroke.points = shapePoints(d.kind, d.start, b, height, free)
      d.last = b
    }
    if (d.kind === 'pen') {
      ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
      if (frame) frameTransform(ctx, frame)
      if (!d.snap && from < d.stroke.points.length) paint(ctx, d.stroke, from)
      holdShape(d, rect)
    } else {
      if (e.type === 'pointerup') {
        if (d.erase) flushEraser(d, canvas)
        return
      }
      if (!previewFrame.current)
        previewFrame.current = requestAnimationFrame(() => {
          previewFrame.current = 0
          if (pending.current === d) drawPreview(d, canvas)
        })
    }
  }
  function flushEraser(d: Drawing, canvas: HTMLCanvasElement) {
    const pass = d.erase
    if (!pass?.dirty) return
    repaintArea(canvas, (area) => pass.apply(index().query(area)), height, frame, pass.dirty)
    pass.dirty = undefined
  }
  function drawPreview(d: Drawing, canvas: HTMLCanvasElement) {
    if (d.kind === 'lasso') {
      const ctx = preview()
      ctx.save()
      ctx.strokeStyle = '#2073df'
      ctx.lineWidth = 3
      ctx.setLineDash([10, 7])
      ctx.beginPath()
      for (const [x, y] of d.stroke.points) ctx.lineTo(x, y)
      ctx.closePath()
      ctx.stroke()
      ctx.restore()
    } else if (d.kind === 'move') {
      const b = d.box!
      const x = d.last[0] - d.start[0],
        y = d.last[1] - d.start[1]
      const dx = free ? x : limit(x, -b.left, width - b.right)
      const dy = free ? y : limit(y, -b.top, height - b.bottom)
      const ctx = preview()
      const area = frame ? { ...frame, x: frame.x - dx, y: frame.y - dy } : undefined
      ctx.save()
      ctx.translate(dx, dy)
      for (const line of d.selection) if (!area || visible(line, area)) paintFixed(ctx, line)
      outline(ctx, d.selection, b)
      ctx.restore()
    } else if (d.kind === 'erase' || d.kind === 'partial') {
      flushEraser(d, canvas)
      if (d.offPaper) cursor.current!.hidden = true
      else pointerAt(d.last, d.radius * 2, true)
    } else paint(preview(), d.stroke)
  }
  function finish(e: Event) {
    if (
      penOnly &&
      e.pointerType === 'touch' &&
      e.type === 'pointerup' &&
      !gesture.current &&
      fingers.current.has(e.pointerId) &&
      !hintShown.current
    ) {
      hintShown.current = true
      hint(true)
    }
    const tracked = fingers.current.delete(e.pointerId)
    if (e.type === 'pointercancel') dualTap.current = null
    if (!fingers.current.size) {
      gesture.current = null
      const tap = dualTap.current
      dualTap.current = null
      if (tracked && tap && e.type === 'pointerup' && e.timeStamp - tap.at < 260) history(true)
    }
    if (gesture.current && fingers.current.size === 1) gesture.current = { ...pair(), view }
    const d = pending.current
    if (!d || e.pointerId !== d.id) return
    if (e.type === 'pointerup') move(e)
    complete(d, e.type === 'pointerup', e.timeStamp)
  }
  function complete(d: Drawing, lifted: boolean, time: number) {
    clearTimeout(hold.current)
    clearOverlay()
    if (d.snap) d.stroke.points = d.snap.points
    pending.current = null
    if (d.pointer === 'pen') lastPen.current = time
    if (!lifted && (d.pointer === 'touch' || d.erase || d.kind === 'move' || d.kind === 'lasso')) {
      drawPage()
      return
    }
    if (d.kind === 'move') {
      const dx = d.last[0] - d.start[0],
        dy = d.last[1] - d.start[1]
      if (Math.hypot(dx, dy) < (0.75 * windowBox.w) / d.rect.width) {
        drawPage()
        return
      }
      replacePicked(transform(d.selection, dx, dy, 1, free))
    } else if (d.kind === 'lasso') {
      const picked = selectGroups(current, lasso(inLayer(layer), d.stroke.points))
      if (d.extend) {
        const tap = d.stroke.points.every((p) => Math.hypot(p[0] - d.start[0], p[1] - d.start[1]) < 12)
        select(mergePick(current, d.selection, picked, tap))
        return
      }
      select(picked)
      const photo = layout.photo
      if (
        photo &&
        !picked.length &&
        d.stroke.points.length < 6 &&
        d.start[0] >= photo.x &&
        d.start[0] <= photo.x + photo.w &&
        d.start[1] >= photo.y &&
        d.start[1] <= photo.y + photo.h
      ) {
        options('image')
      }
    } else if (d.kind === 'erase' || d.kind === 'partial') {
      const changed = d.erase!.apply(lines)
      if (lines !== changed) {
        painted.current = changed.at(-1) ?? null
        replaceSheet(changed)
      } else if (selected.length) drawPage()
    } else if (d.stroke.points.length) {
      if (d.kind !== 'pen') {
        const ctx = board.current!.getContext('2d')!
        paint(ctx, d.stroke)
      }
      const raw = d.stroke.points
      if (d.kind === 'pen' && !d.guide && !d.snap) {
        d.stroke.points = finishNib(
          raw,
          (view.k * scale) / width,
          config.smoothing,
          d.pointer === 'pen' && config.pressure && config.nib === 'pen' && lifted,
        )
      }
      painted.current = d.stroke
      const updated = multiple ? addToLayer(lines, active, [d.stroke]) : [...lines, d.stroke]
      if (
        (raw !== d.stroke.points || (d.kind === 'pen' && raw.length > 2 && !d.stroke.brush)) &&
        updated.at(-1) === d.stroke
      )
        refreshStroke(board.current!, (area) => [...index().query(area), d.stroke], height, frame, d.stroke)
      if (
        roll &&
        lifted &&
        (d.kind === 'pen' || d.kind === 'marker') &&
        d.last[1] >= height * 0.92 &&
        page === count - 1 &&
        count < maxSheets
      ) {
        const sheetsNext = arrange({ ink, sheets, page }, 'append').sheets
        commit([...ink.filter((s) => (s.sheet ?? 0) !== page), ...updated], [], page, sheetsNext)
        const bottom = (height * scale * view.k) / (2 * width)
        viewAt({ ...view, y: Math.min(view.y, stageHeight * 0.27 - bottom) })
      } else replaceSheet(updated)
    }
  }

  const icon = (name: string, pic: ReactNode, click: () => void, pressed?: boolean, disabled = false) => (
    <button
      key={name}
      type="button"
      data-ui-title={name}
      title={uiText(name)}
      aria-label={uiText(name)}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={click}
    >
      {pic}
    </button>
  )
  const panel = (v: typeof more) => {
    if (tip) hint(false)
    if (v === 'text') {
      place(undefined)
      prefill('')
    }
    options(more === v ? '' : v)
  }
  async function exportPage() {
    const image = document.createElement('canvas')
    image.width = 1600
    image.height = height * 1.6
    if (layout.photo) {
      try {
        await prepareSheet(layout)
      } catch {
        window.dispatchEvent(
          new CustomEvent('moyu-alert', { detail: '原图未能载入，本页未导出。请重新打开笔记。' }),
        )
        return
      }
    }
    render(image, lines, true, height, layout)
    image.toBlob((blob) => {
      if (blob) saveFile('latice-手写-' + Date.now() + '-第' + (page + 1) + '页.png', blob)
    })
  }
  const selectedActions = selected.length > 0
  function exportArea() {
    cropView(
      frame ??
        cropToWindow(board.current!.getBoundingClientRect(), stage.current!.getBoundingClientRect(), height),
    )
    options('export')
  }
  function align(mode: AlignMode) {
    const changed = alignObjects(selected, mode)
    if (changed === selected) {
      report('对象之间空间不足，请先拉开一些。')
      return
    }
    replacePicked(changed)
  }
  const textItem = selected.length === 1 && selected[0].text ? selected[0] : undefined
  function stack(front: boolean) {
    const set = new Set(selected)
    const rest = current.filter((s) => !set.has(s))
    const ordered = front ? [...rest, ...selected] : [...selected, ...rest]
    let i = 0
    replaceSheet(
      lines.map((s) => (layerOf(s) === active ? ordered[i++] : s)),
      selected,
    )
  }
  function groupPicked(value?: string) {
    const pairs = new Map(selected.map((s) => [s, { ...s, group: value }]))
    replaceSheet(
      lines.map((s) => pairs.get(s) ?? s),
      [...pairs.values()],
    )
    extend(false)
    options('')
  }
  function copyPicked() {
    const copies = independentCopies(transform(selected, 32, 36, 1, free))
    replaceSheet(addToLayer(lines, active, copies), copies)
  }
  function removePicked() {
    const chosen = new Set(selected)
    replaceSheet(lines.filter((s) => !chosen.has(s)))
  }
  const tools = (
    <div className="mi-toolset" data-folded={full && folded}>
      {full && folded && (
        <button type="button" aria-label={uiText('展开工具栏')} className="mi-unfold" onClick={() => fold(false)}>
          <PenLine />
        </button>
      )}
      {full && (
        <InkDock
          top={dockTop}
          move={(v) => {
            dock(v)
            localStorage.setItem('latice-ink-dock', v ? 'start' : 'end')
          }}
          collapse={() => {
            options('')
            fold(true)
          }}
        >
          {icon('直接输入文字', <Type />, textMode, more === 'place', locked)}
          {icon('直尺', <Ruler />, toggleRuler, !!guide)}
        </InkDock>
      )}
      <div className="mi-tools">
        {icon(
          nibs[config.nib],
          <PenTip kind={config.nib} color={config.pen} />,
          () => {
            if (tool === 'pen' && !pan) panel('nib')
            else chooseTool('pen')
          },
          tool === 'pen' && !pan && more !== 'shape',
        )}
        {icon(
          '荧光笔',
          <PenTip kind="marker" color={config.marker} />,
          () => chooseTool('marker'),
          marker && !pan && more !== 'shape',
        )}
        {icon(
          '橡皮',
          <PenTip kind="erase" color="#f39e98" />,
          () => chooseTool(config.partial ? 'partial' : 'erase'),
          erasing && !pan && more !== 'shape',
        )}
        {icon('图形', <Shapes />, () => panel('shape'), (!!shape || more === 'shape') && !pan)}
        {icon(
          '套索',
          <Lasso />,
          () => {
            if (tool === 'lasso' && !pan) panel('layers')
            else chooseTool('lasso')
          },
          tool === 'lasso' && !pan && more !== 'shape',
        )}
        <i />
        {icon('撤销笔画', <Undo2 />, () => history(true), undefined, !undo.current.length)}
        {icon('重做笔画', <Redo2 />, () => history(false), undefined, !redo.current.length)}
        {full
          ? icon('移动画布', <Hand />, () => hand(!pan), pan)
          : icon('全屏书写', <Maximize2 />, () => fullscreen(true))}
      </div>
      {more === 'layers' ? (
        <div className="mi-row mi-layers">
          {layerNames.map((name, i) => (
            <button
              type="button"
              key={name}
              aria-pressed={layer === i}
              onClick={() => {
                filter(i)
                select([])
                options('')
              }}
            >
              {name}
            </button>
          ))}
        </div>
      ) : more === 'nib' ? (
        <div className="mi-row mi-nibs">
          {(['pen', 'ball', 'pencil'] as const).map((nib) => (
            <button
              key={nib}
              type="button"
              aria-pressed={config.nib === nib}
              onClick={() => {
                adjust({ nib })
                options('')
              }}
            >
              <PenTip kind={nib} color={config.pen} />
              {nibs[nib]}
            </button>
          ))}
        </div>
      ) : more === 'shape' ? (
        <div className="mi-row mi-shapes">
          {shapes.map(([id, label, Icon]) => (
            <button type="button" key={id} aria-pressed={tool === id} onClick={() => chooseTool(id)}>
              <Icon />
              {uiText(label)}
            </button>
          ))}
          {icon(
            '文本框',
            <>
              <Type />
              {uiText('文字')}
            </>,
            () => panel(locked ? 'stack' : 'text'),
          )}
        </div>
      ) : more === 'rotation' ? (
        <div className="mi-row mi-rotate-tip">{uiText('拖动滑块微调，轻点箭头旋转 90°')}</div>
      ) : erasing ? (
        <div className="mi-row mi-eraser">
          <button
            type="button"
            aria-pressed={tool === 'partial'}
            onClick={() => {
              adjust({ partial: true })
              chooseTool('partial')
            }}
          >
            {uiText('局部擦')}
          </button>
          <button
            type="button"
            aria-pressed={tool === 'erase'}
            onClick={() => {
              adjust({ partial: false })
              chooseTool('erase')
            }}
          >
            {uiText('整笔擦')}
          </button>
          <input
            type="range"
            style={{
              backgroundSize: ((config.eraser - 6) / 66) * 100 + '% 4px,100% 4px',
            }}
            min={6}
            max={72}
            step={3}
            value={config.eraser}
            aria-label={uiText('橡皮大小')}
            onChange={(e) => adjust({ eraser: +e.target.value })}
          />
          <span>{config.eraser}</span>
        </div>
      ) : (
        <div className="mi-row mi-colors">
          {colors.map((c, i) => (
            <button
              type="button"
              key={c}
              aria-label={uiText('笔色 · ') + ['墨黑', '蓝色', '红色', '松绿', '琥珀'][i]}
              aria-pressed={c === color && !selectedActions}
              onClick={() => recolor(c)}
            >
              <i style={{ background: c }}>{c === color && !selectedActions && <Check />}</i>
            </button>
          ))}
          <label className="mi-spectrum">
            <input
              type="color"
              aria-label={uiText('自定义笔色')}
              value={color}
              onChange={(e) => recolor(e.target.value)}
            />
          </label>
          <input
            type="range"
            style={{
              backgroundSize: ((penSize - 1) / 11) * 100 + '% 4px,100% 4px',
            }}
            min="1"
            max="12"
            value={penSize}
            aria-label={uiText('笔画粗细')}
            onChange={(e) => {
              const size = +e.target.value
              adjust(marker ? { highlightWidth: size } : { width: size })
              if (selectedActions) {
                const changed = selected.map((s) => ({ ...s, width: size }))
                replacePicked(changed)
              }
            }}
          />
          <span className="mi-sample" aria-label={uiText('粗细 ') + penSize}>
            <i
              style={{
                height: Math.max(2, penSize),
                width: Math.max(2, penSize),
                background: color,
              }}
            />
            {penSize}
          </span>
        </div>
      )}
      {selectedActions && more === 'rotation' ? (
        <div className="mi-row mi-rotation">
          {icon('取消旋转', <X />, () => options(''))}
          {icon('左转九十度', <RotateCcw />, () => setAngle(angle <= -90 ? angle + 270 : angle - 90))}
          <input
            type="range"
            aria-label={uiText('旋转角度')}
            min={-180}
            max={180}
            value={angle}
            style={{ backgroundSize: (angle + 180) / 3.6 + '% 4px,100% 4px' }}
            onChange={(e) => setAngle(+e.target.value)}
          />
          <span>{angle}°</span>
          {icon('右转九十度', <RotateCw />, () => setAngle(angle >= 90 ? angle - 270 : angle + 90))}
          {icon('应用旋转', <Check />, () => {
            if (!angle) return options('')
            replacePicked(rotated)
          })}
        </div>
      ) : (
        selectedActions &&
        more !== 'layers' &&
        more !== 'shape' && (
          <div className="mi-row mi-picked">
            {textItem ? (
              icon('编辑文本框', <Type />, () => panel('edit'))
            ) : (
              <button
                type="button"
                data-ui-label="多选笔迹" aria-label={uiText('多选笔迹')}
                aria-pressed={adding}
                onClick={() => extend(!adding)}
              >
                <span aria-label={uiText('已选 ') + selected.length + uiText(' 项')}>{selected.length}</span>
              </button>
            )}
            {icon('缩小选区', <Minus />, () => scalePicked(0.85))}
            {icon('放大选区', <Plus />, () => scalePicked(1.15))}
            {!selected.some((s) => s.text) &&
              icon('旋转选区', <RotateCw />, () => {
                setAngle(0)
                options('rotation')
              })}
            {icon('跨页与更多', <ArrowRightLeft />, () => {
              target(count < maxSheets ? count : page === 0 ? 1 : 0)
              report('')
              panel('across')
            })}
            {icon('复制选区', <Copy />, copyPicked)}
            {icon('删除选区', <Trash2 />, removePicked)}
            {icon('取消选择', <Check />, () => {
              select([])
              extend(false)
            })}
          </div>
        )
      )}
      {tool === 'lasso' && !selectedActions && more === '' && (
        <div className="mi-row mi-scope">
          <button type="button" aria-label={uiText('圈选范围')} onClick={() => panel('layers')}>
            <Layers />
            {layerNames[layer]}
            <ChevronDown />
          </button>
          <button type="button" data-ui-label="多选笔迹" aria-label={uiText('多选笔迹')} aria-pressed={adding} onClick={() => extend(!adding)}>
            {adding ? uiText('多选中') : uiText('多选')}
          </button>
          <button type="button" disabled={!inLayer(layer).length} onClick={() => select(inLayer(layer))}>
            {uiText('全选')}
          </button>
        </div>
      )}
    </div>
  )
  function scalePicked(factor: number) {
    const scaled = transform(selected, 0, 0, factor, free)
    replacePicked(scaled)
  }
  function across(copy: boolean) {
    const moved = transferSelection({ ink, sheets, page }, selected, destination, copy)
    if (!moved) {
      report('目标图层已锁定，请选其他页面或解锁。')
      return
    }
    activate(layerOf(moved.selected[0]))
    viewAt(reset)
    hand(false)
    commit(moved.ink, moved.selected, moved.page, moved.sheets)
  }
  const extra =
    more === 'inkSearch' ? (
      createPortal(
        <InkSearch
          groups={inkPages(ink, sheets.length)}
          page={page}
          sheets={sheets}
          done={(next, i) => {
            if (next !== sheets) commit(ink, [], page, next)
            if (i !== page) movePage(i)
            else options('')
          }}
        />,
        document.body,
      )
    ) : more === 'navigator' ? (
      createPortal(
        <InkNavigator
          sheet={layout}
          lines={lines}
          frame={frame}
          height={height}
          zoom={view.k}
          pixels={scale}
          tall={Math.max(stageHeight, 1)}
          close={() => options('')}
          update={(views) => {
            commit(
              ink,
              [],
              page,
              sheets.map((s, i) => (i === page ? { ...s, views: views.length ? views : undefined } : s)),
            )
          }}
          locate={(items, spot) => {
            if (items.length) {
              activate(layerOf(items[0]))
              filter(0)
              extend(false)
              choose('lasso')
              hand(false)
            }
            select(items)
            options('')
            if (spot) viewAt(cameraFor(spot, scale, height))
          }}
        />,
        document.body,
      )
    ) : more === 'export' && crop ? (
      createPortal(
        <div onKeyDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
          <InkExport
            lines={lines}
            sheet={layout}
            page={page}
            height={height}
            screen={crop}
            selected={selected}
            close={() => options('')}
          />
        </div>,
        document.body,
      )
    ) : more === 'across' ? (
      createPortal(
        <Drawer title={uiText('选区操作')} kind="ink-across" short close={() => options('')}>
          <div className="mi-transfer">
            {selected.length > 1 && !selected.every((s) => s.group && s.group === selected[0].group) && (
              <button type="button" onClick={() => groupPicked(groupKey())}>
                <Group />
                {uiText('组合选中对象')}
              </button>
            )}
            {selected.some((s) => s.group) && (
              <button type="button" onClick={() => groupPicked()}>
                <Ungroup />
                {uiText('取消组合')}
              </button>
            )}
            <label>
              {uiText('目标页面')}
              <select
                aria-label={uiText('目标页面')}
                value={destination}
                onChange={(e) => {
                  target(+e.target.value)
                  report('')
                }}
              >
                {count < maxSheets && <option value={count}>{uiText('新建一页')}</option>}
                {sheets.map((_, i) =>
                  i === page ? null : (
                    <option value={i} key={i}>
                      {uiText('第')} {i + 1} {uiText('页')}
                    </option>
                  ),
                )}
              </select>
            </label>
            <div>
              <button type="button" onClick={() => across(true)}>
                <Copy />
                {uiText('复制到该页')}
              </button>
              <button type="button" onClick={() => across(false)}>
                <ArrowRightLeft />
                {uiText('移动到该页')}
              </button>
            </div>
            {message && <p role="alert">{uiText(message)}</p>}
            <button type="button" onClick={exportArea}>
              <Download />
              {uiText('导出选中内容')}
            </button>
            {selected.length > 1 && (
              <section className="mi-align" aria-label={uiText('对齐选区')}>
                {(['left', 'center', 'top', 'middle', 'across', 'down'] as const).map((mode, i) => (
                  <button
                    key={mode}
                    type="button"
                    disabled={i > 3 && selected.length < 3}
                    onClick={() => align(mode)}
                  >
                    {['左对齐', '水平居中', '顶对齐', '垂直居中', '水平分布', '垂直分布'][i]}
                  </button>
                ))}
              </section>
            )}
            <button type="button" onClick={() => options('recognize')}>
              <ScanIcon />
              {uiText('识别选区文字')}
            </button>
            <div>
              <button type="button" onClick={() => stack(false)}>
                <SendToBack />
                {uiText('置于底层')}
              </button>
              <button type="button" onClick={() => stack(true)}>
                <BringToFront />
                {uiText('置于顶层')}
              </button>
            </div>
          </div>
        </Drawer>,
        document.body,
      )
    ) : more === 'recognize' ? (
      <ScanText
        ink={selected.map((s) => ({ ...s, sheet: 0 }))}
        sheets={[layout]}
        selection
        close={() => options((v) => (v === 'recognize' ? 'across' : v))}
        apply={(value) => {
          if (value.length > 600) throw Error('超过 600 字')
          prefill(value)
          place(undefined)
          options('text')
        }}
      />
    ) : more === 'stack' ? (
      createPortal(
        <InkLayers
          lines={lines}
          navigate={() => options('navigator')}
          find={() => options('inkSearch')}
          active={active}
          selected={selected}
          close={() => options('')}
          apply={(name, next, highlight = []) => {
            if (next !== lines) replaceSheet(next, highlight)
            else select(highlight)
            activate(name)
            filter(0)
            options('')
          }}
        />,
        document.body,
      )
    ) : more === 'text' || more === 'edit' ? (
      createPortal(
        <InkText
          original={more === 'edit' ? textItem : undefined}
          seed={more === 'text' ? recognized : ''}
          free={free}
          origin={
            more === 'text'
              ? (placement ?? (frame ? [frame.x + frame.w * 0.12, frame.y + frame.h * 0.4, 1] : undefined))
              : undefined
          }
          color={config.pen}
          height={height}
          close={() => {
            prefill('')
            place(undefined)
            options('')
          }}
          add={(item) => {
            prefill('')
            place(undefined)
            const next = {
              ...item,
              group: more === 'edit' ? textItem?.group : undefined,
              paper: layout.paper,
              tint: layout.tint,
              portrait: layout.portrait,
              sheet: page,
              layer: active === baseLayer ? undefined : active,
            }
            chooseTool('lasso')
            const updated =
              more === 'edit'
                ? lines.map((s) => (s === textItem ? next : s))
                : addToLayer(lines, active, [next])
            replaceSheet(updated, selectGroups(updated, [next]))
          }}
        />,
        document.body,
      )
    ) : more === 'gallery' ? (
      createPortal(
        <PageGallery initial={{ ink, page, sheets }} apply={applyOrder} close={() => options('')} />,
        document.body,
      )
    ) : more === 'paper' ? (
      createPortal(
        <PaperPicker
          current={layout}
          close={() => options('')}
          apply={(paper, tint, guide) => {
            adjust({ paper, tint, guide })
            options('')
            if (paper !== layout.paper || tint !== layout.tint || guide !== layout.guide) {
              const next = ink.map((s) => ((s.sheet ?? 0) === page ? { ...s, paper, tint } : s))
              commit(
                next,
                [],
                page,
                sheets.map((s, i) => (i === page ? { ...s, paper, tint, guide } : s)),
              )
            }
          }}
        />,
        document.body,
      )
    ) : more === 'settings' || more === 'clear' || more === 'remove' ? (
      createPortal(
        <div onKeyDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
          <Drawer kind="ink-settings" title={uiText('手写设置')} short close={() => options('')}>
            <div className="mi-preferences">
              <label>
                <span>
                  {uiText('仅用笔')}<small>{uiText('手指可操作画布，不会留下笔迹。')}</small>
                </span>
                <input
                  type="checkbox"
                  aria-label={uiText('仅用笔')}
                  checked={penOnly}
                  onChange={(e) => {
                    restrict(e.target.checked)
                    hintShown.current = false
                    localStorage.setItem('moyu-pen-only', e.target.checked ? '1' : '0')
                  }}
                />
              </label>
              <label>
                <span>
                  {uiText('无限画布')}
                  <small>
                    {free
                      ? uiText('双指平移或缩放。关闭时将全部内容缩放到纸内，可以撤销。')
                      : uiText('把这一页向四面延展，适合画思维导图。')}
                  </small>
                </span>
                <input
                  type="checkbox"
                  aria-label={uiText('无限画布')}
                  checked={free}
                  onChange={(e) => switchBoard(e.target.checked)}
                />
              </label>
              {free && (
                <button
                  type="button"
                  onClick={() => {
                    options('')
                    showAll()
                  }}
                >
                  <Expand />
                  {uiText('显示全部笔迹')}
                  <ChevronRight />
                </button>
              )}
              {layout.photo && (
                <button
                  type="button"
                  onClick={() => {
                    if (free) showAll()
                    else viewAt(reset)
                    options('image')
                  }}
                >
                  <Hand />
                  {uiText('移动或缩放图片')}
                  <ChevronRight />
                </button>
              )}
              <label>
                <span>
                  {uiText('连续长卷')}
                  <small>
                    {hasBoard
                      ? uiText('含无限画布时按单页显示。')
                      : uiText('全屏双指上下移动，写到末页底部自动续纸。每条笔记最多 ') + maxSheets + uiText(' 页。')}
                  </small>
                </span>
                <input
                  type="checkbox"
                  aria-label={uiText('连续长卷')}
                  checked={!hasBoard && config.roll}
                  disabled={hasBoard}
                  onChange={(e) => adjust({ roll: e.target.checked })}
                />
              </label>
              <label>
                <span>
                  {uiText('压感')}<small>{uiText('用力加粗，倾斜铅笔可侧锋涂抹。需笔和系统支持。')}</small>
                </span>
                <input
                  type="checkbox"
                  aria-label={uiText('压感')}
                  checked={config.pressure}
                  onChange={(e) => adjust({ pressure: e.target.checked })}
                />
              </label>
              {config.pressure && (
                <label className="mi-response">
                  <span>
                    {uiText('压感灵敏度')}<small>{uiText('越高越容易写出粗线。')}</small>
                  </span>
                  <input
                    type="range"
                    aria-label={uiText('压感灵敏度')}
                    min={0}
                    max={100}
                    step={5}
                    value={config.sensitivity}
                    style={{ backgroundSize: config.sensitivity + '% 4px,100% 4px' }}
                    onChange={(e) => adjust({ sensitivity: +e.target.value })}
                  />
                  <output>{config.sensitivity}</output>
                </label>
              )}
              {config.pressure && (
                <InkCalibration
                  range={config.calibration}
                  save={(value) => adjust({ calibration: value })}
                  nib={config.nib}
                  sensitivity={config.sensitivity}
                  color={config.pen}
                  width={config.width}
                />
              )}
              <label>
                <span>
                  {uiText('侧键擦除')}<small>{uiText('按住触控笔侧键擦除，松开后继续书写。需设备支持。')}</small>
                </span>
                <input
                  type="checkbox"
                  aria-label={uiText('侧键擦除')}
                  checked={config.buttonErase}
                  onChange={(e) => adjust({ buttonErase: e.target.checked })}
                />
              </label>
              <label className="mi-response">
                <span>
                  {uiText('笔迹平滑')}<small>{uiText('调高可减轻抖动。')}</small>
                </span>
                <input
                  type="range"
                  aria-label={uiText('笔迹平滑')}
                  min={0}
                  max={100}
                  step={5}
                  value={config.smoothing}
                  style={{ backgroundSize: config.smoothing + '% 4px,100% 4px' }}
                  onChange={(e) => adjust({ smoothing: +e.target.value })}
                />
                <output>{config.smoothing}</output>
              </label>
              <label>
                <span>
                  {uiText('双指轻点撤销')}<small>{uiText('双指张合可缩放，拖动可平移。')}</small>
                </span>
                <input
                  type="checkbox"
                  aria-label={uiText('双指轻点撤销')}
                  checked={config.undoTap}
                  onChange={(e) => adjust({ undoTap: e.target.checked })}
                />
              </label>
              <label>
                <span>
                  {uiText('停笔规整')}
                  <small>{uiText('画完停留片刻，自动修正直线、箭头、矩形和圆形。继续书写可还原。')}</small>
                </span>
                <input
                  type="checkbox"
                  aria-label={uiText('停笔规整')}
                  checked={config.straighten}
                  onChange={(e) => adjust({ straighten: e.target.checked })}
                />
              </label>
              <label>
                <span>
                  {uiText('笔尖预览')}
                  <small>{uiText('在支持悬停的设备上显示落笔位置。')}</small>
                </span>
                <input
                  type="checkbox"
                  aria-label={uiText('笔尖预览')}
                  checked={config.hover}
                  onChange={(e) => adjust({ hover: e.target.checked })}
                />
              </label>
              <button type="button" onClick={exportArea}>
                <Download />
                {uiText('局部导出与透明背景')}
                <ChevronRight />
              </button>
              <button type="button" onClick={() => options('navigator')}>
                <MapPinned />
                {free ? uiText('画布导航') : uiText('本页对象')}
              </button>
              <button type="button" onClick={() => options('inkSearch')}>
                <ScanIcon />
                {uiText('手写检索')}
              </button>
              <button type="button" onClick={() => options('stack')}>
                <Layers />
                {uiText('管理图层')}
                <ChevronRight />
              </button>
              <button type="button" onClick={toggleRuler}>
                <Ruler />
                {guide ? uiText('收起直尺') : uiText('使用直尺')}
                <ChevronRight />
              </button>
              <button type="button" disabled={locked} onClick={() => panel('text')}>
                <Type />
                {uiText('添加文本框')}
                <ChevronRight />
              </button>
              <button type="button" onClick={() => options('gallery')}>
                <Grid2x2 />
                {uiText('页面与 PDF')}
                <ChevronRight />
              </button>
              {more === 'settings' ? (
                <>
                  <button type="button" disabled={!current.length || locked} onClick={() => options('clear')}>
                    <Eraser />
                    {multiple ? uiText('清空当前图层') : uiText('清空本页')}
                  </button>
                  {count > 1 && (
                    <button className="mi-destruct" type="button" onClick={() => options('remove')}>
                      <Trash2 />
                      {uiText('删页')}
                    </button>
                  )}
                </>
              ) : (
                <div className="mi-ask">
                  <p role="status">
                    {more === 'clear' ? (multiple ? uiText('清空当前图层？') : uiText('清空本页笔迹？')) : uiText('删除这一页？')}
                  </p>
                  <button className="back-level" type="button" onClick={() => options('settings')}>
                    {uiText('取消')}
                  </button>
                  <button
                    type="button"
                    className="mi-destruct"
                    onClick={() => {
                      if (more === 'clear') replaceSheet(lines.filter((s) => layerOf(s) !== active))
                      else applyOrder(arrange({ ink, sheets, page }, 'remove'))
                    }}
                  >
                    {uiText('确认')}
                  </button>
                </div>
              )}
              <h3>{uiText('常用操作')}</h3>
              <p>
                <PenTip kind="pen" color="currentColor" />
                {uiText('再点一次钢笔可切换钢笔、圆珠笔和铅笔。')}
              </p>
              <p>
                <Lasso />
                {uiText('圈选后可拖动、改色或旋转。点双向箭头跨页移动、复制、识别文字或调整层次。')}
              </p>
              <p>
                <Undo2 />
                {uiText('点弯箭头撤销或重做，包括删页。')}
              </p>
              <p>
                <Hand />
                {uiText('双指缩放，放大后可单指平移。')}
              </p>
              <p>
                <Plus />
                {uiText('外接键盘用 PageUp 和 PageDown 翻页，Ctrl + Enter 添加一页。')}
              </p>
            </div>
          </Drawer>
        </div>,
        document.body,
      )
    ) : null
  const paper = (
    <div
      className="mi-stage"
      data-roll={roll}
      data-board={free}
      ref={stage}
      onWheel={(e) => {
        if ((free || roll) && !pending.current && !e.ctrlKey) {
          e.stopPropagation()
          zoomAt(
            view.k,
            view.x - e.deltaX - (e.shiftKey ? e.deltaY : 0),
            view.y - (e.shiftKey ? 0 : e.deltaY),
          )
        }
      }}
    >
      {roll &&
        nearby(sheets, page, view.y, scale * view.k, stageHeight).map((tile) => (
          <RollTile
            key={tile.page}
            page={tile.page}
            sheet={sheets[tile.page]}
            ink={ink}
            span={scale * view.k}
            height={tile.height}
            x={view.x}
            y={view.y + tile.offset}
            touch={(e) => neighbor(e, tile.page, tile.offset)}
          />
        ))}
      <div
        className="mi-paper"
        style={{
          width: scale,
          height: frame ? stageHeight : (scale * height) / width,
          transform:
            free || (view.k === 1 && !view.y && !view.x)
              ? 'none'
              : 'translate3d(' + view.x + 'px,' + view.y + 'px,0) scale(' + view.k + ')',
        }}
      >
        {frame ? (
          <BoardPaper frame={frame} sheet={layout} height={height} pixels={scale} />
        ) : (
          <PaperLayer {...layout} height={height} />
        )}
        {layout.photo && (
          <img
            src={layout.photo.src}
            className="mi-insert"
            draggable={false}
            alt=""
            style={photoStyle(layout.photo, windowBox)}
          />
        )}
        <canvas
          ref={board}
          className="ink-canvas"
          tabIndex={0}
          aria-label={uiText('手写板')}
          width={Math.round((frame ? scale : width) * raster)}
          height={Math.round((frame ? stageHeight : height) * raster)}
          onContextMenu={(e) => e.preventDefault()}
          onClick={() => {
            const a = tapped.current
            tapped.current = undefined
            if (!a || more !== 'place') return
            const match = current.findLast(
              (s) =>
                s.text &&
                s.points[0][0] <= a[0] &&
                s.points[1][0] >= a[0] &&
                s.points[0][1] <= a[1] &&
                s.points[1][1] >= a[1],
            )
            if (match) {
              select([match])
              options('edit')
            } else {
              place(a)
              options('text')
            }
          }}
          onPointerDown={begin}
          onPointerMove={move}
          onPointerLeave={() => {
            if (cursor.current && !pending.current) cursor.current.hidden = true
          }}
          onPointerUp={finish}
          onPointerCancel={finish}
          onLostPointerCapture={finish}
        />
        <canvas className="mi-live" ref={overlay} width={1} height={1} aria-hidden="true" />
        <div ref={cursor} className="mi-cursor" aria-hidden="true" hidden />
        {guide && <InkRuler guide={guide} change={straightedge} height={height} zoom={free ? 1 : view.k} />}
        {layout.photo && more === 'image' && (
          <PhotoHandle
            photo={layout.photo}
            box={windowBox}
            free={free}
            zoom={free ? 1 : view.k}
            close={() => options('')}
            apply={(photo) =>
              commit(
                ink,
                [],
                page,
                sheets.map((s, i) => (i === page ? { ...s, photo } : s)),
              )
            }
          />
        )}
      </div>
      {more === 'image' && (
        <span role="status" className="mi-pen-hint">
          {uiText('拖动图片或拉动右下角，轻点空白处完成')}
        </span>
      )}
      {more === 'place' && (
        <span role="status" className="mi-pen-hint">
          {uiText('点空白处输入文字，点文本框编辑')}
        </span>
      )}
      {tip && (
        <span role="status" className="mi-pen-hint">
          {uiText('已开启仅用笔，点右下角 ··· 关闭')}
        </span>
      )}
    </div>
  )
  const content = (
    <div
      className="mobile-ink"
      data-full={full}
      data-dock={dockTop ? 'start' : 'end'}
      data-folded={full && folded}
      onKeyDown={(e) => {
        if (
          pending.current ||
          e.target instanceof HTMLTextAreaElement ||
          e.target instanceof HTMLInputElement
        )
          return
        if (e.target === board.current && command(e.nativeEvent, 't')) {
          e.preventDefault()
          e.stopPropagation()
          panel('text')
          return
        }
        if (e.target === board.current && (e.key === 'PageDown' || e.key === 'PageUp')) {
          e.preventDefault()
          e.stopPropagation()
          movePage(limit(page + (e.key === 'PageDown' ? 1 : -1), 0, count - 1))
          return
        }
        if (e.target === board.current && command(e.nativeEvent, 'enter')) {
          e.preventDefault()
          e.stopPropagation()
          if (count < maxSheets) applyOrder(arrange({ ink, page, sheets }, 'append'))
          return
        }
        if (command(e.nativeEvent, 'a') && lines.length) {
          e.preventDefault()
          if (tool !== 'lasso') chooseTool('lasso')
          select(inLayer(tool === 'lasso' ? layer : 0))
          return
        }
        if (selectedActions && e.target === board.current) {
          if (command(e.nativeEvent, 'e')) {
            e.preventDefault()
            e.stopPropagation()
            exportArea()
            return
          }
          if (e.key === 'Backspace' || e.key === 'Delete') {
            e.preventDefault()
            removePicked()
            return
          }
          if (command(e.nativeEvent, 'd')) {
            e.preventDefault()
            copyPicked()
            return
          }
          if (e.key === 'Enter' && textItem) {
            e.preventDefault()
            panel('edit')
            return
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            if (more === 'rotation') options('')
            else select([])
            return
          }
          if (
            e.key === 'ArrowUp' ||
            e.key === 'ArrowDown' ||
            e.key === 'ArrowLeft' ||
            e.key === 'ArrowRight'
          ) {
            e.preventDefault()
            const n = e.shiftKey ? 20 : 3
            const moved = transform(
              selected,
              e.key === 'ArrowLeft' ? -n : e.key === 'ArrowRight' ? n : 0,
              e.key === 'ArrowUp' ? -n : e.key === 'ArrowDown' ? n : 0,
              1,
              free,
            )
            replacePicked(moved)
            return
          }
        }
        if (command(e.nativeEvent, 'z') || command(e.nativeEvent, 'z', true) || command(e.nativeEvent, 'y')) {
          e.preventDefault()
          history(!e.shiftKey && e.key.toLowerCase() === 'z')
        }
      }}
    >
      {full && (
        <div className="mi-heading">
          <button type="button" className="phone-bubble" aria-label={uiText('返回笔记')} onClick={closeFull}>
            <ChevronLeft />
          </button>
          <button
            type="button"
            className="mi-layer-title"
            aria-label={uiText('本页图层')}
            onClick={() => panel('stack')}
          >
            {locked ? <LockKeyhole /> : <Layers />}
            <span>{active === baseLayer ? (!multiple && !locked ? uiText('手写笔记') : uiText('原稿')) : active}</span>
            <ChevronDown />
          </button>
          {reference && icon('选文', <BookOpen />, () => toggleRef(!showRef), showRef)}
          <button
            type="button"
            className="mi-level"
            aria-label={uiText('缩放选项')}
            aria-expanded={more === 'zoom'}
            onClick={() => panel('zoom')}
          >
            {Math.round(view.k * 100)}%
          </button>
          <button
            type="button"
            className="phone-bubble solid"
            disabled={
              more === 'rotation' || (!!save && !ink.length && !sheets.some((s) => s.photo || s.transcript))
            }
            aria-label={save ? uiText('保存') : uiText('完成')}
            onClick={() => {
              closeFull()
              save?.()
            }}
          >
            <Check />
          </button>
        </div>
      )}
      {!full && (
        <div className="mi-inline-actions">
          <button
            type="button"
            className="mi-layer-inline"
            aria-label={uiText('本页图层')}
            onClick={() => panel('stack')}
          >
            {locked ? <LockKeyhole /> : <Layers />}
            <span>{active === baseLayer ? uiText('原稿') : active}</span>
            <ChevronDown />
          </button>
          {icon('直接输入文字', <Type />, textMode, more === 'place', locked)}
          {icon('直尺', <Ruler />, toggleRuler, !!guide)}
        </div>
      )}
      {tools}
      {full && showRef && reference && <blockquote className="mi-ref">{reference}</blockquote>}
      {paper}
      {full && (
        <div className="mi-row mi-zoom" hidden={more !== 'zoom'}>
          {icon(
            '缩小画布',
            <Minus />,
            () => zoomCenter(view.k - Math.min(0.5, view.k / 2)),
            undefined,
            view.k <= minZoom,
          )}
          <button
            type="button"
            data-ui-label="复位画布" aria-label={uiText('复位画布')}
            onClick={() => {
              options('')
              viewAt(reset)
            }}
          >
            {Math.round(view.k * 100)}%
          </button>
          {icon(
            '放大画布',
            <Plus />,
            () => zoomCenter(view.k + Math.min(0.5, view.k)),
            undefined,
            view.k >= maxZoom,
          )}
          {free && icon('画布导航', <MapPinned />, () => options('navigator'))}
          {icon(free ? '显示全部笔迹' : '铺满画布', <Expand />, () => {
            if (free) return showAll()
            const b = stage.current!.getBoundingClientRect()
            zoomAt(Math.min(5, Math.max(b.width / scale, (b.height * width) / (scale * height))), 0, 0)
          })}
        </div>
      )}
      {extra}
      <div className="mi-actions">
        {icon('上一张纸', <ChevronLeft />, () => movePage(page - 1), undefined, page === 0)}
        <button
          className="leaf-index"
          type="button"
          aria-label={uiText('整理手写页面')}
          onClick={() => panel('gallery')}
        >
          {page + 1} / {count}
          <ChevronDown />
        </button>
        {icon('下一张纸', <ChevronRight />, () => movePage(page + 1), undefined, page === count - 1)}
        {icon(
          '加一页',
          <Plus />,
          () => {
            applyOrder(arrange({ ink, page, sheets }, 'append'))
          },
          undefined,
          count >= maxSheets,
        )}
        <i />
        {icon('纸张样式', <Grid2x2 />, () => panel('paper'), more === 'paper')}
        <button
          type="button"
          aria-label={uiText('导出图片')}
          title={uiText('导出图片')}
          onClick={selectedActions || free ? exportArea : exportPage}
          disabled={!lines.length && !layout.photo}
        >
          <Download />
        </button>
        {icon('手写设置', <Ellipsis />, () => panel('settings'), more === 'settings')}
      </div>
      {!full && (
        <button type="button" className="mi-expand" onClick={() => fullscreen(true)}>
          {uiText('全屏书写')}
        </button>
      )}
    </div>
  )
  if (!full) return content
  return createPortal(
    <dialog
      ref={dialog}
      className="ink-window"
      aria-label={uiText('全屏手写板')}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (more) options('')
        else closeFull()
      }}
    >
      {content}
    </dialog>,
    document.body,
  )
}

function inkPages(ink: Stroke[], count: number) {
  const pages = Array.from({ length: count }, () => [] as Stroke[])
  for (const s of ink) pages[s.sheet ?? 0]?.push(s)
  return pages
}
