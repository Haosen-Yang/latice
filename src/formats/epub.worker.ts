import { unpackEpub, unpackComic } from './epub-archive'

self.onmessage = ({ data }: MessageEvent<{ bytes: Uint8Array; comic: boolean }>) => {
  try {
    const files = data.comic ? unpackComic(data.bytes) : unpackEpub(data.bytes)
    self.postMessage(
      { files },
      { transfer: [...new Set(Object.values(files).map((f) => f.buffer as ArrayBuffer))] },
    )
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : '无法解压 EPUB 文件。' })
  }
}
