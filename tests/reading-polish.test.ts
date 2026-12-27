// @vitest-environment jsdom
import { it, expect } from 'vitest'
import { strToU8 } from 'fflate'
import { publisherInk } from '../src/formats/epub-ink'
import { readableInk } from '../src/BookArticle'
import { openComic } from '../src/formats/ebooks'
import { openMobileEpub } from '../src/formats/lazy-epub'
import { releasedPage } from '../src/page-turn'

it('preserves authored colour runs without trusting style or forged attributes', () => {
  const book = openMobileEpub(
    {
      'META-INF/container.xml': strToU8('<container><rootfile full-path="content.opf"/></container>'),
      'content.opf': strToU8(
        '<package><manifest><item id="p" href="p.xhtml"/></manifest><spine><itemref idref="p"/></spine></package>',
      ),
      'p.xhtml': strToU8(
        '<html><head><link rel="stylesheet" href="book.css"/></head><body><p class="line"><span>海</span><em style="color:#357">天</em><font color="maroon">云</font><b data-epub-color="#aabbcc" style="background:url(https://outside.invalid/)">雨</b></p></body></html>',
      ),
      'book.css': strToU8('p.line > span {color:#2762a2} em {color:green} b{color:var(--unknown)}'),
    },
    '诗行',
  )
  const html = book.chapters[0].html
  for (const ink of ['#2762a2', '#335577', '#800000']) expect(html).toContain('data-epub-color="' + ink + '"')
  expect(html).not.toMatch(/aabbcc|https:|style="color|--unknown/)
  const el = document.createElement('article')
  el.innerHTML = html
  expect(el.textContent).toBe('海天云雨')
})

it('keeps readable hues, adjusts dark ink for night, and rejects unsafe or neutral values', () => {
  expect(publisherInk('#e53')).toBe('#ee5533')
  for (const v of ['#777', '#ffeeaa00', 'currentColor', 'url(http://outside)', 'white'])
    expect(publisherInk(v)).toBe('')
  expect(readableInk('#273f8d', '#ffffff')).toBe('#273f8d')
  const night = readableInk('#273f8d', '#101010')
  expect(night).not.toBe('#273f8d')
  expect(readableInk(night, '#101010')).toBe(night)
})

it('cancels a slow pull-back, including after a pause, in both directions', () => {
  for (const sign of [-1, 1]) {
    expect(releasedPage(95 * sign, 7, 0, 360, 210 * sign)).toBe(0)
    expect(releasedPage(120 * sign, 0, 0.15 * sign, 360, 175 * sign)).toBe(sign)
    expect(releasedPage(91 * sign, 5, 0, 360, -210 * sign)).toBe(sign)
  }
})

it('decodes only requested comic pages in natural order, including after eviction', () => {
  const bytes = (i: number) => new Uint8Array([i])
  const doc = openComic(
    { '10.png': bytes(10), '1.png': bytes(1), '2.png': bytes(2), '5.png': bytes(5) },
    '图集',
  )
  expect(doc.layout).toBe('slides')
  expect(doc.chapters.map((c) => Object.getOwnPropertyDescriptor(c, 'html')?.get)).toSatisfy(
    (all: unknown[]) => all.every(Boolean),
  )
  for (const [n, value] of [1, 2, 5, 10].entries())
    expect(doc.chapters[n].html).toContain('base64,' + btoa(String.fromCharCode(value)))
  expect(doc.chapters[0].html).toContain('base64,AQ==')
})
