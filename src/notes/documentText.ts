// Keep the portable first-line title convention used by search, backup and Markdown export.
export type TextContent = { title?: string; note: string }

export function splitTitle(note: string, label?: string): TextContent {
  const line = note.indexOf('\n')
  if (line <= 0 || note.slice(0, line) !== label) return { note }
  return { title: label, note: note.slice(line + 1) }
}
export function joinTitle({ title, note }: TextContent) {
  return title?.trim() ? (title.trim() + '\n' + note).trimEnd() : note.trim()
}

// A single title, paste, formatting command, or burst of typing is one undo step.
// Store references to the immutable image arrays so a move and its text are one undo step.
type DocumentSnapshot = TextContent & { photos?: string[]; photoLines?: number[]; photoSizes?: number[] }
function snapshot({ title, note, photos, photoLines, photoSizes }: DocumentSnapshot) {
  return { title, note, photos, photoLines, photoSizes }
}
type Field = 'title' | 'note'
export type Snapshot = DocumentSnapshot & { field: Field; at: number }
export class TextHistory {
  past: Snapshot[] = []
  future: Snapshot[] = []
  private last?: { field: Field; time: number; at: number }
  record(
    before: DocumentSnapshot,
    field: Field,
    value: string,
    typingAt?: number,
    now = Date.now(),
    layoutChanged = false,
  ) {
    const previous = before[field] ?? ''
    if (previous === value && !layoutChanged) return
    const at =
      typingAt === undefined
        ? previous.length
        : Math.min(previous.length, Math.max(0, typingAt + previous.length - value.length))
    const typing =
      typingAt !== undefined && Math.abs(value.length - previous.length) <= 1 && value[typingAt - 1] !== '\n'
    if (
      !typing ||
      this.last?.field !== field ||
      now - this.last.time > 700 ||
      Math.abs(this.last.at - at) > 1
    ) {
      this.past.push({ ...snapshot(before), field, at })
      if (this.past.length > 70) this.past.shift()
    }
    this.last = typing ? { field, time: now, at: typingAt } : undefined
    this.future.length = 0
  }
  step(current: DocumentSnapshot, redo = false) {
    const snapshot = (redo ? this.future : this.past).pop()
    if (snapshot) {
      const stack = redo ? this.past : this.future
      stack.push({
        photos: current.photos,
        photoLines: current.photoLines,
        photoSizes: current.photoSizes,
        note: current.note,
        title: current.title,
        field: snapshot.field,
        at: (current[snapshot.field] || '').length,
      })
      this.last = undefined
    }
    return snapshot
  }
}

// Use the indices in the original string. Unicode case folding can change a string's length.
export function findText(source: string, term: string) {
  if (!term) return []
  const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
  return Array.from(source.matchAll(pattern), (m) => ({ at: m.index!, end: m.index! + m[0].length }))
}
export function replaceText(source: string, matches: ReturnType<typeof findText>, replacement: string) {
  let position = 0
  const parts: string[] = []
  for (const { at, end } of matches) {
    parts.push(source.slice(position, at), replacement)
    position = end
  }
  return parts.join('') + source.slice(position)
}
