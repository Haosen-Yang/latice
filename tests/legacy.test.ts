import { expect, test } from 'vitest'
import CFB from 'cfb'
import { parseLegacy } from '../src/legacy'

function file(name: string, streams: Record<string, Buffer>) {
  const cfb = CFB.utils.cfb_new()
  for (const [path, bytes] of Object.entries(streams)) CFB.utils.cfb_add(cfb, path, bytes)
  const bytes = CFB.write(cfb, { type: 'buffer' })
  return new File([bytes], name)
}

function doc(encrypted = false) {
  const word = Buffer.alloc(4096)
  const text = '中文正文\r\x13 HYPERLINK "secret" \x14链接\x15\r'
  const latin = 'Test <script> & text\r'
  word.writeUInt16LE(0xa5ec)
  word.writeUInt16LE(0xc1, 2)
  word.writeUInt16LE(encrypted ? 0x300 : 0x200, 10)
  word.writeUInt32LE(text.length + latin.length, 0x4c)
  word.write(text + '不应读取页眉', 2200, 'utf16le')
  word.write(latin, 2048, 'latin1')
  const table = Buffer.alloc(37)
  word.writeUInt32LE(table.length, 0x1a6)
  table.set([1, 1, 0, 0, 2])
  table.writeUInt32LE(28, 5)
  table.writeUInt32LE(latin.length, 13)
  table.writeUInt32LE(latin.length + text.length + 6, 17)
  table.writeUInt32LE(0x40000000 + 2048 * 2, 23)
  table.writeUInt32LE(2200, 31)
  return file('样例.DOC', { WordDocument: word, '1Table': table })
}

function record(type: number, data: Buffer, flags = 0) {
  const header = Buffer.alloc(8)
  header.writeUInt16LE(flags)
  header.writeUInt16LE(type, 2)
  header.writeUInt32LE(data.length, 4)
  return Buffer.concat([header, data])
}

function ppt() {
  const ref = (n: number) => record(1011, Buffer.from([n, ...Array(19).fill(0)]))
  const list = record(
    4080,
    Buffer.concat([
      ref(3),
      record(4000, Buffer.from('第一页\r<script>', 'utf16le')),
      ref(2),
      record(4008, Buffer.from('Second slide')),
    ]),
    15,
  )
  const document = record(
    1000,
    Buffer.concat([record(4080, Buffer.concat([ref(3), record(4008, Buffer.from('Master'))]), 31), list]),
    15,
  )
  const slide = (text: string) =>
    record(
      1006,
      record(1036, record(0xf004, record(0xf00d, record(4000, Buffer.from(text, 'utf16le'))), 15), 15),
      15,
    )
  const two = slide('第二页正文')
  const three = slide('旧版本')
  const objects = Buffer.concat([document, two, three])
  const directory = Buffer.alloc(16)
  directory.writeUInt32LE(0x300001)
  directory.writeUInt32LE(document.length, 8)
  directory.writeUInt32LE(document.length + two.length, 12)
  const edit = (previous: number, index: number) => {
    const data = Buffer.alloc(28)
    data.writeUInt32LE(previous, 8)
    data.writeUInt32LE(index, 12)
    data.writeUInt32LE(1, 16)
    return record(4085, data)
  }
  const first = Buffer.concat([objects, record(6002, directory)])
  const original = Buffer.concat([first, edit(0, objects.length)])
  const update = Buffer.concat([original, slide('新增文本框')])
  const updatedIndex = Buffer.alloc(8)
  updatedIndex.writeUInt32LE(0x100003)
  updatedIndex.writeUInt32LE(original.length, 4)
  const latest = Buffer.concat([update, record(6002, updatedIndex)])
  const user = Buffer.alloc(24)
  user.writeUInt32LE(0xe391c05f, 4)
  user.writeUInt32LE(latest.length, 8)
  return file('演示.ppt', {
    'PowerPoint Document': Buffer.concat([latest, edit(first.length, update.length)]),
    'Current User': record(4086, user),
  })
}

test('DOC 读取混合压缩文本与中文正文，转义标签，忽略页眉和域指令', async () => {
  const result = await parseLegacy(doc())
  expect(result.title).toBe('样例')
  expect(result.layout).toBe('flow')
  expect(result.chapters[0].html).toBe('<p>Test &lt;script&gt; &amp; text</p><p>中文正文</p><p>链接</p>')
})

test('PPT 依照展示顺序读取大纲和最新版文本框，跳过母版和已替换的页', async () => {
  const result = await parseLegacy(ppt())
  expect(result.layout).toBe('slides')
  expect(result.chapters.map((x) => x.html)).toEqual([
    '<h2>第一页</h2><p>&lt;script&gt;</p><p>新增文本框</p>',
    '<h2>Second slide</h2><p>第二页正文</p>',
  ])
})

test('拒绝加密文件和伪装为旧版 Office 文件的内容', async () => {
  await expect(parseLegacy(doc(true))).rejects.toThrow('加密')
  await expect(parseLegacy(new File(['<script>'], 'test.ppt'))).rejects.toThrow('无法读取')
})
