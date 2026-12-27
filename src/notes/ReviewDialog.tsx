import { uiText } from '../i18n'
import { Written } from './Writing'
import { PhotoStrip } from './Photos'
import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check, CircleCheck, RotateCcw, Undo2, X } from 'lucide-react'
import { notebook, readJson } from '../library'
import { Thumbnail } from './InkPad'
import { hasCard, nextSchedule, reviewText, scheduleKey, type Entry, type Schedule } from './review'
import './review.css'

type Props = { entries: Entry[]; close: () => void; jump?: (entry: Entry) => void }
const shortDate = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' })

function start(entries: Entry[]) {
  const now = Date.now()
  const cards = entries.filter(hasCard).map((entry) => ({
    entry,
    progress: readJson<Schedule>(scheduleKey(entry.key), { level: 0, due: 0 }),
  }))
  const queue = cards.filter((card) => card.progress.due <= now)
  return { cards, queue, total: queue.length, practice: false }
}

export function Review({ entries, close, jump }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [round, setRound] = useState(() => start(entries))
  const { cards, queue, total, practice } = round
  const [undo, setUndo] = useState<{
    round: typeof round
    write?: { key: string; before: string | null; after: string }
  }>()
  const [changed, setChanged] = useState(false)
  const [shown, reveal] = useState(false)
  const [warning, warn] = useState(false)
  const current = queue[0]
  const prompt = current && reviewText(current.entry.mark)
  const source = current?.entry.book.id !== notebook.id
  const next = cards.reduce((soonest, card) => Math.min(soonest, card.progress.due), Infinity)

  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0
    dialog.current!.focus({ preventScroll: true })
  }, [queue])
  useLayoutEffect(() => {
    if (shown) body.current?.querySelector('.rv-answer')?.scrollIntoView({ block: 'nearest' })
  }, [shown])

  function ungrade() {
    if (!undo) return
    if (undo.write) {
      const { key, before, after } = undo.write
      try {
        // Do not overwrite a concurrent review in another tab.
        if (localStorage.getItem(key) !== after) {
          setChanged(true)
          setUndo(undefined)
          return
        }
        if (before === null) localStorage.removeItem(key)
        else localStorage.setItem(key, before)
      } catch {
        warn(true)
        return
      }
    }
    setRound(undo.round)
    setUndo(undefined)
    reveal(true)
  }

  function grade(remembered: boolean) {
    setChanged(false)
    let write: NonNullable<typeof undo>['write']
    const remaining = queue.slice(1)
    let updated = cards
    let repeat = current
    if (!practice) {
      const progress = nextSchedule(current.progress.level, remembered)
      try {
        const key = scheduleKey(current.entry.key)
        const before = localStorage.getItem(key),
          after = JSON.stringify(progress)
        localStorage.setItem(key, after)
        write = { key, before, after }
      } catch {
        warn(true)
      }
      repeat = { ...current, progress }
      updated = cards.map((card) => (card === current ? repeat : card))
    }
    if (!remembered) remaining.push(repeat)
    setUndo({ round, write })
    setRound({ cards: updated, queue: remaining, total, practice })
    reveal(false)
  }

  return (
    <dialog
      ref={dialog}
      className="mk-review"
      aria-label={uiText('复习笔记')}
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
      onClick={(event) => {
        if (event.target === dialog.current) close()
      }}
      onKeyDown={(event) => {
        event.stopPropagation()
        if ((event.target as Element).closest('dialog') !== dialog.current) return
        if (
          undo &&
          event.ctrlKey !== event.metaKey &&
          !event.shiftKey &&
          !event.altKey &&
          event.key.toLowerCase() === 'z'
        ) {
          event.preventDefault()
          if (!event.repeat) ungrade()
          return
        }
        if (!current || event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing)
          return
        if (event.key === ' ' && !shown && !(event.target instanceof HTMLButtonElement)) {
          event.preventDefault()
          if (!event.repeat) reveal(true)
        } else if (shown && !event.repeat && (event.key === '1' || event.key === '2')) {
          event.preventDefault()
          grade(event.key === '2')
        }
      }}
    >
      <div className="rv-panel">
        <div className="rv-toolbar">
          <div className="rv-left">
            <button className="icon" aria-label={uiText('结束复习')} onClick={close}>
              <X size={19} />
            </button>
            {undo && (
              <button
                className="icon"
                title={uiText('撤销评分')}
                aria-label={uiText('撤销评分')}
                aria-keyshortcuts="Control+z Meta+z"
                onClick={ungrade}
              >
                <Undo2 size={18} />
              </button>
            )}
          </div>
          <strong>{practice ? uiText('自由练习') : uiText('复习笔记')}</strong>
          <span>{current && total - queue.length + 1 + ' / ' + total}</span>
        </div>
        {current && (
          <progress
            className="rv-progress"
            aria-label={uiText('本轮复习进度')}
            max={total}
            value={total - queue.length + 1}
          />
        )}
        {warning && <p role="alert">{uiText('本机无法保存复习进度，本轮仍可继续。')}</p>}
        {changed && <p role="alert">{uiText('复习进度已在别处更新，保留了新进度。')}</p>}
        {current ? (
          <>
            <div className="rv-body" ref={body} aria-live="polite">
              <div className="rv-source">
                {source && jump ? (
                  <button title={uiText('回到原文')} onClick={() => jump(current.entry)}>
                    <span className="cut">
                      {current.entry.book.title} · {current.entry.mark.label}
                    </span>
                    <ArrowUpRight size={15} />
                  </button>
                ) : (
                  <span>
                    {source
                      ? current.entry.book.title
                      : uiText('随手记 · ') + shortDate.format(current.entry.mark.id)}
                  </span>
                )}
              </div>
              <p className="rv-prompt" data-long={prompt.front.length > 50}>
                {prompt.front}
              </p>
              {shown && (
                <div className="rv-answer">
                  <strong>{uiText('答案')}</strong>
                  {prompt.answer && (
                    <p>
                      <Written text={prompt.answer} />
                    </p>
                  )}
                  {!!current.entry.mark.ink?.length && (
                    <Thumbnail ink={current.entry.mark.ink} sheets={current.entry.mark.sheets} />
                  )}
                  <PhotoStrip photos={current.entry.mark.photos} />
                  {prompt.source && <blockquote>{prompt.source}</blockquote>}
                </div>
              )}
            </div>
            {shown && !practice && (
              <span className="rv-next">
                {uiText('记住后，下次复习在')} {shortDate.format(nextSchedule(current.progress.level, true).due)}
              </span>
            )}
            <div className="rv-actions">
              {shown ? (
                <>
                  <button
                    className="secondary"
                    aria-keyshortcuts="1"
                    title={uiText('按 1，本轮稍后再练')}
                    onClick={() => grade(false)}
                  >
                    <RotateCcw size={17} /> {uiText('重来')} <kbd>1</kbd>
                  </button>
                  <button
                    className="primary"
                    aria-keyshortcuts="2"
                    title={uiText('按 2，移到下一张')}
                    onClick={() => grade(true)}
                  >
                    <Check size={17} /> {uiText('记住')} <kbd>2</kbd>
                  </button>
                </>
              ) : (
                <button key="show" className="primary" aria-keyshortcuts="Space" onClick={() => reveal(true)}>
                  {uiText('显示答案')} <kbd>{uiText('空格')}</kbd>
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="rv-body rv-finish" aria-live="polite">
              <CircleCheck size={38} strokeWidth={1.5} />
              <strong>{total ? uiText('本轮完成') : uiText('今天已复习完')}</strong>
              <p>
                {total > 0 && uiText('共 ') + total + uiText(' 条 · ')}
                {Number.isFinite(next) ? uiText('下次复习 ') + shortDate.format(next) : uiText('暂时没有可复习的笔记')}
              </p>
            </div>
            <div className="rv-actions">
              <button
                className="secondary"
                title={uiText('练习全部，不更改复习计划')}
                disabled={!cards.length}
                onClick={() => {
                  setUndo(undefined)
                  setRound({ cards, queue: cards, total: cards.length, practice: true })
                }}
              >
                {uiText('全部再练')}
              </button>
              <button className="primary" onClick={close}>
                {uiText('完成')}
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  )
}
