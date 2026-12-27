// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { command, editing } from '../src/keyboard'
import { InkPad } from '../src/notes/InkPad'
import type { Stroke } from '../src/notes/ink'

function key(key: string, options: KeyboardEventInit = {}) {
  return new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('accepts exact Control or Command combinations, excluding IME confirmation and held keys', () => {
  expect(command(key('s', { ctrlKey: true }), 's')).toBe(true)
  expect(command(key('Enter', { metaKey: true, shiftKey: true }), 'Enter', true)).toBe(true)
  for (const extra of [
    { isComposing: true },
    { keyCode: 229 },
    { repeat: true },
    { altKey: true },
    { ctrlKey: true },
    { shiftKey: true },
  ]) {
    expect(command(key('Enter', { metaKey: true, ...extra }), 'Enter')).toBe(false)
  }
  const used = key('s', { metaKey: true })
  used.preventDefault()
  expect(command(used, 's')).toBe(false)
})

it('reserves browser commands and leaves text editing alone on Mac and desktop-mode iPad', async () => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
  const { ctrl, penShortcut } = await import('../src/harmony/platform')
  const cmd = (letter: string) => key(letter, { metaKey: true })
  const pen = key('P', { metaKey: true, shiftKey: true })
  expect(ctrl(cmd('b'), 'b')).toBe(true)
  expect(ctrl(cmd('n'), 'n')).toBe(false)
  expect(ctrl(cmd('o'), 'o')).toBe(false)
  expect(penShortcut(pen)).toBe(false)
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(display-mode: standalone)' }))
  expect(ctrl(cmd('n'), 'n')).toBe(true)
  expect(ctrl(cmd('o'), 'o')).toBe(true)
  expect(penShortcut(pen)).toBe(true)
  const editor = document.createElement('div')
  editor.innerHTML = '<div contenteditable><span>输入中</span></div>'
  const event = cmd('b')
  editor.querySelector('span')!.dispatchEvent(event)
  expect(editing(event.target)).toBe(true)
  expect(ctrl(event, 'b')).toBe(false)
})

it('gives the pen priority over a palm and commits just one pressure-sensitive stroke', () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const change = vi.fn<(ink: Stroke[]) => void>()
  const noop = () => {}
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    setTransform: noop,
    clearRect: noop,
    arc: noop,
    beginPath: noop,
    fill: noop,
  } as unknown as CanvasRenderingContext2D)
  flushSync(() => root.render(createElement(InkPad, { ink: [], change })))
  const canvas = host.querySelector('canvas')!
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 600)
  canvas.setPointerCapture = noop
  function pointer(type: string, pointerType: string, pointerId: number) {
    canvas.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        isPrimary: true,
        pointerType,
        pointerId,
        clientX: pointerId * 10,
        clientY: 50,
        pressure: 0.75,
      }),
    )
  }
  pointer('pointerdown', 'touch', 1)
  pointer('pointerdown', 'pen', 2)
  pointer('pointerup', 'touch', 1)
  pointer('pointerdown', 'pen', 3)
  pointer('pointerup', 'pen', 3)
  pointer('pointerup', 'pen', 2)
  pointer('pointerdown', 'touch', 4)
  pointer('pointerup', 'touch', 4)
  expect(change).toHaveBeenCalledTimes(1)
  expect(change.mock.calls[0][0][0].points).toEqual([[20, 50, 1.3]])
  root.unmount()
})
