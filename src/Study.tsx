import { uiText } from './i18n'
import { lazy, Suspense, useState, useLayoutEffect, useEffect, useRef, useMemo } from 'react'
import {
  Quote,
  ArrowUpRight,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Link2,
  Search,
  X,
} from 'lucide-react'
import { PenLine } from 'lucide-react'
import { android } from './android'
import { BookArticle } from './BookArticle'
import { readJson } from './library'
import { preparePhoto } from './notes/photo-data'
import { DraftRelations } from './notes/Links'
import { Thumbnail } from './notes/InkPad'
import { QuickNote } from './Deferred'
import { Drawer } from './Panels'
import { Find, type Target } from './Find'
import {
  citations,
  saveCitations,
  addCitation,
  removeCitation,
  type Citation,
  type ExcerptDraft as Draft,
} from './excerpt-draft'
import { completeSlice } from './hanzi'
import { useLocate } from './locate'
import { selectionOffset } from './highlights'
import {
  type Book,
  type Position,
  type Mark,
  type Content,
  errorMessage,
  percent,
  loadContent,
  saveBook,
} from './library'
import { WritingTools, Written } from './notes/Writing'
import { scheduleKey } from './notes/review'
import { Cover } from './BookCover'
import { command, composing, appleKeyboard } from './keyboard'
import './study.css'

const PdfPage = lazy(async () => ({ default: (await import('./pdf')).PdfPage }))
export function BookThumbnail({ book }: { book: Book }) {
  return (
    <span className="volume-thumb" aria-hidden="true">
      <Cover book={book} />
    </span>
  )
}
export function PickReference({
  back,
  books,
  primary,
  choose,
  close,
}: {
  back?: () => void
  books: Book[]
  primary: Book
  choose: (id: string) => void
  close: () => void
}) {
  const [term, find] = useState('')
  const list = useMemo(
    () => [
      primary,
      ...books
        .filter((b) => b.id !== primary.id)
        .sort((a, b) => (b.opened || b.added) - (a.opened || a.added)),
    ],
    [books, primary],
  )
  const matches = list.filter((b) =>
    (b.title + ' ' + (b.author || '') + ' ' + b.format).toLowerCase().includes(term.trim().toLowerCase()),
  )
  return (
    <Drawer title={uiText('对照阅读')} kind="reference" back={back} close={close}>
      <label className="read-find">
        <Search aria-hidden="true" />
        <input
          aria-label={uiText('搜索要对照的书或文档')}
          type="search"
          placeholder={uiText('搜索要对照的书或文档')}
          value={term}
          onChange={(e) => find(e.target.value)}
        />
      </label>
      <p className="hint compare-hint">{uiText('可选择同一本书，分别记录两处阅读位置。')}</p>
      <div className="ref-list" aria-label={uiText('可对照的书籍')}>
        {matches.map((b) => (
          <button key={b.id} onClick={() => choose(b.id)}>
            <BookThumbnail book={b} />
            <span>
              <strong className="cut">{b.title}</strong>
              <small>
                {[b.id === primary.id ? '当前文档' : b.author, b.format].filter(Boolean).join(' · ')}
              </small>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
        {!matches.length && <p>{uiText('未找到匹配的文档。')}</p>}
      </div>
    </Drawer>
  )
}

type Shared = {
  book: Book
  close: () => void
  addNote: (b: Book, mark: Mark) => Promise<void>
  notify: (msg: string) => void
}
type ReferenceProps = Shared & {
  start: Position
  primaryChapter: number
  change: () => void
  typeface: string
  publisherLayout: boolean | 'original'
  publisherColors: boolean
}
export function Reference(props: ReferenceProps) {
  const { book, close, change } = props
  const [content, loaded] = useState<Content>()
  const [error, report] = useState('')
  const [searching, search] = useState(false)
  useEffect(() => {
    let stopped = false,
      owned: Content | undefined
    void loadContent(book)
      .then((data) => {
        if (stopped) {
          data.pdf?.destroy()
          return
        }
        owned = data
        loaded(data)
      })
      .catch((e) => {
        if (!stopped) report(errorMessage(e))
      })
    return () => {
      stopped = true
      owned?.pdf?.destroy()
    }
  }, [book.id])
  return (
    <aside
      className="study-side"
      aria-label={uiText('对照文档')}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !composing(e.nativeEvent)) {
          e.stopPropagation()
          if (searching) search(false)
          else close()
        }
      }}
    >
      <div className="study-bar">
        <button title={uiText('更换对照文档')} aria-label={uiText('更换对照文档')} className="study-change" onClick={change}>
          <strong className="cut">{book.title}</strong>
          <ChevronDown size={15} />
        </button>
        <button
          title={uiText('搜索对照文档')}
          aria-label={uiText('搜索对照文档')}
          aria-pressed={searching}
          disabled={!content}
          onClick={() => search(!searching)}
        >
          <Search />
        </button>
        <button title={uiText('关闭对照')} onClick={close}>
          <X />
        </button>
      </div>
      {content ? (
        <ReferenceBody {...props} content={content} searching={searching} end={() => search(false)} />
      ) : (
        <p className="study-status" role="status">
          {error || uiText('正在打开对照文档…')}
        </p>
      )}
    </aside>
  )
}

type BodyProps = ReferenceProps & { content: Content; searching: boolean; end: () => void }
function ReferenceBody({
  book,
  content,
  primaryChapter,
  start,
  typeface,
  publisherLayout,
  publisherColors,
  addNote,
  notify,
  searching,
  end,
}: BodyProps) {
  const { pdf, doc } = content
  const count = pdf?.count ?? doc!.chapters.length
  const paged = pdf || doc?.layout === 'slides'
  const unit = paged ? '页' : '章'
  const key = 'latice-ref-' + book.id
  const [{ chapter, ratio }, set] = useState(() => {
    const pos = JSON.parse(sessionStorage.getItem(key) || 'null') as Position | null
    return { chapter: Math.min(count - 1, pos?.chapter ?? start.chapter), ratio: pos?.ratio ?? start.ratio }
  })
  const live = useRef({ chapter, ratio })
  const area = useRef<HTMLDivElement>(null),
    inner = useRef<HTMLDivElement>(null)
  const [hit, locate] = useState<Target>()
  const [offset, link] = useState<number>()
  const [selection, select] = useState<{ quote: string; offset?: number }>()
  const [saving, save] = useState(false)
  const heading = (n: number) => doc?.chapters[n].title || '第 ' + (n + 1) + ' 页'
  const go = (index: number, target?: Target, manual = true) => {
    const next = Math.max(0, Math.min(count - 1, index))
    if (manual && offset !== undefined) link(next - primaryChapter)
    set({ chapter: next, ratio: 0 })
    live.current = { chapter: next, ratio: 0 }
    if (area.current) area.current.scrollTop = 0
    select(undefined)
    locate(target)
  }
  useEffect(() => {
    if (offset !== undefined) {
      const target = Math.min(count - 1, Math.max(0, primaryChapter + offset))
      if (target !== chapter) go(target, undefined, false)
    }
  }, [primaryChapter, offset])
  useLayoutEffect(() => {
    const node = area.current!
    const restore = () => {
      node.scrollTop = Math.max(0, node.scrollHeight - node.clientHeight) * live.current.ratio
    }
    const resize = new ResizeObserver(restore)
    resize.observe(inner.current!)
    resize.observe(node)
    restore()
    return () => resize.disconnect()
  }, [chapter])
  useEffect(() => {
    const store = () => sessionStorage.setItem(key, JSON.stringify(live.current))
    const capture = () => {
      const sel = window.getSelection(),
        el = inner.current
      if (sel && el && !sel.isCollapsed && el.contains(sel.anchorNode) && el.contains(sel.focusNode)) {
        const quote = sel.toString().trim().slice(0, 2500)
        select(quote ? { quote, offset: selectionOffset(el, sel) } : undefined)
      } else select(undefined)
    }
    window.addEventListener('pagehide', store)
    document.addEventListener('selectionchange', capture)
    return () => {
      store()
      window.removeEventListener('pagehide', store)
      document.removeEventListener('selectionchange', capture)
    }
  }, [key])
  useLocate(inner, area, hit, chapter, !!pdf, 'latice-reference')
  async function excerpt() {
    if (!selection || saving) return
    save(true)
    const at = { ...live.current, percent: (chapter + (paged ? 1 : live.current.ratio)) / count }
    try {
      await addNote(book, {
        id: Date.now(),
        at,
        label: heading(chapter),
        note: '',
        color: '#dea543',
        ...selection,
      })
      window.getSelection()?.removeAllRanges()
      notify(uiText('摘录已保存到《') + book.title + '》')
    } catch (e) {
      notify(errorMessage(e))
    } finally {
      save(false)
    }
  }
  return (
    <>
      <div
        className={'ref-body' + (pdf ? ' fixed' : '')}
        ref={area}
        onScroll={(e) => {
          const el = e.currentTarget
          live.current = { chapter, ratio: el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight) }
        }}
        onClick={(e) => {
          const a = (e.target as Element).closest<HTMLElement>('a[data-chapter]')
          if (a) {
            e.preventDefault()
            const index = Number(a.dataset.chapter)
            go(index, { chapter: index, offset: 0, quote: '', anchor: a.dataset.fragment })
          }
        }}
      >
        <div
          ref={inner}
          data-custom-layout={publisherLayout === false ? '' : undefined}
          className={pdf ? 'pdf-wrap' : 'flow'}
          style={{ fontFamily: typeface }}
        >
          {pdf ? (
            <Suspense fallback={<span>{uiText('正在显示页面…')}</span>}>
              <PdfPage book={pdf} page={chapter} scale={1} record={book} />
            </Suspense>
          ) : (
            <BookArticle
              html={doc!.chapters[chapter].html}
              colors={publisherColors}
              source={publisherLayout === 'original' ? doc : undefined}
            />
          )}
        </div>
      </div>
      {searching && (
        <div className="ref-find">
          <Find
            doc={doc}
            pdf={pdf}
            onPick={(match) => {
              go(match.chapter, match)
              end()
            }}
          />
        </div>
      )}
      {selection && !searching && (
        <button
          disabled={saving}
          className="ref-clip"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => void excerpt()}
        >
          <BookmarkPlus size={17} />
          {uiText('保存对照摘录')}
        </button>
      )}
      <div className="ref-actions">
        <button title={uiText('对照上一节')} disabled={chapter === 0} onClick={() => go(chapter - 1)}>
          <ChevronLeft />
        </button>
        <label>
          <span className="cut">
            {chapter + 1} / {count} {unit}
          </span>
          <ChevronDown size={15} />
          <select aria-label={uiText('对照目录')} value={chapter} onChange={(e) => go(Number(e.target.value))}>
            {Array.from({ length: count }, (_, i) => (
              <option key={i} value={i}>
                {doc ? i + 1 + ' · ' : ''}
                {heading(i)}
              </option>
            ))}
          </select>
        </label>
        <button title={uiText('对照下一节')} disabled={chapter === count - 1} onClick={() => go(chapter + 1)}>
          <ChevronRight />
        </button>
        <button
          className="ref-link"
          title={uiText('跟随主文档翻章或翻页')}
          aria-label={uiText('联动翻页')}
          aria-pressed={offset !== undefined}
          onClick={() => {
            link(offset === undefined ? chapter - primaryChapter : undefined)
            notify(offset === undefined ? uiText('对照页将跟随主文档翻页') : uiText('已取消联动'))
          }}
        >
          <Link2 />
          {uiText('联动')}
        </button>
      </div>
    </>
  )
}

export function ReadingPad({
  insert,
  inserted,
  book,
  library,
  update,
  addNote,
  close,
  notify,
  anchor,
  jump,
}: Shared & {
  insert?: Mark
  inserted?: () => void
  library?: Book[]
  update: (book: Book) => void
  anchor: Citation
  jump: (m: Mark) => void
}) {
  const key = 'latice-pad-' + book.id
  const [draft, show] = useState<Draft | null>(() => readJson<Draft | null>(key, null))
  const [busy, wait] = useState(false)
  const [expanded, expand] = useState<number>()
  const [pen, draw] = useState(false)
  const [stored, setStored] = useState(true)
  async function collect(e: React.DragEvent) {
    if (!android) return
    e.preventDefault()
    if (busy) return
    const file = e.dataTransfer.files[0]
    const url = e.dataTransfer.getData('text/uri-list')
    const text = e.dataTransfer.getData('text/plain').trim()
    if (file || /^data:image\/(?:png|webp|jpeg);base64,/i.test(url)) {
      wait(true)
      try {
        const source =
          file ||
          new File([await (await fetch(url)).blob()], '插图.png', { type: url.split(';')[0].slice(5) })
        const photo = await preparePhoto(source)
        await addNote(book, { ...anchor, id: Date.now(), quote: '', note: '', photos: [photo] })
        notify(uiText('图片已存到本页笔记'))
      } catch (error) {
        notify(errorMessage(error))
      } finally {
        wait(false)
      }
    } else if (text && !/^data:/i.test(text)) {
      const excerpt = completeSlice(text, 0, 2500)
      if (excerpt === anchor.quote) include(anchor)
      else if (draft?.quote) write([draft.note, excerpt].filter(Boolean).join('\n'))
      else edit({ ...anchor, quote: excerpt, offset: undefined, note: draft?.note || '' })
      if (text.length > 2500) notify(uiText('已摘录前 2500 字'))
      field.current?.focus()
    }
  }
  const field = useRef<HTMLTextAreaElement>(null)
  const edit = (d: Draft | null) => {
    show(d)
    try {
      if (d) localStorage.setItem(key, JSON.stringify(d))
      else localStorage.removeItem(key)
      setStored(true)
    } catch {
      setStored(false)
      notify(uiText('本机草稿空间不足，请先保存笔记。'))
    }
  }
  const gathered = citations(draft)
  const roll = useRef<HTMLDivElement>(null)
  function include(c: Citation) {
    try {
      const next = addCitation(draft, c)
      if (next === draft) {
        notify(uiText('这段已经摘录'))
        return
      }
      edit(next)
      if (!draft?.quote) field.current?.focus({ preventScroll: true })
      requestAnimationFrame(() => {
        const view = roll.current
        if (view) view.scrollTop = view.scrollHeight
      })
    } catch (e) {
      notify(errorMessage(e))
    }
  }
  function write(note: string) {
    if (!busy) edit(note || draft?.quote ? { ...(draft || anchor), note } : null)
  }
  // Consume each touch drop exactly once, including when a split opens and
  // the native selection disappears during the resize.
  const consumed = useRef<Mark | undefined>(undefined)
  useLayoutEffect(() => {
    if (!insert || busy || consumed.current === insert) return
    consumed.current = insert
    include(insert)
    inserted?.()
  }, [insert, busy])
  async function toggleTask(mark: Mark, note: string) {
    try {
      const saved = await saveBook(
        book.id,
        (current) => {
          const marks = current.marks || []
          const original = marks.find((entry) => entry.id === mark.id)
          if (!original || original.note !== mark.note) throw Error('笔记已变更，请重新打开后再试。')
          return {
            ...current,
            marks: marks.map((entry) =>
              entry === original ? { ...entry, note, modifiedAt: Date.now() } : entry,
            ),
          }
        },
        mark,
      )
      update(saved)
      localStorage.removeItem(scheduleKey(book.id + '/' + mark.id))
    } catch (e) {
      notify(errorMessage(e))
    }
  }
  async function save() {
    if (!draft || busy || (!draft.note.trim() && !draft.quote)) return
    wait(true)
    try {
      if (gathered.length > 1) update(await saveBook(book.id, (current) => saveCitations(current, draft)))
      else
        await addNote(book, {
          at: draft.at,
          label: draft.label,
          quote: draft.quote,
          offset: draft.offset,
          note: draft.note.trim(),
          id: Date.now(),
        })
      edit(null)
      notify(gathered.length > 1 ? uiText('已保存 ') + gathered.length + uiText(' 段关联摘录') : uiText('已保存到本书笔记'))
      field.current?.focus()
    } catch (e) {
      notify(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  const notes =
    book.marks?.filter(
      (m) =>
        m.note ||
        m.quote ||
        m.ink?.length ||
        m.photos?.length ||
        m.links?.length ||
        m.sheets?.some((s) => s.photo),
    ) || []
  return (
    <aside
      className="study-side"
      aria-label={uiText('随读笔记')}
      onDragOver={(e) => {
        if (android) e.preventDefault()
      }}
      onDrop={(e) => void collect(e)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !composing(e.nativeEvent)) {
          e.stopPropagation()
          close()
        }
      }}
    >
      <div className="study-bar">
        <strong>{uiText('随读笔记')}</strong>
        {android && (
          <button style={{ marginLeft: 'auto' }} aria-label={uiText('在本页手写')} onClick={() => draw(true)}>
            <PenLine />
          </button>
        )}
        <button title={uiText('关闭随读笔记')} onClick={close}>
          <X />
        </button>
      </div>
      <div className="study-pad">
        {pen && (
          <QuickNote
            book={book}
            library={library || [book]}
            anchor={anchor}
            close={() => draw(false)}
            notify={notify}
            save={addNote}
            handwriting
          />
        )}
        <div className="pad-composer">
          <div className="pad-source">
            <span className="cut">{draft?.label || anchor.label}</span>
            {draft &&
              (draft.at.chapter !== anchor.at.chapter ||
                Math.abs(draft.at.ratio - anchor.at.ratio) > 0.001) &&
              !draft.quote && (
                <button
                  onClick={() => edit({ ...draft, at: anchor.at, label: anchor.label, offset: undefined })}
                >
                  {uiText('改为当前页')}
                </button>
              )}
          </div>
          {draft && !!gathered.length && (
            <div ref={roll} className="pad-citations" aria-label={uiText('待保存的原文引用')}>
              {gathered.map((item, i) => (
                <blockquote key={i}>
                  <button
                    type="button"
                    className="pad-open-source"
                    onClick={() => jump({ ...item, note: '', id: 0 })}
                    aria-label={uiText('回看第 ') + (i + 1) + uiText(' 段引用')}
                  >
                    {gathered.length > 1 && (
                      <small>
                        {i + 1} · {item.label}
                      </small>
                    )}
                    <span>{item.quote}</span>
                  </button>
                  <button
                    type="button"
                    title={uiText('移除引用')}
                    aria-label={uiText('移除第 ') + (i + 1) + uiText(' 段引用')}
                    onClick={() => edit(removeCitation(draft, i))}
                  >
                    <X size={15} />
                  </button>
                </blockquote>
              ))}
            </div>
          )}
          <WritingTools editor={field} value={draft?.note || ''} change={write} />
          <textarea
            ref={field}
            readOnly={busy}
            aria-label={uiText('随读笔记内容')}
            placeholder={uiText('写下此刻的想法…')}
            value={draft?.note || ''}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (command(e.nativeEvent, 'Enter') || command(e.nativeEvent, 's')) {
                e.preventDefault()
                void save()
              }
            }}
          />
          <div className="pad-actions">
            {anchor.quote ? (
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  include(anchor)
                  window.getSelection()?.removeAllRanges()
                  field.current?.focus()
                }}
              >
                <Quote size={15} />
                {draft?.quote ? uiText('继续摘录') : uiText('引用选文')}
              </button>
            ) : (
              <small>
                {draft && android
                  ? stored
                    ? uiText('已暂存')
                    : uiText('暂存失败')
                  : appleKeyboard
                    ? '⌘ Return'
                    : 'Ctrl + Enter'}
              </small>
            )}
            <button
              disabled={busy || !draft || (!draft.note.trim() && !draft.quote)}
              onClick={() => void save()}
            >
              <Check size={17} />
              {uiText('保存笔记')}
            </button>
          </div>
        </div>
        {notes.length > 0 && (
          <h3>
            {uiText('本书笔记')}<small>{notes.length}</small>
          </h3>
        )}
        <div className="pad-list">
          {notes.map((m) => (
            <div key={m.id} className="pad-entry">
              <button className="pad-jump cut" onClick={() => jump(m)} title={uiText('跳转原文')}>
                <small className="cut">
                  {m.label} · {percent(m.at.percent)}
                </small>
                {android && <ArrowUpRight size={16} aria-hidden />}
              </button>
              {m.ink?.length || m.sheets?.some((s) => s.photo) ? (
                <Thumbnail ink={m.ink || []} sheets={m.sheets} />
              ) : null}
              {m.note || !!m.photos?.length ? (
                <Written
                  text={m.note}
                  photos={m.photos}
                  photoLines={m.photoLines}
                  limit={expanded === m.id ? undefined : 180}
                  onTask={(note) => void toggleTask(m, note)}
                />
              ) : (
                <span>{m.quote}</span>
              )}
              {m.quote && (m.note || !!m.photos?.length) && (
                <em className="cut" style={{ borderColor: m.color }}>
                  {m.quote}
                </em>
              )}
              {android && library && (
                <DraftRelations books={library} value={m.links} self={{ bookId: book.id, id: m.id }} />
              )}
              {m.note && m.note.length > 180 && (
                <button
                  className="pad-expand"
                  aria-expanded={expanded === m.id}
                  onClick={() => expand(expanded === m.id ? undefined : m.id)}
                >
                  {expanded === m.id ? uiText('收起') : uiText('展开笔记')}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </aside>
  )
}

export function Divider() {
  const [drag, activate] = useState(false)
  const [vertical, orient] = useState(true)
  const [ratio, change] = useState(53)
  const grip = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const bar = grip.current!
    const observer = new ResizeObserver(() => orient(bar.offsetWidth < bar.offsetHeight))
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    grip.current?.parentElement?.style.setProperty('--split', ratio + '%')
  }, [ratio])
  const clamp = (value: number) => change(Math.max(40, Math.min(68, Math.round(value))))
  return (
    <div
      role="separator"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      tabIndex={0}
      aria-label={uiText('调整分栏')}
      aria-valuemin={40}
      aria-valuemax={68}
      aria-valuenow={ratio}
      className="study-grip"
      data-drag={drag}

      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        activate(true)
      }}
      onPointerMove={(e) => {
        if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        const bar = e.currentTarget
        const box = bar.parentElement!.getBoundingClientRect()
        clamp(
          100 *
            (bar.offsetWidth < bar.offsetHeight
              ? (e.clientX - box.left) / box.width
              : (e.clientY - box.top) / box.height),
        )
      }}
      onLostPointerCapture={() => activate(false)}
      onKeyDown={(e) => {
        if (!e.key.startsWith('Arrow')) return
        e.preventDefault()
        e.stopPropagation()
        clamp(ratio + (['ArrowRight', 'ArrowDown'].includes(e.key) ? 4 : -4))
      }}
      onDoubleClick={() => change(53)}
      ref={grip}
    />
  )
}
