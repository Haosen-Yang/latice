import { uiText } from '../i18n'
import { useState, useEffect, useMemo } from 'react'
import { Circle, CircleCheck, ChevronRight, ChevronDown, Search } from 'lucide-react'
import { bookLookup } from '../book-filters'
import { listBooks, notebook, type Book } from '../library'

// Show titles on this device only. No original file is read while browsing
// the list. Loading the full shelf is unnecessary unless the picker opens.
export function BookScope({
  items,
  selected,
  choose,
  busy,
}: {
  items?: Book[]
  selected?: ReadonlySet<string>
  choose: (ids?: ReadonlySet<string>) => void
  busy: boolean
}) {
  const [local, library] = useState<Book[]>()
  const [expanded, expand] = useState(false)
  const [error, warn] = useState(false)
  const [term, search] = useState('')
  const [limit, show] = useState(20)
  useEffect(() => {
    if (!expanded || items || local) return
    let live = true
    warn(false)
    void listBooks()
      .then((books) => {
        if (live)
          library(
            books
              .filter((b) => b.id !== notebook.id && b.example === undefined)
              .map(({ id, title, format, author, catalog, group, added }) => ({
                id,
                title,
                format,
                author,
                catalog,
                group,
                added,
              }))
              .sort((a, b) => b.added - a.added),
          )
      })
      .catch(() => {
        if (live) warn(true)
      })
    return () => {
      live = false
    }
  }, [expanded, items, local])
  useEffect(() => {
    if (local && !selected) choose(new Set(local.map((b) => b.id)))
  }, [local, selected, choose])
  const books = items || local
  const visible = useMemo(() => books?.filter(bookLookup(term)) ?? [], [books, term])
  const all = visible.every((b) => !selected || selected.has(b.id))
  const count =
    selected && books ? books.filter((b) => selected.has(b.id)).length : (selected?.size ?? books?.length)
  function toggle(rows: Book[], remove: boolean) {
    const next = new Set(selected || books?.map((b) => b.id))
    for (const b of rows)
      if (remove) next.delete(b.id)
      else next.add(b.id)
    choose(next)
  }
  return (
    <div className="book-scope">
      <button
        type="button"
        className="dav-row"
        disabled={busy}
        aria-expanded={expanded}
        onClick={() => expand(!expanded)}
      >
        <span>{items ? uiText('选择恢复图书') : uiText('选择备份图书')}</span>
        {count === undefined ? uiText('全部') : count + uiText(' 本')}
        {expanded ? <ChevronDown /> : <ChevronRight />}
      </button>
      {expanded && (
        <div>
          {error ? (
            <p role="alert">{uiText('读取书库失败，请收起后重试。')}</p>
          ) : !books ? (
            <p className="hint">{uiText('正在读取书库…')}</p>
          ) : !books.length ? (
            <p className="hint">{uiText('书库里还没有导入的图书。')}</p>
          ) : (
            <>
              <label className="filter-input">
                <Search size={18} />
                <input
                  type="search"
                  disabled={busy}
                  className="field"
                  placeholder={uiText('书名、作者、分组或标签')}
                  aria-label={uiText('筛选备份图书')}
                  value={term}
                  onChange={(e) => {
                    search(e.target.value)
                    show(20)
                  }}
                />
              </label>
              <div className="scope-tools">
                <button type="button" disabled={busy || !visible.length} onClick={() => toggle(visible, all)}>
                  {all ? uiText('取消全选') : uiText('全选')} · {visible.length}
                </button>
                <button type="button" disabled={busy || !count} onClick={() => choose(new Set())}>
                  {uiText('清空选择')}
                </button>
              </div>
              {visible.slice(0, limit).map((book) => {
                const checked = !selected || selected.has(book.id)
                return (
                  <button
                    type="button"
                    className="dav-row"
                    key={book.id}
                    disabled={busy}
                    aria-pressed={checked}
                    onClick={() => toggle([book], checked)}
                  >
                    <span>
                      {book.title}
                      <small>{[book.author, book.group, book.format].filter(Boolean).join(' · ')}</small>
                    </span>
                    {checked ? <CircleCheck /> : <Circle />}
                  </button>
                )
              })}
              {limit < visible.length && (
                <button type="button" className="vault-back" onClick={() => show(limit + 30)}>
                  {uiText('显示更多')}
                </button>
              )}
              <p className="hint">
                {items
                  ? uiText('取消勾选新书时，其批注也会跳过。已有图书不会重复恢复。')
                  : uiText('仅限制图书原件、封面和分组。上方若勾选笔记，会备份所有已保存的笔记。')}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  )
}
