// Device labels are optional progress metadata. Never derive one from the
// platform, account, books or network. The shared password controls access.
export type Peer = { id: string; label: string; at: number }
export type PeerEdit = { register: string } | { remove: string }
const localKey = 'latice-peer-id'
let peers: Peer[] = []
export const knownPeers = () => peers
export const localPeer = () => localStorage.getItem(localKey) || ''
export function clearPeers() {
  peers = []
  localStorage.removeItem(localKey)
}
export function confirmPeers(rows: Peer[]) {
  peers = rows
}
export function labelOf(value: unknown) {
  if (typeof value !== 'string') return ''
  const name = value.trim()
  if (name.length > 24 || /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(name)) return ''
  return name
}
export function readPeers(rows: unknown): Peer[] {
  if (!Array.isArray(rows)) return []
  const seen = new Set<string>(),
    result: Peer[] = []
  for (const row of rows) {
    const label = labelOf(row?.label)
    if (
      !label ||
      typeof row.id !== 'string' ||
      !/^[a-f0-9]{32}$/.test(row.id) ||
      seen.has(row.id) ||
      !Number.isSafeInteger(row.at) ||
      row.at <= 0 ||
      row.at >= 8640000000000000
    )
      continue
    result.push({ id: row.id, label, at: row.at })
    seen.add(row.id)
    if (seen.size === 24) break
  }
  return result
}
export function editPeers(rows: Peer[], mine: string, action?: PeerEdit, now = Date.now()) {
  if (action && 'remove' in action) return rows.filter((row) => row.id !== action.remove)
  const found = rows.find((row) => row.id === mine)
  if (!action && !found) return rows
  if (!found && rows.length >= 24) throw Error('已登记 24 台设备，请先移除一台不用的设备。')
  const label = action ? labelOf(action.register) : found!.label
  if (!label) throw Error('请输入 1 到 24 个字的设备名称。')
  if (action && rows.some((row) => row.label === label && row.id !== mine))
    throw Error('已有同名设备，请换个名称。')
  return [{ id: mine, label, at: now }, ...rows.filter((row) => row.id !== mine)]
}
export function registration(action: PeerEdit | undefined, generate: () => string) {
  let id = localPeer()
  if (!id && action && 'register' in action) {
    id = generate()
    localStorage.setItem(localKey, id)
  }
  return id
}
