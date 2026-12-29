import { unzipSync, type Unzipped } from 'fflate'

export type VerticalWriting = 'vertical-rl' | 'vertical-lr'
export type Chapter = { title: string; automaticTitle?: boolean; html: string; writing?: VerticalWriting; slideHtml?: string; speakerNotes?: string }
export type EpubFace = { data: Uint8Array; weight: string; style: 'normal' | 'italic' }
export type ContentsEntry = { title: string; page: number; anchor?: string; depth?: number }
export type OldOffsets = [start: number, current: number, chapter?: number][][]
export interface ParsedDocument {
  oldOffsets?: OldOffsets
  title: string
  author?: string
  cover?: string
  chapters: Chapter[]
  resolveNoteFile?: (index: number) => string | undefined
  resolveFont?: (index: number) => EpubFace[]
  toc?: ContentsEntry[]
  layout: 'flow' | 'slides'
  warnings?: string[]
}

export function escapeText(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  const header = new TextDecoder().decode(bytes.subarray(0, 1024))
  const label = header.match(
    /<\?xml[^>]+encoding\s*=\s*["']([\w.-]+)|<meta[^>]+charset\s*=\s*["']?([\w.-]+)/i,
  )
  if (label) {
    const name = label[1] || label[2]
    if (/^(?:big5|gb2312|gbk|gb18030|windows-125[012]|iso-8859-1|shift[_-]jis)$/i.test(name))
      return new TextDecoder(name).decode(bytes)
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('gb18030').decode(bytes)
  }
}

export function readArchive(
  bytes: Uint8Array,
  include: (name: string, size: number) => boolean = () => true,
): Unzipped {
  let total = 0
  let count = 0
  try {
    return unzipSync(bytes, {
      filter(entry) {
        total += Math.max(entry.originalSize, entry.size)
        if (++count > 30000 || total > 256 * 1024 * 1024)
          throw new Error('文档解压后超过 256 MB 或包含过多文件，请拆分后再导入。')
        return (
          include(entry.name, entry.originalSize) && entry.name !== '__proto__' && !entry.name.endsWith('/')
        )
      },
    })
  } catch (cause) {
    if (cause instanceof Error && 'code' in cause)
      throw new Error('无法解压文档，请确认文件完整、未加密且扩展名正确。', { cause })
    throw cause
  }
}

// Resolve references only inside this ZIP. Never use document.baseURI or a network URL.
export function resolvePath(baseFile: string, ref: string) {
  if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(ref.trim())) return ''
  let path = ref.trim().split(/[?#]/, 1)[0]
  if (!path) return baseFile
  try {
    path = decodeURIComponent(path)
  } catch {
    /* Literal percent in a ZIP path. */
  }
  const parts = path.startsWith('/') ? [] : baseFile.split('/').slice(0, -1)
  for (const part of path.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

export function xml(bytes: Uint8Array | undefined, name: string) {
  if (!bytes?.length) throw new Error('文档缺少必要文件：' + name)
  const doc = new DOMParser().parseFromString(decode(bytes), 'application/xml')
  if (doc.getElementsByTagName('parsererror').length)
    throw new Error('无法解析 ' + name + '，请检查文件是否损坏或已加密。')
  return doc
}

// Publishers and Office versions use different namespace prefixes.
export const all = (root: Document | Element, tag: string) =>
  Array.from(root.getElementsByTagNameNS('*', tag))
export const first = (root: Document | Element, tag: string) => root.getElementsByTagNameNS('*', tag).item(0)
export const content = (root?: Element | null) => root?.textContent?.trim() || ''
export function localAttr(el: Element, localName: string) {
  return Array.from(el.attributes).find((attr) => attr.localName === localName && attr.prefix)?.value || ''
}

const imageTypes: Record<string, string> = {
  jpg: 'jpeg',
  jpeg: 'jpeg',
  png: 'png',
  gif: 'gif',
  webp: 'webp',
  bmp: 'bmp',
  avif: 'avif',
}

export function archiveImages(files: Unzipped) {
  const urls = new Map<string, string>()
  let budget = 1024 * 1024
  return (path: string): string | undefined => {
    if (urls.has(path)) return urls.get(path)
    const suffix = path.split('.').pop()!.toLowerCase()
    const bytes = files[path]
    if (!Object.hasOwn(imageTypes, suffix) || !bytes?.length) return
    let base64 = (bytes as Uint8Array & { toBase64?: () => string }).toBase64?.()
    if (!base64) {
      let raw = ''
      for (let pos = 0; pos < bytes.length; pos += 0x8000)
        raw += String.fromCharCode(...bytes.subarray(pos, pos + 0x8000))
      base64 = btoa(raw)
    }
    const src = 'data:image/' + imageTypes[suffix] + ';base64,' + base64
    if (src.length <= budget) {
      urls.set(path, src)
      budget -= src.length
    }
    return src
  }
}
