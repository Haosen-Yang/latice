import type { Day } from './reading-time'
import type { Book } from './library'

export function annualReading(year: number, records: Record<string, Day>, books: Book[]) {
  const months = Array.from({ length: 12 }, () => ({ time: 0, days: 0 }))
  const ids = new Set<string>()
  let total = 0,
    days = 0
  for (const [key, day] of Object.entries(records)) {
    if (!key.startsWith(year + '-')) continue
    const month = months[Number(key.slice(5, 7)) - 1]
    if (!month) continue
    let active = false
    for (const [id, t] of Object.entries(day)) {
      if (!Number.isFinite(t) || t <= 0) continue
      total += t
      month.time += t
      ids.add(id)
      active = true
    }
    if (active) {
      days++
      month.days++
    }
  }
  const finished = books
    .filter((b) => !!b.finishedAt && new Date(b.finishedAt).getFullYear() === year)
    .sort((a, b) => b.finishedAt! - a.finishedAt!)
  return { months, total, days, read: ids.size, finished }
}
export function annualGoal(raw: string | null) {
  const n = Number(raw)
  return Number.isSafeInteger(n) && n > 0 && n <= 9999 ? n : 0
}
