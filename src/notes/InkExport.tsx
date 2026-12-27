import { uiText } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { saveFile } from '../harmony/platform'
import { Drawer } from '../Drawer'
import { render, prepareSheet, type InkSheet, type Stroke } from './ink'
import type { Frame } from './board-view'
import { cropPixels, inkFrame, type InkArea } from './ink-crop'

export function InkExport({
  sheet,
  height,
  page,
  lines,
  selected,
  screen,
  close,
}: {
  sheet: InkSheet
  height: number
  page: number
  lines: Stroke[]
  selected: Stroke[]
  screen: Frame
  close: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [scope, set] = useState<InkArea>(selected.length ? 'selection' : 'screen')
  const [paper, background] = useState(!selected.length)
  const [large, quality] = useState(false)
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const ink = scope === 'selection' ? selected : lines
  const box = inkFrame(scope, ink, sheet, height, screen)
  const limit = document.documentElement.dataset.limited ? 2048 : 3000
  const { width, height: tall } = cropPixels(box, large ? limit : 1600)
  useEffect(() => {
    const el = canvas.current!
    const size = cropPixels(box, 670)
    el.width = size.width
    el.height = size.height
    report('')
    render(el, ink, paper, height, sheet, box)
  }, [scope, paper, lines, selected, height, sheet, screen])
  async function save() {
    if (busy) return
    wait(true)
    report('')
    const image = document.createElement('canvas')
    try {
      if (paper && sheet.photo) await prepareSheet(sheet)
      image.width = width
      image.height = tall
      render(image, ink, paper, height, sheet, box)
      const blob = await new Promise<Blob | null>((done) => image.toBlob(done, 'image/png'))
      if (!blob) throw Error('empty')
      saveFile(
        'latice-手写-' +
          (page + 1) +
          '-' +
          (scope === 'selection' ? '选区' : scope === 'screen' ? '局部' : '整页') +
          '-' +
          Date.now() +
          '.png',
        blob,
      )
      close()
    } catch {
      report('图片生成失败，请降低尺寸或检查原图。')
    } finally {
      image.width = image.height = 1
      wait(false)
    }
  }
  return (
    <Drawer
      kind="ink-export"
      title={uiText('导出手写')}
      short
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="ink-export">
        <div role="group" aria-label={uiText('导出范围')}>
          {(['page', 'screen', 'selection'] as const).map((kind, i) =>
            kind === 'selection' && !selected.length ? null : (
              <button
                type="button"
                key={kind}
                disabled={busy}
                onClick={() => set(kind)}
                aria-pressed={scope === kind}
              >
                {['整页', '当前视图', '选中内容'][i]}
              </button>
            ),
          )}
        </div>
        <div className="ink-sample" data-paper={paper}>
          <canvas ref={canvas} aria-label={uiText('导出预览')} />
        </div>
        <label>
          {uiText('保留纸张和底图')}
          <input
            type="checkbox"
            disabled={busy}
            checked={paper}
            onChange={(e) => background(e.target.checked)}
          />
        </label>
        <label>
          {uiText('高清图片')}{' '}
          <small>
            {width} × {tall}
          </small>
          <input
            type="checkbox"
            disabled={busy}
            checked={large}
            onChange={(e) => quality(e.target.checked)}
          />
        </label>
        {error && <p role="alert">{uiText(error)}</p>}
        <button type="button" disabled={busy || (!paper && !ink.length)} onClick={save}>
          <Download size={18} />
          {busy ? uiText('生成中…') : uiText('导出 PNG')}
        </button>
      </div>
    </Drawer>
  )
}
