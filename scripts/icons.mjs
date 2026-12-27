import { chromium } from 'playwright'
import { readFileSync, writeFileSync } from 'node:fs'

// All launch surfaces use the same eight tiles. Only the safe margins vary.
const symbol = readFileSync('src/latice.svg', 'utf8').trim()
const icon =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" color="#161617"><rect width="160" height="160" rx="37" fill="white"/>' +
  symbol.replace('<svg ', '<svg x="20" y="30" width="120" height="100" ') +
  '</svg>'
writeFileSync('public/latice.svg', icon)
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
try {
  for (const [path, size, ratio, transparent] of [
    ['public/latice-192.png', 192, 0.76, false],
    ['public/latice-512.png', 512, 0.76, false],
    ['public/latice-mask.png', 512, 0.64, false],
    ['harmony/AppScope/resources/base/media/moyu.png', 512, 0.69, false],
    ['harmony/entry/src/main/resources/base/media/launch.png', 144, 0.76, true],
  ]) {
    const page = await browser.newPage({ viewport: { width: size, height: size } })
    await page.setContent(
      '<body style="margin:0;display:grid;place-items:center;height:100%;color:#161617"><div style="display:grid;width:' +
        Math.round(size * ratio) +
        'px">' +
        symbol +
        '</div></body>',
    )
    await page.screenshot({ path, omitBackground: transparent })
    await page.close()
  }
} finally {
  await browser.close()
}
