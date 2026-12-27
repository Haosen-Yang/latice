import { uiText } from '../i18n'
import { Check } from 'lucide-react'
import { useState, useRef, useLayoutEffect } from 'react'
import { Drawer } from '../Drawer'
import { width, type Stroke } from './ink'
import { limit } from './ink-edit'

type Props = {
  original?: Stroke
  seed?: string
  origin?: [number, number, number]
  height: number
  free?: boolean
  color: string
  add: (item: Stroke) => void
  close: () => void
}
export function InkText({ original, seed, origin, height, free, color, add, close }: Props) {
  const [value, setValue] = useState(original?.text || seed || '')
  const [overflow, warn] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const focus = requestAnimationFrame(() => field.current?.focus())
    return () => cancelAnimationFrame(focus)
  }, [])
  function submit() {
    const text = value.trim()
    if (!text) return
    const ctx = document.createElement('canvas').getContext('2d')!
    const size = original
      ? limit((original.points[1][1] - original.points[0][1]) / (original.textLines!.length * 1.35), 15, 120)
      : 42
    ctx.font = size + 'px system-ui, sans-serif'
    const textLines: string[] = []
    for (const row of text.split('\n')) {
      let line = ''
      for (const c of row) {
        if (line && ctx.measureText(line + c).width > 870) {
          textLines.push(line)
          line = ''
        }
        line += c
      }
      textLines.push(line)
    }
    if (textLines.length > 40) {
      warn(true)
      return
    }
    const k = Math.min(1, (height - 50) / (size * 1.35 * textLines.length))
    const w = Math.max(24, ...textLines.map((line) => ctx.measureText(line).width * k))
    const h = size * 1.35 * textLines.length * k
    const x = free
        ? (original?.points[0][0] ?? origin?.[0] ?? (width - w) / 2)
        : limit(original?.points[0][0] ?? origin?.[0] ?? (width - w) / 2, 0, width - w),
      y = free
        ? (original?.points[0][1] ?? origin?.[1] ?? (height - h) / 2)
        : limit(original?.points[0][1] ?? origin?.[1] ?? (height - h) / 2, 0, height - h)
    add({
      color,
      width: 4,
      marker: false,
      ...original,
      text,
      textLines,
      points: [
        [x, y, 1],
        [x + w, y + h, 1],
      ],
    })
  }
  return (
    <div onKeyDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <Drawer
        kind="ink-text"
        title={original ? uiText('编辑文本框') : uiText('添加文本框')}
        short
        close={close}
        action={
          <button
            type="button"
            className="note-save"
            aria-label={uiText('确定文本框')}
            disabled={!value.trim()}
            onClick={submit}
          >
            <Check />
          </button>
        }
      >
        <div className="mi-text">
          <textarea
            ref={field}
            value={value}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
            aria-label={uiText('文本框内容')}
            placeholder={uiText('输入文字…')}
            maxLength={600}
            rows={5}
            onChange={(e) => {
              setValue(e.target.value)
              warn(false)
            }}
          />
          <small role="status">
            {overflow ? uiText('内容超过 40 行，请拆成多个文本框。') : uiText('用套索点选文字可拖动、调色或修改。')}
          </small>
        </div>
      </Drawer>
    </div>
  )
}
