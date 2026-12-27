import { readFileSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { brotliCompress, brotliDecompressSync, constants } from 'node:zlib'

const compress = promisify(brotliCompress)
const params = {
  [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT,
  [constants.BROTLI_PARAM_QUALITY]: 11,
}
const aligned = (n) => Math.ceil(n / 4) * 4

// Only handle the single-face, TrueType WOFF2 layout in @chinese-fonts.
// Leave collections, custom transforms, metadata and private blocks untouched.
function unpack(bytes) {
  if (bytes.length < 48 || bytes.toString('latin1', 0, 4) !== 'wOF2') return
  if (bytes.readUInt32BE(4) !== 0x10000 || bytes.readUInt32BE(8) !== bytes.length) return
  if (bytes.readUInt16BE(14) || bytes.subarray(28, 48).some(Boolean)) return

  let offset = 48
  function base128() {
    let value = 0
    for (let i = 0; i < 5; i++) {
      const next = bytes.readUInt8(offset++)
      if ((!i && next === 0x80) || value > 0x1ffffff) break
      value = value * 128 + (next & 127)
      if (next < 128) return value
    }
    throw Error('Invalid WOFF2 table length')
  }
  const count = bytes.readUInt16BE(12)
  let sfntSize = 12 + 16 * count
  let decodedSize = 0
  for (let i = 0; i < count; i++) {
    const tag = bytes.readUInt8(offset++)
    if (tag >= 63) return
    const size = base128()
    sfntSize += aligned(size)
    // Transform version 0 has a second length only for glyf and loca.
    decodedSize += tag === 10 || tag === 11 ? base128() : size
  }
  if (sfntSize !== bytes.readUInt32BE(16) || !decodedSize || decodedSize > 8 * 1024 * 1024) return
  const end = offset + bytes.readUInt32BE(20)
  if (end > bytes.length || aligned(end) !== bytes.length || bytes.subarray(end).some(Boolean)) return
  const { buffer, engine } = brotliDecompressSync(bytes.subarray(offset, end), {
    info: true,
    maxOutputLength: decodedSize,
  })
  if (buffer.length === decodedSize && engine.bytesWritten === end - offset) return { offset, buffer }
}

async function recompress(file) {
  const original = readFileSync(file)
  let source
  try {
    source = unpack(original)
  } catch (error) {
    console.warn('Keeping original font:', file, error.message)
  }
  if (!source) return
  const packed = await compress(source.buffer, { params })
  const size = aligned(source.offset + packed.length)
  if (size >= original.length) return
  const result = Buffer.alloc(size)
  original.copy(result, 0, 0, source.offset)
  result.writeUInt32BE(size, 8)
  result.writeUInt32BE(packed.length, 20)
  packed.copy(result, source.offset)
  const check = unpack(result)
  if (check?.offset !== source.offset || !check.buffer.equals(source.buffer)) {
    throw Error('Lossless WOFF2 verification failed: ' + file)
  }
  return { file, result, saved: original.length - size }
}

export async function compressFonts(files) {
  // Limit concurrent Brotli encoders. Verify the entire batch before replacing any copies.
  const pending = files.values()
  const verified = []
  async function worker() {
    for (const file of pending) {
      const smaller = await recompress(file)
      if (smaller) verified.push(smaller)
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  for (const { file, result } of verified) writeFileSync(file, result)
  const saved = verified.reduce((sum, item) => sum + item.saved, 0)
  console.log('Losslessly compressed', verified.length, 'of', files.length, 'WOFF2 files, saved', saved, 'bytes')
}
