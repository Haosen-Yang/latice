import { describe, expect, it } from 'vitest'
import { formatText, noteLines, continueList, taskCounts } from '../src/notes/writingText'

describe('note writing', () => {
  it('retains source positions across mixed line endings, duplicate text and emoji', () => {
    const source = '📖\r\n- [ ] 原文\n- [X] 原文\r\n+ [ ] 讨论'
    const checks = [...noteLines(source)].filter((item) => item.checkbox !== undefined)
    expect(checks.map((item) => source[item.checkbox!])).toEqual([' ', 'X', ' '])
    expect(taskCounts(source)).toEqual({ done: 1, total: 3 })
  })
  it('does not turn code or links into tasks', () => {
    expect(
      taskCounts('```md\n- [x] 示例\n```\n[链接](url)\n- [x](url)\n- [ ] 正文\n~~~\n- [ ] 文本'),
    ).toEqual({ done: 0, total: 1 })
  })
  it('preserves text when toggling block formatting on several lines', () => {
    const source = '第一项\n第二项'
    const numbered = formatText(source, 0, source.length, 'numbered').insert
    expect(numbered).toBe('1. 第一项\n2. 第二项')
    expect(formatText(numbered, 0, numbered.length, 'numbered').insert).toBe(source)
    expect(formatText(numbered, 0, numbered.length, 'task').insert).toBe('- [ ] 第一项\n- [ ] 第二项')
  })
  it('keeps bold and italic independent for the same selection', () => {
    expect(formatText('**计划**', 2, 4, 'italic').insert).toBe('*计划*')
    expect(formatText('***计划***', 3, 5, 'italic').insert).toBe('计划')
  })
  it('resets task state and increments number on list continuation', () => {
    expect(continueList('- [x] OK', 8)?.insert).toBe('\n- [ ] ')
    expect(continueList('  19. OK', 8)?.insert).toBe('\n  20. ')
    expect(continueList('- [ ] ', 6)).toMatchObject({ from: 0, to: 6, insert: '' })
    expect(continueList('普通文本', 4)).toBeUndefined()
    expect(continueList('```\n- 示例', 8)).toBeUndefined()
    expect(continueList('7. [x] OK', 9)?.insert).toBe('\n8. [ ] ')
  })
})
