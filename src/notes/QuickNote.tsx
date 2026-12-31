import { uiText, interfaceLocale } from '../i18n'
import { createPortal } from 'react-dom'
import { SheetArt } from './SheetArt'
import { ScanText } from './ScanText'
import { android } from '../android'
import { Check, Bookmark, Ellipsis, Pin, Redo2, Maximize2, TextSelect } from 'lucide-react'
import { noteTitle } from './organize'
import { FolderPicker } from './Folders'
import { PhotoPicker, PhotoStrip } from './Photos'
import { NoteLinks, DraftRelations } from './Links'
import { nativeHandwriting } from '../harmony/platform'
import { appleKeyboard, command, composing } from '../keyboard'
import { NoteHelp } from '../Deferred'
import { openDB } from 'idb'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Folder, ChevronDown, SquarePen, BookOpen, Trash2, Undo2 } from 'lucide-react'
import { Glyph } from '../Glyph'
import { Drawer } from '../Panels'
import { MarkColors } from '../Marks'
import { noteVersions, previousNote, errorMessage, notebook, percent, type Book, type Mark } from '../library'
import { InkPad, Thumbnail } from './InkPad'
import { WritingTools, Written } from './Writing'
import { ParagraphEditor } from './ParagraphEditor'
import { LiveText, focusText } from './LiveText'
import { InPlace, runStart, runNumber, selectBody } from './InPlace'
import { editRun, insertInRun, textRuns } from './text-runs'
import { initialSheets } from './leaf-order'
import { portraitHeight } from './paper'
import { maxSheets } from './ink'
import { readArticle, writeArticle, shiftImages, insertPhotos, reorderedSizes } from './paragraphs'
import type { Stroke } from './ink'
import { TextHistory, joinTitle } from './documentText'
import { NoteMenu, TextSearch } from './EditorTools'
import './journal-detail.css'
import './notes.css'
import './editor.css'
import './note-ease.css'

const drafts = openDB('moyu-drafts', 1, {
  upgrade(database) {
    database.createObjectStore('drafts')
  },
})
const saveHint = appleKeyboard ? '⌘ Return' : 'Ctrl + Enter'
const draftWarning = '草稿未能暂存，请先别退出。'
export { shortcut } from '../keyboard'
type Anchor = Pick<Mark, 'at' | 'label' | 'quote' | 'offset' | 'color'>
type Draft = Pick<Mark, 'photos' | 'photoLines' | 'photoSizes' | 'links' | 'folder' | 'pinned'> & {
  title?: string
  sheets?: Mark['sheets']
  base?: number
  revision?: string
  modified?: number
  anchor?: Anchor
  // Only an explicit version selection may replace an existing original-page
  // drawing. Ordinary or legacy text drafts always keep the saved geometry.
  restoredOrigin?: Pick<Mark, 'marginInk'>
  note: string
  ink: Stroke[]
  color: string
}
// Each edit replaces just the revision it started from. Concurrent drafts therefore fork
// without overwriting one another. Older versions used the chapter key without a suffix.
type DraftKey = (number | string)[]
const draftRange = (key: DraftKey) => IDBKeyRange.bound(key, [...key, []])
async function versions(key: DraftKey): Promise<Draft[]> {
  const items: Draft[] = await (await drafts).getAll('drafts', draftRange(key))
  return items.sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0))
}
async function storeDraft(key: DraftKey, revision?: string, next?: Draft) {
  const db = await drafts
  const tx = db.transaction('drafts', 'readwrite')
  try {
    const keys = (await tx.store.getAllKeys(draftRange(key))) as DraftKey[]
    let replaced = keys.find((k) => k.length === key.length + 1 && k.at(-1) === revision)
    if (!replaced && keys.some((k) => k.length === key.length)) {
      const old: Draft = await tx.store.get(key)
      if (old.revision === revision) replaced = key
    }
    if (replaced) await tx.store.delete(replaced)
    if (next) await tx.store.put(next, [...key, next.revision!])
    await tx.done
    return keys.length - Number(!!replaced) + Number(!!next)
  } catch (error) {
    // A synchronous put failure (e.g. a large attachment) must not commit the delete.
    try {
      tx.abort()
    } catch {
      /* request already aborted */
    }
    await tx.done.catch(() => undefined)
    throw error
  }
}
function MarginQuote({ text, color }: { text: string; color: string }) {
  const [expanded, expand] = useState(false)
  const [long, overflow] = useState(false)
  const snippet = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const line = snippet.current!
    if (expanded) return
    const measure = () => overflow(line.scrollHeight > line.clientHeight + 1)
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(line)
    return () => observer.disconnect()
  }, [text, expanded])
  return (
    <blockquote className="margin-quote" style={{ borderColor: color || undefined }}>
      <button
        type="button"
        disabled={!long}
        aria-expanded={long ? expanded : undefined}
        onClick={() => expand(!expanded)}
      >
        <span ref={snippet}>{text}</span>
        {long && <ChevronDown size={16} />}
      </button>
    </blockquote>
  )
}

function Versions({
  book,
  id,
  dirty,
  apply,
  close,
}: {
  book: string
  id: number
  dirty: boolean
  apply: (m: Mark) => void
  close: () => void
}) {
  const [list, set] = useState<number[]>()
  const [selected, read] = useState<number>()
  const [preview, show] = useState<Mark>()
  const [error, report] = useState('')
  useEffect(() => {
    void noteVersions(book, id)
      .then(set)
      .catch((e) => report(errorMessage(e)))
  }, [book, id])
  useEffect(() => {
    let alive = true
    if (selected)
      void previousNote(book, id, selected)
        .then((m) => {
          if (!alive) return
          if (!m) report('这个版本已失效，请重新打开版本历史。')
          else show(m)
        })
        .catch((e) => {
          if (alive) report(errorMessage(e))
        })
    return () => {
      alive = false
    }
  }, [book, id, selected])
  return (
    <Drawer kind="versions" title={uiText('版本历史')} back={selected ? () => read(undefined) : close} close={close}>
      <section className="version-list">
        {error && <p role="alert">{uiText(error)}</p>}
        {!selected && (
          <>
            <p>
              {list?.length === 0 ? uiText('还没有旧版本。') : ''}{uiText('每次保存修改时，会在本机保留之前的内容，最多 8 版。')}
            </p>
            {list?.map((stamp, i) => (
              <button
                className="version-row"
                key={stamp}
                onClick={() => {
                  report('')
                  show(undefined)
                  read(stamp)
                }}
              >
                {new Date(stamp).toLocaleString(interfaceLocale(), { hour12: false })}
                <small>{i === 0 ? uiText('上一版') : uiText('查看')}</small>
              </button>
            ))}
          </>
        )}
        {selected && !preview && !error && <p role="status">{uiText('读取中…')}</p>}
        {selected && preview && (
          <>
            <p>{new Date(selected).toLocaleString(interfaceLocale(), { hour12: false })}</p>
            <p>
              {dirty
                ? uiText('恢复将替换当前草稿，继续编辑前可以撤销。')
                : uiText('先恢复到草稿，保存后依然可以找回当前版本。')}
            </p>
            <button className="primary" onClick={() => apply(preview)}>
              {uiText('恢复到草稿')}
            </button>
            {preview.ink && (preview.ink.length || preview.sheets?.some((s) => s.photo)) ? (
              <Thumbnail ink={preview.ink} sheets={preview.sheets} />
            ) : null}
            {preview.quote && <blockquote>{preview.quote}</blockquote>}
            <Written
              text={preview.note}
              photos={preview.photos}
              photoLines={preview.photoLines}
              photoSizes={preview.photoSizes}
            />
          </>
        )}
      </section>
    </Drawer>
  )
}

export function QuickNote({
  book,
  library,
  folder,
  anchor: original,
  existing,
  seed,
  handwriting = false,
  onPage = false,
  pickSentence,
  remove,
  save,
  close,
  notify,
}: {
  book: Book
  library: Book[]
  folder?: string
  anchor: Anchor
  existing?: Mark
  seed?: { title: string; note: string; key: string }
  handwriting?: boolean
  onPage?: boolean
  pickSentence?: (color: string) => void
  remove?: () => Promise<void>
  save: (b: Book, m: Mark) => Promise<void>
  close: () => void
  notify: (s: string) => void
}) {
  const free = book.id === notebook.id
  const [compact, setCompact] = useState(onPage && !handwriting)
  const [removing, setRemoving] = useState(false)
  const [arranging, arrange] = useState(false)
  const [beforeRestore, remember] = useState<Draft>()
  const [anchor, locate] = useState<Anchor>({
    at: original.at,
    label: original.label,
    offset: original.offset,
    quote: original.quote,
  })
  // Edits and new notes must never share a draft, even on the same page.
  const draftId = existing
    ? [book.id, 'edit', existing.id]
    : seed
      ? [book.id, 'answer', seed.key]
      : [
          book.id,
          anchor.at.chapter,
          anchor.quote
            ? (anchor.offset ?? anchor.quote.slice(0, 50))
            // Keep the existing handwriting draft key when entering from a page.
            : onPage && !handwriting
              ? 'page-' + (anchor.offset ?? anchor.at.ratio)
              : '',
        ]
  const [draft, renderDraft] = useState<Draft>(() =>
    existing
      ? {
          ...readArticle(existing, free),
          ink: existing.ink || [],
          sheets: existing.sheets,
          color: existing.color || '',
          folder: existing.folder,
          links: existing.links,
          pinned: existing.pinned,
          base: existing.modifiedAt ?? existing.id,
        }
      : { title: seed?.title, note: seed?.note || '', ink: [], color: original.color ?? '#dea543', folder },
  )
  const anchored = !!existing?.ink?.some((s) => s.margin) || !!draft.restoredOrigin?.marginInk
  const onOriginal = !!existing?.pdfInk || anchored
  const guide = anchored ? (
    <p className="margin-retain">{uiText('回到原页，选橡皮划过要擦掉的笔迹。已保存的笔迹也能擦。')}</p>
  ) : null
  const history = useRef(new TextHistory())
  const heading = useRef<HTMLInputElement>(null)
  const [menu, options] = useState(false)
  const [search, find] = useState(false)
  const [preview, showPreview] = useState(false)
  const [rich, setRich] = useState(() => android && localStorage.getItem('latice-note-live') === '1')
  const live = rich && !preview && !search
  const [stale, conflict] = useState(false)
  const writing = useRef<Promise<boolean>>(Promise.resolve(true))
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // Cursor follows the last *committed* revision, so a failed write can be retried
  // or superseded without leaving a stale branch alongside the newest draft.
  const cursor = useRef<string | undefined>(undefined)
  const pending = useRef<{ next?: Draft } | undefined>(undefined)
  const saving = useRef(false)
  // Native pen callbacks and keyboard events may arrive before React's next render.
  const latest = useRef(draft)
  function update(value: Draft) {
    latest.current = value
    renderDraft(value)
  }
  const [status, setStatus] = useState('')
  const [feedback, flash] = useState('')
  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => flash(''), 1450)
    return () => clearTimeout(timer)
  }, [feedback])
  const [drawing, setDrawing] = useState(handwriting && !nativeHandwriting)
  const [openCanvas, setOpenCanvas] = useState(handwriting)
  const [initialPage, startPage] = useState(0)
  const [error, report] = useState('')
  const [busy, setBusy] = useState(false)
  const [showColors, toggleColors] = useState(!android && !!original.quote)
  const [cleared, retain] = useState<Draft>()
  const [epoch, reset] = useState(0)
  const editor = useRef<HTMLTextAreaElement>(null)
  const [count, setCount] = useState(0)
  const [ready, setReady] = useState(false)
  const rev = useRef(0)
  const [loading, setLoading] = useState(false)
  const [placing, position] = useState(false)
  const [scanning, scan] = useState(false)
  const afterInsert = useRef<number | null>(null)
  const locateScan = useRef(false)
  const [past, showPast] = useState(false)
  const { note, ink, color, photos, links } = draft
  useLayoutEffect(() => {
    if (scanning || !locateScan.current) return
    locateScan.current = false
    selectBody(editor.current, note.length)
  }, [note, scanning])
  const art = !!draft.sheets?.some((s) => s.photo || s.transcript)
  const content = !!(
    art ||
    draft.title?.trim() ||
    note.trim() ||
    ink.length ||
    photos?.length ||
    links?.length
  )
  const removingText = onPage && !!anchor.quote && !!existing?.note.trim() && !content
  function restore(previous: Draft) {
    remember(undefined)
    if (
      existing &&
      (previous.base !== undefined || previous.restoredOrigin || existing.marginInk) &&
      previous.base !== (existing.modifiedAt ?? existing.id)
    ) {
      conflict(true)
      report('笔记已经更新。请复制草稿后再放弃修改，以免覆盖新版。')
    } else conflict(false)
    cursor.current = previous.revision
    update(previous)
    history.current = new TextHistory()
  }
  useEffect(() => {
    let here = true
    versions(draftId)
      .then((items) => {
        if (!here) return
        setCount(items.length)
        const previous = items[0]
        if (!previous) {
          if (handwriting) setDrawing(true)
          return
        }
        restore(previous)
        if (previous.anchor) locate(previous.anchor)
        if (previous.ink.length || previous.photos?.length || previous.links?.length) setCompact(false)
        setDrawing(
          (requested) =>
            requested || handwriting || (!nativeHandwriting && !onOriginal && !!previous.ink.length),
        )
        setStatus('已恢复草稿')
      })
      .catch(() => report('无法读取本机草稿。'))
      .finally(() => {
        if (here) setReady(true)
      })
    return () => {
      here = false
    }
  }, [])
  useLayoutEffect(() => {
    if (handwriting || existing || (android && (!ready || seed || drawing))) return
    const target = editor.current
    if (!target) return
    focusText(target, android && latest.current.revision ? target.value.length : 0)
    if (!android) return
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement
      if (document.hidden || (active !== target && !active?.matches('.en-live[contenteditable]'))) return
      const host = window.LaticeReading as { noteInputReady?: () => void } | undefined
      host?.noteInputReady?.()
    })
    return () => cancelAnimationFrame(frame)
  }, [handwriting, ready, !!existing, compact])
  useLayoutEffect(() => {
    const input = editor.current
    if (!compact || !input) return
    input.style.height = 'auto'
    input.style.height = input.scrollHeight + 'px'
  }, [compact, note, removing, ready])
  useEffect(() => {
    if (!compact || !android) return
    function keyboard(event: KeyboardEvent) {
      if (event.key === 'Tab') editor.current?.toggleAttribute('data-keyboard', true)
    }
    function touch() {
      editor.current?.removeAttribute('data-keyboard')
    }
    document.addEventListener('keydown', keyboard, true)
    document.addEventListener('pointerdown', touch, true)
    return () => {
      document.removeEventListener('keydown', keyboard, true)
      document.removeEventListener('pointerdown', touch, true)
    }
  }, [compact])
  function annotateImage(src: string, ratio: number) {
    const sheets = initialSheets(ink, draft.sheets, { paper: 0, tint: 0, portrait: true }).slice()
    let page = sheets.findIndex((s) => s.photo?.src === src)
    if (page === -1) {
      page = sheets.findIndex(
        (s, i) => !s.photo && s.portrait && !ink.some((line) => (line.sheet ?? 0) === i),
      )
      if (page === -1) page = sheets.length
      if (page >= maxSheets) return flash('手写页已达上限')
      const w = Math.min(940, (portraitHeight - 80) / ratio),
        h = w * ratio
      sheets[page] = {
        ...sheets[page],
        paper: sheets[page]?.paper ?? 0,
        tint: sheets[page]?.tint ?? 0,
        portrait: true,
        photo: { src, x: (1000 - w) / 2, y: (portraitHeight - h) / 2, w, h },
      }
      modify({ sheets })
    }
    reset((n) => n + 1)
    startInk(page)
  }
  function startInk(page = 0) {
    startPage(page)
    editor.current?.blur()
    setCompact(false)
    showPreview(false)
    toggleColors(false)
    setOpenCanvas(true)
    setDrawing(true)
  }
  useEffect(() => {
    if (!android) return
    function flush() {
      void flushDraft()
    }
    function background() {
      if (document.hidden) flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', background)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', background)
      flush()
    }
  }, [])
  async function nextDraft() {
    try {
      const generation = rev.current
      if (!(await flushDraft()) || generation !== rev.current) return
      const items = await versions(draftId)
      if (generation !== rev.current) return
      setCount(items.length)
      const current = items.findIndex((d) => d.revision === latest.current.revision)
      if (!items.length || (current >= 0 && items.length === 1)) return
      const next = items[(current + 1) % items.length]
      reset((n) => n + 1)
      report('')
      restore(next)
      locate(next.anchor || original)
      setDrawing(!nativeHandwriting && !onOriginal && !!next.ink.length)
      setStatus('已恢复草稿')
      retain(undefined)
    } catch {
      report('无法切换本机草稿。')
    }
  }
  function flushDraft() {
    clearTimeout(timer.current)
    timer.current = undefined
    const write = pending.current
    if (!write) return writing.current
    pending.current = undefined
    const n = rev.current
    writing.current = writing.current.then(async () => {
      try {
        const saved = await storeDraft(draftId, cursor.current, write.next)
        cursor.current = write.next?.revision
        if (n === rev.current) {
          setCount(saved)
          report((old) => (old === draftWarning ? '' : old))
          setStatus(write.next ? '草稿已保存' : '')
        }
        return true
      } catch {
        if (n === rev.current) {
          pending.current = write
          setStatus('暂存失败')
          report(draftWarning)
        }
        return false
      }
    })
    return writing.current
  }
  async function clearDraft() {
    pending.current = undefined
    const count = await storeDraft(draftId, cursor.current)
    cursor.current = undefined
    return count
  }
  function modify(patch: Partial<Draft>, typingAt?: number, fromHistory = false) {
    if (!ready || busy) return
    if ('photos' in patch && !('photoSizes' in patch))
      patch = { ...patch, photoSizes: reorderedSizes(latest.current, patch.photos) }
    if (patch.note !== undefined && !('photoLines' in patch)) {
      patch = { ...patch, photoLines: shiftImages(latest.current, patch.note) }
    }
    if (android && !fromHistory) {
      if (feedback) flash('')
      if (beforeRestore) remember(undefined)
      const layout = 'photos' in patch || 'photoSizes' in patch
      if (layout || (patch.note !== undefined && patch.note !== latest.current.note))
        history.current.record(
          latest.current,
          'note',
          patch.note ?? latest.current.note,
          typingAt,
          Date.now(),
          layout,
        )
      else if ('title' in patch && patch.title !== latest.current.title)
        history.current.record(latest.current, 'title', patch.title || '', typingAt)
    }
    const previous = latest.current.revision
    const next = {
      ...latest.current,
      ...patch,
      anchor: patch.anchor ?? anchor,
      modified: Date.now(),
      revision: crypto.getRandomValues(new Uint32Array(3)).join('-'),
    }
    update(next)
    ++rev.current
    const meaningful = !!(
      existing ||
      next.title ||
      next.note ||
      next.ink.length ||
      next.sheets?.some((s) => s.photo || s.transcript) ||
      next.photos?.length ||
      next.links?.length
    )
    pending.current = { next: meaningful ? next : undefined }
    // Coalesce bursts of typing instead of serialising every attached image with each key.
    if (android && (typingAt !== undefined || 'ink' in patch) && previous) {
      if (timer.current === undefined) {
        setStatus('正在暂存…')
        timer.current = setTimeout(() => void flushDraft(), 220)
      }
    } else void flushDraft()
  }
  function undo(redo = false) {
    const step = history.current.step(latest.current, redo)
    if (!step) return
    flash(redo ? '已重做' : '已撤销')
    modify(
      {
        title: step.title,
        note: step.note,
        photos: step.photos,
        photoLines: step.photoLines,
        photoSizes: step.photoSizes,
      },
      undefined,
      true,
    )
    if (!preview)
      requestAnimationFrame(() => {
        if (step.field === 'note') return selectBody(editor.current, step.at)
        const target = heading.current
        target?.focus({ preventScroll: true })
        target?.setSelectionRange(step.at, step.at)
      })
  }
  function toggleFind() {
    editor.current?.closest('.sheet-body')?.scrollTo(0, 0)
    showPreview(false)
    toggleColors(false)
    find(true)
  }
  function insertTime() {
    showPreview(false)
    const input = editor.current
    const offset = runStart(input)
    const start = input ? input.selectionStart + offset : note.length
    const now = new Date()
    const stamp = now.toLocaleDateString(interfaceLocale()) + ' ' + now.toTimeString().slice(0, 5)
    modify({ note: note.slice(0, start) + stamp + note.slice(input ? input.selectionEnd + offset : start) })
    requestAnimationFrame(() => {
      selectBody(editor.current, start + stamp.length)
    })
  }
  async function defer(discard = false) {
    if (loading || busy) return
    if (!(await flushDraft()) && !discard) return
    if (discard) {
      try {
        await clearDraft()
      } catch {
        report('无法删除本机草稿。')
        return
      }
    } else if (latest.current.revision) notify(uiText('已暂存，重新打开可继续编辑'))
    close()
  }
  function leave() {
    // A failed save or a search dismissal must not leave a dragged dialog off screen.
    const dialog = editor.current?.closest('dialog')
    if (dialog) dialog.style.translate = ''
    if (saving.current || loading) return
    if (removing) {
      setRemoving(false)
      return
    }
    if (search) {
      find(false)
      return
    }
    if (showColors) {
      toggleColors(false)
      return
    }
    if (preview) {
      showPreview(false)
      return
    }
    if (!latest.current.revision) {
      close()
      return
    }
    if (removingText || (!content && (free || ((!existing || onPage) && !anchor.quote)))) {
      void defer(true)
      return
    }
    if (stale) {
      void defer()
      return
    }
    void commit()
  }
  async function commit(again = false) {
    const { ink, color, revision, folder, photos, links, pinned } = latest.current
    const article = writeArticle(latest.current)
    const { note } = article
    if (saving.current || stale) return
    if (
      existing &&
      (anchored || latest.current.restoredOrigin) &&
      latest.current.base !== (existing.modifiedAt ?? existing.id)
    ) {
      conflict(true)
      report('原页笔迹已经更新。请先复制草稿中的文字，再放弃旧草稿。')
      return
    }
    if (existing || seed) again = false
    if (
      !ready ||
      busy ||
      loading ||
      (!note.trim() &&
        !ink.length &&
        !art &&
        !photos?.length &&
        !links?.length &&
        (free || again || (onPage && !anchor.quote)))
    )
      return
    if (existing && !revision) {
      close()
      return
    }
    saving.current = true
    setBusy(true)
    report('')
    const persisted = flushDraft()
    try {
      const text = note.trim()
      const restored = latest.current.restoredOrigin
      const retainInk = anchored && !restored
      const target = restored && latest.current.anchor ? latest.current.anchor : anchor
      const label = free ? noteTitle(text, !!ink.length || art, photos) : target.label
      await save(book, {
        ...existing,
        ...target,
        id: existing?.id ?? Date.now(),
        pinned,
        label,
        ...article,
        folder,
        links: links?.length ? links : undefined,
        ink: retainInk ? existing?.ink : ink.length || art ? ink : undefined,
        marginInk: restored ? restored.marginInk : anchored || ink.length ? existing?.marginInk : undefined,
        sheets: retainInk ? existing?.sheets : ink.length || art ? latest.current.sheets : undefined,
        color: color || undefined,
      })
      ++rev.current
      await persisted
      await clearDraft()
        .then(setCount)
        .catch(() => notify(uiText('已保存，旧草稿清除失败。')))
      if (again) {
        reset((x) => x + 1)
        retain(undefined)
        history.current = new TextHistory()
        showPreview(false)
        find(false)
        update({ note: '', ink: [], color, folder })
        setDrawing(handwriting)
        toggleColors(!android && !!original.quote)
        locate(original)
        setStatus('上一条已保存')
        if (!handwriting) setTimeout(() => editor.current?.focus(), 0)
      } else {
        notify(
          android
            ? existing
              ? uiText('笔记已更新')
              : content
                ? uiText('笔记已保存')
                : anchor.quote
                  ? uiText('已在原文划线')
                  : uiText('书签已保存')
            : free
              ? uiText('已存到书签笔记 · 随手记')
              : uiText('已加入书签笔记'),
        )
        close()
      }
    } catch (e) {
      report(
        uiText((await persisted) ? '保存失败，草稿已保留。' : '草稿和笔记都未写入，请勿退出，检查存储空间。') +
          errorMessage(e),
      )
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  function toggleLive() {
    const raw = editor.current
    const from = raw?.selectionStart ?? 0,
      to = raw?.selectionEnd ?? from
    setRich(!live)
    find(false)
    localStorage.setItem('latice-note-live', live ? '0' : '1')
    requestAnimationFrame(() => {
      if (editor.current) focusText(editor.current, from, to)
    })
  }
  const warning = (
    <>
      {uiText(error)}
      {error === draftWarning && (
        <button className="jn-retry" type="button" disabled={busy} onClick={() => void flushDraft()}>
          {uiText('重试暂存')}
        </button>
      )}
    </>
  )
  if (compact)
    return (
      <Drawer
        title={anchor.quote ? uiText('原文笔记') : uiText('本页笔记')}
        kind="page-note"
        heading={busy ? uiText('正在保存…') : status ? uiText(status) : undefined}
        short
        close={leave}
        back={leave}
        action={
          <>
            {remove && (
              <button
                aria-label={uiText('移除标记')}
                disabled={!ready || busy || stale}
                onClick={() => setRemoving(!removing)}
              >
                <Trash2 />
              </button>
            )}
            <button
              aria-label={uiText('展开编辑器')}
              disabled={busy || removing}
              onClick={() => {
                setCompact(false)
                toggleColors(false)
              }}
            >
              <Maximize2 />
            </button>
            {(content || anchor.quote) && (
              <button
                className="note-save"
                aria-label={removingText ? uiText('仅保留划线') : content || existing ? uiText('保存笔记') : uiText('保存划线')}
                disabled={!ready || busy || stale || removing}
                onClick={() => void commit()}
              >
                {removingText ? uiText('仅划线') : content || existing ? uiText('完成') : uiText('划线')}
              </button>
            )}
          </>
        }
      >
        <div className="margin-editor">
          {error && (
            <p role="alert" className="error">
              {warning}
            </p>
          )}
          {removing && remove ? (
            <div className="margin-remove" role="alert">
              <p>{uiText('移除这条标记')}{draft.revision ? uiText('并放弃刚才的改动') : ''}？</p>
              <button onClick={() => setRemoving(false)}>{uiText('取消')}</button>
              <button
                className="danger"
                disabled={busy}
                onClick={async () => {
                  if (saving.current) return
                  saving.current = true
                  setBusy(true)
                  try {
                    await flushDraft()
                    await remove()
                    await clearDraft().catch(() => notify(uiText('旧草稿清除失败')))
                  } catch (e) {
                    report(errorMessage(e))
                    setBusy(false)
                  } finally {
                    saving.current = false
                  }
                }}
              >
                {uiText('移到最近删除')}
              </button>
            </div>
          ) : (
            <>
              {anchor.quote ? (
                <MarginQuote text={anchor.quote} color={color} />
              ) : (
                <div className="margin-place">
                  <span className="cut">{anchor.label}</span>
                  {pickSentence && !existing && ready && !content && (
                    <button type="button" onClick={() => pickSentence(color)}>
                      <TextSelect size={17} />
                      {uiText('选一句')}
                    </button>
                  )}
                </div>
              )}
              {guide}
              {(ink.length > 0 || art || !!photos?.length || !!links?.length) && (
                <button className="text-btn" onClick={() => setCompact(false)}>
                  {uiText('展开查看手写或附件')}
                </button>
              )}
              <textarea
                ref={editor}
                aria-label={uiText('笔记内容')}
                rows={2}
                readOnly={!ready}
                disabled={busy}
                placeholder={anchor.quote ? uiText('写下想法，留空只划线') : uiText('写下本页的想法…')}
                value={note}
                onChange={(e) => modify({ note: e.target.value }, e.target.selectionStart)}
                onKeyDown={(e) => {
                  const key = e.nativeEvent
                  if (android && (command(key, 'z') || command(key, 'z', true) || command(key, 'y'))) {
                    e.preventDefault()
                    undo(e.shiftKey || key.key.toLowerCase() === 'y')
                  } else if (command(key, 'Enter') || command(key, 's')) {
                    e.preventDefault()
                    void commit()
                  }
                }}
              />
              {removingText && <p className="margin-retain">{uiText('返回将保留原笔记。点「仅划线」删除文字。')}</p>}
              <div className="margin-options">
                <MarkColors value={color} change={(value) => modify({ color: value })} />
                {!onOriginal && (
                  <button
                    className="margin-ink"
                    type="button"
                    disabled={!ready || busy}
                    onClick={() => startInk()}
                  >
                    <Glyph name="nib" size={20} />
                    {uiText('手写')}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </Drawer>
    )
  return (
    <Drawer
      title={free ? uiText('随手记') : uiText('读书笔记')}
      heading={android && free && existing ? uiText('编辑笔记') : undefined}
      kind={android ? 'quick-note' : undefined}
      close={android ? leave : close}
      back={android ? leave : undefined}
      short={!android}
      action={
        <>
          <span className="quick-state" role="status">
            {busy
              ? uiText('正在保存…')
              : loading
                ? uiText('正在处理图片…')
                : uiText(feedback || status) ||
                  (android && !ink.length
                    ? draft.folder || (existing ? uiText('本机已保存') : seed ? uiText('来自 AI 回答') : uiText('返回即保存'))
                    : '')}
            {ink.length > 0 && (status || feedback || busy || loading ? ' · ' : '') + ink.length + uiText(' 笔')}
          </span>
          {android && (
            <>
              <button
                aria-label={uiText('撤销文字')}
                className="en-history"
                type="button"
                disabled={!history.current.past.length || busy}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => undo()}
              >
                <Undo2 />
              </button>
              <button
                aria-label={uiText('重做文字')}
                className="en-history"
                type="button"
                disabled={!history.current.future.length || busy}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => undo(true)}
              >
                <Redo2 />
              </button>
            </>
          )}
          <button
            className="finish-action note-save"
            title={saveHint}
            aria-label={
              content || free ? uiText('保存笔记') : anchor.quote ? uiText('保存划线') : onPage ? uiText('保存笔记') : uiText('保存书签')
            }
            aria-keyshortcuts="Control+Enter Meta+Enter Control+s Meta+s"
            disabled={!ready || busy || loading || stale || ((free || (onPage && !anchor.quote)) && !content)}
            onClick={() => commit()}
          >
            {android ? (
              content || free || onPage ? (
                <Check />
              ) : (
                <Bookmark />
              )
            ) : content || free ? (
              uiText('保存')
            ) : (
              uiText('存书签')
            )}
          </button>
        </>
      }
    >
      <div
        className="quick-note"
        inert={busy}
        onDragOver={(e) => {
          if (
            !(e.target instanceof HTMLTextAreaElement) &&
            !(e.target instanceof HTMLInputElement) &&
            e.dataTransfer.types.includes('text/plain')
          )
            e.preventDefault()
        }}
        onDrop={(e) => {
          if (
            e.defaultPrevented ||
            e.dataTransfer.files.length ||
            e.target instanceof HTMLInputElement ||
            e.target instanceof HTMLTextAreaElement
          )
            return
          const pasted = e.dataTransfer.getData('text/plain').replace(/\r\n?/g, '\n')
          if (!pasted || !ready || busy) return
          e.preventDefault()
          const field = editor.current
          const pos = field ? runStart(field) + field.selectionStart : note.length
          const end = field ? runStart(field) + field.selectionEnd : pos
          modify({ note: note.slice(0, pos) + pasted + note.slice(end) })
          showPreview(false)
          requestAnimationFrame(() => selectBody(editor.current, pos + pasted.length))
        }}
        onKeyDown={(e) => {
          if (
            e.defaultPrevented ||
            (e.target instanceof Element && e.target.closest('dialog') !== e.currentTarget.closest('dialog'))
          )
            return
          if (
            android &&
            (e.target === editor.current ||
              e.target === heading.current ||
              (e.target instanceof HTMLElement && e.target.closest('.en-live')))
          ) {
            const key = e.nativeEvent
            if (command(key, 'z') || command(key, 'z', true) || command(key, 'y')) {
              e.preventDefault()
              undo(e.shiftKey || key.key.toLowerCase() === 'y')
              return
            }
            if (command(key, '/') && e.target !== heading.current && !preview && !search) {
              e.preventDefault()
              toggleLive()
              return
            }
            if (command(key, 'f') || command(key, 'h')) {
              e.preventDefault()
              toggleFind()
              return
            }
          }
          if (
            command(e.nativeEvent, 'Enter', e.shiftKey) ||
            command(e.nativeEvent, 's', e.ctrlKey && e.shiftKey)
          ) {
            e.preventDefault()
            void commit(e.shiftKey)
          }
        }}
      >
        {android && error && (
          <p id="quick-error" role="alert" className="error">
            {warning}
          </p>
        )}
        {beforeRestore && (
          <div className="en-revert" role="status">
            <span>{uiText('已恢复到草稿')}</span>
            <button
              type="button"
              onClick={() => {
                if (beforeRestore.anchor) locate(beforeRestore.anchor)
                modify(beforeRestore, undefined, true)
                setDrawing(
                  !existing?.marginInk &&
                    !beforeRestore.restoredOrigin?.marginInk &&
                    !!beforeRestore.ink.length,
                )
                reset((x) => x + 1)
                remember(undefined)
                flash('已撤销恢复')
              }}
            >
              {uiText('撤销恢复')}
            </button>
          </div>
        )}
        {removingText && <p className="margin-retain">{uiText('返回会保留原笔记。点保存仅保留划线。')}</p>}
        {(count > 1 || (count > 0 && !content && !existing)) && (
          <button
            type="button"
            className="text-btn nb-switch"
            aria-label={uiText('切换草稿')}
            disabled={loading || !!error}
            onClick={() => void nextDraft()}
          >
            {uiText('切换草稿 ·')} {count}
          </button>
        )}
        {!free && (
          <div className="quick-source inline">
            <BookOpen size={16} />
            <span className="cut">{anchor.label}</span>
            <span>{percent(anchor.at.percent)}</span>
          </div>
        )}
        {anchor.quote && <blockquote style={{ borderColor: color || undefined }}>{anchor.quote}</blockquote>}
        {android && search && (
          <TextSearch
            editor={editor}
            value={note}
            change={(note) => modify({ note })}
            close={() => find(false)}
          />
        )}
        <WritingTools
          mobile={
            android
              ? {
                  preview,
                  live,
                  toggleLive,
                  showPreview,
                  title: draft.title,
                  photos,
                  photoLines: draft.photoLines,
                  photoSizes: draft.photoSizes,
                  arrange: () => arrange(true),
                }
              : undefined
          }
          key={'writing-' + epoch}
          editor={editor}
          value={note}
          change={(text) => {
            const field = editor.current
            if (!preview && field?.dataset.noteRun)
              modify(editRun(draft, textRuns(draft), runNumber(field), text))
            else modify({ note: text })
          }}
        >
          <PhotoPicker
            editor={editor}
            value={photos}
            change={(next) => {
              const previous = latest.current
              if (!android) return modify({ photos: next })
              const field = editor.current
              const at = field?.selectionEnd ?? previous.note.length
              const added = next.slice(previous.photos?.length ?? 0)
              const inserted = field?.dataset.noteRun
                ? insertInRun(previous, runNumber(field), at, added)
                : insertPhotos(previous, added, at)
              afterInsert.current = runNumber(field) + added.length
              showPreview(false)
              find(false)
              modify(inserted)
              flash('已插入图片')
            }}
            busy={setLoading}
          />
          <NoteLinks
            books={library}
            self={existing ? { bookId: book.id, id: existing.id } : undefined}
            value={links}
            change={(links) => modify({ links })}
          />
          <FolderPicker books={library} value={draft.folder} change={(folder) => modify({ folder })} />
        </WritingTools>
        {android && free && !preview && (
          <div className="en-heading">
            {draft.pinned && <Pin aria-label={uiText('已置顶')} fill="currentColor" size={18} />}
            <input
              ref={heading}
              className="en-title"
              aria-label={uiText('笔记标题')}
              placeholder={uiText('标题')}
              readOnly={!ready}
              enterKeyHint="next"
              value={draft.title || ''}
              onChange={(e) => modify({ title: e.target.value }, e.target.selectionStart ?? undefined)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !composing(e.nativeEvent) && !e.ctrlKey && !e.metaKey && !e.altKey) {
                  e.preventDefault()
                  selectBody(editor.current, 0)
                }
              }}
            />
          </div>
        )}
        {android && !!photos?.length && !preview && !search ? (
          <InPlace
            live={live}
            afterInsert={afterInsert}
            article={draft}
            editor={editor}
            change={modify}
            disabled={busy || !ready || loading}
            title={() => heading.current?.focus()}
            annotate={!onOriginal ? annotateImage : undefined}
          />
        ) : (
          <>
            <textarea
              className="field"
              data-live={live}
              autoFocus={!live && !drawing && !handwriting && !existing && !(android && seed)}
              ref={editor}
              aria-label={uiText('笔记内容')}
              aria-describedby={error ? 'quick-error' : undefined}
              readOnly={!ready}
              disabled={busy}
              rows={drawing ? 2 : 6}
              value={note}
              placeholder={
                free
                  ? android
                    ? uiText('写下想法…')
                    : uiText('第一行作为标题')
                  : anchor.quote
                    ? uiText('写下想法，留空只划线')
                    : onPage
                      ? uiText('写下本页的想法…')
                      : uiText('写下想法，或直接保存书签')
              }
              onChange={(e) => modify({ note: e.target.value }, e.target.selectionStart)}
              onKeyDown={(e) => {
                if (
                  android &&
                  free &&
                  e.key === 'Backspace' &&
                  !composing(e.nativeEvent) &&
                  !e.currentTarget.selectionStart &&
                  !e.currentTarget.selectionEnd
                ) {
                  e.preventDefault()
                  heading.current?.focus()
                  const end = draft.title?.length || 0
                  heading.current?.setSelectionRange(end, end)
                }
              }}
            />
            {live && (
              <LiveText
                value={note}
                label={uiText('笔记内容')}
                placeholder={uiText('写下想法…')}
                change={(next, at) => modify({ note: next }, at)}
                disabled={busy || !ready || loading}
              />
            )}
          </>
        )}
        {draft.folder && (
          <div className="nb-meta nb-destination">
            <Folder size={15} />
            <span className="cut">{draft.folder}</span>
          </div>
        )}
        {!preview && !android && (
          <PhotoStrip
            photos={photos}
            change={(photos, removed) =>
              modify({
                photos,
                photoLines:
                  removed === undefined
                    ? draft.photoLines
                    : draft.photoLines?.filter((_, i) => i !== removed),
              })
            }
          />
        )}
        {android && !preview && !!photos?.length && (
          <button className="en-arrange" type="button" onClick={() => arrange(true)}>
            {uiText('图文排版')}
          </button>
        )}
        {android && (
          <DraftRelations
            books={library}
            value={links}
            self={existing ? { bookId: book.id, id: existing.id } : undefined}
          />
        )}
        {android &&
          arranging &&
          createPortal(
            <ParagraphEditor
              article={draft}
              change={modify}
              close={() => arrange(false)}
              undo={() => undo()}
              canUndo={!!history.current.past.length}
            />,
            document.body,
          )}
        {guide}
        {android && !drawing && (!!ink.length || art) && !existing?.pdfInk && (
          <Thumbnail ink={ink} sheets={draft.sheets} />
        )}
        {!onOriginal && drawing && ready && (
          <InkPad
            key={'ink-' + epoch}
            expand={openCanvas}
            initialPage={initialPage}
            save={() => void commit()}
            reference={free ? '' : anchor.quote || undefined}
            ink={ink}
            sheets={draft.sheets}
            change={(ink, sheets) => modify({ ink, sheets })}
          />
        )}

        {!android && error && (
          <p id="quick-error" role="alert" className="error">
            {warning}
          </p>
        )}
        {showColors && (
          <div className="quick-palette">
            <MarkColors
              value={color}
              change={(value) => {
                modify({ color: value })
                toggleColors(false)
              }}
            />
          </div>
        )}
        <div className="quick-actions" role="group" aria-label={uiText('笔记工具')}>
          {!onOriginal && (
            <button
              className="inline quick-draw"
              type="button"
              aria-label={drawing ? uiText('收起手写') : ink.length ? uiText('继续手写') : uiText('手写')}
              aria-pressed={drawing}
              onClick={() => {
                if (android && !drawing && (ink.length || art)) {
                  startInk()
                  return
                }
                setOpenCanvas(false)
                toggleColors(false)
                setDrawing(!drawing)
                if (!drawing) {
                  editor.current?.blur()
                  if (android)
                    requestAnimationFrame(() =>
                      editor.current
                        ?.closest('.quick-note')
                        ?.querySelector('.mobile-ink')
                        ?.scrollIntoView({ block: 'nearest' }),
                    )
                }
              }}
            >
              <Glyph name="nib" size={20} />
              {drawing ? uiText('收起手写') : ink.length ? uiText('继续手写') : uiText('手写')}
            </button>
          )}
          <button
            type="button"
            title={uiText('标记颜色')}
            aria-label={uiText('标记颜色')}
            aria-expanded={showColors}
            className="quick-color"
            onClick={() => toggleColors(!showColors)}
          >
            <span style={{ background: color || 'transparent' }} />
            <ChevronDown size={12} />
          </button>
          <NoteHelp
            key={'ai-' + epoch}
            editor={android ? editor : undefined}
            text={note}
            change={(note) => modify({ note })}
          />
          {android ? (
            <div className="quick-end">
              {!content && cleared && (
                <button
                  type="button"
                  aria-label={uiText('撤销清空')}
                  onClick={() => {
                    modify(cleared)
                    setDrawing(!!cleared.ink.length)
                    retain(undefined)
                  }}
                >
                  <Undo2 />
                </button>
              )}
              <button
                type="button"
                aria-label={uiText('笔记选项')}
                aria-haspopup="dialog"
                disabled={!ready || loading}
                onClick={() => options(true)}
              >
                <Ellipsis />
              </button>
            </div>
          ) : (
            <div className="quick-end">
              {content && (
                <button
                  type="button"
                  disabled={busy || loading}
                  data-ui-title="清空草稿" title={uiText('清空草稿')}
                  aria-label={uiText('清空草稿')}
                  onClick={() => {
                    retain(latest.current)
                    modify({
                      note: '',
                      ink: [],
                      sheets: undefined,
                      photos: undefined,
                      photoLines: undefined,
                      photoSizes: undefined,
                      links: undefined,
                    })
                    setDrawing(false)
                    editor.current?.focus()
                  }}
                >
                  <Trash2 size={16} />
                </button>
              )}
              {!content && cleared && (
                <button
                  type="button"
                  title={uiText('撤销清空')}
                  aria-label={uiText('撤销清空')}
                  onClick={() => {
                    modify(cleared)
                    setDrawing(!!cleared.ink.length)
                    retain(undefined)
                  }}
                >
                  <Undo2 size={19} />
                </button>
              )}
              <button
                aria-label={uiText('存后新建')}
                className="quick-next"
                title={appleKeyboard ? uiText('存后新建 (⇧⌘ Return)') : uiText('存后新建 (Ctrl + Shift + Enter)')}
                aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter"
                disabled={!content || busy || loading}
                onClick={() => commit(true)}
              >
                <SquarePen size={20} />
              </button>
            </div>
          )}
        </div>
        {android && menu && (
          <NoteMenu
            close={() => options(false)}
            existing={!!existing || !!seed}
            arrange={note || photos?.length ? () => arrange(true) : undefined}
            position={!onOriginal && (photos?.length || art) ? () => position(true) : undefined}
            scan={photos?.length || ink.length ? () => scan(true) : undefined}
            versions={existing && !existing.pdfInk && !stale ? () => showPast(true) : undefined}
            content={content}
            text={joinTitle(draft)}
            pinned={draft.pinned}
            pin={() => modify({ pinned: !draft.pinned })}
            find={toggleFind}
            today={insertTime}
            again={() => void commit(true)}
            canClear={content && !onOriginal}
            clear={() => {
              retain(latest.current)
              modify(
                {
                  title: '',
                  note: '',
                  ink: [],
                  sheets: undefined,
                  photos: undefined,
                  photoLines: undefined,
                  photoSizes: undefined,
                  links: undefined,
                },
                undefined,
                true,
              )
              history.current = new TextHistory()
              setDrawing(false)
              showPreview(false)
              requestAnimationFrame(() => editor.current?.focus())
            }}
            recover={
              cleared && !content
                ? () => {
                    modify(cleared)
                    setDrawing(!!cleared.ink.length)
                    retain(undefined)
                  }
                : undefined
            }
            defer={() => void defer()}
            discard={() => void defer(true)}
            notify={notify}
          />
        )}
        {android && placing && (
          <SheetArt
            ink={ink}
            saved={draft.sheets}
            photos={photos}
            close={() => position(false)}
            apply={(sheets) => {
              modify({ sheets })
              reset((n) => n + 1)
              setDrawing(true)
              showPreview(false)
              position(false)
            }}
          />
        )}
        {android && scanning && (
          <ScanText
            photos={photos}
            ink={ink}
            sheets={draft.sheets}
            close={() => scan(false)}
            apply={(text) => {
              locateScan.current = true
              modify({ note: [latest.current.note, text].filter(Boolean).join('\n\n') })
              showPreview(false)
              setDrawing(false)
              flash('已追加识别结果')
            }}
          />
        )}
        {android &&
          existing &&
          past &&
          createPortal(
            <Versions
              book={book.id}
              id={existing.id}
              dirty={!!draft.revision}
              close={() => showPast(false)}
              apply={(m) => {
                remember({ ...latest.current, anchor, restoredOrigin: latest.current.restoredOrigin })
                const origin =
                  existing.marginInk || m.marginInk || latest.current.restoredOrigin
                    ? { at: m.at, label: m.label, quote: m.quote, offset: m.offset }
                    : undefined
                if (origin) locate(origin)
                retain(undefined)
                showPreview(false)
                find(false)
                modify(
                  {
                    ...(origin ? { anchor: origin, restoredOrigin: { marginInk: m.marginInk } } : {}),
                    ...readArticle(m, free),
                    ink: m.ink || [],
                    sheets: m.sheets,
                    folder: m.folder,
                    color: m.color || '',
                    pinned: m.pinned,
                    links: m.links,
                  },
                  undefined,
                  true,
                )
                history.current = new TextHistory()
                reset((x) => x + 1)
                showPast(false)
                setDrawing(!origin && !!m.ink?.length)
                editor.current?.closest('.sheet-body')?.scrollTo(0, 0)
              }}
            />,
            document.body,
          )}
      </div>
    </Drawer>
  )
}
