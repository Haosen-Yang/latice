import { webkit, devices, chromium } from 'playwright'
import { createReaderServer } from '../server/index.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const s = createReaderServer({ localOnly: true, dataDir: '.verify/motion-db' })
s.listen(0, '127.0.0.1')
await once(s, 'listening')
const root = 'http://127.0.0.1:' + s.address().port + '/'
try {
  for (const kit of [webkit, chromium]) {
    const b = await kit.launch(kit === chromium && process.platform === 'win32' ? { channel: 'msedge' } : {})
    try {
      const page = await b.newPage({ ...devices['iPhone 15 Pro'], locale: 'zh-CN', deviceScaleFactor: 1 })
      page.setDefaultTimeout(14500)
      await page.addInitScript(() => {
        window.moves = []
        // The first animation frame must preserve the artwork crop and label geometry.
        window.featureStyle = (root) => {
          const style = (selector) => getComputedStyle(root.querySelector(selector))
          const art = style(root.matches('.book-feature') ? '.feature-stage .painting' : '.painting')
          const matrix = new DOMMatrixReadOnly(art.transform)
          return [
            matrix.a,
            matrix.d,
            Math.round((100 * matrix.e) / parseFloat(art.width)),
            Math.round((100 * matrix.f) / parseFloat(art.height)),
            art.backgroundPosition,
            style('.feature-name').padding,
            style('.feature-name strong').fontSize,
            style('.title-excerpt').fontSize,
            getComputedStyle(root).borderTopLeftRadius,
          ]
        }
        new MutationObserver((changes) => {
          for (const c of changes)
            for (const n of c.addedNodes)
              if (n.matches?.('.launch,.book-transition')) {
                window.moves.push(n.className)
                const cover = n.querySelector('.open-excerpt')
                if (cover) window.openStyle = window.featureStyle(cover)
              }
        }).observe(document, { childList: true, subtree: true })
      })
      const $ = (t) => page.locator(t)
      const moves = () => page.evaluate(() => window.moves)
      const button = (t) => page.getByRole('button', { name: t, exact: true })
      await page.goto(root)
      const first = $('.book-feature').first()
      const original = await first.evaluate((node) => window.featureStyle(node))
      await first.tap()
      await $('article').waitFor()
      assert.deepEqual(await moves(), ['launch', 'book-transition'])
      assert.deepEqual(await page.evaluate(() => window.openStyle), original)
      await $('button[title="返回书架"]').tap()
      await $('.book-feature').first().waitFor()
      assert.equal(await $('.launch,.book-transition').count(), 0)
      await button('书库').tap()
      assert.equal(await $('.book-feature').count(), 0)
      await $('button[title=列表视图]').tap()
      await $('.book-list').waitFor()
      await button('我的书架').tap()
      await $('.book-feature').first().waitFor()
      await $('button[title=菜单]').tap()
      await $('dialog').getByRole('button', { name: '外观主题' }).tap()
      await page.getByText('显示书库精选').tap()
      await button('完成').tap()
      await page.reload()
      await $('.continue-reading').waitFor()
      assert.equal(await $('.book-feature').count(), 0)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.reload()
      await $('.continue-reading').first().tap()
      await $('article').waitFor()
      assert.deepEqual(await moves(), [])
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await page.goto(root + '?quick=note')
      await $('.quick-note textarea').waitFor()
      assert.deepEqual(await moves(), [])
      console.log(
        kit.name(),
        'launch interruption, open, library, preferences, reduced motion + direct note shortcut passed',
      )
    } finally {
      await b.close()
    }
  }
} finally {
  s.closeAllConnections()
  s.close()
}
