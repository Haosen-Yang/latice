import { decodeText, textChapters, type TextOptions } from './text'

self.onmessage = ({
  data: { bytes, options },
}: MessageEvent<{ bytes: Uint8Array; options?: TextOptions }>) => {
  try {
    self.postMessage({ chapters: textChapters(decodeText(bytes, options), options) })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : '无法识别文本。' })
  }
}
