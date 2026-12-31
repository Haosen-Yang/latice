// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { PageInk } from '../src/pdf/PageInk'
import { pageInk } from '../src/pdf/ink'
import { saveBook, type Book } from '../src/library'
import type { PdfBook } from '../src/pdf'

vi.mock('../src/library', () => ({ saveBook: vi.fn(), errorMessage: String }))
vi.mock('../src/i18n', () => ({ uiText: (value: string) => value }))
vi.mock('../src/Panels', () => ({ Drawer: ({ children }: { children: ReactNode }) => children }))
vi.mock('../src/pdf/export', () => ({}))

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

function editor() {
  const view = document.createElement('div')
  view.className = 'reader'
  const host = createRoot(view)
  const noop = () => {}
  const clear = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    setTransform: noop,
    clearRect: clear,
    arc: noop,
    beginPath: noop,
    fill: noop,
    moveTo: noop,
    lineTo: noop,
    stroke: noop,
    closePath: noop,
  } as unknown as CanvasRenderingContext2D)
  let book: Book = { id: 'demo', title: 'Ink', format: 'PDF', added: 1 }
  vi.mocked(saveBook).mockImplementation(async (_, edit) => (book = edit(book)))
  const render = (width = 1000, height = 600) =>
    flushSync(() =>
      host.render(
        createElement(PageInk, {
          sheet: { count: 1 } as PdfBook,
          page: 0,
          record: book,
          update: noop,
          toggle: noop,
          notify: noop,
          active: true,
          dims: { width, height },
        }),
      ),
    )
  render()
  const canvas = view.querySelector('canvas')!
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, canvas.width, canvas.height)
  const pointer = (type: string, pointerId: number, options: PointerEventInit = {}) => {
    canvas.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        isPrimary: true,
        pointerType: 'pen',
        pointerId,
        clientX: pointerId * 100,
        clientY: 50,
        pressure: 0.75,
        ...options,
      }),
    )
  }
  return { view, pointer, clear, render, lines: () => pageInk(book, 0), close: () => host.unmount() }
}

function precisionEraser(view: HTMLElement) {
  const eraser = view.querySelector<HTMLButtonElement>('button[aria-label="橡皮"]')!
  flushSync(() => eraser.click())
  flushSync(() => eraser.click())
  const choice = Array.from(view.querySelectorAll('.choices button')).find((b) => b.textContent === '局部擦')
  flushSync(() => (choice as HTMLButtonElement).click())
}

it('cuts only the swept region on portrait pages, preserving both ends, pressure and undo', () => {
  const { view, pointer, render, lines, close } = editor()
  render(1000, 1200)
  flushSync(() => {
    pointer('pointerdown', 1, { clientX: 100, clientY: 600, pressure: 0.25 })
    pointer('pointerup', 1, { clientX: 900, clientY: 600, pressure: 0.75 })
  })
  const original = lines()
  precisionEraser(view)
  flushSync(() => {
    pointer('pointerdown', 2, { clientX: 500, clientY: 520 })
    pointer('pointerup', 2, { clientX: 500, clientY: 680 })
  })
  const pieces = lines()
  expect(pieces).toHaveLength(2)
  expect(pieces[0].points[0]).toEqual(original[0].points[0])
  expect(pieces[1].points.at(-1)).toEqual(original[0].points.at(-1))
  expect(pieces[0].points.at(-1)![0]).toBeCloseTo(490.5)
  expect(pieces[1].points[0][0]).toBeCloseTo(509.5)
  expect(pieces[0].points.at(-1)![1]).toBeCloseTo(300)
  expect(pieces[0].points.at(-1)![2]).toBeLessThan(pieces[1].points[0][2])
  flushSync(() => view.querySelector<HTMLButtonElement>('button[aria-label="撤销笔迹"]')!.click())
  expect(lines()).toEqual(original)
  flushSync(() => view.querySelector<HTMLButtonElement>('button[aria-label="重做笔迹"]')!.click())
  expect(lines()).toEqual(pieces)
  close()
})

it('treats pen excursions and interrupted cuts as non-destructive', () => {
  const { view, pointer, lines, close } = editor()
  flushSync(() => {
    pointer('pointerdown', 1)
    pointer('pointerup', 1, { clientX: 900 })
  })
  precisionEraser(view)
  pointer('pointerdown', 2, { clientY: 25 })
  pointer('pointermove', 2, { clientX: -100 })
  pointer('pointerup', 2, { clientY: 85 })
  pointer('pointerdown', 3)
  window.dispatchEvent(new Event('pagehide'))
  pointer('pointerup', 3)
  expect(lines()).toHaveLength(1)
  expect(saveBook).toHaveBeenCalledOnce()
  close()
})

it('discards a hand that touched the PDF before the nib without dropping the first pen stroke', () => {
  const { pointer, clear, lines, close } = editor()
  pointer('pointerdown', 1, { pointerType: 'touch' })
  clear.mockClear()
  pointer('pointerdown', 2)
  expect(clear).toHaveBeenCalledOnce()
  pointer('pointerup', 1, { pointerType: 'touch' })
  pointer('pointerup', 2)
  expect(saveBook).toHaveBeenCalledOnce()
  expect(lines()[0].points).toEqual([[200, 50, 1.43]])
  close()
})

it('ignores a large palm contact before any pen events', () => {
  const { pointer, lines, close } = editor()
  pointer('pointerdown', 1, { pointerType: 'touch', width: 60, height: 30 })
  pointer('pointerup', 1, { pointerType: 'touch' })
  expect(lines()).toEqual([])
  expect(saveBook).not.toHaveBeenCalled()
  close()
})

it('retracts an apparent finger stroke when its contact grows into a palm', () => {
  const { pointer, clear, close } = editor()
  pointer('pointerdown', 1, { pointerType: 'touch', width: 5, height: 8 })
  clear.mockClear()
  pointer('pointermove', 1, { pointerType: 'touch', width: 52, height: 36 })
  pointer('pointerup', 1, { pointerType: 'touch' })
  expect(clear).toHaveBeenCalledOnce()
  expect(saveBook).not.toHaveBeenCalled()
  close()
})

it('does not replay earlier strokes on ordinary pen-up but does redraw at a new size', () => {
  const { pointer, render, clear, lines, close } = editor()
  clear.mockClear()
  for (const id of [1, 2, 3]) {
    flushSync(() => {
      pointer('pointerdown', id)
      pointer('pointerup', id, { clientX: id * 100 + 30, pressure: 0 })
    })
  }
  expect(lines()).toHaveLength(3)
  expect(clear).not.toHaveBeenCalled()
  render(1200)
  expect(clear).toHaveBeenCalledOnce()
  close()
})

it('uses the notebook calibration and preserves the last measured force on lift', () => {
  localStorage.setItem('latice-brushes', '{"calibration":{"soft":0.25,"firm":0.75}}')
  const { pointer, lines, close } = editor()
  pointer('pointerdown', 1, { pressure: 0.25 })
  pointer('pointermove', 1, { clientX: 120, pressure: 0.75 })
  pointer('pointerup', 1, { clientX: 170, pressure: 0 })
  expect(lines()[0].points.map(([, , p]) => p)).toEqual([0.37, 1.69, 1.69])
  close()
})

it('respects the shared pressure switch including pen lift', () => {
  localStorage.setItem('latice-brushes', '{"pressure":false}')
  const { pointer, lines, close } = editor()
  pointer('pointerdown', 1)
  pointer('pointermove', 1, { clientX: 120, pressure: 0.1 })
  pointer('pointerup', 1, { clientX: 130, pressure: 0 })
  expect(lines()[0].points.map(([, , p]) => p)).toEqual([1, 1, 1])
  close()
})

it('preserves the nib stroke once when the app suspends mid-line and ignores a late pointerup', () => {
  const { pointer, lines, close } = editor()
  pointer('pointerdown', 1)
  pointer('pointermove', 1, { clientX: 170 })
  window.dispatchEvent(new Event('pagehide'))
  pointer('pointerup', 1, { clientX: 300 })
  expect(saveBook).toHaveBeenCalledOnce()
  expect(lines()[0].points.map(([x]) => x)).toEqual([100, 170])
  close()
})

it('keeps writing through an equivalent render and finishes the stroke on a real resize', () => {
  const { pointer, render, lines, close } = editor()
  pointer('pointerdown', 1)
  render()
  expect(saveBook).not.toHaveBeenCalled()
  pointer('pointermove', 1, { clientX: 130 })
  render(1200)
  expect(saveBook).toHaveBeenCalledOnce()
  expect(lines()[0].points.map(([x]) => x)).toEqual([100, 130])
  close()
})

it('rolls back interrupted eraser and touch previews without damaging saved ink', () => {
  const { pointer, lines, clear, render, close } = editor()
  pointer('pointerdown', 3, { pointerType: 'touch' })
  window.dispatchEvent(new Event('pagehide'))
  expect(saveBook).not.toHaveBeenCalled()
  flushSync(() => {
    pointer('pointerdown', 1)
    pointer('pointerup', 1)
  })
  render()
  clear.mockClear()
  pointer('pointerdown', 2, { button: 5, buttons: 32, clientX: 100 })
  expect(clear).toHaveBeenCalledOnce()
  window.dispatchEvent(new Event('pagehide'))
  pointer('pointerup', 2)
  expect(clear).toHaveBeenCalledTimes(2)
  expect(saveBook).toHaveBeenCalledOnce()
  expect(lines()).toHaveLength(1)
  close()
})

it('shows the hardware eraser footprint and hides it off paper or on cancellation', () => {
  const { view, pointer, close } = editor()
  const ring = view.querySelector<HTMLDivElement>('.read-ink-cursor')!
  pointer('pointerdown', 2, { button: 5, buttons: 32, clientY: 300 })
  expect(ring.hidden).toBe(false)
  expect(ring.style.width).toBe('1.6%')
  expect(ring.style.left).toBe('20%')
  expect(ring.style.top).toBe('50%')
  pointer('pointermove', 2, { clientX: -1 })
  expect(ring.hidden).toBe(true)
  pointer('pointermove', 2, { clientX: 910 })
  expect(ring.hidden).toBe(false)
  pointer('pointercancel', 2)
  expect(ring.hidden).toBe(true)
  expect(saveBook).not.toHaveBeenCalled()
  close()
})

it.each([true, false])('honors the notebook hover setting (%s) without disabling the eraser', (hover) => {
  localStorage.setItem('latice-brushes', JSON.stringify({ hover }))
  const { view, pointer, close } = editor()
  const ring = view.querySelector<HTMLDivElement>('.read-ink-cursor')!
  flushSync(() => view.querySelector<HTMLButtonElement>('button[aria-label="橡皮"]')!.click())
  pointer('pointermove', 1, { buttons: 0 })
  expect(ring.hidden).toBe(!hover)
  pointer('pointerdown', 1)
  expect(ring.hidden).toBe(false)
  pointer('pointerup', 1)
  expect(ring.hidden).toBe(true)
  close()
})
