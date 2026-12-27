import { uiText } from '../i18n'
import { Glyph } from '../Glyph'
import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { picture, render, type Stroke } from '../notes/ink'
import { saveFile, startInk, stopInk } from './platform'

export function InkPreview({
  ink,
  reference,
  change,
}: {
  ink: Stroke[]
  reference?: string
  change: (value: Stroke[]) => void
}) {
  const board = useRef<HTMLCanvasElement>(null)
  const [error, show] = useState('')
  const callback = useRef(change)
  callback.current = change
  function open() {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    show(startInk(ink, reference, (next) => callback.current(next)) ? '' : '手写板未就绪，请重新打开。')
  }
  useEffect(() => {
    open()
    return stopInk
  }, [])
  useEffect(() => {
    if (board.current) render(board.current, ink, true)
  }, [ink])
  return (
    <section className="ink-panel">
      <button type="button" className="harmony-draw" onClick={open}>
        <canvas width={1000} height={600} aria-label={uiText('手写预览')} ref={board} />
        <span className="inline">
          <Glyph name="nib" size={18} />
          {ink.length ? uiText('继续手写') : uiText('打开全屏手写板')}
        </span>
      </button>
      {error && <p className="error">{uiText(error)}</p>}
      {!!ink.length && (
        <button
          type="button"
          className="inline pen-export"
          onClick={async () => {
            const image = await (await fetch(picture(ink))).blob()
            saveFile('latice-手写-' + Date.now() + '.png', image)
          }}
        >
          <Download size={15} />
          {uiText('导出图片')}
        </button>
      )}
    </section>
  )
}
