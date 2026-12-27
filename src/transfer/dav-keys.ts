import { openDB } from 'idb'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { Space } from '../webdav'

export type DavKeys = { content: CryptoKey; names: CryptoKey }
const encode = (s: string) => new TextEncoder().encode(s)
const marker = 'latice-encrypted/1'
const id = (p: Space) => JSON.stringify([p.url, p.user, p.space])
const open = () =>
  openDB('latice-dav-keys', 1, {
    upgrade(db) {
      db.createObjectStore('spaces')
    },
  })
let memory: { id: string; keys: DavKeys } | undefined

// The passphrase is never sent over the Android bridge. Keep only non-exportable
// CryptoKey handles for unattended sync, scoped to the local WebView origin.
export async function deriveKeys(space: string, secret: string): Promise<DavKeys> {
  if (!crypto.subtle) throw Error('系统 WebView 不支持加密，请更新后再试。')
  if (secret.trim().length < 10) throw Error('同步口令至少需要 10 个字符。')
  const base = await crypto.subtle.importKey('raw', encode(secret.normalize('NFC')), 'PBKDF2', false, [
    'deriveKey',
  ])
  // Every space has a new random 128-bit id. Separate salts for independent keys.
  const params = (purpose: string) => ({
    name: 'PBKDF2',
    hash: 'SHA-256',
    iterations: 600000,
    salt: encode([marker, space, purpose].join('/')),
  })
  const [content, names] = await Promise.all([
    crypto.subtle.deriveKey(params('content'), base, { name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]),
    crypto.subtle.deriveKey(params('names'), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, [
      'sign',
    ]),
  ])
  return { content, names }
}
export async function storedKeys(p: Space): Promise<DavKeys> {
  if (memory && id(p) === memory.id) return memory.keys
  const db = await open()
  try {
    const keys = await db.get('spaces', id(p))
    if (!keys?.content || !keys.names) throw Error('本机密钥不可用，请在「更新应用密码」中重新输入同步口令。')
    memory = { id: id(p), keys }
    return keys
  } finally {
    db.close()
  }
}
export async function rememberKeys(p: Space, keys?: DavKeys) {
  memory = undefined
  const db = await open()
  try {
    if (keys) {
      await db.put('spaces', keys, id(p))
      memory = { id: id(p), keys }
    } else await db.delete('spaces', id(p))
  } finally {
    db.close()
  }
}
function base64(data: Uint8Array) {
  let raw = ''
  for (let i = 0; i < data.length; i += 16384) raw += String.fromCharCode(...data.subarray(i, i + 16384))
  return btoa(raw)
}
function bytes(s: string) {
  const raw = atob(s)
  const result = new Uint8Array(raw.length)
  for (let i = 0; i < result.length; i++) result[i] = raw.charCodeAt(i)
  return result
}
function params(iv: Uint8Array<ArrayBuffer>, space: string, resource: string) {
  return {
    name: 'AES-GCM',
    iv,
    additionalData: encode([marker, space, resource].join('/')),
  }
}
export async function seal(keys: DavKeys, space: string, resource: string, body: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(params(iv, space, resource), keys.content, encode(body))
  return JSON.stringify({
    version: marker,
    iv: base64(iv),
    data: base64(new Uint8Array(data)),
  })
}
export async function unseal(keys: DavKeys, space: string, resource: string, body: string) {
  try {
    const packet = JSON.parse(body)
    if (packet?.version !== marker || typeof packet.data !== 'string') throw Error()
    const iv = bytes(packet.iv)
    if (iv.length !== 12) throw Error()
    const data = await crypto.subtle.decrypt(params(iv, space, resource), keys.content, bytes(packet.data))
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    throw Error('无法解密，请核对同步口令和配对链接。若口令正确，请检查网盘文件是否完整。')
  }
}
export async function privateName(keys: DavKeys, name: string) {
  return bytesToHex(new Uint8Array(await crypto.subtle.sign('HMAC', keys.names, encode(name))))
}
