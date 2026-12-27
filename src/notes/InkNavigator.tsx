import { uiText } from '../i18n'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronRight,
  Group,
  MapPin,
  MinusCircle,
  LockKeyhole,
  PenLine,
  Highlighter,
  Search,
  Type,
} from 'lucide-react'
import { Drawer } from '../Drawer'
import { fitBoard, type Frame } from './board-view'
import { objects, focusObject } from './ink-objects'
import { layerOf } from './ink-layers'
import { render, type Stroke, type InkSheet, type BoardView } from './ink'
import './ink-navigator.css'

type Camera = Omit<BoardView, 'name'>
type Props = {
  lines: Stroke[]
  sheet: InkSheet
  height: number
  frame?: Frame
  pixels: number
  tall: number
  zoom: number
  close: () => void
  locate: (items: Stroke[], view?: Camera) => void
  update: (views: BoardView[]) => void
}

export function InkNavigator({
  lines,
  sheet,
  height,
  frame,
  pixels,
  tall,
  zoom,
  close,
  locate,
  update,
}: Props) {
  const [query, search] = useState('')
  const [saved, tab] = useState(!!frame)
  const [limit, more] = useState(40)
  const [text, rename] = useState('')
  const name = text.trim()
  const views = sheet.views || []
  const map = useRef<HTMLCanvasElement>(null)
  const box = useMemo(() => fitBoard(lines, sheet, height, 2), [lines, sheet, height])
  const [pointer, move] = useState({
    x: frame ? frame.x + frame.w / 2 : 500,
    y: frame ? frame.y + frame.h / 2 : height / 2,
    k: zoom,
  })
  const list = useMemo(
    () =>
      objects(lines)
        .reverse()
        .map((strokes, index) => {
          const s = strokes[0]
          const text = strokes
            .map((item) => item.text)
            .filter(Boolean)
            .join(' ')
          const title =
            strokes.length > 1 ? '组合 · ' + strokes.length + ' 笔' + (text ? ' · ' + text : '') : text
          const label =
            title ||
            (s.marker ? '荧光笔' : s.brush === 'pencil' ? '铅笔' : '笔迹') + ' ' + (lines.length - index)
          return { strokes, label, layer: layerOf(s), locked: strokes.some((line) => line.locked) }
        }),
    [lines],
  )
  const filtered = query
    ? list.filter((o) => (o.label + ' ' + o.layer).toLowerCase().includes(query.toLowerCase().trim()))
    : list
  useLayoutEffect(() => {
    if (map.current) render(map.current, lines, true, height, sheet, box)
  }, [lines, sheet, height, box])
  function pin(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = (n: number) => Math.max(0, Math.min(1, n))
    move({
      x: box.x + box.w * ratio((e.clientX - rect.left) / rect.width),
      y: box.y + box.h * ratio((e.clientY - rect.top) / rect.height),
      k: zoom,
    })
  }
  const safe = Math.max(Math.abs(pointer.x), Math.abs(pointer.y)) <= 500000
  return (
    <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Drawer kind="ink-navigation" title={frame ? uiText('画布导航') : uiText('本页对象')} close={close}>
        <div className="jn-navigation">
          {frame && (
            <>
              <div className="jn-map">
                <canvas
                  ref={map}
                  aria-label={uiText('画布缩略图')}
                  width={760}
                  height={380}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId)
                    pin(e)
                  }}
                  onPointerMove={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) pin(e)
                  }}
                />
                <i
                  style={{
                    left: ((pointer.x - box.x) / box.w) * 100 + '%',
                    top: ((pointer.y - box.y) / box.h) * 100 + '%',
                    width: (frame.w / box.w) * 100 + '%',
                    height: (frame.h / box.h) * 100 + '%',
                  }}
                />
              </div>
              <div className="jn-row">
                <small>{uiText('拖动缩略图选位置')}</small>
                <button type="button" onClick={() => locate([], pointer)}>
                  {uiText('前往此处')}
                </button>
              </div>
              <div className="jn-tab">
                <button type="button" aria-pressed={saved} onClick={() => tab(true)}>
                  {uiText('定位点')}
                </button>
                <button type="button" aria-pressed={!saved} onClick={() => tab(false)}>
                  {uiText('对象 ·')} {list.length}
                </button>
              </div>
            </>
          )}
          {saved ? (
            <>
              <div className="jn-row">
                <MapPin size={18} />
                <input
                  aria-label={uiText('定位点名称')}
                  maxLength={36}
                  value={text}
                  onChange={(e) => rename(e.target.value)}
                  placeholder={uiText('给当前位置取名')}
                />
                <button
                  type="button"
                  disabled={!name || !safe || views.length >= 24 || views.some((item) => item.name === name)}
                  onClick={() => update([...views, { ...pointer, name }])}
                >
                  {uiText('保存')}
                </button>
              </div>
              {views.length === 0 && <p>{uiText('把常用位置存下来，下次打开就能直接跳到这里。')}</p>}
              {views.length >= 24 && <p>{uiText('本页最多保存 24 个定位点。')}</p>}
              {!safe && <p>{uiText('请先回到笔迹附近再保存定位点。')}</p>}
              {views.some((item) => item.name === name) && <p>{uiText('请换个名称，定位点已存在。')}</p>}
              {views.map((slot, i) => (
                <div className="jn-row" key={i}>
                  <button type="button" className="jn-link" onClick={() => locate([], slot)}>
                    <span>{slot.name}</span>
                    <small>{Math.round(slot.k * 100)}%</small>
                  </button>
                  <button
                    type="button"
                    aria-label={uiText('移除定位点 ') + slot.name}
                    onClick={() => update(views.filter((_, j) => j !== i))}
                  >
                    <MinusCircle size={18} />
                  </button>
                </div>
              ))}
            </>
          ) : (
            <>
              <label className="jn-filter">
                <Search size={17} />
                <input
                  type="search"
                  aria-label={uiText('查找画布对象')}
                  placeholder={uiText('搜索文字、组合或图层')}
                  value={query}
                  onChange={(e) => {
                    search(e.target.value)
                    more(40)
                  }}
                />
              </label>
              {!filtered.length && <p>{query ? uiText('没有匹配的对象。') : uiText('本页还没有笔迹。')}</p>}
              {filtered.slice(0, limit).map(({ strokes, label, layer, locked }, i) => {
                const s = strokes[0]
                const Glyph = strokes.length > 1 ? Group : s.text ? Type : s.marker ? Highlighter : PenLine
                return (
                  <button
                    type="button"
                    key={i}
                    className="jn-object"
                    disabled={!!locked && !frame}
                    onClick={() =>
                      locate(locked ? [] : strokes, frame ? focusObject(strokes, pixels, tall) : undefined)
                    }
                  >
                    <Glyph size={19} color={s.color} />
                    <span>
                      {label}
                      <small>
                        {layer}
                        {locked ? uiText(' · 已锁定') : ''}
                      </small>
                    </span>
                    {locked ? <LockKeyhole size={16} /> : <ChevronRight size={16} />}
                  </button>
                )
              })}
              {limit < filtered.length && (
                <button type="button" onClick={() => more(limit + 80)}>
                  {uiText('显示更多对象')}
                </button>
              )}
            </>
          )}
        </div>
      </Drawer>
    </div>
  )
}
