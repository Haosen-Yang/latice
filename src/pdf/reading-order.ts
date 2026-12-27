// Infer reading order only for reflow and speech. Search and annotations use
// PDF.js's original run order, preserving offsets in existing highlights.
export type ReadingPage = { source: string; text: string; columns: number }
type Token = { str: string; width: number; height: number; transform: number[]; dir: string; hasEOL: boolean }
type Item = Token | { type: string }
type Run = { x: number; end: number; y: number; em: number; text: string }
type Row = { y: number; runs: Run[] }

export function sourceText(items: readonly Item[]) {
  return items
    .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
    .join('')
    .trim()
}

// Apply the PDF viewport, including the crop origin, page rotation and user
// units. Defer to the PDF for vertical, RTL or irregularly rotated writing.
function positioned(items: readonly Item[], matrix: readonly number[]) {
  const [a, b, c, d, e, f] = matrix
  const scale = Math.hypot(a, b)
  const runs: Run[] = []
  for (const item of items) {
    if (!('str' in item) || !item.str.trim()) continue
    const [u, v, , , tx, ty] = item.transform
    const dx = a * u + c * v,
      dy = b * u + d * v
    if (item.dir !== 'ltr' || !(dx > 0) || Math.abs(dy) > dx * 0.1) return []
    const x = a * tx + c * ty + e,
      y = b * tx + d * ty + f,
      end = x + item.width * scale,
      em = item.height * scale
    if (!Number.isFinite(x + y + em + end) || !(end > x) || !(em > 0)) return []
    runs.push({ x, y, end, em, text: item.str })
  }
  return runs
}
function cluster(runs: Run[], em: number) {
  const rows: Row[] = []
  runs.sort((a, b) => a.y - b.y || a.x - b.x)
  for (const run of runs) {
    const row = rows.at(-1)
    if (row && run.y - row.y < 0.34 * em) row.runs.push(run)
    else rows.push({ y: run.y, runs: [run] })
  }
  for (const row of rows) {
    const grouped: Run[] = []
    for (const run of row.runs.sort((a, b) => a.x - b.x)) {
      const last = grouped.at(-1)
      if (!last || run.x - last.end > em * 0.72) {
        grouped.push(run)
        continue
      }
      const space =
        run.x - last.end > em * 0.13 &&
        /[\p{Script=Latin}\d.,:;!?)]$/u.test(last.text) &&
        /^[\p{Script=Latin}\d(]/u.test(run.text)
      last.text += (space ? ' ' : '') + run.text
      last.end = Math.max(last.end, run.end)
    }
    row.runs = grouped
  }
  return rows
}

// Seek substantial, vertically persistent gaps. Exclude the first and last
// baselines to tolerate running headers and page numbers. A full-width title
// or abstract spanning a gap later separates two independently sorted blocks.
function gutters(rows: Row[], left: number, width: number, em: number) {
  const bins = 180
  const levels = new Int32Array(bins + 1)
  const pos = (x: number) => Math.max(0, Math.min(bins, Math.round(((x - left) * bins) / width)))
  for (let i = 1; i + 1 < rows.length; i++) {
    for (const run of rows[i].runs) {
      levels[pos(run.x)]++
      levels[pos(run.end)]--
    }
  }
  for (let i = 1; i < bins; i++) levels[i] += levels[i - 1]
  const gaps: number[] = []
  const threshold = Math.floor((rows.length - 2) * 0.12)
  for (let i = 0; i < bins; i++) {
    if (levels[i] > threshold) continue
    const start = i
    while (i < bins && levels[i] <= threshold) i++
    const extent = (i - start) / bins
    const x = (start + i) / (2 * bins)
    if (x < 0.2 || x > 0.8 || extent > 0.26 || extent < 0.018 || extent * width < em * 0.82) continue
    if (levels[start - 1] < 2 || levels[i] < 2) continue
    gaps.push(x)
  }
  if (!gaps.length || gaps.length > 4) return []
  const near = (fraction: number, tolerance: number) =>
    gaps
      .filter((x) => Math.abs(x - fraction) <= tolerance)
      .sort((a, b) => Math.abs(a - fraction) - Math.abs(b - fraction))[0]
  const first = near(1 / 3, 0.085),
    second = near(2 / 3, 0.085)
  if (first && second && second - first > 0.2) return [first, second].map((x) => left + x * width)
  const middle = near(0.5, 0.135)
  return middle ? [left + middle * width] : []
}

function ordered(rows: Row[], splits: number[], em: number, width: number) {
  const pieces: string[] = []
  const columns = Array.from({ length: splits.length + 1 }, () => [] as Run[])
  let valid = false
  function flush() {
    const enough = columns.every(
      (col) =>
        col.length >= 3 &&
        col.filter((run) => run.end - run.x >= (width * 0.3) / columns.length && run.text.trim().length >= 4)
          .length >= 2,
    )
    if (enough) {
      const first = Math.max(...columns.map((col) => col[0].y))
      const last = Math.min(...columns.map((col) => col.at(-1)!.y))
      if (last - first > em * 1.4) valid = true
    }
    for (const col of columns) {
      if (col.length) pieces.push(col.map((run) => run.text.trim()).join('\n'))
      col.length = 0
    }
  }
  let previous = rows[0].y
  for (const row of rows) {
    // A detached page number or header often sits entirely inside the
    // middle column. Keep separated bands in top-to-bottom order.
    if (row.y - previous > em * 3.2) flush()
    previous = row.y
    if (row.runs.some((run) => splits.some((x) => run.x < x && run.end > x))) {
      flush()
      pieces.push(row.runs.map((run) => run.text.trim()).join(' '))
      continue
    }
    for (const run of row.runs) {
      let index = 0
      while (index < splits.length && run.x >= splits[index]) index++
      const col = columns[index],
        last = col.at(-1)
      // PDF.js may split words into separate runs on a single baseline.
      // Once their column is known, keep them on the same reading line.
      if (last && Math.abs(run.y - last.y) < em * 0.34) {
        last.text = last.text.trimEnd() + ' ' + run.text.trimStart()
        last.end = Math.max(last.end, run.end)
      } else col.push(run)
    }
  }
  flush()
  return valid ? pieces.join('\n\n') : undefined
}

export function readingPage(
  items: readonly Item[],
  matrix: readonly number[],
  source = sourceText(items),
): ReadingPage {
  const plain = { source, text: source, columns: 1 }
  if (items.length < 6 || items.length > 18000) return plain
  const runs = positioned(items, matrix)
  if (runs.length < 6) return plain
  const em = runs.map((r) => r.em).sort((a, b) => a - b)[Math.floor(runs.length / 2)]
  const rows = cluster(runs, em)
  if (rows.length < 4) return plain
  const left = Math.min(...runs.map((r) => r.x))
  const width = Math.max(...runs.map((r) => r.end)) - left
  if (width < em * 9) return plain
  // Journal articles often open with a full-width abstract before switching
  // to columns. Those lines span any plausible gutter. Omit them only during
  // gutter discovery, then put them back in their original vertical band.
  const rowsForGutter = rows.filter((row) => !row.runs.some((run) => run.end - run.x > width * 0.61))
  const splits = gutters(rows, left, width, em)
  if (!splits.length && rowsForGutter.length >= 5 && rowsForGutter.length < rows.length)
    splits.push(...gutters(rowsForGutter, left, width, em))
  if (!splits.length) return plain
  const text = ordered(rows, splits, em, width)
  return text ? { source, text, columns: splits.length + 1 } : plain
}
