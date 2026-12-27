import type { Position } from '../library'
import type { ProgressMap } from '../webdav'

// Local recovery only. Never store server credentials or book text here.
export type SavedPosition = { progress: Position; updatedAt: number; source?: 'local' | 'remote' | 'restore' }
export type Previous = Record<string, SavedPosition & { earlier?: SavedPosition[] }>
export function samePosition(a: Position, b: Position) {
  return (
    a.chapter === b.chapter &&
    a.ratio === b.ratio &&
    a.percent === b.percent &&
    a.textOffset === b.textOffset &&
    a.edition === b.edition
  )
}
export function versionsOf(value: Previous[string]): SavedPosition[] {
  const { earlier, ...first } = value
  return [first, ...(earlier || [])]
}
function remember(previous: Previous, id: string, pos: Position, source: SavedPosition['source']) {
  const { chapter, ratio, percent, textOffset, edition } = pos
  const earlier = previous[id]
    ? versionsOf(previous[id])
        .filter((row) => !samePosition(row.progress, pos))
        .slice(0, 4)
    : []
  previous[id] = {
    progress: { chapter, ratio, percent, textOffset, edition },
    updatedAt: Date.now(),
    source,
    earlier,
  }
}
function recent(rows: Previous): Previous {
  return Object.fromEntries(
    Object.entries(rows)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, 40),
  )
}
export function resolvePosition(previous: Previous, id: string, chosen: SavedPosition, displaced?: Position) {
  if (!previous[id]) return previous
  const next = { ...previous }
  const [first, ...earlier] = versionsOf(previous[id]).filter(
    (row) => !samePosition(row.progress, chosen.progress),
  )
  if (first) next[id] = { ...first, earlier }
  else delete next[id]
  if (displaced && !samePosition(displaced, chosen.progress)) remember(next, id, displaced, 'restore')
  return recent(next)
}
// A page turn can race the GET/PUT cycle. The newer local page stays active,
// but the displaced remote page must also remain recoverable on this device.
export function positionChanges(
  previous: Previous,
  before: ProgressMap,
  after: ProgressMap,
  joining: boolean,
  current: ProgressMap = before,
) {
  let pulled = 0,
    pushed = 0,
    kept = 0
  const next = { ...previous }
  for (const [id, row] of Object.entries(after)) {
    const old = before[id],
      live = current[id]
    if (!old || !samePosition(row.progress, old.progress)) {
      if (live && live !== old) {
        if (!samePosition(live.progress, row.progress)) {
          remember(next, id, row.progress, 'remote')
          kept++
        }
      } else {
        pulled++
        if (old && (joining || old.dirty)) {
          remember(next, id, old.progress, 'local')
          kept++
        }
      }
    } else if (old.dirty || row.updatedAt > old.updatedAt) pushed++
  }
  return { previous: kept ? recent(next) : previous, pulled, pushed, kept }
}
