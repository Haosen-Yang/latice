export { appleDevice as appleKeyboard } from './platform'
export function composing(e: KeyboardEvent) {
  // WebKit can clear isComposing before the key that confirms an IME candidate.
  return e.isComposing || e.keyCode === 229
}

export function editing(target: EventTarget | null) {
  return (
    target instanceof Element &&
    !!target.closest(
      'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]',
    )
  )
}

export function shortcut(e: KeyboardEvent) {
  return (
    !composing(e) &&
    !e.defaultPrevented &&
    !e.repeat &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    e.key.toLowerCase() === 'n' &&
    !editing(e.target) &&
    !document.querySelector('dialog[open]')
  )
}

export function command(e: KeyboardEvent, key: string, shift = false) {
  return (
    !e.defaultPrevented &&
    !composing(e) &&
    !e.repeat &&
    !e.altKey &&
    e.ctrlKey !== e.metaKey &&
    e.shiftKey === shift &&
    e.key.toLowerCase() === key.toLowerCase()
  )
}
