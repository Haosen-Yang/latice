import { largeEpub,unpackEpub, unpackComic } from './epub-archive'
import { decode, type ParsedDocument } from './common'
import { openComic, parseComic, parseEpub, parseFb2 } from './ebooks'
import { openMobileEpub } from './lazy-epub'
import { htmlChapters } from './markup'
import { decodeText, textChapters, readTextOptions, type TextOptions } from './text'
import { parseTable } from './tables'
import { parseOpenDocument } from './open-document'
import { parseDocx, parsePptx } from './office'

export type { Chapter, ParsedDocument } from './common'

// Transfer large ZIP buffers off the UI thread once. The worker applies the
// same file count and expansion limits as the synchronous parser.
async function unpackOnPhone(bytes: Uint8Array<ArrayBuffer>, comic = false) {
  if (typeof Worker === 'undefined'||(comic?bytes.length<96*1024:!largeEpub(bytes)))
    return comic ? unpackComic(bytes) : unpackEpub(bytes)
  const worker = new Worker(new URL('./epub.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<ReturnType<typeof unpackEpub>>((resolve, reject) => {
      worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data.files))
      worker.onerror = () => reject(new Error('解压 EPUB 失败，请重新打开。'))
      worker.postMessage({ bytes, comic }, [bytes.buffer])
    })
  } finally {
    worker.terminate()
  }
}

// Mobile text imports already hold the original file in storage. Transfer the
// scratch buffer rather than duplicating a full novel on the rendering thread.
export async function phoneText(bytes: Uint8Array<ArrayBuffer>, options?: TextOptions) {
  if (bytes.byteLength < 384 * 1024 || typeof Worker === 'undefined')
    return textChapters(decodeText(bytes, options), options)
  const worker = new Worker(new URL('./text.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<ParsedDocument['chapters']>((resolve, reject) => {
      worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data.chapters))
      worker.onerror = () => reject(new Error('文本分章失败，请重新打开。'))
      worker.postMessage({ bytes, options }, [bytes.buffer])
    })
  } finally {
    worker.terminate()
  }
}

export async function parseDocument(
  file: File,
  data?: ArrayBuffer,
  start = 0,
  bookId?: string,
): Promise<ParsedDocument> {
  const extension = file.name.split('.').pop()?.toLowerCase()
  if (extension === 'doc' || extension === 'ppt') {
    const { parseLegacy } = await import('../legacy')
    return parseLegacy(file, data)
  }
  const title = file.name.replace(/\.[^.]+$/, '') || file.name
  const buffer = data ?? (await file.arrayBuffer())
  const bytes = new Uint8Array(buffer)
  let result: ParsedDocument
  switch (extension) {
    case 'mobi':
    case 'azw3':
      result = await (await import('./kindle')).parseKindle(bytes, title)
      break
    case 'epub':
      result =
        import.meta.env.MODE === 'android'
          ? openMobileEpub(await unpackOnPhone(bytes), title, start)
          : parseEpub(bytes, title)
      break
    case 'cbz':
    case 'zip':
      result =
        import.meta.env.MODE === 'android'
          ? openComic(await unpackOnPhone(bytes, true), title)
          : parseComic(bytes, title)
      break
    case 'fb2':
      result = parseFb2(bytes, title)
      break
    case 'csv':
    case 'tsv':
    case 'xlsx':
      result = parseTable(bytes, title, extension)
      break
    case 'odt':
    case 'odp':
      result = parseOpenDocument(bytes, title, extension)
      break
    case 'docx':
      result = await parseDocx(buffer, title)
      break
    case 'pptx':
      result = parsePptx(bytes, title)
      break
    case 'txt':
      result = {
        title,
        chapters:
          import.meta.env.MODE === 'android'
            ? await phoneText(bytes, bookId ? readTextOptions(bookId) : undefined)
            : textChapters(decodeText(bytes)),
        layout: 'flow',
      }
      break
    case 'html':
    case 'htm':
    case 'md':
    case 'markdown': {
      let source = decode(bytes)
      if (extension === 'md' || extension === 'markdown') {
        const { marked } = await import('marked')
        source = marked.parse(source, { async: false })
      }
      result = { title, chapters: htmlChapters(source, '正文'), layout: 'flow' }
      break
    }
    default:
      throw new Error('暂不支持此文件格式。')
  }
  if (!result.chapters.length) throw new Error('文档中没有可读取的文字或图片。')
  return result
}
