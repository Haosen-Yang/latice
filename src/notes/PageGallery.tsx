import { uiText } from '../i18n'
import { useRef, useState, useLayoutEffect, useMemo, memo } from 'react'
import { ArrowLeft, ArrowRight, Copy, FilePlus2, Trash2, Download, Check } from 'lucide-react'
import { Drawer } from '../Drawer'
import { saveFile } from '../harmony/platform'
import { prepareSheet, render, sheetHeight, maxSheets, type Stroke, type InkSheet } from './ink'
import { arrange, type PageAction, type PageState } from './leaf-order'
import './page-gallery.css'

const Preview = memo(function Preview({ sheet, lines }: { sheet: InkSheet; lines: Stroke[] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const h = sheetHeight(lines, sheet)
  useLayoutEffect(() => {
    const node = ref.current!
    const paint = () => {
      node.width = 330
      node.height = h * 0.33
      render(node, lines, true, h, sheet)
    }
    if (!window.IntersectionObserver) {
      paint()
      return
    }
    const observer = new IntersectionObserver(
      (records) => {
        if (records.at(-1)?.isIntersecting) paint()
        else if (node.width > 1) node.width = node.height = 1
      },
      { root: node.closest('.leaf-grid'), rootMargin: '180px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [sheet, lines, h])
  return <canvas ref={ref} width={1} height={1} style={{ aspectRatio: '1000 / ' + h }} aria-hidden="true" />
})

async function pdf(sheets: InkSheet[], groups: Stroke[][], start: number, progress: (page: number) => void) {
  const { PDFDocument } = await import('pdf-lib')
  const documentPDF = await PDFDocument.create()
  const canvas = document.createElement('canvas')
  canvas.width = 1500
  for (const [i, sheet] of sheets.entries()) {
    progress(i + 1)
    const lines = groups[i + start]
    const h = sheetHeight(lines, sheet)
    canvas.height = h * 1.5
    if (sheet.photo) await prepareSheet(sheet)
    render(canvas, lines, true, h, sheet)
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error())), 'image/jpeg', 0.95),
    )
    const image = await documentPDF.embedJpg(await blob.arrayBuffer())
    const width = h > 1000 ? 595 : 842
    const height = (width * h) / 1000
    documentPDF.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height })
  }
  const data = await documentPDF.save()
  saveFile(
    'latice-手写-' + Date.now() + '-第' + (start + 1) + '至' + (start + sheets.length) + '页.pdf',
    new Blob([new Uint8Array(data)], { type: 'application/pdf' }),
  )
}

export function PageGallery({
  initial,
  apply,
  close,
}: {
  initial: PageState
  apply: (result: PageState) => void
  close: () => void
}) {
  const [draft, stage] = useState(initial)
  const { page, sheets, ink } = draft
  const previews = useMemo(() => {
    const byPage = Array.from({ length: sheets.length }, () => [] as Stroke[])
    for (const line of ink) byPage[line.sheet ?? 0].push(line)
    return byPage
  }, [sheets, ink])
  const [removing, ask] = useState(false)
  const [busy, progress] = useState(0)
  const [chunk, chooseChunk] = useState(Math.floor(initial.page / 100))
  const start = Math.min(chunk, Math.floor((sheets.length - 1) / 100)) * 100
  const pages = Math.min(sheets.length - start, 100)
  const [error, report] = useState(false)
  const selected = useRef<HTMLButtonElement>(null)
  const moveFrom = useRef<{ from: number; to: number } | null>(null)
  useLayoutEffect(() => {
    const change = moveFrom.current
    moveFrom.current = null
    if (change && selected.current && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const nodes = selected.current.parentElement!.children
      const from = nodes[change.from] as HTMLElement
      const to = nodes[change.to] as HTMLElement
      const dx = from.offsetLeft - to.offsetLeft
      const dy = from.offsetTop - to.offsetTop
      for (const [node, direction] of [
        [to, 1],
        [from, -1],
      ] as const) {
        node.getAnimations().forEach((a) => a.cancel())
        node.animate(
          [
            {
              transform: 'translate3d(' + dx * direction + 'px,' + dy * direction + 'px,0)',
            },
            { transform: 'none' },
          ],
          { duration: 225, easing: 'cubic-bezier(.2,.8,.24,1)' },
        )
      }
    }
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [page, sheets])
  const actions = [
    ['earlier', '前移', ArrowLeft, !page],
    ['later', '后移', ArrowRight, page === sheets.length - 1],
    ['insert', '插入', FilePlus2, sheets.length >= maxSheets],
    ['duplicate', '复制', Copy, sheets.length >= maxSheets],
    ['remove', '删除', Trash2, sheets.length === 1],
  ] as const
  const change = (action: PageAction) => {
    if (action === 'remove' && !removing) {
      ask(true)
      return
    }
    const next = arrange(draft, action)
    if (next.page !== page && (action === 'earlier' || action === 'later'))
      moveFrom.current = { from: page, to: next.page }
    stage(next)
    ask(false)
  }
  const done = () => {
    if (!busy) apply(draft)
  }
  return (
    <Drawer
      kind="ink-pages"
      title={uiText('整理页面')}
      back={() => {
        if (!busy) close()
      }}
      close={done}
      action={
        <button
          className="note-save"
          type="button"
          aria-label={uiText('完成页面整理')}
          onClick={done}
          disabled={!!busy}
        >
          <Check />
        </button>
      }
    >
      <div className="leaf-overview">
        <span>
          {uiText('第')} {page + 1} {uiText('页，共')} {sheets.length} {uiText('页')}
        </span>
        <button
          type="button"
          disabled={!!busy}
          onClick={async () => {
            report(false)
            progress(1)
            try {
              await pdf(sheets.slice(start, start + pages), previews, start, progress)
            } catch {
              report(true)
            } finally {
              progress(0)
            }
          }}
        >
          <Download />
          {busy ? uiText('正在导出 ') + busy + '/' + pages : uiText('导出 PDF')}
        </button>
      </div>
      {sheets.length > 100 && (
        <label className="leaf-export">
          {uiText('分卷导出')}
          <select
            aria-label={uiText('导出页码')}
            value={start / 100}
            disabled={!!busy}
            onChange={(e) => chooseChunk(+e.target.value)}
          >
            {Array.from({ length: Math.ceil(sheets.length / 100) }, (_, i) => (
              <option key={i} value={i}>
                {uiText('第')} {i * 100 + 1} {uiText('至')} {Math.min(sheets.length, (i + 1) * 100)} {uiText('页')}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && <p role="alert">{uiText('无法导出 PDF，请检查剩余空间。')}</p>}
      <div className="leaf-grid">
        {sheets.map((sheet, i) => (
          <button
            key={i}
            ref={page === i ? selected : null}
            type="button"
            aria-label={uiText('第 ') + (i + 1) + uiText(' 页')}
            aria-pressed={page === i}
            disabled={!!busy}
            onClick={() => {
              ask(false)
              stage({ ...draft, page: i })
            }}
          >
            <div className="leaf-paper">
              <Preview sheet={sheet} lines={previews[i]} />
              {page === i && (
                <i aria-hidden="true">
                  <Check />
                </i>
              )}
            </div>
            <span>{i + 1}</span>
          </button>
        ))}
      </div>
      <div className="leaf-tools" role="group" aria-label={uiText('整理页面')}>
        {removing ? (
          <>
            <button onClick={() => ask(false)}>{uiText('取消')}</button>
            <span>{uiText('删除第')} {page + 1} {uiText('页？')}</span>
            <button className="leaf-remove" onClick={() => change('remove')}>
              {uiText('确认删除')}
            </button>
          </>
        ) : (
          actions.map(([id, name, Icon, unavailable]) => (
            <button key={id} disabled={!!busy || unavailable} type="button" onClick={() => change(id)}>
              <Icon />
              {name}
            </button>
          ))
        )}
      </div>
    </Drawer>
  )
}
