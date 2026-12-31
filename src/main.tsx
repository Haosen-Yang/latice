import { android } from './android'
import { useHomeAction } from './home-actions'
import { prepareChapter } from './prepare-chapter'
import { recentDocument } from './reading-cache'
import {
  GuideBooks,
  FeatureGuide,
  GuideList,
  searchFeatures,
  type Route,
  type FindState,
} from './FeatureGuide'
import { lazy, Suspense } from 'react'
import { nativeApple, applePost, connectApple } from './apple'
import { useDisplayMode, useKeyboardArea, useMedia } from './screen'
import { appleKeyboard, command, composing, editing } from './keyboard'
import { BookInfo, Organize, SearchLibrary, readingState, states } from './BookTools'
import { bookLookup } from './book-filters'
import { ReadingStats, Devices, Assistant, WebDavSheet } from './Deferred'
import { useReadingTime } from './reading-time'
import {
  PanelLeft,
  ChartNoAxesColumn,
  ListFilter,
  CircleCheck,
  BookCheck,
  Clock3,
  SquarePen,
} from 'lucide-react'
import { Glyph } from './Glyph'
import { ctrl, harmony, nativeReader, penShortcut, showShortcuts } from './harmony/platform'
import { Keyboard } from 'lucide-react'
import './harmony/tablet.css'
import { shortcut } from './keyboard'
import { QuickNote, Marks, MobileInk, loadQuickNote } from './Deferred'
import type { Target } from './Find'
import { markTarget } from './page-anchors'
import { scheduleKey } from './notes/review'
import { contentForSearch } from './notes/link-index'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { initializeLanguage, useLocale, uiText } from './i18n'
import {
  BookOpen,
  Files,
  FileText,
  Presentation,
  Images,
  LibraryBig,
  History,
  Check,
  ChevronDown,
  Cloud,
  Ellipsis,
  Smartphone,
  Folder,
  Heart,
  Moon,
  Search,
  Settings2,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  appendMark,
  patchBooks,
  type BookFields,
  shelfChanges,
  notebook,
  extensions,
  importBook,
  listBooks,
  loadContent,
  removeBook,
  recoverBook,
  saveBook,
  readJson,
  errorMessage,
  percent,
  type Content,
  type Book,
  type Mark,
  type Position,
} from './library'
import { readColors, defaults, Drawer, Pairing, Settings, syncLabels, type Panel, type Prefs } from './Panels'
import { joined, useSync, syncNow } from './sync'
import './picture-viewer.css'
import './page-turn.css'
import './study.css'
import './footnotes.css'
import './voice.css'
import './reader-resume.css'
import './reader.css'
import './reader-chrome.css'
import './page-marks.css'
import './epub-reading.css'
const loadReader = () => import('./Reader')
import './style.css'
import { ChevronRight, FolderPlus } from 'lucide-react'
import { Appearance, initialDesign, Wallpaper, type Design } from './Design'
import './shelf.css'
import './controls.css'
import './surface.css'
import './books-home.css'
import { useShelfNavigation } from './shelf-navigation'
import { reordered, useShelfGestures } from './shelf-gestures'
import './navigation.css'
import './finish.css'
import { Cover, covers } from './BookCover'
import './interior.css'
import './reading-polish.css'
import './mobile-reading.css'
import './notes/polish.css'
import './ai/polish.css'
import './notes/workspace.css'
import { afterIntroIdle, installLaunch } from './launch'
import { prepareReadingFonts } from './Typefaces'
import { openVolume, beginBook, endBookMotion, type BookArrival } from './motion'
import './phone-ui.css'
import './phone-library.css'
import './phone-reading-finish.css'
import './phone-journal-finish.css'
import './phone-ai-finish.css'
import './phone-discover.css'
import './phone-navigation.css'
import './phone-detail.css'
import './ai/reading-companion.css'
import './phone-finishing.css'
import { LibraryProgress, ImportResults, type LibraryTask, type ImportReport } from './ImportProgress'
import { IncomingBooks } from './IncomingBooks'
import { noteTitle } from './notes/organize'
import bundledExcerpts from './shelf-excerpts.json'
import { sectionLabel } from './reading-labels'
const Personal = lazy(() => import('./Personal'))

const navigation = [
  ['我的书架', 'home'],
  ['最近阅读', 'recent'],
  ['我的收藏', 'heart'],
  ['书签笔记', 'notes'],
  ['书库', 'shelf'],
  ['我的', 'person'],
] as const
const sortNames = ['最近添加', '最近阅读', '书名排序', '阅读进度']
const shortNames = ['首页', '最近阅读', '收藏', '笔记', '书库', '我的']
const empty = [
  '还没有书籍，导入一本开始阅读吧。',
  '打开一本书后，会在这里留下阅读记录。',
  '点书名旁的「…」，再选「加入收藏」。',
  '阅读时选中文字或点书签，可以保存摘录和想法。',
]
const jackets = ['#226457', '#283750', '#993128', '#254c79', '#a14d2b', '#4e483f']
const tints = ['#8fcbc2', '#b0b9d1', '#eca98e', '#86badb', '#efc69e', '#c6baaa']
const byline = (b: Book) => b.author || b.format + uiText(' 文档')
function binding(b: Book) {
  const n = b.example ?? b.id.charCodeAt(3) % covers.length
  return {
    '--jacket': b.example === undefined ? covers[n] : jackets[n],
    '--tint': tints[n],
  } as React.CSSProperties
}

function ResumeBook({
  book,
  variant,
  position,
  open,
  manage,
}: {
  book: Book
  variant: string
  position?: Position
  open: (node: HTMLElement) => void
  manage: () => void
}) {
  const spot = readJson<{ id: string; chapter: number; title: string; automatic?: boolean } | null>('moyu-last-section', null)
  const at = position?.chapter ?? 0
  const saved = spot?.id === book.id && spot.chapter === at ? spot : undefined
  const chapter = sectionLabel(saved?.title, saved?.automatic, at, ['PDF', 'PPT', 'PPTX', 'ODP', 'CBZ', 'ZIP'].includes(book.format))
  return (
    <div className="current-volume" style={binding(book)}>
      <button
        title={book.title}
        className="book-body reading-desk continue-reading"
        onClick={(e) => open(e.currentTarget)}
        aria-label={uiText('继续阅读《') + book.title + '》'}
      >
        <Cover variant={variant} book={book} />
        {book.favorite && <Heart className="heart" size={14} fill="currentColor" />}
        <span className="resume-info">
          <strong className="cut">{book.title}</strong>
          <span className="cut">{byline(book)}</span>
          <span className="cut">
            {chapter} · {percent(position?.percent || 0)}
          </span>
        </span>
      </button>
      <button
        className="volume-more"
        title={uiText('管理') + book.title}
        aria-label={uiText('在读选项 · ') + book.title}
        onClick={manage}
      >
        <Glyph name="more" size={18} />
      </button>
    </div>
  )
}

// Short excerpts from the bundled public-domain editions.
const excerpts: Record<number, string[]> = bundledExcerpts
function Showcase({
  items,
  manage,
  variant,
  open,
  go,
}: {
  items: Book[]
  manage: (book: Book) => void
  variant: string
  open: (b: Book, node: HTMLElement) => void
  go: () => void
}) {
  const rail = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState([false, false])
  useLayoutEffect(() => {
    const el = rail.current!
    const sync = () => {
      const start = el.scrollLeft > 2,
        end = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
      setEdges((last) => (last[0] === start && last[1] === end ? last : [start, end]))
    }
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    el.addEventListener('scroll', sync)
    // ResizeObserver reports the initial layout without forcing an early reflow.
    if (!android) sync()
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', sync)
    }
  }, [items.length])
  const step = (dir: number) => {
    const el = rail.current!
    const first = el.firstElementChild as HTMLElement
    const gap = parseFloat(getComputedStyle(el).columnGap)
    el.scrollBy({
      left: dir * (first.offsetWidth + gap),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }
  return (
    <section className="showcase" aria-label={uiText('书库精选')}>
      <div className="feature-title">
        <h2>
          <button onClick={go}>
            {uiText('书库精选')}
            <ChevronRight />
          </button>
        </h2>
        <div className="rail-buttons">
          {edges.map((on, i) => (
            <button
              key={i}
              hidden={!edges.some(Boolean)}
              disabled={!on}
              onClick={() => step(i ? 1 : -1)}
              aria-label={i ? uiText('下一本精选') : uiText('上一本精选')}
            >
              <ChevronRight />
            </button>
          ))}
        </div>
      </div>
      <div
        className="highlights-rail"
        data-lead={variant === 'edition' && !!excerpts[items[0]?.example ?? -1]}
        ref={rail}
      >
        {items.map((b) => {
          const quote = variant === 'edition' ? excerpts[b.example ?? -1] : undefined
          return (
            <div key={b.id} className="book-pick" data-art={!!quote}>
              <button
                title={b.title}
                className="book-feature book-body"
                data-excerpt={quote ? b.example : undefined}
                data-paper-card={b.example === 4 || b.example === 1}
                style={binding(b)}
                onClick={(e) => open(b, e.currentTarget)}
                aria-label={uiText('阅读《') + b.title + '》'}
              >
                <span className="feature-art" aria-hidden="true">
                  <Cover variant={variant} book={b} />
                </span>
                <span className="feature-stage">
                  <Cover variant={variant} book={b} />
                </span>
                {quote && (
                  <span className="title-excerpt">
                    {quote[0]}
                    <br />
                    {quote[1]}
                  </span>
                )}
                {b.favorite && <Heart className="heart" size={18} fill="currentColor" />}
                <span className="feature-name">
                  <strong className="cut">{b.title}</strong>
                  <span className="cut">{byline(b)}</span>
                </span>
              </button>
              <button className="pick-more" title={uiText('管理') + b.title} onClick={() => manage(b)}>
                <Glyph name="more" size={19} />
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function App() {
  useLocale()
  const [books, setBooks] = useState<Book[]>([])
  const [journal, bind] = useState(notebook)
  const noteLibrary = useMemo(() => [journal, ...books], [journal, books])
  const [noteFolder, setNoteFolder] = useState<string>()
  const [editingNote, editNote] = useState<{ book: Book; mark: Mark }>()
  const openEditor = android ? (book: Book, mark: Mark) => editNote({ book, mark }) : undefined
  const [loaded, ready] = useState(false)
  useLayoutEffect(() => {
    if (!android || !loaded) return
    // Reveal only after the dock, covers and first screen have reached a frame.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => document.dispatchEvent(new Event('latice-shelf-ready')))
    })
    return () => cancelAnimationFrame(frame)
  }, [loaded])
  const [session, read] = useState<{
    ReaderView: typeof import('./Reader').Reader
    id: string
    content: Content
    initial?: Position
    target?: Target
    intent?: 'read' | 'mark' | 'write' | 'lookup' | 'extend'
    textRevision?: number
  }>()
  const arriving = useRef<BookArrival | undefined>(undefined)
  const loadingBook = useRef<AbortController | undefined>(undefined)
  const importing = useRef<AbortController | undefined>(undefined)
  const [busy, wait] = useState<LibraryTask>()
  const [report, showReport] = useState<ImportReport>()
  // Only warm the editor on an idle shelf. A tap can beat the import of
  // Reader, so also cancel the continuation before the book is mounted.
  const idleShelf = android && loaded && !session && !busy && !report
  useEffect(() => {
    if (!idleShelf || !window.requestIdleCallback) return
    let disposed = false
    let next = 0
    const available = () => !disposed && !document.hidden && !loadingBook.current && !importing.current
    const cancel = afterIntroIdle(() => {
      if (!available()) return
      void loadReader().then(() => {
        if (document.documentElement.dataset.limited || !available()) return
        next = requestIdleCallback(() => {
          if (available()) void loadQuickNote().catch(() => {})
        })
      }).catch(() => {})
    })
    return () => {
      disposed = true
      cancel()
      if (next) cancelIdleCallback(next)
    }
  }, [idleShelf])
  function cancelTask() {
    const batch = importing.current
    if (batch) {
      if (!batch.signal.aborted) {
        batch.abort()
        wait((task) => task?.kind === 'import' ? { ...task, stopping: true } : task)
      }
    } else if (loadingBook.current) {
      loadingBook.current.abort()
      loadingBook.current = undefined
      endBookMotion()
      wait(undefined)
    }
  }
  useLayoutEffect(() => {
    if (session && android) arriving.current?.mounted(!!session.content.pdf)
    arriving.current = undefined
  }, [session])
  useEffect(() => {
    if (!android) return
    const cancel = (e: Event) => {
      if (!loadingBook.current && !importing.current) return
      e.preventDefault()
      cancelTask()
    }
    document.addEventListener('latice-cancel-open', cancel)
    return () => document.removeEventListener('latice-cancel-open', cancel)
  }, [])
  const [selectedId, choose] = useState<string>()
  const selected = books.find((b) => b.id === selectedId)
  const [deleting, confirmDelete] = useState(false)
  const quick = new URLSearchParams(location.search).get('quick')
  const [tab, setTab] = useState(quick === 'marks' ? 3 : 0)
  const recentOrigin = useRef(0)
  const [group, filterGroup] = useState('')
  const [groups, editGroups] = useState(() => readJson('moyu-groups', ['公版经典']))
  const [name, rename] = useState('')
  const [searching, setSearching] = useState(false)
  const [search, query] = useState('')
  const [guide, setGuide] = useState<FindState>()
  const [section, setSection] = useState<string>()

  const [parent, setParent] = useState<'devices' | 'appearance' | 'import'>()
  const [noteLanding, setLanding] = useState<'task' | 'trash' | 'all'>('all')
  const [scope, setScope] = useState<'书籍' | '笔记' | '功能'>('书籍')
  const [category, setCategory] = useState('常用')
  const personalView = android && tab === 5 && !searching
  const librarySearch = android && searching
  const notesView = librarySearch ? scope === '笔记' : tab === 3
  const featureView = librarySearch && scope === '功能'
  function beginSearch() {
    window.scrollTo(0, 0)
    if (android && tab !== 3 && tab !== 4) navigate(4)
    setScope(tab === 3 ? '笔记' : '书籍')
    setCategory('常用')
    setSearching(true)
    requestAnimationFrame(() => searchBar.current?.focus())
  }
  function endSearch() {
    searchBar.current?.blur()
    setSearching(false)
    query('')
  }
  const [format, filter] = useState('')
  const [stateFilter, filterState] = useState(0)
  const [sort, order] = useState(() => (android && localStorage.getItem('latice-sort') === 'custom' ? 4 : 0))
  const [sequence, reorder] = useState<string[]>(() => (android ? readJson('latice-sequence', []) : []))
  const [undoRemoval, rememberRemoved] = useState<number>()
  const removedText = '已移入「我的」中的图书回收站'
  const [list, view] = useState(() => readJson('moyu-list', false))
  const [design, setDesign] = useState(() => {
    const saved = readJson<Partial<Design>>('moyu-design', {})
    return { ...initialDesign, ...saved }
  })
  const variant = design.covers === 'auto' ? (design.style === 'ink' ? 'classic' : 'edition') : design.covers
  const density = design.density === 'loose' ? 1 : design.density === 'dense' ? -1 : 0
  const theme = (next: Design) => {
    setDesign(next)
    localStorage.setItem('moyu-design', JSON.stringify(next))
  }
  useLayoutEffect(() => {
    if (appleKeyboard && !harmony) document.documentElement.dataset.system = 'apple'
    document.documentElement.dataset.design = design.style
    document.documentElement.dataset.uiFont = design.uiFont
  }, [design])
  const { dark, night, automatic } = useDisplayMode(design.style)
  useEffect(() => {
    if (!android) return
    const host = window.LaticeReading as
      { rememberAppearance?: (dark: boolean, automatic: boolean) => void } | undefined
    host?.rememberAppearance?.(dark, automatic)
  }, [dark, automatic])
  useKeyboardArea()
  const widePointer = useMedia('(min-width: 1060px) and (hover: hover) and (pointer: fine)')
  const [collapsed, collapse] = useState(() => readJson('moyu-collapse', false))
  const desktop = widePointer && !harmony && !android
  const sidebar = desktop && !collapsed
  const [panel, pop] = useState<Panel>(
    quick === 'stats'
      ? 'stats'
      : quick === 'ink'
        ? 'note'
        : quick === 'note' || quick === 'ai'
          ? quick
          : null,
  )
  const readingIntent =
    section === 'read' ||
    section === 'mark' ||
    section === 'write' ||
    section === 'lookup' ||
    section === 'extend'
      ? section
      : undefined
  const choosingBook = panel === 'menu' && (!!readingIntent || section === 'info')
  const [settingsTab, setSettingsTab] = useState<string>()
  const [inkFirst, writeWithPen] = useState(quick === 'ink')
  useEffect(() => {
    // Load the canvas alongside the editor and its local draft, not after both.
    if (android && inkFirst && panel === 'note') void MobileInk.warm().catch(() => {})
  }, [inkFirst, panel])
  const [drag, drop] = useState(false)
  const [notice, toast] = useState(joined ? '已接入同步空间，打开相同文件即可续读。' : '')
  const [interrupted, clearInterrupted] = useState<string>()
  useEffect(() => {
    if (!android) return
    const id = window.LaticeReading?.takeInterruptedBook?.()
    if (id) clearInterrupted(id)
  }, [])
  useEffect(() => {
    if (!android) return
    window.LaticeReading?.openedBook?.(session?.id ?? '')
    if (session) clearInterrupted(undefined)
  }, [session?.id])
  const resumeBook = interrupted ? books.find((b) => b.id === interrupted) : undefined
  const [bookPrefs, setBookPrefs] = useState<Record<string, Prefs>>(() =>
    Object.fromEntries(
      Object.entries(readJson<Record<string, Prefs>>('moyu-book-prefs', {})).map(([id, p]) => [
        id,
        { ...defaults, ...p },
      ]),
    ),
  )
  const [prefs, setPrefs] = useState(() => ({ ...defaults, ...readJson<Partial<Prefs>>('moyu-pref', {}) }))
  const { entries, status } = useSync()
  const [invitation, invite] = useState<string>()
  useEffect(() => {
    if (!android) return
    const consume = () => {
      const host = window.LaticeReading as { takePairingLink?: () => string } | undefined
      const link = host?.takePairingLink?.()
      if (link) invite(link)
    }
    consume()
    window.addEventListener('latice-pair', consume)
    return () => window.removeEventListener('latice-pair', consume)
  }, [])
  const files = useRef<HTMLInputElement>(null)
  const searchBar = useRef<HTMLInputElement>(null)
  const current = books.find((b) => b.id === session?.id)
  useReadingTime(current?.id)
  const close = () => {
    setGuide(undefined)
    setParent(undefined)
    setSection(undefined)
    pop(null)
    writeWithPen(false)
    confirmDelete(false)
  }
  function changeBook(pref?: Prefs) {
    if (!current) return
    const next = { ...bookPrefs }
    if (pref) next[current.id] = pref
    else delete next[current.id]
    setBookPrefs(next)
    localStorage.setItem('moyu-book-prefs', JSON.stringify(next))
    if (android) window.dispatchEvent(new Event('latice-library-saved'))
  }
  const change = (pref: Prefs) => {
    setPrefs(pref)
    localStorage.setItem('moyu-pref', JSON.stringify(pref))
    if (android) window.dispatchEvent(new Event('latice-library-saved'))
  }
  useEffect(() => {
    function refreshShelf() {
      void listBooks()
        .then((data) => {
          setBooks(data.filter((b) => b.id !== notebook.id))
          bind(data.find((b) => b.id === notebook.id) || notebook)
          ready(true)
        })
        .catch(() => toast(uiText('无法打开本地书库，请允许浏览器使用网站存储。')))
    }
    const refreshCloud = (e: Event) => {
      const { library, prefs } = (e as CustomEvent<{ library: boolean; prefs: boolean }>).detail
      if (library) refreshShelf()
      if (prefs) {
        setPrefs({ ...defaults, ...readJson<Partial<Prefs>>('moyu-pref', {}) })
        setBookPrefs(readJson<Record<string, Prefs>>('moyu-book-prefs', {}))
      }
    }
    refreshShelf()
    if (android) window.addEventListener('latice-cloud-applied', refreshCloud)
    shelfChanges?.addEventListener('message', refreshShelf)
    if (!android) window.addEventListener('focus', refreshShelf)
    return () => {
      window.removeEventListener('latice-cloud-applied', refreshCloud)
      shelfChanges?.removeEventListener('message', refreshShelf)
      window.removeEventListener('focus', refreshShelf)
    }
  }, [])
  useEffect(() => {
    const report = (event: Event) => toast((event as CustomEvent<string>).detail)
    window.addEventListener('moyu-alert', report)
    return () => window.removeEventListener('moyu-alert', report)
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(
      () => toast(''),
      notice === removedText ? 6200 : notice.length > 18 ? 4600 : 1900,
    )
    return () => clearTimeout(timer)
  }, [notice])
  useLayoutEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (composing(e) || e.defaultPrevented || editingNote || busy || report) return
      if (document.querySelector('dialog[open]:is([data-kind="open-incoming"],[data-kind="incoming-text"])')) return
      if (android && !panel && !session && !editing(e.target)) {
        if (['1', '2', '3', '4'].some((n) => command(e, n))) {
          e.preventDefault()
          navigate([0, 4, 3, 5][Number(e.key) - 1])
          return
        }
        if (command(e, ',')) {
          e.preventDefault()
          navigate(5)
          return
        }
      }
      if (!panel && !session && ctrl(e, 'o')) {
        e.preventDefault()
        files.current?.click()
        return
      }
      if (!panel && !session && ctrl(e, 'i')) {
        e.preventDefault()
        pop('ai')
        return
      }
      if (!panel && !session && ctrl(e, 'b')) {
        e.preventDefault()
        navigate(3)
        return
      }
      if (!panel && !session && (shortcut(e) || penShortcut(e) || ctrl(e, 'n'))) {
        writeWithPen(penShortcut(e))
        e.preventDefault()
        pop('note')
        return
      }
      if (e.key === 'Escape' && !session && !panel) {
        if (android && !searching && tab !== 0) navigate(group ? 4 : tab === 1 ? recentOrigin.current : 0)
        else endSearch()
      }
      if (!session && !panel && command(e, 'k') && !editing(e.target)) {
        e.preventDefault()
        beginSearch()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [session, panel, editingNote, tab, group, searching, busy, report])
  useEffect(() => {
    document.title = current ? current.title + ' · latice' : 'latice'
    return () => session?.content.pdf?.destroy()
  }, [session])
  const update = (b: Book) => {
    if (b.id === notebook.id) bind(b)
    else setBooks((items) => items.map((item) => (item.id === b.id ? b : item)))
  }
  function updateMetadata(id: string, fields: BookFields & { opened?: number }) {
    void saveBook(id, (current) => ({ ...current, ...fields }))
      .then(update)
      .catch((e) => toast(uiText('本机存储失败，') + errorMessage(e)))
  }
  async function editLibrary(ids: string[], fields: BookFields) {
    const changed = await patchBooks(ids, fields)
    const latest = new Map(changed.map((b) => [b.id, b]))
    setBooks((items) => items.map((b) => latest.get(b.id) || b))
    close()
    toast(changed.length ? uiText('已更新 ') + changed.length + uiText(' 本书') : uiText('未找到所选图书'))
  }
  async function addNote(b: Book, mark: Mark) {
    update(await appendMark(b, mark))
  }
  async function saveSharedText(note: string) {
    const book = await appendMark(journal, {
      id: Date.now(),
      label: noteTitle(note, false),
      at: { chapter: 0, ratio: 0, percent: 0 },
      quote: '',
      hasTitle: false,
      note,
    })
    update(book)
    navigate(3)
    editNote({ book, mark: book.marks![0] })
    toast(uiText('笔记已保存'))
  }
  async function reviseNote(book: Book, mark: Mark, base = editingNote!.mark) {
    const edited = await saveBook(
      book.id,
      (current) => {
        const marks = current.marks || []
        const original = marks.find((m) => m.id === base.id)
        if (!original) throw Error('这条笔记已移除，未覆盖原记录。')
        if (JSON.stringify(original) !== JSON.stringify(base))
          throw Error('笔记已在别处更新，请拷贝修改后重新打开。')
        const next = { ...mark, id: base.id, modifiedAt: Date.now() }
        return { ...current, marks: marks.map((m) => (m.id === base.id ? next : m)) }
      },
      base,
    )
    update(edited)
    if (mark.note !== base.note || mark.ink !== base.ink || mark.photos !== base.photos)
      localStorage.removeItem(scheduleKey(book.id + '/' + base.id))
  }
  function navigate(index: number, folder = '') {
    close()
    window.scrollTo(0, 0)
    setLanding('all')
    if (android && tab !== index && !folder && [0, 3, 4, 5].includes(index))
      (window.LaticeReading as { tick?: () => void } | undefined)?.tick?.()
    if (android && index === 1) recentOrigin.current = tab === 5 ? 5 : 0
    setTab(folder ? 4 : index)
    filterGroup(folder)
    filterState(0)
    query('')
    filter('')
    setSearching(false)
  }
  function panelOpen(item: Panel) {
    setSettingsTab(undefined)
    setSection(undefined)
    if (!android) setSearching(false)
    pop(item)
  }
  async function open(
    b: Book,
    initial?: Position,
    mark?: Pick<Mark, 'at' | 'offset' | 'quote'>,
    cover?: HTMLElement | null,
    parsed?: Content,
  ) {
    if (busy || loadingBook.current || importing.current) return
    const operation = new AbortController()
    loadingBook.current = operation
    const appearance = bookPrefs[b.id] ?? prefs
    const arrival = android ? beginBook(cover, readColors(appearance)[1], appearance.turnSpeed) : undefined
    wait({ kind: 'open', name: b.title })
    close()
    try {
      const position = initial ?? entries[b.id]?.progress
      const at = position?.chapter ?? 0
      const [{ Reader: ReaderView }, content] = await Promise.all([
        loadReader(),
        parsed ?? loadContent(b, at),
        prepareReadingFonts(appearance, b.format),
      ])
      if (arrival && !operation.signal.aborted) {
        const first = content.doc?.chapters[at]
        // Yield to the cover between batches. Mounting the article halfway
        // through the first batch forces all remaining glyphs into one layout.
        if (first?.html && content.doc?.layout === 'flow') {
          const startAtTop = !mark && !position?.ratio && !position?.textOffset && !first.writing
          await prepareChapter(first.html, appearance, operation.signal, { startAtTop })
        }
        await arrival.covered
      }
      if (operation.signal.aborted) {
        content.pdf?.destroy()
        return
      }
      arriving.current = arrival
      if (!android && cover?.isConnected) openVolume(cover, readColors(appearance)[1])
      updateMetadata(b.id, { opened: Date.now(), want: false })
      read({
        ReaderView,
        id: b.id,
        content,
        initial,
        intent: choosingBook ? readingIntent : undefined,
        target:
          mark &&
          markTarget(
            mark,
            b.id === 'classic-25288' && b.marks?.some((m) => m === mark)
              ? content.doc?.oldOffsets
              : undefined,
          ),
      })
    } catch (e) {
      arrival?.stop()
      if (!operation.signal.aborted) toast(uiText('打开失败 · ') + errorMessage(e))
    } finally {
      if (loadingBook.current === operation) {
        loadingBook.current = undefined
        wait(undefined)
      }
    }
  }
  async function upload(input: FileList | File[] | null) {
    if (!input?.length || busy || importing.current || loadingBook.current) return
    const batch = new AbortController()
    importing.current = batch
    showReport(undefined)
    const added: Book[] = []
    const failed: ImportReport['failed'] = []
    const items = Array.from(input)
    let existing = 0
    let completed = 0
    close()
    for (const [i, file] of items.entries()) {
      if (batch.signal.aborted) break
      wait({ kind: 'import', name: file.name, index: i + 1, total: items.length })
      try {
        const { book, duplicate, parsed } = await importBook(file, items.length === 1, batch.signal)
        if (duplicate) existing++
        else added.push(book)
        if (batch.signal.aborted) parsed?.pdf?.destroy()
        else if (items.length === 1) {
          if (!duplicate) setBooks((old) => [book, ...old])
          navigate(0)
          importing.current = undefined
          wait(undefined)
          await open(book, undefined, undefined, undefined, parsed)
          return
        }
      } catch (error) {
        if (batch.signal.aborted) break
        const extension = file.name.split('.').at(-1)!.toLowerCase()
        const unavailable = error instanceof DOMException && ['NotReadableError', 'NotFoundError', 'SecurityError'].includes(error.name)
        const reason = error instanceof DOMException && error.name === 'QuotaExceededError'
          ? '存储空间不足，请清理空间后重试。'
          : unavailable
            ? '无法读取文件，请重新选择。'
            : errorMessage(error)
        const retryable = extensions.includes(extension) && !unavailable
        failed.push({ file, reason, retryable })
      }
      completed++
    }
    importing.current = undefined
    wait(undefined)
    if (added.length) {
      const ids = new Set(added.map((b) => b.id))
      setBooks((old) => [...added, ...old.filter((b) => !ids.has(b.id))])
    }
    if (!batch.signal.aborted && added.length) navigate(0)
    if (failed.length || (completed < items.length && items.length > 1)) {
      showReport({ added: added.length, existing, failed, pending: items.slice(completed) })
    } else if (completed > 0) {
      toast(added.length
        ? uiText('已导入 {n} 本').replace('{n}', String(added.length)) + (existing ? ' · ' + uiText('书库已有') + ' ' + existing : '')
        : uiText('这些文件已在书库，无需重复导入。'))
    }
  }
  async function erase(book: Book) {
    try {
      const key = await removeBook(book)
      if (android) rememberRemoved(key)
    } catch (e) {
      toast(uiText('移除失败，') + errorMessage(e))
      return
    }
    if (!android) localStorage.removeItem('latice-pad-' + book.id)
    sessionStorage.removeItem('latice-ref-' + book.id)
    setBooks((items) => items.filter((b) => b.id !== book.id))
    if (!books.some((b) => b.id !== book.id && b.format === format)) filter('')
    close()
    toast(android ? removedText : uiText('已从本机书架移除《') + book.title + '》')
  }
  async function restoreLast() {
    if (undoRemoval === undefined) return
    rememberRemoved(undefined)
    try {
      const b = await recoverBook(undoRemoval)
      setBooks((old) => [b, ...old.filter((item) => item.id !== b.id)])
      toast(uiText('已恢复《') + b.title + '》')
    } catch (e) {
      toast(errorMessage(e))
    }
  }
  function saveGroups(next: string[]) {
    editGroups(next)
    localStorage.setItem('moyu-groups', JSON.stringify(next))
  }
  const info = (b: Book) => entries[b.id]?.progress
  const fromNativeShelf = useRef(false)
  useLayoutEffect(() => {
    if (!nativeApple || !loaded) return
    return connectApple(async (message) => {
      if (busy || session || panel) throw Error('请先返回书架。')
      if (message.kind === 'recover') {
        if (message.lines.length)
          await addNote(notebook, {
            id: Date.now(),
            label: '恢复的手写笔记',
            at: { chapter: 0, ratio: 0, percent: 0 },
            quote: message.reference,
            note: '',
            ink: message.lines,
          })
        return
      }
      fromNativeShelf.current = message.kind === 'open' || message.kind === 'import'
      navigate(message.kind === 'notes' ? 3 : 0)
      switch (message.kind) {
        case 'open': {
          const book = books.find((b) => b.id === message.id)
          if (book) await open(book)
          else toast(uiText('这本书已经移除。'))
          break
        }
        case 'import':
          await upload([message.file])
          break
        case 'note':
        case 'ink':
          writeWithPen(message.kind === 'ink')
          pop('note')
          break
        case 'devices':
        case 'ai':
        case 'settings':
          pop(message.kind)
          break
      }
    })
  })
  useEffect(() => {
    if (!nativeApple || !loaded || session) return
    applePost({
      kind: 'shelf',
      books: books.map((b) => ({
        id: b.id,
        title: b.title,
        author: b.author || '',
        format: b.format,
        added: b.added,
        opened: Math.max(b.opened || 0, entries[b.id]?.updatedAt || 0),
        progress: entries[b.id]?.progress.percent || 0,
        finished: !!b.finishedAt,
        favorite: !!b.favorite,
      })),
    })
  }, [loaded, books, entries, session])
  function nativeShelf() {
    close()
    fromNativeShelf.current = false
    applePost({ kind: 'home' })
  }
  const returnToSettings = android
    ? () => {
        if (parent) {
          panelOpen(parent)
          setParent(undefined)
        } else if (guide) panelOpen('menu')
        else close()
      }
    : undefined
  function goFeature({ target, section }: Route) {
    setParent(undefined)
    if (target === 'read' || target === 'books') {
      panelOpen('menu')
      setSection(target === 'books' ? 'info' : section || 'read')
      return
    }
    if (target === 'task' || target === 'trash' || target === 'notes') {
      navigate(3)
      setLanding(target === 'notes' ? 'all' : target)
      return
    }
    writeWithPen(target === 'ink')
    panelOpen(target === 'ink' ? 'note' : target)
    if (target === 'settings') setSettingsTab(section)
    setSection(section)
  }
  const lastRead = (b: Book) => Math.max(b.opened || 0, entries[b.id]?.updatedAt || 0)
  const sorted = useMemo(() => [...books].sort((a, b) => b.added - a.added), [books])
  const recent = session
    ? []
    : sorted
        .filter((b) => lastRead(b) && !b.finishedAt && !b.want)
        .sort((a, b) => lastRead(b) - lastRead(a))
        .slice(0, 3)
  const home = tab === 0 && !group && !searching && !search && !format && !stateFilter
  useHomeAction(loaded, (action) => {
    if (session && action === 'resume') return
    if (busy || editingNote || invitation || report || panel || document.querySelector('dialog[open]')) {
      if (panel !== 'note') return 'busy'
      return
    }
    if (session) {
      const request = new CustomEvent('latice-reader-note', { detail: action, cancelable: true })
      if (document.dispatchEvent(request)) return 'busy'
    } else if (action === 'resume') {
      if (!recent[0]) return 'empty'
      void open(recent[0])
    } else {
      writeWithPen(action === 'ink')
      pop('note')
    }
  })
  const title = searching && (android || tab !== 3) ? uiText('搜索') : group || uiText(shortNames[tab])
  const matches = (text: string) => text.toLowerCase().includes(search.trim().toLowerCase())
  const matchesBook = useMemo(() => bookLookup(search), [search])
  const visible =
    session || personalView || featureView
      ? []
      : (notesView ? [journal, ...sorted] : sorted).filter((b) => {
          if (librarySearch) return matchesBook(b)
          if (
            (group && b.group !== group) ||
            (tab !== 3 &&
              !!stateFilter &&
              (stateFilter === states.length ? !b.favorite : readingState(b, lastRead(b)) !== stateFilter)) ||
            (tab === 1 && !lastRead(b)) ||
            (tab === 2 && !b.favorite) ||
            (tab === 3 && !b.marks?.length)
          )
            return false
          return (
            (!format || format === b.format) &&
            (matchesBook(b) || (tab === 3 && b.marks?.some((m) => matches(contentForSearch(m)))))
          )
        })
  if (sort === 1 || (tab === 1 && sort === 0)) visible.sort((a, b) => lastRead(b) - lastRead(a))
  if (sort === 2) visible.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
  if (sort === 3) visible.sort((a, b) => (info(b)?.percent || 0) - (info(a)?.percent || 0))
  if (sort === 4 && tab === 4 && sequence.length) {
    const indexes = new Map(sequence.map((id, i) => [id, i]))
    visible.sort((a, b) => (indexes.get(a.id) ?? -1) - (indexes.get(b.id) ?? -1))
  }
  useShelfGestures(
    android && loaded && !session && !panel && !busy && !notesView && !personalView && !featureView,
    {
      move(from, to) {
        const ids = visible.map((b) => b.id)
        const all = sorted.map((b) => b.id)
        const present = new Set(all)
        const known = new Set(sequence)
        const initial = [...all.filter((id) => !known.has(id)), ...sequence.filter((id) => present.has(id))]
        // Keep filtered-out titles where they were, even inside a folder.
        const showing = new Set(ids)
        let i = 0
        const aligned = initial.map((id) => (showing.has(id) ? ids[i++] : id))
        const next = reordered(ids, aligned, from, to)
        reorder(next)
        order(4)
        try {
          localStorage.setItem('latice-sequence', JSON.stringify(next))
          localStorage.setItem('latice-sort', 'custom')
        } catch {
          toast(uiText('存储不足，排序仅本次有效'))
        }
      },
      density(step) {
        const next = Math.max(-1, Math.min(1, density + step))
        theme({ ...design, density: next > 0 ? 'loose' : next < 0 ? 'dense' : 'normal' })
      },
    },
  )
  const total = <span className="total">{visible.length} {uiText('本')}</span>
  const featured = home && design.hero && recent.length > 0
  // A single entry point per book on Home. The Library always keeps the full set.
  const remaining =
    !home || session
      ? []
      : (featured ? sorted.filter((b) => !recent.includes(b)) : [...sorted]).sort(
          (a, b) => Number(!!b.want) - Number(!!a.want) || Number(!!a.finishedAt) - Number(!!b.finishedAt),
        )
  const picks =
    home && design.showcase && remaining.length >= 3 && !remaining[2].finishedAt ? remaining.slice(0, 3) : []
  const shelf = home ? remaining.slice(picks.length, picks.length + 12) : visible
  // Prepare the first visible recommendation or current read when the shelf
  // is idle. Never pull a local file from storage or parse a PDF speculatively.
  const candidate =
    android && home && !session && !panel && !busy
      ? featured
        ? recent[0]
        : (picks[0] ?? shelf[0])
      : undefined
  const atChapter = candidate ? (entries[candidate.id]?.progress.chapter ?? 0) : 0
  const candidatePrefs = (candidate && bookPrefs[candidate.id]) || prefs
  useEffect(() => {
    if (!candidate || typeof requestIdleCallback !== 'function' || document.documentElement.dataset.limited)
      return
    const book = candidate
    const controller = new AbortController()
    const { signal } = controller
    async function prepare() {
      if (document.hidden || signal.aborted || loadingBook.current) return
      await prepareReadingFonts(candidatePrefs, book.format)
      if (signal.aborted || document.hidden || loadingBook.current) return
      let doc = recentDocument(book.id)
      if (
        !doc &&
        book.example !== undefined &&
        document.documentElement.hasAttribute('data-prepared-books')
      ) {
        doc = (await loadContent(book, atChapter)).doc
      }
      if (signal.aborted || document.hidden || loadingBook.current || doc?.layout !== 'flow') return
      const first = doc.chapters[atChapter]
      if (first) await prepareChapter(first.html, candidatePrefs, signal, { idle: true })
    }
    const cancel = afterIntroIdle(() => {
      // A failed preview must not prevent opening the book with normal error reporting.
      void prepare().catch(() => {})
    })
    return () => {
      cancel()
      controller.abort()
    }
  }, [candidate, atChapter, candidatePrefs])
  // Keep the initial shelf small. Extend ahead of scrolling, retaining already
  // visited rows when returning from a book. A changed query starts a new batch.
  const batchKey = JSON.stringify([tab, group, format, search, sort, stateFilter, list])
  const [windowed, extend] = useState({ key: '', count: 48 })
  const visibleCount = !android ? shelf.length : windowed.key === batchKey ? windowed.count : 48
  const moreBooks = useRef<HTMLButtonElement>(null)
  const more = () => extend({ key: batchKey, count: visibleCount + 48 })
  useEffect(() => {
    const trigger = moreBooks.current
    if (!android || !trigger || !window.IntersectionObserver) return
    const observer = new IntersectionObserver(
      (hits) => {
        if (hits[0]?.isIntersecting) {
          observer.disconnect()
          more()
        }
      },
      { rootMargin: '850px 0px' },
    )
    observer.observe(trigger)
    return () => observer.disconnect()
  }, [batchKey, visibleCount, shelf.length, session])
  const shelfHeader = useShelfNavigation(!session && (!android || loaded), sidebar, tab, searching)
  if (android && !loaded && !notice && !quick && !invitation) return null
  const browse = (book: Book, node: HTMLElement) => {
    if (busy) return
    const cover = node.querySelector<HTMLElement>('.feature-stage .cover, .front .cover, :scope > .cover')
    void open(book, undefined, undefined, cover)
  }
  const manage = (book: Book) => {
    choose(book.id)
    pop('manage')
  }
  const opt = (
    value: string | number,
    action: (s: string) => void,
    icon: ReactNode,
    options: string[],
    label: string,
    first?: string,
  ) => (
    <label
      className="opt"
      title={uiText(label === '阅读状态' ? states[stateFilter] : label)}
      data-active={label === '阅读状态' && !!stateFilter}
    >
      {icon}
      <span>{typeof value === 'number' ? uiText(options[value]) : value || (first && uiText(first))}</span>
      <ChevronDown size={14} />
      <select aria-label={uiText(label)} value={value} onChange={(e) => action(e.target.value)}>
        {first && <option value="">{uiText(first)}</option>}
        {options.map((s, i) => (
          <option key={s} value={typeof value === 'number' ? i : s}>
            {typeof value === 'number' ? uiText(s) : s}
          </option>
        ))}
      </select>
    </label>
  )
  const currentTab = android && tab === 1 ? recentOrigin.current : tab
  const links = (android ? [0, 4, 3, 5] : sidebar ? [0, 4, 1, 2, 3] : [0, 4, 2, 3]).map((i) => {
    const [label, glyph] = navigation[i]
    const selectedTab =
      (android || !searching) &&
      (currentTab === i || (!android && !sidebar && tab === 1 && i === 0)) &&
      !(sidebar && group)
    return (
      <button
        key={label}
        aria-label={uiText(label)}
        aria-current={selectedTab ? 'page' : undefined}
        onClick={() => navigate(i)}
      >
        <Glyph name={glyph} solid={selectedTab} />
        <span className="wide-tab">{uiText(i === 0 ? '首页' : label)}</span>
        <span className="small-tab">{uiText(shortNames[i])}</span>
      </button>
    )
  })
  const addGroup = (
    <button
      className="icon create-group"
      title={uiText('新建分组')}
      onClick={() => {
        rename('')
        pop('group')
      }}
    >
      <FolderPlus />
    </button>
  )
  const searchButton = (
    <button
      className="open-search"
      aria-label={uiText('搜索')}
      title={uiText('搜索')}
      aria-keyshortcuts="Control+k Meta+k"
      aria-expanded={searching}
      onClick={() => {
        if (searching) endSearch()
        else beginSearch()
      }}
    >
      <Glyph name="search" />
      <span className="small-tab">{uiText('搜索')}</span>
    </button>
  )
  const appearanceButton = (
    <button className="appearance-btn" title={uiText('外观主题')} onClick={() => pop('appearance')}>
      <Glyph name="appearance" />
      {sidebar && uiText('外观')}
    </button>
  )
  const sidebarButton = desktop && (
    <button
      className="icon toggle-sidebar"
      aria-expanded={sidebar}
      title={sidebar ? uiText('隐藏边栏') : uiText('显示边栏')}
      onClick={() => {
        collapse(!collapsed)
        localStorage.setItem('moyu-collapse', String(!collapsed))
      }}
    >
      <PanelLeft />
    </button>
  )
  const statusButtons = (
    <>
      <button onClick={() => panelOpen('stats')}>
        <ChartNoAxesColumn />
        {uiText('阅读记录')}
      </button>
      <button onClick={() => panelOpen('organize')}>
        <CircleCheck />
        {uiText('整理书库')}
      </button>
      {nativeApple ? (
        <button onClick={nativeShelf}>
          <Glyph name="shelf" />
          {uiText('返回书架')}
        </button>
      ) : android ? null : harmony ? (
        <button onClick={showShortcuts}>
          <Keyboard />
          {uiText('手写笔与键盘')}<small>F1</small>
        </button>
      ) : (
        <button onClick={() => panelOpen('sync')}>
          <Cloud />
          {uiText('设备同步')}{status !== 'off' && <i className={'dot ' + status} title={syncLabels[status]} />}
        </button>
      )}
      <button onClick={() => panelOpen('ai')}>
        <Glyph name="assistant" />
        {uiText('AI 阅读助手')}
      </button>
      <button onClick={() => panelOpen('settings')}>
        <Settings2 />
        {uiText('阅读设置')}
      </button>
    </>
  )
  return (
    <>
      {current && session ? (
        <session.ReaderView
          key={current.id + ':' + (session.textRevision ?? 0)}
          library={books}
          noteLibrary={noteLibrary}
          openBook={open}
          editNote={openEditor}
          addNote={addNote}
          reviseNote={reviseNote}
          book={current}
          content={session.content}
          onTextFormat={(content, initial) => {
            if (content instanceof File) void upload([content])
            else
              read({
                ReaderView: session.ReaderView,
                id: current.id,
                content,
                initial,
                textRevision: (session.textRevision ?? 0) + 1,
              })
          }}
          initial={session.initial}
          intent={session.intent}
          target={session.target}
          update={update}
          prefs={bookPrefs[current.id] ?? prefs}
          own={!!bookPrefs[current.id]}
          perBook={(on) => changeBook(on ? prefs : undefined)}
          change={bookPrefs[current.id] ? changeBook : change}
          exit={() => {
            if (android) endBookMotion()
            read(undefined)
            if (nativeApple && fromNativeShelf.current) nativeShelf()
            if (!android) void syncNow()
          }}
          notify={toast}
        />
      ) : (
        <div
          className="app"
          data-library-view={tab}
          data-current-tab={currentTab}
          data-searching={searching}
          data-home={home}
          data-sidebar={sidebar}
          data-label={design.label}
          data-density={design.density}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault()
              drop(true)
            }
          }}
          onDragLeave={(e) => {
            if (!e.relatedTarget) drop(false)
          }}
          onDrop={(e) => {
            e.preventDefault()
            drop(false)
            void upload(e.dataTransfer.files)
          }}
        >
          {android && <Wallpaper design={design} />}
          {sidebar && (
            <aside className="sidebar">
              <div className="sidebar-title">
                {sidebarButton}
                <strong>latice</strong>
              </div>
              {searchButton}
              <nav aria-label={uiText('书库导航')} className="tabs">
                {links}
              </nav>
              <div className="collection-nav">
                <div className="folder-heading">
                  <button onClick={() => pop('groups')}>{uiText('藏书')}</button>
                  {addGroup}
                </div>
                <nav data-ui-label="分组" aria-label={uiText('分组')}>
                  {groups.map((g) => (
                    <button
                      key={g}
                      title={g}
                      aria-current={group === g ? 'page' : undefined}
                      onClick={() => navigate(0, g)}
                    >
                      <Folder />
                      <span className="cut">{g}</span>
                      <small>{books.filter((b) => b.group === g).length}</small>
                    </button>
                  ))}
                </nav>
              </div>
              <div className="sidebar-foot">{appearanceButton}</div>
            </aside>
          )}
          <main>
            <div className="container">
              <header ref={shelfHeader} className="library-bar">
                {nativeApple && (
                  <button
                    className="icon"
                    style={{ flexShrink: 0 }}
                    title={uiText('返回书架')}
                    data-ui-label="返回书架" aria-label={uiText('返回书架')}
                    onClick={nativeShelf}
                  >
                    <ChevronRight style={{ transform: 'rotate(180deg)' }} />
                  </button>
                )}
                {!sidebar && sidebarButton}
                <div className="page-title">
                  <h1 className="cut">{title}</h1>
                </div>
                {!sidebar && (
                  <nav className="tabs" aria-label={uiText('书库导航')}>
                    <span className="tab-selection" aria-hidden="true" />
                    {links}
                    {!android && searchButton}
                  </nav>
                )}
                {!personalView && !librarySearch && (
                  <div className="utilities" role="group" aria-label={uiText('书架工具')} data-notes={notesView}>
                    {(harmony || (android && notesView)) && (
                      <button
                        className={android ? 'jot write-now' : 'tablet-write'}
                        title={android ? uiText('手写笔记') : uiText('全屏手写 (Ctrl+Shift+P)')}
                        onClick={() => {
                          writeWithPen(true)
                          pop('note')
                        }}
                      >
                        <Glyph name="nib" />
                      </button>
                    )}
                    <button
                      className="jot"
                      aria-label={notesView ? uiText('随手记') : uiText('新建随手记')}
                      title={uiText('新建随手记 (N)')}
                      onClick={() => pop('note')}
                    >
                      <Glyph name="newNote" />
                    </button>
                    <button
                      className="add"
                      aria-label={uiText('导入书籍')}
                      title={uiText('导入书籍')}
                      onClick={() => pop('import')}
                    >
                      <Glyph name="add" />
                    </button>
                    {android && !notesView && tab === 4 && (
                      <button aria-label={uiText('整理书库')} data-ui-title="整理书库" title={uiText('整理书库')} onClick={() => panelOpen('organize')}>
                        <CircleCheck />
                      </button>
                    )}
                    {!android && !sidebar && appearanceButton}
                    {!android && (
                      <button
                        data-ui-title="菜单" title={uiText('菜单')}
                        aria-label={uiText('菜单')}
                        aria-haspopup="dialog"
                        aria-expanded={panel === 'menu'}
                        onClick={() => pop('menu')}
                      >
                        <Glyph name="more" />
                      </button>
                    )}
                  </div>
                )}
              </header>
              {(searching || (android && (tab === 4 || tab === 3))) && (
                <div className={searching ? 'shelf-search' : 'top-search'}>
                  <div className="query-field">
                    <Search size={20} />
                    <input
                      type="search"
                      autoFocus={searching}
                      onFocus={() => {
                        if (!searching) beginSearch()
                      }}
                      aria-keyshortcuts="Control+k Meta+k"
                      ref={searchBar}
                      aria-label={uiText('搜索内容')}
                      placeholder={
                        featureView
                          ? uiText('搜索功能或设置')
                          : notesView
                            ? uiText('搜索书签、摘录和笔记')
                            : uiText('搜索书名、作者、标签或书号')
                      }
                      value={search}
                      onChange={(e) => query(e.target.value)}
                    />
                  </div>
                  {!android && tab !== 3 && (
                    <button className="full-text" onClick={() => pop('allText')}>
                      {android && <FileText size={17} />}{uiText('搜正文')}
                    </button>
                  )}
                  {searching && (
                    <button className="text-btn" onClick={endSearch}>
                      {uiText('取消')}
                    </button>
                  )}
                </div>
              )}
              {librarySearch && (
                <nav className="find-scope" aria-label={uiText('搜索范围')}>
                  {(['书籍', '笔记', '功能'] as const).map((item) => (
                    <button
                      key={item}
                      aria-pressed={scope === item}
                      onClick={() => {
                        setScope(item)
                        window.scrollTo(0, 0)
                      }}
                    >
                      {uiText(item)}
                    </button>
                  ))}
                  <button onClick={() => pop('allText')}>{uiText('搜正文')}</button>
                </nav>
              )}
              {featured && (
                <section className="continue" aria-label={uiText('继续阅读')}>
                  <h2>
                    <button onClick={() => navigate(1)}>
                      {uiText('继续阅读')}
                      <ChevronRight />
                    </button>
                  </h2>
                  <div className="continue-strip">
                    {recent.map((b) => (
                      <ResumeBook
                        key={b.id}
                        book={b}
                        position={info(b)}
                        variant={variant}
                        open={(node) => browse(b, node)}
                        manage={() => manage(b)}
                      />
                    ))}
                  </div>
                </section>
              )}
              {picks.length > 0 && (
                <Showcase
                  items={picks}
                  manage={manage}
                  variant={variant}
                  go={() => navigate(4)}
                  open={browse}
                />
              )}
              {home && visible.length > 0 && (
                <div className="home-library" data-summary={!shelf.length}>
                  <h2>
                    <button onClick={() => navigate(4)}>
                      {shelf.length ? (picks.length || featured ? uiText('更多图书') : uiText('我的书库')) : uiText('全部图书')}
                      {!shelf.length && <span className="shelf-size">{books.length} {uiText('本')}</span>}
                      <ChevronRight />
                    </button>
                  </h2>
                  {!sidebar && (
                    <div className="collection-nav">
                      <nav data-ui-label="分组" aria-label={uiText('分组')}>
                        {groups.map((g) => (
                          <button title={g} key={g} onClick={() => navigate(4, g)}>
                            <span className="cut">{g}</span>
                          </button>
                        ))}
                      </nav>
                      {addGroup}
                    </div>
                  )}
                </div>
              )}
              {tab !== 3 && !home && !personalView && !librarySearch && (
                <div className="section-line">
                  {tab === 0 || tab === 4 ? (
                    <div className="collection-nav">
                      <button
                        className="shelf-name"
                        aria-haspopup="dialog"
                        title={uiText('书架分组')}
                        onClick={() => pop('groups')}
                      >
                        <span className="cut">{group || uiText('全部书籍')}</span>
                        {total}
                        <ChevronDown size={16} />
                      </button>
                      {!sidebar && (
                        <>
                          {' '}
                          <nav data-ui-label="分组" aria-label={uiText('分组')}>
                            {' '}
                            {group && <button onClick={() => navigate(android ? 4 : 0)}>{uiText('全部书籍')}</button>}
                            {groups
                              .filter((g) => g !== group)
                              .map((g) => (
                                <button key={g} title={g} onClick={() => navigate(0, g)}>
                                  <span className="cut">{g}</span>
                                </button>
                              ))}
                          </nav>
                          {addGroup}
                        </>
                      )}
                    </div>
                  ) : (
                    total
                  )}
                  <div className="filters">
                    {opt(
                      stateFilter,
                      (s) => filterState(+s),
                      <ListFilter size={18} />,
                      android ? [...states, '已收藏'] : states,
                      '阅读状态',
                    )}
                    {books.some((b) => b.format !== books[0]?.format) &&
                      opt(
                        format,
                        filter,
                        null,
                        [...new Set(books.map((b) => b.format))].sort(),
                        '格式筛选',
                        '全部格式',
                      )}
                    {tab !== 1 &&
                      opt(
                        sort,
                        (s) => {
                          order(+s)
                          if (android) localStorage.setItem('latice-sort', +s === 4 ? 'custom' : 'default')
                        },
                        <Glyph name="sort" size={17} />,
                        android ? [...sortNames, '自定顺序'] : sortNames,
                        '排序方式',
                      )}
                    <div className="switch" role="group" aria-label={uiText('书库视图')}>
                      {(['grid', 'rows'] as const).map((glyph, i) => (
                        <button
                          key={i}
                          aria-pressed={list === !!i}
                          className={list === !!i ? 'chosen' : ''}
                          aria-label={i ? uiText('列表视图') : uiText('网格视图')}
                          title={i ? uiText('列表视图') : uiText('网格视图')}
                          onClick={() => {
                            view(!!i)
                            localStorage.setItem('moyu-list', String(!!i))
                          }}
                        >
                          <Glyph name={glyph} solid={list === !!i} size={19} />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
              {librarySearch && scope === '书籍' && !!search.trim() && searchFeatures(search).length > 0 && (
                <button className="find-proposal" onClick={() => setScope('功能')}>
                  <Settings2 />
                  <span>{uiText('在功能中查找「')}{search}」</span>
                  <ChevronRight />
                </button>
              )}
              {librarySearch && scope === '书籍' && !!visible.length && (
                <h2 className="find-caption">
                  {search.trim() ? uiText('匹配的图书') : uiText('全部图书')}
                  <small>{visible.length} {uiText('本')}</small>
                </h2>
              )}
              {librarySearch && scope === '书籍' && !visible.length && !!search.trim() ? (
                <div className="find-empty">
                  <h2>{uiText('没有匹配的书名或作者')}</h2>
                  <button onClick={() => pop('allText')}>
                    <FileText />
                    {uiText('在正文中查找')}
                    <ChevronRight />
                  </button>
                  <button onClick={() => setScope('笔记')}>
                    <SquarePen />
                    {uiText('在笔记中查找')}
                    <ChevronRight />
                  </button>
                  <button onClick={() => pop('import')}>
                    <Folder />
                    {uiText('从手机导入书籍')}
                    <ChevronRight />
                  </button>
                </div>
              ) : (
                loaded &&
                !notesView &&
                !personalView &&
                !featureView &&
                !visible.length && (
                  <div className="empty">
                    {search || format || stateFilter ? (
                      <Search />
                    ) : group ? (
                      <Folder />
                    ) : tab === 2 ? (
                      <Heart />
                    ) : tab === 1 ? (
                      <History />
                    ) : (
                      <LibraryBig />
                    )}
                    <h2>
                      {search || format || stateFilter
                        ? uiText('没有搜索结果')
                        : group
                          ? uiText('分组为空')
                          : tab === 2
                            ? uiText('还没有收藏')
                            : tab === 1
                              ? uiText('还没有阅读记录')
                              : uiText('书库为空')}
                    </h2>
                    <p>
                      {search || format || stateFilter
                        ? uiText('试试其他关键词，或清除当前筛选条件。')
                        : group
                          ? uiText('选中图书，点「移到」并选择这个分组。')
                          : uiText(empty[tab] || empty[0])}
                    </p>
                    {android && group && !search && !format && !stateFilter && (
                      <button className="text-btn" onClick={() => panelOpen('organize')}>
                        {uiText('整理书库')}
                      </button>
                    )}
                    {!search && !format && !stateFilter && !group && (
                      <button
                        className="text-btn"
                        onClick={() => (tab === 1 || tab === 2 ? navigate(4) : pop('import'))}
                      >
                        {tab === 1 || tab === 2 ? uiText('浏览书库') : uiText('选择文件')}
                      </button>
                    )}
                    {!!(search || format || stateFilter) && (
                      <button
                        className="secondary"
                        onClick={() => {
                          query('')
                          filter('')
                          filterState(0)
                        }}
                      >
                        {uiText('清除筛选')}
                      </button>
                    )}
                  </div>
                )
              )}
              {personalView ? (
                <Suspense fallback={null}>
                  <Personal
                    manage={manage}
                    notesHome={() => navigate(3)}
                    guide={() => {
                      panelOpen('menu')
                      setGuide({ term: '', category: '常用', offset: 0 })
                    }}
                    books={sorted}
                    recovered={(b) => setBooks((old) => [b, ...old.filter((other) => other.id !== b.id)])}
                    variant={variant}
                    notes={noteLibrary.reduce((total, b) => total + (b.marks?.length || 0), 0)}
                    open={panelOpen}
                    night={night}
                    dark={dark}
                    recent={() => navigate(1)}
                    write={() => {
                      writeWithPen(true)
                      panelOpen('note')
                    }}
                    turn={() => {
                      panelOpen('settings')
                      setSettingsTab('翻页')
                    }}
                  />
                </Suspense>
              ) : featureView ? (
                <GuideList
                  state={{ term: search, category, offset: 0 }}
                  update={(s) => {
                    query(s.term)
                    setCategory(s.category)
                  }}
                  go={goFeature}
                />
              ) : notesView ? (
                <Marks
                  key={tab + '-' + noteLanding}
                  initialFilter={noteLanding}
                  clearSearch={() => query('')}
                  books={noteLibrary}
                  changeFolder={setNoteFolder}
                  update={update}
                  open={open}
                  query={search}
                  compact={false}
                  editNote={openEditor}
                  writeInk={
                    android
                      ? () => {
                          writeWithPen(true)
                          pop('note')
                        }
                      : undefined
                  }
                  compose={() => {
                    writeWithPen(false)
                    pop('note')
                  }}
                />
              ) : (
                <div
                  className={list && !home ? 'book-list' : 'book-grid'}
                  data-arrange={android && tab === 4 && !list ? density : undefined}
                >
                  {shelf.slice(0, visibleCount).map((b) => (
                    <div className="book" key={b.id} data-volume={b.id}>
                      <button
                        className="book-body"
                        onClick={(e) => browse(b, e.currentTarget)}
                        title={b.title}
                      >
                        <div className="front">
                          <Cover variant={variant} book={b} />
                          {b.favorite && <Heart size={18} className="heart" fill="currentColor" />}
                          {(b.want || b.finishedAt) && (
                            <span className="book-state-badge">{b.finishedAt ? uiText('已读完') : uiText('想读')}</span>
                          )}
                          {info(b) && (
                            <div className="read-progress">
                              <i style={{ width: percent(info(b)!.percent) }} />
                            </div>
                          )}
                        </div>
                        <div className="caption">
                          <h3 className="cut">{b.title}</h3>
                          {design.label && (
                            <div className="metadata">
                              <span className="cut">{byline(b)}</span>
                              {b.author && b.example === undefined && (
                                <>
                                  <em>·</em>
                                  <small>{b.format}</small>
                                </>
                              )}
                              {list && !home && !b.finishedAt && !b.want && (
                                <small className="book-percent">
                                  {info(b) ? percent(info(b)!.percent) : uiText('未读')}
                                </small>
                              )}
                            </div>
                          )}
                        </div>
                      </button>
                      {android && list && !home && (
                        <div className="swipe-actions">
                          <button
                            aria-label={(b.finishedAt ? uiText('标为在读') : uiText('标为已读')) + ' ' + b.title}
                            onClick={() => {
                              updateMetadata(b.id, {
                                finishedAt: b.finishedAt ? undefined : Date.now(),
                                want: false,
                              })
                            }}
                          >
                            <BookCheck />
                            {b.finishedAt ? uiText('在读') : uiText('已读')}
                          </button>
                          <button aria-label={uiText('移除 ') + b.title} onClick={() => void erase(b)}>
                            <Trash2 />
                            {uiText('移除')}
                          </button>
                        </div>
                      )}
                      <button className="icon more" title={uiText('管理') + b.title} onClick={() => manage(b)}>
                        <Glyph name="more" />
                      </button>
                    </div>
                  ))}
                  {android && shelf.length > visibleCount && (
                    <button type="button" className="shelf-more" ref={moreBooks} onClick={more}>
                      {uiText('继续浏览 · 还有')} {shelf.length - visibleCount} {uiText('本')}
                    </button>
                  )}
                </div>
              )}
            </div>
          </main>
          {panel === 'stats' && (
            <ReadingStats back={returnToSettings} books={books} open={(b) => void open(b)} close={close} />
          )}
          {panel === 'bookInfo' && selected && (
            <BookInfo
              back={() => pop(section === 'info' ? 'menu' : 'manage')}
              book={selected}
              apply={editLibrary}
              close={close}
            />
          )}
          {panel === 'organize' && (
            <Organize
              manage={manage}
              back={android && group && !guide ? undefined : returnToSettings}
              items={sorted}
              groups={groups}
              status={(b) => readingState(b, lastRead(b))}
              close={close}
              apply={editLibrary}
            />
          )}
          {panel === 'allText' && (
            <SearchLibrary
              books={sorted}
              initial={featureView ? '' : search}
              runOnOpen={librarySearch && !featureView && !!search.trim()}
              back={guide ? returnToSettings : undefined}
              close={close}
              pick={(book, hit) => {
                const at = { chapter: hit.chapter, ratio: 0, percent: 0 }
                void open(book, at, { at, quote: hit.quote, offset: hit.offset })
              }}
            />
          )}
          {panel === 'note' && (
            <QuickNote
              handwriting={inkFirst}
              book={journal}
              library={noteLibrary}
              folder={tab === 3 ? noteFolder : undefined}
              anchor={{ label: '随手记', quote: '', at: { chapter: 0, ratio: 0, percent: 0 } }}
              save={addNote}
              close={close}
              notify={toast}
            />
          )}
          {panel === 'devices' && (
            <Devices
              startTransfer={section === 'library' || section === 'receive'}
              receive={section === 'receive'}
              sync={() => {
                panelOpen('sync')
                setParent('devices')
              }}
              back={returnToSettings}
              close={close}
              books={[journal, ...books]}
              adopt={(next) => {
                const free = next.find((b) => b.id === notebook.id)
                if (free) bind(free)
                setBooks((items) => {
                  const merged = new Map(items.map((b) => [b.id, b]))
                  for (const book of next) if (book.id !== notebook.id) merged.set(book.id, book)
                  return [...merged.values()]
                })
                editGroups(readJson('moyu-groups', ['公版经典']))
              }}
            />
          )}
          {android && choosingBook && (
            <GuideBooks
              books={[...recent, ...sorted.filter((b) => !recent.includes(b))]}
              purpose={section!}
              close={close}
              back={returnToSettings!}
              pick={(book) => {
                if (section === 'info') {
                  choose(book.id)
                  pop('bookInfo')
                } else void open(book)
              }}
              add={() => panelOpen('import')}
            />
          )}
          {panel === 'menu' && !choosingBook && android && guide && (
            <FeatureGuide state={guide} update={setGuide} go={goFeature} close={close} back={close} />
          )}
          {panel === 'menu' && !android && (
            <Drawer short title={uiText('设置')} close={close} popover>
              <nav className="library-tools">
                <button onClick={() => panelOpen('appearance')}>
                  <Glyph name="appearance" />
                  {uiText('外观主题')}
                  <ChevronRight />
                </button>
                <button onClick={() => night(!dark)}>
                  {dark ? <Sun /> : <Moon />}
                  {dark ? uiText('切换到浅色') : uiText('切换到深色')}
                </button>
                <button onClick={() => panelOpen('note')}>
                  <Glyph name="newNote" />
                  {uiText('随手记')}<small>N</small>
                </button>
                {nativeReader && (
                  <button
                    onClick={() => {
                      writeWithPen(true)
                      panelOpen('note')
                    }}
                  >
                    <Glyph name="nib" />
                    {uiText('全屏手写')}<small>{nativeApple ? '⇧⌘P' : 'Ctrl + Shift + P'}</small>
                  </button>
                )}
                <button onClick={() => panelOpen('devices')}>
                  <Smartphone />
                  {nativeReader ? uiText('导入和备份笔记') : uiText('手机、平板与笔记备份')}
                  <ChevronRight />
                </button>
                {!sidebar && (
                  <button onClick={() => navigate(1)}>
                    <Glyph name="recent" />
                    {uiText('最近阅读')}
                  </button>
                )}
                {statusButtons}
              </nav>
            </Drawer>
          )}
          {panel === 'groups' && (
            <Drawer
              kind="groups"
              short
              title={uiText('书架分组')}
              back={guide ? returnToSettings : undefined}
              close={close}
            >
              <nav className="library-tools group-list">
                <button onClick={() => navigate(4)}>
                  <Glyph name="shelf" />
                  {uiText('全部书籍')}<small>{books.length}</small>
                </button>
                {groups.map((g) => (
                  <div className="folder-item" key={g}>
                    <button onClick={() => navigate(0, g)}>
                      <Folder />
                      <span className="cut">{g}</span>
                      <small>{books.filter((b) => b.group === g).length}</small>
                    </button>
                    <button
                      title={uiText('管理') + g}
                      className="icon"
                      onClick={() => {
                        filterGroup(g)
                        rename(g)
                        pop('rename')
                      }}
                    >
                      <Ellipsis />
                    </button>
                  </div>
                ))}
                <button
                  onClick={() => {
                    rename('')
                    pop('group')
                  }}
                >
                  <FolderPlus />
                  {uiText('新建分组')}
                </button>
              </nav>
            </Drawer>
          )}
          <input
            hidden
            ref={files}
            type="file"
            multiple
            accept={extensions.map((ext) => '.' + ext).join(',')}
            onChange={(e) => {
              void upload(e.target.files)
              e.target.value = ''
            }}
          />
          {panel === 'appearance' && (
            <Appearance
              section={section}
              reading={(tab) => {
                panelOpen('settings')
                setSettingsTab(tab)
                setParent('appearance')
              }}
              back={returnToSettings}
              books={sorted}
              design={design}
              change={theme}
              close={close}
              dark={dark}
              automatic={automatic}
              night={night}
            />
          )}
          {panel === 'import' && (
            <Drawer
              kind="import"
              short
              title={uiText('导入书籍')}
              back={guide ? returnToSettings : undefined}
              close={close}
            >
              {android ? (
                <button className="phone-file" onClick={() => files.current?.click()}>
                  <Folder />
                  <span>
                    {uiText('选择文件')}<small>{uiText('从本机选择一个或多个文件')}</small>
                  </span>
                  <ChevronRight />
                </button>
              ) : (
                <button className="dropzone" onClick={() => files.current?.click()}>
                  <span className="file-stack" aria-hidden="true">
                    <Files />
                    <Upload />
                  </span>
                  <b>{uiText('点击选择文件')}</b>
                  <span>
                    {nativeApple || android
                      ? uiText('从「文件」导入')
                      : harmony
                        ? uiText('从平板的文件管理中导入')
                        : uiText('也可以拖入多个文件')}
                  </span>
                </button>
              )}
              {android && (
                <button
                  className="phone-file"
                  onClick={() => {
                    panelOpen('devices')
                    setParent('import')
                    setSection('receive')
                  }}
                >
                  <LibraryBig />
                  <span>
                    {uiText('从旧设备迁移')}<small>{uiText('导入书库包，保留进度和笔记')}</small>
                  </span>
                  <ChevronRight />
                </button>
              )}
              {android && <h3 className="phone-section">{uiText('支持的格式')}</h3>}
              <div className="file-types">
                <div>
                  <BookOpen />
                  {uiText('电子书')}<small>{uiText('EPUB、FB2、TXT、无加密 MOBI 和 AZW3')}</small>
                </div>
                <div>
                  <Presentation />
                  {uiText('办公文档')}<small>PDF、Word、PPT、XLSX、ODT、ODP</small>
                </div>
                <div>
                  <FileText />
                  {uiText('文本与数据')}<small>Markdown、HTML、CSV、TSV</small>
                </div>
                <div>
                  <Images />
                  {uiText('图片与漫画')}<small>{uiText('CBZ、图片 ZIP')}</small>
                </div>
              </div>
              <p className="hint">
                {android
                  ? uiText('书籍副本仅保存在本机。卸载或清除应用数据会移除书库，请保留原文件。')
                  : nativeReader
                    ? uiText('副本保存在此设备的应用数据中。卸载或清除数据会移除书库，请保留原文件。')
                    : uiText('文件仅保存在当前浏览器。清除网站数据会移除书库，请保留原文件。')}
              </p>
            </Drawer>
          )}
          {panel === 'manage' && selected && (
            <Drawer
              kind="manage"
              short
              title={deleting ? uiText('移除图书') : uiText('图书选项')}
              close={close}
              back={deleting ? () => confirmDelete(false) : undefined}
            >
              <div className="book-identity" data-deleting={deleting}>
                <Cover book={selected} variant={variant} />
                <div>
                  <h3>{selected.title}</h3>
                  <p>{[selected.author, selected.format].filter(Boolean).join('  ·  ')}</p>
                  <small>
                    {selected.finishedAt
                      ? uiText('已读完')
                      : info(selected)
                        ? uiText('已读 ') + percent(info(selected)!.percent)
                        : uiText('未读')}
                    {selected.marks?.length ? '  ·  ' + selected.marks.length + uiText(' 条笔记') : ''}
                  </small>
                </div>
              </div>
              {deleting ? (
                <>
                  <p className="detail">
                    {android
                      ? uiText('移到图书回收站？原书、书签和笔记会一并保留，可在「我的」中恢复。')
                      : uiText('从本机移除这本书及其书签笔记？「最近删除」中属于这本书的记录也会清除，原文件不受影响。')}
                  </p>
                  <div className="row">
                    <button className="secondary" onClick={() => confirmDelete(false)}>
                      {uiText('取消')}
                    </button>
                    <button className="primary danger" onClick={() => erase(selected)}>
                      {uiText('确认移除')}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="management">
                    <div className="book-quick">
                      <button onClick={() => open(selected)}>
                        <BookOpen />
                        {uiText('打开阅读')}
                      </button>
                      <button
                        onClick={() => {
                          updateMetadata(selected.id, { favorite: !selected.favorite })
                          close()
                        }}
                      >
                        <Heart fill={android && selected.favorite ? 'currentColor' : 'none'} />
                        {selected.favorite ? uiText('取消收藏') : uiText('加入收藏')}
                      </button>
                    </div>
                    <label>
                      <Folder />
                      {uiText('书架分组')}
                      <select
                        className="field"
                        value={selected.group || ''}
                        onChange={(e) => {
                          updateMetadata(selected.id, { group: e.target.value })
                          close()
                        }}
                      >
                        <option value="">{uiText('未分组')}</option>
                        {groups.map((g) => (
                          <option key={g}>{g}</option>
                        ))}
                      </select>
                    </label>
                    <button onClick={() => pop('bookInfo')}>
                      <SquarePen />
                      {uiText('图书信息')}{android && <ChevronRight className="book-disclose" size={18} />}
                    </button>
                    <div className="read-tags" role="group" aria-label={uiText('修改阅读状态')}>
                      <button
                        aria-pressed={!!selected.want}
                        onClick={() => {
                          updateMetadata(selected.id, { want: !selected.want, finishedAt: undefined })
                          close()
                        }}
                      >
                        <Clock3 />
                        {uiText('想读')}
                      </button>
                      <button
                        aria-pressed={!!selected.finishedAt}
                        onClick={() => {
                          updateMetadata(selected.id, {
                            finishedAt: selected.finishedAt ? undefined : Date.now(),
                            want: false,
                          })
                          close()
                        }}
                      >
                        <BookCheck />
                        {uiText('已读完')}
                      </button>
                    </div>
                    <button className="remove" onClick={() => confirmDelete(true)}>
                      <Trash2 />
                      {uiText('从书架移除')}
                    </button>
                  </div>
                  {selected.example !== undefined && (
                    <p className="hint">{uiText('简体试读版，依据公版底本整理，保留部分缺字、异文和删略，未作校勘。')}</p>
                  )}
                </>
              )}
            </Drawer>
          )}
          {(panel === 'group' || panel === 'rename') && (
            <Drawer short kind="folder" title={panel === 'rename' ? uiText('管理分组') : uiText('新建分组')} close={close}>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const next = name.trim()
                  if (!next || groups.includes(next)) return
                  if (panel === 'rename') {
                    saveGroups(groups.map((g) => (g === group ? next : g)))
                    books
                      .filter((b) => b.group === group)
                      .forEach((b) => updateMetadata(b.id, { group: next }))
                    filterGroup(next)
                  } else saveGroups([...groups, next])
                  close()
                }}
              >
                <input
                  required
                  className="field"
                  maxLength={24}
                  value={name}
                  onChange={(e) => rename(e.target.value)}
                  placeholder={uiText('分组名称')}
                />
                <button className="primary full" disabled={!name.trim() || groups.includes(name.trim())}>
                  <Check />
                  {uiText('保存分组')}
                </button>
              </form>
              {panel === 'rename' && (
                <button
                  className="secondary full"
                  onClick={() => {
                    saveGroups(groups.filter((g) => g !== group))
                    books.filter((b) => b.group === group).forEach((b) => updateMetadata(b.id, { group: '' }))
                    navigate(0)
                    close()
                  }}
                >
                  {uiText('删除分组并保留书籍')}
                </button>
              )}
            </Drawer>
          )}
          {panel === 'settings' && (
            <Settings
              initialTab={settingsTab}
              backToMenu={returnToSettings}
              close={close}
              change={change}
              prefs={prefs}
            />
          )}
          {panel === 'ai' && (
            <Assistant
              initialSetup={section === 'connect'}
              back={guide ? returnToSettings : undefined}
              close={close}
              books={books}
              save={addNote}
              update={update}
              jump={(s) => {
                const b = books.find((b) => b.id === s.bookId)
                if (b) void open(b, s.at, s)
              }}
            />
          )}
          {panel === 'sync' && !android && <Pairing close={close} />}
          {drag && (
            <div className="drag">
              <Upload />
              {uiText('松开以加入书架')}
            </div>
          )}
        </div>
      )}
      {editingNote && (
        <QuickNote
          book={editingNote.book}
          existing={editingNote.mark}
          anchor={editingNote.mark}
          library={noteLibrary}
          save={reviseNote}
          notify={toast}
          close={() => editNote(undefined)}
        />
      )}
      {android && (panel === 'sync' || invitation) && (
        <WebDavSheet
          applyPrefs={change}
          key={invitation || 'settings'}
          link={invitation}
          join={section === 'join'}
          back={!invitation ? returnToSettings : undefined}
          close={() => {
            invite(undefined)
            if (panel === 'sync') close()
          }}
        />
      )}
      {busy && <LibraryProgress task={busy} cancel={cancelTask} />}
      {report && <ImportResults result={report} close={() => showReport(undefined)} retry={upload} />}
      {android && loaded && (
        <IncomingBooks
          blocked={!!(session || panel || editingNote || invitation || busy || report)}
          upload={upload}
          saveText={saveSharedText}
          notify={toast}
        />
      )}
      {!busy && !notice && resumeBook && !session && !panel && (
        <div className="toast restore-reading" role="status">
          <span>{uiText('阅读意外中断')}</span>
          <button
            className="resume-page"
            aria-label={uiText('继续阅读《') + resumeBook.title + '》'}
            onClick={() => {
              clearInterrupted(undefined)
              void open(resumeBook)
            }}
          >
            {uiText('从上次位置继续')}
          </button>
          <button aria-label={uiText('留在书库')} onClick={() => clearInterrupted(undefined)}>
            <X size={15} />
          </button>
        </div>
      )}
      {!busy && notice && (
        <div
          className={notice === removedText ? 'toast restore-reading undo-removal' : 'toast'}
          role="status"
        >
          {uiText(notice)}
          {notice === removedText && undoRemoval !== undefined && (
            <button className="resume-page" aria-label={uiText('撤销移除图书')} onClick={() => void restoreLast()}>
              {uiText('撤销')}
            </button>
          )}
          <button aria-label={uiText('关闭提示')} onClick={() => toast('')}>
            <X size={15} />
          </button>
        </div>
      )}
    </>
  )
}
if (!nativeReader && import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('/reader-sw.js')
    .catch(() => console.warn('离线资源未就绪，仍可在线阅读。'))
}
if (!nativeApple && !android) installLaunch(() => readJson<Partial<Design>>('moyu-design', {}))
void initializeLanguage().then(() => {
  createRoot(document.getElementById('root')!).render(<App />)
})
