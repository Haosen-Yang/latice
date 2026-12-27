import { nextMarkId } from '../notes/id'
import type { Book, Mark } from '../library'
import { height, width, paint, type Stroke, type Point } from '../notes/ink'

export function pageInk(book: Book, page: number) {
  return (book.marks || []).filter((m) => m.pdfInk && m.at.chapter === page).flatMap((m) => m.ink || [])
}

// Coordinates in a saved mark use the notebook's 1000 × 600 grid. Draw at the
// actual page aspect ratio so pen widths stay round on portrait and rotated PDFs.
export function projected(stroke: Stroke, aspect: number): Stroke {
  const factor = (width * aspect) / height
  return { ...stroke, points: stroke.points.map(([x, y, p]): Point => [x, y * factor, p]) }
}
export function paintPage(canvas: HTMLCanvasElement, lines: Stroke[], clear = true) {
  const ctx = canvas.getContext('2d')!
  const scale = canvas.width / width
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  if (clear) ctx.clearRect(0, 0, width, canvas.height / scale)
  for (const line of lines) paint(ctx, projected(line, canvas.height / canvas.width))
}

export function withPageInk(
  book: Book,
  page: number,
  count: number,
  before: Stroke[],
  after: Stroke[],
): Book {
  const marks = book.marks || []
  const current = pageInk(book, page)
  // Edits elsewhere in this book (including notes on other pages) are independent.
  // Never replace a concurrent change to the same page with an obsolete undo list.
  if (JSON.stringify(current) !== JSON.stringify(before))
    throw Error('本页批注已在另一窗口更新，请重新打开后再试。')
  const local = (m: Mark) => m.pdfInk && m.at.chapter === page
  const first = marks.find(local)
  const keep = marks.flatMap((m) => {
    if (!local(m)) return [m]
    if (m === first && after.length) return [{ ...m, ink: after }]
    // An imported backup may contain more than one layer. Coalesce strokes
    // without deleting text or excerpts attached in the note editor.
    return m.note || m.quote || m.links?.length || m.photos?.length
      ? [{ ...m, pdfInk: undefined, ink: undefined }]
      : []
  })
  if (!first && after.length) {
    keep.unshift({
      id: nextMarkId(book),
      at: { chapter: page, ratio: 0, percent: (page + 1) / count },
      label: '第 ' + (page + 1) + ' 页 · PDF 批注',
      quote: '',
      note: '',
      pdfInk: true,
      ink: after,
    })
  }
  return { ...book, marks: keep }
}
