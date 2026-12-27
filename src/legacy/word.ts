// Word 97–2003, [MS-DOC] §2.4.1. Text pieces need not be physically in order.
export function readWord(word: DataView, stream: (name: string) => DataView): string {
  if (word.getUint16(0, true) !== 0xa5ec || word.getUint16(2, true) < 0xc1) {
    throw new Error('仅支持 Word 97–2003 格式的 DOC 文件。')
  }
  const flags = word.getUint16(10, true)
  if (flags & 0x100) throw new Error('无法读取加密的 DOC 文件。')
  const table = stream(flags & 0x200 ? '1Table' : '0Table')
  const textEnd = word.getUint32(0x4c, true) // ccpText excludes headers, footnotes and comments.
  let pos = word.getUint32(0x1a2, true)
  const clxEnd = pos + word.getUint32(0x1a6, true)
  if (clxEnd > table.byteLength || textEnd > word.byteLength) throw new RangeError()

  // CLX may contain formatting records (Prc) before the piece table (Pcdt).
  while (pos < clxEnd && table.getUint8(pos) === 1) pos += 3 + table.getUint16(pos + 1, true)
  if (pos >= clxEnd || table.getUint8(pos) !== 2) throw new RangeError()
  const size = table.getUint32(pos + 1, true)
  const count = (size - 4) / 12 // n+1 character positions followed by n 8-byte PCDs.
  const cp = pos + 5
  if (cp + size > clxEnd || !Number.isInteger(count) || table.getUint32(cp, true) !== 0) {
    throw new RangeError()
  }
  const descriptors = cp + 4 * (count + 1)
  const unicode = new TextDecoder('utf-16le')
  const ansi = new TextDecoder('windows-1252')
  const pieces: string[] = []
  let start = 0
  for (let i = 0; i < count && start < textEnd; i++) {
    const end = Math.min(textEnd, table.getUint32(cp + 4 * (i + 1), true))
    const fc = table.getUint32(descriptors + 8 * i + 2, true)
    const compressed = fc & 0x40000000
    const offset = (fc & 0x3fffffff) / (compressed ? 2 : 1)
    const length = (end - start) * (compressed ? 1 : 2)
    if (length < 0 || offset + length > word.byteLength) throw new RangeError()
    const bytes = new Uint8Array(word.buffer, word.byteOffset + offset, length)
    pieces.push((compressed ? ansi : unicode).decode(bytes))
    start = end
  }
  if (start !== textEnd) throw new RangeError()
  return pieces
    .join('')
    .replace(/\x13[^\x13-\x15]*[\x14\x15]/g, '') // Field instruction, leaving the displayed value.
    .replace(/\x07/g, '\n')
    .replace(/\x1e/g, '-')
}
