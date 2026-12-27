import { chromium, webkit } from 'playwright'
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { createReaderServer } from '../server/index.mjs'
const server = createReaderServer({
  localOnly: true,
  dataDir: '.verify/voice-db',
  distDir: process.env.VOICE_DIST,
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = process.env.READER_URL || 'http://127.0.0.1:' + server.address().port
try {
  for (const kit of [chromium, webkit]) {
    const browser = await kit.launch(
      kit === chromium && process.platform === 'win32' ? { channel: 'msedge' } : {},
    )
    try {
      const page = await browser.newPage({
        locale: 'zh-CN',
        viewport: { width: 320, height: 650 },
        hasTouch: true,
        isMobile: true,
        reducedMotion: 'reduce',
      })
      page.setDefaultTimeout(12000)
      const errors = []
      page.on('pageerror', (e) => {
        console.error(e)
        errors.push(e.message)
      })
      await page.addInitScript(() => {
        const engine = Object.assign(new EventTarget(), {
          getVoices: () => [
            { voiceURI: 'remote', name: 'Online', lang: 'zh-CN', localService: false, default: true },
            { voiceURI: 'test', name: 'Local', lang: 'zh-CN', localService: true },
            { voiceURI: 'en', name: 'English', lang: 'en-US', localService: true },
          ],
          speak(u) {
            window.playing = u
          },
          cancel() {
            const old = window.playing
            window.playing = null
            old?.onerror({ error: 'canceled' })
            old?.onend()
          },
        })
        Object.defineProperty(window, 'speechSynthesis', { value: engine, configurable: true })
        Object.defineProperty(window, 'SpeechSynthesisUtterance', {
          value: class {
            constructor(text) {
              this.text = text
            }
          },
          configurable: true,
        })
        const later = window.setTimeout.bind(window)
        window.setTimeout = (fn, ms, ...args) => {
          if (ms === 600000) window.sleepNow = fn
          return later(fn, ms, ...args)
        }
      })
      const b = (name) => page.getByRole('button', { name, exact: true })
      const say = () => page.evaluate(() => window.playing?.text)
      const end = () =>
        page.evaluate(() => {
          const last = window.playing
          window.playing = null
          last.onend()
        })
      await page.goto(url)
      await page.locator('.add').click()
      await page.locator('input[type=file]').setInputFiles({
        name: '测试.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(
          '第一章 春日\n春眠不觉晓。处处闻啼鸟！\n第二章 风雨\nGood morning.\n' + '雨后初晴。\n'.repeat(40),
        ),
      })
      await page.locator('article').waitFor()
      await page.keyboard.press('l')
      await page.locator('[aria-label="朗读语速"]').selectOption('1.25')
      await page.locator('[aria-label="定时关闭"]').selectOption('10')
      await b('开始朗读').tap()
      assert.equal(await say(), '第一章 春日')
      assert.deepEqual(await page.evaluate(() => [window.playing.voice.voiceURI, window.playing.rate]), [
        'test',
        1.25,
      ])
      await end()
      assert.equal(await say(), '春眠不觉晓。')
      await b('暂停朗读').tap()
      assert.equal(await say(), undefined)
      await b('继续朗读').tap()
      assert.equal(await say(), '春眠不觉晓。')
      await b('朗读').tap()
      await b('下一句').tap()
      assert.equal(await say(), '处处闻啼鸟！')
      await b('完成').tap()
      await end()
      await page.waitForFunction(() => window.playing?.text === '第二章 风雨')
      await end()
      assert.equal(await say(), 'Good morning.')
      assert.equal(await page.evaluate(() => window.playing.voice.voiceURI), 'en')
      await page.evaluate(() => window.sleepNow())
      assert.equal(await say(), undefined)
      await page
        .locator('article p')
        .first()
        .evaluate((el) => {
          const range = document.createRange()
          range.selectNodeContents(el)
          const sel = getSelection()
          sel.removeAllRanges()
          sel.addRange(range)
        })
      await b('朗读选文').click()
      await b('播放选文').click()
      assert.equal(await say(), 'Good morning.')
      await end()
      assert.equal(await say(), undefined)
      await page.evaluate(() => getSelection().removeAllRanges())
      await page.locator('.read-area').evaluate((node) => (node.scrollTop = node.scrollHeight))
      await b('朗读').tap()
      await b('开始朗读').tap()
      assert.equal(await say(), '雨后初晴。')
      await b('上一章').tap()
      await page.getByRole('heading', { name: '第一章 春日' }).waitFor()
      assert.equal(await say(), undefined)
      await b('朗读').tap()
      await b('开始朗读').tap()
      await b('返回书架').tap()
      assert.equal(await say(), undefined)
      if (kit === chromium) {
        const sample = await browser.newPage()
        await sample.setContent('<p>Page One.</p><p style="break-before:page">Page Two.</p>')
        const pdf = await sample.pdf()
        await sample.close()
        await page
          .locator('input[type=file]')
          .setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer: pdf })
        await page.locator('.moyu-pdf-text span').first().waitFor()
        await b('朗读').tap()
        await b('开始朗读').tap()
        await page.waitForFunction(() => window.playing?.text === 'Page One.')
        await end()
        await page.waitForFunction(() => window.playing?.text === 'Page Two.')
        await b('朗读').tap()
        await b('停止朗读').tap()
        await b('完成').tap()
        assert.equal(await say(), undefined)
        await b('返回书架').tap()
      }
      await page.evaluate(() => {
        Object.defineProperty(window, 'speechSynthesis', { value: undefined })
      })
      await page.locator('.book-body[title="测试"]').first().tap()
      await b('朗读').tap()
      await page.locator('.voice-empty').waitFor()
      assert.deepEqual(errors, [])
      console.log(
        kit.name(),
        'mock system voice, selection, local language matching, speed, pause, next chapter, timer, scroll, navigation cleanup and unsupported device passed',
      )
    } finally {
      await browser.close()
    }
  }
} finally {
  server.closeAllConnections()
  server.close()
}
