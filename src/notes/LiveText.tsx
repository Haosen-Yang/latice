import { useLayoutEffect, useRef } from 'react'
import { composing } from '../keyboard'
import { continueList, formatText, noteLines, keyboardFormat } from './writingText'
import './live-text.css'

// The textarea and the visible editor address identical UTF-16 offsets.
// Decorations only wrap text nodes. Imported HTML is never parsed, and a
// switch to source mode (or a backup) retains the writer's original text.
type Position = { start: number; end: number }
const editors = new WeakMap<
  HTMLTextAreaElement,
  {
    focus: (start: number, end: number) => void
    commit: (next: string, start: number) => void
    edit: (action: string) => void
  }
>()
export const liveEditor = (field: HTMLTextAreaElement) => editors.get(field)
export function focusText(field: HTMLTextAreaElement, from = field.selectionStart, to = from) {
  const live = editors.get(field)
  if (live) live.focus(from, to)
  else {
    field.focus({ preventScroll: true })
    field.setSelectionRange(from, to)
  }
}
function offsets(root: HTMLElement): Position | undefined {
  const selection = getSelection()
  if (!selection?.rangeCount) return
  const r = selection.getRangeAt(0)
  if (!root.contains(r.startContainer) || !root.contains(r.endContainer)) return
  const before = document.createRange()
  before.selectNodeContents(root)
  before.setEnd(r.startContainer, r.startOffset)
  const start = before.toString().length
  return { start, end: start + r.toString().length }
}
function putCaret(root: HTMLElement, start: number, end: number) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  range.selectNodeContents(root)
  let index = 0,
    started = false
  while (walker.nextNode()) {
    const el = walker.currentNode as Text
    const next = index + el.length
    if (!started && start <= next) {
      range.setStart(el, start - index)
      started = true
    }
    if (end <= next) {
      range.setEnd(el, end - index)
      break
    }
    index = next
  }
  if (!started) range.collapse(false)
  if (start === end && root.lastChild instanceof HTMLBRElement && end === root.textContent?.length) {
    range.setStartBefore(root.lastChild)
    range.collapse(true)
  }
  const selection = getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}
function span(value: string, kind: string) {
  const el = document.createElement('span')
  el.className = 'live-' + kind
  el.textContent = value
  return el
}
const styles: Record<string, string> = {
  '**': 'bold',
  '***': 'both',
  '*': 'italic',
  '~~': 'strike',
  '`': 'code',
  '==': 'mark',
  '++': 'underline',
}
function decorate(root: HTMLElement, value: string) {
  const result = document.createDocumentFragment()
  let at = 0
  for (const line of noteLines(value)) {
    if (line.offset > at) result.append(value.slice(at, line.offset))
    const end = value.indexOf('\n', line.offset)
    const raw = value.slice(line.offset, end < 0 ? undefined : end)
    const prefix = raw.slice(0, raw.length - line.text.length - Number(raw.endsWith('\r')))
    const row = span(
      '',
      line.code
        ? 'source'
        : line.prefix.startsWith('#')
          ? 'heading'
          : line.prefix === '>'
            ? 'quote'
            : line.done
              ? 'done'
              : 'line',
    )
    if (line.checkbox !== undefined) {
      const box = span(prefix, 'task')
      if (line.indent) row.style.marginInlineStart = line.indent + 'em'
      box.dataset.checkbox = String(line.checkbox)
      box.dataset.done = String(line.done)
      row.append(box)
    } else if (line.prefix.startsWith('#')) row.append(span(prefix, 'token'))
    else if (prefix) row.append(span(prefix, 'bullet'))
    const body = line.text
    let offset = 0
    if (!line.code)
      for (const part of body.matchAll(/(`|\*\*\*|\*\*|\*|~~|==|\+\+)(.+?)\1/g)) {
        if (part.index! > offset) row.append(body.slice(offset, part.index))
        row.append(span(part[1], 'token'), span(part[2], styles[part[1]]), span(part[1], 'token'))
        offset = part.index! + part[0].length
      }
    if (offset < body.length) row.append(body.slice(offset))
    if (raw.endsWith('\r')) row.append('\r')
    result.append(row)
    at = line.offset + raw.length
  }
  if (at < value.length) result.append(value.slice(at))
  if (value.endsWith('\n')) result.append(document.createElement('br'))
  root.replaceChildren(result)
}

export function LiveText({
  value,
  label,
  placeholder,
  change,
  activate,
  disabled,
  boundary,
}: {
  boundary?: (previous: boolean) => boolean
  value: string
  label: string
  placeholder: string
  change: (next: string, at?: number) => void
  activate?: (el: HTMLTextAreaElement) => void
  disabled: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement | null>(null)
  const ime = useRef(false)
  const syntax = useRef('')
  const pending = useRef<Position | null>(null)
  const dirty = useRef(false)
  function sync() {
    const pos = offsets(ref.current!)
    const raw = field.current
    if (pos && raw && (pos.start !== raw.selectionStart || pos.end !== raw.selectionEnd))
      raw.setSelectionRange(pos.start, pos.end)
    return pos
  }
  function refresh(next: string, force = false) {
    const root = ref.current!
    const code = next.replace(/[^\n#*`~>=\[\]\-+\d. ]+/g, 'a')
    if (force || root.textContent !== next || syntax.current !== code) {
      const pos = pending.current ?? (document.activeElement === root ? offsets(root) : undefined)
      decorate(root, next)
      if (pos && document.activeElement === root) putCaret(root, pos.start, pos.end)
    }
    syntax.current = code
    pending.current = null
  }
  function focus(start: number, end: number) {
    const root = ref.current!
    root.focus({ preventScroll: true })
    putCaret(root, start, end)
    sync()
  }
  function commit(next: string, start: number, end = start, typing = false) {
    const raw = field.current!
    if (raw.readOnly || raw.disabled || ime.current) return
    pending.current = { start, end }
    ref.current!.focus({ preventScroll: true })
    change(next, typing ? start : undefined)
    if (next === value) focus(start, end)
  }
  function edit(action: string) {
    const raw = field.current!
    const pos = sync() ?? { start: raw.selectionStart, end: raw.selectionEnd }
    const next =
      action === 'enter' ? continueList(value, pos.start) : formatText(value, pos.start, pos.end, action)
    if (!next) return false
    commit(value.slice(0, next.from) + next.insert + value.slice(next.to), next.start, next.end)
    return true
  }
  function insert(text: string) {
    const raw = field.current!
    const pos = sync() ?? { start: raw.selectionStart, end: raw.selectionEnd }
    commit(value.slice(0, pos.start) + text + value.slice(pos.end), pos.start + text.length, undefined, true)
  }
  function input() {
    if (ime.current) return
    const root = ref.current!
    // Chromium inserts a trailing break to keep the final empty line editable.
    const next = root.querySelector('div,p') ? root.innerText : root.textContent || ''
    const at = offsets(root)?.end ?? next.length
    dirty.current = true
    change(next, at)
  }
  useLayoutEffect(() => {
    const root = ref.current!
    const raw = root.previousElementSibling as HTMLTextAreaElement
    field.current = raw
    if (!ime.current) refresh(value, !!pending.current || (!dirty.current && root.textContent !== value))
    dirty.current = false
    editors.set(raw, { focus, edit, commit })
    document.addEventListener('selectionchange', sync)
    // Android input methods may send beforeinput without a hardware Enter.
    function softEnter(e: InputEvent) {
      if (disabled || ime.current || e.isComposing || !e.cancelable || e.defaultPrevented) return
      if (e.inputType !== 'insertParagraph' && e.inputType !== 'insertLineBreak') return
      e.preventDefault()
      const pos = sync()
      if (pos?.start !== pos?.end || !edit('enter')) insert('\n')
    }
    root.addEventListener('beforeinput', softEnter)
    return () => {
      root.removeEventListener('beforeinput', softEnter)
      editors.delete(raw)
      document.removeEventListener('selectionchange', sync)
    }
  })
  return (
    <div
      className="en-live"
      ref={ref}
      data-placeholder={placeholder}
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      aria-readonly={disabled}
      contentEditable={disabled ? false : 'plaintext-only'}
      suppressContentEditableWarning
      spellCheck={false}
      onFocus={() => activate?.(field.current!)}
      onBlur={() => {
        if (!ime.current && ref.current?.textContent === value) refresh(value, true)
      }}
      onInput={input}
      onCompositionStart={() => {
        ime.current = true
      }}
      onCompositionEnd={() => {
        ime.current = false
        input()
      }}
      onClick={(e) => {
        const item = (e.target as HTMLElement).closest<HTMLElement>('[data-checkbox]')
        if (!item || disabled) return
        const i = Number(item.dataset.checkbox)
        commit(value.slice(0, i) + (value[i] === ' ' ? 'x' : ' ') + value.slice(i + 1), i + 3)
      }}
      onKeyDown={(e) => {
        if (composing(e.nativeEvent) || ime.current) return
        if (boundary && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
          const pos = sync()
          if (pos && pos.start === pos.end) {
            if (!pos.start && ['ArrowLeft', 'Backspace', 'ArrowUp'].includes(e.key) && boundary(true)) {
              e.preventDefault()
              return
            }
            if (pos.end === value.length && ['ArrowRight', 'ArrowDown'].includes(e.key) && boundary(false)) {
              e.preventDefault()
              return
            }
          }
        }
        const raw = field.current!
        const action = keyboardFormat(e.nativeEvent, value, raw.selectionStart, raw.selectionEnd)
        if (action) {
          e.preventDefault()
          edit(action)
        } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault()
          const pos = sync()
          if (e.shiftKey || pos?.start !== pos?.end || !edit('enter')) insert('\n')
        }
      }}
      onPaste={(e) => {
        if (e.clipboardData.files.length) return
        e.preventDefault()
        insert(e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n'))
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) return
        e.preventDefault()
        const range = document.caretRangeFromPoint?.(e.clientX, e.clientY)
        if (range && ref.current!.contains(range.startContainer)) {
          const s = getSelection()
          s?.removeAllRanges()
          s?.addRange(range)
        }
        const text = e.dataTransfer.getData('text/plain')
        if (text) insert(text.replace(/\r\n?/g, '\n'))
      }}
    />
  )
}
