import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
const mark = readFileSync('src/latice.svg', 'utf8')
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
try {
  for (const [file, size, color] of [
    ['AppIcon.appiconset/latice.png', 1024, '#161617'],
    ['Sign.imageset/sign.png', 288, '#161617'],
    ['Sign.imageset/sign-dark.png', 288, '#fafafa'],
  ]) {
    const page = await browser.newPage({ viewport: { width: size, height: size } })
    await page.setContent(
      '<body style="display:grid;place-items:center;margin:0;height:100%;color:' +
        color +
        '"><div style="display:grid;width:' +
        (size === 1024 ? 740 : size) +
        'px">' +
        mark +
        '</div></body>',
    )
    await page.screenshot({ path: 'apple/Latice/Assets.xcassets/' + file, omitBackground: size !== 1024 })
    await page.close()
  }
} finally {
  await browser.close()
}
