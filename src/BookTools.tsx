import { uiText, interfaceLocale } from './i18n'
import { android } from './android'
import { Cover } from './BookCover'
import { lazy, Suspense, Fragment, useMemo, useState, useRef, useEffect } from 'react'
import {
  ChevronRight,
  Check,
  Circle,
  CheckCircle2,
  Search,
  Download,
  FolderInput,
  BookCheck,
  Heart,
  X,
} from 'lucide-react'
import { Drawer } from './Panels'
import { errorMessage, loadContent, originalFile, type Book, type BookFields } from './library'
import { harmony, saveFile } from './harmony/platform'
import { scanChapters, type Match } from './Find'
import './book-tools.css'
import './book-filters.css'
import { smartBooks, smartFilters, lastOpened, editionNotes } from './book-filters'
import { useSync } from './sync'

export const states = ['全部状态', '想读', '未读', '在读', '已读完']
export function readingState(book: Book, opened: number) {
  return book.finishedAt ? 4 : book.want ? 1 : opened ? 3 : 2
}
type EditProps = { close: () => void; apply: (ids: string[], fields: BookFields) => Promise<void> }

import { catalogFields } from './book-catalog'
import { describeOriginals } from './book-resources'
import './catalog.css'
const CoverCrop = lazy(() => import('./CoverCrop'))

export function BookInfo({ book, apply, close, back }: EditProps & { book: Book; back: () => void }) {
  const [title, setTitle] = useState(book.title)
  const [author, setAuthor] = useState(book.author || '')
  const [jacket, setJacket] = useState(book.jacket)
  const [crop, choose] = useState<File>()
  const [tags, editTags] = useState(book.catalog?.tags?.join('，') || '')
  const [series, editSeries] = useState(book.catalog?.series || '')
  const [publisher, editPublisher] = useState(book.catalog?.publisher || '')
  const [year, editYear] = useState(book.catalog?.year || '')
  const [isbn, editIsbn] = useState(book.catalog?.isbn || '')
  const [expanded, expand] = useState(false)
  const [error, report] = useState('')
  const [busy, wait] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const cover = jacket || book.cover
  const alert = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: 'nearest' })
  }, [error])
  if (crop)
    return (
      <Suspense
        fallback={
          <Drawer kind="bookCrop" title={uiText('调整封面')} close={() => choose(undefined)}>
            <p className="hint">{uiText('正在读取图片…')}</p>
          </Drawer>
        }
      >
        <CoverCrop
          file={crop}
          cancel={() => choose(undefined)}
          save={(url) => {
            setJacket(url)
            choose(undefined)
          }}
        />
      </Suspense>
    )
  async function run(task: () => Promise<void>) {
    wait(true)
    report('')
    try {
      await task()
    } catch (e) {
      report(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Drawer
      kind="bookInfo"
      back={back}
      title={uiText('图书信息')}
      short
      close={close}
      action={
        android && (
          <button
            type="submit"
            aria-label={uiText('保存修改')}
            title={uiText('保存修改')}
            form="book-metadata"
            className="note-save"
            disabled={!title.trim() || busy}
          >
            <Check />
          </button>
        )
      }
    >
      <form
        className="edit-book"
        id="book-metadata"
        onInput={() => {
          if (error) report('')
        }}
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && title.trim())
            void run(async () => {
              const catalog = catalogFields({
                series,
                publisher,
                year: year.trim().normalize('NFKC'),
                isbn: isbn.trim(),
                tags: tags
                  .split(/[,，、;；]/)
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
              await apply([book.id], { title: title.trim(), author: author.trim(), jacket, catalog })
            })
        }}
      >
        <div className="edit-art">
          {book.example !== undefined && !jacket ? (
            <div className="edit-sample">
              <Cover book={{ ...book, jacket: undefined }} />
            </div>
          ) : cover ? (
            <img alt={uiText('封面预览')} src={cover} />
          ) : (
            <span>{book.format}</span>
          )}
          <div>
            <button
              type="button"
              className="text-btn"
              disabled={busy}
              onClick={() => upload.current?.click()}
            >
              {cover || book.example !== undefined ? uiText('更换封面') : uiText('添加封面')}
            </button>
            {jacket && (
              <button disabled={busy} type="button" onClick={() => setJacket(undefined)}>
                {uiText('恢复原封面')}
              </button>
            )}
            <input
              hidden
              ref={upload}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/avif"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) {
                  report('')
                  if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type))
                    report('请选择 JPG、PNG、WebP 或 AVIF 图片。')
                  else choose(file)
                }
              }}
            />
          </div>
        </div>
        <label>
          {uiText('书名')}
          <input
            className="field"
            value={title}
            required
            maxLength={300}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          {uiText('作者')}
          <input
            className="field"
            placeholder={uiText('选填')}
            value={author}
            maxLength={200}
            onChange={(e) => setAuthor(e.target.value)}
          />
        </label>
        <label>
          {uiText('标签')}
          <input
            className="field"
            placeholder={uiText('多个标签用逗号分开')}
            value={tags}
            maxLength={310}
            onChange={(e) => editTags(e.target.value)}
          />
        </label>
        <details className="book-catalog" open={expanded} onToggle={(e) => expand(e.currentTarget.open)}>
          <summary>
            {uiText('更多书目信息')}
            <ChevronRight size={16} />
          </summary>
          <label>
            {uiText('丛书')}
            <input
              className="field"
              placeholder={uiText('选填')}
              maxLength={100}
              value={series}
              onChange={(e) => editSeries(e.target.value)}
            />
          </label>
          <label>
            {uiText('出版社')}
            <input
              className="field"
              placeholder={uiText('选填')}
              maxLength={100}
              value={publisher}
              onChange={(e) => editPublisher(e.target.value)}
            />
          </label>
          <label>
            {uiText('出版年份')}
            <input
              className="field"
              inputMode="numeric"
              placeholder={uiText('四位年份')}
              maxLength={4}
              value={year}
              onChange={(e) => editYear(e.target.value)}
            />
          </label>
          <label>
            ISBN
            <input
              className="field"
              placeholder={uiText('10 或 13 位书号')}
              maxLength={32}
              value={isbn}
              onChange={(e) => editIsbn(e.target.value)}
            />
          </label>
        </details>
        <p className="hint">
          {book.format} · {book.marks?.length || 0} {uiText('条书签笔记')}
          {book.finishedAt ? ' · ' + new Date(book.finishedAt).toLocaleDateString(interfaceLocale()) + uiText(' 读完') : ''}
          {uiText('。保留原文件，可用标签、书号或出版社搜索。')}
        </p>
        {error && (
          <p role="alert" ref={alert}>
            {uiText(error)}
          </p>
        )}
        {!android && (
          <button className="primary full" disabled={!title.trim() || busy}>
            <Check size={18} />
            {uiText('保存修改')}
          </button>
        )}
        {!harmony && (
          <button
            className="secondary full"
            disabled={busy}
            type="button"
            onClick={() =>
              run(async () => {
                const file = await originalFile(book)
                saveFile(file.name, file)
              })
            }
          >
            <Download size={17} />
            {uiText('导出原文件')}
          </button>
        )}
      </form>
    </Drawer>
  )
}

type OrganizeProps = EditProps & { items: Book[]; groups: string[]; status: (b: Book) => number }
export function Organize({
  items,
  groups,
  status,
  close,
  apply,
  back,
  manage,
}: OrganizeProps & { back?: () => void; manage?: (book: Book) => void }) {
  const [checked, setChecked] = useState<string[]>([])
  const [term, search] = useState('')
  const [filter, select] = useState(0)
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const { entries } = useSync()
  const smart = smartFilters[filter - states.length]
  const { books: matches, groups: editions } = useMemo(() => {
    const scope = filter && !smart ? items.filter((b) => status(b) === filter) : items
    return smartBooks(smart, scope, entries, term)
  }, [filter, smart, items, entries, status, term])
  const comparing = smart === '疑似重复' || smart === '相同书号'
  const [limit, extend] = useState(48)
  const [detail, show] = useState(false)
  const [files, setFiles] = useState(new Map<string, string>())
  useEffect(() => {
    if (!detail || !comparing) return
    let live = true
    const ids = matches
      .slice(0, limit)
      .filter((b) => b.example === undefined)
      .map((b) => b.id)
    void describeOriginals(ids).then(
      (map) => {
        if (live) setFiles(map)
      },
      () => {
        if (live) setFiles(new Map())
      },
    )
    return () => {
      live = false
    }
  }, [matches, limit, comparing, detail])
  useEffect(() => {
    extend(48)
    show(false)
  }, [filter, term])
  const heads = new Map(editions.map((list, i) => [list[0].id, { list, n: i + 1 }]))
  const selected = new Set(checked)
  const hidden = selected.size - matches.filter((b) => selected.has(b.id)).length
  const all = !!matches.length && matches.every((b) => selected.has(b.id))
  const favorites = items.filter((b) => selected.has(b.id)).every((b) => b.favorite)
  function toggle(books: Book[], off: boolean) {
    for (const book of books)
      if (off) selected.delete(book.id)
      else selected.add(book.id)
    setChecked([...selected])
  }
  async function edit(fields: BookFields) {
    if (!checked.length || busy) return
    wait(true)
    try {
      await apply(checked, fields)
    } catch (e) {
      report(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Drawer kind="organize" back={back} title={uiText('整理书库')} close={close} done>
      <div className="organize">
        <div className="bulk-head">
          <label className="filter-input">
            <Search size={20} />
            <input
              type="search"
              className="field"
              placeholder={uiText('书名、作者、分组、标签或格式')}
              value={term}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div>
            <select aria-label={uiText('筛选整理范围')} value={filter} onChange={(e) => select(+e.target.value)}>
              {states.map((s, i) => (
                <option value={i} key={s}>
                  {s}
                </option>
              ))}
              {android && (
                <optgroup label={uiText('智能筛选')}>
                  {smartFilters.map((name, i) => (
                    <option key={name} value={states.length + i}>
                      {name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {android && (
              <button
                type="button"
                className="bulk-compare"
                aria-pressed={comparing}
                onClick={() => select(smart ? 0 : states.length)}
              >
                {smart ? uiText('重置') : uiText('查重')}
              </button>
            )}
            <button disabled={!matches.length} onClick={() => toggle(matches, all)}>
              {all ? uiText('取消全选') : uiText('全选')} · {matches.length}
            </button>
          </div>
        </div>
        {comparing && (
          <>
            <p className="organize-explain">
              {smart === '相同书号'
                ? uiText('按有效书号归组，兼容 10 位和 13 位。')
                : uiText('仅按书名和作者列出相似版本，内容可能不同。')}
              {term.trim() && uiText('搜索会显示同组的所有版本。')}
            </p>
            {!!editions.length && (
              <div className="catalog-scope">
                <span>{uiText('找到')} {editions.length} {uiText('组')}</span>
                <button className="bulk-compare" aria-pressed={detail} onClick={() => show(!detail)}>
                  {detail ? uiText('收起详情') : uiText('对比版本')}
                </button>
              </div>
            )}
          </>
        )}
        {smart === '久未打开' && <p className="organize-explain">{uiText('至少 30 天没打开，最久的排在前面。')}</p>}
        {matches.slice(0, limit).map((b) => (
          <Fragment key={b.id}>
            {heads.has(b.id) && (
              <div className="edition-group">
                <h3 className="organize-edition">
                  {uiText('第')} {heads.get(b.id)!.n} {uiText('组 ·')} {heads.get(b.id)!.list.length} {uiText('本')}
                </h3>
                <button
                  onClick={() => {
                    const group = heads.get(b.id)!.list
                    toggle(
                      group,
                      group.every((b) => selected.has(b.id)),
                    )
                  }}
                >
                  {heads.get(b.id)!.list.every((b) => selected.has(b.id)) ? uiText('取消本组') : uiText('选中本组')}
                </button>
              </div>
            )}
            <button
              className="organize-row"
              aria-pressed={selected.has(b.id)}
              onClick={() => toggle([b], selected.has(b.id))}
            >
              {selected.has(b.id) ? <CheckCircle2 /> : <Circle />}
              <Cover book={b} />
              <span>
                <strong className="cut">{b.title}</strong>
                <small className="cut">
                  {[b.author, b.group || '未分组', comparing ? undefined : b.format]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
                {comparing && (
                  <>
                    <small className="edition-detail">
                      {b.format} · {editionNotes(b)}
                    </small>
                  </>
                )}
                {smart === '久未打开' && (
                  <small>{uiText('上次打开')} {new Date(lastOpened(b, entries)).toLocaleDateString(interfaceLocale())}</small>
                )}
              </span>
              {b.favorite && <Heart size={14} fill="currentColor" />}
              <small>
                {smart === '读到一半'
                  ? Math.min(99, Math.max(1, Math.round(entries[b.id].progress.percent * 100))) + '%'
                  : states[status(b)]}
              </small>
            </button>
            {comparing && detail && (
              <div className="edition-facts">
                {b.catalog && (
                  <p>
                    {[
                      b.catalog.series,
                      b.catalog.publisher,
                      b.catalog.year,
                      b.catalog.isbn && 'ISBN ' + b.catalog.isbn,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
                {files.has(b.id) && <p>{files.get(b.id)}</p>}
                <p>
                  {b.example !== undefined
                    ? uiText('内置试读')
                    : new Date(b.added).toLocaleDateString(interfaceLocale()) + uiText(' 导入')}
                  {entries[b.id] && uiText(' · 进度 ') + Math.round(entries[b.id].progress.percent * 100) + '%'}
                </p>
                {!!lastOpened(b, entries) && (
                  <p>{uiText('上次打开')} {new Date(lastOpened(b, entries)).toLocaleDateString(interfaceLocale())}</p>
                )}
                {!!b.catalog?.tags?.length && <p>{b.catalog.tags.map((tag) => '#' + tag).join(' ')}</p>}
                {manage && (
                  <button
                    type="button"
                    aria-label={uiText('管理 ') + b.title + ' ' + b.format}
                    onClick={() => manage(b)}
                  >
                    {uiText('管理此版')}
                    <ChevronRight size={14} />
                  </button>
                )}
              </div>
            )}
          </Fragment>
        ))}
        {limit < matches.length && (
          <button className="bulk-view-more" onClick={() => extend((n) => n + 48)}>
            {uiText('显示更多 · 还有')} {matches.length - limit} {uiText('本')}
          </button>
        )}
        {!matches.length && (
          <>
            <p className="hint">{items.length ? uiText('没有符合条件的书。') : uiText('书库中还没有可整理的书。')}</p>
            {!!items.length && (
              <button
                type="button"
                className="bulk-reset"
                onClick={() => {
                  search('')
                  select(0)
                }}
              >
                {uiText('清除筛选')}
              </button>
            )}
          </>
        )}
        <div className="bulk-foot">
          {error && <span role="alert">{uiText(error)}</span>}
          <div>
            {uiText('已选')} {checked.length} {uiText('本')}{hidden > 0 && uiText('（含筛选外 ') + hidden + uiText(' 本）')}
            <button disabled={!checked.length} onClick={() => setChecked([])}>
              {uiText('清空选择')}
            </button>
          </div>
          <fieldset disabled={!checked.length || busy}>
            <label>
              <FolderInput />
              {uiText('移到')}
              <select
                aria-label={uiText('批量移动分组')}
                value=""
                onChange={(e) => void edit({ group: e.target.value === '-' ? '' : groups[+e.target.value] })}
              >
                <option disabled value="">
                  {uiText('移到分组')}
                </option>
                <option value="-">{uiText('未分组')}</option>
                {groups.map((g, i) => (
                  <option key={g} value={i}>
                    {g}
                  </option>
                ))}
              </select>
            </label>
            <button onClick={() => void edit({ favorite: !favorites })}>
              <Heart />
              {checked.length && favorites ? uiText('取消收藏') : uiText('收藏')}
            </button>
            <label>
              <BookCheck />
              {uiText('标记')}
              <select
                aria-label={uiText('批量标记')}
                value=""
                onChange={(e) =>
                  void edit({
                    want: e.target.value === 'want',
                    finishedAt: e.target.value === 'done' ? Date.now() : undefined,
                  })
                }
              >
                <option value="" disabled>
                  {uiText('标记为')}
                </option>
                <option value="want">{uiText('想读')}</option>
                <option value="done">{uiText('已读完')}</option>
                <option value="clear">{uiText('按阅读记录显示')}</option>
              </select>
            </label>
          </fieldset>
        </div>
      </div>
    </Drawer>
  )
}

export function SearchLibrary({
  back,
  runOnOpen,
  books,
  initial,
  close,
  pick,
}: {
  books: Book[]
  back?: () => void
  runOnOpen?: boolean
  initial: string
  close: () => void
  pick: (book: Book, match: Match) => void
}) {
  const [term, type] = useState(initial)
  const [scope, limitTo] = useState('all')
  const [limit, extend] = useState(12)
  const { entries } = useSync()
  const formats = [...new Set(books.map((b) => b.format))]
  const groups = [...new Set(books.map((b) => b.group).filter(Boolean))]
  const active = books.filter(
    (b) =>
      scope === 'all' ||
      (scope === 'marked' && b.marks?.length) ||
      (scope === 'opened' && lastOpened(b, entries)) ||
      scope === 'format/' + b.format ||
      (b.group && scope === 'group/' + b.group),
  )
  const [current, scan] = useState('')
  const [notice, report] = useState('')
  const [results, display] = useState<{ book: Book; hits: Match[] }[]>([])
  const [skipped, skip] = useState<string[]>([])
  const sequence = useRef(0)
  useEffect(
    () => () => {
      sequence.current++
    },
    [],
  )
  useEffect(() => {
    if (runOnOpen) void run()
  }, [])
  async function run() {
    if (!term.trim()) return
    const id = ++sequence.current
    const stopped = () => id !== sequence.current
    const key = term.trim().toLowerCase()
    let count = 0
    display([])
    skip([])
    report('')
    extend(12)
    for (const [i, book] of active.entries()) {
      if (stopped()) return
      scan(i + 1 + ' / ' + active.length + ' · ' + book.title)
      try {
        const content = await loadContent(book)
        try {
          if (stopped()) return
          const hits = await scanChapters(content, key, 10, stopped)
          if (stopped()) return
          if (hits.length) {
            count++
            display((list) => [...list, { book, hits }])
          }
        } finally {
          content.pdf?.destroy()
        }
      } catch {
        if (!stopped()) skip((list) => [...list, book.title])
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    if (!stopped()) {
      scan('')
      report(count ? '在 ' + count + ' 本书中找到匹配' : '没有找到匹配的正文。')
    }
  }
  return (
    <Drawer kind="allText" title={uiText('搜索全库正文')} back={back} close={close}>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (!current) void run()
        }}
      >
        <label className="filter-input">
          <Search size={20} />
          <input
            className="field"
            aria-label={uiText('搜索全库正文')}
            type="search"
            placeholder={uiText('输入一句话或关键词')}
            value={term}
            autoFocus={!runOnOpen}
            onChange={(e) => {
              sequence.current++
              scan('')
              report('')
              skip([])
              display([])
              type(e.target.value)
            }}
          />
        </label>
        {current ? (
          <button
            className="secondary"
            type="button"
            onClick={() => {
              sequence.current++
              scan('')
              report('已停止，保留已有结果。')
            }}
          >
            <X size={16} />
            {uiText('停止')}
          </button>
        ) : (
          <button className="primary" disabled={!term.trim() || !active.length}>
            {uiText('搜索')}
          </button>
        )}
      </form>
      {android && (
        <label className="catalog-scope">
          {uiText('搜索范围')}
          <select
            aria-label={uiText('正文搜索范围')}
            value={scope}
            onChange={(e) => {
              sequence.current++
              limitTo(e.target.value)
              report('')
              scan('')
              skip([])
              display([])
            }}
          >
            <option value="all">{uiText('全部图书')}</option>
            <option value="marked">{uiText('有笔记或书签')}</option>
            <option value="opened">{uiText('打开过的图书')}</option>
            <optgroup label={uiText('格式')}>
              {formats.map((f) => (
                <option key={f} value={'format/' + f}>
                  {f}
                </option>
              ))}
            </optgroup>
            {!!groups.length && (
              <optgroup label={uiText('分组')}>
                {groups.map((g) => (
                  <option key={g} value={'group/' + g}>
                    {g}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
      )}
      {!current && !notice ? (
        <div className="library-scope">
          <div className="sample-set" aria-hidden="true">
            {active.slice(0, 3).map((book) => (
              <Cover key={book.id} book={book} />
            ))}
          </div>
          <h3>{active.length ? uiText('在 ') + active.length + uiText(' 本书中查找') : uiText('此范围没有图书')}</h3>
          <p>
            {active.length
              ? uiText('输入记得的一句话，点搜索结果就能回到原文。')
              : books.length
                ? uiText('请选择其他搜索范围。')
                : uiText('先把想读的书导入书库。')}
          </p>
        </div>
      ) : null}
      <p className="hint">{uiText('仅搜索本机书库，每本最多显示 10 处。扫描件需有文字层。')}</p>
      <p aria-live="polite" className="hint">
        {current || uiText(notice)}
      </p>
      {skipped.length > 0 && (
        <details>
          <summary>{uiText('有')} {skipped.length} {uiText('本无法读取')}</summary>
          {skipped.join('、')}
        </details>
      )}
      {results.slice(0, limit).map(({ book, hits }) => (
        <section key={book.id} className="text-hits">
          <h3>
            <Cover book={book} />
            {book.title}
          </h3>
          {hits.map((hit, i) => (
            <button className="result" key={i} onClick={() => pick(book, hit)}>
              <small>{hit.title}</small>
              <span>
                {hit.before}
                <mark>{hit.quote}</mark>
                {hit.after}
              </span>
            </button>
          ))}
        </section>
      ))}
      {limit < results.length && (
        <button className="bulk-view-more" onClick={() => extend((n) => n + 12)}>
          {uiText('显示更多 · 还有')} {results.length - limit} {uiText('本')}
        </button>
      )}
    </Drawer>
  )
}
