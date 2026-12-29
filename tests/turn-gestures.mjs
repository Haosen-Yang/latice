// Standalone interaction pass for tests/motion-android.mjs --gestures.
import { strict as assert } from 'node:assert'
import { strToU8, zipSync } from 'fflate'

function sample(name) {
  const p = '<p>远路生烟，山岩承雨。行人走到山顶时，看见远处水光淼淼。</p>'
  const files = {
    'META-INF/container.xml': '<container><rootfile full-path="book.opf"/></container>',
    'book.opf':
      '<package><metadata><title>' +
      name +
      '</title></metadata><manifest>' +
      '<item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest>' +
      '<spine><itemref idref="a"/><itemref idref="b"/></spine></package>',
    'a.xhtml': '<html><body><h1>上篇</h1>' + p.repeat(44) + '</body></html>',
    'b.xhtml': '<html><body><h1>下篇</h1>' + p.repeat(24) + '</body></html>',
  }
  const bytes = zipSync(
    Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)])),
  )
  return { name: name + '.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(bytes) }
}

export async function checkGestures({ page, origin, tap, back, shelf, verifyPage }) {
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, ...xs) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: xs.map((x, i) => ({ x, y: 395 + i * 52, id: i + 1 })),
    })
  const swipe = async (start, ...xs) => {
    await touch('touchStart', start)
    for (const x of xs) await touch('touchMove', x)
    await touch('touchEnd')
  }
  const calls = () => page.evaluate(() => window.swipes.length)
  const volume = (step) => page.evaluate((d) => window.laticeVolume(d), step)
  async function inkAndReturn(title) {
    const [x, y] = await page
      .locator('.flow article p')
      .first()
      .evaluate((p) => {
        const range = document.createRange()
        range.selectNodeContents(p)
        const line = range.getClientRects()[0]
        return [line.left + 8, line.top + line.height / 2]
      })
    const start = await calls()
    for (let i = 0; i <= 8; i++) {
      await cdp.send('Input.dispatchMouseEvent', {
        type: i === 0 ? 'mousePressed' : i === 8 ? 'mouseReleased' : 'mouseMoved',
        x: x + i * 8,
        y,
        pointerType: 'pen',
        button: 'left',
        buttons: i === 8 ? 0 : 1,
        clickCount: 1,
        force: i === 8 ? 0 : 0.12 + 0.11 * i,
      })
    }
    // Turn before the pen's idle save. The stroke must remain on this page.
    await volume(1)
    await verifyPage(1)
    await volume(-1)
    await verifyPage(0)
    await page.locator('.read-ink-preview').waitFor()
    assert.equal(await calls(), start)
    const force = await page.evaluate(
      (name) =>
        new Promise((done, fail) => {
          const db = indexedDB.open('moyu-library')
          db.onerror = () => fail(db.error)
          db.onsuccess = () => {
            const q = db.result.transaction('books').objectStore('books').getAll()
            q.onerror = () => fail(q.error)
            q.onsuccess = () => {
              const book = q.result.find((item) => item.title === name)
              const ink = book?.marks?.find((mark) => mark.marginInk)?.ink
              db.result.close()
              done(ink?.[0]?.points.map((p) => p[2]) || [])
            }
          }
        }),
      title,
    )
    assert(force.length >= 3 && force.at(-1) > force[0], 'Pressure lost on an immediate turn')
  }
  await page.addInitScript(() => {
    const reverse = location.search.includes('reverse')
    const fade = location.search.includes('fade')
    localStorage.setItem('latice-taught-turns', '1')
    localStorage.setItem(
      'moyu-pref',
      JSON.stringify({
        turnAxis: location.search.includes('vertical') ? 'vertical' : 'horizontal',
        turnEffect: fade ? 'fade' : reverse ? 'cover' : 'slide',
        turnSpeed: reverse ? 145 : 315,
        reverseSwipe: reverse,
        volumeTurn: !fade,
      }),
    )
  })
  const controls = () => page.evaluate(() => window.gestureControls)
  for (const test of ['forward', 'reverse', 'fade', 'vertical']) {
    const reverse = test === 'reverse'
    await page.goto(origin + '/index.html?' + test)
    await shelf()
    await page.evaluate(() => {
      window.swipes = []
      window.LaticeReading.apply = (keys, awake, brightness, swipe) => {
        window.gestureControls = [keys, swipe]
      }
      window.LaticeReading.pageVelocity = (dx, dt, width, speed) => {
        window.swipes.push([dx, dt, width])
        return Math.abs(dx) < 45 ? Math.sign(dx) : speed
      }
      const animate = Element.prototype.animate
      Element.prototype.animate = function (...args) {
        const animation = animate.apply(this, args)
        if (window.freeze && ['latice-slide', 'latice-fade'].includes(animation.id)) {
          animation.pause()
          animation.currentTime = args[1].duration * 0.375
          window.duration = args[1].duration
        }
        return animation
      }
      window.visibleOffset = () => {
        const flow = document.querySelector('.flow')
        const t = getComputedStyle(flow.firstElementChild).transform
        return flow.scrollLeft - (t === 'none' ? 0 : new DOMMatrixReadOnly(t).m41)
      }
      window.addEventListener('touchstart', () => {
        if (window.catchNext) window.caught = window.visibleOffset()
        window.catchNext = false
      })
    })
    const title = { forward: '正向手势', reverse: '反向手势', fade: '淡化', vertical: '滚动' }[test]
    await page.locator('input[type=file]').first().setInputFiles(sample(title))
    if (test === 'vertical') {
      await page.locator('.flow[data-pages=false] article').waitFor()
      assert.deepEqual(await controls(), [true, false], 'Vertical reading should not track horizontal flings')
      break
    }
    await verifyPage(0)
    assert.deepEqual(await controls(), [test !== 'fade', true])
    if (test === 'fade') {
      await volume(1)
      await verifyPage(0)
      await page.evaluate(() => {
        window.freeze = true
      })
      await tap(1)
      const alpha = await page.evaluate(() => {
        window.freeze = false
        return Number(getComputedStyle(document.querySelector('.flow')).opacity)
      })
      assert(alpha > 0.18 && alpha < 1)
      await tap(-1)
      await verifyPage(0)
      await tap(1)
      await verifyPage(1)
      await tap(-1)
      await verifyPage(0)
      console.log('Fade cancellation, content swap and return passed')
      continue
    }
    await tap(0)
    await page.getByRole('button', { name: '添加书签', exact: true }).waitFor()
    assert.deepEqual(await controls(), [false, false], 'Do not sample flings through a panel')
    await page.getByRole('button', { name: '添加书签', exact: true }).tap()
    const flag = page.locator('.page-flag')
    await flag.waitFor()
    await tap(1)
    await verifyPage(1)
    await flag.waitFor({ state: 'detached' })
    await tap(-1)
    await verifyPage(0)
    await flag.waitFor()
    // Some WebViews emit a MOVE even within the tap radius. A real CDP
    // touch sequence can coalesce the same point, so deliver it explicitly.
    await page.evaluate(() => {
      const target = document.elementFromPoint(310, 395)
      for (const [type, x] of [
        ['touchstart', 310],
        ['touchmove', 300],
        ['touchend', 300],
      ]) {
        const t = new Touch({ identifier: 4, target, clientX: x, clientY: 395 })
        target.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            touches: type === 'touchend' ? [] : [t],
            changedTouches: [t],
          }),
        )
      }
    })
    await verifyPage(1)
    await tap(-1)
    await verifyPage(0)
    assert.equal(await calls(), 0, 'Taps must not consume fling samples')

    // Catch a turn at an exact sub-frame phase and pull it back.
    await page.evaluate(() => {
      window.freeze = true
    })
    await tap(1)
    const before = await page.evaluate(() => {
      window.freeze = false
      window.catchNext = true
      return [window.visibleOffset(), window.duration]
    })
    assert.equal(before[1], reverse ? 145 : 315)
    assert(Math.abs(before[0]) > 90 && Math.abs(before[0]) < 290)
    await swipe(180, reverse ? 102 : 258, reverse ? 54 : 306)
    await verifyPage(0)
    assert(Math.abs((await page.evaluate(() => window.caught)) - before[0]) < 1, 'Interrupted page jumped')
    const sign = reverse ? -1 : 1
    await swipe(180, 180 - sign * 30)
    await verifyPage(1)
    assert.equal(await calls(), 2, 'Exactly one Android velocity query per horizontal swipe')

    // A second finger, a cancellation and a genuine pull-back never commit.
    await touch('touchStart', 180)
    await touch('touchMove', 180 - sign * 90)
    await touch('touchStart', 180 - sign * 90, 180 + sign * 50)
    await touch('touchEnd')
    await verifyPage(1)
    await touch('touchStart', 180)
    await touch('touchMove', 180 - sign * 80)
    await touch('touchCancel')
    await verifyPage(1)
    assert.equal(await calls(), 2)
    await swipe(180, 180 - sign * 127, 180 - sign * 26)
    await verifyPage(1)
    await volume(-1)
    await verifyPage(0)

    await page.evaluate(() => {
      const p = document.querySelector('.flow article p')
      getSelection().selectAllChildren(p)
      window.laticeVolume(1)
    })
    await page.waitForFunction(() => window.gestureControls.every((enabled) => !enabled))
    await verifyPage(0)
    await page.evaluate(() => getSelection().removeAllRanges())
    await page.waitForFunction(() => window.gestureControls.every(Boolean))
    await inkAndReturn(title)
    for (const step of [1, 1, -1, 1, 1, -1]) await tap(step)
    await verifyPage(2)
    const last = await page
      .locator('.flow')
      .evaluate((f) => Math.round((f.firstElementChild.scrollWidth + 32) / (f.clientWidth + 32)) - 1)
    for (let i = 2; i <= last; i++) await tap(1)
    await page.locator('.flow[data-chapter-index="1"]').waitFor()
    await verifyPage(0)
    await tap(-1)
    await page.locator('.flow[data-chapter-index="0"]').waitFor()
    await verifyPage(last)
    await back()
    await shelf()
    assert.deepEqual(await controls(), [false, false], 'Reader controls should be unregistered')
    console.log(
      reverse ? 'Reverse cover' : 'Forward slide',
      'bookmark, continuous taps, catch, flick, two-finger interruption, selection, pressure ink, chapter round trip passed',
    )
  }
  await cdp.detach()
}
