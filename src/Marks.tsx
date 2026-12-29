import { interfaceLocale, uiText } from './i18n'
import { NoteTile } from './notes/NoteTile'
import { savedRules, ruleKey, smartMatches, type Rule } from './notes/smart'
import { SwipeNote } from './notes/SwipeNote'
import { Jot } from './notes/Jot'
import { android } from './android'
import { NotebookTools, NoteActions, NotebookEmpty, type SortMode } from './notes/Notebook'
import { NoteExport } from './notes/NoteExport'
import { noteLines } from './notes/writingText'
import { contentForSearch } from './notes/link-index'
import { markdownArticle, shiftImages, reorderedSizes } from './notes/paragraphs'
import { Ellipsis, ChevronRight } from 'lucide-react'
import { FolderNav, FolderPicker, Batch, inScope, scopeName, type Scope } from './notes/Folders'
import { noteTitle, organizeNotes, type Operation } from './notes/organize'
import { PhotoPicker, PhotoStrip } from './notes/Photos'
import { NoteLinks, NoteNetwork, Relations } from './notes/Links'
import { taskCounts, Written, WritingTools } from './notes/Writing'
import { Folder, Pin, RotateCcw } from 'lucide-react'
import { command } from './keyboard'
import { saveFile } from './harmony/platform'
import { NoteHelp } from './Deferred'
import { InkPad, Thumbnail } from './notes/InkPad'
import { Review } from './notes/ReviewDialog'
import { hasCard, noteTags, scheduleKey, type Entry } from './notes/review'
import { picture, prepareSheet } from './notes/ink'
import { sheetCount } from './notes/ink-edit'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowDownWideNarrow,
  NotepadText,
  SquarePen,
  PenLine,
  ListFilter,
  NotebookPen,
  Hash,
  Bookmark,
  Check,
  Circle,
  CircleCheck,
  Layers,
  Share,
  Pencil,
  Quote,
  Search,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react'
import { errorMessage, notebook, percent, saveBook, type Book, type Mark, type Position } from './library'
import './marks.css'
import './notes/compact-index.css'

type Props = {
  books: Book[]
  library?: Book[]
  changeFolder?: (folder?: string) => void
  update: (book: Book) => void
  open: (book: Book, position: Position, mark: Mark) => void
  query: string
  clearSearch?: () => void
  initialFilter?: 'all' | 'task' | 'trash'
  compact: boolean
  compose?: () => void
  writeInk?: () => void
  editNote?: (book: Book, mark: Mark) => void
}
const colors = [
  ['', '无色'],
  ['#389582', '松绿'],
  ['#dea543', '琥珀'],
  ['#d7786c', '珊瑚'],
  ['#5e92cb', '湖蓝'],
  ['#9a78bf', '藤紫'],
]
const icons = [NotepadText, Bookmark, Quote, StickyNote]
const filters = ['全部', '书签', '摘录', '笔记']
function noteFormats(locale: string) {
  const time = { hour: '2-digit', minute: '2-digit', hour12: false } as const
  return {
    locale,
    created: new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit', ...time }),
    timeOnly: new Intl.DateTimeFormat(locale, time),
    shortDate: new Intl.DateTimeFormat(locale, { month: 'numeric', day: 'numeric' }),
    month: new Intl.DateTimeFormat(locale, { month: 'long' }),
    monthYear: new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }),
    sortTitle: new Intl.Collator(locale, { numeric: true }),
  }
}
let calendar: ReturnType<typeof noteFormats> | undefined
function formats() {
  const locale = interfaceLocale()
  if (calendar?.locale !== locale) calendar = noteFormats(locale)
  return calendar
}
function noteDay(now: Date, id: number) {
  const date = new Date(id)
  const midnight = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset)
  if (date >= midnight(0)) return uiText('今天')
  if (date >= midnight(1)) return uiText('昨天')
  if (date >= midnight(6)) return uiText('近七天')
  if (date >= midnight(29)) return uiText('近三十天')
  return (date.getFullYear() === now.getFullYear() ? formats().month : formats().monthYear).format(date)
}

export function MarkColors({ value = '', change }: { value?: string; change: (color: string) => void }) {
  return (
    <div className="mk-colors" role="group" aria-label={uiText('标记颜色')}>
      {colors.map(([color, name]) => (
        <button
          key={name}
          type="button"
          title={uiText(name)}
          aria-label={uiText(name)}
          aria-pressed={color === value}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => change(color)}
        >
          <span style={{ backgroundColor: color || 'var(--pane)' }}>
            {!color ? <X size={14} /> : color === value && <Check size={15} strokeWidth={3} />}
          </span>
        </button>
      ))}
    </div>
  )
}

// Document text is quoted as plain text, including any embedded HTML or Markdown links.
const md = (text: string) =>
  text
    .replace(/[\\*_[\]~\x60#|]/g, '\\$&')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')

let preparing = false
async function download(entries: Entry[], library: Book[]) {
  if (preparing) return
  preparing = true
  try {
    await markdown(entries, library)
  } catch (e) {
    window.dispatchEvent(new CustomEvent('moyu-alert', { detail: '导出未完成，' + errorMessage(e) }))
  } finally {
    preparing = false
  }
}
async function markdown(entries: Entry[], library: Book[]) {
  const groups = new Map<Book, Mark[]>()
  for (const { book, mark } of entries) {
    if (!groups.has(book)) groups.set(book, [])
    groups.get(book)!.push(mark)
  }
  const parts: (Blob | string)[] = ['# 书签笔记']
  let last = performance.now(),
    size = 0
  for (const [book, marks] of groups) {
    parts.push('## ' + md(book.title) + (book.author ? ' · ' + md(book.author) : ''))
    for (const m of marks) {
      const name = colors.find(([color]) => color && color === m.color)?.[1]
      parts.push(
        '### ' + md(m.label) + ' · ' + percent(m.at.percent),
        formats().created.format(m.id) + (name ? ' · ' + name : ''),
      )
      if (m.folder) parts.push('笔记本 · ' + md(m.folder))
      for (const ref of m.links || []) {
        const origin = library.find((b) => b.id === ref.bookId)
        const linked = origin?.marks?.find((item) => item.id === ref.id)
        if (origin && linked) parts.push('关联 · ' + md(origin.title) + ' / ' + md(linked.label))
      }
      if (m.quote) parts.push('> ' + md(m.quote).replace(/\r?\n/g, '\n> '))
      if (m.ink?.length || m.sheets?.some((s) => s.photo || s.transcript)) {
        const strokes = m.ink || []
        const total = sheetCount(strokes, m.sheets)
        const pages = new Map<number, typeof strokes>()
        for (const line of strokes) {
          const n = line.sheet ?? 0
          if (!pages.has(n)) pages.set(n, [])
          pages.get(n)!.push(line)
        }
        for (let i = 0; i < total; i++) {
          const page = pages.get(i) || []
          if (page.length || m.sheets?.[i]?.photo) {
            if (m.sheets?.[i]?.photo) await prepareSheet(m.sheets[i])
            const item = new Blob(['![手写笔记](', picture(page, m.sheets?.[i]), ')'])
            size += item.size
            if (size > 400 * 1024 * 1024) throw Error('图片过多，请分批导出。')
            parts.push(item)
          }
          const transcript = m.sheets?.[i]?.transcript
          if (transcript) parts.push('手写文字 · 第 ' + (i + 1) + ' 页\n\n' + md(transcript))
          if (performance.now() - last > 14) {
            await new Promise<void>((r) => setTimeout(r, 0))
            last = performance.now()
          }
        }
      }
      if (m.note || m.photos?.length)
        parts.push(
          markdownArticle(m, (source) =>
            source
              .replaceAll('&', '&amp;')
              .replaceAll('<', '&lt;')
              .replaceAll('>', '&gt;')
              .replaceAll('[', '\\[')
              .replace(/^(\s*(?:[-*+]|\d+[.)])\s+)\\\[([ xX])\]/gm, '$1[$2]')
              .replace(/^&gt; /gm, '> '),
          ),
        )
    }
  }
  const title = groups.size === 1 ? entries[0].book.title : 'latice'
  const filename = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 64) + ' - 书签笔记.md'
  saveFile(
    filename,
    new Blob(
      parts.flatMap((p, i) => [p, i === parts.length - 1 ? '\n' : '\n\n']),
      { type: 'text/markdown;charset=utf-8' },
    ),
  )
}

function Highlight({ text, term }: { text: string; term: string }) {
  const i = term ? text.toLowerCase().indexOf(term) : -1
  return i < 0 ? (
    text
  ) : (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + term.length)}</mark>
      {text.slice(i + term.length)}
    </>
  )
}

type PendingEdit = { original: Mark; draft: Mark; drawing: boolean }
type ItemProps = Pick<Props, 'open' | 'update' | 'compact' | 'editNote'> & {
  menu?: () => void
  brief?: boolean
  tasksOnly?: boolean
  library: Book[]
  pending: Map<string, PendingEdit>
  deleted?: number
  entry: Entry
  term: string
  time: string
  selected?: boolean
  toggle: () => void
}
function Item({
  editNote,
  menu,
  brief,
  tasksOnly,
  pending,
  entry,
  library,
  deleted,
  term,
  time,
  open,
  update,
  selected,
  toggle,
  compact,
}: ItemProps) {
  const { book, mark: m } = entry
  const matchText = term.trim().normalize('NFKC').toLowerCase()
  const matchPage = matchText
    ? (m.sheets?.findIndex((s) => s.transcript?.normalize('NFKC').toLowerCase().includes(matchText)) ?? -1)
    : !m.note && !m.ink?.length
      ? (m.sheets?.findIndex((s) => s.transcript) ?? -1)
      : -1
  const transcript = matchPage >= 0 ? m.sheets![matchPage].transcript || '' : ''
  const from = Math.max(0, transcript.toLowerCase().indexOf(matchText) - 22)
  const editor = useRef<HTMLTextAreaElement>(null)
  const resumed = deleted ? undefined : pending.get(entry.key)
  const initial = resumed?.draft || m
  const before = useRef(resumed?.original || m)
  const [photos, setPhotos] = useState(initial.photos)
  const [links, setLinks] = useState(initial.links)
  const [folder, setFolder] = useState(initial.folder)
  const [pinned, pin] = useState(initial.pinned)
  const [loading, setLoading] = useState(false)
  const [busy, wait] = useState(false)
  const [mode, setMode] = useState<'read' | 'edit'>(resumed ? 'edit' : 'read')
  const [confirming, confirm] = useState(false)
  const [error, report] = useState('')
  const [note, write] = useState(initial.note)
  const free = book.id === notebook.id
  const anchored = !!m.ink?.some((line) => line.margin)
  const [drawing, draw] = useState(resumed?.drawing || false)
  const [ink, setInk] = useState(initial.ink || [])
  function edit() {
    if (editNote) {
      editNote(book, m)
      return
    }
    confirm(false)
    report('')
    before.current = m
    setFolder(m.folder)
    setPhotos(m.photos)
    setLinks(m.links)
    pin(m.pinned)
    setLoading(false)
    write(m.note)
    choose(m.color)
    setInk(m.ink || [])
    draw(!anchored && !m.pdfInk && !!m.ink?.length)
    setMode('edit')
  }
  const [color, choose] = useState(initial.color)
  const [expanded, expand] = useState(false)
  // Regrouping the feed remounts rows. Keep each open edit until the user saves or cancels it.
  useLayoutEffect(() => {
    if (mode === 'edit')
      pending.set(entry.key, {
        original: before.current,
        draft: { ...before.current, note, ink, links, photos, folder, pinned, color },
        drawing,
      })
  }, [pending, entry.key, mode, note, ink, links, photos, folder, pinned, color, drawing])
  function endEdit() {
    pending.delete(entry.key)
    setMode('read')
  }
  const selecting = selected !== undefined
  const Icon = selecting
    ? selected
      ? CircleCheck
      : Circle
    : m.pinned
      ? Pin
      : m.ink?.length || m.sheets?.some((s) => s.photo || s.transcript)
        ? PenLine
        : m.note || m.photos?.length || m.links?.length
          ? StickyNote
          : m.quote
            ? Quote
            : Bookmark
  const editing = !deleted && !selecting && mode === 'edit'
  const clip = (text: string) => {
    if (term || expanded || editing) return text
    if (brief) return text.split('\n', 1)[0].slice(0, 95)
    const preview = text.slice(0, 180).split('\n', 5).join('\n')
    return preview === text ? text : preview + '…'
  }
  const quote = clip(m.quote)
  const first = m.note.split('\n', 1)[0]
  const titleOnly =
    free &&
    !!first &&
    (first === m.label ||
      first.replace(/^#{1,6}\s+/, '').replace(/(\*\*|~~|\x60)(.*?)\1/g, '$2') === m.label) &&
    !/^([-+*>]|\d+[.)])\s/.test(first)
  const body = titleOnly ? m.note.slice(first.length).trimStart() : m.note
  const tasks = taskCounts(m.note)
  const comment = clip(body)
  const empty =
    free &&
    !note.trim() &&
    !ink.length &&
    !m.sheets?.some((s) => s.photo || s.transcript) &&
    !links?.length &&
    !photos?.length
  async function changeMark(replacement?: Mark, task = false) {
    if (busy) return
    wait(true)
    try {
      if (!replacement) {
        await organizeNotes([entry], { kind: deleted ? 'restore' : 'trash' }, update)
      } else {
        const saved = await saveBook(
          book.id,
          (current) => {
            const marks = current.marks || []
            const original = marks.find((mark) => mark.id === m.id)
            if (!original) throw Error('这条笔记已被移除。')
            const base = task ? m : before.current
            if (original.note !== base.note || (!task && JSON.stringify(original) !== JSON.stringify(base)))
              throw Error('这条笔记已在其他窗口更新，请复制你的修改后重新打开。')
            const next = task
              ? {
                  ...original,
                  note: replacement.note,
                  label: replacement.label,
                  ...(android ? { modifiedAt: Date.now() } : {}),
                }
              : replacement
            return { ...current, marks: marks.map((mark) => (mark.id === m.id ? next : mark)) }
          },
          m,
        )
        update(saved)
        if (replacement.note !== m.note || replacement.ink !== m.ink || replacement.photos !== m.photos)
          localStorage.removeItem(scheduleKey(entry.key))
      }
      report('')
      endEdit()
    } catch (e) {
      report('更改未保存，' + errorMessage(e))
    } finally {
      wait(false)
    }
  }
  function save() {
    if (empty || loading || busy) return
    const text = note.trim()
    void changeMark({
      ...m,
      label: free
        ? noteTitle(text, !!ink.length || !!m.sheets?.some((s) => s.photo || s.transcript), photos)
        : m.label,
      note: text,
      pinned,
      folder,
      links: links?.length ? links : undefined,
      photos: photos?.length ? photos : undefined,
      photoSizes: reorderedSizes(m, photos),
      photoLines: photos?.length && m.photos?.length === photos.length ? shiftImages(m, text) : undefined,
      ink: ink.length || m.sheets?.some((s) => s.photo || s.transcript) ? ink : undefined,
      marginInk: ink.length ? m.marginInk : undefined,
      color: color || undefined,
    })
  }
  function toggleTask(value: string) {
    const text = m.note.slice(0, m.note.length - body.length) + value
    void changeMark(
      { ...m, note: text, label: free ? noteTitle(text, !!m.ink?.length, m.photos) : m.label },
      true,
    )
  }
  // Book entries lead to the passage. Standalone notebook entries have no source.
  const activate = () => (selecting ? toggle() : free ? edit() : open(book, m.at, m))
  const actionable = selecting || (!editing && !deleted)
  return (
    <div
      className="mk-entry"
      data-selected={selected}
      data-pinned={m.pinned}
      data-editing={editing}
      onContextMenu={
        menu && actionable && !selecting
          ? (e) => {
              if (!(e.target as Element).closest('a,input,textarea')) {
                e.preventDefault()
                menu()
              }
            }
          : undefined
      }
      onKeyDown={(e) => {
        if (e.key === 'Escape' && mode !== 'read') {
          e.preventDefault()
          if (confirming) confirm(false)
          else endEdit()
        }
      }}
    >
      <div
        className="mk-content"
        data-clickable={actionable}
        data-selected={selected}
        onClick={(e) => {
          if (actionable && !(e.target as Element).closest('button,input,a')) activate()
        }}
      >
        <Icon
          className="mk-symbol"
          size={20}
          style={{ color: selecting ? undefined : m.color || undefined }}
        />
        <span className="mk-info">
          <button
            className="cut mk-heading"
            type="button"
            disabled={!actionable}
            aria-pressed={selected}
            title={
              (selecting ? uiText('选择') : deleted ? uiText('已删除') : free ? uiText('编辑') : uiText('跳转到')) +
              '《' +
              book.title +
              '》' +
              m.label
            }
            onClick={activate}
          >
            <Highlight text={free || compact ? m.label : book.title} term={term} />
          </button>
          <span className="mk-meta">
            {!free && !compact && (
              <>
                <span className="cut">
                  <Highlight text={m.label} term={term} />
                </span>
                <span>·</span>
              </>
            )}
            {!free && (
              <>
                <span>{percent(m.at.percent)}</span>
                <span>·</span>
              </>
            )}
            <time dateTime={new Date(deleted || m.id).toISOString()} title={formats().created.format(deleted || m.id)}>
              {deleted ? formats().shortDate.format(deleted) + ' · ' + uiText('已删除') : time}
            </time>
            {menu && (m.folder || tasks.total > 0) && (
              <span className="nt-small cut">
                {m.folder && (
                  <>
                    <Folder size={14} /> {m.folder}
                  </>
                )}
                {tasks.total > 0 && ' · ' + tasks.done + '/' + tasks.total + uiText(' 已完成')}
              </span>
            )}
          </span>
        </span>
        {!menu && ((folder && editing) || (m.folder && !editing) || (tasks.total > 0 && !editing)) && (
          <span className="nb-meta">
            {(editing ? folder : m.folder) && (
              <span className="cut">
                <Folder size={14} /> {editing ? folder : m.folder}
              </span>
            )}
            {!!tasks.total && !editing && (
              <small>
                {tasks.done}/{tasks.total} {uiText('已完成')}
              </small>
            )}
          </span>
        )}
        {m.quote && !tasksOnly && (
          <span className="mk-quote" style={{ borderColor: m.color }}>
            <Highlight text={quote} term={term} />
          </span>
        )}
        {m.ink &&
          (!!m.ink.length || m.sheets?.some((s) => s.photo)) &&
          !editing &&
          !brief &&
          !tasksOnly &&
          !selecting && <Thumbnail ink={m.ink} sheets={m.sheets} />}
        {!editing && !tasksOnly && matchPage >= 0 && (
          <span className="mk-note">
            <small>{uiText('手写 · 第')} {matchPage + 1} {uiText('页')}</small>
            <Highlight text={transcript.slice(from, from + 90)} term={term} />
          </span>
        )}
        {tasksOnly && !selecting && (
          <div className="nt-tasks">
            {Array.from(noteLines(m.note), ({ checkbox, done, text }) =>
              checkbox !== undefined && !done ? (
                <button
                  key={checkbox}
                  role="checkbox"
                  aria-checked={false}
                  aria-label={text || uiText('待办事项')}
                  disabled={busy || selecting}
                  onClick={(e) => {
                    e.stopPropagation()
                    const value = m.note.slice(0, checkbox) + 'x' + m.note.slice(checkbox + 1)
                    void changeMark({ ...m, note: value }, true)
                  }}
                >
                  <Circle />
                  <span>
                    <Highlight text={text || '待办事项'} term={term} />
                  </span>
                </button>
              ) : null,
            )}
          </div>
        )}
        {comment && !editing && (!tasksOnly || selecting) && (
          <span className="mk-note">
            <Written
              text={body}
              term={term}
              limit={body === comment ? undefined : comment.length - 1}
              onTask={deleted || selecting || busy ? undefined : toggleTask}
            />
          </span>
        )}
      </div>
      {!editing && !selecting && !brief && !tasksOnly && !!m.photos?.length && (
        <div className="nb-photos">
          <PhotoStrip photos={m.photos} />
        </div>
      )}
      {!editing && !selecting && !deleted && !brief && !tasksOnly && (
        <Relations book={book} books={library} mark={m} open={open} />
      )}
      {!selecting && deleted && (
        <div className="mk-tools">
          <button
            className={android ? 'nt-restore' : 'icon'}
            title={uiText('恢复笔记')}
            aria-label={uiText('恢复笔记')}
            disabled={busy}
            onClick={() => void changeMark()}
          >
            {android ? uiText('恢复') : <RotateCcw size={19} />}
          </button>
        </div>
      )}
      {!deleted && !selecting && mode === 'read' && (
        <div className="mk-tools">
          {menu ? (
            <button
              className="icon"
              aria-label={uiText('更多操作 · ') + m.label}
              aria-haspopup="dialog"
              onClick={menu}
            >
              <Ellipsis size={21} />
            </button>
          ) : (
            <button className="icon" aria-label={uiText('编辑') + m.label} title={uiText('编辑笔记和颜色')} onClick={edit}>
              <Pencil size={18} />
            </button>
          )}
        </div>
      )}
      {!selecting && !deleted && menu && !free && !tasksOnly && (
        <div className="nt-origin-actions">
          <button type="button" className="nt-source nt-return" onClick={activate}>
            {uiText('回到原文')}
            <ChevronRight size={15} />
          </button>
          {!m.pdfInk && (
            <button type="button" className="nt-source" onClick={edit}>
              <Pencil size={16} />
              {m.note || m.ink?.length || m.photos?.length || m.links?.length ? uiText('编辑笔记') : uiText('写想法')}
            </button>
          )}
        </div>
      )}
      {(expanded || quote !== m.quote || comment !== body) &&
        !editing &&
        !term &&
        !brief &&
        !tasksOnly &&
        !selecting && (
          <button className="text-btn mk-more" onClick={() => expand(!expanded)}>
            {expanded ? uiText('收起') : uiText('展开全文')}
          </button>
        )}
      {editing && (
        <form
          className="mk-editor"
          onSubmit={(e) => {
            e.preventDefault()
            if (!confirming) save()
          }}
        >
          <WritingTools editor={editor} value={note} change={write}>
            <PhotoPicker editor={editor} value={photos} change={setPhotos} busy={setLoading} />
            <NoteLinks books={library} value={links} change={setLinks} self={{ bookId: book.id, id: m.id }} />
            <FolderPicker books={library} value={folder} change={setFolder} />
          </WritingTools>
          <textarea
            ref={editor}
            autoFocus={!resumed}
            className="field"
            rows={4}
            aria-label={uiText('笔记内容')}
            value={note}
            placeholder={m.quote ? uiText('写下想法或 #标签，留空保留摘录') : uiText('写下想法或 #标签，留空只保留书签')}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (command(e.nativeEvent, 'Enter') || command(e.nativeEvent, 's')) {
                e.preventDefault()
                if (!confirming) save()
              }
            }}
          />
          <PhotoStrip photos={photos} change={setPhotos} />
          <div className="mk-editor-tools">
            <NoteHelp text={note} change={write} />
            {anchored ? (
              <p className="hint">{uiText('回到原页，选橡皮划过要擦掉的笔迹。已保存的笔迹也能擦。')}</p>
            ) : m.pdfInk ? (
              <p className="hint">{uiText('请回到 PDF 原页编辑批注笔迹。')}</p>
            ) : (
              <button
                type="button"
                className="quick-draw"
                aria-pressed={drawing}
                onClick={() => draw(!drawing)}
              >
                <PenLine size={18} />
                {drawing ? uiText('收起手写') : uiText('手写')}
              </button>
            )}
            <button
              type="button"
              className="icon nb-pin"
              aria-pressed={!!pinned}
              title={pinned ? uiText('取消置顶') : uiText('置顶笔记')}
              onClick={() => pin(!pinned)}
            >
              <Pin size={18} fill={pinned ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              title={uiText('删除书签')}
              aria-label={uiText('删除这条记录')}
              aria-expanded={confirming}
              className="icon mk-trash"
              onClick={() => confirm(!confirming)}
            >
              <Trash2 size={19} />
            </button>
          </div>
          {!anchored && drawing && <InkPad ink={ink} reference={m.quote || ''} change={setInk} />}
          {confirming ? (
            <div role="alert" className="mk-actions mk-confirm">
              <span>{uiText('移至「最近删除」？之后可以恢复。')}</span>
              <button type="button" className="secondary" autoFocus onClick={() => confirm(false)}>
                {uiText('取消')}
              </button>
              <button type="button" className="primary danger" onClick={() => void changeMark()}>
                {uiText('确认删除')}
              </button>
            </div>
          ) : (
            <div className="mk-actions">
              <MarkColors value={color} change={choose} />
              <button type="button" className="secondary" onClick={() => endEdit()}>
                {uiText('取消')}
              </button>
              <button className="primary" type="submit" disabled={empty || busy || loading}>
                {uiText('保存')}
              </button>
            </div>
          )}
        </form>
      )}
      {error && (
        <p className="error" role="alert">
          {uiText(error)}
        </p>
      )}
    </div>
  )
}

export function Marks({
  books,
  library = books,
  changeFolder,
  query,
  clearSearch,
  initialFilter,
  compact,
  open,
  update,
  compose,
  editNote,
  writeInk,
}: Props) {
  const journal = android && !compact
  const [mode, setMode] = useState<SortMode>(() =>
    journal ? (localStorage.getItem('latice-note-sort') as SortMode) || 'recent' : 'recent',
  )
  const [brief, setBrief] = useState(() => journal && localStorage.getItem('latice-note-brief') === 'true')
  const [gallery, showGallery] = useState(
    () => journal && localStorage.getItem('latice-notes-gallery') === 'true',
  )
  const [rules, setRules] = useState<Rule[]>(() => (journal ? savedRules() : []))
  const [options, showOptions] = useState<Entry & { view?: 'move' | 'remove' }>()
  const [exportEntries, exporting] = useState<Entry[]>()
  const [network, explore] = useState(false)
  const [pending] = useState(() => new Map<string, PendingEdit>())
  const [scope, setScope] = useState<Scope>(initialFilter || 'all')
  useEffect(() => {
    if (!journal) return
    const reload = () => {
      const next = savedRules()
      setRules(next)
      setScope((scope) =>
        scope.startsWith('rule:') && !next.some((r) => 'rule:' + r.name === scope) ? 'all' : scope,
      )
    }
    window.addEventListener('latice-cloud-applied', reload)
    return () => window.removeEventListener('latice-cloud-applied', reload)
  }, [journal])
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const trash = scope === 'trash'
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState(0)
  const byPlace = mode === 'place'
  function sort(next: SortMode) {
    setMode(next)
    if (journal) localStorage.setItem('latice-note-sort', next)
  }
  const [tag, setTag] = useState('')
  const [reviewing, review] = useState(false)
  const [selection, select] = useState<Set<string> | null>(null)
  const term = (compact ? search : query).trim().toLowerCase()
  const tokens = journal ? term.normalize('NFKC').split(/\s+/) : [term.normalize('NFKC')]
  // Each ink preview owns a canvas. Mount more rows as they approach the viewport.
  const [visible, setVisible] = useState(28)
  const nextPage = useRef<HTMLButtonElement>(null)
  useEffect(() => setVisible(28), [filter, scope, tag, term, mode])
  useEffect(() => select(null), [filter, term, tag, scope])
  useEffect(() => {
    changeFolder?.(scope.startsWith('folder:') ? scope.slice(7) || undefined : undefined)
    return () => changeFolder?.(undefined)
  }, [scope, changeFolder])
  function choose(value: Scope) {
    setScope(value)
    setTag('')
    setFilter(0)
    report('')
  }
  useLayoutEffect(() => {
    if (initialFilter) choose(initialFilter)
  }, [initialFilter])
  const all = books.flatMap((book) =>
    (book.marks || []).map((mark) => ({ book, mark, key: book.id + '/' + mark.id })),
  )
  const removed = books
    .flatMap((book) =>
      (book.trash || []).map(({ mark, deletedAt }) => ({
        book,
        mark,
        key: book.id + '/' + mark.id,
        deletedAt,
      })),
    )
    .sort((a, b) => b.deletedAt - a.deletedAt)
  const dates = new Map(removed.map((e) => [e.key, e.deletedAt]))
  const rule = rules.find((r) => 'rule:' + r.name === scope)
  const tiles = gallery && !trash && !!editNote && !pending.size && scope !== 'task'
  function toggle(entry: Entry) {
    const next = new Set(selection)
    if (next.has(entry.key)) next.delete(entry.key)
    else next.add(entry.key)
    select(next)
  }
  const source: Entry[] = trash
    ? removed
    : rule
      ? smartMatches(all, library, rule)
      : scope === 'linked' || scope === 'recent'
        ? smartMatches(all, library, { name: '', query: '', types: [scope] })
        : all.filter((e) => inScope(e.mark, scope))
  const missing = scope !== 'all' && !source.length
  useLayoutEffect(() => {
    if (!journal && missing && (scope.startsWith('folder:') || trash)) setScope('all')
  }, [missing, scope, trash, journal])
  const tags = new Map<string, number>()
  const matches = source.filter(({ book, mark }) => {
    const labels = noteTags(mark.note)
    for (const label of labels) tags.set(label, (tags.get(label) ?? 0) + 1)
    return (
      (!tag || labels.includes(tag)) &&
      (!term ||
        tokens.every(
          (token) =>
            contentForSearch(mark).includes(token) ||
            [book.title, book.author].some((text) => text?.normalize('NFKC').toLowerCase().includes(token)),
        ))
    )
  })
  const tagRemoved = !!tag && !tags.has(tag)
  useEffect(() => {
    if (tagRemoved) setTag('')
  }, [tagRemoved])
  const sets = [
    matches,
    matches.filter(
      ({ mark }) =>
        !mark.quote &&
        !mark.note &&
        !mark.ink?.length &&
        !mark.sheets?.some((s) => s.photo || s.transcript) &&
        !mark.links?.length &&
        !mark.photos?.length,
    ),
    matches.filter(({ mark }) => mark.quote),
    matches.filter(
      ({ mark }) =>
        mark.note ||
        mark.ink?.length ||
        mark.sheets?.some((s) => s.photo || s.transcript) ||
        mark.links?.length ||
        mark.photos?.length,
    ),
  ]
  const date = (m: Mark) => (android && mode !== 'created' ? m.modifiedAt || m.id : m.id)
  const { sortTitle, shortDate, timeOnly } = formats()
  const entries = trash
    ? sets[filter]
    : sets[filter].sort((a, b) =>
        byPlace
          ? sortTitle.compare(a.book.title, b.book.title) ||
            a.mark.at.chapter - b.mark.at.chapter ||
            a.mark.at.ratio - b.mark.at.ratio
          : Number(!!b.mark.pinned) - Number(!!a.mark.pinned) ||
            (mode === 'title' ? sortTitle.compare(a.mark.label, b.mark.label) : 0) ||
            date(b.mark) - date(a.mark),
      )
  const hasMore = journal && entries.length > visible
  useEffect(() => {
    if (!hasMore || !nextPage.current || !window.IntersectionObserver) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setVisible(visible + 28)
      },
      { rootMargin: '500px' },
    )
    observer.observe(nextPage.current)
    return () => observer.disconnect()
  }, [hasMore, visible])
  const chosen = selection ? entries.filter((e) => selection.has(e.key)) : entries
  const allChosen = chosen.length === entries.length
  async function run(action: Operation) {
    if (!chosen.length || busy) return
    wait(true)
    report('')
    try {
      await organizeNotes(chosen, action, update)
      if (action.kind === 'purge') for (const { key } of chosen) pending.delete(key)
      select(null)
    } catch (e) {
      report(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  if (!journal && !all.length && !removed.length)
    return (
      <div className="mk-none">
        <NotebookPen size={52} strokeWidth={1.3} />
        <h3>{uiText('还没有笔记')}</h3>
        <p>
          {compact
            ? uiText('选中文字来摘录，或点书签记下这一页。')
            : uiText('阅读时保存的摘录、书签和随手记都会显示在这里。')}
        </p>
        {compose && (
          <button className="primary" onClick={compose}>
            <SquarePen size={18} />
            {uiText('写第一条笔记')}
          </button>
        )}
      </div>
    )
  const controls = (
    <div className="mk-controls">
      {!trash && (
        <button
          className="text-btn mk-study"
          disabled={!chosen.some(hasCard)}
          aria-label={uiText('复习笔记')}
          title={selection ? uiText('复习选中的笔记和摘录') : uiText('复习当前范围的笔记和摘录')}
          onClick={() => review(true)}
        >
          <Layers size={19} />
          <span>{uiText('复习')}</span>
        </button>
      )}
      {selection ? (
        <button
          className="text-btn"
          onClick={() => select(new Set(allChosen ? [] : entries.map((e) => e.key)))}
        >
          {allChosen ? uiText('取消全选') : uiText('全选')}
        </button>
      ) : (
        !trash && (
          <button
            className="text-btn mk-sort"
            aria-label={byPlace ? uiText('按位置') : uiText('最新')}
            title={uiText('切换时间或阅读位置排序')}
            onClick={() => sort(byPlace ? 'recent' : 'place')}
          >
            <ArrowDownWideNarrow size={19} />
            <span>{byPlace ? uiText('按位置') : uiText('最新')}</span>
          </button>
        )
      )}
      <button
        className="text-btn"
        disabled={!entries.length}
        onClick={() => select(selection ? null : new Set())}
      >
        {selection ? uiText('取消') : uiText('多选')}
      </button>
      {!trash && (
        <button
          className="mk-export"
          aria-label={selection ? uiText('导出 ') + chosen.length + uiText(' 条') : uiText('导出 Markdown')}
          disabled={!chosen.length}
          title={uiText('导出 ') + chosen.length + uiText(' 条为 Markdown')}
          onClick={() => download(chosen, library)}
        >
          <Share size={19} />
          {selection && <span>{chosen.length}</span>}
        </button>
      )}
    </div>
  )
  const now = new Date()
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime()
  const sections = new Map<string, Entry[]>()
  const counts = new Map<string, number>()
  for (const [i, entry] of entries.entries()) {
    const name = trash
      ? journal
        ? noteDay(now, dates.get(entry.key)!)
        : uiText('最近删除')
      : byPlace
        ? entry.book.id
        : entry.mark.pinned
          ? uiText('已置顶')
          : mode === 'title'
            ? uiText('按标题')
            : noteDay(now, date(entry.mark))
    counts.set(name, (counts.get(name) || 0) + 1)
    if (journal && i >= visible) continue
    if (!sections.has(name)) sections.set(name, [])
    sections.get(name)!.push(entry)
  }
  return (
    <div
      className={'mk-list' + (compact ? ' mk-compact' : '')}
      data-journal={journal}
      data-brief={brief}
      data-selecting={!!selection}
    >
      {compact && (
        <label className="find">
          <Search />
          <input
            type="search"
            value={search}
            aria-label={uiText('搜索书签笔记')}
            placeholder={uiText('搜索章节、摘录和笔记')}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      )}
      <div className="mk-layout">
        <div className="mk-bar">
          <div className="mk-organisation">
            <div className="mk-filters" role="group" aria-label={uiText('筛选类型')}>
              {filters.map((label, i) => {
                const MarkType = icons[i]
                return (
                  <button
                    key={label}
                    aria-label={uiText(label)}
                    aria-pressed={filter === i}
                    onClick={() => setFilter(i)}
                  >
                    <MarkType size={20} /> {uiText(label)}
                    <small>{sets[i].length}</small>
                  </button>
                )
              })}
            </div>
            {journal ? (
              <NotebookTools
                scope={scope}
                choose={choose}
                books={books}
                update={update}
                all={all}
                removed={removed.length}
                rules={rules}
                updateRules={(updated) => {
                  localStorage.setItem(ruleKey, JSON.stringify(updated))
                  window.dispatchEvent(new Event('latice-library-saved'))
                  setRules(updated)
                }}
                gallery={gallery}
                toggleGallery={() => {
                  localStorage.setItem('latice-notes-gallery', String(!gallery))
                  showGallery(!gallery)
                }}
                mode={mode}
                sort={sort}
                brief={brief}
                toggleBrief={() => {
                  localStorage.setItem('latice-note-brief', String(!brief))
                  setBrief(!brief)
                }}
                selecting={!!selection}
                entries={entries}
                chosen={chosen}
                select={select}
                review={() => review(true)}
                share={() => exporting(chosen)}
                network={() => explore(true)}
              />
            ) : (
              <>
                <FolderNav scope={scope} choose={choose} books={books} all={all} removed={removed.length} />
                {android && controls}
              </>
            )}
            {tags.size > 0 && !(journal && selection) && (
              <div className="mk-tags" role="group" aria-label={uiText('筛选笔记标签')}>
                {(!journal || tag) && (
                  <button aria-pressed={!tag} onClick={() => setTag('')}>
                    {journal ? <X size={16} /> : <Hash size={18} />}
                    {journal ? uiText('清除标签') : uiText('全部标签')}
                  </button>
                )}
                {Array.from(tags)
                  .sort((a, b) => (journal ? Number(b[0] === tag) - Number(a[0] === tag) : 0) || b[1] - a[1])
                  .map(([name, count]) => (
                    <button
                      key={name}
                      aria-label={'#' + name}
                      aria-pressed={tag === name}
                      onClick={(e) => {
                        setTag(name === tag ? '' : name)
                        if (journal) e.currentTarget.parentElement!.scrollLeft = 0
                      }}
                    >
                      <Hash size={18} />
                      <span className="cut">{name}</span>
                      <small>{count}</small>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>
        <div className="mk-feed">
          {journal &&
            !selection &&
            !term &&
            !tag &&
            (filter === 0 || filter === 3) &&
            (scope === 'all' || scope === 'task' || scope.startsWith('folder:')) && (
              <Jot
                key={scope}
                folder={scope.startsWith('folder:') ? scope.slice(7) || undefined : undefined}
                tasksOnly={scope === 'task'}
                update={update}
              />
            )}
          {scope !== 'all' && !journal && (
            <div className="nb-current">
              <button type="button" onClick={() => choose('all')} aria-label={uiText('清除笔记筛选')}>
                <span className="cut">{scopeName(scope)}</span>
                <X size={16} />
              </button>
            </div>
          )}
          {trash && !(journal && (!source.length || selection)) && (
            <p className="nb-caption">{uiText('记录会恢复到原笔记本。移除原书也会清除相关记录。')}</p>
          )}
          {network && editNote && (
            <NoteNetwork books={library} open={open} edit={editNote} close={() => explore(false)} />
          )}
          {exportEntries && (
            <NoteExport
              entries={exportEntries}
              books={library}
              close={() => exporting(undefined)}
              markdown={(items) => markdown(items, library)}
            />
          )}
          {options && (
            <NoteActions
              entry={options}
              initial={options.view}
              books={library}
              update={update}
              close={() => showOptions(undefined)}
              edit={() => editNote?.(options.book, options.mark)}
              open={() => open(options.book, options.mark.at, options.mark)}
              share={() => exporting([options])}
              run={(action) => organizeNotes([options], action, update)}
            />
          )}
          {selection && (
            <Batch
              books={library}
              chosen={chosen}
              trash={trash}
              run={run}
              busy={busy}
              share={journal ? () => exporting(chosen) : undefined}
              review={journal && chosen.some(hasCard) ? () => review(true) : undefined}
            />
          )}
          {error && (
            <p role="alert" className="error">
              {uiText(error)}
            </p>
          )}
          {reviewing && (
            <Review
              entries={chosen}
              close={() => review(false)}
              jump={({ book, mark }) => {
                review(false)
                open(book, mark.at, mark)
              }}
            />
          )}
          {journal && !entries.length && (
            <NotebookEmpty
              scope={scope}
              search={!!term}
              tag={tag}
              hidden={!!source.length}
              choose={choose}
              clearSearch={clearSearch}
              filter={filter}
              compose={compose}
              writeInk={writeInk}
            />
          )}
          {!journal && !entries.length && (
            <>
              <header className="mk-section-head">
                <h3 className="cut">
                  {filter ? filters[filter] : scope === 'all' ? uiText('笔记') : scopeName(scope)}
                </h3>
                {!android && controls}
              </header>
              <div className="mk-none">
                <ListFilter size={42} strokeWidth={1.4} />
                <h3>
                  {term || tag
                    ? uiText('没有找到匹配的记录')
                    : filter
                      ? uiText('还没有') + filters[filter]
                      : scope === 'task'
                        ? uiText('没有未完成的待办')
                        : scope === 'pin'
                          ? uiText('还没有置顶的笔记')
                          : scope === 'photo'
                            ? uiText('还没有图片笔记')
                            : scope === 'pen'
                              ? uiText('还没有手写笔记')
                              : uiText('还没有笔记')}
                </h3>
                <p>
                  {!all.length && removed.length
                    ? uiText('在「最近删除」中可以恢复记录。')
                    : scope === 'task' && !term && !filter
                      ? uiText('写笔记时点清单图标添加待办，完成后可在这里直接勾选。')
                      : term || tag || filter
                        ? uiText('换一个关键词，或清除当前筛选。')
                        : scope === 'pen'
                          ? uiText('打开手写笔记，写下第一笔。')
                          : scope === 'pin'
                            ? uiText('在笔记的更多菜单里选择置顶。')
                            : scope === 'photo'
                              ? uiText('在编辑工具栏点图片图标，插入第一张照片。')
                              : uiText('在书里选中一段文字，轻点「记笔记」。')}
                </p>
                {compact && (term || tag || filter || scope !== 'all') && (
                  <button
                    type="button"
                    className="show-all-marks"
                    onClick={() => {
                      setSearch('')
                      choose('all')
                    }}
                  >
                    {uiText('查看全部记录')}
                  </button>
                )}
              </div>
            </>
          )}
          {Array.from(sections, ([group, groupEntries], i) => (
            <section className="mk-section" key={group}>
              <header className="mk-section-head">
                <h3 className="cut">{!trash && byPlace ? groupEntries[0].book.title : group}</h3>
                {android ? <span className="jp-count">{counts.get(group)}</span> : i === 0 && controls}
              </header>
              <div className={tiles ? 'nt-gallery' : 'mk-rows'}>
                {groupEntries.map((entry) =>
                  tiles ? (
                    <NoteTile
                      key={entry.key}
                      entry={entry}
                      checked={selection?.has(entry.key)}
                      open={() =>
                        selection
                          ? toggle(entry)
                          : entry.book.id === notebook.id
                            ? editNote?.(entry.book, entry.mark)
                            : open(entry.book, entry.mark.at, entry.mark)
                      }
                      menu={() => showOptions(entry)}
                    />
                  ) : (
                    <SwipeNote
                      key={entry.key}
                      enabled={journal && !selection && !trash && !!editNote}
                      pinned={!!entry.mark.pinned}
                      choose={(view) => showOptions({ ...entry, view })}
                      pin={() => {
                        organizeNotes([entry], { kind: 'pin', pinned: !entry.mark.pinned }, update).catch(
                          (e) => report(errorMessage(e)),
                        )
                      }}
                    >
                      <Item
                        key={entry.key}
                        entry={entry}
                        pending={pending}
                        library={library}
                        deleted={trash ? dates.get(entry.key) : undefined}
                        term={term}
                        time={
                          byPlace || date(entry.mark) < yesterday
                            ? shortDate.format(date(entry.mark))
                            : timeOnly.format(date(entry.mark))
                        }
                        compact={compact || (!trash && byPlace)}
                        menu={journal && editNote && !trash ? () => showOptions(entry) : undefined}
                        editNote={android ? editNote : undefined}
                        brief={brief || !!(journal && selection)}
                        tasksOnly={journal && scope === 'task'}
                        open={open}
                        update={update}
                        selected={selection?.has(entry.key)}
                        toggle={() => toggle(entry)}
                      />
                    </SwipeNote>
                  ),
                )}
              </div>
            </section>
          ))}
          {hasMore && (
            <button ref={nextPage} className="nt-next" onClick={() => setVisible(visible + 28)}>
              {uiText('显示更多 · 还剩')} {entries.length - visible} {uiText('条')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
