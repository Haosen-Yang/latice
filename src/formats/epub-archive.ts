import { readArchive } from './common'
// Highly repetitive novels may occupy only a few kilobytes as a ZIP while
// expanding to megabytes of XHTML. The filter inspects the central directory
// without decompressing or retaining a second copy of any chapter.
export function largeEpub(bytes: Uint8Array) {
  if (bytes.byteLength >= 96 * 1024) return true
  let size = 0,
    count = 0
  readArchive(bytes, (_path, length) => {
    size += length
    count++
    return false
  })
  return size >= 512 * 1024 || count >= 96
}
export function unpackComic(bytes: Uint8Array) {
  return readArchive(
    bytes,
    (path) => /\.(?:jpe?g|png|webp|gif|bmp|avif)$/i.test(path) && !/(?:^|[\\/])(?:\.|__MACOSX)/i.test(path),
  )
}
export function unpackEpub(bytes: Uint8Array) {
  let fontBudget = 32 * 1024 * 1024
  return readArchive(bytes, (name, size) => {
    if (/\.(?:otf|ttf|woff2?)$/i.test(name)) {
      if (size > 20 * 1024 * 1024 || size > fontBudget) return false
      fontBudget -= size
      return true
    }
    return !/\.(?:js|mp3|mp4)$/i.test(name)
  })
}
