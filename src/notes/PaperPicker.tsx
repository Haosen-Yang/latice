import { uiText } from '../i18n'
import { useLayoutEffect, useRef, useState } from 'react'
import { Check, X, SlidersHorizontal, Trash2 } from 'lucide-react'
import { drawPaper, templates, tints, portraitHeight, validGuide, type PaperGuide } from './paper'
export function PaperLayer({
  paper,
  tint,
  height,
  guide,
  preview = false,
}: {
  paper: number
  tint: number
  height: number
  guide?: PaperGuide
  preview?: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const size = preview ? 280 : 1200
  useLayoutEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    ctx.setTransform(size / 1000, 0, 0, size / 1000, 0, 0)
    drawPaper(ctx, paper, tint, height, guide)
  }, [size, paper, tint, height, guide])
  return (
    <canvas
      className="mi-background"
      aria-hidden="true"
      width={size}
      height={Math.round((size * height) / 1000)}
      ref={ref}
    />
  )
}
type Preset = { paper: number; tint: number; guide?: PaperGuide }
const storageKey = 'latice-paper-guides'
function savedPapers(): Preset[] {
  const value = localStorage.getItem(storageKey)
  if (!value) return []
  try {
    const items: Preset[] = JSON.parse(value)
    return items.filter(
      (s) =>
        s?.guide &&
        validGuide(s.guide) &&
        Number.isInteger(s.paper) &&
        s.paper >= 0 &&
        s.paper <= 3 &&
        !!tints[s.tint],
    )
  } catch {
    return []
  }
}
export function PaperPicker({
  current,
  close,
  apply,
}: {
  current: Preset
  close: () => void
  apply: (paper: number, tint: number, guide?: PaperGuide) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [{ paper, tint, guide }, choose] = useState<Preset>({
    paper: current.paper,
    tint: current.tint,
    guide: current.guide,
  })
  const [saved, setSaved] = useState(savedPapers)
  const [custom, edit] = useState(false)
  const previous = useRef<Preset>(current)
  function cancelEdit() {
    choose(previous.current)
    edit(false)
  }
  const pattern = paper === 4 ? 1 : paper === 5 ? 2 : paper <= 3 ? paper : 2
  const sample = guide ?? {
    fill: tints[tint][1],
    rule: '#55708f',
    spacing: paper === 1 ? 60 : paper === 4 ? 90 : paper === 5 ? 32 : 50,
    strength: 30,
  }
  const tintIndex = guide ? tints.findIndex(([, fill]) => guide.fill === fill) : tint
  const setGuide = (options: Partial<PaperGuide>) =>
    choose({ paper: pattern, tint, guide: { ...sample, ...options } })
  const update = (list: Preset[]) => {
    localStorage.setItem(storageKey, JSON.stringify(list))
    setSaved(list)
  }
  const saveTemplate = () => {
    const next = { paper: pattern, tint, guide: sample }
    const others = saved.filter(
      (s) => s.paper !== pattern || JSON.stringify(s.guide) !== JSON.stringify(sample),
    )
    update([next, ...others].slice(0, 12))
    choose(next)
    edit(false)
  }
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className="paper-chooser"
      aria-label={uiText('选择纸张')}
      ref={ref}
      onClick={(e) => {
        if (e.target === e.currentTarget) custom ? cancelEdit() : close()
      }}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (custom) cancelEdit()
        else close()
      }}
    >
      <div className="paper-panel">
        <header>
          <button
            type="button"
            className="phone-bubble"
            aria-label={uiText('取消')}
            onClick={() => (custom ? cancelEdit() : close())}
          >
            <X />
          </button>
          <strong>{custom ? uiText('自定义模板') : uiText('纸张')}</strong>
          <button
            type="button"
            className="phone-bubble solid"
            aria-label={uiText('完成')}
            onClick={() => apply(paper, tint, guide)}
          >
            <Check />
          </button>
        </header>
        {custom ? (
          <div className="mi-custom-paper">
            <div className="mi-guide-preview">
              <PaperLayer paper={pattern} tint={tint} height={470} guide={sample} />
            </div>
            <div className="mi-guide-kinds" role="group" aria-label={uiText('模板版式')}>
              {templates.slice(0, 4).map((label, id) => (
                <button
                  type="button"
                  key={label}
                  aria-pressed={id === pattern}
                  onClick={() => choose({ paper: id, tint, guide: sample })}
                >
                  {uiText(label)}
                </button>
              ))}
            </div>
            <label>
              {uiText('纸张颜色')}
              <input
                type="color"
                aria-label={uiText('纸张颜色')}
                value={sample.fill}
                onChange={(e) => setGuide({ fill: e.target.value })}
              />
            </label>
            {pattern !== 0 && (
              <>
                <label>
                  {uiText('格线颜色')}
                  <input
                    type="color"
                    aria-label={uiText('格线颜色')}
                    value={sample.rule}
                    onChange={(e) => setGuide({ rule: e.target.value })}
                  />
                </label>
                <label>
                  {uiText('格线间距')}
                  <input
                    type="range"
                    aria-label={uiText('格线间距')}
                    min={24}
                    max={120}
                    step={2}
                    value={sample.spacing}
                    style={{ backgroundSize: ((sample.spacing - 24) / 96) * 100 + '% 4px,100% 4px' }}
                    onChange={(e) => setGuide({ spacing: +e.target.value })}
                  />
                  <output>{sample.spacing}</output>
                </label>
                <label>
                  {uiText('格线深浅')}
                  <input
                    type="range"
                    aria-label={uiText('格线深浅')}
                    min={5}
                    max={80}
                    value={sample.strength}
                    style={{ backgroundSize: ((sample.strength - 5) / 75) * 100 + '% 4px,100% 4px' }}
                    onChange={(e) => setGuide({ strength: +e.target.value })}
                  />
                  <output>{sample.strength}%</output>
                </label>
              </>
            )}
            <button className="mi-template-save" type="button" onClick={saveTemplate}>
              {uiText('存为我的模板')}
            </button>
            <p>{uiText('点右上角直接应用。保存的模板可在其他笔记里复用，最多保留最近 12 款。')}</p>
          </div>
        ) : (
          <>
            <button
              type="button"
              className="mi-template-open"
              onClick={() => {
                previous.current = { paper, tint, guide }
                choose({ paper: pattern, tint, guide: sample })
                edit(true)
                if (ref.current) ref.current.scrollTop = 0
              }}
            >
              <SlidersHorizontal size={18} />
              {uiText('自定义模板')}
            </button>
            {!!saved.length && (
              <>
                <div className="jp-label">
                  <strong>{uiText('我的模板')}</strong>
                  <span>{saved.length}</span>
                </div>
                <div className="mi-template-list">
                  {saved.map((s, i) => (
                    <div key={i}>
                      <button
                        type="button"
                        aria-label={uiText('使用模板 ') + (i + 1)}
                        aria-pressed={paper === s.paper && JSON.stringify(s.guide) === JSON.stringify(guide)}
                        onClick={() => choose(s)}
                      >
                        <PaperLayer {...s} height={portraitHeight} preview />
                      </button>
                      <button
                        type="button"
                        aria-label={uiText('移除模板 ') + (i + 1)}
                        onClick={() => update(saved.filter((item) => item !== s))}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
            <div className="jp-label">
              <strong>{uiText('底色')}</strong>
              <span>{tints[tintIndex]?.[0] ?? uiText('自定')}</span>
            </div>
            <div className="paper-tints">
              {tints.map(([name, fill], i) => (
                <button
                  type="button"
                  key={name}
                  aria-label={name}
                  aria-pressed={tintIndex === i}
                  onClick={() =>
                    choose({ paper, tint: i, guide: guide ? { ...guide, fill: tints[i][1] } : undefined })
                  }
                >
                  <i style={{ background: fill }}>{tintIndex === i && <Check />}</i>
                </button>
              ))}
            </div>
            <div className="jp-label">
              <strong>{uiText('版式')}</strong>
              <span>
                {guide ? uiText('自定 · ') : ''}
                {templates[paper]}
              </span>
            </div>
            <div className="paper-templates">
              {templates.map((name, i) => (
                <button
                  type="button"
                  key={name}
                  aria-pressed={!guide && paper === i}
                  onClick={() => choose({ paper: i, tint })}
                >
                  <span className="jp-template">
                    <PaperLayer paper={i} tint={tint} height={portraitHeight} preview />
                    {!guide && paper === i && (
                      <span>
                        <Check />
                      </span>
                    )}
                  </span>
                  {name}
                </button>
              ))}
            </div>
            <p>{uiText('只更换当前页。新建纸张会沿用这次的选择。')}</p>
          </>
        )}
      </div>
    </dialog>
  )
}
