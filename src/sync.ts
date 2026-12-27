import { android } from './android'
import { protectNotes, protectProgress } from './transfer/recovery-run'
import type { PeerEdit } from './transfer/peers'
import { flushContent, queueContent, stopContent } from './transfer/content-control'
import { clearHistory, collectDelivery, logExchange, syncFailure } from './transfer/dav-history'
import { directory, forgetDav, stageProgress, transferProgress, type DavLogin, type Space } from './webdav'
import { nativeReader } from './harmony/platform'
import { useSyncExternalStore } from 'react'
import { readJson, type Position } from './library'
import { bytesToHex } from '@noble/hashes/utils.js'

type Entry = { progress: Position; updatedAt: number; dirty?: boolean }
type Records = Record<string, Entry>
type Status = 'off' | 'online' | 'offline' | 'working'
const key = 'moyu-sync'
const dataKey = 'moyu-positions'
export const beginning: Position = { chapter: 0, ratio: 0, percent: 0 }
const valid = /^[a-f0-9]{64}$/
const incoming = location.hash.slice(1).replace(/^pair=/, '')
export const joined = !nativeReader && valid.test(incoming)
if (joined) history.replaceState(null, '', location.pathname + location.search)
let token = nativeReader ? '' : localStorage.getItem(key) || ''
let entries = readJson<Records>(dataKey, {})
let status: Status = token ? 'working' : 'off'
const davKey = 'latice-webdav'
let dav = android ? readJson<Space | null>(davKey, null) : null
let lastSync = dav ? Number(localStorage.getItem('latice-last-sync')) || 0 : 0
let davMessage = ''
if (dav) status = 'working'
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
let snapshot = {
  token,
  entries,
  status: status as Status,
  lastSync,
  dav: dav as Space | null,
  davMessage,
}
const update = () => {
  snapshot = { token, entries, status, lastSync, dav, davMessage }
  listeners.forEach((fn) => fn())
}
function setEntries(next: Records) {
  localStorage.setItem(dataKey, JSON.stringify(next))
  entries = next
  update()
}
// Only fill absent local positions. Archive data never supplies a server revision or sync flag.
export function stagePositions(incoming: Map<string, Position>) {
  const original = localStorage.getItem(dataKey)
  const stored: Records = original ? JSON.parse(original) : {}
  const additions: Records = {}
  for (const [id, progress] of incoming) {
    if (!entries[id] && !stored[id]) additions[id] = { progress, updatedAt: 0 }
  }
  const count = Object.keys(additions).length
  const next = JSON.stringify({ ...stored, ...additions })
  if (count) localStorage.setItem(dataKey, next)
  return {
    count,
    rollback() {
      if (count && localStorage.getItem(dataKey) === next) {
        if (original === null) localStorage.removeItem(dataKey)
        else localStorage.setItem(dataKey, original)
      }
    },
    publish() {
      if (!count) return
      entries = { ...additions, ...stored, ...entries }
      update()
    },
  }
}
export function useSync() {
  return useSyncExternalStore(subscribe, () => snapshot)
}
let timer: number
export function setPosition(id: string, progress: Position) {
  setEntries({
    ...entries,
    [id]: { progress, dirty: true, updatedAt: entries[id]?.updatedAt || 0 },
  })
  if (android) protectProgress()
  if (dav) queueDav()
  if (token) {
    clearTimeout(timer)
    timer = window.setTimeout(syncNow, 650)
  }
}
let davRun: Promise<void> | undefined
let scheduled: number | undefined
function queueDav() {
  if (!dav) return
  void stageProgress(dav, entries).catch(() => undefined)
  if (scheduled !== undefined) return
  scheduled = window.setTimeout(
    () => void syncNow(),
    Math.max(2200, Math.min(11500, lastSync + 11500 - Date.now())),
  )
}
function clearDavTimer() {
  clearTimeout(scheduled)
  scheduled = undefined
}
async function exchange(profile: Space, login?: DavLogin, action?: PeerEdit) {
  const previous = dav
  status = 'working'
  davMessage = ''
  update()
  clearDavTimer()
  const base = entries
  try {
    const next = await transferProgress(profile, base, login, !previous && !!login, action)
    if (dav !== previous) return
    logExchange(base, next, !previous && !!login, entries)
    for (const [id, item] of Object.entries(entries)) {
      if (base[id] !== item)
        next[id] = {
          ...item,
          updatedAt: next[id]?.updatedAt || 0,
          dirty: true,
        }
    }
    if (login) {
      localStorage.setItem(davKey, JSON.stringify(profile))
      dav = profile
    }
    status = 'online'
    lastSync = Date.now()
    localStorage.setItem('latice-last-sync', String(lastSync))
    setEntries(next)
    if (Object.values(next).some((e) => e.dirty)) queueDav()
  } catch (e) {
    if (dav !== previous) return
    status = dav ? 'offline' : 'off'
    davMessage = e instanceof Error ? e.message : '无法连接到网盘。'
    if (dav) syncFailure('阅读进度', e)
    update()
    if (action) throw e
    if (login) {
      if (!previous) await forgetDav(profile).catch(() => undefined)
      throw e
    }
  }
}
export async function connectDav(target: Space, password: string, create: boolean, passphrase?: string) {
  if (davRun) await davRun
  const profile = {
    url: directory(target.url),
    user: target.user.trim(),
    space: target.space,
    ...(target.secure ? { secure: true as const } : {}),
  }
  if (profile.secure && !dav && !passphrase) throw Error('请输入同步口令。')
  if (profile.secure && passphrase && password === passphrase)
    throw Error('请使用与网盘应用密码不同的同步口令。')
  if (!profile.user || !password.trim()) throw Error('请输入网盘账号和应用密码。')
  if (
    dav &&
    (profile.secure !== dav.secure ||
      profile.space !== dav.space ||
      profile.url !== dav.url ||
      profile.user !== dav.user)
  )
    throw Error('请先断开当前设备，再加入新的同步空间。')
  davRun = exchange(profile, { password, create, passphrase }).finally(() => {
    davRun = undefined
  })
  return davRun
}
export async function managePeers(action: PeerEdit) {
  while (davRun) await davRun
  if (!dav) throw Error('请先连接网盘。')
  davRun = exchange(dav, undefined, action).finally(() => {
    davRun = undefined
  })
  return davRun
}
export async function disconnectDav() {
  if (davRun) await davRun
  if (!dav) return
  stopContent(true)
  window.dispatchEvent(new Event('latice-stop-backup'))
  for (const key of ['latice-auto-notes', 'latice-auto-notes-checked', 'latice-auto-notes-message'])
    localStorage.removeItem(key)
  await forgetDav(dav)
  clearHistory()
  clearDavTimer()
  dav = null
  localStorage.removeItem(davKey)
  localStorage.removeItem('latice-last-sync')
  lastSync = 0
  status = 'off'
  davMessage = ''
  setEntries(
    Object.fromEntries(
      Object.entries(entries).map(([id, item]) => [
        id,
        { progress: item.progress, updatedAt: 0, dirty: true },
      ]),
    ),
  )
}
let running = ''
export async function syncNow() {
  if (android) {
    if (!dav) return
    if (davRun) {
      // A final scroll may have been published after an in-flight upload took its snapshot.
      await davRun
      if (!dav || status === 'offline' || !Object.values(entries).some((e) => e.dirty)) return
    }
    davRun ??= exchange(dav).finally(() => {
      davRun = undefined
    })
    return davRun
  }
  if (!token || running === token) return
  const auth = token
  running = auth
  const headers = {
    Authorization: 'Bearer ' + auth,
    'Content-Type': 'application/json',
  }
  try {
    const response = await fetch('/api/sync', {
      headers,
      signal: AbortSignal.timeout(9000),
    })
    if (!response.ok) throw Error('无法同步')
    const remote: Records = (await response.json()).entries
    if (token !== auth) return
    const next = { ...entries }
    let changed = false
    for (const [id, item] of Object.entries(remote)) {
      const local = entries[id]
      // Compare server revisions, never device clocks. A stale offline copy cannot undo a newer position.
      if (!local || item.updatedAt > local.updatedAt) {
        next[id] = item
        changed = true
      }
    }
    if (changed) setEntries(next)
    for (const [bookId, entry] of Object.entries(entries)) {
      if (!entry.dirty || token !== auth) continue
      const result = await fetch('/api/sync', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          bookId,
          progress: entry.progress,
          baseUpdatedAt: entry.updatedAt,
        }),
        signal: AbortSignal.timeout(9000),
        keepalive: true,
      })
      if (!result.ok && result.status !== 409) throw Error('进度保存失败')
      const saved: Entry = await result.json()
      if (token !== auth) return
      // Preserve additional scroll events received while the upload was in flight.
      const current = entries[bookId]
      setEntries({
        ...entries,
        [bookId]: !saved.progress
          ? { ...current, updatedAt: 0, dirty: true }
          : current === entry || result.status === 409
            ? saved
            : { ...current, updatedAt: saved.updatedAt },
      })
    }
    if (token === auth) {
      status = 'online'
      lastSync = Date.now()
    }
  } catch {
    if (token === auth) status = 'offline'
  } finally {
    if (running === auth) running = ''
    update()
  }
}
function changeSpace(value: string) {
  if (value === token) return
  token = value
  if (value) localStorage.setItem(key, value)
  else localStorage.removeItem(key)
  status = token ? 'working' : 'off'
  lastSync = 0
  setEntries(
    Object.fromEntries(
      Object.entries(entries).map(([id, item]) => [id, { ...item, updatedAt: 0, dirty: true }]),
    ),
  )
  void syncNow()
}
export const activateSync = () => changeSpace(bytesToHex(crypto.getRandomValues(new Uint8Array(32))))
export const disconnect = () => changeSpace('')
if (android) {
  protectNotes()
  if (dav) {
    collectDelivery()
    void syncNow()
  }
  // Do not load the library transfer engine or touch local files without consent.
  queueContent(dav, 3500)
  window.addEventListener('latice-library-saved', () => queueContent(dav, 6500, true))
  window.addEventListener('online', () => queueContent(dav, 1500))
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushContent(dav)
    else if (dav) {
      collectDelivery()
      queueContent(dav, 2200)
    }
  })
  window.setInterval(() => {
    if (!document.hidden) queueContent(dav)
  }, 150000)
  // Daily snapshots have their own, independent opt-in.
  const checkNotes = () => {
    if (!dav || document.hidden || !localStorage.getItem('latice-auto-notes')) return
    const profile = dav
    void import('./transfer/cloud').then((c) => c.dailyBackup(profile))
  }
  window.setTimeout(checkNotes, 90000)
  window.setInterval(checkNotes, 30 * 60 * 1000)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) window.setTimeout(checkNotes, 90000)
  })
  window.addEventListener('online', syncNow)
  window.addEventListener('pagehide', () => {
    if (dav && Object.values(entries).some((e) => e.dirty)) void syncNow()
  })
  document.addEventListener('visibilitychange', () => {
    if (dav && (!document.hidden || Object.values(entries).some((e) => e.dirty))) void syncNow()
  })
  window.setInterval(() => {
    if (dav && !document.hidden && Date.now() - lastSync > 30000) void syncNow()
  }, 40000)
}
if (!nativeReader) {
  if (joined) changeSpace(incoming)
  if (token) void syncNow()
  window.setInterval(() => {
    if (!document.hidden) void syncNow()
  }, 8000)
  window.addEventListener('online', syncNow)
  document.addEventListener('visibilitychange', () => {
    void syncNow()
  })
}
