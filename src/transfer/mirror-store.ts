import { bytesToHex } from '@noble/hashes/utils.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { backupRequest, type Space } from '../webdav'
import { chunkSize, digest, getPart, partBody, type Asset, type Progress } from './vault'

// The mutable file points at a sequence of immutable catalogs. Every catalog,
// note, image and book is complete before its reference can become visible.
const format = 'latice-library-sync/1'
const keep = 32
export const fileLimit = 512 * 1024 * 1024
const noteLimit = 96 * 1024 * 1024
const indexLimit = 8 * 1024 * 1024
const hex = /^[a-f0-9]{64}$/
const target = '(?:[0-9a-f]{64}|classic-[0-9]+)'
const noteId = new RegExp('^(?:notebook|' + target + ')#[1-9][0-9]{0,15}$')
const preferenceId = new RegExp('^(?:global|' + target + ')$')
const record = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o)
export type Catalog = {
  books: Record<string, { info: Asset; source: Asset }>
  notes: Record<string, Asset>
  prefs: Record<string, Asset>
  organizer?: Asset
}
export const emptyCatalog = (): Catalog => ({
  books: {},
  notes: {},
  prefs: {},
})
export type SavePoint = {
  at: number
  catalog: Asset
  counts: [number, number, number]
  organizer?: boolean
}
const broken = '同步文件不完整或校验失败。本机数据已保留。'
function asset(v: unknown, limit: number): Asset {
  if (
    !record(v) ||
    typeof v.size !== 'number' ||
    !Number.isSafeInteger(v.size) ||
    v.size < 1 ||
    v.size > limit ||
    !Array.isArray(v.parts) ||
    v.parts.length !== Math.ceil(v.size / chunkSize) ||
    !v.parts.every((h) => typeof h === 'string' && hex.test(h))
  )
    throw Error(broken)
  return { size: v.size, parts: v.parts }
}

export function catalogFields(value: unknown) {
  if (!record(value) || !record(value.books) || !record(value.notes) || !record(value.prefs))
    throw Error(broken)
  const result = emptyCatalog()
  if (value.organizer !== undefined) result.organizer = asset(value.organizer, 1024 * 1024)
  for (const [id, row] of Object.entries(value.books)) {
    if (!hex.test(id) || !record(row)) throw Error(broken)
    result.books[id] = {
      info: asset(row.info, indexLimit),
      source: asset(row.source, fileLimit),
    }
  }
  for (const [id, row] of Object.entries(value.notes)) {
    if (!noteId.test(id)) throw Error(broken)
    result.notes[id] = asset(row, noteLimit)
  }
  for (const [id, row] of Object.entries(value.prefs)) {
    if (!preferenceId.test(id)) throw Error(broken)
    result.prefs[id] = asset(row, chunkSize)
  }
  return result
}

export function sameAsset(a?: Asset, b?: Asset) {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.size === b.size &&
      a.parts.length === b.parts.length &&
      a.parts.every((h, i) => h === b.parts[i]))
  )
}
export async function points(profile: Space): Promise<{ etag: string; versions: SavePoint[] }> {
  const head = await backupRequest(profile, 'library')
  if (!head) return { etag: '*', versions: [] }
  const doc = JSON.parse(head.body || 'null')
  if (
    doc?.version !== format ||
    doc.space !== profile.space ||
    !Array.isArray(doc.versions) ||
    !doc.versions.length ||
    doc.versions.length > keep
  )
    throw Error(broken)
  const versions: SavePoint[] = doc.versions.map((v: SavePoint) => {
    if (
      !v ||
      !Number.isSafeInteger(v.at) ||
      v.at < 1 ||
      v.at > 8640000000000000 ||
      !Array.isArray(v.counts) ||
      v.counts.length !== 3 ||
      !v.counts.every((x) => Number.isSafeInteger(x) && x >= 0)
    )
      throw Error(broken)
    return {
      at: v.at,
      counts: v.counts,
      catalog: asset(v.catalog, indexLimit),
      organizer: v.organizer === true || undefined,
    }
  })
  if (!head.etag) throw Error('网盘未提供文件版本号，已暂停自动同步。')
  return { etag: head.etag, versions }
}

export class Parts {
  private known = new Set<string>()
  constructor(
    private profile: Space,
    private signal: AbortSignal,
    private report: Progress,
  ) {}
  remember(c: Catalog) {
    if (c.organizer) for (const key of c.organizer.parts) this.known.add(key)
    for (const { source, info } of Object.values(c.books))
      for (const key of [...source.parts, ...info.parts]) this.known.add(key)
    for (const ref of [...Object.values(c.notes), ...Object.values(c.prefs)])
      for (const key of ref.parts) this.known.add(key)
  }
  async identify(blob: Blob): Promise<Asset> {
    if (!blob.size || blob.size > fileLimit) throw Error('单本书须非空且不超过 512 MiB。')
    const parts: string[] = []
    for (let i = 0; i < blob.size; i += chunkSize) {
      this.signal.throwIfAborted()
      parts.push(await digest(blob.slice(i, i + chunkSize)))
    }
    return { size: blob.size, parts }
  }
  async put(blob: Blob, ref: Asset, caption = '正在上传') {
    for (const [i, id] of ref.parts.entries()) {
      this.signal.throwIfAborted()
      if (this.known.has(id)) continue
      if (ref.parts.length > 1) this.report(caption + ' ' + (i + 1) + ' / ' + ref.parts.length)
      const body = await partBody(blob.slice(i * chunkSize, (i + 1) * chunkSize))
      this.signal.throwIfAborted()
      if (!(await backupRequest(this.profile, id, { etag: '*', body }))) await getPart(this.profile, id)
      this.known.add(id)
    }
    return ref
  }
  async fromJson(value: unknown) {
    const blob = new Blob([JSON.stringify(value)])
    if (blob.size > noteLimit) throw Error('单条笔记超过 96 MiB，请减少图片后再试。')
    const ref = await this.identify(blob)
    return { blob, ref }
  }
  async read(ref: Asset, book?: string, reuse?: { ref: Asset; blob: Blob }): Promise<Blob> {
    const items: Blob[] = []
    const hash = book ? sha256.create() : undefined
    for (const [i, id] of ref.parts.entries()) {
      this.signal.throwIfAborted()
      if (ref.parts.length > 1) this.report('正在下载 ' + (i + 1) + ' / ' + ref.parts.length)
      // The caller just hashed the local version. Reuse matching ranges
      // when a remote edit changed only the tail of a large drawing.
      const part =
        reuse?.ref.parts[i] === id
          ? reuse.blob.slice(i * chunkSize, (i + 1) * chunkSize)
          : await getPart(this.profile, id)
      if (part.size !== Math.min(chunkSize, ref.size - chunkSize * i)) throw Error(broken)
      if (hash) hash.update(new Uint8Array(await part.arrayBuffer()))
      items.push(part)
    }
    if (hash && bytesToHex(hash.digest()) !== book) throw Error('图书内容与编号不一致，已取消导入。')
    return new Blob(items)
  }
  async json(ref: Asset, reuse?: { ref: Asset; blob: Blob }) {
    return JSON.parse(await (await this.read(ref, undefined, reuse)).text())
  }
  async publish(next: Catalog, before: Awaited<ReturnType<typeof points>>) {
    const { blob, ref } = await this.fromJson(next)
    if (sameAsset(ref, before.versions[0]?.catalog)) return false
    if (blob.size > indexLimit) throw Error('当前同步空间的目录已满，原有内容仍保留。')
    catalogFields(next)
    await this.put(blob, ref)
    const current: SavePoint = {
      at: Date.now(),
      catalog: ref,
      organizer: next.organizer ? true : undefined,
      counts: [
        Object.keys(next.books).length,
        Object.keys(next.notes).length,
        Object.keys(next.prefs).length,
      ],
    }
    const versions = [current, ...before.versions.slice(0, keep - 1)]
    const body = JSON.stringify({
      version: format,
      space: this.profile.space,
      versions,
    })
    this.signal.throwIfAborted()
    if (
      !(await backupRequest(this.profile, 'library', {
        etag: before.etag,
        body,
      }))
    )
      throw new CatalogChanged()
    return current
  }
}
export class CatalogChanged extends Error {
  constructor() {
    super('其他设备刚刚更新了书库，正在重新合并。')
  }
}
