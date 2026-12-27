import { uiText } from '../i18n'
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  Network,
  BookOpen,
  BookMarked,
  RotateCcw,
  ChevronLeft,
  Check,
  ChevronRight,
  Link2,
  Search,
} from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { notebook, type Book, type Mark, type Position } from '../library'
import { Drawer } from '../Panels'
import { Thumbnail } from './InkPad'
import { Written } from './Writing'
import {
  linkIndex,
  noteKey,
  searchNotes,
  nearbyNotes,
  routesFrom,
  noteClusters,
  type LinkedNote,
  type NoteRef,
  type Direction,
} from './link-index'
import './links.css'
import { hasCard } from './review'
import { Review } from './ReviewDialog'

type PickerProps = {
  books: readonly Book[]
  value?: NoteRef[]
  change: (links: NoteRef[]) => void
  self?: NoteRef
}
type RelationsProps = {
  books: readonly Book[]
  book: Book
  mark: Mark
  open: (book: Book, at: Position, mark: Mark) => void
}
const direction = { out: '关联', in: '反向链接', both: '相互关联' }

// The parent may be a form or another dialog. Keep its keyboard shortcuts,
// dismissal and submit handlers out of this sheet.
function overlay(content: ReactNode) {
  return createPortal(
    <div onKeyDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      {content}
    </div>,
    document.body,
  )
}

function headline({ book, mark }: LinkedNote) {
  if (book.id === notebook.id && mark.label) return mark.label
  return (mark.note.trim() || mark.quote.trim() || mark.label || '书签')
    .split('\n', 1)[0]
    .replace(/^#{1,6}\s+/, '')
    .slice(0, 96)
}

function Summary({ node, prefix }: { node: LinkedNote; prefix?: string }) {
  const { book, mark } = node
  return (
    <span className="nl-summary">
      <span>{headline(node)}</span>
      <small>
        {prefix && prefix + ' · '}
        {book.title}
        {book.id !== notebook.id && mark.label && ' · ' + mark.label}
      </small>
    </span>
  )
}

export function NoteLinks(props: PickerProps) {
  const [shown, show] = useState(false)
  const count = props.value?.length || 0
  return (
    <>
      <button
        type="button"
        className="nl-trigger"
        title={uiText('关联笔记')}
        aria-label={uiText('关联笔记')}
        aria-haspopup="dialog"
        aria-expanded={shown}
        onClick={() => show(true)}
      >
        <Link2 size={21} />
        {count > 0 && <span>{count}</span>}
      </button>
      {shown && overlay(<LinkPicker {...props} close={() => show(false)} />)}
    </>
  )
}

function LinkPicker({ books, value = [], change, self, close }: PickerProps & { close: () => void }) {
  const [query, search] = useState('')
  const [limit, setLimit] = useState(60)
  const index = linkIndex(books)
  const own = self && noteKey(self)
  const selected = new Set(value.map(noteKey))
  const missing = value.filter((ref) => !index.has(noteKey(ref)))
  // Keep a stable order while checking and unchecking consecutive rows.
  const [initial] = useState(selected)
  const ranked = useMemo(
    () =>
      [...index.values()].sort(
        (a, b) => Number(initial.has(b.key)) - Number(initial.has(a.key)) || b.mark.id - a.mark.id,
      ),
    [index, initial],
  )
  const matches = useMemo(() => searchNotes(ranked, query, own), [ranked, query, own])
  const remove = (key: string) => change(value.filter((ref) => noteKey(ref) !== key))
  const full = selected.size >= 50
  return (
    <Drawer title={uiText('关联笔记')} kind="note-links" close={close} done>
      <div className="nl-search">
        <Search size={18} />
        <input
          type="search"
          placeholder={uiText('搜索笔记、摘录或书名')}
          aria-label={uiText('搜索关联笔记')}
          value={query}
          onChange={(e) => {
            search(e.target.value)
            setLimit(60)
          }}
        />
      </div>
      <p className="nl-caption" role="status">
        {full
          ? uiText('最多关联 50 条，取消勾选可更换')
          : selected.size
            ? uiText('已关联 ') + selected.size + uiText(' 条')
            : uiText('选择要关联的笔记，可多选')}
      </p>
      {!query &&
        missing.map((ref) => (
          <button type="button" key={noteKey(ref)} className="nl-row" onClick={() => remove(noteKey(ref))}>
            <span className="nl-summary">
              {uiText('笔记暂不可用')}<small>{uiText('可能已移至最近删除')}</small>
            </span>
            <span>{uiText('移除关联')}</span>
          </button>
        ))}
      {matches.slice(0, limit).map((node) => {
        const { key, book, mark } = node
        const linked = selected.has(key)
        return (
          <button
            type="button"
            key={key}
            className="nl-row"
            aria-pressed={linked}
            disabled={!linked && full}
            onClick={() => (linked ? remove(key) : change([...value, { bookId: book.id, id: mark.id }]))}
          >
            <Summary node={node} />
            {linked && <Check size={21} />}
          </button>
        )
      })}
      {matches.length > limit && (
        <button type="button" className="nl-more" onClick={() => setLimit(limit + 60)}>
          {uiText('显示更多')}
        </button>
      )}
      {!matches.length && <p className="nl-empty">{query ? uiText('没有匹配的笔记') : uiText('还没有其他笔记')}</p>}
    </Drawer>
  )
}

// Merge unsaved picker edits with backlinks, without mutating the cached shelf index.
export function DraftRelations({ books, value, self }: Omit<PickerProps, 'change'>) {
  const index = linkIndex(books)
  const own = self && noteKey(self)
  const [current, visit] = useState<string>()
  const [expanded, expand] = useState(false)
  const entries = useMemo(() => {
    const adjacent = new Map<string, Direction>()
    for (const link of value ?? []) {
      const key = noteKey(link)
      if (key !== own && index.has(key)) adjacent.set(key, 'out')
    }
    if (own) {
      for (const [key, kind] of index.get(own)?.adjacent ?? []) {
        if (kind !== 'out') adjacent.set(key, adjacent.has(key) ? 'both' : 'in')
      }
    }
    return [...adjacent]
  }, [index, value, own])
  if (!entries.length) return null
  return (
    <div className="en-links">
      {entries.slice(0, expanded ? entries.length : 2).map(([key, kind]) => (
        <button
          key={key}
          type="button"
          className="nl-relations"
          aria-haspopup="dialog"
          onClick={() => visit(key)}
        >
          <Link2 size={17} />
          <span>
            {direction[kind]} · {headline(index.get(key)!)}
          </span>
          <ChevronRight size={15} />
        </button>
      ))}
      {entries.length > 2 && (
        <button type="button" className="nl-more" onClick={() => expand(!expanded)}>
          {expanded ? uiText('收起关联') : uiText('全部关联 · ') + entries.length}
        </button>
      )}
      {current &&
        overlay(<Details index={index} start={current} editing={own} close={() => visit(undefined)} />)}
    </div>
  )
}

export function Relations({ books, book, mark, open }: RelationsProps) {
  const [shown, show] = useState(false)
  const index = linkIndex(books)
  const source = index.get(noteKey({ bookId: book.id, id: mark.id }))
  if (!source?.adjacent.size) return null
  const [first, kind] = source.adjacent.entries().next().value!
  const count = source.adjacent.size
  return (
    <>
      <button type="button" className="nl-relations" aria-haspopup="dialog" onClick={() => show(true)}>
        <Link2 size={17} />
        <span>
          {count === 1 ? direction[kind] + ' · ' + headline(index.get(first)!) : uiText('关联笔记 · ') + count}
        </span>
        <ChevronRight size={15} />
      </button>
      {shown &&
        overlay(
          <Details
            index={index}
            start={count === 1 ? first : source.key}
            open={open}
            close={() => show(false)}
          />,
        )}
    </>
  )
}

function LinkMap({
  index,
  node,
  select,
  show,
}: {
  index: Map<string, LinkedNote>
  node: LinkedNote
  select: (key: string) => void
  show: () => void
}) {
  const [part, setPart] = useState(0)
  const count = node.adjacent.size
  const total = Math.ceil(count / 6)
  const children = [...node.adjacent].slice(part * 6, part * 6 + 6)
  const upper = Math.min(2, children.length)
  const lower = children.length - upper
  const rows = 1 + Number(upper > 0) + Math.ceil(lower / 2)
  const height = rows * 78
  const middle = upper ? 117 : 39
  const buttons = children.map(([key, kind], i) => {
    const neighbor = index.get(key)!
    const x =
      i < upper
        ? upper === 1
          ? 50
          : 25 + i * 50
        : i === children.length - 1 && lower % 2
          ? 50
          : 25 + ((i - upper) % 2) * 50
    const y = i < upper ? 39 : 195 + Math.floor((i - upper) / 2) * 78
    return { kind, neighbor, x, y }
  })
  return (
    <div className="nl-map">
      <div className="nl-web" role="group" aria-label={uiText('关联笔记关系图')} style={{ height }}>
        <svg
          viewBox={'0 0 100 ' + height}
          width="100%"
          height={height}
          preserveAspectRatio="none"
          aria-hidden
        >
          {buttons.map(({ x, y, neighbor }) => (
            <path
              key={neighbor.key}
              d={
                'M50 ' +
                middle +
                ' C 50 ' +
                (y + middle) / 2 +
                ' ' +
                x +
                ' ' +
                (y + middle) / 2 +
                ' ' +
                x +
                ' ' +
                y
              }
              fill="none"
              stroke="currentColor"
              vectorEffect="non-scaling-stroke"
              strokeWidth={1.25}
            />
          ))}
        </svg>
        <button className="nl-center" style={{ top: middle }} type="button" onClick={show}>
          <strong>{headline(node)}</strong>
          <small>{uiText('查看笔记')}</small>
        </button>
        {buttons.map(({ x, y, neighbor, kind }) => {
          const Arrow = kind === 'both' ? ArrowLeftRight : kind === 'in' ? ArrowDownLeft : ArrowUpRight
          return (
            <button
              key={neighbor.key}
              data-above={y < middle}
              style={{ left: x + '%', top: y }}
              type="button"
              onClick={() => select(neighbor.key)}
            >
              <span>{headline(neighbor)}</span>
              <small>
                <Arrow size={13} aria-hidden />
                {direction[kind]}
                {neighbor.adjacent.size > 1 ? ' · ' + neighbor.adjacent.size : ''}
              </small>
            </button>
          )
        })}
      </div>
      {total > 1 && (
        <div className="nl-pages">
          <button
            type="button"
            disabled={!part}
            aria-label={uiText('上一组关联笔记')}
            onClick={() => setPart(part - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <span aria-live="polite">
            {part + 1} / {total}
          </span>
          <button
            type="button"
            disabled={part === total - 1}
            aria-label={uiText('下一组关联笔记')}
            onClick={() => setPart(part + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
      <p className="nl-howto">{uiText('轻点分支继续展开，轻点中间查看笔记')}</p>
    </div>
  )
}

function Details({
  index,
  start,
  editing,
  open,
  close,
  edit,
}: {
  index: Map<string, LinkedNote>
  start: string
  editing?: string
  open?: RelationsProps['open']
  edit?: (entry: LinkedNote) => void
  close: () => void
}) {
  const [path, visit] = useState([start])
  const node = index.get(path[path.length - 1])
  const [graph, setGraph] = useState(false)
  const [reviewing, review] = useState(false)
  const group = useMemo(
    () => (node ? nearbyNotes(index, node.key).filter((e) => e.key !== editing && hasCard(e)) : []),
    [index, node, editing],
  )
  function select(key: string) {
    if (key === editing) return close()
    const previous = path.indexOf(key)
    visit(previous === -1 ? [...path, key] : path.slice(0, previous + 1))
  }
  const content = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const panel = content.current
    if (panel?.parentElement) panel.parentElement.scrollTop = 0
    panel?.focus({ preventScroll: true })
  }, [node, graph])
  const back = path.length > 1 ? () => visit(path.slice(0, -1)) : undefined
  if (!node)
    return (
      <Drawer title={uiText('关联笔记')} kind="note-links" close={close} back={back}>
        {uiText('笔记暂不可用')}
      </Drawer>
    )
  const { book, mark } = node
  return (
    <Drawer title={uiText('关联笔记')} kind="note-links" close={close} back={back}>
      <div className="nl-detail" ref={content} tabIndex={-1}>
        <div className="nl-shortcuts">
          {!!node.adjacent.size && (
            <button type="button" onClick={() => setGraph(!graph)} aria-pressed={graph}>
              {graph ? <BookMarked size={18} /> : <Network size={18} />}
              {graph ? uiText('返回正文') : uiText('关系图')}
            </button>
          )}
          {group.length > 0 && (
            <button type="button" onClick={() => review(true)} aria-haspopup="dialog">
              <RotateCcw size={17} />
              {uiText('关联复习 ·')} {group.length}
            </button>
          )}
        </div>
        {reviewing &&
          overlay(
            <Review
              entries={group}
              close={() => review(false)}
              jump={
                open
                  ? ({ book, mark }) => {
                      close()
                      open(book, mark.at, mark)
                    }
                  : undefined
              }
            />,
          )}
        {graph ? (
          <LinkMap key={node.key} index={index} node={node} select={select} show={() => setGraph(false)} />
        ) : (
          <>
            {open && book.id !== notebook.id ? (
              <button
                className="nl-source"
                type="button"
                onClick={() => {
                  close()
                  open(book, mark.at, mark)
                }}
              >
                <BookOpen size={18} />
                <span>
                  {book.title} · {mark.label}
                </span>
                {uiText('回到原文')}
              </button>
            ) : (
              <p className="nl-caption">{book.title}</p>
            )}
            {edit && (
              <button className="nl-source" type="button" onClick={() => edit(node)}>
                <Link2 size={18} />
                <span>{uiText('编辑笔记与关联')}</span>
                <ChevronRight size={16} />
              </button>
            )}
            {mark.quote && <blockquote style={{ borderColor: mark.color }}>{mark.quote}</blockquote>}
            {(mark.note || !!mark.photos?.length) && (
              <p className="nl-text">
                <Written
                  text={mark.note}
                  photos={mark.photos}
                  photoLines={mark.photoLines}
                  photoSizes={mark.photoSizes}
                />
              </p>
            )}
            {!!mark.ink?.length && <Thumbnail ink={mark.ink} sheets={mark.sheets} />}
          </>
        )}
        <p className="nl-caption">{uiText('相关笔记 ·')} {node.adjacent.size}</p>
        {[...node.adjacent].map(([key, kind]) => (
          <button className="nl-row" type="button" key={key} onClick={() => select(key)}>
            <Summary node={index.get(key)!} prefix={direction[kind]} />
            <ChevronRight size={17} />
          </button>
        ))}
      </div>
    </Drawer>
  )
}

export function NoteNetwork({
  books,
  open,
  edit,
  close,
}: {
  books: readonly Book[]
  open: RelationsProps['open']
  edit: (book: Book, m: Mark) => void
  close: () => void
}) {
  const index = linkIndex(books)
  const clusters = useMemo(() => noteClusters(index), [index])
  const linked = useMemo(() => clusters.flat(), [clusters])
  const isolated = useMemo(
    () => [...index.values()].filter((node) => !node.adjacent.size).sort((a, b) => b.mark.id - a.mark.id),
    [index],
  )
  const [scope, filter] = useState<'clusters' | 'linked' | 'solo'>(linked.length ? 'clusters' : 'solo')
  const [query, set] = useState('')
  const [limit, more] = useState(48)
  const [chain, visit] = useState<string[]>([])
  const [detail, show] = useState('')
  const [destination, route] = useState('')
  const [finding, find] = useState(false)
  const [needle, search] = useState('')
  const key = chain.at(-1) ?? ''
  const node = index.get(key)
  const paths = useMemo(() => routesFrom(index, key), [index, key])
  const path = paths.pathTo(destination)
  const picks = useMemo(() => {
    if (finding)
      return searchNotes(
        [...paths.distance.keys()].map((k) => index.get(k)!),
        needle,
        key,
      )
    const entries =
      scope === 'solo'
        ? isolated
        : scope === 'linked' || query.trim()
          ? linked
          : clusters.map((group) => group[0])
    return searchNotes(entries, query)
  }, [clusters, scope, linked, isolated, query, paths, key, finding, needle, index])
  function select(target: string) {
    if (!index.get(target)?.adjacent.size) {
      show(target)
      return
    }
    const seen = chain.indexOf(target)
    visit(seen < 0 ? [...chain, target] : chain.slice(0, seen + 1))
    route('')
    find(false)
    search('')
    more(48)
  }
  const field = (
    <div className="nl-search">
      <Search size={17} />
      <input
        type="search"
        aria-label={finding ? uiText('查找终点') : uiText('查找图谱笔记')}
        placeholder={finding ? uiText('搜索同一组的笔记') : uiText('搜索标题、正文或手写文字')}
        value={finding ? needle : query}
        onChange={(e) => {
          more(48)
          ;(finding ? search : set)(e.target.value)
        }}
      />
    </div>
  )
  function previous() {
    if (destination) {
      route('')
      return
    }
    if (finding) {
      find(false)
      search('')
      more(48)
      return
    }
    visit(chain.slice(0, -1))
    more(48)
  }
  const list = (
    <>
      {!picks.length && <p className="nl-caption">{uiText('没有找到笔记。')}</p>}
      {picks.slice(0, limit).map((item, i) => (
        <button
          type="button"
          key={item.key}
          className="nl-row"
          onClick={() => (finding ? route(item.key) : select(item.key))}
        >
          <Summary
            node={item}
            prefix={
              finding
                ? paths.distance.get(item.key) + ' 步'
                : scope === 'clusters' && !query.trim()
                  ? clusters[i].length + ' 条笔记'
                  : item.adjacent.size
                    ? item.adjacent.size + ' 条关联'
                    : item.mark.folder
            }
          />
          <ChevronRight size={17} />
        </button>
      ))}
      {picks.length > limit && (
        <button type="button" className="nl-more" onClick={() => more(limit + 48)}>
          {uiText('显示更多')}
        </button>
      )}
    </>
  )
  return overlay(
    <>
      <Drawer
        title={finding ? uiText('关联路径') : uiText('笔记图谱')}
        kind="note-links"
        close={close}
        back={node ? previous : undefined}
      >
        <div className="nl-detail" key={key + (finding ? 'f' : '')}>
          {node ? (
            finding ? (
              <>
                {destination ? (
                  <>
                    <p className="nl-caption">
                      {path.length
                        ? uiText('最短路径 · ') + (path.length - 1) + uiText(' 步')
                        : uiText('路径已变化，请重新选择终点。')}
                    </p>
                    {path.map((item, i) => (
                      <button className="nl-row" type="button" key={item.key} onClick={() => show(item.key)}>
                        <span className="jn-step">{i + 1}</span>
                        <Summary
                          node={item}
                          prefix={i ? direction[path[i - 1].adjacent.get(item.key)!] : '起点'}
                        />
                        <ChevronRight size={17} />
                      </button>
                    ))}
                    <button type="button" className="nl-more" onClick={() => route('')}>
                      {uiText('更换终点')}
                    </button>
                  </>
                ) : (
                  <>
                    <p className="nl-caption">{uiText('从「')}{headline(node)}{uiText('」出发，选一条笔记查看最短路径。')}</p>
                    {field}
                    {list}
                  </>
                )}
              </>
            ) : (
              <>
                <div className="nl-shortcuts">
                  <button type="button" onClick={() => show(node.key)}>
                    <BookOpen size={17} />
                    {uiText('查看正文')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      find(true)
                      more(48)
                    }}
                  >
                    <Network size={17} />
                    {uiText('查关联路径')}
                  </button>
                </div>
                <LinkMap key={key} index={index} node={node} select={select} show={() => show(node.key)} />
                <p className="nl-caption">{uiText('同组')} {paths.distance.size} {uiText('条笔记，轻点周围的笔记继续探索。')}</p>
                {[...node.adjacent].slice(0, limit).map(([k, kind]) => (
                  <button type="button" key={k} className="nl-row" onClick={() => select(k)}>
                    <Summary node={index.get(k)!} prefix={direction[kind]} />
                    <ChevronRight size={17} />
                  </button>
                ))}
                {node.adjacent.size > limit && (
                  <button type="button" className="nl-more" onClick={() => more(limit + 48)}>
                    {uiText('显示更多')}
                  </button>
                )}
              </>
            )
          ) : (
            <>
              {field}
              <div className="nl-shortcuts jn-filter">
                {(
                  [
                    ['clusters', '分组', clusters.length],
                    ['linked', '已关联', linked.length],
                    ['solo', '未关联', isolated.length],
                  ] as const
                ).map(([id, label, n]) => (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={scope === id}
                    onClick={() => {
                      filter(id)
                      more(48)
                    }}
                  >
                    {uiText(label)} {n}
                  </button>
                ))}
              </div>
              <p className="nl-caption">
                {scope === 'solo'
                  ? uiText('打开笔记，点「编辑笔记与关联」后选择链条图标。')
                  : scope === 'clusters' && !query.trim()
                    ? uiText('每组以关联最多的一条笔记为入口。')
                    : uiText('选择一条笔记开始探索。')}
              </p>
              {list}
            </>
          )}
        </div>
      </Drawer>
      {detail && (
        <Details
          index={index}
          start={detail}
          close={() => show('')}
          edit={(item) => {
            close()
            edit(item.book, item.mark)
          }}
          open={(b, pos, m) => {
            close()
            open(b, pos, m)
          }}
        />
      )}
    </>,
  )
}
