import { chromium, webkit, devices } from 'playwright'
import { once } from 'node:events'
import { strict as assert } from 'node:assert'
import { createReaderServer } from '../server/index.mjs'
const server = createReaderServer({ localOnly: true, dataDir: '.verify/launch-db' })
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port + '/'
try {
  for (const kit of [webkit, chromium]) {
    const edge = kit === chromium
    const browser = await kit.launch(edge && process.platform === 'win32' ? { channel: 'msedge' } : {})
    try {
      const page = await browser.newPage({
        ...devices[edge ? 'Desktop Chrome' : 'iPhone 15 Pro'],
        locale: 'zh-CN',
        reducedMotion: 'no-preference',
        deviceScaleFactor: 1,
      })
      const $ = (name) => page.locator(name)
      const click = (title) => page.getByRole('button', { name: title, exact: true }).click()
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.setDefaultTimeout(11000)
      await page.addInitScript(() => {
        let fakeHidden = location.search.includes('background')
        Object.defineProperty(document, 'hidden', { get: () => fakeHidden, configurable: true })
        const wall = Date.now
        let delta = 0
        Date.now = () => wall() + delta
        window.background = (hidden, elapsed = 0) => {
          fakeHidden = hidden
          delta += elapsed
          document.dispatchEvent(new Event('visibilitychange'))
        }
        window.started = 0
        window.completed = 0
        for (const type of ['animationstart', 'animationend'])
          document.addEventListener(
            type,
            (e) => {
              if (e.animationName !== 'latice-reveal') return
              if (type === 'animationstart') window.started++
              else window.completed++
            },
            true,
          )
      })
      await page.goto(url + '?background')
      await $('.app').waitFor()
      assert.equal(await page.title(), 'latice')
      assert.equal(await $('.launch').count(), 0)
      await page.evaluate(() => {
        window.background(false)
        // A stalled first paint used to consume the whole animation.
        const stop = performance.now() + 1250
        while (performance.now() < stop) {}
      })
      await $('.launch[data-playing]').waitFor()
      assert.equal(await $('.launch rect').count(), 8)
      await page.waitForFunction(() => {
        const type = document.querySelector('.launch .latice-type')
        return type && getComputedStyle(type).opacity > 0.8 && type.getBoundingClientRect().width >= 90
      })
      await $('.launch').waitFor({ state: 'detached' })
      assert.deepEqual(await page.evaluate(() => [window.started, window.completed]), [1, 1])
      await page.evaluate(() => {
        window.background(true)
        window.background(false, 500)
      })
      assert.equal(await $('.launch').count(), 0)
      await page.evaluate(() => {
        window.background(true)
        window.background(false, 16000)
      })
      await $('.launch[data-playing]').waitFor()
      if (edge) await page.mouse.wheel(0, 1)
      else await page.touchscreen.tap(2, 2)
      await $('.launch').waitFor({ state: 'detached' })
      await $('.book-feature').first().click()
      await $('article').waitFor()
      await page.evaluate(() => {
        window.background(true)
        window.background(false, 16000)
      })
      assert.equal(await $('.launch').count(), 0)
      await $('button[title="返回书架"]').click()
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto(url)
      await $('.app').waitFor()
      assert.equal(await $('.launch').count(), 0)
      await click('菜单')
      await $('dialog').getByRole('button', { name: '外观主题' }).click()
      await click('预览动画')
      await $('dialog.launch[data-playing]').waitFor()
      await page.waitForFunction(() => window.started === 1)
      await $('dialog.launch').waitFor({ state: 'detached' })
      assert.equal(await page.evaluate(() => window.completed), 1)
      await click('始终播放')
      await page.getByRole('checkbox', { name: '返回前台时重播' }).uncheck()
      await page.reload()
      await $('.launch[data-playing]').waitFor()
      await page.keyboard.press('Shift')
      await $('.launch').waitFor({ state: 'detached' })
      await page.evaluate(() => {
        window.background(true)
        window.background(false, 16000)
      })
      assert.equal(await $('.launch').count(), 0)
      await click('菜单')
      await $('dialog').getByRole('button', { name: '外观主题' }).click()
      await page.getByRole('group', { name: '启动动画' }).getByRole('button', { name: '关闭' }).click()
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await page.reload()
      await $('.app').waitFor()
      assert.equal(await $('.launch').count(), 0)
      assert.deepEqual(errors, [])
      console.log(
        kit.name(),
        'first visible paint, 1.25s stall, replay on foreground, no reading interruption, reduced motion, preview and settings passed',
      )
    } finally {
      await browser.close()
    }
  }
} finally {
  server.closeAllConnections()
  server.close()
}
