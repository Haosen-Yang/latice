import { uiText } from '../i18n'
import { useState } from 'react'
import {
  Check,
  MapPinned,
  ScanText,
  Layers,
  LockKeyhole,
  LockKeyholeOpen,
  Pencil,
  Plus,
  ArrowUpToLine,
  ArrowDownToLine,
  MoveRight,
} from 'lucide-react'
import { Drawer } from '../Drawer'
import type { Stroke } from './ink'
import { layerRows, layerOf, lockLayer, validLayer, moveToLayer } from './ink-layers'

export function InkLayers({
  lines,
  active,
  selected,
  apply,
  navigate,
  find,
  close,
}: {
  lines: Stroke[]
  active: string
  selected: Stroke[]
  apply: (name: string, next: Stroke[], highlight?: Stroke[]) => void
  close: () => void
  navigate: () => void
  find: () => void
}) {
  const rows = layerRows(lines, active)
  const current = rows.find((r) => r.name === active)!
  const [mode, set] = useState<'' | 'rename' | 'new' | 'move'>('')
  const [name, change] = useState('')
  const label = name.trim(),
    duplicate = rows.some((r) => r.name === label)
  const invalid = !validLayer(label) || duplicate
  function move(label: string) {
    const before = new Set(lines)
    const next = moveToLayer(lines, selected, label)
    if (next !== lines)
      apply(
        label,
        next,
        next.filter((s) => !before.has(s)),
      )
  }
  function submit() {
    if (invalid) return
    if (mode === 'move') return move(label)
    if (mode === 'rename') {
      const picked = new Set(selected)
      const renamed = lines.map((s) => (layerOf(s) === active ? { ...s, layer: label } : s))
      return apply(
        label,
        renamed,
        renamed.filter((_, i) => picked.has(lines[i])),
      )
    }
    apply(label, lines)
  }
  function order(top: boolean) {
    const items = lines.filter((s) => layerOf(s) === active)
    const rest = lines.filter((s) => layerOf(s) !== active)
    apply(active, top ? [...rest, ...items] : [...items, ...rest], selected)
  }
  return (
    <div onKeyDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <Drawer
        title={
          mode === 'rename'
            ? uiText('重命名图层')
            : mode === 'new'
              ? uiText('新建图层')
              : mode === 'move'
                ? uiText('选区移至')
                : uiText('本页图层')
        }
        short
        kind="ink-layers"
        close={close}
        back={mode ? () => set('') : undefined}
        action={
          mode ? (
            <button
              className="note-save"
              type="button"
              aria-label={uiText('确认图层')}
              disabled={invalid}
              onClick={submit}
            >
              <Check />
            </button>
          ) : undefined
        }
      >
        <div className="ink-layers">
          {mode && (
            <div className="ink-layer-name">
              <input
                type="text"
                aria-label={uiText('图层名称')}
                value={name}
                autoFocus
                maxLength={24}
                placeholder={mode === 'move' ? uiText('输入新图层名称') : uiText('图层名称')}
                onChange={(e) => change(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    submit()
                  }
                }}
              />
              {duplicate && label !== active && <small>{uiText('已有同名图层')}</small>}
            </div>
          )}
          {(!mode || mode === 'move') &&
            rows.map((item) => (
              <div key={item.name} className="ink-layer-row">
                <button
                  type="button"
                  disabled={mode === 'move' && (item.locked || item.name === active)}
                  aria-label={uiText('切换图层 · ') + item.name}
                  aria-pressed={item.name === active}
                  onClick={() =>
                    mode === 'move'
                      ? move(item.name)
                      : apply(item.name, lines, item.name === active ? selected : undefined)
                  }
                >
                  {item.name === active ? <Check /> : <Layers />}
                  <span>{item.name}</span>
                  <small>{item.count} {uiText('项')}</small>
                </button>
                {!mode && (
                  <button
                    type="button"
                    disabled={!item.count}
                    aria-label={(item.locked ? uiText('解锁') : uiText('锁定')) + uiText('图层 · ') + item.name}
                    onClick={() => apply(active, lockLayer(lines, item.name, !item.locked))}
                  >
                    {item.locked ? <LockKeyhole /> : <LockKeyholeOpen />}
                  </button>
                )}
              </div>
            ))}
          {!mode && (
            <>
              <button type="button" className="ink-layer-move" onClick={navigate}>
                <MapPinned />
                {uiText('本页对象')}
              </button>
              <button type="button" className="ink-layer-move" onClick={find}>
                <ScanText />
                {uiText('手写检索')}
              </button>
              <div className="ink-layer-actions">
                <button
                  type="button"
                  onClick={() => {
                    change('')
                    set('new')
                  }}
                >
                  <Plus />
                  {uiText('新建')}
                </button>
                <button
                  type="button"
                  disabled={current.locked}
                  onClick={() => {
                    change(active)
                    set('rename')
                  }}
                >
                  <Pencil />
                  {uiText('改名')}
                </button>
                <button
                  type="button"
                  disabled={current.locked || !current.count || rows[0] === current}
                  onClick={() => order(true)}
                >
                  <ArrowUpToLine />
                  {uiText('置顶')}
                </button>
                <button
                  type="button"
                  disabled={current.locked || !current.count || rows.at(-1) === current}
                  onClick={() => order(false)}
                >
                  <ArrowDownToLine />
                  {uiText('置底')}
                </button>
              </div>
              {!!selected.length && (
                <button
                  className="ink-layer-move"
                  type="button"
                  onClick={() => {
                    change('')
                    set('move')
                  }}
                >
                  <MoveRight />
                  {uiText('将选区移至其他图层')}
                </button>
              )}
            </>
          )}
          <p>
            {mode === 'move'
              ? uiText('选择目标图层，或输入新名称后点右上角完成。')
              : uiText('只编辑当前层。锁定可保护笔迹和文字，页面整理仍可移除整页。空图层在写入内容后保存。')}
          </p>
        </div>
      </Drawer>
    </div>
  )
}
