import CFB from 'cfb'
import type { ParsedDocument } from '../formats'
import { escapeText } from '../formats/common'
import { textChapters } from '../formats/markup'
import { readWord } from './word'
import { readSlides } from './slides'

const invalid = '无法读取旧版 Office 文件，请检查文件，或另存为 DOCX、PPTX 或 PDF 后再导入。'
const clean = (s: string) => s.replace(/[\v\f]/g, '\n').replace(/[\x00-\x08\x0e-\x1f]/g, '')

function openStreams(bytes: Uint8Array) {
  const signature = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
  if (!signature.every((byte, i) => bytes[i] === byte)) throw new Error(invalid)
  let container: CFB.CFB$Container
  try {
    container = CFB.parse(bytes)
  } catch {
    throw new Error(invalid)
  }
  // Root-level streams only. Ignore embedded OLE objects and macro storages.
  return (name: string) => {
    const content = CFB.find(container, '/' + name)?.content
    if (!content) throw new Error(invalid)
    const data = Array.isArray(content) ? Uint8Array.from(content) : content
    return new DataView(data.buffer, data.byteOffset, data.byteLength)
  }
}

export async function parseLegacy(file: File, bytes?: ArrayBuffer): Promise<ParsedDocument> {
  const title = file.name.replace(/\.[^.]+$/, '') || file.name
  const stream = openStreams(new Uint8Array(bytes ?? (await file.arrayBuffer())))
  try {
    if (/\.doc$/i.test(file.name)) {
      const chapters = textChapters(clean(readWord(stream('WordDocument'), stream)))
      if (!chapters.length) throw new Error('DOC 中没有可提取的正文。')
      return { title, chapters, layout: 'flow', warnings: ['DOC 仅提取正文，不保留图片与原始排版。'] }
    }
    const slides = readSlides(stream('PowerPoint Document'), stream('Current User'))
    const chapters = slides.map((s, i) => {
      const lines = clean(s)
        .split(/[\n\r]/)
        .map((line) => line.trim())
        .filter(Boolean)
      return {
        title: lines[0]?.slice(0, 80) || '第 ' + (i + 1) + ' 页',
        html:
          lines
            .map((line, j) =>
              j === 0 ? '<h2>' + escapeText(line) + '</h2>' : '<p>' + escapeText(line) + '</p>',
            )
            .join('') || '<p>此页没有可提取的文字。</p>',
      }
    })
    if (!chapters.length) throw new Error('PPT 中没有可读取的幻灯片。')
    return {
      title,
      chapters,
      layout: 'slides',
      warnings: ['PPT 按页提取文字，图片、图表和动画需查看原件。'],
    }
  } catch (error) {
    if (error instanceof RangeError) throw new Error(invalid)
    throw error
  }
}
