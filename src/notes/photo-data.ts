export const photoLimit = 6
const maxBytes = 1024 * 1024
const edge = 1800
const png = '\x89PNG\r\n\x1a\n'
const jpeg = '\xff\xd8\xff'
const pngURL = 'data:image/png;base64,'
const jpgURL = 'data:image/jpeg;base64,'
export function localPhoto(src: unknown): src is string {
  return typeof src === 'string' && (src.startsWith(pngURL) || src.startsWith(jpgURL))
}

function bounded(width: number, height: number) {
  return width > 0 && width <= edge && height > 0 && height <= edge
}

// Reject external URLs, disguised vectors and oversized frames before rendering a backup.
function validPhoto(src: unknown) {
  if (!localPhoto(src)) return false
  const prefix = src.startsWith(pngURL) ? pngURL : jpgURL
  const length = src.length - prefix.length
  if (length % 4 || length > 4 * Math.ceil(maxBytes / 3)) return false
  let bytes: string
  try {
    bytes = atob(src.slice(prefix.length))
  } catch {
    return false
  }
  if (bytes.length > maxBytes) return false
  const u16 = (i: number) => 256 * bytes.charCodeAt(i) + bytes.charCodeAt(i + 1)
  if (prefix === pngURL) {
    return (
      bytes.startsWith(png + '\0\0\0\rIHDR') &&
      bytes.endsWith('\0\0\0\0IEND\xaeB\x60\x82') &&
      bytes.includes('IDAT', 33) &&
      bounded(u16(16) * 65536 + u16(18), u16(20) * 65536 + u16(22))
    )
  }
  if (!bytes.startsWith(jpeg) || !bytes.endsWith('\xff\xd9')) return false
  let frame = false
  for (let i = 2; i + 4 < bytes.length;) {
    if (bytes.charCodeAt(i) !== 255) return false
    const marker = bytes.charCodeAt(i + 1)
    const size = u16(i + 2)
    if (size < 2 || i + 2 + size > bytes.length - 2) return false
    if (marker === 0xda) return frame && size >= 8
    if (marker === 0xc0 || marker === 0xc2) {
      if (size < 11 || !bounded(u16(i + 7), u16(i + 5))) return false
      frame = true
    }
    i += 2 + size
  }
  return false
}

export function validPhotos(input: unknown): boolean {
  return (
    input === undefined || (Array.isArray(input) && input.length <= photoLimit && input.every(validPhoto))
  )
}

// Re-encode locally to drop metadata and keep drafts, stored notes and exports bounded.
export async function preparePhoto(file: File): Promise<string> {
  if (file.size > 24 * maxBytes) throw new Error('单张原图不能超过 24 MB')
  const magic = String.fromCharCode(...new Uint8Array(await file.slice(0, 12).arrayBuffer()))
  const type = magic.startsWith(png)
    ? 'image/png'
    : magic.startsWith(jpeg)
      ? 'image/jpeg'
      : magic.startsWith('RIFF') && magic.endsWith('WEBP')
        ? 'image/webp'
        : ''
  if (!type) throw new Error('请使用 JPEG、PNG 或 WebP 图片')
  const url = URL.createObjectURL(file.slice(0, file.size, type))
  const img = new Image()
  const canvas = document.createElement('canvas')
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('图片无法读取'))
      img.src = url
    })
    const { naturalWidth: w, naturalHeight: h } = img
    const ctx = canvas.getContext('2d')
    if (!ctx || !w || !h) throw new Error('图片无法读取')
    let scale = Math.min(1, edge / Math.max(w, h))
    for (const quality of [0.87, 0.78, 0.7]) {
      canvas.width = Math.max(1, Math.round(w * scale))
      canvas.height = Math.max(1, Math.round(h * scale))
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      if (type === 'image/png' && quality === 0.87) {
        const result = canvas.toDataURL()
        if (validPhoto(result)) return result
      }
      ctx.globalCompositeOperation = 'destination-over'
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      const result = canvas.toDataURL('image/jpeg', quality)
      if (validPhoto(result)) return result
      scale *= 0.75
    }
    throw new Error('请先缩小图片再试')
  } finally {
    canvas.width = canvas.height = 0
    URL.revokeObjectURL(url)
  }
}
