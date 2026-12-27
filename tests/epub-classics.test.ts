// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { openMobileEpub } from '../src/formats/lazy-epub'
import { largeEpub } from '../src/formats/epub-archive'
import { plainChapter } from '../src/formats/epub-prose'

function sample(html: string, style = '', metadata = '', extras: Record<string, string> = {}) {
  const raw = {
    'META-INF/container.xml': '<container><rootfile full-path="OPS/book.opf"/></container>',
    'OPS/book.opf':
      '<package><metadata>' +
      metadata +
      '</metadata><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>',
    'OPS/a.xhtml': html,
    'OPS/a.css': style,
    ...extras,
  }
  const files = Object.fromEntries(Object.entries(raw).map(([path, value]) => [path, strToU8(value)]))
  const chapter = openMobileEpub(files, '样本').chapters[0]
  const root = document.createElement('div')
  root.innerHTML = chapter.html
  return { chapter, root }
}
it('keeps each ruby track, explicit line break and selection offsets', () => {
  const { root } = sample(
    '<p>首<ruby id="rus"><rb>玄</rb><rb>鳥</rb><rtc><rt>xuán</rt><rt>niǎo</rt></rtc><rtc><rt rbspan="2">燕也</rt></rtc></ruby><span class="双行注">一名<br/>乙鳥</span>末</p>',
  )
  expect(root.textContent).toBe('首玄鳥xuánniǎo燕也一名乙鳥末')
  expect(root.querySelector('[data-book-id="rus"]')?.getAttribute('data-epub-style')).toContain('ruby-grid')
  expect(root.querySelectorAll('[data-epub-style~="ruby-base"]')).toHaveLength(2)
  expect(root.querySelectorAll('[data-epub-style~="ruby-first"]')).toHaveLength(2)
  expect(root.querySelector('[data-epub-style~="ruby-span-2"]')?.textContent).toBe('燕也')
  expect(root.querySelectorAll('[data-epub-style~="gloss-lines"] br')).toHaveLength(1)
})
it('uses reading text only for titles and preserves hanging notes and line controls', () => {
  const { root, chapter } = sample(
    '<link rel="stylesheet" href="a.css"><h2>第<ruby>一<rp>（</rp><rt>yi</rt><rp>）</rp></ruby>回</h2><p>旧注<span>天干地支</span><span>题文无关文字此处仍应断行</span></p>',
    'p{margin:1em 0 2em 3em;text-indent:-2em;page-break-after:avoid;orphans:2} span{white-space:nowrap}',
  )
  expect(chapter.title).toBe('第一回')
  expect(root.querySelector('h2')?.textContent).toBe('第一（yi）回')
  const node = root.querySelector('p')!
  for (const v of ['start=3', 'after=2', 'before=1', 'indent=-2', 'orphans=2'])
    expect(node.dataset.epubDetail).toContain(v)
  expect(node.dataset.epubStyle).toContain('keep-next')
  expect(root.querySelectorAll('[data-epub-style~="compact-run"]')).toHaveLength(1)
})
it('honours horizontal overrides, language, local imports and screen rules without leakage', () => {
  const css =
    '@charset "utf-8";@namespace xhtml url("http://www.w3.org/1999/xhtml");@import url("spring notes.css") screen; @media print{p{color:red}} @media screen{html.old body.shelf{writing-mode:tb-rl} xhtml|p{color:#214455;widows:3}} @page{size:A4}'
  const { chapter, root } = sample(
    '<html class="old" xml:lang="zh-Hant"><head><link rel="stylesheet" href="a.css"/></head><body class="shelf"><p>山川</p></body></html>',
    css,
    '',
    { 'OPS/spring notes.css': 'p{font-style:italic}' },
  )
  expect(chapter.writing).toBe('vertical-rl')
  expect(root.firstElementChild?.getAttribute('lang')).toBe('zh-Hant')
  expect(root.querySelector('p')?.dataset.epubStyle).toBe('italic')
  expect(root.querySelector('p')?.dataset.epubDetail).toContain('widows=3')
  expect(root.querySelector('p')?.dataset.epubColor).toBe('#214455')
  expect(chapter.html).not.toMatch(/w3\.org|spring notes|@page|url\(/)
  const hint = '<meta name="primary-writing-mode" content="vertical-lr"/>'
  expect(sample('<p>卷首</p>', '', hint).chapter.writing).toBe('vertical-lr')
  expect(
    sample('<html style="writing-mode:horizontal-tb"><p>卷首</p></html>', '', hint).chapter.writing,
  ).toBeUndefined()
})
it('keeps stable cached selectors for large prose and excludes pseudo-dependent styles', () => {
  const body =
    '<link rel="stylesheet" href="a.css"><section>' +
    ('<p class="abc">行' + '天地'.repeat(1024) + '</p>').repeat(36) +
    '</section>'
  const { root } = sample(body, 'p.abc{color:#a10} p.abc:first-child{color:#123}')
  expect(root.querySelector('p')?.dataset.epubColor).toBe('#112233')
  expect(root.querySelector('p:last-child')?.getAttribute('data-epub-color')).toBe('#aa1100')
})
it('chooses a worker by expanded size, and generates only escaped plain paragraphs', () => {
  const chapter = '<h2>卷一</h2>\n<p>日月 > 星辰</p>\n' + '<p>' + '水'.repeat(32768) + '</p>'
  const zip = zipSync({ 'long.xhtml': strToU8(chapter.repeat(6)) })
  expect(zip.length).toBeLessThan(96 * 1024)
  expect(largeEpub(zip)).toBe(true)
  expect(largeEpub(zipSync({ 'tiny.xhtml': strToU8('小书') }))).toBe(false)
  const read = vi.spyOn(DOMImplementation.prototype, 'createHTMLDocument')
  try {
    const { chapter: stored } = sample(chapter)
    expect(stored.title).toBe('卷一')
    expect(stored.html).toContain('<p>日月 &gt; 星辰</p>')
    expect(read).not.toHaveBeenCalled()
  } finally {
    read.mockRestore()
  }
  for (const unsafe of [
    '<script>boom()</script>',
    '<p onclick="boom()">内容</p>',
    '<div>正文</div>',
    '<h1>标题</h2>',
    '<p>&amp;</p>',
  ])
    expect(plainChapter(chapter + unsafe)).toBeUndefined()
})
