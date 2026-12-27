import { uiText } from '../i18n'
import { useMemo, useState } from 'react'
import { ChevronDown, History } from 'lucide-react'
import type { Book } from '../library'
import { planTrace, traceScore } from './traces'
import type { Source } from './sources'
import type { Turn } from './agent'

type Anchor = Pick<Source, 'at' | 'offset' | 'quote' | 'label'>
type Thread = { q: string; memo: string; anchor?: Anchor }
function readAnchor(value?: Anchor): Anchor | undefined {
  if (
    !value ||
    !Number.isInteger(value.at?.chapter) ||
    !Number.isFinite(value.at?.percent) ||
    !Number.isFinite(value.at?.ratio) ||
    !Number.isInteger(value.offset) ||
    typeof value.quote !== 'string' ||
    typeof value.label !== 'string'
  )
    return
  return {
    at: value.at,
    offset: value.offset,
    label: value.label.slice(0, 120),
    quote: value.quote.slice(0, 100),
  }
}

export function Insight({
  book,
  turn,
  disabled,
  save,
}: {
  book: Book
  turn: Turn
  disabled: boolean
  save: (book: Book, thread: Thread) => boolean
}) {
  const q = turn.question.trim().slice(0, 200)
  const [draft, edit] = useState<{ text: string; existing: boolean }>()
  const source = turn.sources.find(
    (s) => s.bookId === book.id && s.noteId === undefined && turn.answer.includes('[' + s.id + ']'),
  )
  if (!source || !q) return null
  return (
    <>
      <button
        className="inline"
        disabled={disabled}
        onClick={() => {
          if (draft) {
            edit(undefined)
            return
          }
          const previous = readThreads(book.id).find((t) => t.q === q)?.memo
          const text = turn.answer
            .replace(/\[网?\d+\]/g, '')
            .replace(/[\s*#]+/g, ' ')
            .trim()
            .slice(0, 180)
          edit({ text: previous || text, existing: !!previous })
        }}
      >
        {uiText('记要点')}
      </button>
      {draft && (
        <div className="a7-insight">
          <small>
            {draft.existing ? uiText('更新已保存的要点') : uiText('随问题存到本书追问')} · {source.label}
          </small>
          <textarea
            className="field"
            rows={4}
            maxLength={180}
            disabled={disabled}
            aria-label={uiText('阅读要点')}
            value={draft.text}
            onChange={(e) => edit({ ...draft, text: e.target.value })}
          />
          <small>{uiText('仅保存在本机。下次手动勾选才会附上问题和要点。')}</small>
          <div>
            <button disabled={disabled} onClick={() => edit(undefined)}>
              {uiText('取消')}
            </button>
            <button
              disabled={disabled || !draft.text.trim()}
              onClick={() => {
                if (save(book, { q, memo: draft.text.trim(), anchor: readAnchor(source) })) edit(undefined)
              }}
            >
              {draft.existing ? uiText('更新要点') : uiText('保存要点')}
            </button>
          </div>
        </div>
      )}
    </>
  )
}
type Item = Thread & { book: Book; label: string; uid: string }

function readThreads(id: string): Thread[] {
  const raw = localStorage.getItem('latice-questions-' + id)
  if (!raw) return []
  let items
  try {
    items = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(items)) return []
  return items.slice(0, 12).flatMap((item) => {
    const q = typeof item === 'string' ? item : item?.q
    if (typeof q !== 'string' || !q.trim()) return []
    return [
      {
        q: q.trim().slice(0, 200),
        memo: typeof item?.memo === 'string' ? item.memo.slice(0, 180) : '',
        anchor: readAnchor(item?.anchor),
      },
    ]
  })
}

export function useMemories(
  enabled: boolean,
  books: Book[],
  cross: boolean,
  preference: string,
  notify: (s: string) => void,
  report: (s: string) => void,
  question: string,
  jump?: (s: Source) => void,
) {
  const [revision, bump] = useState(0)
  const [selected, setSelected] = useState<string[]>([])
  const [prefs, attachPrefs] = useState(false)
  const [open, expand] = useState(false)
  const [editing, edit] = useState<{ item: Item; text: string }>()
  const listKey = JSON.stringify(books.map((b) => [b.id, b.title]))
  const items = useMemo(
    () =>
      books.flatMap((book) =>
        readThreads(book.id).map((t) => ({
          ...t,
          book,
          label: (cross ? '《' + book.title.slice(0, 40) + '》' : '') + t.q,
          uid: JSON.stringify([book.id, t.q]),
        })),
      ),
    [revision, listKey, cross],
  )
  const ranked = useMemo(() => {
    if (!open || !question.trim()) return items
    const plan = planTrace(question, '')
    return items
      .map((i) => ({ i, score: traceScore(i.label + ' ' + i.memo, plan).score }))
      .sort((a, b) => b.score - a.score)
      .map((v) => v.i)
  }, [open, items, question])
  const active = enabled
    ? items
        .filter((i) => selected.includes(i.uid))
        .slice(0, 4)
        .map((i) => i.label + (i.memo ? '\n我的补充　' + i.memo : ''))
    : []
  const included = enabled && prefs ? preference.trim().slice(0, 500) : ''
  function reset() {
    setSelected([])
    attachPrefs(false)
    expand(false)
    edit(undefined)
  }
  function persist(book: Book, rows: Thread[]) {
    const key = 'latice-questions-' + book.id
    if (rows.length)
      localStorage.setItem(key, JSON.stringify(rows.map((r) => (r.memo || r.anchor ? r : r.q))))
    else localStorage.removeItem(key)
    bump((n) => n + 1)
  }
  function toggle(book: Book, text: string) {
    const q = text.trim().slice(0, 200)
    if (!q) return
    const rows = readThreads(book.id)
    const exists = rows.find((item) => item.q === q)
    if (!exists && rows.length >= 12) {
      report('每本书最多留 12 个问题，请先移除一个。')
      return
    }
    try {
      persist(book, exists ? rows.filter((r) => r.q !== q) : [{ q, memo: '' }, ...rows])
      if (exists) setSelected(selected.filter((id) => id !== JSON.stringify([book.id, q])))
      if (editing?.item.book.id === book.id && editing.item.q === q) edit(undefined)
      notify(exists ? uiText('已从本书移除') : uiText('已存到「全书」的本书追问'))
    } catch {
      report('本机空间不足，问题没有保存。')
    }
  }
  function save(book: Book, entry: Thread) {
    const remaining = readThreads(book.id).filter((t) => t.q !== entry.q)
    if (remaining.length >= 12) {
      report('每本书最多留 12 个问题，请先移除一个。')
      return false
    }
    try {
      persist(book, [entry, ...remaining])
      setSelected(selected.filter((id) => id !== JSON.stringify([book.id, entry.q])))
      edit(undefined)
      notify(uiText('已存到「全书」的本书追问，可点来源回到原文'))
      return true
    } catch {
      report('本机空间不足，要点没有保存。')
      return false
    }
  }
  function apply() {
    if (!editing) return
    const { item, text } = editing
    try {
      const rows = readThreads(item.book.id)
      persist(
        item.book,
        rows.map((r) => (r.q === item.q ? { ...r, memo: text.trim() } : r)),
      )
      setSelected(selected.filter((key) => key !== item.uid))
      edit(undefined)
      notify(uiText('已更新，仅保存在本机'))
    } catch {
      report('本机空间不足，补充没有保存。')
    }
  }
  const render = (sending: boolean) =>
    enabled && (items.length > 0 || !!preference) ? (
      <div className="reading-threads">
        <button aria-expanded={open} onClick={() => expand(!open)} disabled={sending}>
          <History size={16} />
          <span>{items.length ? (cross ? uiText('跨书追问') : uiText('本书追问')) + ' · ' + items.length : uiText('阅读偏好')}</span>
          <small>
            {active.length || included
              ? uiText('将附上 ') + (active.length + Number(!!included)) + uiText(' 条')
              : uiText('仅在本机')}
          </small>
          <ChevronDown size={15} />
        </button>
        {open && (
          <div>
            <small>{uiText('仅勾选项会随本轮对话发送。可带 4 个追问，切换范围后清空选择。')}</small>
            {preference && (
              <div>
                <label>
                  <input
                    type="checkbox"
                    aria-label={uiText('带上阅读偏好')}
                    disabled={sending}
                    checked={prefs}
                    onChange={(e) => attachPrefs(e.target.checked)}
                  />
                  {uiText('阅读偏好 ·')} {preference}
                </label>
              </div>
            )}
            {!!question.trim() && items.length > 1 && <small>{uiText('按本次问题在本机排列相关追问')}</small>}
            {ranked.map((item) => (
              <div className="ax-memo-line" key={item.uid}>
                <label>
                  <input
                    type="checkbox"
                    disabled={sending || (!selected.includes(item.uid) && active.length >= 4)}
                    checked={selected.includes(item.uid)}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked ? [...selected, item.uid] : selected.filter((k) => k !== item.uid),
                      )
                    }
                  />
                  <span>
                    {item.label}
                    {item.memo && <small>{item.memo}</small>}
                  </span>
                </label>
                <button disabled={sending} onClick={() => edit({ item, text: item.memo })}>
                  {uiText('补充')}
                </button>
                {item.anchor && jump && (
                  <button
                    className="a7-anchor"
                    disabled={sending}
                    onClick={() => {
                      if (item.anchor)
                        jump({
                          ...item.anchor,
                          id: 0,
                          title: item.book.title,
                          bookId: item.book.id,
                          text: item.anchor.quote,
                        })
                    }}
                  >
                    {uiText('回到原文 ·')} {item.anchor.label}
                  </button>
                )}
                <button disabled={sending} onClick={() => toggle(item.book, item.q)}>
                  {uiText('移除')}
                </button>
                {editing?.item.uid === item.uid && (
                  <div className="ax-memo-edit">
                    <textarea
                      value={editing.text}
                      rows={3}
                      aria-label={uiText('补充追问')}
                      placeholder={uiText('记下线索、推测或新的疑问…')}
                      maxLength={180}
                      disabled={sending}
                      onChange={(e) => edit({ item, text: e.target.value })}
                    />
                    <button disabled={sending} onClick={() => edit(undefined)}>
                      {uiText('取消')}
                    </button>
                    <button disabled={sending} onClick={apply}>
                      {uiText('保存在本机')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    ) : null
  return {
    reset,
    active,
    included,
    render,
    toggle,
    save,
    pinned: (book: Book, text: string) =>
      items.some((item) => item.book.id === book.id && item.q === text.trim().slice(0, 200)),
  }
}
