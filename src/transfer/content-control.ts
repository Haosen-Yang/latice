import { useSyncExternalStore } from 'react'
import { recordSync, syncFailure } from './dav-history'
import type { Space } from '../webdav'
import type { Scope } from './vault'
import type { SavePoint } from './mirror-store'
import type { InfoDecision, InfoConflict } from './book-merge'

export type Permission = Record<Scope, boolean>
const key = 'latice-auto-library'
const empty: Permission = { notes: false, books: false, prefs: false }
export const selected = (c: Permission) => c.notes || c.books || c.prefs
export const permission = (dav: Space): Permission => {
  const conf = JSON.parse(localStorage.getItem(key) ?? 'null')
  if (!conf || conf.space !== dav.space || conf.url !== dav.url || conf.user !== dav.user) return empty
  return {
    notes: conf.notes === true,
    books: conf.books === true,
    prefs: conf.prefs === true,
  }
}
let state = {
  busy: false,
  conflicts: [] as InfoConflict[],
  pending: localStorage.getItem(key + '-pending') === '1',
  error: false,
  message: '',
  last: Number(localStorage.getItem(key + '-last')) || 0,
}
const subscriptions = new Set<() => void>()
function subscribe(fn: () => void) {
  subscriptions.add(fn)
  return () => {
    subscriptions.delete(fn)
  }
}
function update(patch: Partial<typeof state>) {
  state = { ...state, ...patch }
  subscriptions.forEach((fn) => fn())
}
export const useContentStatus = () => useSyncExternalStore(subscribe, () => state)
let running: AbortController | undefined
let scheduled: number | undefined
let changedWhileRunning = false
let edited = true
const current = (dav: Space) => {
  const profile = JSON.parse(localStorage.getItem('latice-webdav') || 'null')
  return profile && profile.url === dav.url && profile.space === dav.space && profile.user === dav.user
}
function clearSchedule() {
  clearTimeout(scheduled)
  scheduled = undefined
}
export function queueContent(dav: Space | null, delay = 6500, localChange = false) {
  if (localChange) edited = true
  if (!dav || !selected(permission(dav))) return
  if (localChange && !state.pending) {
    localStorage.setItem(key + '-pending', '1')
    update({ pending: true })
  }
  if (running) {
    changedWhileRunning = true
    return
  }
  clearSchedule()
  scheduled = window.setTimeout(() => {
    scheduled = undefined
    if (!document.hidden && current(dav)) void syncContent(dav, undefined, undefined, !edited)
  }, delay)
}
export function flushContent(dav: Space | null) {
  if (dav && !running && state.pending && navigator.onLine) void syncContent(dav)
}
export function stopContent(forget = false) {
  clearSchedule()
  edited = true
  changedWhileRunning = false
  running?.abort()
  if (forget) {
    running = undefined
    localStorage.removeItem(key)
    localStorage.removeItem(key + '-last')
    localStorage.removeItem(key + '-pending')
    localStorage.removeItem('latice-previous-synced-layout')
    update({ busy: false, pending: false, error: false, last: 0, message: '', conflicts: [] })
  }
}
export async function startContent(dav: Space, selection: Permission) {
  if (running || !current(dav)) return
  if (!selected(selection)) {
    stopContent(true)
    return
  }
  localStorage.setItem(
    key,
    JSON.stringify({
      url: dav.url,
      user: dav.user,
      space: dav.space,
      ...selection,
    }),
  )
  await syncContent(dav)
}
export async function syncContent(
  dav: Space,
  point?: SavePoint,
  restoreSelection?: Permission,
  poll = false,
  decision?: InfoDecision,
) {
  if (running || !current(dav)) return
  const allow = point && restoreSelection ? restoreSelection : permission(dav)
  if (!selected(allow)) return
  clearSchedule()
  const controller = new AbortController()
  running = controller
  const active = () => controller === running && current(dav)
  const report = (message: string) => {
    if (active()) update({ message })
  }
  update({
    busy: true,
    error: false,
    message: point ? '正在恢复…' : '正在核对网盘…',
  })
  try {
    const { mirror } = await import('./mirror')
    const result = await mirror(dav, allow, controller.signal, report, point, poll, decision)
    if (!active()) return
    edited = !!point || changedWhileRunning || !!result.conflicts.length
    const pieces = []
    if (result.conflicts.length) pieces.push(result.conflicts.length + ' 本书的书目信息需要选择')
    if (result.added) pieces.push('新增 ' + result.added + ' 本书')
    if (result.notes) pieces.push('更新 ' + result.notes + ' 条笔记和书签')
    if (result.copies) pieces.push('保留 ' + result.copies + ' 份副本')
    if (result.changedPrefs) pieces.push('已更新阅读设置')
    if (result.organizer) pieces.push('已合并笔记本与智能规则')
    if (result.waiting) pieces.push(result.waiting + ' 本书的笔记待导入原书后同步')
    if (!point) {
      const last = Date.now()
      localStorage.setItem(key + '-last', String(last))
      if (!changedWhileRunning) localStorage.removeItem(key + '-pending')
      update({ last, pending: changedWhileRunning, conflicts: result.conflicts })
    }
    const text = pieces.join('，') || (point ? '本机已包含所选内容' : '已同步所选内容')
    report(text)
    if (!poll || pieces.length) recordSync(point ? '恢复历史' : '内容同步', text)
  } catch (e) {
    if (!active()) return
    edited = true
    syncFailure(point ? '恢复历史' : '内容同步', e)
    update({
      error: true,
      message: controller.signal.aborted
        ? '已停止本次传输。'
        : e instanceof Error
          ? e.message
          : '未能完成内容同步。',
    })
  } finally {
    if (controller === running) {
      running = undefined
      update({ busy: false })
      if (changedWhileRunning) {
        changedWhileRunning = false
        queueContent(dav)
      }
    }
  }
}
