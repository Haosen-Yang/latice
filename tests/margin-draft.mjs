// Browser-side view of the raw screen-space strokes in an in-progress draft.
// Reads both the old single-key layout and the current immutable stroke batches.
export function readMarginDraft() {
  const key = Object.keys(localStorage).find(
    (key) => key.startsWith('latice-margin-') && !/-(width|ink)$/.test(key),
  )
  if (!key) return
  const record = JSON.parse(localStorage.getItem(key))
  if (record.version === 2) {
    const parts = new Map()
    record.ink = record.ink.map((ref) => {
      if (typeof ref !== 'number') return ref
      const i = Math.floor(ref / 8)
      if (!parts.has(i))
        parts.set(i, JSON.parse(localStorage.getItem('latice-ink:' + key + ':' + record.stamp + ':' + i)))
      return parts.get(i)[ref % 8]
    })
  }
  return record
}
