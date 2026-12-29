// Run once per browser context. Capture WebView milestones only. The Android
// compositor, actual touch latency and the display are outside this test.
import { strict as assert } from 'node:assert'

export async function measureFirstOpen(page, origin, rate) {
  const cpu = await page.context().newCDPSession(page)
  await cpu.send('Emulation.setCPUThrottlingRate', { rate })
  await page.addInitScript(() => {
    const times = (window.openTimes = { tasks: [] })
    window.LaticeReading = {
      apply() {},
      beginIntro: () => true,
      endIntro() {
        setTimeout(() => {
          document.dispatchEvent(new Event('latice-intro-finished'))
          times.ready = performance.now()
        }, 168)
        return true
      },
      beginBook() {},
      finishBook(ticket, painted) {
        times.handoff = performance.now()
        times.painted = painted
      },
    }
    new PerformanceObserver((list) => {
      for (const { startTime, duration } of list.getEntries()) times.tasks.push({ startTime, duration })
    }).observe({ type: 'longtask', buffered: true })
  })
  await page.goto(origin + '/index.html?first-open')
  await page.waitForFunction(() => window.openTimes.ready, null, { timeout: 16000 })
  await page.evaluate(() => {
    const times = window.openTimes
    const book = document.querySelector('.book-feature')
    times.title = book.title
    times.tap = performance.now()
    book.click()
    function frame() {
      const article = document.querySelector('.reader article')
      if (article) {
        times.article ??= performance.now()
        if (!article.querySelector('[hidden]')) {
          times.complete = performance.now()
          return
        }
      }
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })
  await page.waitForFunction(() => window.openTimes.complete && window.openTimes.handoff, null, { timeout: 25000 })
  const result = await page.evaluate(() => {
    const t = window.openTimes
    const tasks = t.tasks.filter((x) => x.startTime >= t.tap && x.startTime < t.handoff)
    const flow = document.querySelector('.reader .flow')
    const article = flow.querySelector('article')
    const gap = parseFloat(getComputedStyle(article).columnGap) || 0
    return {
      title: t.title,
      painted: t.painted,
      articleMs: Math.round(t.article - t.tap),
      handoffMs: Math.round(t.handoff - t.tap),
      chapterMs: Math.round(t.complete - t.tap),
      longestTaskMs: Math.round(Math.max(0, ...tasks.map((x) => x.duration))),
      pages: Math.round((article.scrollWidth + gap) / (flow.clientWidth + gap)),
    }
  })
  assert.equal(result.painted, true)
  assert(result.pages > 1)
  console.log(JSON.stringify({ cpuRate: rate, ...result }))
}
