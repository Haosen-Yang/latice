import { describe, it, expect } from 'vitest'
import { lines } from '../src/spoken'

describe('朗读分句', () => {
  it('保留行尾、引号、英文小数和中英文标点', () => {
    const result = lines('  第一行\n“你好！”她说。It is 2.5. OK?  \n')
    expect(result.map((line) => line.text)).toEqual(['第一行', '“你好！”', '她说。', 'It is 2.5.', 'OK?'])
  })
  it('长句分段不丢字，不拆代理对', () => {
    const original = '雨'.repeat(134) + '🌿' + '水'.repeat(358)
    const parts = lines(original)
    expect(parts.map((p) => p.text).join('')).toBe(original)
    expect(parts.every((p) => p.text.length < 140 && !/[\uD800-\uDBFF]$/.test(p.text))).toBe(true)
  })
})
