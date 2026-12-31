import { strict as assert } from 'node:assert'

// Run through android.mjs so the WebView bridge, document policy and local
// assets are identical to the other Android checks.
export async function checkReadingMenu(page, back, origin) {
  const menu = page.locator('[data-kind="reading-menu"]')
  const options = menu.locator('.rbar-actions button:last-child')
  const settings = page.locator('dialog[data-kind="settings"]')
  const tabs = settings.locator('.section-tabs button')

  await page.addInitScript(() => {
    const query = new URLSearchParams(location.search)
    localStorage.setItem('latice-ui-language', query.get('lang'))
    localStorage.setItem('latice-taught-turns', '1')
    localStorage.setItem('moyu-pref', JSON.stringify({ showBar: query.has('progress'), brightness: 27 }))
  })

  async function open(lang, width, height, progress = true) {
    await page.setViewportSize({ width, height })
    await page.goto(origin + '/index.html?lang=' + lang + (progress ? '&progress' : ''), {
      waitUntil: 'domcontentloaded',
      timeout: 24000,
    })
    await page.locator('.book-body[title="浮生六记"]').first().tap()
    await page.locator('.reader article').first().waitFor()
    await page.evaluate(async () => {
      const dpr = devicePixelRatio
      if (innerWidth > innerHeight) window.laticeCutout(0, 0, 14 * dpr, 32 * dpr)
      else window.laticeCutout(28 * dpr, 0, 0, 0)
      await document.fonts.ready
    })
    await page.touchscreen.tap(width / 2, height / 2)
    await menu.waitFor()
    assert.equal(await menu.locator('.rbar-progress').count(), Number(progress))
  }

  async function checkToolbar() {
    const issues = await menu.evaluate((view) => {
      const errors = []
      const top = view.querySelector('.rbar-top').getBoundingClientRect()
      const bottom = view.querySelector('.rbar-bottom').getBoundingClientRect()
      if (bottom.top - top.bottom < 80) errors.push('No room to tap the page between toolbars')
      for (const node of view.querySelectorAll('button, input')) {
        const box = node.getBoundingClientRect()
        const x = box.left + box.width / 2
        const y = box.top + box.height / 2
        if (
          box.width < 44 || box.height < 44 ||
          box.left < 0 || box.right > innerWidth ||
          (!node.disabled && !node.contains(document.elementFromPoint(x, y)))
        ) errors.push(node.getAttribute('aria-label') || node.textContent)
      }
      for (const row of view.querySelectorAll('.rbar-actions,.rbar-adjust,.rbar-type,.rbar-links')) {
        if (row.scrollWidth > row.clientWidth || row.scrollHeight > row.clientHeight) errors.push(row.className)
      }
      return errors
    })
    assert.deepEqual(issues, [], 'Reader controls must fit, stay tappable and avoid overlap')
  }

  await open('zh-Hans', 640, 320, false)
  await checkToolbar()
  const actions = await menu.locator('.rbar-actions').boundingBox()
  assert(actions.x >= 32 && actions.width >= 540, 'Without a slider, actions should fill the safe width')
  await options.tap()
  await checkToolbar()
  const brightness = menu.locator('.rbar-light input')
  const auto = menu.locator('.rbar-light button')
  await auto.tap()
  assert.equal(await auto.getAttribute('aria-pressed'), 'true')
  await auto.tap()
  assert.equal(await brightness.inputValue(), '27', 'Switching off automatic brightness restores the manual level')

  await open('de', 320, 568)
  await checkToolbar()
  await options.tap()
  await checkToolbar()
  await menu.locator('.rbar-links button:last-child').tap()
  await settings.locator('.turn-options').waitFor()
  assert.equal(await tabs.nth(3).getAttribute('aria-pressed'), 'true')
  await tabs.first().tap()
  const controls = settings.locator('.range-row').first()
  const size = Number(await controls.locator('output').innerText())
  const track = await controls.locator('input').boundingBox()
  assert(track.width >= 120 && track.height >= 44, 'Translated labels should not squeeze the slider')
  await controls.locator('button:last-child').tap()
  assert.equal(Number(await controls.locator('output').innerText()), size + 1)
  const reset = settings.locator('.reset-reading button')
  await reset.first().tap()
  assert.equal(Number(await controls.locator('output').innerText()), size)
  await reset.nth(1).tap()
  assert.equal(Number(await controls.locator('output').innerText()), size + 1)
  await tabs.last().tap()
  const preset = settings.locator('.profile > div')
  await settings.locator('form input').fill('设置')
  await settings.locator('form button').tap()
  assert.match(await preset.innerText(), /设置/, 'A user-supplied preset name is not a UI translation key')
  await preset.locator('button[title]').tap()
  await preset.locator('.profile-removal button').first().tap()
  assert.equal(await preset.count(), 1)
  await preset.locator('button[title]').tap()
  await preset.locator('.profile-removal button').last().tap()
  assert.equal(await preset.count(), 0)
  await back()
  await settings.waitFor({ state: 'hidden' })

  await open('fr', 568, 320)
  await checkToolbar()
  await options.tap()
  await checkToolbar()
  await menu.locator('.rbar-links button').nth(2).tap()
  await settings.waitFor()
  await page.setViewportSize({ width: 320, height: 568 })
  const image = settings.locator('input[type=file] + button').first()
  await image.scrollIntoViewIfNeeded()
  assert(await image.evaluate((button) => button.scrollWidth <= button.clientWidth), 'Image import label fits')
  console.log('Reading menu: compact layouts, safe areas, brightness, settings and background import passed')
}
