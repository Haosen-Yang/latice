import { appleDevice } from './platform'
import { useMemo, useSyncExternalStore } from 'react'
import { openDB, type DBSchema } from 'idb'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

export type ResourceKind = 'font' | 'image'
type Asset = { name: string; data: ArrayBuffer; type: string }
type SavedFont = { id: string; name: string; data: Blob | ArrayBuffer; added: number }
type LocalFont = { id: string; name: string; family: string }
interface Assets extends DBSchema {
  files: { key: string; value: Asset | SavedFont }
}
type Status = { busy: boolean; error?: string }
type Appearance = {
  fonts: LocalFont[]
  image?: string
  imageName?: string
  fontStatus: Status
  imageStatus: Status
}
let state: Appearance = { fonts: [], fontStatus: { busy: true }, imageStatus: { busy: true } }
const listeners = new Set<() => void>()
function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => listeners.delete(notify)
}
function update(change: Partial<Appearance>) {
  state = { ...state, ...change }
  listeners.forEach((fn) => fn())
}
const snapshot = () => state
export function localFamily(fontId?: string) {
  return (state.fonts.find((item) => item.id === fontId) ?? state.fonts[0])?.family
}
export function useAppearance(fontId?: string) {
  const { fonts, image, imageName } = useSyncExternalStore(subscribe, snapshot)
  return useMemo(() => {
    const font = fonts.find((item) => item.id === fontId) ?? fonts[0]
    return { fonts, fontId: font?.id, family: font?.family, fontName: font?.name, image, imageName }
  }, [fonts, fontId, image, imageName])
}
export function useResourceStatus(kind: ResourceKind) {
  return useSyncExternalStore(subscribe, snapshot)[kind === 'font' ? 'fontStatus' : 'imageStatus']
}

const db = openDB<Assets>('moyu-appearance', 1, {
  upgrade(database) {
    database.createObjectStore('files')
  },
})
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('moyu-appearance')
const faces = new Map<string, { face: FontFace; latin: FontFace; url: string }>()

// The old control had no selectedFont prop and read the first available family.
export function preferFont(id: string) {
  const font = state.fonts.find((item) => item.id === id)
  if (font) update({ fonts: [font, ...state.fonts.filter((item) => item.id !== id)] })
}

// Keep version 1 of the database. Individual font keys allow concurrent imports
// from other tabs without rewriting a shared list. Blobs are read on demand.
async function storeFont(asset: Asset, legacy = false) {
  const database = await db
  const id = bytesToHex(sha256(new Uint8Array(asset.data)))
  const key = 'font:' + id
  if (!legacy && !faces.has(id)) await new FontFace('MoyuCheck', asset.data).load()
  const tx = database.transaction('files', 'readwrite')
  if (!(await tx.store.getKey(key))) {
    await tx.store.put(
      {
        id,
        name: asset.name,
        data: appleDevice ? asset.data : new Blob([asset.data], { type: asset.type }),
        added: legacy ? 0 : Date.now(),
      },
      key,
    )
  }
  if (legacy) await tx.store.delete('font')
  await tx.done
  return id
}

async function readFonts() {
  const database = await db
  const legacy = (await database.get('files', 'font')) as Asset | undefined
  if (legacy) await storeFont(legacy, true)
  const files = (await database.getAll('files', IDBKeyRange.bound('font:', 'font:~'))) as SavedFont[]
  const fonts = files
    .sort((a, b) => a.added - b.added)
    .map(({ id, name, data }) => {
      const family = 'MoyuLocal' + id
      if (!faces.has(id)) {
        const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]))
        const face = new FontFace(family, 'url(' + url + ')')
        document.fonts.add(face)
        // A bilingual font imported for English must not override the chosen Chinese family.
        const latin = new FontFace(family + 'Latin', 'url(' + url + ')', {
          unicodeRange: 'U+0000-024F,U+1E00-1EFF',
        })
        document.fonts.add(latin)
        faces.set(id, { face, latin, url })
      }
      return { id, name, family }
    })
  for (const [id, { face, latin, url }] of faces) {
    if (fonts.some((font) => font.id === id)) continue
    document.fonts.delete(face)
    document.fonts.delete(latin)
    URL.revokeObjectURL(url)
    faces.delete(id)
  }
  update({ fonts })
}

const saveError = '无法访问本机存储，请检查浏览器权限和剩余空间。'
let fontsPending = Promise.resolve()
function changeFonts(action?: () => Promise<string | undefined>) {
  const task = fontsPending.then(async () => {
    update({ fontStatus: { busy: true } })
    try {
      const error = await action?.()
      await readFonts()
      if (action) channel?.postMessage('font')
      update({ fontStatus: { busy: false, error } })
      return true
    } catch {
      update({ fontStatus: { busy: false, error: saveError } })
      return false
    }
  })
  fontsPending = task.then(() => {})
  return task
}

export async function importFonts(files: File[]) {
  let selected: string | undefined
  await changeFonts(async () => {
    const failed: string[] = []
    for (const file of files) {
      try {
        const id = await storeFont({ name: file.name, type: file.type, data: await file.arrayBuffer() })
        selected ??= id
      } catch (error) {
        failed.push(
          file.name +
            (error instanceof DOMException && error.name === 'QuotaExceededError' ? '（存储空间不足）' : ''),
        )
      }
    }
    if (failed.length) return '无法导入 ' + failed.join('、') + '。请检查字体格式与本机存储空间。'
  })
  return state.fonts.find((font) => font.id === selected)?.id
}

export function removeFont(id: string) {
  return changeFonts(async () => {
    await (await db).delete('files', 'font:' + id)
    return undefined
  })
}

async function changeImage(file?: File | null) {
  update({ imageStatus: { busy: true } })
  let url: string | undefined
  let error = saveError
  try {
    const database = await db
    const resource =
      file === undefined
        ? ((await database.get('files', 'image')) as Asset | undefined)
        : file && { name: file.name, type: file.type, data: await file.arrayBuffer() }
    if (resource) {
      error = '图片无法解码，请选择本机支持的 JPG、PNG、WebP 等图片。'
      if (resource.type === 'image/svg+xml' || /\.svgz?$/i.test(resource.name)) throw Error()
      url = URL.createObjectURL(new Blob([resource.data], { type: resource.type }))
      const image = new Image()
      image.src = url
      await image.decode()
    }
    if (file !== undefined) {
      error = saveError
      if (resource) await database.put('files', resource, 'image')
      else await database.delete('files', 'image')
      channel?.postMessage('image')
    }
    if (state.image) URL.revokeObjectURL(state.image)
    update({ image: url, imageName: resource?.name, imageStatus: { busy: false } })
    return true
  } catch {
    if (url) URL.revokeObjectURL(url)
    update({ imageStatus: { busy: false, error } })
    return false
  }
}

void changeFonts()
let imagePending = changeImage()
export async function setResource(kind: ResourceKind, file?: File | null): Promise<boolean> {
  if (kind === 'image') return (imagePending = imagePending.then(() => changeImage(file)))
  if (file) {
    const id = await importFonts([file])
    if (id) preferFont(id)
    return !!id
  }
  if (file === null && state.fonts.length) return removeFont(state.fonts[0].id)
  return changeFonts()
}
if (channel)
  channel.onmessage = ({ data }) => {
    if (data === 'font' || data === 'image') void setResource(data)
  }
