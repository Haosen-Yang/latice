// node tests/ink-refresh.mjs
// Rasterize the production paths in a browser. Unit tests with a fake canvas
// cannot detect stale pressure contours or neighbouring ink fading on erasure.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const { outputFiles } = await build({
  entryPoints: ['src/notes/ink.ts'],
  write: false,
  bundle: true,
  format: 'iife',
  globalName: 'ink',
})
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
try {
  const page = await browser.newPage()
  await page.addScriptTag({ content: outputFiles[0].text })
  const report = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 720
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const read = () => ctx.getImageData(0, 0, canvas.width, canvas.height).data
    const lines = Array.from({ length: 3200 }, (_, i) => ({
      marker: false,
      width: 3,
      color: '#202020',
      points: Array.from({ length: 22 }, (_, n) => [
        (i % 100) * 10 + 3 * Math.sin(n / 4),
        Math.floor(i / 100) * 18 + 0.46 * n,
        0.4 + 0.7 * Math.sin(n / 8),
      ]),
    }))
    const redraw = () => {
      const start = performance.now()
      ink.render(canvas, lines, false, 600)
      ctx.getImageData(0, 0, 1, 1)
      return Math.round((performance.now() - start) * 10) / 10
    }
    const cold = redraw()
    const before = read()
    const warm = Array.from({ length: 5 }, redraw).sort((a, b) => a - b)
    const cached = read()
    const index = 1533,
      original = lines[index]
    // Replace a pressure stroke by a marker crossing a neighbouring stroke.
    const changed = {
      ...original,
      marker: true,
      color: '#ffbb00',
      points: [
        [326, 272, 0.6],
        [338, 274, 1],
        [346, 282, 0.4],
      ],
    }
    lines[index] = changed
    ink.refreshStroke(canvas, lines, 600, undefined, original)
    ink.refreshStroke(canvas, lines, 600, undefined, changed)
    const partial = read()
    redraw()
    const complete = read()
    lines[index] = original
    ink.refreshStroke(canvas, lines, 600, undefined, changed)
    const once = read()
    for (let i = 0; i < 100; i++) ink.refreshStroke(canvas, lines, 600, undefined, changed)
    const repeated = read()
    ink.refreshStroke(canvas, lines, 600, undefined, original)
    const undone = read()
    function compare(a, b) {
      let peak = 0,
        total = 0
      for (let i = 3; i < a.length; i += 4) {
        const difference = Math.abs(a[i] - b[i])
        peak = Math.max(peak, difference)
        total += difference
      }
      return { peak, area: total / 255 }
    }
    return {
      cold,
      median: warm[2],
      cached: compare(before, cached),
      edited: compare(before, partial),
      partial: compare(partial, complete),
      undo: compare(before, undone),
      repeated: compare(once, repeated),
    }
  })
  console.log('3200 strokes, 70400 pressure samples, 1200x720', report)
  assert.equal(report.cached.peak, 0)
  assert.equal(report.repeated.peak, 0, 'Identical clipped repaints must not accumulate alpha drift')
  assert(report.edited.area > 60)
  // Skia rasterizes the edge of a clipped path slightly differently than the
  // same path without clipping. Budget two opaque pixels over the whole sheet
  // and reject any missing stroke, isolated gap or cumulative fading.
  for (const diff of [report.partial, report.undo]) {
    assert(diff.peak <= 255 / 8)
    assert(diff.area < 2)
  }
} finally {
  await browser.close()
}
