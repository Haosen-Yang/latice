// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { MobileInk } from '../src/notes/MobileInk'
import type { Stroke } from '../src/notes/ink'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function notebook() {
  const root = document.createElement('div')
  const host = createRoot(root)
  let pageWidth = 1000
  let resize!: () => void
  const noop = () => {}
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(onResize: () => void) {
        resize = onResize
      }
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, 0, pageWidth, 1414),
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    setTransform: noop,
    clearRect: noop,
    fillRect: noop,
    setLineDash: noop,
    arc: noop,
    beginPath: noop,
    fill: noop,
    moveTo: noop,
    lineTo: noop,
    stroke: noop,
    closePath: noop,
    rect: noop,
    clip: noop,
    save: noop,
    restore: noop,
  } as unknown as CanvasRenderingContext2D)
  const change = vi.fn<(ink: Stroke[]) => void>()
  flushSync(() => host.render(createElement(MobileInk, { ink: [], change })))
  const canvas = root.querySelector<HTMLCanvasElement>('.ink-canvas')!
  canvas.setPointerCapture = noop
  function pointer(type: string, pointerId: number, options: PointerEventInit = {}) {
    canvas.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        isPrimary: true,
        pointerType: 'pen',
        pointerId,
        clientX: pointerId * 80,
        clientY: 100,
        pressure: 0.65,
        buttons: type === 'pointerup' ? 0 : 1,
        ...options,
      }),
    )
  }
  return {
    change,
    pointer,
    resize: () => {
      pageWidth = 720
      resize()
    },
    close: () => host.unmount(),
  }
}

it('includes a suspended pen stroke in the draft flush and ignores duplicate interruption events', () => {
  const flushed: Stroke[][] = []
  const onHide = () => flushed.push(change.mock.lastCall?.[0] ?? [])
  document.addEventListener('visibilitychange', onHide)
  const { change, pointer, close } = notebook()
  try {
    pointer('pointerdown', 1)
    pointer('pointermove', 1, { clientX: 190 })
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pagehide'))
    pointer('pointerup', 1, { clientX: 360 })
    expect(flushed[0]).toHaveLength(1)
    expect(flushed[0][0].points).toHaveLength(2)
    expect(change).toHaveBeenCalledOnce()
  } finally {
    document.removeEventListener('visibilitychange', onHide)
    close()
  }
})

it('clears a suspended touch gesture so the first finger can write again', () => {
  const { change, pointer, close } = notebook()
  try {
    pointer('pointerdown', 1, { pointerType: 'touch' })
    pointer('pointerdown', 2, { pointerType: 'touch', isPrimary: false })
    window.dispatchEvent(new Event('pagehide'))
    expect(change).not.toHaveBeenCalled()
    pointer('pointerdown', 3, { pointerType: 'touch' })
    pointer('pointerup', 3, { pointerType: 'touch' })
    expect(change).toHaveBeenCalledOnce()
    expect(change.mock.lastCall![0][0].points[0][0]).toBe(240)
  } finally {
    close()
  }
})

it('finishes the pen in the old coordinate system when the page changes width', () => {
  const { change, pointer, resize, close } = notebook()
  try {
    pointer('pointerdown', 1)
    resize()
    pointer('pointerup', 1, { clientX: 340 })
    expect(change).toHaveBeenCalledOnce()
    expect(change.mock.lastCall![0][0].points).toHaveLength(1)
    expect(change.mock.lastCall![0][0].points[0][0]).toBe(80)
  } finally {
    close()
  }
})
