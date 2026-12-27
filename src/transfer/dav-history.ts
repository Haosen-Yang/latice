import { useSyncExternalStore } from 'react'
import type { ProgressMap } from '../webdav'
import type { Position } from '../library'
import { positionChanges, resolvePosition, type Previous, type SavedPosition } from './position-history'

type Area = '阅读进度' | '内容同步' | '恢复历史' | '网盘备份' | '备份恢复' | '后台进度'
type Activity = { area: Area; at: number; summary: string; failed: boolean }
const journal = 'latice-sync-history'
const positions = 'latice-sync-previous'
function read<T>(key: string, empty: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? empty
  } catch {
    return empty
  }
}
let events = read<Activity[]>(journal, [])
let previous = read<Previous>(positions, {})
const listeners = new Set<() => void>()
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // History is best effort and must not interrupt a successful transfer.
  }
  for (const fn of listeners) fn()
}
export function useHistory() {
  return {
    events: useSyncExternalStore(subscribe, () => events),
    previous: useSyncExternalStore(subscribe, () => previous),
  }
}
// Store only counts and fixed descriptions. No account, URL, request body,
// book titles or free-form exceptions in the journal.
export function recordSync(area: Area, summary: string, failed = false, at = Date.now()) {
  const same = events[0]?.area === area && events[0].summary === summary && events[0].failed === failed
  events = [{ area, at, summary, failed }, ...events.slice(same ? 1 : 0, 39)]
  save(journal, events)
}
export function syncFailure(area: Area, error: unknown) {
  const msg = error instanceof Error ? error.message : ''
  const problem = /口令|解密|密钥/.test(msg)
    ? '请检查同步口令或本机密钥'
    : /登录|应用密码/.test(msg)
      ? '请更新网盘账号或应用密码'
      : /访问|拒绝|目录|权限/.test(msg)
        ? '请检查网盘目录和访问权限'
        : /空间不足|已满|Quota/.test(msg)
          ? '请检查本机和网盘可用空间'
          : /文件|数据|校验|格式/.test(msg)
            ? '请检查网盘文件是否完整'
            : /连接|网络|响应/.test(msg)
              ? '连接中断，请检查网络'
              : /停止|取消/.test(msg)
                ? '已停止'
                : '未完成，请稍后重试'
  recordSync(area, problem, true)
}
export function logExchange(
  before: ProgressMap,
  after: ProgressMap,
  joining: boolean,
  current: ProgressMap = before,
) {
  const { previous: next, kept, pulled, pushed } = positionChanges(previous, before, after, joining, current)
  if (kept) {
    previous = next
    save(positions, previous)
  }
  if (kept || pulled || pushed || joining || !events.length || events[0]?.failed)
    recordSync(
      '阅读进度',
      [
        pulled && '取回 ' + pulled + ' 本',
        pushed && '同步 ' + pushed + ' 本',
        kept && '已保留 ' + kept + ' 个原位置',
      ]
        .filter(Boolean)
        .join(' · ') || '进度一致',
    )
}
export function dismissPosition(id: string, chosen: SavedPosition, displaced?: Position) {
  previous = resolvePosition(previous, id, chosen, displaced)
  save(positions, previous)
}
export function clearHistory() {
  events = []
  previous = {}
  localStorage.removeItem(journal)
  localStorage.removeItem(positions)
  for (const fn of listeners) fn()
}
export function collectDelivery() {
  const status = window.LaticeDav?.lastDelivery?.()
  if (!status) return
  const [at, result] = status.split('/')
  recordSync(
    '后台进度',
    result === 'ok'
      ? '已上传'
      : result === 'changed'
        ? '云端有更新，已转交应用合并'
        : '未上传，已转交应用重试',
    result === 'retry',
    Number(at),
  )
}
