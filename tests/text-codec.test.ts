import { expect, it } from 'vitest'
import { decodeText, autoText } from '../src/formats/text'
import { detectPlain } from '../src/formats/text-codec'
const legacy = [
  [
    'big5',
    '第一章　風起。這是一段繁體中文小說，臺灣讀者。',
    'ssSkQLO5oUCtt7BfoUOzb6xPpECsccFjxemkpKTlpHC7oaFBu0/GV8WqqsyhQw==',
  ],
  ['big5', '中文', 'pKSk5Q=='],
  [
    'gb18030',
    '第一章 山海经 中文简体字。古人曰，山高水长。',
    'tdrSu9XCIMm9uqO+rSDW0M7EvPLM5dfWoaO5xcjL1LujrMm9uN/LrrOkoaM=',
  ],
  ['gb18030', '中文', '1tDOxA=='],
  [
    'shift_jis',
    '第一章　これは日本語の小説です。読書を始めましょう。',
    'keaI6o/NgUCCsYLqgs2T+pZ7jOqCzI+skOCCxYK3gUKTx4+RgvCOboLfgtyCtYLlgqSBQg==',
  ],
  ['windows-1252', 'Café déjà vu – l’été', 'Q2Fm6SBk6WrgIHZ1IJYgbJLpdOk='],
  ['utf-16le', '第一章 山海经\r\n天边。', 'LHsATuB6IABxXHdtz34NAAoAKVm5jwIw'],
  ['utf-16be', '第一章 山海经\r\n天边。', 'eyxOAHrgACBccW13fs8ADQAKWSmPuTAC'],
  ['utf-16le', 'chapter one: 新书', 'YwBoAGEAcAB0AGUAcgAgAG8AbgBlADoAIACwZWZO'],
]
it.each(legacy)('无 BOM 的 %s 预览、导入保持一致，混合多语种保留原文 %s', (name, text, encoded) => {
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
  expect(detectPlain(bytes)).toBe(name)
  expect(decodeText(bytes)).toBe(text)
  expect(decodeText(bytes, autoText, true)).toBe(text)
})
it('UTF-8 优先，截断的预览也不丢弃前文', () => {
  const text = '𠮷，淼。誠實な人。Earth. '.repeat(101)
  const utf8 = new TextEncoder().encode(text + '𠀀')
  expect(decodeText(utf8.subarray(0, utf8.length - 1), autoText, true)).toBe(text)
  const bytes = Uint8Array.from([...utf8, 0xff])
  expect(decodeText(bytes)).toBe(text + '𠀀�')
  expect(decodeText(new TextEncoder().encode('纯文本 <meta charset="big5"> 例子'))).toContain('例子')
})
