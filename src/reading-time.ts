import { useEffect } from 'react'
import { openDB, type DBSchema } from 'idb'

export function dayKey(d: Date) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export function shifted(d: Date, step: number) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + step)
}
export function weekOf(d: Date) {
  const first = shifted(d, -((d.getDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, i) => shifted(first, i))
}
export type Day = Record<string, number>
type Log = Record<string, Day>
interface ClockDB extends DBSchema {
  days: { key: string; value: Day }
}
const connect = () =>
  openDB<ClockDB>('moyu-reading-time', 1, {
    upgrade(db) {
      db.createObjectStore('days')
    },
  })
let connection: ReturnType<typeof connect> | undefined
const clock = () => (connection ??= connect())
export async function readingLog(): Promise<Log> {
  const store = (await clock()).transaction('days').store
  const [days, records] = await Promise.all([store.getAllKeys(), store.getAll()])
  return Object.fromEntries(days.map((day, i) => [day, records[i]]))
}
export async function resetLog() {
  await (await clock()).clear('days')
}
export function sum(day: Day = {}) {
  return Object.values(day).reduce((a, b) => a + b, 0)
}
export function streak(log: Log, date: Date) {
  let days = 0,
    d = sum(log[dayKey(date)]) ? date : shifted(date, -1)
  while (sum(log[dayKey(d)])) {
    days++
    d = shifted(d, -1)
  }
  return days
}
export function timeSlices(from: number, to: number) {
  const chunks: [string, number][] = []
  while (from < to) {
    const start = new Date(from)
    const end = Math.min(to, shifted(start, 1).getTime())
    chunks.push([dayKey(start), end - from])
    from = end
  }
  return chunks
}
async function record(book: string, from: number, to: number) {
  const tx = (await clock()).transaction('days', 'readwrite')
  for (const [day, elapsed] of timeSlices(from, to)) {
    const log = (await tx.store.get(day)) || {}
    log[book] = (log[book] || 0) + elapsed
    await tx.store.put(log, day)
  }
  await tx.done
}
export function isCounting() {
  return localStorage.getItem('moyu-time-off') !== 'true'
}
export function useReadingTime(book?: string) {
  useEffect(() => {
    if (!book) return
    let last = Date.now(),
      active = last,
      counting = false,
      failed = false
    function refresh() {
      const now = Date.now()
      // A frozen background tab or a suspended device must not credit a long gap.
      if (counting && !failed && last < now && now - last < 30000 && isCounting()) {
        void record(book!, last, Math.min(now, active + 180000)).catch(() => {
          if (!failed)
            window.dispatchEvent(new CustomEvent('moyu-alert', { detail: '此设备暂时无法保存阅读时长。' }))
          failed = true
        })
      }
      last = now
      counting =
        document.visibilityState === 'visible' &&
        document.hasFocus() &&
        !document.querySelector('dialog[open]') &&
        isCounting() &&
        now - active < 180000
    }
    const interact = () => {
      active = Date.now()
      if (!counting) refresh()
    }
    const hide = () => {
      refresh()
      counting = false
    }
    const restore = () => {
      active = Date.now()
      refresh()
    }
    const observer = new MutationObserver((changes) => {
      if (
        changes.some(
          (c) =>
            c.target instanceof HTMLDialogElement ||
            Array.from(c.removedNodes).some((n) => n instanceof HTMLDialogElement),
        )
      )
        refresh()
    })
    const reader = document.querySelector('.reader')
    if (reader)
      observer.observe(reader, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['open'],
      })
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart']
    events.forEach((e) => window.addEventListener(e, interact, { passive: true }))
    document.addEventListener('visibilitychange', restore)
    window.addEventListener('pagehide', hide)
    window.addEventListener('blur', hide)
    window.addEventListener('focus', restore)
    window.addEventListener('storage', refresh)
    const timer = setInterval(refresh, 10000)
    refresh()
    return () => {
      clearInterval(timer)
      observer.disconnect()
      events.forEach((e) => window.removeEventListener(e, interact))
      document.removeEventListener('visibilitychange', restore)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('blur', hide)
      window.removeEventListener('focus', restore)
      window.removeEventListener('storage', refresh)
      refresh()
    }
  }, [book])
}
