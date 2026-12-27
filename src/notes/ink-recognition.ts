import { bounds } from './ink-edit'
import { render, type Stroke } from './ink'
import { cropPixels } from './ink-crop'
import { objects } from './ink-objects'
import { examples, matchExample } from './ink-glyph'

export function recognitionFrame(ink: Stroke[]) {
  const b = bounds(ink)
  const w = b.right - b.left,
    h = b.bottom - b.top
  const pad = Math.max(22, 0.025 * Math.max(w, h))
  return { x: b.left - pad, y: b.top - pad, w: w + 2 * pad, h: h + 2 * pad }
}

// Render actual ink on white, independently of the camera, dark paper or
// handwritten page origin. Selected strokes may be outside the nominal page.
export function inkImage(canvas: HTMLCanvasElement, ink: Stroke[]) {
  if (!ink.length) return
  const box = recognitionFrame(ink)
  const size = cropPixels(box, 1900)
  canvas.width = size.width
  canvas.height = size.height
  render(
    canvas,
    ink.map((s) => ({ ...s, color: '#151515', marker: false, brush: undefined })),
    false,
    600,
    undefined,
    box,
  )
  const ctx = canvas.getContext('2d')!
  ctx.resetTransform()
  ctx.globalCompositeOperation = 'destination-over'
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.globalCompositeOperation = 'source-over'
}
export async function inkWorker(report: (progress: number) => void) {
  const { createWorker, OEM } = await import('tesseract.js')
  const root = location.origin + '/ocr/'
  return createWorker(['chi_sim', 'eng'], OEM.LSTM_ONLY, {
    langPath: root,
    corePath: root + 'tesseract-core-lstm.wasm.js',
    workerPath: root + 'worker.min.js',
    workerBlobURL: false,
    cacheMethod: 'none',
    errorHandler: () => report(-1),
    logger: (e) => {
      if (e.status === 'recognizing text') report(e.progress)
    },
  })
}
export function knownInk(ink: Stroke[]) {
  const samples = examples()
  const words: string[] = []
  const unknown: Stroke[] = []
  const whole = matchExample(ink, samples)
  if (whole) return { words: [whole], unknown }
  for (const item of objects(ink)) {
    const text = item[0].group && matchExample(item, samples)
    if (text) words.push(text)
    else for (const s of item) if (!s.text && !s.marker) unknown.push(s)
  }
  return { words, unknown }
}
