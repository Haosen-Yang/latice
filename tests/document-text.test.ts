import { it, expect } from 'vitest'
import { TextHistory, findText, replaceText, splitTitle, joinTitle } from '../src/notes/documentText'
it('round trips existing notes and does not give tasks a duplicate heading', () => {
  for (const [s, label] of [
    ['标题\n\n正文', '标题'],
    ['单行', '单行'],
    ['- [ ] 看书\n- [x] 吃饭', '待办清单'],
    ['## 书名\n作者', '书名'],
  ]) {
    expect(joinTitle(splitTitle(s, label))).toBe(s)
  }
  expect(splitTitle('标题\n\n正文', '标题').title).toBe('标题')
  expect(joinTitle({ title: '  标题 ', note: '  正文 ' })).toBe('标题\n  正文')
})
it('finds literal phrases without changing indices or interpreting replacement characters', () => {
  const source = 'İab+ [Ab+] 🙋‍♀️ ab+'
  const matches = findText(source, 'ab+')
  expect(matches.length).toBe(3)
  expect(replaceText(source, matches, '$1')).toBe('İ$1 [$1] 🙋‍♀️ $1')
  expect(findText(source, '[Ab+]').length).toBe(1)
  expect(findText(source, '')).toEqual([])
})
it('coalesces typing, splits by field and action, supports redo and branching', () => {
  const h = new TextHistory()
  h.record({ note: '' }, 'note', 'a', 1, 0)
  h.record({ note: 'a' }, 'note', 'ab', 2, 112)
  h.record({ note: 'ab' }, 'title', 'title', 5, 121)
  h.record({ title: 'title', note: 'ab' }, 'note', '**ab**')
  expect(h.past).toHaveLength(3)
  const before = h.step({ title: 'title', note: '**ab**' })!
  expect(before.note).toBe('ab')
  expect(h.step(before, true)?.note).toBe('**ab**')
  h.step({ title: 'title', note: '**ab**' })
  h.record(before, 'title', 'draft')
  expect(h.future).toHaveLength(0)
})
