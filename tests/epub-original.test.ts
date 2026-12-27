// @vitest-environment jsdom
import { it, expect } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { openMobileEpub } from '../src/formats/lazy-epub'
import { unpackEpub } from '../src/formats/epub-archive'
import { footnotePreview } from '../src/footnotes'

function sample(html: string, css: string = '', notes: string = '') {
  const files = {
    'META-INF/container.xml': '<container><rootfile full-path="OPS/book.opf"/></container>',
    'OPS/book.opf':
      '<package><manifest><item id="c" href="book.xhtml"/><item id="n" href="notes.xhtml"/></manifest><spine><itemref idref="c"/></spine></package>',
    'OPS/book.xhtml': '<html><head><link rel="stylesheet" href="style/main.css"/></head>' + html + '</html>',
    'OPS/style/main.css': '@import url(./base.css); @import "https://remote.invalid/foo.css"; ' + css,
    'OPS/style/base.css':
      '@font-face{font-family:"Ancient Book";src:url(https://outside.invalid/foo.woff2), url(../font/book.woff2) format("woff2");font-weight:600} body.ancient{font-family:"Ancient Book",serif;writing-mode:vertical-rl}',
    'OPS/font/book.woff2': 'wOF2mockfontbytes',
    'OPS/notes.xhtml': notes || '<p>注</p>',
  }
  const bytes = zipSync(
    Object.fromEntries(Object.entries(files).map(([name, value]) => [name, strToU8(value)])),
  )
  return openMobileEpub(unpackEpub(bytes), '例')
}
it('保留双行夹注、注音位置和原字，不误改普通小字或生成可执行样式', () => {
  const doc = sample(
    '<body><p>甲<span class="warichu">𪊨之水出焉</span><span class="夹注">古谓之水名也</span><small>小字</small><ruby class="anno">淼<rt>miǎo</rt></ruby><span class="jiazhu">' +
      '长注'.repeat(14) +
      '</span></p></body>',
    '.anno{-epub-ruby-position:after;ruby-align:space-around}',
  )
  const article = document.createElement('article')
  article.innerHTML = doc.chapters[0].html
  expect(article.querySelectorAll('[data-epub-style~="gloss-3"]')).toHaveLength(2)
  expect(article.querySelector('small')!.hasAttribute('data-epub-style')).toBe(false)
  expect(article.querySelector('ruby')!.dataset.epubStyle).toContain('ruby-under')
  expect(article.querySelector('ruby')!.dataset.epubStyle).toContain('ruby-space-around')
  expect(article.querySelector('span:last-child')!.getAttribute('data-epub-style')).toBe('gloss')
  expect(article.textContent).toContain('甲𪊨之水出焉古谓之水名也小字淼miǎo')
})
it('restores body direction, local font and ruby without replacing characters', () => {
  const doc = sample('<body class="ancient"><p>前<ruby>诗<rt>shī</rt></ruby>后</p></body>')
  expect(doc.chapters[0].writing).toBe('vertical-rl')
  expect(doc.resolveFont?.(0)[0]?.weight).toBe('600')
  const html = doc.chapters[0].html
  expect(html).toContain('face=0')
  expect(html).toContain('<ruby>诗<rt>shī</rt></ruby>')
  expect(html).not.toMatch(/woff|font-family|url\(|style=("|')https|remote|outside/i)
})
it('resolves nested selectors and specificity independently per property', () => {
  const doc = sample(
    '<body><section><p class="label mark" style="color:#833;text-indent:2em">首行</p><p class="label">说明</p></section></body>',
    'section > p.label.mark:first-child{color:teal !important;line-height:1.4;text-align:center;} .label{color:#2288ff;text-align:right} p + p.label{font-weight:600}',
  )
  const dom = document.createElement('section')
  dom.innerHTML = doc.chapters[0].html
  const [first, second] = dom.querySelectorAll('p')
  expect(first.dataset.epubColor).toBe('#008080')
  expect(first.dataset.epubDetail).toContain('line=1.4')
  expect(first.dataset.epubDetail).toContain('indent=2')
  expect(first.dataset.epubStyle).toBe('center')
  expect(second.dataset.epubStyle).toContain('bold')
  expect(second.dataset.epubColor).toBe('#2288ff')
})
it('strips forged details, pseudo content and remote font sources', () => {
  const html = sample(
    '<p class="txt" data-epub-detail="face=9" data-epub-root="yes">正文</p>',
    '@font-face{font-family:bad; src:url(//remote.invalid/leak.woff2)} p.txt{font-family:bad;position:fixed;line-height:url(http://example.invalid/)} p::before{content:"secret";color:red}',
  ).chapters[0].html
  expect(html).toBe('<p>正文</p>')
})
it('opens notes referenced by notes outside the spine and discards arbitrary links', () => {
  const doc = sample(
    '<p>文<a href="notes.xhtml#fn1">〔一〕</a></p>',
    '',
    '<aside id="fn1" role="doc-footnote"><p>原注<a href="#fn2" role="doc-noteref" onclick="bad()">[2]</a></p></aside><aside id="fn2" role="doc-footnote"><p>详注<a href="https://remote.invalid">出处</a></p></aside>',
  )
  const root = document.createElement('section')
  root.innerHTML = doc.chapters[0].html
  const first = footnotePreview(doc, root.querySelector('a')!, 0)!
  expect(first.html).not.toMatch(/onclick|bad|href/)
  root.innerHTML = first.html
  const control = root.querySelector('button')!
  expect(control.dataset.noteFile).toBe('0')
  const second = footnotePreview(doc, control, -1)!
  expect(second.html).toContain('详注出处')
  expect(second.html).not.toContain('remote')
  expect(second.dest).toBeUndefined()
})
