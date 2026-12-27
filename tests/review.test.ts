import { describe, expect, it } from 'vitest'
import { noteTags, nextSchedule, reviewText, hasCard } from '../src/notes/review'
import type { Entry } from '../src/notes/review'

describe('笔记复习', () => {
  it('识别中英标签、全角井号并在单条笔记内去重', () => {
    expect(noteTags('#语文，＃唐诗 #English #english #tag_2 #test-x\n#语文')).toEqual([
      '语文',
      '唐诗',
      'english',
      'tag_2',
      'test-x',
    ])
    expect(noteTags('C#语言 https://example.org/#hash # 华章')).toEqual([])
  })
  it('问答卡先展示问题，答案和原文在背面', () => {
    const card = reviewText({ note: '问　为什么？\n答　第一项\n第二项', quote: '原文' })
    expect(card).toEqual({ front: '为什么？', answer: '第一项\n第二项', source: '原文' })
    expect(reviewText({ note: '问：谁\n答：他', quote: '' }).answer).toBe('他')
  })
  it('从单行摘录、多行笔记和批注提取提示，排除空书签', () => {
    expect(reviewText({ note: '', quote: '海上生明月，天涯共此时。' }).front).toBe('海上生明月，…')
    expect(reviewText({ note: '题目\n解答', quote: '' }).front).toBe('题目')
    expect(reviewText({ note: '批注', quote: '正文' }).front).toBe('正文')
    expect(reviewText({ note: '好', quote: '' }).front).not.toContain('好')
    expect(hasCard({ mark: { note: '', quote: '' } } as Entry)).toBe(false)
  })
  it('下次复习按本地日期计算，重来后从第一档开始', () => {
    const late = new Date(2028, 1, 28, 23, 56)
    expect(nextSchedule(0, true, late)).toEqual({ level: 1, due: new Date(2028, 1, 29).getTime() })
    expect(nextSchedule(1, true, late).due).toBe(new Date(2028, 2, 2).getTime())
    expect(nextSchedule(3, false, late)).toEqual({ level: 0, due: 0 })
    expect(nextSchedule(6, true, late).level).toBe(6)
  })
})
