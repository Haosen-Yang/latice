import { chromium } from 'playwright'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { strict as assert } from 'node:assert'
const b = await chromium.launch({ channel: 'msedge' })
try {
  const page = await b.newPage()
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 818 })
    await page.goto(pathToFileURL(resolve('交付/latice/安装指南.html')).href)
    const result = await page.evaluate(() => ({
      fit: document.documentElement.scrollWidth <= innerWidth,
      pic: document.images[0].naturalWidth > 0,
      links: [...document.links].map((a) => a.href),
    }))
    assert(result.fit && result.pic)
    for (const link of result.links.filter((url) => url.startsWith('file:')))
      assert(existsSync(fileURLToPath(link)), link)
    await page.screenshot({ path: '.verify/install-kit/start-' + width + '.png' })
    console.log(width, result.links.length + ' links; all local paths checked')
  }
} finally {
  await b.close()
}
