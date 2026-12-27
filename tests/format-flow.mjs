import { webkit, devices } from 'playwright'
import { createReaderServer } from '../server/index.mjs'
import { strToU8, zipSync } from 'fflate'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const server = createReaderServer({ localOnly: true, dataDir: '.verify/grid-db' })
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const browser = await webkit.launch()
const sheet = '.verify/读书清单.xlsx'
const data = {
  '古诗.csv': '书名,作者\r\n古诗,佚名',
  '清单.tsv': '书名\t年份\n随笔\t2024',
  '杂记.odt': zipSync({
    'content.xml': strToU8('<document><body><text><h>第一节</h><p>山中小屋</p></text></body></document>'),
  }),
  '旅行.odp': zipSync({
    'content.xml': strToU8(
      '<document><body><presentation><page><p>湖畔</p></page><page><p>高山</p></page></presentation></body></document>',
    ),
  }),
  '读书清单.xlsx': existsSync(sheet)
    ? readFileSync(sheet)
    : zipSync({
        'xl/workbook.xml': strToU8(
          '<workbook xmlns:r="urn:r"><sheets><sheet name="推荐书单" r:id="a"/></sheets></workbook>',
        ),
        'xl/_rels/workbook.xml.rels': strToU8(
          '<Relationships><Relationship Id="a" Target="worksheets/a.xml"/></Relationships>',
        ),
        'xl/worksheets/a.xml': strToU8(
          '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>诗经</t></is></c></row></sheetData></worksheet>',
        ),
      }),
}
try {
  const page = await browser.newPage({
    ...devices['iPhone 15 Pro'],
    locale: 'zh-CN',
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('http://127.0.0.1:' + server.address().port + '/')
  const $ = (s) => page.locator(s)
  await $('.book-feature').first().waitFor()
  for (const [name, body] of Object.entries(data)) {
    const file = { name, buffer: Buffer.from(body), mimeType: 'application/octet-stream' }
    await $('input[type=file]').first().setInputFiles(file)
    const target = {
      '清单.tsv': '2024',
      '古诗.csv': '佚名',
      '读书清单.xlsx': '诗经',
      '杂记.odt': '山中小屋',
      '旅行.odp': '湖畔',
    }[name]
    await $('article').filter({ hasText: target }).waitFor()
    if (name.endsWith('.xlsx')) {
      await $('article .data-sheet').waitFor()
      await page.evaluate(() => document.fonts.ready)
      if (await $('.toast button').count()) await $('.toast button').click()
      await page.waitForTimeout(360)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      if (process.env.CAPTURE) await page.screenshot({ path: '.verify/grow-table.png' })
    }
    await $('button[title="返回书架"]').click()
    await $('input[type=file]').first().waitFor({ state: 'attached' })
    console.log(name, 'OK')
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
}
