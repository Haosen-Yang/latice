import { uiText } from '../i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, Search, ScanText, SquarePen, Trash2 } from 'lucide-react'
import { Drawer } from '../Drawer'
import type { InkSheet, Stroke } from './ink'
import { inkImage, inkWorker, knownInk } from './ink-recognition'
import { examples, forget } from './ink-glyph'
import './ink-search.css'

type Props = {
  groups: Stroke[][]
  page: number
  sheets: InkSheet[]
  done: (next: InkSheet[], target: number) => void
}
export function InkSearch({ groups, page, sheets, done }: Props) {
  const [draft, set] = useState(sheets)
  const [current, choose] = useState(page)
  const [query, filter] = useState('')
  const [busy, wait] = useState(false)
  const [message, notify] = useState('')
  const [clear, confirm] = useState(false)
  const [limit, more] = useState(60)
  const [replacement, propose] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const [learned, count] = useState(() => examples().length)
  const run = useRef<AbortController | null>(null)
  const worker = useRef<import('tesseract.js').Worker | null>(null)
  const text = draft[current].transcript || ''
  const entries = useMemo(
    () =>
      groups.map((strokes) =>
        strokes
          .map((s) => s.text)
          .filter(Boolean)
          .join(' '),
      ),
    [groups],
  )
  const rows = useMemo(() => {
    const term = query.trim().normalize('NFKC').toLowerCase()
    const list: { i: number; content: string }[] = []
    for (let i = 0; i < draft.length; i++) {
      const value = [draft[i].transcript, entries[i]].filter(Boolean).join(' ')
      const hit = term ? value.normalize('NFKC').toLowerCase().indexOf(term) : 0
      if (hit < 0) continue
      const from = Math.max(0, hit - 12)
      list.push({ i, content: (from ? '…' : '') + value.slice(from, from + 90) })
    }
    return list
  }, [query, draft, entries])
  function update(i: number, text: string) {
    set((prev) => prev.map((s, j) => (j === i ? { ...s, transcript: text.slice(0, 50000) || undefined } : s)))
  }
  function cancel() {
    run.current?.abort()
    run.current = null
    void worker.current?.terminate()
    worker.current = null
  }
  useEffect(() => cancel, [])
  function close(index = page) {
    cancel()
    done(draft, index)
  }
  async function scan(all: boolean) {
    if (run.current) return
    const pages = all
      ? draft
          .map((_, i) => i)
          .filter((i) => !draft[i].transcript?.trim() && groups[i].some((s) => !s.text && !s.marker))
      : [current]
    if (!pages.length) {
      notify(uiText('没有待识别的手写页。'))
      return
    }
    const task = new AbortController()
    run.current = task
    propose('')
    wait(true)
    const canvas = document.createElement('canvas')
    let updated = 0,
      step = 0
    try {
      for (const i of pages) {
        const { words, unknown } = knownInk(groups[i])
        const label = '第 ' + (i + 1) + ' 页 · '
        notify(uiText(label) + uiText('正在准备本机识别'))
        if (unknown.length) {
          if (!worker.current) {
            const local = await inkWorker((ratio) => {
              if (!task.signal.aborted)
                notify(
                  ratio < 0
                    ? uiText('识别遇到问题，可中止后重试')
                    : uiText('本机识别 ') + Math.round(((step + ratio) * 100) / pages.length) + '%',
                )
            })
            if (task.signal.aborted) {
              void local.terminate()
              return
            }
            worker.current = local
          }
          inkImage(canvas, unknown)
          const result = await worker.current.recognize(canvas)
          if (task.signal.aborted) return
          words.push(result.data.text.trim().replace(/(\p{Script=Han}) +(?=\p{Script=Han})/gu, '$1'))
        }
        const result = words.filter(Boolean).join('\n')
        if (result) {
          if (!all && draft[i].transcript?.trim() && draft[i].transcript !== result) {
            propose(result)
            notify(uiText('原来的校订已保留。请核对新结果后再决定是否替换。'))
            return
          }
          update(i, result)
          updated++
        }
        step++
      }
      notify(updated ? uiText('已识别 ') + updated + uiText(' 页，请核对。') : uiText('未识别到清晰文字，请手动补充。'))
    } catch {
      if (!task.signal.aborted) notify(uiText('识别未完成。已保留成功的页面。'))
    } finally {
      canvas.width = canvas.height = 1
      if (run.current === task) {
        cancel()
        wait(false)
      }
    }
  }
  return (
    <div onKeyDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <Drawer kind="ink-search" title={uiText('手写检索')} done close={() => close()}>
        <div className="jn-search">
          <label>
            <Search size={16} />
            <input
              type="search"
              aria-label={uiText('搜索手写页')}
              placeholder={uiText('查找手写文字或文本框')}
              value={query}
              onChange={(e) => {
                filter(e.target.value)
                more(60)
              }}
            />
          </label>
          {!query && (
            <>
              <h3>{uiText('第')} {current + 1} {uiText('页')}</h3>
              <textarea
                ref={field}
                rows={4}
                maxLength={50000}
                value={text}
                disabled={busy}
                aria-label={uiText('本页手写文字')}
                placeholder={uiText('识别后可校订，也可输入关键字。原笔迹始终保留。')}
                onChange={(e) => update(current, e.target.value)}
              />
              <div className="jn-scan-buttons">
                {busy ? (
                  <button
                    type="button"
                    onClick={() => {
                      cancel()
                      wait(false)
                      notify(uiText('已停止，已完成的文字已保留。'))
                    }}
                  >
                    {uiText('停止识别')}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={!groups[current].some((s) => !s.text && !s.marker)}
                      onClick={() => void scan(false)}
                    >
                      <ScanText size={17} />
                      {uiText('识别本页')}
                    </button>
                    {draft.length > 1 && (
                      <button type="button" onClick={() => void scan(true)}>
                        {uiText('识别所有空白记录')}
                      </button>
                    )}
                  </>
                )}
              </div>
              <p role="status">
                {message || uiText('使用本机中英文识别。连笔和公式可能有误，完成后可在笔记中搜索。')}
              </p>
              {replacement && (
                <>
                  <h3>{uiText('新识别结果')}</h3>
                  <textarea readOnly rows={3} value={replacement} aria-label={uiText('新识别结果')} />
                  <div className="jn-scan-buttons">
                    <button
                      type="button"
                      onClick={() => {
                        propose('')
                        notify(uiText('已保留原文。'))
                      }}
                    >
                      {uiText('保留原文')}
                    </button>
                    <button
                      type="button"
                      disabled={text.length + replacement.length >= 50000}
                      onClick={() => {
                        update(current, text + '\n' + replacement)
                        propose('')
                        notify(uiText('已追加，可继续校订。'))
                      }}
                    >
                      {uiText('追加')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        update(current, replacement)
                        propose('')
                        notify(uiText('已替换，可继续校订。'))
                      }}
                    >
                      {uiText('替换')}
                    </button>
                  </div>
                </>
              )}
            </>
          )}
          <h3>
            {query ? uiText('搜索结果') : uiText('手写页')} · {rows.length}
          </h3>
          {rows.slice(0, limit).map(({ i, content }) => (
            <div className="jn-search-row" key={i}>
              <button type="button" aria-label={uiText('前往手写第 ') + (i + 1) + uiText(' 页')} onClick={() => close(i)}>
                <span>
                  {uiText('第')} {i + 1} {uiText('页')}<small>{content || uiText('未录入')}</small>
                </span>
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                aria-label={uiText('校订手写第 ') + (i + 1) + uiText(' 页')}
                disabled={busy}
                onClick={(e) => {
                  choose(i)
                  filter('')
                  notify('')
                  propose('')
                  const container = e.currentTarget.closest('.sheet-body')
                  if (container) container.scrollTop = 0
                  requestAnimationFrame(() => field.current?.focus())
                }}
              >
                <SquarePen size={17} />
              </button>
            </div>
          ))}
          {rows.length > limit && (
            <button type="button" onClick={() => more(limit + 60)}>
              {uiText('显示更多页面')}
            </button>
          )}
          {learned > 0 && (
            <button
              type="button"
              className="jn-forget"
              onClick={() => {
                if (!clear) return confirm(true)
                forget()
                count(0)
              }}
            >
              <Trash2 size={16} />
              {clear ? uiText('确认清除本机学习的笔迹？') : uiText('清除本机学习的 ') + learned + uiText(' 个写法')}
            </button>
          )}
        </div>
      </Drawer>
    </div>
  )
}
