import { maxSheets, type InkSheet, type Stroke } from './ink'
import { sheetCount } from './ink-edit'
export type PageState = { ink: Stroke[]; sheets: InkSheet[]; page: number }
export function initialSheets(ink: Stroke[], saved: InkSheet[] | undefined, blank: InkSheet) {
  const result = Array.from({ length: sheetCount(ink, saved) }, (_, i) => saved?.[i] ?? blank)
  const seen = new Set<number>()
  for (const line of ink) {
    const page = line.sheet ?? 0
    if (seen.has(page)) continue
    result[page] = {
      ...saved?.[page],
      portrait: !!line.portrait,
      paper: line.paper ?? 0,
      tint: line.tint ?? 0,
    }
    seen.add(page)
  }
  return result
}
export type PageAction = 'earlier' | 'later' | 'duplicate' | 'insert' | 'remove' | 'append'
export function arrange({ ink, sheets, page }: PageState, action: PageAction): PageState {
  const n = sheets.length
  const order = Array.from({ length: n }, (_, i) => i)
  let next = page
  if (action === 'earlier' || action === 'later') {
    next += action === 'earlier' ? -1 : 1
    if (next < 0 || next >= n) return { ink, sheets, page }
    order.splice(next, 0, ...order.splice(page, 1))
  } else if (action === 'remove') {
    if (n <= 1) return { ink, sheets, page }
    order.splice(page, 1)
    next = Math.min(page, n - 2)
  } else {
    if (n >= maxSheets) return { ink, sheets, page }
    if (action === 'append')
      return {
        ink,
        page: n,
        sheets: [
          ...sheets,
          { paper: sheets[page].paper, tint: sheets[page].tint, portrait: true, guide: sheets[page].guide },
        ],
      }
    next = page + 1
    order.splice(next, 0, action === 'duplicate' ? page : -1)
  }
  const groups = Array.from({ length: n }, () => [] as Stroke[])
  for (const stroke of ink) groups[stroke.sheet ?? 0].push(stroke)
  return {
    page: next,
    sheets: order.map((i) =>
      i === -1
        ? { paper: sheets[page].paper, tint: sheets[page].tint, portrait: true, guide: sheets[page].guide }
        : sheets[i],
    ),
    ink: order.flatMap((old, i) =>
      old < 0 ? [] : groups[old].map((line) => (old === i ? line : { ...line, sheet: i })),
    ),
  }
}
