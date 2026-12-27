import { uiText } from '../i18n'
import { useRef, useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PdfBook } from './index'

type InternalLink = { dest: string | unknown[]; left: number; top: number; width: number; height: number }

export async function destination(doc: PDFDocumentProxy, target: InternalLink['dest']) {
  const value = typeof target === 'string' ? await doc.getDestination(target) : target
  if (!Array.isArray(value) || !value.length) return
  const first = value[0]
  let n
  if (typeof first === 'number') n = first
  else if (Number.isInteger(first?.num) && Number.isInteger(first?.gen)) n = await doc.getPageIndex(first)
  else return
  if (Number.isInteger(n) && n >= 0 && n < doc.numPages) return n
}

// Only in-document GoTo destinations are actionable. Never pass arbitrary
// URLs, JavaScript actions, attachments or launch instructions to the host.
export async function internalLinks(doc: PDFDocumentProxy, index: number) {
  const page = await doc.getPage(index + 1)
  const view = page.getViewport({ scale: 1 })
  const annotations = await page.getAnnotations({ intent: 'display' })
  const hits: InternalLink[] = []
  for (const a of annotations) {
    if (
      a?.subtype !== 'Link' ||
      a.url ||
      a.unsafeUrl ||
      a.action ||
      a.actions ||
      a.attachment ||
      !Array.isArray(a.rect) ||
      a.rect.length !== 4 ||
      !a.rect.every(Number.isFinite) ||
      !((typeof a.dest === 'string' && a.dest) || (Array.isArray(a.dest) && a.dest.length))
    )
      continue
    const [x, y, r, b] = view.convertToViewportRectangle(a.rect)
    const left = Math.max(0, Math.min(x, r) / view.width)
    const top = Math.max(0, Math.min(y, b) / view.height)
    const width = Math.min(1 - left, Math.max(x, r) / view.width - left)
    const height = Math.min(1 - top, Math.max(y, b) / view.height - top)
    // Skip invisible links and whole-page navigation traps.
    if (!(width > 0 && height > 0 && width * height < 0.1 && height < 0.26)) continue
    hits.push({ dest: a.dest, left, top, width, height })
    if (hits.length >= 140) break
  }
  return hits
}

export function InternalLinks({
  book,
  page,
  jump,
  notify,
}: {
  book: PdfBook
  page: number
  jump: (page: number) => void
  notify?: (s: string) => void
}) {
  const [links, show] = useState<InternalLink[]>([])
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    void internalLinks(book.document, page).then(
      (rows) => {
        if (mounted.current && rows.length) show(rows)
      },
      () => {},
    )
    return () => {
      mounted.current = false
    }
  }, [book, page, mounted])
  return (
    <>
      {links.map((hit, i) => (
        <button
          type="button"
          key={i}
          className="pdf-doc-link"
          aria-label={uiText('文内链接 ') + (i + 1)}
          style={{
            left: hit.left * 100 + '%',
            top: hit.top * 100 + '%',
            width: hit.width * 100 + '%',
            height: hit.height * 100 + '%',
          }}
          onClick={async (e) => {
            e.stopPropagation()
            const to = await destination(book.document, hit.dest).catch(() => undefined)
            if (!mounted.current) return
            if (to !== undefined) jump(to)
            else notify?.(uiText('这条链接的目标页不可用。'))
          }}
        />
      ))}
    </>
  )
}
