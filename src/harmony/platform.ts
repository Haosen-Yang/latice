import { android, saveAndroidFile } from '../android'
import { nativeApple, applePost, saveAppleFile } from '../apple'
import type { Stroke } from '../notes/ink'
import { appleKeyboard, command, composing, editing } from '../keyboard'
export const harmony = import.meta.env.MODE === 'harmony'
export const nativeHandwriting = harmony || nativeApple
export const nativeReader = nativeHandwriting || android
type Host = {
  setLayer(value: string): void
  begin(kind: string, name: string): boolean
  append(chunk: string): boolean
  finish(): boolean
  help(): void
}
type InkEvent = { session: string; index: number; remove: number; add: Stroke[] }
declare global {
  interface Window {
    MoyuNative?: Host
    moyuReceive?: (event: string, payload: string) => void
  }
}

let onInk: ((event: InkEvent) => void) | undefined
let session = 0
// Show selected text or the visible paragraphs without changing the note's saved quote.
function readingExcerpt() {
  const area = document.querySelector('.reader .read-area')
  if (!area) return ''
  const bounds = area.getBoundingClientRect()
  const paragraphs = area.querySelectorAll('article :is(h1,h2,h3,p,li,pre), .moyu-pdf-text span')
  const parts: string[] = []
  let length = 0
  for (const element of paragraphs) {
    const rect = element.getBoundingClientRect()
    if (rect.top >= bounds.bottom) break
    if (rect.bottom <= bounds.top || !rect.height || element.querySelector('p, li')) continue
    const text = element.textContent?.trim()
    if (text) {
      const offset = Math.floor((Math.max(0, bounds.top - rect.top) / rect.height) * text.length)
      const part = text.slice(Math.max(0, offset - 20), offset + 2500)
      parts.push(part)
      length += part.length
      if (length >= 2500) break
    }
  }
  return parts.join(area.querySelector('article') ? '\n\n' : ' ').slice(0, 2500)
}

export function startInk(ink: Stroke[], reference: string | undefined, set: (ink: Stroke[]) => void) {
  const id = String(++session)
  let local = ink
  onInk = (event) => {
    if (event.session !== id) return
    local = [...local.slice(0, event.index), ...event.add, ...local.slice(event.index + event.remove)]
    set(local)
  }
  const payload = { lines: ink, reference: reference ?? readingExcerpt() }
  const sent = nativeApple
    ? applePost({ kind: 'ink', id, ...payload })
    : transmit('ink', id, JSON.stringify(payload))
  if (!sent) onInk = undefined
  return sent
}
export function stopInk() {
  onInk = undefined
}

function transmit(kind: string, name: string, data: string) {
  const host = window.MoyuNative
  if (!harmony || !host || !host.begin(kind, name)) return false
  for (let start = 0; start < data.length; start += 48000) {
    if (!host.append(data.slice(start, start + 48000))) return false
  }
  return host.finish()
}

export function saveFile(filename: string, blob: Blob) {
  if (android) {
    void saveAndroidFile(filename, blob)
    return
  }
  if (nativeApple) {
    void saveAppleFile(filename, blob)
    return
  }
  if (harmony) {
    const input = new FileReader()
    input.onload = () => {
      if (!transmit('file', filename, String(input.result).split(',')[1]))
        window.dispatchEvent(new CustomEvent('moyu-alert', { detail: '文件未导出，请检查可用空间后重试。' }))
    }
    input.readAsDataURL(blob)
    return
  }
  const link = document.createElement('a')
  link.download = filename
  link.href = URL.createObjectURL(blob)
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export function showShortcuts() {
  window.MoyuNative?.help()
}
// Leave browser window, file and print shortcuts alone in a regular tab.
function standalone() {
  return (
    nativeApple ||
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}
export function penShortcut(e: KeyboardEvent) {
  if (!command(e, 'p', true)) return false
  if (harmony || android) return e.ctrlKey
  return appleKeyboard && e.metaKey && standalone() && !editing(e.target)
}
export function ctrl(e: KeyboardEvent, key: string) {
  if (!command(e, key) || editing(e.target)) return false
  if (harmony || android) return true
  return appleKeyboard && e.metaKey && (key === 'b' || key === 'i' || standalone())
}
if (nativeReader) {
  document.documentElement.dataset.system = android ? 'android' : nativeApple ? 'apple' : 'harmony'
  let layer = ''
  function syncLayer() {
    const latest = document.querySelector('dialog[open]')
      ? 'dialog'
      : document.querySelector('.reader')
        ? 'reading'
        : document.querySelector('.shelf-search')
          ? 'search'
          : 'shelf'
    if (latest !== layer && window.MoyuNative) {
      layer = latest
      window.MoyuNative.setLayer(latest)
    }
  }
  if (harmony)
    new MutationObserver(syncLayer).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['open'],
    })
  window.moyuReceive = (kind, data) => {
    if (kind === 'ink') onInk?.(JSON.parse(data))
    if (kind === 'ready') {
      layer = ''
      syncLayer()
    }
    if (kind === 'back') {
      const active = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')).at(-1)
      if (active) active.dispatchEvent(new Event('cancel', { cancelable: true }))
      else document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    }
    if (kind === 'key') {
      const keys = JSON.parse(data) as KeyboardEventInit
      const target = document.activeElement || document.body
      target.dispatchEvent(new KeyboardEvent('keydown', { ...keys, bubbles: true, cancelable: true }))
    }
    if (kind === 'finish') {
      onInk = undefined
      if (data === 'save')
        requestAnimationFrame(() => {
          document.querySelector<HTMLButtonElement>('.note-save, .mk-editor button[type="submit"]')?.click()
        })
    }
    if (kind === 'message') window.dispatchEvent(new CustomEvent('moyu-alert', { detail: data }))
  }
  // Web components can focus a control inside a dialog instead of the page.
  window.addEventListener('keydown', (e) => {
    if (composing(e) || e.defaultPrevented) return
    if (harmony && e.key === 'F1') {
      e.preventDefault()
      showShortcuts()
    }
    if (penShortcut(e) && document.querySelector('dialog[open] .quick-note, .mk-editor')) {
      e.preventDefault()
      const editor = document.querySelector('.quick-note, .mk-editor')
      const btn =
        editor?.querySelector<HTMLButtonElement>('.harmony-draw') ||
        editor?.querySelector<HTMLButtonElement>('.quick-draw')
      btn?.click()
    }
  })
}
