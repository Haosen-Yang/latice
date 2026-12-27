// PowerPoint 97–2003, [MS-PPT] §2.1.2 and §2.4.14. Keep only the current slide list.
function record(stream: DataView, offset: number) {
  const type = stream.getUint16(offset + 2, true)
  const instance = stream.getUint16(offset, true) >>> 4
  const size = stream.getUint32(offset + 4, true)
  if (offset + 8 + size > stream.byteLength) throw new RangeError()
  const data = new DataView(stream.buffer, stream.byteOffset + offset + 8, size)
  return { type, instance, data }
}

function* children(container: DataView) {
  for (let offset = 0; offset < container.byteLength;) {
    const item = record(container, offset)
    yield item
    offset += 8 + item.data.byteLength
  }
}

function readDirectory(ppt: DataView, user: DataView) {
  if (user.getUint32(12, true) === 0xf3d1c4df) throw new Error('无法读取加密的 PPT 文件。')
  let offset = user.getUint32(16, true)
  const objects = new Map<number, number>()
  let documentId = 0
  // Incremental saves append records. Earlier revisions may reference deleted slides.
  while (offset) {
    const edit = record(ppt, offset)
    if (edit.type !== 4085) throw new RangeError()
    documentId ||= edit.data.getUint32(16, true)
    const directory = record(ppt, edit.data.getUint32(12, true))
    if (directory.type !== 6002 && directory.type !== 6001) throw new RangeError()
    const { data } = directory
    for (let i = 0; i < data.byteLength;) {
      const header = data.getUint32(i, true)
      const firstId = header & 0xfffff
      const count = header >>> 20
      i += 4
      for (let j = 0; j < count; j++, i += 4) {
        if (!objects.has(firstId + j)) objects.set(firstId + j, data.getUint32(i, true))
      }
    }
    const previous = edit.data.getUint32(8, true)
    if (previous >= offset) throw new RangeError()
    offset = previous
  }
  function get(id: number, type: number) {
    const position = objects.get(id)
    if (position === undefined) throw new RangeError()
    const item = record(ppt, position)
    if (item.type !== type) throw new RangeError()
    return item.data
  }
  return { document: get(documentId, 1000), slide: (id: number) => get(id, 1006) }
}

const unicode = new TextDecoder('utf-16le')
const latin = new TextDecoder('windows-1252')
function readText(type: number, data: DataView, output: string[]) {
  if (type === 4000) output.push(unicode.decode(data)) // TextCharsAtom
  if (type === 4008) output.push(latin.decode(data)) // TextBytesAtom
}

function readDrawings(container: DataView, output: string[], depth = 0) {
  if (depth > 64) throw new RangeError()
  for (const { type, data } of children(container)) {
    // Drawing, Escher DgContainer, SpgrContainer, SpContainer, ClientTextbox.
    if ([1036, 0xf002, 0xf003, 0xf004, 0xf00d].includes(type)) readDrawings(data, output, depth + 1)
    else readText(type, data, output)
  }
}

export function readSlides(ppt: DataView, user: DataView): string[] {
  const { document, slide } = readDirectory(ppt, user)
  const pages: { id: number; strings: string[] }[] = []
  for (const list of children(document)) {
    if (list.type !== 4080 || list.instance !== 0) continue // Exclude masters and speaker notes.
    for (const { type, data } of children(list.data)) {
      if (type === 1011) pages.push({ id: data.getUint32(0, true), strings: [] })
      else if (pages.length) readText(type, data, pages[pages.length - 1].strings)
    }
  }
  return pages.map(({ id, strings }) => {
    readDrawings(slide(id), strings)
    return strings.join('\n')
  })
}
