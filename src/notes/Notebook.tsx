import { uiText } from '../i18n'
import { SmartEditor } from './SmartEditor'
import { smartMatches, type Rule } from './smart'
import { Grid2x2, List, FolderCog, Link2, CalendarDays } from 'lucide-react'
import { useState } from 'react'

import {
  ArrowUpDown,
  ArrowLeft,
  BookOpen,
  Bookmark,
  Search,
  FolderOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Clipboard,
  Copy,
  Ellipsis,
  Folder,
  FolderInput,
  FolderPlus,
  Image,
  Inbox,
  Layers,
  ListChecks,
  ListFilter,
  NotebookPen,
  PenLine,
  Pin,
  PinOff,
  Share,
  SquarePen,
  Trash2,
  ListRestart,
} from 'lucide-react'
import { Drawer } from '../Panels'
import { appendMark, errorMessage, notebook, type Book, type Mark } from '../library'
import { FolderSheet, inScope, names, scopeName, smart, type Scope } from './Folders'
import { changeNotebook, validName, includesFolder } from './folder-data'
import { noteTitle, type Operation } from './organize'
import { hasCard, type Entry } from './review'
import './notebook.css'

export function NotebookEmpty({
  scope,
  search,
  tag,
  choose,
  clearSearch,
  hidden,
  filter,
  compose,
  writeInk,
}: {
  scope: Scope
  search: boolean
  tag: string
  hidden: boolean
  clearSearch?: () => void
  choose: (scope: Scope) => void
  filter: number
  compose?: () => void
  writeInk?: () => void
}) {
  const constrained = !!(tag || filter)
  const resetScope = () => choose(scope)
  const showAll = () => choose('all')
  function content() {
    if (search)
      return [
        Search,
        '没有找到匹配的记录',
        constrained ? '保留关键词，试试移除其他筛选条件。' : '换个关键词，或用空格分开多个词。',
      ] as const
    if (tag || (hidden && filter && scope !== 'all'))
      return [
        ListFilter,
        '没有符合条件的记录',
        tag ? '当前分类下没有带这个标签的记录。' : '切回全部类型，查看这里的其他记录。',
      ] as const
    if (scope === 'trash')
      return [Trash2, '没有已删除的笔记', '删除的笔记、书签和摘录可以在这里恢复。'] as const
    if (filter === 1) return [Bookmark, '还没有书签', '阅读时轻点书签，即可在这里找回原页。'] as const
    if (filter === 2) return [BookOpen, '还没有摘录', '在书中长按选中文字，保存后即可查看。'] as const
    if (scope === 'task') return [ListChecks, '没有未完成的待办', '在上方添加待办，完成后逐项勾选。'] as const
    if (scope === 'pen') return [PenLine, '还没有手写笔记', '用笔写下想法，或画一张草图。'] as const
    if (scope === 'linked')
      return [Link2, '还没有关联笔记', '打开一条笔记，轻点链条图标选择要关联的内容。'] as const
    if (scope === 'recent')
      return [CalendarDays, '近七天没有编辑记录', '最近新建或修改的笔记会显示在这里。'] as const
    if (scope.startsWith('rule:'))
      return [FolderCog, '没有符合条件的笔记', '点上方笔记本名称，再点规则旁的省略号即可修改。'] as const
    if (scope === 'photo') return [Image, '还没有图片笔记', '在笔记中插入照片后即可查看。'] as const
    if (scope === 'pin') return [Pin, '还没有置顶的笔记', '在列表中向左滑动一条笔记，轻点「置顶」。'] as const
    if (scope === 'folder:') return [Inbox, '没有未归类的记录', '未指定笔记本的记录会收在这里。'] as const
    if (scope.startsWith('folder:'))
      return [FolderOpen, '笔记本为空', '新笔记会自动存入这个笔记本。'] as const
    if (hidden) return [NotebookPen, '还没有笔记', '写一条随手记，或为摘录添加想法。'] as const
    return [NotebookPen, '写下第一条笔记', '在上方直接输入，或轻点右上角的笔尖手写。'] as const
  }
  const [Icon, title, hint] = content()
  const canWrite =
    !search &&
    !tag &&
    !(filter && hidden) &&
    scope !== 'trash' &&
    scope !== 'pin' &&
    filter !== 1 &&
    filter !== 2
  return (
    <div className="mk-none nt-empty">
      {import.meta.env.MODE === 'android' && title === '写下第一条笔记' ? (
        <svg
          aria-hidden="true"
          className="note-paper-art"
          viewBox="0 0 108 108"
          fill="none"
          strokeWidth={1.55}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <g transform="rotate(-10 53 55)">
            <rect
              x="19"
              y="13"
              width="63"
              height="82"
              rx="8"
              fill="var(--phone-fill)"
              stroke="var(--phone-rule)"
            />
            <rect
              x="24"
              y="16"
              width="58"
              height="75"
              rx="6"
              fill="var(--phone-paper)"
              stroke="currentColor"
            />
            <path stroke="currentColor" d="M35 17v73M20 29h8m-8 12h8m-8 12h8m-8 12h8m-8 12h8" />
            <path stroke="currentColor" opacity=".28" d="M44 35h27M44 44h21M44 53h13" />
            <path stroke="#e56b28" strokeWidth="2" d="M43 72c12-14 0 7 10-1s0 6 9 0" />
          </g>
          <g transform="rotate(36 82 48)">
            <path
              fill="var(--phone-paper)"
              stroke="currentColor"
              d="M77 16q0-3 3-3h4q3 0 3 3v57l-5 12-5-12Z"
            />
            <path fill="#f07d39" d="M78 24h8v48h-8z" stroke="none" />
            <path stroke="currentColor" d="M77 23h10m-10 50h10M82 84v-4" />
          </g>
        </svg>
      ) : (
        <Icon />
      )}
      <h3>{uiText(title)}</h3>
      <p>{uiText(hint)}</p>
      <div>
        {search && clearSearch && <button onClick={clearSearch}>{uiText('清除搜索')}</button>}
        {constrained && (search || !!tag || hidden) ? (
          <button onClick={resetScope}>
            <ListRestart />
            {uiText('清除筛选')}
          </button>
        ) : scope !== 'all' && (!canWrite || (scope !== 'pen' && !scope.startsWith('folder:'))) ? (
          <button onClick={showAll}>
            <ArrowLeft />
            {search ? uiText('搜索全部') : uiText('返回全部')}
          </button>
        ) : null}
        {canWrite && compose && scope === 'photo' && (
          <button onClick={compose}>
            <SquarePen />
            {uiText('写笔记')}
          </button>
        )}
        {canWrite && writeInk && scope === 'pen' && (
          <button onClick={writeInk}>
            <PenLine />
            {uiText('新建手写笔记')}
          </button>
        )}
      </div>
    </div>
  )
}

export type SortMode = 'recent' | 'created' | 'title' | 'place'
const sortNames = { recent: '编辑时间', created: '创建时间', title: '标题', place: '书籍与位置' }
type Shelf = { books: Book[]; update: (b: Book) => void }
type ScopePicker = Shelf & {
  rules: Rule[]
  updateRules: (rules: Rule[]) => void
  all: Entry[]
  removed: number
  scope: Scope
  choose: (scope: Scope) => void
}

function Notebooks({
  rules,
  updateRules,
  scope,
  choose,
  books,
  update,
  all,
  removed,
  close,
}: ScopePicker & { close: () => void }) {
  const [rule, setRule] = useState<Rule>()
  const [editing, edit] = useState<string>()
  const [name, rename] = useState('')
  const [removing, remove] = useState(false)
  const [busy, wait] = useState(false)
  const [problem, warn] = useState('')
  const rows = names(books).filter(([n]) => n)
  const duplicate = rows.some(([n]) => n === name.trim() && n !== editing)
  const descendant = !!editing && name.trim().startsWith(editing + '/')
  const tooLong =
    !!editing &&
    rows.some(([n]) => includesFolder(n, editing) && name.trim().length + n.length - editing.length > 40)
  const valid = validName(name.trim()) && !descendant && !tooLong && !duplicate && name.trim() !== editing
  function enter(next: Scope) {
    choose(next)
    close()
  }
  function change(n?: string) {
    edit(n)
    rename(n || '')
    remove(false)
    warn('')
  }
  async function save(to: string) {
    if (editing === undefined || busy) return
    wait(true)
    try {
      await changeNotebook(editing, to, update)
      enter(to ? `folder:${to}` : 'all')
    } catch (e) {
      warn(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  if (rule)
    return (
      <SmartEditor
        all={all}
        books={books}
        rules={rules}
        initial={rule}
        back={() => setRule(undefined)}
        close={close}
        save={(updated, name) => {
          updateRules(updated)
          enter(name ? (('rule:' + name) as Scope) : 'all')
        }}
      />
    )
  if (editing !== undefined)
    return (
      <Drawer
        title={removing ? uiText('移除笔记本') : editing ? uiText('编辑笔记本') : uiText('新建笔记本')}
        back={() => (removing ? remove(false) : change())}
        kind="notebook"
        short
        close={close}
      >
        {removing ? (
          <div className="nt-lines">
            <p>{uiText('移除「')}{editing}{uiText('」后，这个笔记本及子笔记本中的笔记会保留在「未归类」，原书和笔迹也会保留。')}</p>
            <button className="nt-danger" disabled={busy} onClick={() => save('')}>
              <Trash2 />
              {uiText('确认移除笔记本')}
            </button>
            <button disabled={busy} onClick={() => remove(false)}>
              {uiText('取消')}
            </button>
          </div>
        ) : (
          <form
            className="nt-lines"
            onSubmit={(e) => {
              e.preventDefault()
              if (valid) void save(name.trim())
            }}
          >
            <label className="nt-name">
              <Folder />
              <input
                autoFocus
                data-ui-label="笔记本名称" aria-label={uiText('笔记本名称')}
                placeholder={uiText('笔记本名称')}
                maxLength={40}
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
              <button disabled={busy || !valid} type="submit">
                {editing ? uiText('保存') : uiText('创建')}
              </button>
            </label>
            {duplicate ? (
              <p role="alert">{uiText('此名称已被使用。')}</p>
            ) : descendant ? (
              <p role="alert">{uiText('不能移到自己的子笔记本。')}</p>
            ) : tooLong ? (
              <p role="alert">{uiText('包含子笔记本的完整名称最多 40 字。')}</p>
            ) : (
              <p>{uiText('用 / 分隔层级，如“读书/古籍”。打开上级也能看到子笔记本里的记录。')}</p>
            )}
            {editing && editing.length <= 38 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  change('')
                  rename(editing + '/')
                  requestAnimationFrame(() => {
                    const field = document.querySelector<HTMLInputElement>(
                      'dialog[open] input[data-ui-label="笔记本名称"]',
                    )
                    field?.focus()
                    field?.setSelectionRange(editing.length + 1, editing.length + 1)
                  })
                }}
              >
                <FolderPlus />
                {uiText('新建子笔记本')}
              </button>
            )}
            {editing && (
              <button type="button" disabled={busy} className="nt-danger" onClick={() => remove(true)}>
                <Trash2 />
                {uiText('移除笔记本')}
              </button>
            )}
          </form>
        )}
        {problem && <p role="alert">{problem}</p>}
      </Drawer>
    )
  return (
    <Drawer title={uiText('笔记本')} short kind="notebook" close={close}>
      <div className="nt-lines nt-index">
        <button onClick={() => change('')}>
          <FolderPlus />
          {uiText('新建笔记本')}
        </button>
        {rows.map(([folder, count]) => (
          <div key={folder} className="nt-pair">
            <button
              aria-label={folder}
              style={{ paddingInlineStart: Math.min(5, folder.split('/').length - 1) * 18 }}
              aria-pressed={scope === 'folder:' + folder}
              onClick={() => enter(`folder:${folder}`)}
            >
              <Folder />
              <span className="cut">{folder.split('/').at(-1) || folder}</span>
              <small>{count}</small>
            </button>
            <button aria-label={uiText('编辑笔记本「') + folder + '」'} onClick={() => change(folder)}>
              <Ellipsis />
            </button>
          </div>
        ))}
        <button aria-pressed={scope === 'folder:'} onClick={() => enter('folder:')}>
          <Inbox />
          {uiText('未归类')}<small>{all.filter((e) => !e.mark.folder).length}</small>
        </button>
        <h3>{uiText('智能笔记本')}</h3>
        <button onClick={() => setRule({ name: '', query: '', types: [] })}>
          <FolderCog />
          {uiText('新建智能笔记本')}
        </button>
        {rules.map((r) => (
          <div key={r.name} className="nt-pair">
            <button
              aria-pressed={scope === 'rule:' + r.name}
              onClick={() => enter(('rule:' + r.name) as Scope)}
            >
              <FolderCog />
              <span className="cut">{r.name}</span>
              <small>{smartMatches(all, books, r).length}</small>
            </button>
            <button aria-label={uiText('编辑智能笔记本「') + r.name + '」'} onClick={() => setRule(r)}>
              <Ellipsis />
            </button>
          </div>
        ))}
        <h3>{uiText('智能筛选')}</h3>
        {(
          [
            ['linked', '有关联', Link2],
            ['recent', '近七天编辑', CalendarDays],
          ] as const
        ).map(([id, label, Icon]) => (
          <button key={id} aria-pressed={scope === id} onClick={() => enter(id)}>
            <Icon />
            {uiText(label)}
            <small>{smartMatches(all, books, { name: '', query: '', types: [id] }).length}</small>
          </button>
        ))}
        {smart.map(([id, label, Icon]) => (
          <button aria-pressed={scope === id} key={id} onClick={() => enter(id)}>
            <Icon />
            {uiText(label)}
            <small>{id === 'trash' ? removed : all.filter((e) => inScope(e.mark, id)).length}</small>
          </button>
        ))}
      </div>
    </Drawer>
  )
}

type Toolbar = ScopePicker & {
  mode: SortMode
  sort: (mode: SortMode) => void
  brief: boolean
  toggleBrief: () => void
  gallery: boolean
  toggleGallery: () => void
  selecting: boolean
  entries: Entry[]
  chosen: Entry[]
  select: (s: Set<string> | null) => void
  review: () => void
  share: () => void
  network: () => void
}

export function NotebookTools(props: Toolbar) {
  const { scope, mode, sort, brief, toggleBrief, selecting, select, entries, chosen, review, share } = props
  const [view, setView] = useState<'folders' | 'options'>()
  const close = () => setView(undefined)
  const hasSelection = entries.length > 0 && chosen.length === entries.length
  const trash = scope === 'trash'
  return (
    <>
      {selecting ? (
        <div className="nt-commands nt-select">
          <button onClick={() => select(null)}>{uiText('取消')}</button>
          <strong aria-live="polite">{uiText('已选')} {chosen.length} {uiText('条')}</strong>
          <button onClick={() => select(new Set(hasSelection ? [] : entries.map((e) => e.key)))}>
            {hasSelection ? uiText('取消全选') : uiText('全选')}
          </button>
        </div>
      ) : (
        <div className="nt-commands">
          {scope !== 'all' && (
            <button className="nt-back" aria-label={uiText('清除笔记筛选')} onClick={() => props.choose('all')}>
              <ArrowLeft />
              {uiText('全部')}
            </button>
          )}
          <button
            className="nt-folders"
            aria-label={uiText('笔记本与筛选')}
            aria-haspopup="dialog"
            onClick={() => setView('folders')}
          >
            {scope === 'all' && <Folder />}
            <span className="cut">{scope === 'all' ? uiText('笔记本') : scopeName(scope)}</span>
            <ChevronDown />
          </button>
          {scope === 'all' && props.all.length > 0 && (
            <>
              <button aria-label={uiText('未完成待办')} onClick={() => props.choose('task')}>
                {uiText('待办')}
              </button>
              {props.all.some(({ mark }) => inScope(mark, 'pen')) && (
                <button aria-label={uiText('手写筛选')} onClick={() => props.choose('pen')}>
                  {uiText('手写')}
                </button>
              )}
            </>
          )}
          {scope === 'all' && !props.all.length && props.removed > 0 && (
            <button onClick={() => props.choose('trash')}>
              <Trash2 />
              {uiText('最近删除')} {props.removed}
            </button>
          )}
          {entries.length > 0 && (
            <>
              {trash ? (
                <button onClick={toggleBrief}>{brief ? uiText('详情') : uiText('简略')}</button>
              ) : (
                <button
                  className="nt-order"
                  aria-label={uiText('排序与更多操作')}
                  aria-haspopup="dialog"
                  onClick={() => setView('options')}
                >
                  <ArrowUpDown />
                  {uiText('整理')}
                </button>
              )}
              <button onClick={() => select(new Set())}>{uiText('多选')}</button>
            </>
          )}
        </div>
      )}
      {view === 'folders' && <Notebooks {...props} close={close} />}
      {view === 'options' && (
        <Drawer kind="notebook" short title={uiText('整理笔记')} close={close}>
          <div className="nt-lines">
            {!trash && (
              <>
                <button
                  type="button"
                  disabled={!props.all.length}
                  onClick={() => {
                    props.network()
                    close()
                  }}
                >
                  <Link2 />
                  {uiText('笔记图谱')}
                </button>
                <h3>{uiText('排序方式')}</h3>
                {(Object.keys(sortNames) as SortMode[]).map((m) => (
                  <button
                    key={m}
                    aria-pressed={m === mode}
                    onClick={() => {
                      sort(m)
                      close()
                    }}
                  >
                    {uiText(sortNames[m])}
                    {m === mode && <Check className="nt-check" />}
                  </button>
                ))}
              </>
            )}
            <h3>{uiText('显示与整理')}</h3>
            {scope !== 'task' && (
              <button
                onClick={() => {
                  props.toggleGallery()
                  close()
                }}
              >
                {props.gallery ? <List /> : <Grid2x2 />}
                {props.gallery ? uiText('切换到列表') : uiText('切换到缩略图')}
              </button>
            )}
            {(!props.gallery || scope === 'task') && (
              <button
                onClick={() => {
                  toggleBrief()
                  close()
                }}
              >
                <ListFilter />
                {brief ? uiText('显示完整预览') : uiText('仅显示标题和摘要')}
              </button>
            )}
            {!trash && (
              <>
                <button
                  onClick={() => {
                    review()
                    close()
                  }}
                  disabled={!chosen.some(hasCard)}
                >
                  <Layers />
                  {uiText('复习笔记')}<small>{chosen.filter(hasCard).length}</small>
                </button>
                <button
                  onClick={() => {
                    share()
                    close()
                  }}
                  disabled={!chosen.length}
                >
                  <Share />
                  {uiText('导出笔记')}<small>{chosen.length}</small>
                </button>
              </>
            )}
          </div>
        </Drawer>
      )}
    </>
  )
}

type Actions = Shelf & {
  initial?: 'move' | 'remove'
  entry: Entry
  close: () => void
  edit: () => void
  open: () => void
  share: () => void
  run: (operation: Operation) => Promise<void>
}
export function NoteActions({ initial, entry, books, update, close, edit, open, share, run }: Actions) {
  const [view, setView] = useState<'move' | 'remove' | undefined>(initial)
  const { book, mark } = entry
  const free = book.id === notebook.id
  const [busy, wait] = useState(false)
  const [warning, report] = useState('')
  const text = [mark.quote, mark.note].filter(Boolean).join('\n\n')
  async function perform(action: () => Promise<void>) {
    if (busy) return
    wait(true)
    report('')
    try {
      await action()
      close()
    } catch (e) {
      report(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  function copy() {
    // An independent note must not lose its contents when the source book is removed.
    const note = free
      ? mark.note
      : [
          mark.note,
          mark.quote ? '> ' + mark.quote.replaceAll('\n', '\n> ') : '',
          '《' + book.title + '》 · ' + mark.label,
        ]
          .filter(Boolean)
          .join('\n\n')
    const copy: Mark = free
      ? { ...mark, pinned: false, modifiedAt: undefined }
      : {
          id: 0,
          at: { chapter: 0, ratio: 0, percent: 0 },
          quote: '',
          note,
          folder: mark.folder,
          photos: mark.photos,
          photoLines: mark.photoLines,
          photoSizes: mark.photoSizes,
          hasTitle: false,
          ink: mark.ink,
          sheets: mark.sheets,
          color: mark.color,
          label: noteTitle(note, !!mark.ink?.length, mark.photos),
          links: [{ bookId: book.id, id: mark.id }],
        }
    return perform(async () => update(await appendMark(notebook, copy)))
  }
  if (view === 'move')
    return (
      <FolderSheet
        books={books}
        value={mark.folder}
        change={(folder) => perform(() => run({ kind: 'folder', folder }))}
        close={() => (initial === 'move' ? close() : setView(undefined))}
      />
    )
  return (
    <Drawer
      kind="notebook"
      short
      title={view === 'remove' ? uiText('移至最近删除？') : uiText('笔记操作')}
      back={view ? () => (initial ? close() : setView(undefined)) : undefined}
      close={close}
    >
      <div className="nt-lines">
        <strong className="nt-note-name cut">{free ? mark.label : book.title + ' · ' + mark.label}</strong>
        {view === 'remove' ? (
          <>
            <p>{uiText('之后可以在「笔记本」的「最近删除」中恢复。')}</p>
            <button
              disabled={busy}
              className="nt-danger"
              onClick={() => perform(() => run({ kind: 'trash' }))}
            >
              <Trash2 />
              {uiText('确认删除')}
            </button>
            <button onClick={() => (initial ? close() : setView(undefined))}>{uiText('取消')}</button>
          </>
        ) : (
          <>
            <button
              onClick={() => {
                close()
                edit()
              }}
            >
              <SquarePen />
              {uiText('编辑笔记')}
            </button>
            {!free && (
              <button
                onClick={() => {
                  close()
                  open()
                }}
              >
                <BookOpen />
                {uiText('回到原文')}
                <ChevronRight />
              </button>
            )}
            <button disabled={busy} onClick={() => perform(() => run({ kind: 'pin', pinned: !mark.pinned }))}>
              {mark.pinned ? <PinOff /> : <Pin />}
              {mark.pinned ? uiText('取消置顶') : uiText('置顶笔记')}
            </button>
            <button disabled={busy} onClick={() => setView('move')}>
              <FolderInput />
              {uiText('移到笔记本')}<small className="cut">{mark.folder || uiText('未归类')}</small>
            </button>
            {text && (
              <button
                disabled={busy}
                onClick={() =>
                  perform(async () => {
                    if (!navigator.clipboard) throw Error('本机不支持剪贴板。')
                    await navigator.clipboard.writeText(text)
                  })
                }
              >
                <Clipboard />
                {uiText('复制文字')}
              </button>
            )}
            <button disabled={busy} onClick={copy}>
              <Copy />
              {free ? uiText('创建副本') : uiText('另存为随手记')}
            </button>
            <button
              disabled={busy}
              onClick={() => {
                share()
                close()
              }}
            >
              <Share />
              {uiText('导出笔记')}
            </button>
            <button disabled={busy} className="nt-danger" onClick={() => setView('remove')}>
              <Trash2 />
              {uiText('删除笔记')}
            </button>
          </>
        )}
        {warning && <p role="alert">{uiText(warning)}</p>}
      </div>
    </Drawer>
  )
}
