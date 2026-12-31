import { expect, it, vi } from 'vitest'
import type { Prefs } from '../src/Panels'
import { prepareChapter, progressiveText } from '../src/prepare-chapter'
import { primeGlyphs } from '../src/prime-glyphs'

vi.mock('../src/Panels', () => ({ fontFamily: () => 'serif' }))
vi.mock('../src/appearance', () => ({ localFamily: () => undefined }))
vi.mock('../src/prime-glyphs', () => ({ primeGlyphs: vi.fn() }))

it('primes just the first viewport when a long chapter opens at its start', () => {
  const text = '<p>千岩秀水。</p>'.repeat(7000)
  const signal = new AbortController().signal
  const prefs = { turnAxis: 'horizontal', weight: 400, size: 20 } as Prefs
  function mode(html: string, startAtTop = true, patch: Partial<Prefs> = {}) {
    prepareChapter(html, { ...prefs, ...patch }, signal, { startAtTop })
    return vi.mocked(primeGlyphs).mock.lastCall?.[4]
  }
  // The runs themselves own progressive rendering for these chapters.
  expect(progressiveText(text)).toBe(false)
  expect(mode(text)).toBe('preview')
  expect(mode(text, false)).toBe('full')
  expect(mode(text, true, { reverseSwipe: true })).toBe('full')
  expect(mode('<img src="cover"/>' + text)).toBe('full')
  expect(mode('<p>' + '山'.repeat(2000) + '</p>' + text)).toBe('full')
})
