import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'

// One idle, phone-sized raster per reader. On motion the in-flight job is
// cancelled. The next page takes ownership of a completed canvas on a hit.
export class AdjacentRaster {
  private timer?: number
  private task?: RenderTask
  private generation = 0
  private ready?: { page: number; canvas: HTMLCanvasElement }

  cancel() {
    this.generation++
    clearTimeout(this.timer)
    this.task?.cancel()
    this.task = undefined
  }

  clear() {
    this.cancel()
    if (this.ready) this.ready.canvas.width = this.ready.canvas.height = 0
    this.ready = undefined
  }

  take(page: number, width: number, height: number) {
    const ready = this.ready
    if (ready?.page === page && ready.canvas.width === width && ready.canvas.height === height) {
      this.ready = undefined
      return ready.canvas
    }
    this.clear()
  }

  schedule(doc: PDFDocumentProxy, page: number, width: number) {
    if (page < 0 || page >= doc.numPages || document.hidden) return
    const generation = this.generation
    this.timer = window.setTimeout(async () => {
      if (document.hidden) return
      let source: PDFPageProxy | undefined
      let canvas: HTMLCanvasElement | undefined
      try {
        const next = await doc.getPage(page + 1)
        if (generation !== this.generation) return
        source = next
        const viewport = next.getViewport({
          scale: width / next.getViewport({ scale: 1 }).width,
        })
        const d = window.devicePixelRatio
        const w = Math.ceil(viewport.width * d)
        const h = Math.ceil(viewport.height * d)
        if (w * h > 2_500_000 || Math.max(w, h) > 8192) return
        canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        this.task = next.render({
          canvas,
          viewport,
          transform: [d, 0, 0, d, 0, 0],
        })
        await this.task.promise
        if (generation === this.generation) {
          this.ready = { page, canvas }
          canvas = undefined
        }
      } catch {
        // Cancellation or a damaged neighbour must never affect the visible page.
      } finally {
        if (canvas) canvas.width = canvas.height = 0
        if (generation === this.generation) this.task = undefined
        source?.cleanup()
      }
    }, 360)
  }
}
