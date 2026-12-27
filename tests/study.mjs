import { chromium, webkit, devices } from 'playwright'
import { createReaderServer } from '../server/index.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { zipSync, strToU8 } from 'fflate'
const files = {
  mimetype: 'application/epub+zip',
  'META-INF/container.xml': '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>',
  'book.opf':
    '<package><metadata><title>山居札记</title></metadata><manifest><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/><item id="c" href="c.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/><itemref idref="c"/></spine></package>',
  'a.xhtml':
    '<h1>山里的清晨</h1><p>天光渐亮，溪水涨了一尺。<a epub:type="noteref" href="b.xhtml#%E6%B3%A81"><sup>①</sup></a></p><p>山中一夜雨，树杪百重泉。<a href="#fn2">②</a> <a href="#more">下文</a></p><p data-book-id="more" data-chapter="8" data-footnote="true">昨夜风从山口吹来，松林里落满了雨。</p>' +
    '<p>过桥便是竹林。林深处有条石铺的小径，覆着一层去年秋天落下的叶子。从这里往北，绕过两道弯，就能看见旧时的茶园。</p><p>我在溪边坐了一会儿。平日藏在水下的青石，今天有一半被冲刷得雪白。水珠从竹梢落下来，有的落在肩头，有的落在摊开的书上。</p><p>远处传来一声很轻的木响。有人推开窗，把一盆兰草从屋檐下搬到石阶上。</p><p>早饭后，山色才渐渐显出来。两岸的杉树在雾里隔得很远，河面上一叶小舟顺水而下。</p><p>同行的朋友指了指山腰的一点白，说那是我们昨晚借宿的院子。从这里望过去，只有几片屋瓦，隐在杏花中间。</p><p>我将读到一半的书收进袋里，沿溪寻找上山的路。走出很远，衣袖里还留着淡淡的竹叶气息。</p>'.repeat(
      4,
    ) +
    '<p id="more">傍晚时分，雨停了。</p><aside id="fn2">树杪指树梢。</aside>',
  'b.xhtml':
    '<h1>溪流与山谷</h1>' +
    '<p>沿着石阶向北走，山间的雾气就渐渐散开了。竹叶上挂着的水珠闪了几下。更远的山在云影下，像一幅慢慢展开的画。</p><p>过了晌午，风停了。我们绕过石壁，在溪边找到一片背阴的地方坐下，翻开随身带来的书。</p><p>读到书中写山的段落，我抬起头，眼前的山色已经和刚才不同了。树影从对岸移到水面，许多细小的波纹朝同一个方向涌去。</p><p>溪谷深处传来鸟鸣。我们从苔痕辨认出旧路的方向，沿着水边继续走，一直到暮色落下来。</p>'.repeat(
      6,
    ) +
    '<aside id="注1">一尺约合三十三厘米。</aside>',
  'c.xhtml': '<h1>薄暮</h1><p>日落的时候，群山都安静了。</p>',
}
const buffer = Buffer.from(
  zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))),
)
const server = createReaderServer({ localOnly: true, dataDir: '.verify/study-db' })
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port + '/'
try {
  for (const engine of [chromium, webkit]) {
    const phone = engine === webkit
    const browser = await engine.launch(!phone && process.platform === 'win32' ? { channel: 'msedge' } : {})
    const page = await browser.newPage({
      ...(phone ? devices['iPhone 15 Pro'] : devices['Desktop Chrome']),
      locale: 'zh-CN',
      viewport: phone ? { width: 393, height: 852 } : { width: 1270, height: 800 },
      reducedMotion: 'reduce',
      deviceScaleFactor: process.env.CAPTURE ? 2 : 1,
    })
    try {
      page.setDefaultTimeout(6500)
      const errors = []
      page.on('pageerror', (e) => {
        console.error(e.message)
        errors.push(e.message)
      })
      const $ = (s) => page.locator(s),
        btn = (name) => page.getByRole('button', { name, exact: true }),
        icon = (title) => $('button[title="' + title + '"]')
      const tools = async (name) => {
        await btn('更多阅读工具').click()
        await btn(name).click()
      }
      const photo = async (name) => {
        await page.waitForTimeout(260)
        if (process.env.CAPTURE)
          await page.screenshot({
            path: '.verify/study-' + (phone ? 'phone' : 'desktop') + '-' + name + '.png',
          })
        assert.equal(
          await page.evaluate(() =>
            [
              document.documentElement,
              ...document.querySelectorAll(
                '.study-side,.reader-header,.reader-footer,.study-bar,.ref-actions,.study-pad,.sheet-body',
              ),
            ].some((el) => el.scrollWidth > el.clientWidth + 1),
          ),
          false,
          name + ' overflows',
        )
      }
      const select = async (s) =>
        $(s)
          .first()
          .evaluate((el) => {
            const r = document.createRange()
            r.selectNodeContents(el)
            getSelection().removeAllRanges()
            getSelection().addRange(r)
          })
      const main = $('.read-area article')
      const top = () => $('.read-area').evaluate((el) => el.scrollTop)
      await page.goto(url)
      await $('.book-feature').first().waitFor()
      await $('input[type=file]')
        .first()
        .setInputFiles({ name: '山居札记.epub', mimeType: 'application/epub+zip', buffer })
      await main.waitFor()
      if (await $('.toast button').count()) await $('.toast button').first().click()
      assert.equal(await main.locator('[data-book-id="more"]').count(), 1)
      assert.equal(await main.locator('[data-chapter="8"],[href],[id]').count(), 0)
      await main.getByText('②').click()
      await $('.study-note').filter({ hasText: '树杪指树梢' }).waitFor()
      await page.keyboard.press('Escape')
      await main.locator('sup').click()
      await $('.study-note').filter({ hasText: '三十三厘米' }).waitFor()
      assert.equal(await top(), 0)
      await photo('footnote')
      await btn('前往注释').click()
      await page.waitForFunction(() => document.querySelector('.read-area').scrollTop > 100)
      await btn('更多阅读工具').click()
      await photo('tools')
      await btn('返回跳转前').click()
      await main.locator('sup').waitFor()
      assert.equal(await top(), 0)
      await page.keyboard.press(']')
      await main.locator('h1').filter({ hasText: '溪流' }).waitFor()
      await page.keyboard.press('[')
      await main.getByText('下文').click()
      await page.waitForFunction(() => document.querySelector('.read-area').scrollTop > 100)
      await page.keyboard.press('[')
      assert.equal(await top(), 0)
      await tools('导出正文')
      await btn('指定范围').click()
      await page.getByLabel('起始章').fill('2')
      await page.getByLabel('起始章').blur()
      await photo('export')
      const [download] = await Promise.all([page.waitForEvent('download'), btn('导出为 EPUB').click()])
      assert.ok(download.suggestedFilename().endsWith('.epub'))
      await page.keyboard.press('Escape')
      console.log(engine.name(), 'footnotes, anchors, history, range export OK')
      await tools('对照阅读')
      await $('.ref-list button').first().click()
      const toc = $('select[aria-label="对照目录"]')
      await toc.selectOption('1')
      assert.match(await main.textContent(), /山里的清晨/)
      await btn('联动翻页').click()
      await btn('下一章').click()
      await page.waitForFunction(() => document.querySelector('.ref-actions select').value === '2')
      await btn('上一章').click()
      await page.waitForFunction(() => document.querySelector('.ref-actions select').value === '1')
      await icon('搜索对照文档').click()
      await $('.ref-find input').fill('群山')
      await $('.ref-find input').press('Enter')
      await $('.ref-find .result').first().click()
      assert.equal(await toc.inputValue(), '2')
      await select('.ref-body p')
      await btn('保存对照摘录').click()
      await $('.ref-clip').waitFor({ state: 'hidden' })
      await icon('更换对照文档').click()
      await $('.ref-list button').filter({ hasText: '浮生六记' }).click()
      await $('.ref-body article').waitFor()
      await page.waitForFunction(
        (orientation) =>
          document.querySelector('.study-grip').getAttribute('aria-orientation') === orientation,
        phone ? 'horizontal' : 'vertical',
      )
      await $('.study-grip').press('ArrowRight')
      assert.equal(await $('.study-grip').getAttribute('aria-valuenow'), '57')
      await page.waitForTimeout(1900)
      await $('.study-grip').evaluate((el) => el.blur())
      await photo('compare')
      await icon('关闭对照').click()
      await tools('随读笔记')
      await select('.read-area p:nth-of-type(3)')
      await btn('引用选文').click()
      const pad = $('.study-pad textarea')
      const note = '雨声从远处传到近处，和下一章清晨的溪水呼应。'
      await pad.fill(note)
      await pad.blur()
      await photo('pad')
      await btn('下一章').click()
      await icon('关闭随读笔记').click()
      await page.keyboard.press('j')
      await page.waitForFunction(
        () => document.activeElement === document.querySelector('.study-pad textarea'),
      )
      assert.equal(await pad.inputValue(), note)
      await pad.press(phone ? 'Meta+Enter' : 'Control+Enter')
      await $('.pad-entry').filter({ hasText: note }).click()
      await main.locator('sup').waitFor()
      await $('.pad-entry').filter({ hasText: '群山' }).click()
      await main.locator('h1').filter({ hasText: '薄暮' }).waitFor()
      await icon('关闭随读笔记').click()
      await btn('返回书架').click()
      await page.reload()
      await $('.book-body[title="山居札记"]').first().click()
      await main.filter({ hasText: '群山' }).waitFor()
      await tools('随读笔记')
      await $('.pad-entry').filter({ hasText: note }).waitFor()
      if (phone) {
        await page.setViewportSize({ width: 320, height: 568 })
        await photo('small')
      }
      assert.deepEqual(errors, [])
      console.log(engine.name(), 'split, reference search, linked paging, excerpts, drafts and reload OK')
    } catch (e) {
      await page.screenshot({ path: '.verify/study-error.png' })
      throw e
    } finally {
      await browser.close()
    }
  }
} finally {
  server.closeAllConnections()
  server.close()
}
