// Run via tests/android.mjs --first-page using the same offline WebView bridge.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { strToU8, zipSync } from 'fflate'

function epub(name, content) {
  const files = {
    'META-INF/container.xml': '<container><rootfile full-path="OPS/book.opf"/></container>',
    'OPS/book.opf':
      '<package><metadata><title>' +
      name +
      '</title></metadata><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>',
    'OPS/a.xhtml': '<html><body><div lang="zh-Hans">' + content + '</div></body></html>',
  }
  return {
    name: name + '.epub',
    mimeType: 'application/epub+zip',
    buffer: Buffer.from(
      zipSync(Object.fromEntries(Object.entries(files).map(([key, v]) => [key, strToU8(v)]))),
    ),
  }
}

export async function checkFirstPage(page, back) {
  await page.evaluate(() => {
    const prefs = JSON.parse(localStorage.getItem('moyu-pref') || '{}')
    localStorage.setItem(
      'moyu-pref',
      JSON.stringify({
        ...prefs,
        pageStatus: true,
        page: 'br',
        progress: 'bc',
        battery: 'hide',
        clock: 'hide',
      }),
    )
  })
  await page.reload()
  await page.locator('.book-grid').waitFor()
  const p = '松际露微月，清光犹为君。茅亭宿花影，药院滋苔纹。'
  const lines = Array.from({ length: 820 }, (_, i) => p + (i + 1) + '。')
  const ruby = '<ruby>行<rt>háng</rt></ruby>'
  const start = '<h1>第一章</h1><p><a href="#last">跳到末段</a>' + ruby + '淼𠮷</p>'
  const tail = '<p id="last">最后一行</p>'
  const body = lines.map((line) => '<p>' + line + '</p>').join('')
  const cases = {
    burst: {
      name: '连续翻页.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(lines.slice(0, 190).join('\n')),
    },
    jump: epub('跳转进度', start + body + tail),
    link: epub('尾段链接', start + body + tail),
    wrapped: epub('带语言标记的长章', start + body.repeat(4) + tail),
    single: epub('超长首段', '<h1>开篇</h1><p>' + p.repeat(520) + '</p>' + tail),
    pause: epub('后台续读', start + body + tail),
  }
  const finished = async () => {
    await page.waitForFunction(
      () => {
        const article = document.querySelector('.reader article')
        return article && !article.querySelector('[hidden]') && document.fonts.status === 'loaded'
      },
      null,
      { timeout: 20000 },
    )
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
  }

  // Act before the first scheduled background batch. Waiting for a normal
  // Playwright tap here would hide the race on faster devices.
  for (const [mode, file] of Object.entries(cases)) {
    const id = createHash('sha256').update(file.buffer).digest('hex')
    if (mode === 'pause') await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.evaluate((mode) => {
      window.captured = undefined
      window.measureChapter = () => {
        const flow = document.querySelector('.reader .flow')
        const article = flow.firstElementChild
        const pitch = flow.clientWidth + 32
        const last = Math.round((article.scrollWidth + 32) / pitch) - 1
        return {
          hidden: article.querySelectorAll('[hidden]').length,
          page: Math.round(Math.abs(flow.scrollLeft) / pitch),
          last,
          text: article.textContent,
        }
      }
      const observer = new MutationObserver(() => {
        const article = document.querySelector('.reader article')
        if (!article) return
        observer.disconnect()
        const before = window.measureChapter()
        const result = (window.captured = { before, displays: [] })
        const key = (key) =>
          document.body.dispatchEvent(
            new KeyboardEvent('keydown', {
              key,
              code: key,
              bubbles: true,
              cancelable: true,
            }),
          )
        if (mode === 'burst') {
          // A task switch can steal the touch before touchend or touchcancel.
          // This must not leave background layout paused after coming back.
          const target = article.querySelector('p')
          const finger = new Touch({ identifier: 1, target, clientX: 100, clientY: 250 })
          target.dispatchEvent(new TouchEvent('touchstart', { touches: [finger], bubbles: true }))
          window.dispatchEvent(new Event('pagehide'))
          window.dispatchEvent(new Event('pageshow'))
          const observe = () => {
            if (!article.querySelector('[hidden]')) return
            const status = document.querySelector('.status-line[data-side="b"]')
            result.displays.push(status?.textContent)
            requestAnimationFrame(observe)
          }
          observe()
          for (let i = 0; i < 6; ++i) key('ArrowRight')
          for (let i = 0; i < 2; ++i) key('ArrowLeft')
        }
        if (mode === 'link' || mode === 'wrapped') article.querySelector('a').click()
        if (mode === 'jump') key('t')
        if (mode === 'single') key('End')
        if (mode === 'pause') {
          for (let i = 0; i < 4; ++i) key('ArrowRight')
          // Hide before the compositor turn or its toolbar frame settles.
          Object.defineProperty(document, 'hidden', { configurable: true, value: true })
          document.dispatchEvent(new Event('visibilitychange'))
          delete document.hidden
          document.dispatchEvent(new Event('visibilitychange'))
        }
        result.immediate = window.measureChapter()
      })
      observer.observe(document.body, { childList: true, subtree: true })
    }, mode)
    await page.locator('input[type=file]').first().setInputFiles(file)
    await page.waitForFunction(() => !!window.captured?.immediate, null, { timeout: 20000 })
    const { before, immediate } = await page.evaluate(() => window.captured)
    if (mode !== 'single') assert(before.hidden > 0, mode + ' missed the first page')
    if (mode === 'jump') {
      assert.equal(immediate.hidden, before.hidden, 'Showing the toolbar forced full pagination')
      const seek = page.locator('.rbar-progress input[type=range]')
      await seek.evaluate((input) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '7100')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await back()
    }
    await finished()
    const after = await page.evaluate(() => window.measureChapter())
    assert.equal(after.text, before.text, mode + ' changed chapter text')
    assert.equal(after.hidden, 0)
    const target =
      mode === 'jump' ? Math.round(0.71 * after.last) : ['burst', 'pause'].includes(mode) ? 4 : after.last
    assert.equal(after.page, target, mode + ' moved the reader')
    if (mode === 'burst') {
      assert(
        immediate.hidden > 0 && immediate.hidden < before.hidden,
        'Early turns must reveal only enough text',
      )
      assert.equal(after.text, lines.slice(0, 190).join(''))
      const displays = await page.evaluate(() => window.captured.displays)
      assert(
        displays.length > 0 && displays.every((s) => /^0%\d+ \/ …$/.test(s)),
        'Provisional page totals or percentages leaked into the status line: ' + JSON.stringify(displays),
      )
    } else if (mode === 'single') {
      assert.equal(after.text, '开篇' + p.repeat(520) + '最后一行')
    } else {
      const repeats = mode === 'wrapped' ? 4 : 1
      assert.equal(after.text, '第一章跳到末段行háng淼𠮷' + lines.join('').repeat(repeats) + '最后一行')
      if (mode === 'wrapped') {
        const runs = page.locator('.reader article [data-column-run] > [lang="zh-Hans"]')
        assert((await runs.count()) > 1, 'EPUB language was lost during pagination')
      }
    }
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    const saved = await page.evaluate(
      (id) => JSON.parse(localStorage.getItem('moyu-positions') || '{}')[id]?.progress,
      id,
    )
    assert.equal(Math.round(saved?.ratio * after.last), target, mode + ' saved a provisional page count')
    if (mode === 'pause') assert(saved.textOffset > 0, 'Suspending during a turn lost its text anchor')
    console.log('First page', mode, { target, pages: after.last + 1, deferredBlocks: before.hidden })
    await back()
    await page.locator('.book-grid').waitFor()
    if (mode === 'pause') {
      // A cold restart must restore the saved text on the first visible frame,
      // without waiting for all other pages or publishing a temporary ratio.
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.reload()
      await page.locator('.book-grid').waitFor()
      await page.evaluate(() => {
        const observer = new MutationObserver(() => {
          const flow = document.querySelector('.reader .flow')
          if (!flow?.querySelector('article')) return
          observer.disconnect()
          window.restored = {
            hidden: flow.querySelectorAll('article [hidden]').length,
            page: Math.round(Math.abs(flow.scrollLeft) / (flow.clientWidth + 32)),
          }
        })
        observer.observe(document.body, { childList: true, subtree: true })
      })
      await page.locator('.book-body[title="后台续读"]').first().tap()
      await finished()
      const restored = await page.evaluate(() => window.restored)
      assert(restored.hidden > 0, 'Restoring a text anchor paginated the whole chapter')
      assert.equal(restored.page, target, 'First visible frame did not restore the saved text')
      const finalPage = await page
        .locator('.reader .flow')
        .evaluate((flow) => Math.round(Math.abs(flow.scrollLeft) / (flow.clientWidth + 32)))
      assert.equal(finalPage, target, 'Page changed during background pagination')
      assert.deepEqual(
        await page.evaluate((id) => JSON.parse(localStorage.getItem('moyu-positions'))[id].progress, id),
        saved,
        'Local layout changed synced progress',
      )
      await back()
      await page.locator('.book-grid').waitFor()
    }
  }
}
