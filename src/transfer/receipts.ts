import type { ProgressMap } from '../webdav'
import { samePosition } from './position-history'

// If an Android job succeeds while the WebView is asleep, the next edit may
// still refer to its parent revision. Match both the exact outgoing position
// and revision before rebasing anything. A different device's page wins as usual.
type Receipt = { space: string; items: ProgressMap; earlier?: ProgressMap[] }
const key = 'latice-progress-queued'
export function queuedPositions(space: string, local: ProgressMap, remote: ProgressMap): Receipt {
  const items: ProgressMap = {}
  for (const [id, row] of Object.entries(local)) {
    const uploaded = remote[id]
    if (row.dirty && uploaded && samePosition(row.progress, uploaded.progress)) items[id] = uploaded
  }
  return { space, items }
}
export function rebaseQueued(
  space: string,
  receipt: Receipt | undefined,
  base: ProgressMap,
  remote: ProgressMap,
) {
  if (!receipt || receipt.space !== space || !receipt.items) return base
  let next = base
  for (const positions of [receipt.items, ...(receipt.earlier ?? [])])
    for (const [id, row] of Object.entries(positions)) {
      const local = base[id],
        cloud = remote[id]
      if (
        !local?.dirty ||
        !cloud ||
        !row?.progress ||
        local.updatedAt >= cloud.updatedAt ||
        cloud.updatedAt !== row.updatedAt ||
        !samePosition(cloud.progress, row.progress)
      )
        continue
      if (next === base) next = { ...base }
      next[id] = samePosition(local.progress, cloud.progress)
        ? cloud
        : { ...local, updatedAt: cloud.updatedAt }
    }
  return next
}
export function rememberQueue(receipt?: Receipt) {
  try {
    // The system may already be delivering a prior stage when one more
    // page is turned. Keep only recent compact receipts for this same space.
    const prior = receipt && readQueue()
    if (prior && receipt && prior.space === receipt.space && prior.items) {
      const earlier = [prior.items, ...(prior.earlier ?? [])].slice(0, 12)
      receipt = { ...receipt, earlier }
      while (earlier.length && JSON.stringify(receipt).length > 32768) earlier.pop()
    }
    const encoded = receipt ? JSON.stringify(receipt) : ''
    if (encoded && encoded.length <= 32768) localStorage.setItem(key, encoded)
    else localStorage.removeItem(key)
  } catch {
    // The normal conflict history remains available when the device is full.
  }
}
export function readQueue(): Receipt | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null')
    if (!value?.items || typeof value.items !== 'object' || typeof value.space !== 'string') return undefined
    if (
      value.earlier !== undefined &&
      (!Array.isArray(value.earlier) ||
        value.earlier.length > 12 ||
        value.earlier.some((item: unknown) => !item || typeof item !== 'object'))
    )
      return undefined
    return value
  } catch {
    return undefined
  }
}
