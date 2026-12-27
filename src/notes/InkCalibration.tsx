import { uiText } from '../i18n'
import { useRef, useState, type PointerEvent } from 'react'
import { RotateCcw } from 'lucide-react'
import { calibrated, pressureRange, stylusForce, type PressureRange } from './ink-dynamics'
import { paint, type Stroke } from './ink'

export function InkCalibration({
  range,
  save,
  nib,
  sensitivity,
  color,
  width,
}: {
  range?: PressureRange
  save: (v: PressureRange | undefined) => void
  nib: 'pen' | 'ball' | 'pencil'
  sensitivity: number
  color: string
  width: number
}) {
  const scratch = useRef<HTMLCanvasElement>(null)
  const samples = useRef<number[]>([])
  const stroke = useRef<Stroke | undefined>(undefined)
  const [candidate, offer] = useState<PressureRange>()
  const [hint, say] = useState('')
  function clear() {
    const el = scratch.current!
    el.getContext('2d')!.clearRect(0, 0, el.width, el.height)
    samples.current = []
    offer(undefined)
    say('')
  }
  function ink(e: PointerEvent<HTMLCanvasElement>) {
    const canvas = e.currentTarget,
      line = stroke.current
    if (!canvas.hasPointerCapture(e.pointerId) || !line) return
    const rect = canvas.getBoundingClientRect(),
      ctx = canvas.getContext('2d')!
    const from = line.points.length
    const data = e.nativeEvent.getCoalescedEvents?.()
    for (const p of data?.length ? data : [e.nativeEvent]) {
      if (!p.pressure) continue
      const input = calibrated(p.pressure, range)
      const force = stylusForce(input, sensitivity, nib === 'ball' ? 'pen' : nib, p.tiltX, p.tiltY)
      if (samples.current.length < 1600) samples.current.push(p.pressure)
      line.points.push([
        ((p.clientX - rect.left) * canvas.width) / rect.width,
        ((p.clientY - rect.top) * canvas.height) / rect.height,
        force,
      ])
    }
    paint(ctx, line, from)
  }
  function end() {
    stroke.current = undefined
    const next = pressureRange(samples.current)
    offer(next)
    say(
      next
        ? '已测得轻重范围 ' + Math.round(next.soft * 100) + '–' + Math.round(next.firm * 100) + '%'
        : samples.current.length < 20
          ? '再写几笔，从轻到重。'
          : '压力变化太小，请轻重交替试写。',
    )
    if (!next && samples.current.length >= 1600) samples.current = []
  }
  return (
    <details
      className="ink-calibration"
      onToggle={(e) => {
        if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'nearest' })
      }}
    >
      <summary>
        {uiText('试写与压感校准')} <span>{range ? uiText('已校准') : uiText('默认')}</span>
      </summary>
      <p>
        {uiText('请用触控笔从轻到重写几个字。试写不会存入笔记。')}{nib === 'ball' ? uiText('圆珠笔等宽，试写暂用钢笔。') : ''}
      </p>
      <canvas
        ref={scratch}
        aria-label={uiText('压感试写区')}
        width={720}
        height={250}
        onPointerDown={(e) => {
          if (e.pointerType !== 'pen') {
            if (!stroke.current) say('此处仅支持触控笔校准。')
            return
          }
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          stroke.current = {
            points: [],
            marker: false,
            width: Math.max(4, width * 1.5),
            color,
            ...(nib === 'pencil' ? { brush: 'pencil' as const } : {}),
          }
          ink(e)
        }}
        onPointerMove={ink}
        onPointerUp={end}
        onPointerCancel={() => {
          stroke.current = undefined
        }}
        onContextMenu={(e) => e.preventDefault()}
      />
      <p role="status">{hint || uiText('写完松笔，确认合适后应用。')}</p>
      <div>
        <button type="button" onClick={clear} aria-label={uiText('清除试写')}>
          <RotateCcw size={17} />
        </button>
        <button
          type="button"
          onClick={() => {
            save(undefined)
            clear()
            say('已恢复默认压感。')
          }}
          disabled={!range}
        >
          {uiText('恢复默认')}
        </button>
        <button
          type="button"
          disabled={!candidate}
          onClick={() => {
            save(candidate)
            clear()
            say('已应用，可以继续试写。')
          }}
        >
          {uiText('应用校准')}
        </button>
      </div>
    </details>
  )
}
