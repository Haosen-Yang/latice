import { uiText, interfaceLocale } from './i18n'
import { readingNumber, sectionLabel } from './reading-labels'
import { android } from './android'
import { BookArticle } from './BookArticle'
import { ReadingTable } from './ReadingTable'
import { SelectionTools } from './SelectionTools'
import { MarginPreview, MarginWriting } from './MarginWriting'
import { none as noErasure, type Erased } from './margin-erase'
import { completeSlice } from './hanzi'
import './reading60.css'
import { visibleTextEnd } from './visible-text'
import { PictureViewer, selectedPicture, type Pictures } from './PictureViewer'
import { ReadingMenu, ZoneMap, type ReaderAction } from './mobile-reading'
import { ReadingSeek } from './ReadingSeek'
import { prepareChapter, progressiveText } from './prepare-chapter'
import { columnRuns, prepareColumns } from './column-runs'
import {
  PageMotion,
  pageX,
  releaseVelocity,
  releasedPage,
  sampleSwipe,
  type SwipeSample,
  seekPosition,
  lastPage,
  stride,
  tapDirection,
  useAndroidReader,
} from './page-turn'
import './page-turn.css'
import { nativeApple } from './apple'
import { tintBrowserBar } from './screen'
import { composing, editing, command } from './keyboard'
import { ctrl, nativeReader, penShortcut } from './harmony/platform'
import { Glyph } from './Glyph'
import { ScanText } from './notes/ScanText'
import { shortcut } from './keyboard'
import { QuickNote, Marks, MobileInk } from './Deferred'
import { Assistant, Extract } from './Deferred'
import { Find, type Target } from './Find'
import { BookThumbnail, PickReference, ReadingPad, Reference, Divider } from './Study'
import { useLocate } from './locate'
import { footnotePreview, type FootnotePreview } from './footnotes'
import './footnotes.css'
import { useVoice, VoicePanel, VoiceStrip } from './voice'
import { useAppearance } from './appearance'
import { Paper, defaults } from './Panels'
import { useHighlights, selectionOffset } from './highlights'
import { firstVisibleOffset, isBookmark, markTarget, resumeEdition, sentenceAt } from './page-anchors'
import { positionWithText, reflowRatio } from './reader-resume'
import './reader-resume.css'
import { useBookmarkPull } from './bookmark-pull'
import { organizeNotes } from './notes/organize'
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  X,
  Check,
  BookmarkPlus,
  BookmarkMinus,
  Highlighter,
  MessageSquareText,
  BookOpen,
  Settings2,
  Ellipsis,
  Columns2,
  BookMarked,
  NotebookPen,
  FileOutput,
  PenLine,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Minimize2,
  Minus,
  Plus,
  Search,
  BatteryMedium,
  Headphones,
  Pause,
  Play,
} from 'lucide-react'
import { Drawer, Pairing, Settings, fontFamily, readColors, type Panel, type Prefs } from './Panels'
import { type Book, type Mark, type Content, type Position, pdfCorrections, percent } from './library'
import { beginning, setPosition, syncNow, useSync } from './sync'
import './reader.css'
import './reader-chrome.css'
import './page-marks.css'
import './epub-reading.css'
import './formats/office-reading.css'
import { currentEntry, documentOutline } from './reader-outline'
import type { ContentsEntry } from './formats/common'

const PdfPage = lazy(async () => ({ default: (await import('./pdf')).PdfPage }))
const DocumentPages = lazy(() => import('./formats/DocumentPages'))
const TextTools = lazy(() => import('./formats/TextTools'))
const HanziSheet = lazy(() => import('./HanziSheet'))
const clamp = (value: number, max = 1) => Math.min(max, Math.max(0, value))

// A WebView can report small moves below its own pan threshold. A press
// inside the tap radius must not turn into a drag that then springs back.
const tapSlop = 12
type PageSwipe = SwipeSample & {
  x: number
  y: number
  top: boolean
  bottom: boolean
  drag?: { index: number; last: number; top: number; height: number; width: number; peak: number }
}
type ReaderProps = {
  intent?: 'read' | 'mark' | 'write' | 'lookup' | 'extend'
  library: Book[]
  noteLibrary: Book[]
  openBook: (book: Book, pos: Position, mark: Pick<Mark, 'quote' | 'offset' | 'at'>) => void
  addNote: (book: Book, mark: Mark) => Promise<void>
  reviseNote: (book: Book, mark: Mark, base: Mark) => Promise<void>
  editNote?: (book: Book, mark: Mark) => void
  target?: Target
  own: boolean
  perBook: (enabled: boolean) => void
  book: Book
  content: Content
  onTextFormat?: (content: Content | File, initial: Position) => void
  initial?: Position
  prefs: Prefs
  change: (p: Prefs) => void
  update: (book: Book) => void
  exit: () => void
  notify: (m: string) => void
}
type Battery = EventTarget & { level: number }
const clockLabel = () => new Date().toLocaleTimeString(interfaceLocale(), { hour: '2-digit', minute: '2-digit' })
function Status({
  side,
  prefs,
  chapter,
  position,
  title,
  page,
  hideChapter,
}: {
  title: string
  page: string
  side: string
  prefs: Prefs
  chapter: string
  position: number
  hideChapter: boolean
}) {
  const [time, now] = useState(clockLabel)
  const [battery, charge] = useState<number>()
  useEffect(() => {
    const interval = setInterval(() => now(clockLabel()), 15000)
    let active = true
    let source: Battery | undefined
    const update = () => charge(Math.round(100 * source!.level))
    const device = navigator as Navigator & { getBattery?: () => Promise<Battery> }
    device
      .getBattery?.()
      .then((b) => {
        if (!active) return
        source = b
        update()
        b.addEventListener('levelchange', update)
      })
      .catch(() => {})
    return () => {
      active = false
      clearInterval(interval)
      source?.removeEventListener('levelchange', update)
    }
  }, [])
  const symbols: [string, ReactNode][] = [
    [prefs.bookTitle, <span className="cut">{title}</span>],
    [prefs.page, page],
    [
      prefs.chapter,
      <span className="cut" style={{ visibility: hideChapter ? 'hidden' : undefined }}>
        {chapter}
      </span>,
    ],
    [prefs.clock, time],
    [prefs.progress, percent(position)],
    [
      prefs.battery,
      battery !== undefined ? (
        <>
          <BatteryMedium />
          {battery}%
        </>
      ) : null,
    ],
  ]
  if (android ? !prefs.pageStatus : !prefs.showStatus) return null
  return (
    <div className="status-line" data-side={side} style={{ fontSize: prefs.barSize }}>
      {['l', 'c', 'r'].map((col) => (
        <div key={col}>
          {symbols.map(([pos, val], i) => (pos === side + col && val ? <span key={i}>{val}</span> : null))}
        </div>
      ))}
    </div>
  )
}
export function Reader({
  intent,
  library,
  noteLibrary,
  openBook,
  addNote,
  reviseNote,
  editNote,
  target,
  own,
  perBook,
  book,
  content,
  onTextFormat,
  initial: requested,
  prefs: p,
  change,
  update,
  exit,
  notify,
}: ReaderProps) {
  const { doc, pdf } = content
  const { entries } = useSync()
  const count = pdf?.count ?? doc!.chapters.length
  const paged = !!pdf || doc?.layout === 'slides'
  const imageBook = doc?.layout === 'slides' && /^(cbz|zip)$/i.test(book.format)
  const presentation = android && /^(PPTX|ODP)$/i.test(book.format) && !!doc
  const formatTool = imageBook
    ? '漫画版式'
    : presentation
      ? '幻灯片版式'
      : book.format === 'TXT'
        ? '文本整理'
        : ''
  const columns = android && !paged && p.turnAxis === 'horizontal'
  const [pagesInSection, setPagesInSection] = useState(1)
  const [stagedProgress, setStagedProgress] = useState<{ chapter: number; percent: number }>()
  const paginating = stagedProgress !== undefined
  const [settingsTab, selectSettings] = useState<string>()
  const instruction =
    intent === 'lookup'
      ? '长按选中文字，点「查字」'
      : intent === 'extend'
        ? columns
          ? '长按选字 → 更多 → 调整 → 下页'
          : '长按选字 → 更多 → 摘录，分次收进随读笔记'
        : ''
  const [hint] = useState(() => android && (!!instruction || !localStorage.getItem('latice-taught-turns')))
  const coach = useRef<HTMLDivElement>(null)
  const oldOffsets = book.id === 'classic-25288' ? doc?.oldOffsets : undefined
  const edition = oldOffsets ? { edition: 2 as const } : undefined
  const saved = entries[book.id]?.progress
  const recorded = useMemo(() => saved && resumeEdition(saved, oldOffsets), [saved, oldOffsets])
  const initial =
    requested &&
    (target?.mappedEnd !== undefined
      ? { ...requested, ...edition, chapter: target.chapter, textOffset: target.offset }
      : resumeEdition(requested, oldOffsets))
  const start = initial ?? recorded ?? beginning
  const [place, setPlace] = useState<Position>({
    ...start,
    ...edition,
    chapter: clamp(start.chapter, count - 1),
  })
  const { chapter, ratio } = place
  const [scale, zoom] = useState(1)
  const [panel, setPanel] = useState<
    | Panel
    | 'central'
    | 'guide'
    | 'voice'
    | 'tools'
    | 'pick'
    | 'extract'
    | 'footnote'
    | 'dictionary'
    | 'write'
    | 'table'
    | 'scan'
    | 'format'
    | 'marking'
    | 'pictures'
  >(
    intent === 'read'
      ? 'central'
      : intent === 'mark' && !pdf
        ? 'marking'
        : intent === 'write' && !paged
          ? 'write'
          : null,
  )
  useEffect(() => {
    if (!android || !pdf) return
    const scan = () => setPanel('scan')
    window.addEventListener('latice-pdf-ocr', scan)
    return () => window.removeEventListener('latice-pdf-ocr', scan)
  }, [pdf])
  const [side, setSide] = useState('')
  const [clip, sendClip] = useState<Mark>()
  const other = library.find((item) => item.id === side)
  const split = !!other || side === 'pad'
  const [notesTrail, preview] = useState<FootnotePreview[]>([])
  const noteOrigin = useRef<DOMRect | undefined>(undefined)
  const table = useRef<HTMLTableElement | undefined>(undefined)
  const footnote = notesTrail.at(-1)
  const [pictures, lightbox] = useState<Pictures>()
  const back = useRef<Position[]>([])
  const ahead = useRef<Position[]>([])
  const [jumpBack, showJumpBack] = useState<Position>()
  useEffect(() => {
    if (!jumpBack || panel) return
    const timer = window.setTimeout(() => showJumpBack(undefined), 6000)
    return () => clearTimeout(timer)
  }, [jumpBack, panel])
  const [focus, toggle] = useState(android)
  const immersive = android && focus
  const marking = panel === 'marking'
  const bars = panel === 'central'
  const [pageNote, setPageNote] = useState<Mark>()
  const [erased, hideStrokes] = useState<Erased>(noErasure)
  const flagPending = useRef(false)
  const pull = useBookmarkPull()
  const area = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!immersive) return
    const reader = area.current!.parentElement!
    const sides = ['top', 'right', 'bottom', 'left']
    window.laticeCutout = (...edges) => {
      edges.forEach((px, i) => {
        reader.style.setProperty('--cutout-' + sides[i], Math.ceil(px / window.devicePixelRatio) + 'px')
      })
    }
    window.LaticeReading?.fullscreen?.(true)
    return () => {
      delete window.laticeCutout
      sides.forEach((side) => reader.style.removeProperty('--cutout-' + side))
      window.LaticeReading?.fullscreen?.(false)
    }
  }, [immersive])
  const [headingVisible, setHeadingVisible] = useState(false)
  const [selection, select] = useState('')
  const { family } = useAppearance(p.fontId)
  const { family: english } = useAppearance(p.latinId)
  const offset = useRef<number | undefined>(undefined)
  const [tocTab, tab] = useState('目录')
  const [query, search] = useState('')
  const [hit, locate] = useState(target)
  const [jumpTo, jump] = useState('')
  const inner = useRef<HTMLDivElement>(null)
  const synced = useRef(recorded)
  const current = useRef(place)
  const inkPosition = useRef(place)
  const lastY = useRef(0)
  // Updated by restore on chapter/layout changes, font completion and image load.
  const columnLayout = useRef({ pitch: 0, last: 0 })
  const batchLayout = useRef<ReturnType<typeof prepareColumns>>(undefined)
  const progressFrame = useRef(0)
  const swipe = useRef<PageSwipe | null>(null)
  const [motion] = useState(() => new PageMotion())
  const pendingTurn = useRef<{ chapter: number; step: number } | undefined>(undefined)
  const resumeMotion = () => {
    const next = pendingTurn.current
    if (!next || next.chapter !== current.current.chapter || !area.current) return
    pendingTurn.current = undefined
    motion.arrive(area.current, next.step, p)
  }
  useLayoutEffect(() => {
    if (!android) return
    const stop = () => {
      motion.stop()
      cancelAnimationFrame(progressFrame.current)
      progressFrame.current = 0
      swipe.current = null
      pull.reset()
      pendingTurn.current = undefined
    }
    // If a menu interrupts travel before its first frame, its progress and
    // bookmark actions still need the latest destination.
    if (panel) setPlace(current.current)
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    document.addEventListener('visibilitychange', stop)
    media.addEventListener('change', stop)
    const view = area.current!
    if (pdf) view.addEventListener('latice-pdf-ready', resumeMotion)
    return () => {
      stop()
      media.removeEventListener('change', stop)
      document.removeEventListener('visibilitychange', stop)
      view.removeEventListener('latice-pdf-ready', resumeMotion)
    }
  }, [motion, p, focus, scale, bars ? null : panel, selection, side, pdf])
  const tap = useRef<{ x: number; y: number; time: number; touch: boolean } | null>(null)
  const tapTimer = useRef<number | undefined>(undefined)
  const [label, background, color] = readColors(p)
  useLayoutEffect(() => {
    tintBrowserBar(background)
    return () => tintBrowserBar()
  }, [background])
  const section = doc?.chapters[chapter]
  const vertical =
    book.format.toLowerCase() === 'epub' && p.epubDirection !== 'horizontal'
      ? p.epubDirection === 'vertical-rl'
        ? 'vertical-rl'
        : section?.writing
      : undefined
  const pageAxis = vertical ? 'scrollTop' : 'scrollLeft'
  const batch = columns && !vertical && !p.reverseSwipe && p.publisherLayout !== 'original'
  const typeface = fontFamily(p, family, english)
  // Reuse the geometry for pagination and margin marks. Changing brightness,
  // night mode or the volume buttons must not restart a chapter's layout.
  const flowStyle = useMemo(
    () =>
      ({
        maxWidth: p.width,
        fontSize: p.size,
        letterSpacing: p.letter,
        lineHeight: p.line,
        fontFamily: typeface,
        fontWeight: p.weight,
        paddingBlock: p.top,
        textAlign: p.align,
        ['--para']: p.paragraph + 'em',
      }) as React.CSSProperties,
    [
      p.width, p.size, p.letter, p.line, typeface, p.weight, p.top, p.align, p.paragraph,
      // Geometry also depends on the parent inset and the flow's CSS attributes.
      p.margin, p.indent, p.epubDirection, p.publisherLayout, p.reverseSwipe, columns,
    ],
  )
  const markup = useMemo(() => {
    if (!section || (android && (imageBook || presentation))) return ''
    const html = section.html
    return batch ? columnRuns(html) : html
  }, [section, batch, imageBook, presentation])
  const title = section?.title || '第 ' + (chapter + 1) + ' 页'
  const displayTitle = sectionLabel(section?.title, section?.automaticTitle, chapter, paged)
  useEffect(() => {
    localStorage.setItem('moyu-last-section', JSON.stringify({
      id: book.id, chapter, title: section?.title, automatic: section?.automaticTitle,
    }))
  }, [book.id, chapter, section?.title, section?.automaticTitle])
  const readEnd = useMemo(() => {
    if (!android || panel !== 'ai' || paged) return undefined
    return inner.current ? visibleTextEnd(inner.current) : 0
  }, [panel, paged, chapter])
  const statusVisible = android ? p.pageStatus : p.showStatus
  const showPage = statusVisible && p.page !== 'hide'
  const compactStatus =
    !focus &&
    p.showBar &&
    p.showStatus &&
    (['clock', 'battery', 'progress', 'chapter', 'bookTitle', 'page', 'barSize'] as const).every(
      (key) => p[key] === defaults[key],
    )
  const hideChapter =
    headingVisible ||
    (!!pdf && (showPage || (!focus && p.showBar))) ||
    (title === book.title && (!focus || (statusVisible && p.bookTitle !== 'hide')))
  const marks = book.marks || []
  const correction = pdf && marks.find((m) => m.pdfText && m.at.chapter === chapter)
  useLayoutEffect(() => {
    if (pdf) pdf.corrections = pdfCorrections(book.marks)
  }, [pdf, book.marks])
  const previewMarks = useMemo(
    () => (pageNote?.id === 0 && pageNote.quote ? [pageNote, ...(book.marks || [])] : book.marks),
    [book.marks, pageNote],
  )
  const { pins, readPins } = useHighlights(
    inner, area, current, chapter, previewMarks, !!pdf, motion, flowStyle, oldOffsets,
  )
  const visiblePins = pins.filter((pin) => pin.chapter === chapter && pin.mark.id)
  const flag = visiblePins.find((pin) => isBookmark(pin.mark))?.mark
  const comments = visiblePins.filter((pin) => !isBookmark(pin.mark))
  useLocate(inner, area, hit, chapter, !!pdf)
  // Keep the running title's space stable when the same heading scrolls out of view.
  useLayoutEffect(() => {
    const heading = inner.current?.querySelector('article > :is(h1,h2,h3):first-child')
    if (!heading || heading.textContent?.trim() !== title) {
      setHeadingVisible(false)
      return
    }
    const observer = new IntersectionObserver(([entry]) => setHeadingVisible(entry.isIntersecting), {
      root: area.current,
    })
    observer.observe(heading)
    return () => observer.disconnect()
  }, [chapter, title])
  useEffect(() => () => clearTimeout(tapTimer.current), [panel, chapter, focus])
  const [inkFirst, writeWithPen] = useState(false)
  const close = () => {
    lightbox(undefined)
    if (notesTrail.length) preview([])
    parentPanel.current = null
    jump('')
    search('')
    writeWithPen(false)
    setPageNote(undefined)
    setPanel(null)
  }
  function pageMark(text?: { quote: string; offset?: number }): Mark {
    // Keyboard and launcher actions can arrive between two frames. Anchor
    // the note to the committed destination, never the trailing page.
    if (!text && motion.moving) motion.stop()
    if (current.current.ratio) batchLayout.current?.finish()
    return {
      id: 0,
      at: current.current,
      label: title,
      note: '',
      quote: text?.quote || '',
      offset: text ? text.offset : !paged && inner.current ? firstVisibleOffset(inner.current) : undefined,
      color: text ? '#dea543' : undefined,
    }
  }
  function openPageNote(mark: Mark) {
    setPageNote(marking && pageNote && !mark.id ? { ...mark, color: pageNote.color } : mark)
    setPanel('note')
    window.getSelection()?.removeAllRanges()
    select('')
  }
  function beginNote(handwriting: boolean) {
    writeWithPen(handwriting)
    if (!android) {
      setPanel('note')
      return
    }
    if (handwriting) void MobileInk.warm().catch(() => {})
    openPageNote(selection ? selectedMark() : pageMark())
  }
  async function removePageMark(mark: Mark) {
    await organizeNotes([{ key: book.id + '/' + mark.id, book, mark }], { kind: 'trash' }, update)
    if (!isBookmark(mark)) notify(uiText('已移到最近删除'))
  }
  async function bookmark() {
    if (flagPending.current || current.current.chapter !== chapter) return
    if (panel === 'central') close()
    flagPending.current = true
    try {
      let active = flag
      if (motion.moving || positionTimer.current !== undefined) {
        motion.stop()
        active = readPins.current?.()?.find((pin) => pin.mark.id && isBookmark(pin.mark))?.mark
      }
      if (active) await removePageMark(active)
      else await addNote(book, pageMark())
      // A pull already announces its action at the top of the page.
      if (panel === 'central') notify(active ? uiText('已取消书签') : uiText('已添加书签'))
    } catch {
      notify(uiText('书签未能更新，请检查可用空间'))
    } finally {
      flagPending.current = false
    }
  }
  function selectedMark() {
    return pageMark({ quote: completeSlice(selection, 0, 2500), offset: offset.current })
  }
  function excerptToPad() {
    if (!selection.trim()) return
    sendClip(selectedMark())
    setSide('pad')
    window.getSelection()?.removeAllRanges()
    select('')
  }
  async function highlight(color?: string) {
    try {
      const mark = selectedMark()
      await addNote(book, color ? { ...mark, color } : mark)
      window.getSelection()?.removeAllRanges()
      select('')
      notify(uiText('已划线，轻点标记可写笔记'))
    } catch {
      notify(uiText('划线未保存，请检查可用空间'))
    }
  }
  const firstUpdate = useRef(true)
  const positionTimer = useRef<number | undefined>(undefined)
  function capturePosition(exact = true) {
    // A provisional page count must never escape into history or sync.
    // A local character anchor can already be captured on the visible page.
    if (exact && motion.moving) motion.stop()
    if (exact && current.current.ratio) batchLayout.current?.finish()
    const flow = inner.current
    if (
      !android ||
      paged ||
      !flow ||
      motion.moving ||
      pull.active() ||
      flow.dataset.chapterIndex !== String(current.current.chapter) ||
      document.querySelector('dialog[open]')
    )
      return
    // A seek can settle while the top and bottom bars are still open.
    // The caret probe accepts only text in the article, never a toolbar label.
    current.current = positionWithText(current.current, flow)
  }
  function anchorBeforeLayout() {
    if (!android || paged) return
    motion.stop()
    capturePosition(false)
    // A text anchor is sufficient to restart pagination. Fall back to the
    // full percentage only on a page without any usable text.
    if (current.current.ratio && current.current.textOffset === undefined) batchLayout.current?.finish()
  }
  // Passive cleanup runs after React has already detached the article.
  useLayoutEffect(
    () => () => {
      if (positionTimer.current !== undefined) capturePosition()
    },
    [],
  )
  const publishScroll = () => {
    if (positionTimer.current === undefined) return
    clearTimeout(positionTimer.current)
    positionTimer.current = undefined
    capturePosition()
    synced.current = current.current
    setPosition(book.id, current.current)
  }
  const commitPosition = () => {
    if (!document.hidden && (motion.moving || pull.active() || batchLayout.current?.pending())) {
      if (!motion.moving && current.current.ratio && current.current.textOffset === undefined)
        capturePosition(false)
      positionTimer.current = window.setTimeout(commitPosition, 45)
      return
    }
    publishScroll()
    setPlace(current.current)
  }
  useEffect(() => {
    if (!android) return
    const suspend = () => {
      // Android can take a held finger away without sending touchcancel.
      // Don't keep the chapter paused, or turn a stale tap into a release.
      tap.current = null
      if (positionTimer.current === undefined) return
      // Resolve a compositor turn before reading its text anchor. A pending
      // toolbar frame may be cancelled when the app enters the background.
      motion.stop()
      publishScroll()
      setPlace(current.current)
    }
    document.addEventListener('visibilitychange', suspend, true)
    window.addEventListener('pagehide', suspend, true)
    return () => {
      document.removeEventListener('visibilitychange', suspend, true)
      window.removeEventListener('pagehide', suspend, true)
      publishScroll()
    }
  }, [])
  const softenEdges = (node: HTMLDivElement) => {
    if (pdf) return
    node.toggleAttribute('data-before', node.scrollTop > 1)
    node.toggleAttribute('data-after', node.scrollHeight - node.clientHeight - node.scrollTop > 1)
  }
  function relocate(layout?: { pitch: number; last: number }) {
    const at = current.current
    if (!android || paged || at.chapter !== chapter || at.textOffset === undefined) return
    const ratio = reflowRatio(at, inner.current!, area.current!, layout)
    if (ratio === at.ratio) return
    // This is a local layout adjustment, not a new read. Avoid racing another
    // device by publishing only after the reader moves again.
    current.current = { ...at, ratio, percent: clamp((at.chapter + ratio) / count) }
    setPlace(current.current)
  }
  const restore = () => {
    const node = area.current!
    if ((pdf || imageBook) && inner.current?.querySelector('[data-continuous]')) return
    if (columns) {
      const flow = inner.current!
      const pitch = stride(flow)
      const last = lastPage(flow, pitch)
      if (motion.moving && columnLayout.current.pitch === pitch && columnLayout.current.last === last) return
      if (motion.moving) motion.stop(false)
      columnLayout.current = { pitch, last }
      relocate(columnLayout.current)
      const x = pageX(flow, Math.round(current.current.ratio * last), pitch)
      if (Math.abs(flow[pageAxis] - x) > 0.5) flow[pageAxis] = x
      setPagesInSection(last + 1)
      lastY.current = flow[pageAxis]
      node.removeAttribute('data-before')
      node.removeAttribute('data-after')
      return
    }
    if (motion.moving) motion.stop(false)
    relocate()
    const target = Math.round(current.current.ratio * Math.max(0, node.scrollHeight - node.clientHeight))
    node.scrollTop = target
    lastY.current = node.scrollTop
    softenEdges(node)
  }
  function go(index: number, offset = 0, publish = true, turning = false, textOffset?: number) {
    if (index < 0 || index >= count) return
    if (pull.active()) recoil()
    if (jumpBack && (turning || !publish)) showJumpBack(undefined)
    if (!turning && android) {
      motion.stop()
      pendingTurn.current = undefined
    }
    if (!turning && index === chapter && (offset > 0 || textOffset !== undefined))
      batchLayout.current?.finish()
    if (hit && hit.chapter !== index) locate(undefined)
    const next: Position = {
      ...edition,
      chapter: index,
      ratio: clamp(offset),
      percent: clamp((index + (paged ? 1 : offset)) / count),
    }
    if (android && !paged && textOffset !== undefined) next.textOffset = textOffset
    current.current = next
    if (android && turning && index === chapter && p.turnEffect !== 'none') {
      // The page is already committed in current. Let the first scroll frame
      // start before React updates the toolbar, even for repeated key events.
      if (!progressFrame.current)
        progressFrame.current = requestAnimationFrame(() => {
          progressFrame.current = 0
          setPlace(current.current)
        })
    } else setPlace(next)
    if (!publish) {
      clearTimeout(positionTimer.current)
      positionTimer.current = undefined
    } else if (android && (turning || (!paged && next.ratio > 0 && textOffset === undefined))) {
      clearTimeout(positionTimer.current)
      positionTimer.current = window.setTimeout(
        commitPosition,
        !turning || p.turnEffect === 'none' ? 80 : p.turnSpeed + 24,
      )
    } else {
      clearTimeout(positionTimer.current)
      positionTimer.current = undefined
      synced.current = next
      setPosition(book.id, next)
    }
    if (
      !turning &&
      index === chapter &&
      (columns ||
        textOffset !== undefined ||
        Math.abs(
          area.current!.scrollTop -
            next.ratio * Math.max(0, area.current!.scrollHeight - area.current!.clientHeight),
        ) > 1)
    )
      restore()
  }
  function remember() {
    capturePosition()
    const { chapter, ratio } = current.current
    const prev = back.current.at(-1)
    if (!prev || prev.chapter !== chapter || Math.abs(prev.ratio - ratio) > 0.001) {
      back.current.push(current.current)
      if (back.current.length > 60) back.current.shift()
    }
    ahead.current = []
    if (android) showJumpBack(back.current.at(-1))
  }
  function visit(index: number, ratio = 0, match?: Target) {
    if (!Number.isInteger(index) || index < 0 || index >= count) return
    if (match && index === chapter) batchLayout.current?.finish()
    remember()
    go(index, ratio)
    locate(match)
    close()
  }
  function visitMark(mark: Pick<Mark, 'at' | 'quote' | 'offset'>) {
    const match = markTarget(mark, oldOffsets)
    visit(match?.chapter ?? mark.at.chapter, mark.at.ratio, match)
  }
  function retrace(forward = false) {
    const destination = (forward ? ahead : back).current.pop()
    if (!destination) return
    showJumpBack(undefined)
    capturePosition()
    ;(forward ? back : ahead).current.push(current.current)
    go(destination.chapter, destination.ratio, true, false, destination.textOffset)
    locate(undefined)
    close()
  }
  function follow(a: HTMLElement) {
    if (!doc) return
    const note = footnotePreview(doc, a, chapter)
    if (note) {
      noteOrigin.current = a.getBoundingClientRect()
      preview([note])
      setPanel('footnote')
      return
    }
    if (a.dataset.noteFile !== undefined) {
      notify(uiText('没有找到这条注释。'))
      return
    }
    const index = Number(a.dataset.chapter)
    visit(index, 0, { chapter: index, quote: '', offset: 0, anchor: a.dataset.fragment })
  }
  function inking() {
    return pdf && inner.current?.querySelector('.moyu-pdf[data-inking="true"]')
  }
  function annotate() {
    close()
    window.dispatchEvent(new Event('latice-pdf-ink'))
  }
  function pageScroll() {
    if (!columns || motion.moving) return
    const flow = inner.current!
    const { last, pitch } = columnLayout.current
    if (!last || Math.abs(lastY.current - flow[pageAxis]) < 1) return
    const page = Math.round(Math.abs(flow[pageAxis]) / pitch)
    batchLayout.current?.finish()
    lastY.current = flow[pageAxis]
    go(chapter, page / Math.max(1, columnLayout.current.last))
  }
  function readPdfPage(index: number, fraction: number) {
    const next = { chapter: index, ratio: fraction, percent: (index + 1) / count }
    if (current.current.chapter !== index) setPlace(next)
    current.current = next
    if (positionTimer.current === undefined) positionTimer.current = window.setTimeout(commitPosition, 110)
  }
  function scroll() {
    if (columns || motion.moving) return
    const node = area.current!
    if (Math.abs(lastY.current - node.scrollTop) < 0.6) return
    clearTimeout(tapTimer.current)
    tap.current = null
    lastY.current = node.scrollTop
    if ((pdf || imageBook) && inner.current?.querySelector('[data-continuous]')) return
    softenEdges(node)
    const remaining = node.scrollHeight - node.clientHeight
    if (remaining <= 0) return
    const fraction = clamp(node.scrollTop / remaining)
    if (!android) return go(chapter, fraction)
    const next = {
      ...edition,
      chapter,
      ratio: fraction,
      percent: clamp((chapter + (paged ? 1 : fraction)) / count),
    }
    current.current = next
    if (positionTimer.current === undefined) positionTimer.current = window.setTimeout(commitPosition, 110)
  }
  const voice = useVoice({ book, chapter, content, go, area, inner, notify })
  const firstLayout = useRef(true)
  // Older bookmarks only record a percentage. Comparing that percentage to
  // a temporary page count could show a removable flag on the wrong page.
  const ratioOnlyMark = useMemo(
    () =>
      batch &&
      !!book.marks?.some(
        (mark) => mark.at.chapter === chapter && mark.at.ratio > 0 && !mark.quote && mark.offset === undefined,
      ),
    [batch, book.marks, chapter],
  )
  useLayoutEffect(() => {
    const container = inner.current!
    function completeColumns() {
      if (container !== inner.current || chapter !== current.current.chapter) return
      if (!batchLayout.current?.pending()) setStagedProgress(undefined)
      const at = current.current
      if (at.ratio && at.textOffset === undefined) {
        const layout = columnLayout.current
        const total = layout.pitch ? lastPage(container, layout.pitch) : 0
        if (total && total !== layout.last) {
          const ratio = Math.min(1, Math.round(at.ratio * layout.last) / total)
          current.current = { ...at, ratio, percent: (chapter + ratio) / count }
          setPlace(current.current)
        }
      }
      restore()
    }
    // A saved anchor or the line held during a size change identifies the
    // first viewport without laying out all following pages. Percent-only
    // positions, initial jumps and the final page need the exact extent.
    const at = current.current
    const resumeOffset =
      (!firstLayout.current || !initial) &&
      !hit &&
      at.ratio > 0 &&
      at.ratio < 1 &&
      at.textOffset !== undefined &&
      Number.isSafeInteger(at.textOffset) &&
      at.textOffset > 0
        ? at.textOffset
        : undefined
    firstLayout.current = false
    const canStage = !ratioOnlyMark && ((!at.ratio && !at.textOffset && !hit) || resumeOffset !== undefined)
    const runs = batch
      ? prepareColumns(
          container,
          canStage,
          completeColumns,
          () =>
            motion.moving ||
            !!swipe.current?.drag ||
            !!tap.current?.touch ||
            !!pull.active() ||
            !!area.current?.dataset.stylus,
          { progressive: canStage && progressiveText(markup), resumeOffset },
        )
      : undefined
    batchLayout.current = runs
    // A size change can interrupt an earlier batch. Its ratio describes a
    // prefix, so keep showing the last known progress for the same chapter.
    const percent = resumeOffset !== undefined && stagedProgress?.chapter === chapter
      ? stagedProgress.percent
      : at.percent
    setStagedProgress(runs?.pending() ? { chapter, percent } : undefined)
    restore()
    if (android && !pdf) resumeMotion()
    let frame = 0
    let pendingRefresh = false
    // All font chunks and image load events in a frame share one reflow.
    // A font finishing mid-turn should not snap the page to its destination.
    const refresh = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          pendingRefresh = columns && motion.moving
          if (pendingRefresh) return
          if (container === inner.current) {
            runs?.refresh()
            if (runs?.pending()) completeColumns()
            else restore()
          }
        })
    }
    const release = motion.onRest(() => {
      if (pendingRefresh) refresh()
    })
    const resize = new ResizeObserver(refresh)
    resize.observe(container)
    resize.observe(area.current!)
    if (columns) {
      container.addEventListener('load', refresh, true)
      document.fonts.addEventListener('loadingdone', refresh)
    }
    return () => {
      cancelAnimationFrame(frame)
      release()
      resize.disconnect()
      runs?.dispose()
      batchLayout.current = undefined
      container.removeEventListener('load', refresh, true)
      document.fonts.removeEventListener('loadingdone', refresh)
    }
  }, [chapter, flowStyle, scale, focus, markup, ratioOnlyMark])
  useEffect(() => {
    if (initial) go(initial.chapter, initial.ratio, true, false, initial.textOffset)
    else if (paged && !recorded) go(0)
    if (doc?.warnings?.length) notify(doc.warnings.join(' '))
    return () => {
      void syncNow()
    }
  }, [])
  useEffect(() => {
    if (firstUpdate.current) {
      firstUpdate.current = false
      return
    }
    if (!recorded || recorded === synced.current) return
    synced.current = recorded
    if (
      recorded.chapter !== current.current.chapter ||
      (android && !paged && recorded.textOffset !== undefined
        ? recorded.textOffset !== current.current.textOffset
        : Math.abs(recorded.ratio - current.current.ratio) > 0.00001)
    ) {
      go(clamp(recorded.chapter, count - 1), recorded.ratio, false, false, recorded.textOffset)
      notify(uiText('已同步另一台设备的阅读位置'))
    }
  }, [recorded])
  useEffect(() => {
    const capture = () => {
      const sel = window.getSelection()
      if (!panel || marking) {
        const valid =
          sel &&
          area.current?.contains(sel.anchorNode) &&
          area.current.contains(sel.focusNode) &&
          !sel.isCollapsed
        if (valid) {
          if (marking) setPanel(null)
          offset.current = selectionOffset(inner.current, sel)
        }
        select(valid ? sel.toString().trim() : '')
      }
    }
    document.addEventListener('selectionchange', capture)
    capture()
    return () => document.removeEventListener('selectionchange', capture)
  }, [panel])
  const pages = (direction: number) => {
    if (android) return turn(direction)
    const node = area.current!
    const edge = node.scrollHeight - node.clientHeight
    if (direction === 1 ? node.scrollTop >= edge - 2 : node.scrollTop <= 2)
      go(chapter + direction, direction === 1 ? 0 : 1)
    else node.scrollBy({ top: direction * node.clientHeight * 0.88, behavior: 'smooth' })
  }
  // A launcher shortcut should keep the page and its anchor, just like
  // the keyboard shortcut. Never replace a live editor or ongoing stroke.
  useLayoutEffect(() => {
    if (!android) return
    function note(event: Event) {
      if (panel === 'note') {
        event.preventDefault()
        return
      }
      if ((panel && !bars) || pictures || side || inking()) return
      event.preventDefault()
      beginNote((event as CustomEvent<string>).detail === 'ink')
    }
    document.addEventListener('latice-reader-note', note)
    return () => document.removeEventListener('latice-reader-note', note)
  })
  // Make reader shortcuts available on the first frame, even after an asynchronous import.
  useLayoutEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        composing(e) ||
        e.defaultPrevented ||
        (e.target instanceof Element && e.target.closest('.study-side,.study-grip'))
      )
        return
      if (android && !panel && !editing(e.target)) {
        if (command(e, 'd')) {
          e.preventDefault()
          void bookmark()
          return
        }
        if (command(e, ',')) {
          e.preventDefault()
          openSettings()
          return
        }
        if (command(e, '=') || command(e, '+', true) || command(e, '+') || command(e, '-')) {
          e.preventDefault()
          const by = e.key === '-' ? -1 : 1
          if (paged) zoom(Math.min(4, Math.max(0.4, scale + by * 0.2)))
          else {
            // Take the same anchor as the on-screen size controls before
            // changing the font. A turn may not have reached its save timer.
            anchorBeforeLayout()
            change({ ...p, size: Math.min(48, Math.max(12, p.size + by)) })
          }
          return
        }
        if (command(e, 'Home') || command(e, 'End')) {
          e.preventDefault()
          const toEnd = e.key === 'End'
          visit(toEnd ? count - 1 : 0, toEnd ? 1 : 0)
          return
        }
      }
      if (!panel && ctrl(e, 'i')) {
        e.preventDefault()
        setPanel('ai')
        return
      }
      if (!panel && ctrl(e, 'b')) {
        e.preventDefault()
        tab('书签笔记')
        setPanel('toc')
        return
      }
      if (!panel && (shortcut(e) || penShortcut(e) || ctrl(e, 'n'))) {
        e.preventDefault()
        beginNote(penShortcut(e))
        return
      }
      if ((marking || bars) && e.key === 'Escape') return close()
      if (bars && e.key.toLowerCase() === 't' && !e.ctrlKey && !e.metaKey) return close()
      if (!panel && !editing(e.target) && command(e, 'f')) {
        e.preventDefault()
        tab('搜索')
        setPanel('toc')
        return
      }
      if (panel || e.ctrlKey || e.altKey || e.metaKey || editing(e.target) || (e.shiftKey && e.key !== ' '))
        return
      if (e.key === 'Escape') return !android && focus ? toggle(false) : split ? setSide('') : exit()
      if (e.key === '[') retrace()
      else if (e.key === ']') retrace(true)
      else if (e.key.toLowerCase() === 't') android ? mobileMenu() : setPanel('tools')
      else if (e.key.toLowerCase() === 'j') {
        anchorBeforeLayout()
        setSide('pad')
        requestAnimationFrame(() =>
          document.querySelector<HTMLTextAreaElement>('.study-pad textarea')?.focus(),
        )
      } else if (e.key.toLowerCase() === 'l') setPanel('voice')
      else if (e.key === 'ArrowLeft') shift(android && p.reverseSwipe ? 1 : -1)
      else if (e.key === 'ArrowRight') shift(android && p.reverseSwipe ? -1 : 1)
      else if (android && e.key === 'Home') visit(chapter, 0)
      else if (android && e.key === 'End') visit(chapter, 1)
      else if (e.key === 'PageDown' || (e.key === ' ' && !(e.target as Element)?.matches('button')))
        pages(e.shiftKey ? -1 : 1)
      else if (e.key === 'PageUp') pages(-1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const outline = useMemo<ContentsEntry[]>(() => {
    if (panel !== 'toc' || tocTab !== '目录') return []
    if (pdf?.outline.length) return pdf.outline
    if (doc) return documentOutline(doc)
    return Array.from({ length: count }, (_, page) => ({ title: '第 ' + (page + 1) + ' 页', page }))
  }, [panel, tocTab, pdf, doc, count])
  const activeEntry = useMemo(() => currentEntry(outline, chapter, inner.current), [outline, chapter])
  const jumpForm = (panel === 'toc' || panel === 'menu') && (
    <form
      className="toc-jump"
      onSubmit={(e) => {
        e.preventDefault()
        visit(Number(jumpTo) - 1)
      }}
    >
      <label>
        <span>{paged ? uiText('页码') : uiText('章节')}</span>
        <input
          type="number"
          enterKeyHint="go"
          inputMode="numeric"
          min={1}
          max={count}
          required
          value={jumpTo}
          onChange={(e) => jump(e.target.value)}
          placeholder={String(chapter + 1)}
          aria-label={paged ? uiText('输入页码') : uiText('输入章码')}
        />
        <span> / {count}</span>
      </label>
      <button disabled={!Number.isInteger(+jumpTo) || +jumpTo < 1 || +jumpTo > count}>{uiText('跳转')}</button>
    </form>
  )
  const jumpRatio = (val: number) => {
    const dest = seekPosition(val, count, paged)
    if (!paginating && dest.chapter === chapter && dest.ratio === ratio) return
    remember()
    locate(undefined)
    go(dest.chapter, dest.ratio)
  }
  function passage(at: number) {
    const entry = doc?.chapters[at]
    return sectionLabel(paged ? undefined : entry?.title, entry?.automaticTitle, at, paged)
  }
  function describeSeek(value: number) {
    return passage(seekPosition(value, count, paged).chapter)
  }
  function recoil() {
    pull.reset()
    if (swipe.current?.drag && motion.moving && inner.current)
      motion.travel(inner.current, pageAxis, lastY.current, p, 0, columnLayout.current.pitch)
    swipe.current = null
    tap.current = null
  }
  function prepareNextPage(step = 1) {
    const runs = batchLayout.current
    if (!runs?.pending()) return
    const { last, pitch } = columnLayout.current
    const page = Math.round(current.current.ratio * last) + step
    if (page >= last) runs.ensurePage(page, pitch)
  }
  function turn(step: number, velocity = 0) {
    const view = area.current!,
      flow = inner.current!
    if (
      inking() ||
      (panel && !bars) ||
      selection ||
      !window.getSelection()?.isCollapsed ||
      current.current.chapter !== chapter
    ) {
      motion.stop()
      return
    }
    view.dispatchEvent(new Event('latice-will-turn'))
    if (bars) close()
    if (
      android &&
      ((pdf && flow.querySelector('.moyu-pdf[data-side]')) ||
        (imageBook && flow.querySelector('[data-comic-split]'))) &&
      !window.dispatchEvent(new CustomEvent('latice-pdf-column', { detail: step, cancelable: true }))
    ) {
      motion.stop()
      go(chapter, 0)
      view.scrollLeft = 0
      return
    }
    if (columns) {
      if (step > 0) prepareNextPage(step)
      const { last, pitch } = columnLayout.current
      const next = Math.round(current.current.ratio * last) + step
      if (next >= 0 && next <= last && last > 0) {
        lastY.current = pageX(flow, next, pitch)
        go(chapter, next / last, true, true)
        motion.travel(flow, pageAxis, lastY.current, p, velocity, pitch)
        return
      }
    } else if (!paged || flow.querySelector('[data-reflow]')) {
      const end = view.scrollHeight - view.clientHeight
      const distance = Math.max(30, view.clientHeight - Math.ceil(p.line * p.size * 1.2))
      const top = motion.moving ? lastY.current : view.scrollTop
      if (step > 0 ? top < end - 1 : top > 1) {
        lastY.current = clamp(top + step * distance, end)
        go(chapter, lastY.current / end, true, true)
        view.toggleAttribute('data-before', lastY.current > 1)
        view.toggleAttribute('data-after', end - lastY.current > 1)
        motion.travel(view, 'scrollTop', lastY.current, p)
        return
      }
    }
    const pair = !!flow.querySelector('[data-pair]')
    const next = pair && (step > 0 || chapter > 1) ? chapter + 2 * step : chapter + step
    if (next < 0 || next >= count) {
      if (columns && motion.moving) motion.travel(flow, pageAxis, lastY.current, p)
      if (next === count && !paged && current.current.ratio !== 1) go(chapter, 1)
      notify(next < 0 ? uiText('已是第一页') : uiText('已到最后一页'))
      return
    }
    motion.stop()
    if (!flow.querySelector('[data-continuous]')) pendingTurn.current = { chapter: next, step }
    go(next, step < 0 && !paged ? 1 : 0, true, true)
    if (pdf) view.scrollLeft = 0
  }
  useAndroidReader(p, !!panel || !!selection || !!voice.current || split, turn)
  function teach() {
    // Dismiss only the coach. Re-rendering the entire reader on touchstart
    // used to delay the very first page turn.
    if (!coach.current || coach.current.hasAttribute('aria-hidden')) return
    coach.current.setAttribute('aria-hidden', 'true')
    if (!instruction) localStorage.setItem('latice-taught-turns', '1')
  }
  useEffect(() => {
    if (!hint) return
    const timer = window.setTimeout(teach, 4700)
    return () => clearTimeout(timer)
  }, [hint])
  useEffect(() => {
    if (panel || selection || split) teach()
  }, [panel, !!selection, split])
  const parentPanel = useRef<'menu' | 'guide' | 'central' | null>(null)
  function openContents(section: string) {
    parentPanel.current = panel === 'menu' || panel === 'guide' || panel === 'central' ? panel : null
    tab(section)
    search('')
    jump('')
    setPanel('toc')
  }
  function returnToParent() {
    if (parentPanel.current === 'central') mobileMenu()
    else setPanel(parentPanel.current)
  }
  function mobileMenu() {
    motion.stop()
    pendingTurn.current = undefined
    // Showing the tools should not synchronously paginate the rest of the
    // chapter. A pending turn will publish when the count becomes exact.
    if (batchLayout.current?.pending()) capturePosition(false)
    else if (positionTimer.current !== undefined) publishScroll()
    else capturePosition()
    setPlace(current.current)
    teach()
    setPanel('central')
  }
  function inspectPicture(target: Element, explicit = false) {
    if (!doc || !inner.current || marking || (imageBook && android && !explicit)) return false
    const cell = android && !bars && target.tagName !== 'IMG' && target.closest('table')
    if (cell instanceof HTMLTableElement && !target.closest('a,button')) {
      table.current = cell
      setPanel('table')
      return true
    }
    const leaf = imageBook && target.closest<HTMLElement>('[data-comic-page]')
    const gallery = selectedPicture(leaf || inner.current, target, chapter)
    if (!gallery) return false
    lightbox(gallery)
    setPanel('pictures')
    return true
  }
  function tapPage(view: HTMLElement, clientX: number, clientY: number) {
    if (marking) {
      openPageNote(pageMark(sentenceAt(inner.current!, !!pdf, clientX, clientY)))
      return
    }
    if (bars) {
      const box = view.getBoundingClientRect()
      const direction = tapDirection((clientX - box.left) / box.width)
      return direction ? turn(direction) : close()
    }
    const comment =
      !motion.moving &&
      comments.find(
        (pin) =>
          pin.mark.quote &&
          pin.rects.some(
            (r) => clientX >= r.left && clientX <= r.right && clientY >= r.top - 2 && clientY <= r.bottom + 2,
          ),
      )
    if (comment) return openPageNote(comment.mark)
    const box = view.getBoundingClientRect()
    const direction = tapDirection((clientX - box.left) / box.width)
    if (direction) turn(direction)
    else mobileMenu()
  }
  // WebView can omit the compatibility click or snap its target to nearby text.
  // Consume a confirmed tap at release, before the menu opens under the finger.
  useLayoutEffect(() => {
    if (!android) return
    const view = area.current!
    const release = (event: TouchEvent) => {
      const start = tap.current
      if (!start?.touch) return
      tap.current = null
      const point = event.changedTouches[0]
      if (
        !point ||
        event.touches.length ||
        event.defaultPrevented ||
        (panel && !marking && !bars) ||
        pull.active() ||
        selection ||
        inking() ||
        !window.getSelection()?.isCollapsed ||
        swipe.current?.drag ||
        event.timeStamp - start.time > 450 ||
        Math.hypot(point.clientX - start.x, point.clientY - start.y) > tapSlop ||
        (event.target as Element).closest('a,button,input,select,textarea,summary,[contenteditable]')
      )
        return
      if (event.cancelable) event.preventDefault()
      swipe.current = null
      if (!inspectPicture(event.target as Element)) tapPage(view, point.clientX, point.clientY)
    }
    view.addEventListener('touchend', release, { passive: false })
    return () => view.removeEventListener('touchend', release)
  })
  function openSettings(t?: string) {
    if (!panel) anchorBeforeLayout()
    parentPanel.current = panel === 'guide' || panel === 'central' ? panel : null
    selectSettings(t)
    setPanel('settings')
  }
  function writeInMargin() {
    if (voice.current) voice.stop()
    window.getSelection()?.removeAllRanges()
    select('')
    setPanel('write')
  }
  function startInk() {
    tap.current = null
    swipe.current = null
    motion.stop()
    teach()
    pull.reset()
    const at = current.current
    const saved = synced.current
    // On resume the visible text is already exact. Keep the last saved
    // percentage for that same anchor, so a pen-down needn't lay out the
    // rest of a long chapter. The stroke gets its own offset at the nib.
    if (
      batchLayout.current?.pending() &&
      at.textOffset !== undefined &&
      saved?.chapter === at.chapter &&
      saved.textOffset === at.textOffset
    ) {
      inkPosition.current = saved
      return
    }
    if (at.ratio) batchLayout.current?.finish()
    inkPosition.current = current.current
  }
  function menuAction(a: ReaderAction) {
    switch (a) {
      case '目录':
      case '搜索':
      case '书签笔记':
        openContents(a)
        break
      case 'photo': {
        const first =
          inner.current?.querySelector('[data-comic-current] img') ||
          inner.current?.querySelector('article img')
        if (first) inspectPicture(first, true)
        break
      }
      case 'format':
        locate(undefined)
        setPanel('format')
        break
      case 'layout':
        locate(undefined)
        close()
        window.dispatchEvent(new Event('latice-pdf-layout'))
        break
      case 'exit':
        exit()
        break
      case 'annotate':
        annotate()
        break
      case 'ink':
        beginNote(true)
        break
      case 'note':
        openPageNote(pageMark())
        break
      case 'bookmark':
        void bookmark()
        break
      default:
        setPanel(a)
    }
  }
  const chapterPage = columns ? Math.round(ratio * (pagesInSection - 1)) + 1 : 0
  // Keep work out of the swipe and avoid preparing the whole book on import.
  const lastChapter = useRef(chapter)
  const direction = useRef(1)
  useLayoutEffect(() => {
    if (lastChapter.current !== chapter) direction.current = Math.sign(chapter - lastChapter.current)
    lastChapter.current = chapter
  }, [chapter])
  const nearStart = columns ? chapterPage <= 2 : ratio <= 0.14
  const nearEnd = columns ? chapterPage >= pagesInSection - 1 : ratio >= 0.82
  useEffect(() => {
    if (
      !android ||
      !doc ||
      paginating ||
      panel ||
      typeof requestIdleCallback !== 'function' ||
      !(nearStart || nearEnd || paged)
    )
      return
    const step = paged || (nearStart && nearEnd) ? direction.current : nearEnd ? 1 : -1
    const next =
      doc.chapters[chapter + step] ??
      ((nearStart && nearEnd) || paged ? doc.chapters[chapter - step] : undefined)
    if (!next) return
    const controller = new AbortController()
    let idle = 0,
      bitmap: HTMLImageElement | undefined
    const timer = window.setTimeout(
      () => {
        idle = requestIdleCallback(() => {
          if (document.hidden || controller.signal.aborted || document.documentElement.dataset.limited) return
          const html = next.html
          if (paged && html.length < 2400000) {
            const image = html.match(/<img[^>]*?src="(data:image\/[^"]+)"/i)
            if (image) {
              bitmap = new Image()
              bitmap.decoding = 'async'
              bitmap.src = image[1]
              void bitmap.decode?.().catch(() => {})
            }
          } else if (!paged) void prepareChapter(html, p, controller.signal, { idle: true })
        })
      },
      paged ? 60 : 150,
    )
    return () => {
      clearTimeout(timer)
      if (idle) cancelIdleCallback(idle)
      bitmap?.removeAttribute('src')
      controller.abort()
    }
  }, [doc, chapter, nearStart, nearEnd, paged, paginating, panel, p])
  const trail = android && panel === 'menu' && (back.current.length > 0 || ahead.current.length > 0) && (
    <div className="seek-trail" role="group" aria-label={uiText('跳转历史')}>
      {[false, true].map((forward) => {
        const at = (forward ? ahead : back).current.at(-1)
        if (!at) return null
        return (
          <button key={String(forward)} onClick={() => retrace(forward)}>
            {forward ? <ArrowRight /> : <ArrowLeft />}
            <span className="cut">
              {forward ? uiText('前进到') : uiText('回到')} {passage(at.chapter)}
            </span>
            <small>{percent(at.percent)}</small>
          </button>
        )
      })}
    </div>
  )
  // A page near the temporary end can look like 80% of a chapter that
  // actually has hundreds of pages. Show only the last known percentage.
  const progress = stagedProgress?.chapter === chapter ? stagedProgress.percent : place.percent
  const pageLabel = columns
    ? chapterPage + ' / ' + (paginating ? '…' : pagesInSection)
    : chapter + 1 + ' / ' + count
  const shift = (step: number) =>
    android ? turn(step) : p.mode === 'screen' && !paged ? pages(step) : go(chapter + step)
  const syncButton = nativeReader ? (
    <button
      className="icon tablet-write"
      title={nativeApple ? uiText('全屏手写 (⇧⌘P)') : uiText('全屏手写 (Ctrl+Shift+P)')}
      aria-label={nativeApple ? uiText('全屏手写 (⇧⌘P)') : uiText('全屏手写 (Ctrl+Shift+P)')}
      onClick={() => beginNote(true)}
    >
      <Glyph name="nib" />
    </button>
  ) : (
    <button
      className="icon sync-action"
      title={uiText('设备同步')}
      aria-label={uiText('设备同步')}
      onClick={() => setPanel('sync')}
    >
      <Cloud />
    </button>
  )
  return (
    <div className="reading-workspace" data-split={split}>
      <div
        className={'reader' + (focus ? ' focus' : '')}
        style={
          {
            background,
            color,
            '--reader-paper': background,
            '--reader-ink': color,
            '--page-inset': (columns ? p.top : 0) + 'px',
            '--column': (pdf ? 1040 : p.width) + 'px',
          } as React.CSSProperties
        }
        data-paper={label}
        data-tools={p.toolbar}
      >
        <Paper prefs={p} />
        {!focus ? (
          <div
            className="reader-header folio-head"
            role="group"
            aria-label={uiText('书本')}
            data-speaking={!!voice.current}
          >
            <button className="icon leave-book" title={uiText('返回书架')} data-ui-label="返回书架" aria-label={uiText('返回书架')} onClick={exit}>
              {android ? <ChevronLeft /> : <X />}
            </button>
            <button
              className="icon"
              title={android ? uiText('阅读工具栏') : uiText('更多阅读工具 (T)')}
              aria-keyshortcuts="T"
              data-ui-label={android ? '阅读工具栏' : '更多阅读工具'} aria-label={android ? uiText('阅读工具栏') : uiText('更多阅读工具')}
              aria-expanded={panel === (android ? 'central' : 'tools')}
              onClick={android ? mobileMenu : () => setPanel('tools')}
            >
              <Ellipsis />
            </button>
            {voice.current && (
              <button
                className="icon"
                aria-label={voice.paused ? uiText('继续朗读') : uiText('暂停朗读')}
                onClick={voice.toggle}
              >
                {voice.paused ? <Play /> : <Pause />}
              </button>
            )}
            <button
              className="running-title cut"
              title={uiText('专注阅读')}
              aria-label={uiText('专注阅读')}
              onClick={() => toggle(true)}
            >
              {p.showStatus && p.bookTitle !== 'hide' ? uiText('专注阅读') : book.title}
            </button>
            <button
              className="icon"
              data-ui-label="朗读" aria-label={uiText('朗读')}
              title={uiText('朗读 (L)')}
              aria-keyshortcuts="L"
              aria-expanded={panel === 'voice'}
              onClick={() => setPanel('voice')}
            >
              <Headphones />
            </button>
            <button
              className="icon"
              title={android ? (flag ? uiText('移除本页书签') : uiText('添加书签')) : uiText('添加书签或笔记')}
              aria-label={android ? (flag ? uiText('移除本页书签') : uiText('添加书签')) : uiText('添加书签或笔记')}
              aria-pressed={android ? !!flag : undefined}
              onClick={android ? () => void bookmark() : () => setPanel('note')}
            >
              <Glyph name="bookmark" solid={android ? !!flag : marks.some((m) => m.at.chapter === chapter)} />
            </button>
          </div>
        ) : (
          !android && (
            <button
              title={uiText('退出专注')}
              aria-label={uiText('退出专注')}
              className="icon unfocus"
              onClick={() => toggle(false)}
            >
              <Minimize2 />
            </button>
          )
        )}
        {(!immersive || statusVisible) && (
          <Status
            title={book.title}
            page={pageLabel}
            side="t"
            chapter={displayTitle}
            hideChapter={hideChapter}
            position={progress}
            prefs={p}
          />
        )}
        <div
          className={'read-area' + (pdf ? ' fixed' : '') + (pdf && p.nightPdf ? ' invert' : '')}
          data-columns={columns}
          style={
            pdf
              ? undefined
              : {
                  paddingInline:
                    !android && (panel === 'note' || panel === 'settings' || panel === 'ai')
                      ? 'max(min(' + p.margin + 'px, 19vw), min(4.3vw,58px))'
                      : 'min(' + p.margin + 'px, 19vw)',
                }
          }
          ref={area}
          onScroll={scroll}
          onPointerDown={(e) => {
            clearTimeout(tapTimer.current)
            if (inking()) {
              tap.current = null
              return
            }
            tap.current =
              e.isPrimary &&
              !e.button &&
              !e.shiftKey &&
              !e.ctrlKey &&
              !e.metaKey &&
              !selection &&
              window.getSelection()?.isCollapsed
                ? { x: e.clientX, y: e.clientY, time: e.timeStamp, touch: e.pointerType === 'touch' }
                : null
          }}
          onPointerCancel={() => {
            tap.current = null
          }}
          onTouchStart={(e) => {
            pull.reset()
            if (e.touches.length > 1) {
              recoil()
              return
            }
            swipe.current = null
            if (android) tap.current = null
            if (inking()) return
            if (android) teach()
            const t = e.touches[0]
            const target = e.target as Element
            if (android && !selection && window.getSelection()?.isCollapsed) {
              tap.current = { x: t.clientX, y: t.clientY, time: e.timeStamp, touch: true }
            }
            const horizontal = target.closest('pre,table,.read-area.fixed')
            if (
              t.clientX <= 24 ||
              t.clientX >= window.innerWidth - 24 ||
              selection ||
              target.closest('input,button,select,textarea,[contenteditable]') ||
              (horizontal && horizontal.scrollWidth > horizontal.clientWidth + 2) ||
              (window.visualViewport?.scale ?? 1) > 1.01
            )
              return
            const view = e.currentTarget
            if (columns && !panel && inner.current && motion.moving && !target.closest('a,summary,pre,table'))
              motion.hold(inner.current, p, columnLayout.current.pitch)
            if (
              android &&
              !panel &&
              scale <= 1 &&
              !motion.moving &&
              !target.closest('a,summary,pre,table') &&
              window.getSelection()?.isCollapsed
            ) {
              pull.begin(view, t, p.turnAxis === 'horizontal', flag?.id)
            }
            swipe.current = {
              x: t.clientX,
              y: t.clientY,
              top: view.scrollTop <= 1,
              bottom: view.scrollHeight - view.clientHeight - view.scrollTop <= 1,
              down: e.timeStamp,
              time: e.timeStamp,
              lastX: t.clientX,
              speed: 0,
            }
          }}
          onTouchMove={
            android
              ? (e) => {
                  const press = tap.current
                  if (
                    press &&
                    (e.touches.length !== 1 ||
                      Math.hypot(e.touches[0].clientX - press.x, e.touches[0].clientY - press.y) > tapSlop)
                  )
                    tap.current = null
                  if (pull.active() || marking) return
                  if (!columns) {
                    // Fixed pages don't move until release, but their short
                    // flicks should use the same recent samples as EPUBs.
                    if (p.turnAxis === 'horizontal' && swipe.current && e.touches.length === 1)
                      sampleSwipe(swipe.current, e.touches[0].clientX, e.timeStamp)
                    // A pan interrupts a tap-driven scroll at the visible line.
                    // A second tap retargets from the pending page.
                    if (motion.moving) {
                      motion.stop(false)
                      scroll()
                    }
                    return
                  }
                  const start = swipe.current
                  if (!start || e.touches.length !== 1 || selection || !window.getSelection()?.isCollapsed)
                    return
                  const touch = e.touches[0]
                  const dx = start.x - touch.clientX
                  const dy = start.y - touch.clientY
                  const flow = inner.current!
                  if (!start.drag) {
                    if (Math.hypot(dx, dy) <= tapSlop || Math.abs(dx) < Math.abs(dy) * 1.3) return
                    if (dx > 0) prepareNextPage()
                    const { last } = columnLayout.current
                    const { top, height, width } = e.currentTarget.getBoundingClientRect()
                    start.drag = {
                      last,
                      index: Math.round(current.current.ratio * last),
                      top,
                      height,
                      width,
                      peak: dx,
                    }
                    tap.current = null
                  }
                  if (
                    Math.abs(dx) > Math.abs(start.drag.peak) ||
                    (start.drag.peak * dx < 0 && Math.abs(dx) > 14)
                  )
                    start.drag.peak = dx
                  sampleSwipe(start, touch.clientX, e.timeStamp)
                  motion.drag(
                    flow,
                    dx,
                    p,
                    start.drag.index,
                    start.drag.last,
                    columnLayout.current.pitch,
                    (touch.clientY - start.drag.top) / Math.max(1, start.drag.height),
                  )
                }
              : undefined
          }
          onTouchCancel={recoil}
          onTouchEnd={(e) => {
            const start = swipe.current
            swipe.current = null
            const result = pull.finish(e.changedTouches[0], flag?.id)
            if (!start || marking) return
            const { x, y, top, bottom, drag } = start
            const t = e.changedTouches[0]
            const dx = x - t.clientX
            if (android) {
              if (
                e.touches.length ||
                scale > 1 ||
                selection ||
                inking() ||
                !window.getSelection()?.isCollapsed
              ) {
                if (drag) motion.stop()
                return
              }
              if (result && !drag) {
                tap.current = null
                if (result === 'toggle') void bookmark()
                return
              }
              const dy = y - t.clientY
              if (p.turnAxis === 'vertical') {
                if (Math.abs(dy) > 60 && Math.abs(dy) > Math.abs(dx) * 1.65 && (dy > 0 ? bottom : top)) {
                  tap.current = null
                  turn(Math.sign(dy))
                }
              } else {
                if (drag && t.clientX !== start.lastX)
                  motion.drag(
                    inner.current!,
                    dx,
                    p,
                    drag.index,
                    drag.last,
                    columnLayout.current.pitch,
                    (t.clientY - drag.top) / Math.max(1, drag.height),
                  )
                const velocity = releaseVelocity(start, t.clientX, e.timeStamp, dx, dy)
                const direction = releasedPage(
                  dx,
                  dy,
                  velocity,
                  drag?.width ?? e.currentTarget.clientWidth,
                  drag?.peak,
                )
                if (direction) {
                  tap.current = null
                  turn(direction * (p.reverseSwipe ? -1 : 1), velocity)
                } else if (drag) {
                  motion.travel(inner.current!, pageAxis, lastY.current, p, 0, columnLayout.current.pitch)
                }
              }
              return
            }
            if (
              !selection &&
              window.getSelection()?.isCollapsed &&
              scale <= 1 &&
              Math.abs(dx) > 75 &&
              Math.abs(dx) > Math.abs(t.clientY - y) * 2
            ) {
              tap.current = null
              shift(Math.sign(dx))
            }
          }}
          onClick={(e) => {
            const target = e.target as Element
            const start = tap.current
            tap.current = null
            if (inking() || !window.getSelection()?.isCollapsed) return
            const a = target.closest<HTMLElement>('a[data-chapter],a[data-note-file]')
            if (a && !marking) {
              e.preventDefault()
              follow(a)
              return
            }
            if (
              !start ||
              (panel && !marking && !bars) ||
              (!start.touch && e.detail > 1) ||
              e.timeStamp - start.time > 450 ||
              Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8 ||
              target.closest('a,button,input,select,textarea,summary,[contenteditable]')
            )
              return
            if (inspectPicture(target)) return
            if (android) {
              teach()
              tapPage(e.currentTarget, e.clientX, e.clientY)
              return
            }
            // A second mouse press starts word selection. Wait before moving the text.
            tapTimer.current = window.setTimeout(
              () => {
                if (window.getSelection()?.isCollapsed) toggle((value) => !value)
              },
              start.touch ? 0 : 260,
            )
          }}
        >
          <div
            ref={inner}
            data-chapter-index={chapter}
            data-extended={section && section.html.length > 9000 ? '' : undefined}
            data-pages={columns}
            data-custom-layout={p.publisherLayout === false ? '' : undefined}
            data-vertical={vertical}
            data-epub-direction={p.epubDirection}
            data-reverse={columns && !vertical && p.reverseSwipe}
            onScroll={columns ? pageScroll : undefined}
            className={
              pdf ? 'pdf-wrap' : 'flow' + (p.indent && !paged ? ' indent' : '') + (paged ? ' slides' : '')
            }
            style={pdf ? undefined : flowStyle}
          >
            {pdf ? (
              <Suspense fallback={<p>{uiText('正在渲染页面…')}</p>}>
                <PdfPage
                  visit={visit}
                  ratio={current.current.ratio}
                  onRead={readPdfPage}
                  locating={!!hit && hit.chapter === chapter}
                  annotate={intent === 'mark'}
                  book={pdf}
                  page={chapter}
                  scale={scale}
                  record={book}
                  update={update}
                  notify={notify}
                />
              </Suspense>
            ) : android && (imageBook || presentation) ? (
              <Suspense fallback={null}>
                <DocumentPages
                  doc={doc!}
                  page={chapter}
                  ratio={current.current.ratio}
                  onRead={readPdfPage}
                  comic={imageBook}
                  id={book.id}
                  tools={panel === 'format'}
                  close={close}
                  locating={!!hit && hit.chapter === chapter}
                />
              </Suspense>
            ) : (
              <BookArticle
                html={markup}
                paper={background}
                colors={p.publisherColors}
                source={p.publisherLayout === 'original' ? doc : undefined}
              />
            )}
          </div>
          {columns && !vertical && (p.turnEffect === 'slide' || p.turnEffect === 'cover') && (
            <span className="page-seam" data-paper={p.turnEffect} hidden aria-hidden="true" />
          )}
        </div>
        {android && (
          <>
            <div className="flag-pull" ref={pull.hint} hidden aria-hidden="true">
              <BookmarkPlus size={18} />
              <BookmarkMinus size={18} />
              <span />
            </div>
            {focus && flag && !bars && (
              <button
                className="page-flag"
                aria-label={uiText('移除本页书签')}
                onTouchStart={(e) => {
                  pull.reset()
                  if (e.touches.length === 1 && !panel && !motion.moving && !selection)
                    pull.begin(area.current!, e.touches[0], true, flag.id, e.currentTarget)
                }}
                onTouchCancel={recoil}
                onTouchEnd={(e) => {
                  const result = pull.finish(e.changedTouches[0], flag.id)
                  if (result === 'toggle') void bookmark()
                }}
                onClick={() => void bookmark()}
              >
                <span />
              </button>
            )}
            {!paged && (
              <MarginWriting
                key={book.id}
                book={book}
                root={inner}
                current={inkPosition}
                label={title}
                chapter={chapter}
                enabled={(!panel || panel === 'write') && !selection && !voice.current}
                manual={panel === 'write'}
                edit={writeInMargin}
                pins={visiblePins}
                hideStrokes={hideStrokes}
                update={update}
                notify={notify}
                close={close}
                dark={p.theme === 4}
                stop={startInk}
              />
            )}
            <div className="page-marks" aria-label={uiText('本页标记')}>
              {visiblePins.some((pin) => pin.mark.marginInk) && (
                <MarginPreview pins={visiblePins} dark={p.theme === 4} erased={erased} />
              )}

              {pins.map(
                (pin) =>
                  pin.fallback &&
                  pin.rects.map((r, i) => (
                    <i
                      key={pin.mark.id + '-' + i}
                      style={{
                        left: r.left,
                        top: r.top,
                        width: r.width,
                        height: r.height,
                        backgroundColor: pin.fallback + '55',
                      }}
                    />
                  )),
              )}
              {comments.map((pin) => (
                <button
                  className="page-comment"
                  key={pin.mark.id}
                  aria-label={
                    uiText('查看原文笔记 ') + (pin.mark.note || pin.mark.quote || pin.mark.label).slice(0, 34)
                  }
                  style={{ top: pin.top, color: pin.mark.color || undefined }}
                  onClick={() => openPageNote(pin.mark)}
                >
                  {pin.mark.note ||
                  pin.mark.ink?.length ||
                  pin.mark.photos?.length ||
                  pin.mark.links?.length ? (
                    <MessageSquareText />
                  ) : (
                    <Highlighter />
                  )}
                </button>
              ))}
            </div>
          </>
        )}
        {jumpBack &&
          !panel &&
          !selection &&
          !voice.current &&
          !split &&
          (jumpBack.chapter !== chapter || Math.abs(jumpBack.ratio - ratio) > 0.001) && (
            <button
              type="button"
              className="reader-jump-back"
              aria-label={uiText('返回跳转前的位置')}
              onClick={() => retrace()}
            >
              <ArrowLeft size={17} />
              {uiText('返回原处')}
            </button>
          )}
        {hint && (
          <div ref={coach} className="turn-coach" role="status">
            {instruction || (
              <>{uiText('点两侧翻页 · 点中央显隐工具栏 ·')} {p.turnAxis === 'vertical' ? uiText('右上方') : ''}{uiText('下拉切换书签')}</>
            )}
          </div>
        )}
        {marking && (
          <div className="selection-bar pick-sentence" role="group" aria-label={uiText('选择笔记位置')}>
            <span>{uiText('轻点原文选句')}</span>
            {!paged && <button onClick={writeInMargin}>{uiText('原页手写')}</button>}
            <button onClick={() => openPageNote(pageMark())}>{uiText('记整页')}</button>
            <button aria-label={uiText('取消选句')} onClick={close}>
              <X />
            </button>
          </div>
        )}
        {android && selection && !panel && inner.current && (
          <SelectionTools
            root={inner.current}
            value={selection}
            highlight={highlight}
            note={() => openPageNote(selectedMark())}
            dictionary={() => setPanel('dictionary')}
            ai={() => setPanel('ai')}
            voice={() => setPanel('voice')}
            pad={excerptToPad}
            inPad={side === 'pad'}
            notify={notify}
          />
        )}
        {!android && selection && !panel && side !== 'pad' && (
          <div className="selection-bar" onMouseDown={(e) => e.preventDefault()}>
            <button onClick={() => (android ? openPageNote(selectedMark()) : setPanel('note'))}>
              <BookmarkPlus />
              {uiText('记笔记')}
            </button>
            <button onClick={() => setPanel('ai')}>
              <Glyph name="assistant" />{uiText('问 AI')}
            </button>
            <button aria-label={uiText('朗读选文')} onClick={() => setPanel('voice')}>
              <Headphones />
              {uiText('朗读')}
            </button>
          </div>
        )}
        {(!immersive || statusVisible) && !compactStatus && (
          <Status
            title={book.title}
            page={pageLabel}
            side="b"
            chapter={displayTitle}
            hideChapter={hideChapter}
            position={progress}
            prefs={p}
          />
        )}
        {!focus && (
          <footer className="reader-footer folio-foot">
            <div className="reader-nav folio-controls" role="group" aria-label={uiText('阅读工具')}>
              <div className="folio-pair">
                <button
                  className="icon"
                  title={uiText('目录和书签')}
                  aria-label={uiText('目录和书签')}
                  aria-expanded={panel === 'toc'}
                  onClick={() => openContents('目录')}
                >
                  <Glyph name="chapters" />
                </button>
                <button
                  className="icon type-action"
                  title={uiText('阅读设置')}
                  aria-expanded={panel === 'settings'}
                  aria-label={uiText('阅读设置')}
                  onClick={() => openSettings()}
                >
                  <span aria-hidden="true">Aa</span>
                </button>
              </div>
              {p.showBar && (
                <div className="folio-steps">
                  <button
                    className="icon"
                    title={android || paged ? uiText('上一页') : uiText('上一章')}
                    aria-label={android || paged ? uiText('上一页') : uiText('上一章')}
                    disabled={chapter === 0 && (!android || paged || ratio <= 0)}
                    onClick={() => (android ? turn(-1) : go(chapter - 1))}
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    className="progress-btn"
                    style={
                      {
                        '--read-progress': progress * 100 + '%',
                        '--folio-ratio': progress,
                      } as React.CSSProperties
                    }
                    title={uiText('跳转')}
                    aria-label={[uiText('阅读进度'), percent(progress), readingNumber((chapter + 1) + ' / ' + count, paged), uiText('跳转')].join(' · ')}
                    aria-haspopup="dialog"
                    aria-expanded={panel === 'menu'}
                    onClick={() => setPanel('menu')}
                  >
                    {compactStatus && !paged
                      ? percent(progress)
                      : showPage
                        ? uiText('跳转')
                        : chapter + 1 + ' / ' + count}
                  </button>
                  <button
                    className="icon"
                    title={android || paged ? uiText('下一页') : uiText('下一章')}
                    aria-label={android || paged ? uiText('下一页') : uiText('下一章')}
                    disabled={chapter === count - 1 && (ratio >= 1 || (android && paged))}
                    onClick={() =>
                      android ? turn(1) : go(Math.min(chapter + 1, count - 1), chapter === count - 1 ? 1 : 0)
                    }
                  >
                    <ChevronRight />
                  </button>
                </div>
              )}
              <div className="folio-pair">
                <button
                  className="icon"
                  title={uiText('AI 阅读助手')}
                  aria-label={uiText('AI 阅读助手')}
                  aria-expanded={panel === 'ai'}
                  onClick={() => setPanel('ai')}
                >
                  <Glyph name="assistant" />
                </button>
                {syncButton}
              </div>
              {p.showBar && pdf && (
                <div className="tools zoom">
                  <button
                    className="icon"
                    title={uiText('缩小')}
                    aria-label={uiText('缩小')}
                    onClick={() => zoom(Math.max(0.4, scale - 0.2))}
                  >
                    <Minus />
                  </button>
                  <button title={uiText('适应宽度')} data-ui-label="适应宽度" aria-label={uiText('适应宽度')} onClick={() => zoom(1)}>
                    {Math.round(scale * 100)}%
                  </button>
                  <button
                    className="icon"
                    title={uiText('放大')}
                    aria-label={uiText('放大')}
                    onClick={() => zoom(Math.min(4, scale + 0.2))}
                  >
                    <Plus />
                  </button>
                  <button className="pdf-pen-entry" title={uiText('PDF 批注')} aria-label={uiText('PDF 批注')} onClick={annotate}>
                    <PenLine size={18} />
                    {uiText('批注')}
                  </button>
                </div>
              )}
            </div>
          </footer>
        )}
        {android && (
          <ReadingMenu
            visible={bars}
            listening={
              voice.current ? (
                <VoiceStrip voice={voice} visible={bars} open={() => menuAction('voice')} />
              ) : undefined
            }
            imageBook={imageBook}
            formatTool={formatTool}
            name={book.title}
            p={p}
            fixed={!!pdf}
            patch={(values) => change({ ...p, ...values })}
            title={section?.automaticTitle || title === book.title || paged ? '' : displayTitle}
            chapter={chapter}
            total={count}
            paged={paged}
            position={progress}
            pageLabel={columns ? pageLabel : undefined}
            seek={jumpRatio}
            describe={describeSeek}
            move={(step) => {
              remember()
              go(chapter + step)
              locate(undefined)
            }}
            action={menuAction}
            settings={openSettings}
            zoom={scale}
            resize={zoom}
            marked={!!flag}
          />
        )}
        {panel === 'guide' && (
          <Drawer kind="turn-guide" short title={uiText('阅读操作')} close={close} back={mobileMenu}>
            <ZoneMap />
            <div className="reader-handbook">
              <button onClick={() => openSettings('翻页')}>
                <Settings2 />
                <span>
                  {uiText('翻页与音量键')}
                  <small>
                    {p.turnAxis === 'horizontal'
                      ? (p.reverseSwipe ? uiText('向右') : uiText('向左')) + uiText('轻扫翻到下一页')
                      : paged
                        ? uiText('向上轻扫翻到下一页')
                        : uiText('滑到章末，再上滑进入下一章')}
                  </small>
                </span>
                <ChevronRight />
              </button>
              <button onClick={() => openContents('书签笔记')}>
                <NotebookPen />
                <span>
                  {uiText('书签与笔记')}
                  <small>
                    {p.turnAxis === 'vertical' ? uiText('从书页右上方下拉') : uiText('下拉书页')}{uiText('加书签，再下拉一次取消')}
                  </small>
                </span>
                <ChevronRight />
              </button>
              {!paged && (
                <button onClick={writeInMargin}>
                  <PenLine />
                  <span>
                    {uiText('原页手写')}<small>{uiText('触控笔直接落笔，点这里用手指写')}</small>
                  </span>
                  <ChevronRight />
                </button>
              )}
              <button onClick={() => menuAction(pdf ? 'annotate' : 'ink')}>
                <PenLine />
                <span>
                  {pdf ? uiText('PDF 批注') : uiText('手写笔记')}
                  <small>{pdf ? uiText('直接在原页书写和标记') : uiText('双指缩放，用套索移动笔迹')}</small>
                </span>
                <ChevronRight />
              </button>
            </div>
            <p className="reader-handbook-note">
              {pdf ? uiText('点缩放比例可恢复页宽。') : ''}
              {uiText('点中央收起工具栏。轻点原文标记可编辑。')}
              {!paged && uiText('长按文字可以查字。想跨页选文，点选文菜单中的「更多」再选「调整」。')}
            </p>
          </Drawer>
        )}
        {panel === 'tools' && (
          <Drawer
            title={uiText('阅读工具')}
            kind="read-tools"
            short
            back={android ? mobileMenu : undefined}
            close={close}
          >
            <div className="study-tools">
              <div className="volume-identity">
                <BookThumbnail book={book} />
                <div>
                  <strong>{book.title}</strong>
                  <small>{title !== book.title ? title : book.author || book.format}</small>
                </div>
              </div>
              {(back.current.length > 0 || ahead.current.length > 0) && (
                <div className="study-history" role="group" aria-label={uiText('跳转历史')}>
                  <button
                    aria-keyshortcuts="["
                    disabled={!back.current.length}
                    title={uiText('返回跳转前 ([)')}
                    onClick={() => retrace()}
                  >
                    <ArrowLeft />
                    {uiText('返回跳转前')}
                  </button>
                  <button
                    aria-keyshortcuts="]"
                    disabled={!ahead.current.length}
                    title={uiText('前进 (])')}
                    onClick={() => retrace(true)}
                  >
                    {uiText('前进')}
                    <ArrowRight />
                  </button>
                </div>
              )}
              {android && (
                <>
                  {!!formatTool && (
                    <button onClick={() => menuAction('format')}>
                      <Settings2 />
                      {formatTool}
                      <ChevronRight />
                    </button>
                  )}
                  {!p.showBar && (
                    <button onClick={() => setPanel('menu')}>
                      <BookOpen />
                      {uiText('阅读进度')}
                      <ChevronRight />
                    </button>
                  )}
                  <button onClick={() => openContents('书签笔记')}>
                    <BookMarked />
                    {uiText('书签与笔记')}
                    <ChevronRight />
                  </button>
                </>
              )}
              {android && !paged && (
                <button aria-label={uiText('原页手写')} onClick={writeInMargin}>
                  <PenLine />
                  <span className="study-description">
                    {uiText('原页手写')}<small>{uiText('触控笔可直接在正文上写')}</small>
                  </span>
                  <ChevronRight />
                </button>
              )}
              <button onClick={() => setPanel('pick')}>
                <Columns2 />
                {uiText('对照阅读')}
                {other && (
                  <small aria-hidden="true" className="cut">
                    {other.title}
                  </small>
                )}
                <ChevronRight />
              </button>
              <button
                aria-label={uiText('随读笔记')}
                onClick={() => {
                  setSide('pad')
                  close()
                }}
              >
                <NotebookPen />
                <span className="study-description">
                  {uiText('随读笔记')}<small>{uiText('多段摘录保留各自的出处')}</small>
                </span>
                <kbd aria-hidden="true">J</kbd>
                <ChevronRight />
              </button>
              {pdf && !android && (
                <button onClick={annotate}>
                  <PenLine />
                  {uiText('PDF 批注')}<kbd aria-hidden="true">P</kbd>
                  <ChevronRight />
                </button>
              )}
              <button onClick={() => setPanel('extract')}>
                <FileOutput />
                {uiText('导出正文')}
                <ChevronRight />
              </button>
              {android && (
                <button onClick={() => setPanel('guide')}>
                  <BookOpen />
                  {uiText('操作指南')}
                  <ChevronRight />
                </button>
              )}
            </div>
          </Drawer>
        )}
        {panel === 'pick' && (
          <PickReference
            back={other ? undefined : () => setPanel('tools')}
            books={library}
            primary={book}
            choose={(id) => {
              setSide(id)
              close()
            }}
            close={close}
          />
        )}
        {panel === 'extract' && (
          <Extract
            back={() => setPanel('tools')}
            book={book}
            content={content}
            chapter={chapter}
            close={close}
          />
        )}
        {panel === 'pictures' && pictures && doc && (
          <PictureViewer
            doc={doc}
            initial={pictures}
            close={(page) => {
              if (doc.layout === 'slides' && chapter !== page) visit(page, 0)
              else close()
            }}
          />
        )}
        {panel === 'dictionary' && (
          <Suspense
            fallback={
              <span className="panel-wait" role="status">
                {uiText('正在查字…')}
              </span>
            }
          >
            <HanziSheet
              value={selection}
              source={inner.current}
              offset={offset.current}
              content={content}
              jump={(match) => {
                window.getSelection()?.removeAllRanges()
                select('')
                visit(match.chapter, 0, match)
              }}
              close={close}
              save={async (note) => {
                await addNote(book, { ...selectedMark(), note })
                window.getSelection()?.removeAllRanges()
                select('')
                close()
                notify(
                  note.endsWith('#生词') ? uiText('已存到笔记，搜索“生词”可找到') : uiText('已保存，可在笔记里搜索“生字”'),
                )
              }}
            />
          </Suspense>
        )}
        {panel === 'table' && table.current && (
          <ReadingTable source={table.current} close={close} notify={notify} />
        )}
        {panel === 'footnote' && footnote && (
          <Drawer
            title={uiText('脚注')}
            heading={footnote.label ? uiText('脚注 ') + footnote.label : uiText('脚注')}
            kind="footnote"
            origin={noteOrigin.current}
            short
            back={notesTrail.length > 1 ? () => preview(notesTrail.slice(0, -1)) : undefined}
            close={close}
          >
            <div
              className="footnote-content"
              onClick={(e) => {
                const control = (e.target as Element).closest<HTMLElement>('button[data-footnote]')
                if (!doc || !control) return
                const nested = footnotePreview(doc, control, footnote.dest?.chapter ?? -1)
                if (!nested) return notify(uiText('没有找到这条注释。'))
                const index = notesTrail.findIndex(
                  (note) => note.html === nested.html && note.label === nested.label,
                )
                preview(index < 0 ? [...notesTrail.slice(-11), nested] : notesTrail.slice(0, index + 1))
                e.currentTarget.closest('.sheet-body')?.scrollTo(0, 0)
              }}
            >
              <BookArticle html={footnote.html} colors={p.publisherColors} />
            </div>
            {footnote.dest && (
              <button
                className="footnote-visit"
                onClick={() => {
                  if (footnote.dest) visit(footnote.dest.chapter, 0, footnote.dest)
                }}
              >
                {uiText('前往注释')}
                <ArrowRight size={17} />
              </button>
            )}
          </Drawer>
        )}
        {panel === 'menu' && (
          <Drawer title={uiText('阅读进度')} kind="progress" close={close} short done>
            <div className="reader-nav seek-sheet">
              <div className="seek-summary">
                <p className="seek-title">{displayTitle}</p>
                {!compactStatus && <strong>{percent(progress)}</strong>}
              </div>
              <div className="folio-track">
                <ReadingSeek position={progress} seek={jumpRatio} describe={describeSeek} />
              </div>
              {trail}
              {compactStatus && (
                <Status
                  title={book.title}
                  page={pageLabel}
                  side="b"
                  chapter={displayTitle}
                  hideChapter={hideChapter}
                  position={progress}
                  prefs={p}
                />
              )}
              {android && count > 1 && jumpForm}
              <button className="seek-jump" onClick={() => openContents('目录')}>
                <Glyph name="chapters" />
                <span>{android ? uiText('查看目录') : paged ? uiText('跳转到页码') : uiText('跳转到章节')}</span>
                <span>
                  {android
                    ? paged
                      ? uiText('共 ') + count + uiText(' 页')
                      : uiText('共 ') + count + uiText(' 章')
                    : chapter + 1 + ' / ' + count}
                </span>
                <ChevronRight />
              </button>
            </div>
          </Drawer>
        )}
        {panel === 'settings' && (
          <Settings
            close={close}
            initialTab={settingsTab}
            epub={book.format.toLowerCase() === 'epub'}
            backToMenu={settingsTab ? returnToParent : undefined}
            prefs={p}
            change={change}
            fixed={!!pdf}
            own={own}
            perBook={perBook}
          />
        )}
        {panel === 'sync' && <Pairing close={close} />}
        {panel === 'voice' && (
          <VoicePanel
            book={book}
            voice={voice}
            selection={selection}
            paged={paged}
            title={title}
            close={close}
          />
        )}
        {panel === 'ai' && (
          <Assistant
            close={close}
            reading={{ book, content, selection, offset: offset.current, at: place, readEnd }}
            books={android ? library : [book]}
            save={addNote}
            update={update}
            prefs={pdf ? undefined : p}
            change={change}
            own={own}
            jump={(s) => {
              if (s.bookId !== book.id) {
                const origin = library.find((item) => item.id === s.bookId)
                if (origin) {
                  close()
                  openBook(origin, s.at, s)
                }
                return
              }
              visit(s.at.chapter, s.at.ratio, { chapter: s.at.chapter, offset: s.offset, quote: s.quote })
            }}
          />
        )}
        {android && panel === 'format' && doc && book.format === 'TXT' && onTextFormat && (
          <Suspense fallback={null}>
            <TextTools book={book} place={place} close={close} apply={onTextFormat} doc={doc} />
          </Suspense>
        )}
        {android && panel === 'scan' && pdf && (
          <ScanText
            pdf
            source={pdf.scan ? (canvas, signal) => pdf.scan!(chapter, canvas, signal) : undefined}
            correction={correction?.note}
            close={close}
            apply={async (note) => {
              if (correction) await reviseNote(book, { ...correction, note }, correction)
              else
                await addNote(book, {
                  id: Date.now(),
                  label: title,
                  at: place,
                  quote: '',
                  note,
                  pdfText: true,
                })
              notify(correction ? uiText('已校订本页文字') : uiText('已存到本页笔记'))
            }}
          />
        )}
        {panel === 'note' && (
          <QuickNote
            library={noteLibrary}
            handwriting={inkFirst}
            book={book}
            onPage={!!pageNote}
            pickSentence={(color) => {
              setPageNote({ ...pageMark(), color })
              setPanel('marking')
            }}
            existing={pageNote?.id ? pageNote : undefined}
            remove={
              pageNote?.id
                ? async () => {
                    await removePageMark(pageNote)
                    close()
                  }
                : undefined
            }
            anchor={
              pageNote ?? {
                at: place,
                label: title,
                quote: selection.slice(0, 2500),
                offset: selection ? offset.current : undefined,
              }
            }
            save={pageNote?.id ? (book, mark) => reviseNote(book, mark, pageNote) : addNote}
            close={close}
            notify={notify}
          />
        )}
        {panel === 'toc' && (
          <Drawer
            title={uiText('目录和书签')}
            kind="toc"
            close={close}
            back={android && parentPanel.current ? returnToParent : undefined}
          >
            <div className="choices toc-tabs" role="group" aria-label={uiText('查阅方式')}>
              {['目录', '搜索', '书签笔记'].map((name) => (
                <button
                  key={name}
                  aria-pressed={tocTab === name}
                  className={tocTab === name ? 'chosen' : ''}
                  onClick={(event) => {
                    tab(name)
                    event.currentTarget.closest('.sheet-body')?.scrollTo(0, 0)
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
            {android && tocTab === '目录' && (
              <div className="toc-edition">
                <BookThumbnail book={book} />
                <div>
                  <strong className="cut">{book.title}</strong>
                  <span className="cut">
                    {book.author || book.format} · {count} {paged ? uiText('页') : uiText('章')}
                  </span>
                </div>
                <small>{percent(progress)}</small>
              </div>
            )}
            {tocTab === '目录' ? (
              <>
                {(!android || count > 1 || outline.length > 1) && (
                  <>
                    <label className="read-find">
                      <Search aria-hidden="true" />
                      <input
                        aria-label={uiText('搜索目录')}
                        type="search"
                        placeholder={android ? (paged ? uiText('搜索目录标题') : uiText('搜索章节名')) : uiText('搜索目录')}
                        value={query}
                        onChange={(e) => search(e.target.value)}
                      />
                    </label>
                    {(!android || count > 1) && jumpForm}
                  </>
                )}
                <div className="toc">
                  {outline
                    .filter((item) => item.title.toLowerCase().includes(query.trim().toLowerCase()))
                    .map((item, i) => {
                      const { title, page, anchor, depth } = item
                      const current = item === activeEntry
                      return (
                        <button
                          aria-current={current ? 'location' : undefined}
                          className={current ? 'chosen' : ''}
                          key={i}
                          onClick={() =>
                            visit(
                              page,
                              0,
                              anchor ? { chapter: page, quote: '', offset: 0, anchor } : undefined,
                            )
                          }
                        >
                          <span style={depth ? { paddingInlineStart: Math.min(depth, 3) * 16 } : undefined}>
                            {pdf && !pdf.outline.length ? readingNumber(page + 1, true)
                              : sectionLabel(title, doc?.chapters[page]?.automaticTitle, page, paged)}
                          </span>
                          {current && <Check size={17} aria-hidden="true" />}
                          {count > 1 && <small>{page + 1}</small>}
                        </button>
                      )
                    })}
                </div>
                {query && (
                  <p role="status" className="toc-missing">
                    {uiText('目录中没有找到“')}{query}”
                  </p>
                )}
              </>
            ) : tocTab === '搜索' ? (
              <Find
                doc={doc}
                pdf={pdf}
                onPick={(match) => {
                  visit(match.chapter, 0, match)
                }}
              />
            ) : (
              <Marks
                editNote={editNote}
                books={[book]}
                library={noteLibrary}
                update={update}
                query=""
                compact
                open={(origin, pos, mark) => {
                  if (origin.id !== book.id) {
                    close()
                    openBook(origin, pos, mark)
                    return
                  }
                  visitMark(mark)
                }}
              />
            )}
          </Drawer>
        )}
      </div>
      {split && (
        <>
          <Divider />
          {side === 'pad' ? (
            <ReadingPad
              insert={clip}
              inserted={() => sendClip(undefined)}
              library={noteLibrary}
              update={update}
              book={book}
              anchor={{
                at: place,
                label: title,
                quote: selection.slice(0, 2500),
                offset: selection ? offset.current : undefined,
              }}
              addNote={addNote}
              close={() => setSide('')}
              notify={notify}
              jump={visitMark}
            />
          ) : (
            other && (
              <Reference
                key={other.id}
                book={other}
                start={other.id === book.id ? place : (entries[other.id]?.progress ?? beginning)}
                primaryChapter={chapter}
                typeface={typeface}
                publisherLayout={p.publisherLayout}
                publisherColors={p.publisherColors}
                change={() => setPanel('pick')}
                close={() => setSide('')}
                addNote={addNote}
                notify={notify}
              />
            )
          )}
        </>
      )}
    </div>
  )
}
