// Local-only protection. Do not touch credentials, OCR images from source
// files or the network. The worker reads only saved marks and positions.
const enabledKey = 'latice-protect-notes'
const pendingKey = 'latice-snapshot-pending'
const lastKey = 'latice-snapshot-last'
const alertKey = 'latice-snapshot-failure'
export const snapshotEnabled = () => localStorage.getItem(enabledKey) !== 'off'
export const snapshotError = () => localStorage.getItem(alertKey) || ''
let active: Promise<string> | undefined
let timer: number | undefined
let idle = 0
let revision = 0
let progressRevision = 0
function cancel() {
  clearTimeout(timer)
  if (idle) cancelIdleCallback(idle)
  idle = 0
}
function schedule(delay: number) {
  cancel()
  if (!snapshotEnabled()) return
  const next = () => {
    if (document.hidden || !snapshotEnabled()) return
    void saveSnapshot(false).catch(() => {})
  }
  timer = window.setTimeout(() => {
    if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(next, { timeout: 6000 })
    else next()
  }, delay)
}
function remember(key: string, value: string) {
  try {
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
  } catch {
    /* Foreground edits still take priority when storage is full. */
  }
}
function dirty() {
  if (!snapshotEnabled()) return
  revision++
  remember(pendingKey, '1')
  if (!active) schedule(2500)
}
// Coalesce page turns. If the app exits first, the pending marker covers
// the next cold launch. Never debounce a note save behind a long reading timer.
export function protectProgress() {
  if (!snapshotEnabled()) return
  const scheduled = localStorage.getItem(pendingKey)
  if (!scheduled) remember(pendingKey, '1')
  if (active) progressRevision++
  else if (!scheduled) schedule(300000)
}
export function protectNotes() {
  if (snapshotEnabled() && (!localStorage.getItem(lastKey) || localStorage.getItem(pendingKey)))
    schedule(9500)
  window.addEventListener('latice-library-saved', dirty)
  window.addEventListener('latice-cloud-applied', dirty)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    if (localStorage.getItem(pendingKey)) schedule(3000)
  })
}
export function enableSnapshots(enable: boolean) {
  localStorage.setItem(enabledKey, enable ? 'on' : 'off')
  if (enable) dirty()
  else {
    cancel()
    remember(pendingKey, '')
  }
}
export function saveSnapshot(manual: boolean): Promise<string> {
  if (active) return manual ? active.then(() => saveSnapshot(true)) : active
  cancel()
  const before = revision
  const atProgress = progressRevision
  const start = async () => {
    const { localOrganizer } = await import('./organizer')
    const organizer = localOrganizer()
    const progress = JSON.parse(localStorage.getItem('moyu-positions') ?? '{}')
    const worker = new Worker(new URL('./recover.worker.ts', import.meta.url), { type: 'module' })
    try {
      return await new Promise<string>((resolve, reject) => {
        worker.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve(data.result))
        worker.onerror = () => reject(Error('后台快照服务暂不可用，请重新打开应用。'))
        worker.postMessage({ manual, organizer, progress })
      })
    } finally {
      worker.terminate()
    }
  }
  active = start()
    .then(
      (result) => {
        remember(lastKey, String(Date.now()))
        remember(alertKey, '')
        if (before === revision && atProgress === progressRevision) remember(pendingKey, '')
        return result
      },
      (e) => {
        const msg =
          e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
            ? e.message
            : '未能保存快照，请检查本机空间。'
        remember(alertKey, msg)
        throw Error(msg)
      },
    )
    .finally(() => {
      active = undefined
      if (before !== revision) schedule(2500)
      else if (atProgress !== progressRevision) schedule(300000)
      window.dispatchEvent(new Event('latice-snapshot-change'))
    })
  window.dispatchEvent(new Event('latice-snapshot-change'))
  return active
}
export function snapshotRunning() {
  return !!active
}
