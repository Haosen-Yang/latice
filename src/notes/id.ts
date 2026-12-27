import type { Book } from '../library'

// A note keeps its ID when moved to the bin. Imported timestamps can be ahead of this device.
export function nextMarkId(book: Book, now = Date.now()) {
  const ids = new Set(book.marks?.map((m) => m.id))
  for (const { mark } of book.trash || []) ids.add(mark.id)
  while (ids.has(now)) now++
  return now
}
