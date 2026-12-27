import { uiText, interfaceLocale } from '../i18n'
import { useRef, useLayoutEffect } from 'react'
import { Ellipsis, Circle, CircleCheck, Pin, Image as Photo, PenLine } from 'lucide-react'
import { render, sheetHeight, type Stroke, type InkSheet } from './ink'
import { sheetAt } from './ink-edit'
import { notebook } from '../library'
import type { Entry } from './review'
import { noteLines } from './writingText'
import './gallery.css'

function Miniature({ ink, sheets }: { ink: Stroke[]; sheets?: InkSheet[] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const index = ink.length ? (ink[0].sheet ?? 0) : Math.max(0, sheets?.findIndex((s) => s.photo) ?? 0)
  const page = sheets?.[index]
  useLayoutEffect(() => {
    const canvas = ref.current!
    const lines = sheetAt(ink, index)
    const height = sheetHeight(lines, page)
    canvas.height = Math.ceil(0.32 * height)
    render(canvas, lines, true, height, page)
  }, [index, page, ink])
  return <canvas width="320" ref={ref} aria-hidden="true" />
}
export function NoteTile({
  entry,
  open,
  menu,
  checked,
}: {
  entry: Entry
  open: () => void
  menu: () => void
  checked?: boolean
}) {
  const { mark, book } = entry
  const free = book.id === notebook.id
  const title = mark.label || book.title
  const photo = mark.photos?.[0]
  const hasInk = !!(mark.ink?.length || mark.sheets?.some((s) => s.photo))
  const caption = Array.from(noteLines((mark.note || mark.quote).slice(0, 280)), (line) => line.text)
    .filter((s) => s && s !== title)
    .join('\n')
  const Pick = checked ? CircleCheck : Circle
  return (
    <article
      className="nt-tile"
      data-checked={checked}
      onContextMenu={(e) => {
        e.preventDefault()
        if (checked === undefined) menu()
      }}
    >
      <button type="button" aria-label={title} aria-pressed={checked} onClick={open}>
        <span className="nt-mini">
          {hasInk ? (
            <Miniature ink={mark.ink || []} sheets={mark.sheets} />
          ) : photo ? (
            <img src={photo} alt="" loading="lazy" />
          ) : (
            <span>{caption || title}</span>
          )}
          {checked !== undefined ? <Pick /> : mark.pinned && <Pin />}
        </span>
        <strong className="cut">{title}</strong>
        <small className="cut">
          {hasInk ? <PenLine /> : photo ? <Photo /> : null}
          {mark.folder ||
            (!free
              ? book.title
              : new Date(mark.modifiedAt || mark.id).toLocaleDateString(interfaceLocale(), {
                  month: 'short',
                  day: 'numeric',
                }))}
        </small>
      </button>
      {checked === undefined && (
        <button type="button" aria-label={uiText('整理「') + title + '」'} onClick={menu}>
          <Ellipsis />
        </button>
      )}
    </article>
  )
}
