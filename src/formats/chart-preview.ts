import { all, content, escapeText, first } from './common'

// Only chart types with unambiguous, linear, primary axes are redrawn.
// Unsupported charts retain the existing accessible table of cached values.
export function chartPreview(chart: Document) {
  const plot = first(chart, 'plotArea')
  if (!plot) return
  const graphics = Array.from(plot.children).filter((c) => c.localName.endsWith('Chart'))
  if (graphics.length !== 1 || all(plot, 'valAx').length > 1 || first(plot, 'logBase')) return
  const graph = graphics[0]
  const line = graph.localName === 'lineChart'
  if (!line && (graph.localName !== 'barChart' || first(graph, 'barDir')?.getAttribute('val') === 'bar'))
    return
  if (/stacked/i.test(first(graph, 'grouping')?.getAttribute('val') || '')) return
  const series = all(graph, 'ser')
  if (!series.length || series.length > 4) return
  const names: string[] = []
  const categories: string[] = []
  const values: number[][] = []
  const colors = ['#3479c6', '#e17b36', '#27a080', '#9a75cc']
  for (const item of series) {
    const val = first(item, 'val')
    if (!val) return
    const cells = all(val, 'pt')
    if (cells.length < 2 || cells.length > 10 || (values.length && cells.length !== values[0].length)) return
    const numbers: number[] = []
    for (const pt of cells) {
      const raw = content(first(pt, 'v'))
      const value = Number(raw)
      if (!raw || !Number.isFinite(value) || Number(pt.getAttribute('idx')) !== numbers.length) return
      numbers.push(value)
    }
    const cat = first(item, 'cat')
    if (cat) {
      for (const pt of all(cat, 'pt')) {
        const index = Number(pt.getAttribute('idx'))
        const label = content(first(pt, 'v'))
        if (
          !Number.isInteger(index) ||
          index < 0 ||
          index >= cells.length ||
          label.length > 10 ||
          (categories[index] !== undefined && categories[index] !== label)
        )
          return
        categories[index] = label
      }
    }
    values.push(numbers)
    const tx = first(item, 'tx')
    const name = tx && content(first(tx, 'v'))
    if (name && name.length > 20) return
    names.push(name || '系列 ' + values.length)
  }
  const title = first(chart, 'title')
  const caption = title && all(title, 't').map(content).join('')
  const max = Math.max(0, ...values.flat())
  const min = Math.min(0, ...values.flat())
  const scale = max - min
  if (!Number.isFinite(scale) || scale < 1e-9 || scale > 1e14) return
  const raw = values.flat()
  if (raw.some((n) => String(n).length > 10)) return
  const n = values[0].length
  if (n * series.length > 20 || (raw.some((x) => String(x).length > 6) && n * series.length > 12)) return
  const dx = 1040 / n
  const bar = (dx * 0.72) / values.length
  const x = (i: number, j: number) => 80 + (i + 0.5) * dx + (line ? 0 : bar * (j - (values.length - 1) / 2))
  const y = (v: number) => 406 - ((v - min) / scale) * 300
  const baseline = y(0)
  const paths: string[] = []
  const labels: string[] = []
  const texts: { x: number; y: number; w: number }[] = []
  const size = Math.min(25, ((bar * 0.9) / Math.max(2, ...raw.map((v) => String(v).length))) * 1.72)
  if (size < 14) return
  for (let i = 0; i < n; i++) {
    const label = categories[i] || String(i + 1)
    const font = Math.min(24, (dx - 6) / Math.max(1, Array.from(label).length))
    if (font < 14) return
    labels.push(
      '<text x="' +
        x(i, (values.length - 1) / 2) +
        '" y="474" font-size="' +
        font +
        '">' +
        escapeText(label) +
        '</text>',
    )
  }
  for (const [j, row] of values.entries()) {
    const color = colors[j]
    if (line) {
      const pts = row.map((value, i) => x(i, j) + ',' + y(value)).join(' ')
      paths.push('<polyline points="' + pts + '" stroke="' + color + '" stroke-width="5" fill="none"/>')
    }
    for (const [i, v] of row.entries()) {
      const cx = x(i, j)
      const cy = y(v)
      const ly = cy + (v >= 0 ? -13 : size + 11)
      const w = String(v).length * size * 0.7
      if (texts.some((t) => Math.abs(cx - t.x) < (w + t.w) / 2 + 3 && Math.abs(ly - t.y) < size + 3)) return
      texts.push({ x: cx, y: ly, w })
      paths.push(
        line
          ? '<circle cx="' + cx + '" cy="' + cy + '" r="7" fill="' + color + '"/>'
          : '<rect x="' +
              (cx - bar * 0.43) +
              '" y="' +
              Math.min(baseline, cy) +
              '" width="' +
              bar * 0.86 +
              '" height="' +
              Math.abs(cy - baseline) +
              '" fill="' +
              color +
              '"/>',
      )
      labels.push('<text x="' + cx + '" y="' + ly + '" font-size="' + size + '">' + v + '</text>')
    }
    const tx = ((j + 0.5) * 1200) / series.length
    if (names[j].length * 21 > 1200 / series.length - 25) return
    labels.push(
      '<text x="' +
        tx +
        '" y="530" fill="' +
        color +
        '" font-size="22" font-weight="600">● ' +
        escapeText(names[j]) +
        '</text>',
    )
  }
  if (caption && caption.length > 34) return
  const svg =
    '<svg width="1200" height="550" viewBox="0 0 1200 550" role="img" aria-label="按缓存数值绘制的图表" xmlns="http://www.w3.org/2000/svg">' +
    '<rect width="1200" height="550" fill="white"/>' +
    '<path d="M55 ' +
    baseline +
    'H1145" stroke="#c9ccd1" stroke-width="2"/>' +
    paths.join('') +
    '<g fill="#21242c" text-anchor="middle" font-family="sans-serif">' +
    (caption
      ? '<text x="600" y="42" font-size="32" font-weight="600">' + escapeText(caption) + '</text>'
      : '') +
    labels.join('') +
    '</g></svg>'
  // A locally-authored SVG image uses the reader's existing zoom, pan and
  // fullscreen UI. Original XML elements are never inserted into the SVG.
  const alt = escapeText((caption || '图表') + ' · 按文件中的数值重绘，点按放大').replaceAll('"', '&quot;')
  return (
    '<img alt="' +
    alt +
    '" class="slide-chart" style="object-fit:contain" src="data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(svg) +
    '">'
  )
}
