// @vitest-environment jsdom
import { it, expect } from 'vitest'
import { sources, type Reading } from '../src/ai/sources'
import { evidenceCheck, planTrace, traceScore, wantsSearch } from '../src/ai/traces'

function book() {
  const chapters = ['黄帝渡河，精卫衔木。', '丙', '丁', '戊', '己', '庚', '前情。精卫后来的秘密', '结局'].map(
    (html, i) => ({ html, title: '第' + i + '章' }),
  )
  return {
    book: { title: '甲', id: 'a' },
    content: { doc: { chapters } },
    at: { chapter: 6, ratio: 0, percent: 0.7 },
    readEnd: 3,
  } as Reading
}
it('找到很早的人名和可返回的原文，不把下一屏或下一章交给模型', async () => {
  const shelf = sources([book()], 'through', false, new AbortController().signal)
  const result = await shelf.initial(false, '精卫第一次出现在哪里？')
  expect(JSON.stringify(result)).toContain('精卫衔木')
  expect(JSON.stringify(result)).not.toMatch(/秘密|结局/)
  expect(shelf.passages.find((s) => s.at.chapter === 0)).toMatchObject({ offset: 5, quote: '精卫衔木。' })
})
it('主题召回、代词追问和生僻字不依赖联网', () => {
  expect(traceScore('深夜他想念故园', planTrace('之前有过思乡的描写吗', '')).score).toBeGreaterThan(0)
  expect(traceScore('他叫子期', planTrace('他为什么这么做', '', '子期是谁')).at).toBe(2)
  expect(traceScore('曾有𠮷', planTrace('𠮷第一次出现', '')).at).toBe(2)
  expect(wantsSearch('史实准确吗')).toBe(true)
  expect(wantsSearch('不要联网查史实')).toBe(false)
})
it('仅提示编号与逐字引语不一致，不把来源存在等同事实正确', () => {
  expect(evidenceCheck('「山脊之上有积雪」[1]', ['山脊之上有积雪'], [])).toEqual([])
  expect(evidenceCheck('「山脊之上有积雪」[1] [网2]', ['海水退去'], [])).toHaveLength(2)
})
