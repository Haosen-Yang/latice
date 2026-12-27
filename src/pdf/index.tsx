import { uiText } from '../i18n'
import { android } from '../android'
import { createPortal } from 'react-dom'
import {
  BookOpen,
  BookOpenCheck,
  Check,
  Columns2,
  File,
  Rows2,
  ScanText,
  Scissors,
  AlignLeft,
  LibraryBig,
} from 'lucide-react'
import { Reflow } from './reflow'
import { sourceText, readingPage, type ReadingPage } from './reading-order'
import { Drawer } from '../Drawer'
import {
  readLayout,
  columnBox,
  pageBox,
  analysePage,
  trimStrength,
  sliderRail,
  type PdfLayout,
} from './layout'
import { Continuous } from './Continuous'
import { AdjacentRaster } from './prewarm'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  getDocument,
  GlobalWorkerOptions,
  TextLayer,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type RenderTask,
} from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { Book } from '../library'
import { composing, editing } from '../keyboard'
import { pageInk, paintPage } from './ink'
import { PageInk } from './PageInk'
import './pdf.css'
import { PaperIndex } from './PaperIndex'
import { InternalLinks } from './InternalLinks'
import './paper.css'

GlobalWorkerOptions.workerSrc = workerUrl

export interface PdfBook {
  count: number
  title?: string
  author?: string
  outline: { title: string; page: number }[]
  cover?: string
  corrections?: Map<number, string>
  text(page: number, original?: boolean): Promise<string>
  readingText?(page: number): Promise<string>
  reflowPage?(page: number): Promise<ReadingPage>
  scan?(page: number, canvas: HTMLCanvasElement, signal: AbortSignal): Promise<void>
  destroy(): void
  document: PDFDocumentProxy
}

async function readOutline(doc: PDFDocumentProxy) {
  const nodes = await doc.getOutline()
  const entries: NonNullable<typeof nodes> = []
  const pending = [...(nodes ?? [])].reverse()
  while (pending.length) {
    const node = pending.pop()!
    for (let i = node.items.length - 1; i >= 0; i--) pending.push(node.items[i])
    if (node.dest != null && node.title.trim()) entries.push(node)
  }
  // A large outline can require thousands of worker replies. Pipeline a
  // bounded set, preserving the tree order even when destinations repeat.
  const resolved: PdfBook['outline'] = new Array(entries.length)
  let next = 0
  async function resolveEntries() {
    while (next < entries.length) {
      const i = next++
      const { title, dest } = entries[i]
      const target = typeof dest === 'string' ? await doc.getDestination(dest).catch(() => null) : dest
      const ref = target?.[0]
      if (ref == null) continue
      const page = typeof ref === 'number' ? ref : await doc.getPageIndex(ref).catch(() => -1)
      if (Number.isInteger(page) && page >= 0 && page < doc.numPages)
        resolved[i] = { title: title.trim(), page }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, entries.length) }, resolveEntries))
  return resolved.filter(Boolean)
}

async function thumbnail(doc: PDFDocumentProxy) {
  const page = await doc.getPage(1)
  const { width, height } = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({
    scale: Math.min(288 / width, 420 / height),
  })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  try {
    await page.render({ canvas, viewport }).promise
    return canvas.toDataURL('image/jpeg', 0.84)
  } finally {
    releaseRaster(canvas)
    page.cleanup()
  }
}

export async function openPdf(file: File, bytes?: ArrayBuffer, makeCover = true): Promise<PdfBook> {
  const assets = new URL(import.meta.env.BASE_URL + 'pdfjs/', window.location.href).href
  const task = getDocument({
    data: bytes ?? (await file.arrayBuffer()),
    cMapUrl: assets + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: assets + 'standard_fonts/',
    canvasMaxAreaInBytes: android ? 32 * 1024 * 1024 : undefined,
    wasmUrl: assets + 'wasm/',
    iccUrl: assets + 'iccs/',
  })
  const doc = await task.promise.catch(async (error) => {
    await task.destroy()
    if (error.name === 'PasswordException') throw new Error('此 PDF 需要密码，请先解锁再导入。')
    if (error.name === 'InvalidPDFException') throw new Error('PDF 文件损坏或格式不正确。')
    throw error
  })
  // Malformed metadata, bookmarks or a cover page should not block reading.
  const [metadata, outline, cover] = await Promise.all([
    doc.getMetadata().catch(() => undefined),
    readOutline(doc).catch(() => []),
    makeCover ? thumbnail(doc).catch(() => undefined) : undefined,
  ])
  const info = metadata?.info as { Title?: string; Author?: string } | undefined
  // Keep a bounded, book-local text cache. Reading order is calculated
  // lazily, never during full-book search or annotation lookup.
  async function extract(index: number) {
    const pdfPage = await doc.getPage(index + 1)
    const { items } = await pdfPage.getTextContent()
    const source = sourceText(items)
    let result: ReadingPage | undefined
    return {
      source,
      order: () => (result ??= readingPage(items, pdfPage.getViewport({ scale: 1 }).transform, source)),
    }
  }
  const pages = new Map<number, ReturnType<typeof extract>>()
  function pageText(index: number) {
    const cached = pages.get(index)
    if (cached) return cached
    if (pages.size >= 5) pages.delete(pages.keys().next().value!)
    const pending = extract(index)
    pages.set(index, pending)
    void pending.catch(() => {
      if (pages.get(index) === pending) pages.delete(index)
    })
    return pending
  }
  const book: PdfBook = {
    document: doc,
    count: doc.numPages,
    title: info?.Title?.trim() || undefined,
    author: info?.Author?.trim() || undefined,
    outline,
    cover,
    async scan(page, canvas, signal) {
      // Render the requested PDF leaf instead of re-sampling the current screen
      // (which might still belong to the previous page or a half-width spread).
      const source = await doc.getPage(page + 1)
      if (signal.aborted) return
      const { width, height } = source.getViewport({ scale: 1 })
      const viewport = source.getViewport({ scale: 2100 / Math.max(width, height) })
      canvas.width = Math.max(1, Math.ceil(viewport.width))
      canvas.height = Math.max(1, Math.ceil(viewport.height))
      const render = source.render({ canvas, viewport })
      const cancel = () => render.cancel()
      signal.addEventListener('abort', cancel, { once: true })
      try {
        await render.promise
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    },
    async text(page, original = false) {
      const corrected = !original && book.corrections?.get(page)
      if (corrected) return corrected
      return (await pageText(page)).source
    },
    async readingText(page) {
      return book.corrections?.get(page) || (await pageText(page)).order().text
    },
    async reflowPage(page) {
      return (await pageText(page)).order()
    },
    destroy() {
      pages.clear()
      void doc.destroy()
    },
  }
  return book
}

interface PdfPageProps {
  locating?: boolean
  ratio?: number
  onRead?: (page: number, ratio: number) => void
  visit?: (page: number, ratio?: number) => void
  strip?: 'active' | 'preview'
  companion?: boolean
  previewCrop?: boolean
  previewStrength?: number
  annotate?: boolean
  book: PdfBook
  page: number
  scale: number
  record?: Book
  update?: (book: Book) => void
  notify?: (message: string) => void
}

function releaseRaster(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 0
}

// A zoomed page can use 48 MB. Retain its appearance, not two full-size
// buffers, while PDF.js is painting the next frame on a phone.
function compactRaster(canvas: HTMLCanvasElement) {
  const ratio = Math.sqrt(1_000_000 / (canvas.width * canvas.height))
  const preview = document.createElement('canvas')
  preview.width = Math.ceil(canvas.width * ratio)
  preview.height = Math.ceil(canvas.height * ratio)
  const ctx = preview.getContext('2d', { alpha: false })
  if (!ctx) return canvas
  ctx.drawImage(canvas, 0, 0, preview.width, preview.height)
  canvas.replaceWith(preview)
  releaseRaster(canvas)
  return preview
}

export function PdfPage({
  annotate,
  ratio = 0,
  onRead,
  visit,
  strip,
  book,
  page,
  scale,
  record,
  update,
  notify,
  locating = false,
  companion = false,
  previewCrop = false,
  previewStrength = 100,
}: PdfPageProps) {
  const container = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const preview = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)
  const [active, setActive] = useState(!!annotate)
  const key = android && record && update ? 'latice-pdf-view-' + record.id : undefined
  const [layout, setLayout] = useState(() => readLayout(key))
  const [picking, pick] = useState(false)
  const [paper, openIndex] = useState<string>()
  const showPaper = (value: string) => {
    openIndex(value)
    pick(true)
  }
  const closePicker = () => {
    pick(false)
    openIndex(undefined)
  }
  const jump = (n: number) => {
    closePicker()
    if (visit) visit(n)
    else onRead?.(n, 0)
  }
  const [part, selectPart] = useState<{
    page: number
    side: 'left' | 'right'
  }>()
  const [frame, setFrame] = useState<{
    w: number
    h: number
    box: typeof pageBox
    split: number
  }>()
  const [trim, setTrim] = useState(() => (key ? Number(localStorage.getItem(key + '-trim') || 100) : 100))
  const strength = key ? trim : previewStrength
  const [typeSize, setSize] = useState(() => (key ? Number(localStorage.getItem(key + '-size') || 19) : 19))
  const correction = key ? record?.marks?.find((m) => m.pdfText && m.at.chapter === page)?.note : undefined
  const reflow = !!key && !active && (locating ? !!correction : layout.mode === 'reflow')
  const normal = active || locating || !key || reflow
  const continuous = !normal && layout.mode === 'continuous' && !!onRead
  const inStrip = !!strip
  const pair = !normal && layout.mode === 'pair' && width >= 560 && scale <= 1
  const spread =
    (pair || (!normal && layout.mode === 'spread' && width >= 560 && scale <= 1)) && page + 1 < book.count
  const side = !normal && layout.mode === 'columns' ? (part?.page === page ? part.side : 'left') : undefined
  const crop =
    !!record && (companion || strip ? previewCrop : !normal && layout.crop) && !pageInk(record, page).length
  const column = !!side
  const contentWidth = spread ? (width - 12) / 2 : width
  const clip = columnBox(crop && frame ? trimStrength(frame.box, strength) : pageBox, side, frame?.split)
  function change(next: PdfLayout) {
    if (!key) return
    localStorage.setItem(key, next.mode + (next.crop ? '+crop' : ''))
    if (next.mode !== layout.mode) selectPart(undefined)
    setLayout(next)
  }
  useLayoutEffect(() => {
    if (!key) return
    const settings = () => pick(true)
    const turn = (event: Event) => {
      if (!side) return
      const step = (event as CustomEvent<number>).detail
      if ((side === 'left' && step > 0) || (side === 'right' && step < 0)) {
        event.preventDefault()
        selectPart({ page, side: side === 'left' ? 'right' : 'left' })
      } else if (page + step >= 0 && page + step < book.count) {
        selectPart({ page: page + step, side: step > 0 ? 'left' : 'right' })
      }
    }
    window.addEventListener('latice-pdf-layout', settings)
    window.addEventListener('latice-pdf-column', turn)
    return () => {
      window.removeEventListener('latice-pdf-layout', settings)
      window.removeEventListener('latice-pdf-column', turn)
    }
  }, [key, page, side, book.count])
  const [raster, resizeInk] = useState<{
    width: number
    height: number
    page: number
    paperWidth: number
    scale: number
    full: boolean
  }>()
  // A previous raster can stay visible during a page turn. Never start a
  // stroke against those dimensions while a new page or zoom is pending.
  const dims =
    raster?.page === page &&
    raster.scale === scale &&
    raster.paperWidth === contentWidth &&
    (!active || raster.full)
      ? raster
      : undefined
  useLayoutEffect(() => {
    const canvas = preview.current
    if (!canvas || !record || !dims) return
    const lines = pageInk(record, page)
    canvas.width = lines.length ? dims.width : 1
    canvas.height = lines.length ? dims.height : 1
    if (lines.length) paintPage(canvas, lines)
  }, [dims, record, page])
  const toggle = () => {
    window.getSelection()?.removeAllRanges()
    setActive((v) => !v)
  }
  useEffect(() => {
    if (!record || !update || !notify) return
    const hotkey = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() !== 'p' ||
        e.repeat ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.shiftKey ||
        e.defaultPrevented ||
        composing(e) ||
        (e.target instanceof Element && e.target.closest('.study-side,.study-grip')) ||
        editing(e.target) ||
        document.querySelector('dialog[open]')
      )
        return
      e.preventDefault()
      toggle()
    }
    window.addEventListener('latice-pdf-ink', toggle)
    window.addEventListener('keydown', hotkey)
    return () => {
      window.removeEventListener('latice-pdf-ink', toggle)
      window.removeEventListener('keydown', hotkey)
    }
  }, [record?.id])
  const [status, setStatus] = useState(android ? '' : '正在载入页面…')
  const [adjacent] = useState(() => new AdjacentRaster())
  const lastPage = useRef(page)
  useLayoutEffect(() => () => adjacent.clear(), [book, continuous, reflow])

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(container.current!)
    const root = sheet.current
    return () => {
      observer.disconnect()
      const frame = root?.querySelector('canvas')
      if (frame && !root?.isConnected) releaseRaster(frame)
    }
  }, [continuous, reflow])

  // Scrolling promotes an already rendered neighbour without re-rasterising.
  // Only the selected leaf allocates a selectable text layer or exposes OCR.
  const [stripSource, setStripSource] = useState<{
    source: PDFPageProxy
    viewport: ReturnType<PDFPageProxy['getViewport']>
  }>()
  useLayoutEffect(() => {
    if (strip !== 'active' || !stripSource) return
    const text = document.createElement('div')
    text.className = 'moyu-pdf-text'
    sheet.current!.append(text)
    const layer = new TextLayer({
      textContentSource: stripSource.source.streamTextContent(),
      container: text,
      viewport: stripSource.viewport,
    })
    layer.render().catch(() => {
      if (text.isConnected) setStatus('本页文字无法选取')
    })
    return () => {
      layer.cancel()
      text.remove()
    }
  }, [strip, stripSource])

  // Cancel at commit time, before an old render can signal the next page's turn.
  useLayoutEffect(() => {
    if (!width || continuous || reflow) return
    const root = sheet.current!
    let canvas = document.createElement('canvas')
    const direction = page < lastPage.current ? -1 : 1
    lastPage.current = page
    const text = document.createElement('div')
    text.className = 'moyu-pdf-text'
    let cancelled = false
    let render: RenderTask | undefined
    let layer: TextLayer | undefined
    let source: PDFPageProxy | undefined
    // Render off-screen. The previous raster stays visible, but its text cannot
    // be selected while the next document page is in flight.
    let previous = root.querySelector('canvas')
    const loading = android ? window.setTimeout(() => setStatus('正在载入页面…'), 320) : undefined

    async function draw() {
      if (inStrip) setStripSource(undefined)
      resizeInk(undefined)
      setStatus(android ? '' : '正在载入页面…')
      const pdfPage = await book.document.getPage(page + 1)
      if (cancelled) return
      source = pdfPage
      const original = pdfPage.getViewport({ scale: 1 })
      const viewport = pdfPage.getViewport({
        scale: (contentWidth * scale) / original.width,
      })
      const w = viewport.width
      const h = viewport.height
      // Limit the backing buffer on high-density phones, keeping CSS zoom intact.
      const budget = inStrip ? 1_800_000 : companion || spread ? 3_500_000 : android ? 8_000_000 : 12_000_000
      const density = Math.min(
        window.devicePixelRatio * (column ? 1.85 : crop ? 1.2 : 1),
        8192 / Math.max(w, h),
        Math.sqrt(budget / (w * h)),
      )
      const pixelWidth = Math.ceil(w * density)
      const pixelHeight = Math.ceil(h * density)
      if (android && previous) {
        const pixels = previous.width * previous.height
        if (pixels > 2_500_000 && pixels + pixelWidth * pixelHeight > budget * 1.45) {
          previous = compactRaster(previous)
        }
      }
      const prepared = adjacent.take(page, pixelWidth, pixelHeight)
      if (prepared) canvas = prepared
      else {
        canvas.width = pixelWidth
        canvas.height = pixelHeight
      }
      const show = () => {
        root.parentElement!.style.width = w + 'px'
        root.parentElement!.style.height = h + 'px'
        root.parentElement!.style.setProperty(
          '--total-scale-factor',
          String(viewport.scale * pdfPage.userUnit),
        )
        if (companion || inStrip) root.replaceChildren(canvas)
        else root.replaceChildren(canvas, text)
      }
      if (!android) show()
      if (!prepared) {
        render = pdfPage.render({
          canvas,
          viewport,
          transform: [density, 0, 0, density, 0, 0],
        })
        await render.promise
      }
      if (cancelled) return
      if (android) {
        clearTimeout(loading)
        setFrame({ w, h, ...analysePage(canvas, crop, column) })
        show()
        if (previous) releaseRaster(previous)
        if (!companion && !inStrip) root.dispatchEvent(new Event('latice-pdf-ready', { bubbles: true }))
      }
      resizeInk({
        width: canvas.width,
        height: canvas.height,
        page,
        paperWidth: contentWidth,
        scale,
        full: !crop && !column && !spread,
      })
      setStatus('')
      if (companion) return
      if (inStrip) {
        setStripSource({ source: pdfPage, viewport })
        return
      }
      if (key && !spread && !column && !crop && scale === 1 && pixelWidth * pixelHeight <= 2_500_000)
        adjacent.schedule(book.document, page + direction, contentWidth)
      layer = new TextLayer({
        textContentSource: pdfPage.streamTextContent(),
        container: text,
        viewport,
      })
      await layer.render()
    }

    draw().catch(() => {
      if (cancelled) return
      clearTimeout(loading)
      if (android && !layer) {
        root.replaceChildren()
        if (previous) releaseRaster(previous)
        releaseRaster(canvas)
      }
      setStatus(layer ? '本页文字无法选取' : '无法显示此页，请尝试切换页面。')
    })
    return () => {
      cancelled = true
      adjacent.cancel()
      render?.cancel()
      layer?.cancel()
      clearTimeout(loading)
      text.remove()
      if (!android || !root.contains(canvas)) {
        canvas.remove()
        releaseRaster(canvas)
      }
      source?.cleanup()
    }
  }, [book, page, scale, contentWidth, crop, column, companion, spread, continuous, inStrip, reflow])

  return (
    <div
      className="moyu-pdf"
      data-inking={active}
      data-side={side}
      data-facing={spread || undefined}
      data-pair={pair || undefined}
      data-continuous={continuous || undefined}
      ref={container}
      aria-label={`PDF 第 ${page + 1} 页`}
    >
      {status && !continuous && !reflow && (
        <div className="moyu-pdf-status" role="status">
          {status}
        </div>
      )}
      {reflow ? (
        <Reflow
          key={page}
          page={page}
          book={book}
          correction={correction}
          lookup={showPaper}
          size={Math.max(13, Math.min(52, typeSize * scale))}
        />
      ) : continuous ? (
        <Continuous page={page} ratio={ratio} count={book.count} onRead={onRead!}>
          {(index) => (
            <PdfPage
              book={book}
              record={record}
              page={index}
              scale={scale}
              strip={index === page ? 'active' : 'preview'}
              previewCrop={layout.crop}
              previewStrength={trim}
            />
          )}
        </Continuous>
      ) : (
        <div className="pdf-layout-row">
          <div
            className="pdf-window"
            style={
              frame
                ? {
                    width: frame.w,
                    height: (frame.h * clip.height) / clip.width,
                  }
                : undefined
            }
          >
            <div
              className="moyu-pdf-sheet"
              style={
                frame && clip !== pageBox
                  ? {
                      transformOrigin: '0 0',
                      transform:
                        'scale(' +
                        1 / clip.width +
                        ') translate(' +
                        -100 * clip.x +
                        '%,' +
                        -100 * clip.y +
                        '%)',
                    }
                  : undefined
              }
            >
              <div ref={sheet} className={strip === 'preview' ? 'pdf-strip-preview' : 'moyu-pdf-page'} />
              {key && dims && !active && !locating && (
                <InternalLinks key={page} book={book} page={page} jump={jump} notify={notify} />
              )}

              {record && !update && <canvas className="page-ink" ref={preview} aria-label={uiText('对照页批注')} />}
              {record && update && notify && (
                <PageInk
                  page={page}
                  sheet={book}
                  record={record}
                  update={update}
                  notify={notify}
                  active={active}
                  toggle={toggle}
                  dims={dims}
                />
              )}
            </div>
          </div>
          {spread && (
            <div className="pdf-neighbour" aria-label={uiText('下一页预览')}>
              <PdfPage
                book={book}
                record={record}
                page={page + 1}
                scale={scale}
                companion
                previewCrop={layout.crop}
                previewStrength={trim}
              />
            </div>
          )}
        </div>
      )}
      {side && (
        <span className="pdf-part" aria-hidden="true">
          {side === 'left' ? uiText('左栏') : uiText('右栏')}
        </span>
      )}
      {picking &&
        createPortal(
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <Drawer
              key={paper === undefined ? 'layout' : 'references'}
              kind="pdf-layout"
              title={paper === undefined ? uiText('PDF 版式') : uiText('图表与参考文献')}
              short={paper === undefined}
              done
              close={closePicker}
            >
              {paper !== undefined ? (
                <PaperIndex book={book} page={page} target={paper} jump={jump} notify={notify} />
              ) : (
                <div className="pdf-options">
                  {(
                    [
                      ['single', '单页', '整页适应宽度', File],
                      ['continuous', '连续滚动', '上下滑动连读，轻点两侧逐页跳转', Rows2],
                      ['columns', '左右分栏', '自动找出栏间空隙，先读左栏再读右栏', Columns2],
                      ['spread', '双页对照', '横屏并排预览下一页，每次翻一页', BookOpen],
                      ['pair', '双页连翻', '横屏每次翻两页，竖屏自动回到单页', BookOpenCheck],
                      ['reflow', '文字重排', '识别双栏与三栏，优先使用校订文字', AlignLeft],
                    ] as const
                  ).map(([mode, title, detail, Icon]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-label={uiText(title)}
                      aria-pressed={layout.mode === mode}
                      onClick={() => change({ ...layout, mode })}
                    >
                      <Icon />
                      <span>
                        {uiText(title)}
                        <small>{detail}</small>
                      </span>
                      {layout.mode === mode && <Check />}
                    </button>
                  ))}
                  {layout.mode === 'reflow' ? (
                    <label className="pdf-adjust scale-control">
                      {uiText('字号')}
                      <input
                        aria-label={uiText('重排字号')}
                        type="range"
                        min="14"
                        max="32"
                        style={sliderRail(typeSize, 14, 32)}
                        value={typeSize}
                        onChange={(e) => {
                          localStorage.setItem(key + '-size', e.target.value)
                          setSize(+e.target.value)
                        }}
                      />
                      <output>{typeSize}</output>
                    </label>
                  ) : (
                    <>
                      <button
                        type="button"
                        aria-pressed={layout.crop}
                        aria-label={uiText('智能裁边')}
                        onClick={() => change({ ...layout, crop: !layout.crop })}
                      >
                        <Scissors />
                        <span>
                          {uiText('智能裁边')}<small>{uiText('收起白边，保留已有批注的页面边缘')}</small>
                        </span>
                        {layout.crop && <Check />}
                      </button>
                      {layout.crop && (
                        <label className="pdf-adjust scale-control">
                          {uiText('裁边幅度')}
                          <input
                            aria-label={uiText('裁边幅度')}
                            type="range"
                            min="5"
                            max="100"
                            step="5"
                            style={sliderRail(trim)}
                            value={trim}
                            onChange={(e) => {
                              localStorage.setItem(key + '-trim', e.target.value)
                              setTrim(+e.target.value)
                            }}
                          />
                          <output>{trim}%</output>
                        </label>
                      )}
                    </>
                  )}
                  <button type="button" aria-label={uiText('图表与参考文献')} onClick={() => showPaper('')}>
                    <LibraryBig />
                    <span>
                      {uiText('图表与参考文献')}<small>{uiText('查本页引用、图表标题和 DOI')}</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      pick(false)
                      window.dispatchEvent(new Event('latice-pdf-ocr'))
                    }}
                  >
                    <ScanText />
                    <span>
                      {correction ? uiText('校订本页文字') : uiText('识别本页文字')}
                      <small>{uiText('保存到本页笔记，可用于搜索、朗读和重排')}</small>
                    </span>
                  </button>
                  <p>
                    {(layout.mode === 'spread' || layout.mode === 'pair') && (width < 560 || scale > 1)
                      ? uiText('请横屏或使用宽屏，将缩放调到 100% 以内。')
                      : ''}
                    {uiText('版式按文件记住。批注时返回完整原页，退出批注后恢复。')}
                  </p>
                </div>
              )}
            </Drawer>
          </div>,
          document.body,
        )}
    </div>
  )
}
