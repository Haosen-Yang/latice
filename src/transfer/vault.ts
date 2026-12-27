import { backupRequest, newSpace, type Space } from '../webdav'
import { bytesToHex } from '@noble/hashes/utils.js'

export const chunkSize = 512 * 1024
const limit = 96 * 1024 * 1024
const capacity = 32
const format = 'latice-backup/1'
export type Asset = { size: number; parts: string[] }
export type Scope = 'notes' | 'books' | 'prefs'
export type Version = { id: string; at: number; assets: Partial<Record<Scope, Asset>>; bookCount?: number }
export type Progress = (message: string) => void
const invalid = '备份文件缺失或校验失败，本机未更改。'
const scopes: Scope[] = ['notes', 'books', 'prefs']
const hex = /^[0-9a-f]{64}$/
function validVersion(version: Version) {
  if (
    !version ||
    !/^[0-9a-f]{32}$/.test(version.id) ||
    !Number.isSafeInteger(version.at) ||
    version.at < 1 ||
    version.at > 8640000000000000 ||
    !version.assets ||
    (version.bookCount !== undefined &&
      (!Number.isSafeInteger(version.bookCount) || version.bookCount < 1 || !version.assets.books))
  )
    return false
  const keys = Object.keys(version.assets) as Scope[]
  let total = 0
  return (
    keys.length > 0 &&
    keys.every((key) => {
      const item = version.assets[key]
      if (
        !scopes.includes(key) ||
        !item ||
        !Number.isSafeInteger(item.size) ||
        item.size < 1 ||
        (total += item.size) > limit
      )
        return false
      return (
        Array.isArray(item.parts) &&
        item.parts.length === Math.ceil(item.size / chunkSize) &&
        item.parts.every((part) => typeof part === 'string' && hex.test(part))
      )
    })
  )
}
// Daily notes must not age the only remaining original-book or settings
// backups out of the index. Keep the most recent representative of each
// scope first, then fill the remaining slots in chronological order.
export function retainedVersions(versions: Version[]) {
  if (versions.length <= capacity) return versions
  const keep = new Set<Version>()
  for (const key of scopes) {
    let left = key === 'books' ? 4 : 2
    for (const item of versions)
      if (item.assets[key]) {
        keep.add(item)
        if (--left === 0) break
      }
  }
  for (const item of versions) {
    if (keep.size === capacity) break
    keep.add(item)
  }
  return versions.filter((item) => keep.has(item))
}
export async function historyOf(profile: Space) {
  const current = await backupRequest(profile, 'index')
  if (!current) return { etag: '*', versions: [] as Version[] }
  const index = JSON.parse(current.body || 'null')
  if (
    index?.version !== format ||
    index.space !== profile.space ||
    !Array.isArray(index.versions) ||
    index.versions.length > capacity ||
    !index.versions.every(validVersion) ||
    new Set(index.versions.map((v: Version) => v.id)).size !== index.versions.length
  )
    throw Error(invalid)
  return { etag: current.etag, versions: index.versions as Version[] }
}
export async function digest(part: Blob) {
  return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', await part.arrayBuffer())))
}
export async function partBody(blob: Blob) {
  const reader = new FileReader()
  const data = await new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
  return JSON.stringify({ data })
}
async function readPart(profile: Space, key: string) {
  const result = await backupRequest(profile, key)
  if (!result) return
  let data: unknown
  try {
    data = JSON.parse(result.body || 'null')?.data
  } catch {
    throw Error(invalid)
  }
  if (typeof data !== 'string' || data.length > Math.ceil(chunkSize / 3) * 4) throw Error(invalid)
  let raw: string
  try {
    raw = atob(data)
  } catch {
    throw Error(invalid)
  }
  const b = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i)
  const part = new Blob([b])
  if ((await digest(part)) !== key) throw Error(invalid)
  return part
}
export async function getPart(profile: Space, key: string) {
  const part = await readPart(profile, key)
  if (!part) throw Error(invalid)
  return part
}
// Write content first. A cancelled or interrupted backup never replaces an existing index.
// Shared chunks are immutable and a retry can resume a previously interrupted transfer.
export async function publish(
  profile: Space,
  files: Partial<Record<Scope, Blob>>,
  report: Progress,
  signal: AbortSignal,
  options: { verify?: boolean; bookCount?: number } = {},
) {
  const size = Object.values(files).reduce((n, b) => n + b.size, 0)
  if (!size) throw Error('所选内容为空，未创建备份。')
  if (size > limit) throw Error('本次备份超过 96 MiB，请减少备份范围或分批导出本地书库包。')
  const assets: Version['assets'] = {}
  const store = new Map<string, Blob>()
  for (const key of scopes) {
    const blob = files[key]
    if (!blob) continue
    const parts: string[] = []
    for (let offset = 0; offset < blob.size; offset += chunkSize) {
      signal.throwIfAborted()
      const part = blob.slice(offset, offset + chunkSize)
      const hash = await digest(part)
      parts.push(hash)
      store.set(hash, part)
    }
    assets[key] = { size: blob.size, parts }
  }
  signal.throwIfAborted()
  const first = await historyOf(profile)
  if (!first.etag) throw Error('网盘未提供版本号，已暂停备份。')
  const known = new Set(first.versions.flatMap((v) => Object.values(v.assets).flatMap((a) => a.parts)))
  let done = 0,
    repaired = 0
  for (const [key, part] of store) {
    signal.throwIfAborted()
    const existing = known.has(key)
    report((existing && options.verify ? '正在校验 ' : '正在备份 ') + ++done + ' / ' + store.size)
    if (existing && (!options.verify || (await readPart(profile, key)))) continue
    // Re-create an absent block only from the matching, locally hashed bytes.
    // Never overwrite a corrupt or concurrently repaired block.
    const body = await partBody(part)
    signal.throwIfAborted()
    const put = await backupRequest(profile, key, { etag: '*', body })
    if (!put || options.verify) await getPart(profile, key)
    if (existing && put) repaired++
  }
  const item: Version = { id: newSpace(), at: Date.now(), assets, bookCount: options.bookCount }
  for (let n = 0; n < 3; n++) {
    signal.throwIfAborted()
    const { versions, etag } = n === 0 ? first : await historyOf(profile)
    if (!etag) throw Error('网盘未提供版本号，已暂停备份。')
    if (JSON.stringify(versions[0]?.assets) === JSON.stringify(assets)) return { changed: false, repaired }
    const body = JSON.stringify({
      version: format,
      space: profile.space,
      versions: retainedVersions([item, ...versions]),
    })
    signal.throwIfAborted()
    if (await backupRequest(profile, 'index', { etag, body })) return { changed: true, repaired }
  }
  throw Error('其他设备正在备份，请稍后重试。')
}
export async function retrieve(
  profile: Space,
  version: Version,
  key: Scope,
  report: Progress,
  signal: AbortSignal,
) {
  if (!validVersion(version)) throw Error(invalid)
  const asset = version.assets[key]!
  const blobs: Blob[] = []
  for (const hash of asset.parts) {
    signal.throwIfAborted()
    report('正在校验 ' + (blobs.length + 1) + ' / ' + asset.parts.length)
    const part = await getPart(profile, hash)
    if (part.size !== Math.min(chunkSize, asset.size - blobs.length * chunkSize)) throw Error(invalid)
    blobs.push(part)
  }
  return new File(blobs, key + '.json', { type: 'application/json' })
}
