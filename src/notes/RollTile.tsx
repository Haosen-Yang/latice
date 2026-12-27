import { memo, useLayoutEffect, useRef, type PointerEvent } from 'react'
import { render, sheetHeight, type InkSheet, type Stroke } from './ink'
import { sheetAt } from './ink-edit'

const Tile = memo(
  function Tile({ lines, sheet }: { lines: Stroke[]; sheet: InkSheet }) {
    const tile = useRef<HTMLCanvasElement>(null)
    const height = sheetHeight(lines, sheet)
    useLayoutEffect(() => {
      render(tile.current!, lines, true, height, sheet)
    }, [lines, sheet, height])
    return <canvas aria-hidden="true" ref={tile} width={720} height={Math.ceil(height * 0.72)} />
  },
  (a, b) =>
    a.sheet === b.sheet && a.lines.length === b.lines.length && a.lines.every((s, i) => s === b.lines[i]),
)

export function RollTile({
  page,
  ink,
  sheet,
  span,
  height,
  x,
  y,
  touch,
}: {
  page: number
  ink: Stroke[]
  sheet: InkSheet
  span: number
  height: number
  x: number
  y: number
  touch: (e: PointerEvent<HTMLDivElement>) => void
}) {
  return (
    <div
      className="mi-neighbor"
      data-page={page}
      style={{ width: span, height, transform: 'translate3d(' + x + 'px,' + y + 'px,0)' }}
      onPointerDown={touch}
    >
      <Tile lines={sheetAt(ink, page)} sheet={sheet} />
    </div>
  )
}
