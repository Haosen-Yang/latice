import type { PdfBook } from './index'
import type { Book } from '../library'
import { saveFile } from '../harmony/platform'
import { height, width, type Stroke } from '../notes/ink'
import { pageInk, paintPage } from './ink'

function filename(title: string) {
  return title.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 66) || '文档'
}
export async function exportImage(book: PdfBook, title: string, index: number, ink: Stroke[]) {
  const pdfPage = await book.document.getPage(index + 1)
  const original = pdfPage.getViewport({ scale: 1 })
  const viewport = pdfPage.getViewport({
    scale: Math.min(2560 / Math.max(original.width, original.height), 2048 / original.width),
  })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  try {
    await pdfPage.render({ canvas, viewport }).promise
    paintPage(canvas, ink, false)
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!png) throw Error('无法生成图片，请检查设备的可用内存。')
    saveFile(filename(title) + '-第' + (index + 1) + '页.png', png)
  } finally {
    canvas.width = canvas.height = 0
  }
}

export async function exportDocument(book: PdfBook, record: Book) {
  const { PDFDocument, rgb, LineCapStyle } = await import('pdf-lib')
  const pdf = await PDFDocument.load(await book.document.getData(), { updateMetadata: false })
  const pages = new Set(record.marks?.filter((m) => m.pdfInk && m.ink?.length).map((m) => m.at.chapter))
  if (!pages.size) throw Error('请先在 PDF 上添加批注。')
  for (const index of pages) {
    const target = pdf.getPage(index)
    const source = await book.document.getPage(index + 1)
    // PDF.js knows the crop box, /Rotate and /UserUnit. Use its inverse
    // transform rather than assuming a top-down, zero-origin media box.
    const view = source.getViewport({ scale: 1 })
    for (const line of pageInk(record, index)) {
      if (!line.points.length) continue
      const value = parseInt(line.color.slice(1), 16)
      const color = rgb((value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255)
      const thickness = (line.width * view.width) / (width * source.userUnit)
      const points = line.points.map(([u, v, pressure]) => {
        const [x, y] = view.convertToPdfPoint((u * view.width) / width, (v * view.height) / height)
        return { x, y, pressure }
      })
      const first = points[0]
      if (points.length === 1) {
        target.drawCircle({
          x: first.x,
          y: first.y,
          color,
          size: thickness * (line.marker ? 2 : first.pressure / 2),
          opacity: line.marker ? 0.32 : 1,
        })
      } else if (line.marker) {
        // A single transparent path avoids dark seams at every pointer sample.
        const path = points
          .map(({ x, y }, i) => (i ? 'L' : 'M') + x.toFixed(3) + ' ' + (-y).toFixed(3))
          .join(' ')
        target.drawSvgPath(path, {
          x: 0,
          y: 0,
          borderColor: color,
          borderWidth: thickness * 4,
          borderOpacity: 0.32,
          borderLineCap: LineCapStyle.Round,
        })
      } else {
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1],
            b = points[i]
          target.drawLine({
            start: a,
            end: b,
            color,
            lineCap: LineCapStyle.Round,
            thickness: (thickness * (a.pressure + b.pressure)) / 2,
          })
        }
      }
    }
  }
  const bytes = await pdf.save()
  saveFile(
    filename(record.title) + '-批注.pdf',
    new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' }),
  )
}
