import { it, expect, vi, afterEach } from 'vitest'
import { readFile } from 'node:fs/promises'
import { candidates, lookupWords, around } from '../src/word-lookup'

afterEach(() => vi.unstubAllGlobals())
it('保留正在选读的单字和前后文，不从标点另一侧拼词', () => {
  const view = { before: '山岭。银', selection: '行', after: '开门' }
  expect(candidates(view, '行')).toContain('银行')
  expect(candidates(view, '行').some((w) => w.includes('岭'))).toBe(false)
  const root = { textContent: '𪊨之水，江河淼淼。', querySelector: () => null } as unknown as HTMLElement
  expect(around(root, 2, '之')).toEqual({ selection: '之', before: '𪊨', after: '水' })
  expect(around(root, 1, '之')).toEqual({ selection: '之', before: '', after: '' })
})
it('繁简通查，词语读音覆盖自动推读，释义不含 HTML', async () => {
  vi.stubGlobal('fetch', async (path: string) => ({
    ok: true,
    json: async () => JSON.parse(await readFile('public' + path, 'utf8')),
  }))
  for (const [word, sound] of [
    ['银行', 'yín háng'],
    ['朝三暮四', 'zhāo sān mù sì'],
    ['畫蛇添足', 'huà shé tiān zú'],
    ['音乐', 'yīn yuè'],
  ]) {
    const result = await lookupWords({ selection: word, before: '', after: '' }, word[0], () => 'wrong')
    expect(result.entry?.term).toBe(word)
    expect(result.entry?.sounds).toContain(sound)
    expect(result.entry?.senses.length).toBeGreaterThan(0)
    expect(result.entry?.senses.join()).not.toMatch(/<span|&mdash;|__NOTITLE/)
  }
  const result = await lookupWords({ selection: '𪊨', before: '', after: '' }, '𪊨', () => 'xyz')
  expect(result.entry).toBeUndefined()
})
