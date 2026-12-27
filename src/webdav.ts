import {
  clearPeers,
  confirmPeers,
  editPeers,
  localPeer,
  readPeers,
  registration,
  type Peer,
  type PeerEdit,
} from './transfer/peers'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { Position } from './library'
import { queuedPositions, readQueue, rebaseQueued, rememberQueue } from './transfer/receipts'
import {
  deriveKeys,
  privateName,
  rememberKeys,
  seal,
  storedKeys,
  unseal,
  type DavKeys,
} from './transfer/dav-keys'

export type Space = { url: string; user: string; space: string; secure?: true }
export type DavLogin = {
  password: string
  create: boolean
  passphrase?: string
}
export type RecordEntry = {
  progress: Position
  updatedAt: number
  dirty?: boolean
}
export type ProgressMap = Record<string, RecordEntry>
type Response = {
  id: string
  status: number
  etag?: string
  body?: string
  error?: string
}
type Request = Space & {
  action: 'get' | 'put' | 'forget'
  password?: string
  body?: string
  etag?: string
  backup?: string
}
type Link = Pick<Space, 'url' | 'space' | 'secure'>
const prefix = 'latice://sync#v1.'
const protectedPrefix = 'latice://sync#v2.'
const pending = new Map<string, (response: Response) => void>()
export const nutstore = 'https://dav.jianguoyun.com/dav/'
export const defaultDav = nutstore + encodeURIComponent('我的坚果云') + '/'
export const newSpace = () => bytesToHex(crypto.getRandomValues(new Uint8Array(16)))
const format = 'latice-progress/1'

declare global {
  interface Window {
    LaticeDav?: {
      request: (s: string) => void
      stageProgress?: (s: string) => void
      lastDelivery?: () => string
      progressState?: () => string
    }
    laticeDavReply?: (response: Response) => void
  }
}
export function directory(value: string) {
  let target: URL
  try {
    target = new URL(value.trim())
  } catch {
    throw Error('请填写完整的 HTTPS 网盘目录。')
  }
  if (
    target.protocol !== 'https:' ||
    target.username ||
    target.password ||
    target.search ||
    target.hash ||
    target.href.length > 1000
  )
    throw Error('请填写 HTTPS 网盘目录，不要包含账号、密码或查询参数。')
  return target.href.replace(/\/*$/, '/')
}
export function pairingURL({ url, space, secure }: Link) {
  const base = directory(url)
  return (
    (secure ? protectedPrefix : prefix) +
    space +
    '.' +
    (base === defaultDav ? 'jianguoyun' : encodeURIComponent(base))
  )
}
export function readPairing(value: string): Link {
  const text = value.trim()
  const secure = text.startsWith(protectedPrefix)
  if ((!secure && !text.startsWith(prefix)) || text.length > 4096)
    throw Error('请粘贴完整的 latice 配对链接。')
  const parts = text.slice(prefix.length)
  const space = parts.slice(0, 32)
  if (!/^[a-f0-9]{32}$/.test(space) || parts[32] !== '.') throw Error('配对链接不完整。')
  const folder = parts.slice(33)
  const url = folder === 'jianguoyun' ? defaultDav : directory(decodeURIComponent(folder))
  return { space, url, ...(secure ? { secure: true as const } : {}) }
}
function call(data: Request) {
  const host = window.LaticeDav
  if (!host) throw Error('未找到网盘服务，请使用最新的安卓安装包。')
  window.laticeDavReply ??= (result) => pending.get(result.id)?.(result)
  return new Promise<Response>((resolve, reject) => {
    const id = newSpace()
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(Error('连接超时，请检查网络后重试。'))
    }, 40000)
    pending.set(id, (result) => {
      clearTimeout(timer)
      pending.delete(id)
      resolve(result)
    })
    try {
      host.request(JSON.stringify({ ...data, id }))
    } catch (e) {
      clearTimeout(timer)
      pending.delete(id)
      reject(e)
    }
  })
}
function check(result: Response) {
  if (result.status >= 200 && result.status < 300) return
  const hint: Record<number, string> = {
    401: '无法登录，请检查账号和应用密码。',
    403: '网盘拒绝访问，请确认目录已存在、有写入权限且空间充足。',
    404: '没有找到进度文件，请核对网盘账号和配对链接。',
    409: '请先在网盘创建该目录，或选择已有目录。',
    412: '进度已更新，请重试。',
    429: '访问过于频繁，请稍后同步。',
    507: '网盘空间已满。',
    423: '文件正在被占用，请稍后重试。',
    503: '网盘暂时不可用（503），请稍后重试。',
  }
  throw Error(result.error || hint[result.status] || '网盘连接失败（' + result.status + '）')
}
function decode(body: string, space: string) {
  let parsed
  try {
    parsed = JSON.parse(body)
  } catch {
    throw Error('网盘没有返回有效的进度文件。')
  }
  if (
    parsed?.version !== format ||
    parsed.space !== space ||
    !parsed.entries ||
    typeof parsed.entries !== 'object' ||
    Array.isArray(parsed.entries)
  )
    throw Error('网盘文件与配对链接不匹配。')
  const map: ProgressMap = {}
  for (const [id, entry] of Object.entries(parsed.entries as ProgressMap)) {
    const p = entry?.progress
    if (
      !/^(classic-\d+|[a-f0-9]{64})$/.test(id) ||
      !p ||
      !Number.isSafeInteger(p.chapter) ||
      p.chapter < 0 ||
      ![p.ratio, p.percent].every((n) => Number.isFinite(n) && n >= 0 && n <= 1) ||
      !Number.isSafeInteger(entry.updatedAt) ||
      entry.updatedAt <= 0 ||
      entry.updatedAt >= 8640000000000000
    )
      throw Error('进度数据有误，已保留本机记录。')
    map[id] = {
      progress: portablePosition(p),
      updatedAt: entry.updatedAt,
    }
  }
  return { remote: map, devices: readPeers(parsed.devices) }
}

// Older clients use the percentage alone. Never add the source text or
// unrecognised fields from the file to an outgoing progress update.
function portablePosition(p: Position): Position {
  const { chapter, ratio, percent, textOffset } = p
  const safe: Position = { chapter, ratio, percent }
  if (Number.isSafeInteger(textOffset) && textOffset! >= 0) safe.textOffset = textOffset
  if (p.edition === 2) safe.edition = 2
  return safe
}

// Use server versions for conflict resolution. Never include titles, source files or notes.
export function mergeProgress(local: ProgressMap, remote: ProgressMap, joining = false) {
  const combined = { ...remote }
  let push = false
  for (const [id, row] of Object.entries(local)) {
    const cloud = remote[id]
    if (cloud && (joining || cloud.updatedAt > row.updatedAt)) continue
    if (!cloud || row.dirty || row.updatedAt > cloud.updatedAt) {
      combined[id] = {
        progress: portablePosition(row.progress),
        updatedAt: Math.max(Date.now(), row.updatedAt + 1),
      }
      push = true
    } else
      combined[id] = {
        progress: portablePosition(row.progress),
        updatedAt: row.updatedAt,
      }
  }
  return { combined, push }
}
// A stopped WebView cannot safely merge new data. Only queue a conditional
// PUT for the last verified version. The native worker has no content keys.
type Revision = {
  profile: Space
  etag?: string
  entries: ProgressMap
  devices: Peer[]
  checking?: Promise<void>
}
let latest: Revision | undefined
export function deliveryState() {
  const native = window.LaticeDav
  if (!native?.stageProgress) return '当前版本在应用内上传阅读进度'
  const state = native.progressState?.()
  if (state === 'pending') return '已交给系统，联网后尝试上传阅读进度'
  if (state === 'retry') return '后台任务待重试，打开应用也会继续同步'
  if (latest?.checking) return '正在核对网盘版本，核对后可后台上传'
  return latest?.etag ? '支持后台上传阅读进度，系统可能延后执行' : '等待网盘提供可用版本，暂在应用内同步'
}
let edit = 0
const progressBody = (space: string, entries: ProgressMap, devices: Peer[]) =>
  JSON.stringify({ version: format, space, entries, devices: devices.length ? devices : undefined })
const strong = (tag?: string) => tag && /^"[^"\\\r\n]*"$/.test(tag)
export async function stageProgress(profile: Space, entries: ProgressMap) {
  const native = window.LaticeDav
  const generation = ++edit
  if (!native?.stageProgress || latest?.profile !== profile) return
  const revision = latest
  if (revision.checking) await revision.checking
  if (generation !== edit || latest !== revision || !revision.etag) return
  const { etag, entries: previous } = revision
  const { combined, push } = mergeProgress(entries, previous)
  if (!push) return
  const body = progressBody(profile.space, combined, editPeers(latest.devices, localPeer()))
  const payload = profile.secure
    ? await seal(await storedKeys(profile), profile.space, 'progress', body)
    : body
  if (generation === edit) {
    rememberQueue(queuedPositions(profile.space, entries, combined))
    native.stageProgress(JSON.stringify({ ...profile, action: 'put', body: payload, etag }))
  }
}
function confirmed(profile: Space, entries: ProgressMap, devices: Peer[], etag?: string, sent?: string) {
  ++edit
  confirmPeers(devices)
  rememberQueue()
  const revision: Revision = { profile, entries, devices, etag: strong(etag) ? etag : undefined }
  latest = revision
  window.LaticeDav?.stageProgress?.('')
  // Some servers omit ETag on a successful PUT. Only enable a background
  // write if a subsequent GET still contains the exact bytes we sent.
  if (sent && !revision.etag && window.LaticeDav?.stageProgress) {
    revision.checking = call({ ...profile, action: 'get' })
      .then((r) => {
        if (r.status === 200 && r.body === sent && strong(r.etag)) revision.etag = r.etag
      })
      .catch(() => {})
      .finally(() => {
        revision.checking = undefined
      })
  }
  return { ...entries }
}
export async function transferProgress(
  profile: Space,
  base: ProgressMap,
  login?: DavLogin,
  joining = !!login,
  action?: PeerEdit,
) {
  const mine = registration(action, newSpace)
  let keys: DavKeys | undefined
  if (profile.secure)
    keys = login?.passphrase ? await deriveKeys(profile.space, login.passphrase) : await storedKeys(profile)
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await call({
      ...profile,
      action: 'get',
      password: login?.password,
    })
    const create = login?.create && attempt === 0
    if (create && response.status !== 404) {
      check(response)
      throw Error('该编号已存在，请重新创建。')
    }
    if (!create) check(response)
    let body = response.body || ''
    if (!create && keys) body = await unseal(keys, profile.space, 'progress', body)
    const { remote, devices } = create ? { remote: {}, devices: [] } : decode(body, profile.space)
    // Verify the passphrase before replacing any local key. Persist before a
    // first upload, so a WebView without CryptoKey storage cannot orphan a space.
    if (login?.passphrase && keys) await rememberKeys(profile, keys)
    const source = joining ? base : rebaseQueued(profile.space, readQueue(), base, remote)
    const { combined, push } = mergeProgress(source, remote, joining)
    if (!push && !create && !action) return confirmed(profile, combined, devices, response.etag)
    const etag = create ? '*' : response.etag
    if (!etag || (!create && !strong(etag))) throw Error('服务未提供可用的文件版本，无法安全地更新进度。')
    const edited = editPeers(devices, mine, action)
    body = progressBody(profile.space, combined, edited)
    if (keys) body = await seal(keys, profile.space, 'progress', body)
    const saved = await call({ ...profile, action: 'put', body, etag })
    if (saved.status === 412 && !create) continue
    check(saved)
    return confirmed(profile, combined, edited, saved.etag, body)
  }
  throw Error('其他设备正在更新进度，请稍后同步。')
}
export async function forgetDav(profile: Space) {
  ++edit
  latest = undefined
  rememberQueue()
  window.LaticeDav?.stageProgress?.('')
  check(await call({ ...profile, action: 'forget' }))
  clearPeers()
  if (profile.secure) await rememberKeys(profile)
}

// Immutable object names are keyed, so the remote server cannot match a file
// to a known book by its public content hash. Bind the original id as AAD.
export async function backupRequest(
  { url, user, space, secure }: Space,
  backup: string,
  write?: { body: string; etag: string },
) {
  if (!/^(?:index|library|[a-f0-9]{64})$/.test(backup)) throw Error('无效的网盘文件编号。')
  const keys = secure ? await storedKeys({ url, user, space, secure }) : undefined
  const key = keys && backup.length === 64 ? await privateName(keys, backup) : backup
  const request: Request = {
    url,
    user,
    space,
    backup: key,
    action: write ? 'put' : 'get',
  }
  if (write) {
    request.body = keys ? await seal(keys, space, backup, write.body) : write.body
    request.etag = write.etag
  }
  const reply = await call(request)
  if (!write && reply.status === 404) return undefined
  if (write && reply.status === 412) return undefined
  check(reply)
  if (!write && keys) reply.body = await unseal(keys, space, backup, reply.body || '')
  return reply
}
