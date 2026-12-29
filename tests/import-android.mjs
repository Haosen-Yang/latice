import { strict as assert } from 'node:assert'

export async function checkImports(page, back) {
  const picker = page.locator('input[type=file]').first()
  const report = page.locator('dialog[data-kind=import-results]')
  const progress = page.locator('dialog.library-progress')
  const text = (name, body = name) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(body) })
  const shot = (name) =>
    process.env.LATICE_IMPORT_SHOTS
      ? page.screenshot({ path: process.env.LATICE_IMPORT_SHOTS + '/' + name + '.png', scale: 'css' })
      : Promise.resolve()

  // A document provider may leave an in-progress read pending indefinitely.
  // Keep one pending so Back must actively cancel it to advance the queue.
  await page.evaluate(() => {
    const read = FileReader.prototype.readAsArrayBuffer
    const abort = FileReader.prototype.abort
    let stalled
    window.stopped = 0
    FileReader.prototype.readAsArrayBuffer = function (file) {
      if (file.name === '大型文档.txt' && !window.stopped) {
        stalled = this
        return
      }
      return read.call(this, file)
    }
    FileReader.prototype.abort = function () {
      if (this !== stalled) return abort.call(this)
      window.stopped++
      this.dispatchEvent(new ProgressEvent('abort'))
      this.dispatchEvent(new ProgressEvent('loadend'))
      stalled = undefined
    }
  })
  const a = text('一本.txt', '第一本书的内容。'.repeat(150))
  const b = text('大型文档.txt', '二'.repeat(710000))
  const c = text('三本.txt', '第三本书的内容。'.repeat(120))
  await picker.setInputFiles([a, b, c])
  await progress.getByText('大型文档.txt').waitFor()
  assert.match(await progress.innerText(), /2\s*\/\s*3/)
  await shot('importing')
  await back()
  await report.waitFor()
  assert.equal(await page.evaluate(() => window.stopped), 1)
  assert.match(await report.innerText(), /新导入\s*1/)
  assert.match(await report.innerText(), /待导入\s*2/)
  await shot('paused')
  await report.getByRole('button', { name: '继续导入' }).click()
  await report.waitFor({ state: 'detached' })
  await progress.waitFor({ state: 'detached', timeout: 30000 })
  await page
    .locator('.toast')
    .filter({ hasText: /已导入\s*2/ })
    .waitFor()
  // An invalid file must not hide successfully imported files or count a
  // duplicate as new. Keep the failure visible until dismissed or retried.
  const bad = text('超长的文件名'.repeat(16) + '.unsupported')
  await picker.setInputFiles([a, bad, text('四本.txt')])
  await report.waitFor()
  assert.match(await report.innerText(), /新导入\s*1/)
  assert.match(await report.innerText(), /书库已有\s*1/)
  assert.equal(await report.locator('li').count(), 1)
  assert(await report.getByText('暂不支持这种格式').isVisible())
  for (const [width, height] of [
    [360, 800],
    [800, 360],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height })
    await report.getByRole('button', { name: '重新选择' }).scrollIntoViewIfNeeded()
    assert(await report.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await shot('failed-' + width)
  }
  assert.equal(
    await report.getByRole('button', { name: '重试失败的文件' }).count(),
    0,
    'Unsupported format cannot be retried',
  )
  await back()
  await report.waitFor({ state: 'detached' })
  await page.evaluate(() => {
    const read = FileReader.prototype.readAsArrayBuffer
    window.reads = []
    FileReader.prototype.readAsArrayBuffer = function (file) {
      window.reads.push(file.name)
      if (file.name === '待重试.txt' && !window.failedOnce) {
        window.failedOnce = true
        Object.defineProperty(this, 'error', {
          value: new DOMException('Storage full', 'QuotaExceededError'),
        })
        this.dispatchEvent(new ProgressEvent('error'))
        this.dispatchEvent(new ProgressEvent('loadend'))
        return
      }
      return read.call(this, file)
    }
  })
  await picker.setInputFiles([a, text('待重试.txt', '重新选择这一本。'.repeat(60))])
  await report.getByText('存储空间不足，请清理空间后重试。').waitFor()
  await report.getByRole('button', { name: '重试失败的文件' }).click()
  await page.locator('.reader article').first().waitFor()
  const reads = await page.evaluate(() => window.reads)
  assert.equal(reads.filter((name) => name === '一本.txt').length, 1, 'Retry included completed files')
  assert.equal(reads.filter((name) => name === '待重试.txt').length, 2)
  await page.reload()
  await page.locator('.book-grid').waitFor()
  await picker.setInputFiles([a, c])
  await page.locator('.toast').filter({ hasText: '这些文件已在书库' }).waitFor()

  // Each incoming batch has its own confirmation, separate from the
  // ordinary library picker, even after keyboard dismissal or an app pause.
  const incoming = page.locator('dialog[open][data-kind=open-incoming]')
  const attempts = []
  const onChooser = () => attempts.push('chooser')
  page.on('filechooser', onChooser)
  await page.goto(new URL('?incoming', page.url()).href)
  await incoming.getByText('先不打开.epub').waitFor()
  await page.keyboard.press('Control+o')
  await page.keyboard.press('Escape')
  await incoming.getByText('临时文件.txt').waitFor()
  assert.deepEqual(attempts, [], 'A global shortcut opened the shelf picker over an incoming document')
  await back()
  await incoming.getByText('随读.txt').waitFor()
  const input = incoming.locator('input[type=file]')
  assert.equal(await input.getAttribute('accept'), 'application/x-latice-incoming-3')
  const selecting = page.waitForEvent('filechooser')
  await incoming.getByRole('button', { name: '导入并打开' }).click()
  await (await selecting).setFiles(text('随读.txt', '原页内容。'.repeat(140)))
  await page.locator('.reader article').first().waitFor()
  await progress.waitFor({ state: 'detached' })
  assert.equal(attempts.length, 1)
  page.off('filechooser', onChooser)
  await page.evaluate(() => {
    window.offers.push([4, 2, ''])
    window.dispatchEvent(new Event('latice-incoming'))
  })
  await page.locator('.toast').filter({ hasText: '已收到文件' }).waitFor()
  assert.equal(await incoming.count(), 0, 'An incoming request interrupted active reading')
  await back()
  await incoming.getByText(/待导入\s*2/).waitFor()
  assert.equal(await input.getAttribute('accept'), 'application/x-latice-incoming-4')
  await back()
  assert.deepEqual(await page.evaluate(() => window.offers), [])
  console.log(
    'Import cancel, resume, mixed outcomes, compact UI, queue, keyboard and reading deferral passed',
  )
}
