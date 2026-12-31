import { afterEach, describe, expect, it, vi } from 'vitest'
import { columnRuns, prepareColumns } from '../src/column-runs'

const long = Array.from(
  { length: 5200 },
  (_, i) => '<p>第' + (i + 1) + '段，淼、𠮷与<ruby>行<rt>háng</rt></ruby>。</p>',
).join('')

describe('long chapter pagination', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('keeps every codepoint and paragraph, including ruby and non-BMP characters', () => {
    const groups = columnRuns(long)
    expect(groups.match(/<section /g)!.length).toBeGreaterThan(5)
    expect(groups.replace(/<section data-column-run="">|<\/section>/g, '')).toBe(long)
    expect(groups).not.toContain('<section data-column-run=""></section>')
  })

  it('never breaks up short chapters, tables or publisher sections', () => {
    for (const content of [
      '<p>山海经</p>',
      long + '<table></table>',
      '<div>' + long + '</div>',
      '<div lang="zh-Hant" data-book-id="title">' + long + '</div>',
      '<div lang="zh-Hant">' + long + '<img src="local"></div>',
    ])
      expect(columnRuns(content)).toBe(content)
  })

  it('keeps a neutral EPUB language wrapper and every paragraph in long sections', () => {
    const groups = columnRuns('<div lang="zh-Hant">' + long + '</div>')
    const runs = groups.match(/<section data-column-run=""><div lang="zh-Hant">/g)!
    expect(runs.length).toBeGreaterThan(5)
    expect(groups.replace(/<section data-column-run=""><div lang="zh-Hant">|<\/div><\/section>/g, '')).toBe(
      long,
    )
  })

  it('can finish the pending layout once before a jump, without losing a page or leaving callbacks', () => {
    class Element {
      dataset: Record<string, string> = {}
      children = [1, 2, 3].map((n) => ({
        hasAttribute: (key: string) => key === 'data-column-run',
        style: { marginRight: '' },
        scrollWidth: n * 352 - 32,
        hidden: false,
      }))
      firstElementChild = this.children[0]
    }
    vi.stubGlobal('HTMLElement', Element)
    const listeners = new Set<string>()
    vi.stubGlobal('window', {
      addEventListener: (e: string) => listeners.add(e),
      removeEventListener: (e: string) => listeners.delete(e),
      setTimeout: () => 1234,
    })
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('clearTimeout', vi.fn())
    const article = new Element()
    const flow = { firstElementChild: article, clientWidth: 320 } as unknown as HTMLElement
    const update = vi.fn()
    const runs = prepareColumns(flow, true, update, () => false)!
    expect(runs.pending()).toBe(true)
    expect(article.children.map((p) => p.hidden)).toEqual([false, true, true])
    runs.finish()
    runs.finish()
    expect(runs.pending()).toBe(false)
    expect(update).toHaveBeenCalledTimes(1)
    expect(article.children.every((p) => !p.hidden)).toBe(true)
    expect(article.children.map((p) => p.style.marginRight)).toEqual(['32px', '384px', '704px'])
    expect(listeners.size).toBe(0)
    runs.dispose()
    expect(article.dataset.columnRuns).toBeUndefined()

    // Reflow can reuse these nodes after their first margins were measured.
    article.children[0].scrollWidth = 2 * 352 - 32
    const resized = prepareColumns(flow, true, update, () => false)!
    expect(resized.pending()).toBe(true)
    expect(article.children.map((p) => p.hidden)).toEqual([false, true, true])
    expect(article.children[0].style.marginRight).toBe('384px')
    resized.dispose()
    expect(article.children.every((p) => !p.hidden)).toBe(true)
    expect(listeners.size).toBe(0)
  })
})
