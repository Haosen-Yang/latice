import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  beginText,
  endText,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  TextRenderingMode,
} from 'pdf-lib'
import { runs, decodeImage, imageBox, waitFrame, type PrintPart, type ParagraphStyle } from './note-document'
import { parseFormula, type Formula, type Table } from './study-blocks'

const W = 595,
  H = 842,
  M = 47,
  B = H - M,
  inner = W - 2 * M
const ink = '#232932',
  mist = '#64727F'
const hex = (n: number) => n.toString(16).padStart(4, '0')
const utf16 = (s: string) =>
  s
    .split('')
    .map((ch) => hex(ch.charCodeAt(0)))
    .join('')

// The visible layer uses the same system fonts as the notebook, including
// device-specific CJK fallback. A parallel Unicode layer makes text selectable
// without copying a platform font or bundling a second CJK font in the app.
function textLayer(doc: PDFDocument) {
  const chars = new Map<string, number>()
  const ref = doc.context.nextRef(),
    name = PDFName.of('Text')
  let line: string[] = []
  const ids = (s: string) =>
    Array.from(s, (c) => {
      if (!chars.has(c) && chars.size < 65534) chars.set(c, chars.size + 1)
      return hex(chars.get(c) ?? 0)
    }).join('')
  function mark(s: string, x: number, y: number, w: number, size: number) {
    if (!s.trim()) return
    line.push(ids(s), String(x), String(y), String(w), String(size))
  }
  function page(target: ReturnType<PDFDocument['addPage']>) {
    if (!line.length) return
    target.node.setFontDictionary(name, ref)
    target.pushOperators(beginText(), setTextRenderingMode(TextRenderingMode.Invisible))
    for (let i = 0; i < line.length; i += 5) {
      const text = line[i],
        x = Number(line[i + 1]),
        y = Number(line[i + 2]),
        w = Number(line[i + 3]),
        size = Number(line[i + 4])
      const scale = w / ((size * text.length) / 4) || 1
      target.pushOperators(
        setFontAndSize(name, size),
        setTextMatrix(scale, 0, 0, 1, x, H - y),
        showText(PDFHexString.of(text)),
      )
    }
    target.pushOperators(endText())
    line = []
  }
  function finish() {
    const codes = Array.from(chars, ([s, i]) => '<' + hex(i) + '> <' + utf16(s) + '>')
    let map =
      '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Latice-UTF16 def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n'
    for (let i = 0; i < codes.length; i += 100) {
      const entries = codes.slice(i, i + 100)
      map += entries.length + ' beginbfchar\n' + entries.join('\n') + '\nendbfchar\n'
    }
    map += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n'
    const context = doc.context
    const descriptor = context.register(
      context.obj({
        Type: 'FontDescriptor',
        FontName: 'LaticeText',
        FontBBox: [0, -220, 1000, 880],
        Ascent: 880,
        Descent: -220,
        CapHeight: 720,
        ItalicAngle: 0,
        StemV: 80,
        Flags: 4,
      }),
    )
    const font = context.register(
      context.obj({
        Type: 'Font',
        Subtype: 'CIDFontType2',
        BaseFont: 'LaticeText',
        DW: 1000,
        FontDescriptor: descriptor,
        CIDToGIDMap: 'Identity',
        CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 },
      }),
    )
    context.assign(
      ref,
      context.obj({
        Type: 'Font',
        Subtype: 'Type0',
        BaseFont: 'LaticeText',
        Encoding: 'Identity-H',
        DescendantFonts: [font],
        ToUnicode: context.register(context.flateStream(map)),
      }),
    )
  }
  return { mark, page, finish }
}

type Box = { w: number; up: number; down: number; draw: (x: number, y: number) => void }
const font = (size: number, bold = false, style = '') =>
  (style === '*' || style === '***' ? 'italic ' : '') +
  (bold || style.startsWith('**') ? '600 ' : '400 ') +
  size +
  'px ' +
  (style === '`'
    ? 'monospace'
    : style === 'math'
      ? '"Cambria Math",serif'
      : 'system-ui,"Noto Sans SC","Latice Han Sans","Latice Han Extended",sans-serif')
function equation(ctx: CanvasRenderingContext2D, node: Formula, size: number): Box {
  const small = Math.max(5, size * 0.75)
  const box = (node: Formula, k = size) => equation(ctx, node, k)
  if (node.type === 'text') {
    const face = font(size, false, 'math')
    ctx.font = face
    return {
      w: ctx.measureText(node.value).width,
      up: size * 0.86,
      down: size * 0.24,
      draw: (x, y) => {
        ctx.font = face
        ctx.fillText(node.value, x, y)
      },
    }
  }
  if (node.type === 'row') {
    const list = node.items.map((n) => box(n))
    return {
      w: list.reduce((v, b) => v + b.w, 0),
      up: Math.max(0, ...list.map((b) => b.up)),
      down: Math.max(0, ...list.map((b) => b.down)),
      draw: (x, y) => {
        for (const item of list) {
          item.draw(x, y)
          x += item.w
        }
      },
    }
  }
  if (node.type === 'frac') {
    const num = box(node.num, small),
      den = box(node.den, small)
    const w = Math.max(num.w, den.w) + 5,
      mid = size * 0.28
    return {
      w,
      up: num.up + num.down + mid + 1.6,
      down: den.up + den.down - mid + 1.6,
      draw: (x, y) => {
        ctx.fillRect(x + 0.6, y - mid - 0.35, w - 1.2, 0.7)
        num.draw(x + (w - num.w) / 2, y - mid - num.down - 1.4)
        den.draw(x + (w - den.w) / 2, y - mid + den.up + 1.4)
      },
    }
  }
  if (node.type === 'root') {
    const body = box(node.body),
      w = size * 0.69
    return {
      w: body.w + w + 3,
      up: body.up + 2.2,
      down: body.down,
      draw: (x, y) => {
        ctx.save()
        ctx.lineWidth = 0.85
        ctx.strokeStyle = ctx.fillStyle
        ctx.beginPath()
        ctx.moveTo(x, y - size * 0.2)
        ctx.lineTo(x + w * 0.22, y - size * 0.34)
        ctx.lineTo(x + w * 0.54, y + body.down * 0.7)
        ctx.lineTo(x + w, y - body.up - 1.4)
        ctx.lineTo(x + w + body.w + 2, y - body.up - 1.4)
        ctx.stroke()
        ctx.restore()
        body.draw(x + w + 1, y)
      },
    }
  }
  const base = box(node.base),
    sup = node.sup && box(node.sup, small),
    sub = node.sub && box(node.sub, small)
  return {
    w: base.w + Math.max(sup?.w ?? 0, sub?.w ?? 0),
    up: Math.max(base.up, sup ? sup.up + size * 0.5 : 0),
    down: Math.max(base.down, sub ? sub.down + size * 0.32 : 0),
    draw: (x, y) => {
      base.draw(x, y)
      sup?.draw(x + base.w, y - size * 0.5)
      sub?.draw(x + base.w, y + size * 0.32)
    },
  }
}

type Chunk = Box & { text: string }
type Line = { chunks: Chunk[]; w: number; up: number; h: number }
function layout(
  ctx: CanvasRenderingContext2D,
  text: string,
  max: number,
  size: number,
  bold: boolean,
  plain: boolean,
  code = false,
) {
  const list: Line[] = []
  let chunks: Chunk[] = [],
    w = 0
  function flush() {
    const up = Math.max(size, ...chunks.map((t) => t.up + 2))
    const h = up + Math.max(size * 0.5, ...chunks.map((t) => t.down + 3))
    list.push({ chunks, w, up, h })
    chunks = []
    w = 0
  }
  function append(chunk: Chunk) {
    if (w + chunk.w > max && w) flush()
    w += chunk.w
    chunks.push(chunk)
  }
  for (const run of runs(text, plain)) {
    if (run.style === 'math') {
      const obj = equation(ctx, parseFormula(run.text), size * 1.13)
      const k = Math.min(1, max / Math.max(0.1, obj.w))
      append({
        text: run.text,
        up: obj.up * k,
        down: obj.down * k,
        w: obj.w * k,
        draw: (x, y) => {
          ctx.save()
          ctx.translate(x, y)
          ctx.scale(k, k)
          obj.draw(0, 0)
          ctx.restore()
        },
      })
      continue
    }
    const face = font(size, bold, code ? '`' : run.style)
    ctx.font = face
    function write(s: string) {
      const width = ctx.measureText(s).width
      append({
        text: s,
        w: width,
        up: size * 0.85,
        down: size * 0.25,
        draw: (x, y) => {
          ctx.font = face
          if (run.style === '==') {
            ctx.save()
            ctx.fillStyle = '#fff0a1'
            ctx.fillRect(x, y - size, width, size * 1.2)
            ctx.restore()
          }
          ctx.fillText(s, x, y)
          if (run.style === '++' || run.style === '~~')
            ctx.fillRect(x, run.style === '++' ? y + 2 : y - size * 0.32, width, 0.7)
        },
      })
    }
    let row = ''
    for (const item of run.text.matchAll(/[a-zA-Z0-9][a-zA-Z0-9_'-]{0,48}|\P{M}\p{M}*|./gu)) {
      const part = item[0]
      if (ctx.measureText(row + part).width + w > max) {
        if (row) write(row)
        if (w) flush()
        row = ''
        if (ctx.measureText(part).width > max) {
          for (const ch of part) {
            if (row && ctx.measureText(row + ch).width > max) {
              write(row)
              flush()
              row = ''
            }
            row += ch
          }
          continue
        }
      }
      row += part
    }
    if (row) write(row)
  }
  if (chunks.length || !list.length) flush()
  return list
}
export async function pdfBytes(parts: AsyncIterable<PrintPart> | Iterable<PrintPart>) {
  const doc = await PDFDocument.create()
  const layer = textLayer(doc)
  const sheet = document.createElement('canvas')
  sheet.width = W * 2
  sheet.height = H * 2
  const ctx = sheet.getContext('2d', { alpha: false })!
  ctx.scale(2, 2)
  let y = M,
    count = 0
  function reset() {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = ink
    y = M
  }
  reset()
  async function next() {
    if (++count > 180) throw Error('超过 180 页，请分批导出 PDF。')
    ctx.fillStyle = mist
    ctx.font = font(10)
    ctx.fillText('latice', M, H - 22)
    ctx.fillText(String(count), W - M - 15, H - 22)
    const blob = await new Promise<Blob>((resolve, reject) =>
      sheet.toBlob(
        (file) => (file ? resolve(file) : reject(Error('无法生成 PDF 页面。'))),
        'image/jpeg',
        0.946,
      ),
    )
    const picture = await doc.embedJpg(await blob.arrayBuffer())
    const page = doc.addPage([W, H])
    page.drawImage(picture, { x: 0, y: 0, width: W, height: H })
    layer.page(page)
    reset()
    await waitFrame()
  }
  function draw(line: Line, x: number, top: number, size: number) {
    let left = x
    for (const item of line.chunks) {
      item.draw(left, top + line.up)
      left += item.w
    }
    layer.mark(line.chunks.map((t) => t.text).join(''), x, top + line.up, line.w, size)
  }
  async function paragraph(value: string, style: ParagraphStyle, plain: boolean) {
    const title = style === 'title',
      heading = style === 'heading',
      quote = style === 'quote',
      meta = style === 'meta',
      math = style === 'math'
    const size = title ? 20 : heading ? 16 : meta ? 10 : math ? 16 : 12.5
    const indent = quote ? 13 : 0
    const lines = layout(ctx, value, inner - indent, size, title || heading, plain, style === 'code')
    if (title && y > M) y += 11
    if ((title || heading) && y + lines[0].h + 42 > B) await next()
    for (const line of lines) {
      if (y + line.h > B) await next()
      ctx.fillStyle = quote || meta ? mist : ink
      if (quote) ctx.fillRect(M + 1, y, 1.45, line.h)
      draw(line, M + indent + (math ? (inner - line.w) / 2 : 0), y, size)
      y += line.h
    }
    y += title ? 2 : meta ? 10 : 6
  }
  async function table(data: Table) {
    // Split very wide tables into consecutive column ranges; a tall cell
    // is continued on the following page instead of shrinking the whole row.
    for (let c = 0; c < data.align.length; c += 6) {
      const cols = Math.min(data.align.length - c, 6)
      const width = inner / cols
      const size = cols < 5 ? 11.5 : 10
      for (const [index, values] of data.rows.entries()) {
        const cells = values.slice(c, c + cols).map((v) => layout(ctx, v, width - 14, size, !index, false))
        const n = Math.max(...cells.map((cell) => cell.length))
        let from = 0
        while (from < n) {
          let to = from,
            h = 10
          for (; to < n; to++) {
            const unit = Math.max(...cells.map((cell) => cell[to]?.h ?? 0))
            if (y + h + unit > B) break
            h += unit
          }
          if (to === from) {
            await next()
            continue
          }
          cells.forEach((lines, i) => {
            const x = M + i * width
            if (!index) {
              ctx.fillStyle = '#EDF1F4'
              ctx.fillRect(x, y, width, h)
            }
            ctx.strokeStyle = '#BBC6CE'
            ctx.lineWidth = 0.5
            ctx.strokeRect(x, y, width, h)
            ctx.fillStyle = ink
            let top = y + 5
            for (const line of lines.slice(from, to)) {
              const gap = width - 14 - line.w
              const align = data.align[c + i]
              draw(line, x + 7 + (align === 'left' ? 0 : align === 'center' ? gap / 2 : gap), top, size)
              top += line.h
            }
          })
          from = to
          y += h
          if (to < n) await next()
        }
      }
      y += 10
    }
  }
  let last = performance.now()
  try {
    const prepared = new Set<string>()
    for await (const part of parts) {
      if (part.kind !== 'image') {
        const text = part.kind === 'text' ? part.text : part.data.rows.flat().join('')
        const extra = (text.match(/[\u3400-\u4dbf\uf900-\ufaff\u{20000}-\u{3347f}]/gu) ?? []).filter(
          (c) => !prepared.has(c),
        )
        if (extra.length) {
          for (const c of extra) prepared.add(c)
          const sample = extra.join('')
          await Promise.allSettled(
            ['Latice Han Extended', 'Latice Han Sans'].map((face) =>
              document.fonts.load('16px "' + face + '"', sample),
            ),
          )
        }
      }
      if (part.kind === 'text') await paragraph(part.text, part.style, !!part.plain)
      else if (part.kind === 'table') await table(part.data)
      else {
        const image = await decodeImage(part.src)
        const box = imageBox(image, part.size, inner, B - M)
        if (y + box.height > B) await next()
        ctx.drawImage(image, (W - box.width) / 2, y, box.width, box.height)
        y += box.height + 10
        image.src = ''
      }
      if (performance.now() - last > 22) {
        await waitFrame()
        last = performance.now()
      }
    }
    if (y > M || !count) await next()
    layer.finish()
    return await doc.save({ objectsPerTick: 25 })
  } finally {
    sheet.width = sheet.height = 1
  }
}
