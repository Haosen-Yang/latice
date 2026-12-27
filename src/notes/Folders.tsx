import { uiText } from '../i18n'
import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  ChevronDown,
  Folder,
  FolderInput,
  FolderPlus,
  Image,
  Inbox,
  ListChecks,
  PenLine,
  Pin,
  PinOff,
  RotateCcw,
  Trash2,
  Layers3,
  Share,
  Layers,
} from 'lucide-react'
import { Drawer } from '../Panels'
import { android } from '../android'
import { savedFolders, rememberFolder, includesFolder, folderPath, validName } from './folder-data'
import { type Book, type Mark } from '../library'
import type { Entry } from './review'
import { taskCounts } from './writingText'
import type { Operation } from './organize'

export function names(books: Book[]) {
  const sort = new Intl.Collator('zh-CN', { numeric: true })
  const names = new Map<string, number>()
  if (android) for (const folder of savedFolders()) for (const f of folderPath(folder)) names.set(f, 0)
  for (const b of books)
    for (const m of b.marks || []) {
      const name = m.folder || ''
      for (const f of android && name ? folderPath(name) : [name]) names.set(f, (names.get(f) || 0) + 1)
    }
  return Array.from(names).sort(([a], [b]) => {
    const left = a.split('/'),
      right = b.split('/')
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
      const compare = sort.compare(left[i], right[i])
      if (compare) return compare
    }
    return left.length - right.length
  })
}

function panel(content: ReactNode) {
  return createPortal(
    <div
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => e.stopPropagation()}
    >
      {content}
    </div>,
    document.body,
  )
}

type Picker = { books: Book[]; value?: string; change: (value?: string) => void }
export function FolderPicker(props: Picker) {
  const [shown, show] = useState(false)
  return (
    <>
      <button
        type="button"
        title={props.value || uiText('选择笔记本')}
        aria-label={uiText('选择笔记本')}
        aria-haspopup="dialog"
        aria-pressed={!!props.value}
        onClick={() => show(true)}
      >
        <Folder size={20} fill={props.value ? 'currentColor' : 'none'} />
      </button>
      {shown && <FolderSheet {...props} close={() => show(false)} />}
    </>
  )
}
export function FolderSheet({ books, value, change, close }: Picker & { close: () => void }) {
  const [name, setName] = useState('')
  const rows = names(books).filter(([n]) => n)
  if (value && !rows.some(([n]) => n === value)) rows.unshift([value, 0])
  function pick(name: string) {
    if (android && name) rememberFolder(name)
    change(name || undefined)
    close()
  }
  return panel(
    <Drawer title={uiText('选择笔记本')} short kind="note-folders" close={close}>
      <form
        className="nb-create"
        onSubmit={(e) => {
          e.preventDefault()
          if (validName(name.trim())) pick(name.trim())
        }}
      >
        <FolderPlus size={21} />
        <input
          aria-label={uiText('新笔记本名称')}
          placeholder={uiText('新建笔记本')}
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" disabled={!validName(name.trim())}>
          {uiText('使用')}
        </button>
      </form>
      <div className="nb-rows">
        {[['', 0] as [string, number], ...rows].map(([n]) => (
          <button type="button" key={n} onClick={() => pick(n)}>
            {n ? <Folder /> : <Inbox />}
            <span className="cut">{n || uiText('未归类')}</span>
            {n === (value || '') && <Check />}
          </button>
        ))}
      </div>
      <p className="nb-caption">{uiText('用 / 创建子笔记本，如“读书/古籍”。移动会保留原文位置。')}</p>
    </Drawer>,
  )
}

export type Scope =
  | 'all'
  | 'pin'
  | 'task'
  | 'photo'
  | 'pen'
  | 'trash'
  | 'linked'
  | 'recent'
  | `rule:${string}`
  | `folder:${string}`
export function inScope(m: Mark, scope: Scope) {
  switch (scope) {
    case 'all':
    case 'trash':
      return true
    case 'pin':
      return !!m.pinned
    case 'task': {
      const { total, done } = taskCounts(m.note)
      return done < total
    }
    case 'photo':
      return !!(m.photos?.length || m.sheets?.some((s) => s.photo))
    case 'pen':
      return !!m.ink?.length || !!m.sheets?.some((s) => s.transcript)
    default:
      return android ? includesFolder(m.folder, scope.slice(7)) : (m.folder || '') === scope.slice(7)
  }
}
export const smart = [
  ['all', '所有记录', Layers3],
  ['pin', '已置顶', Pin],
  ['task', '未完成待办', ListChecks],
  ['photo', '含图片', Image],
  ['pen', '含手写', PenLine],
  ['trash', '最近删除', Trash2],
] as const
export function scopeName(scope: Scope) {
  if (scope === 'linked') return uiText('有关联')
  if (scope === 'recent') return uiText('近七天编辑')
  if (scope.startsWith('rule:')) return scope.slice(5)
  if (scope.startsWith('folder:')) return scope.slice(7) || uiText('未归类')
  return uiText(smart.find(([id]) => scope === id)?.[1] || '未归类')
}
export function FolderNav({
  scope,
  choose,
  books,
  all,
  removed,
}: {
  scope: Scope
  choose: (s: Scope) => void
  books: Book[]
  all: Entry[]
  removed: number
}) {
  const [shown, show] = useState(false)
  function row(id: Scope, label: string, count: number, Icon: typeof Folder) {
    return (
      <button
        key={id}
        type="button"
        aria-pressed={id === scope}
        onClick={() => {
          choose(id === scope ? 'all' : id)
          show(false)
        }}
      >
        <Icon size={20} />
        <span className="cut">{label}</span>
        <small>{count}</small>
      </button>
    )
  }
  const list = (
    <>
      <div className="nb-rows nb-smart">
        {smart.map(([id, label, Icon]) =>
          id === 'trash' && !removed
            ? null
            : row(id, uiText(label), id === 'trash' ? removed : all.filter((e) => inScope(e.mark, id)).length, Icon),
        )}
      </div>
      {!!all.length && <h4>{uiText('笔记本')}</h4>}
      <div className="nb-rows">
        {names(books).map(([name, count]) =>
          row(`folder:${name}`, name || uiText('未归类'), count, name ? Folder : Inbox),
        )}
      </div>
      <p className="nb-caption">{uiText('写笔记时轻点文件夹图标，或多选后一起移动。')}</p>
    </>
  )
  return (
    <>
      <nav className="nb-side" aria-label={uiText('笔记本与筛选')}>
        {list}
      </nav>
      <button
        className="nb-browse"
        type="button"
        aria-label={uiText('笔记本与筛选')}
        aria-haspopup="dialog"
        onClick={() => show(true)}
      >
        <Folder size={19} />
        <span className="cut">{scope === 'all' ? uiText('笔记本与筛选') : scopeName(scope)}</span>
        <ChevronDown size={14} />
      </button>
      {shown &&
        panel(
          <Drawer kind="note-folders" short title={uiText('笔记本与筛选')} close={() => show(false)}>
            {list}
          </Drawer>,
        )}
    </>
  )
}

export function Batch({
  books,
  chosen,
  trash,
  run,
  busy,
  share,
  review,
}: {
  books: Book[]
  chosen: Entry[]
  trash: boolean
  run: (action: Operation) => void
  busy: boolean
  share?: () => void
  review?: () => void
}) {
  const [mode, setMode] = useState<'move' | 'confirm'>()
  const pinned = !!chosen.length && chosen.every((e) => e.mark.pinned)
  const disabled = busy || !chosen.length
  const common = chosen.every((e) => e.mark.folder === chosen[0].mark.folder)
    ? chosen[0]?.mark.folder
    : undefined
  return (
    <div className="nb-batch" role="group" aria-label={uiText('整理所选记录')}>
      {!share && <span>{uiText('已选')} {chosen.length} {uiText('条')}</span>}
      {!trash && share && (
        <button disabled={disabled} onClick={share}>
          <Share />
          {uiText('导出')}
        </button>
      )}
      {!trash && share && (
        <button disabled={disabled || !review} onClick={review}>
          <Layers />
          {uiText('复习')}
        </button>
      )}
      {trash ? (
        <button disabled={disabled} onClick={() => run({ kind: 'restore' })}>
          <RotateCcw />
          {uiText('恢复')}
        </button>
      ) : (
        <>
          <button disabled={disabled} onClick={() => setMode('move')}>
            <FolderInput />
            {uiText('移动')}
          </button>
          <button disabled={disabled} onClick={() => run({ kind: 'pin', pinned: !pinned })}>
            {pinned ? <PinOff /> : <Pin />}
            {pinned ? uiText('取消置顶') : uiText('置顶')}
          </button>
        </>
      )}
      <button className="nb-warning" disabled={disabled} onClick={() => setMode('confirm')}>
        <Trash2 />
        {trash ? uiText('永久删除') : uiText('删除')}
      </button>
      {mode === 'move' && (
        <FolderSheet
          books={books}
          value={common}
          change={(folder) => run({ kind: 'folder', folder })}
          close={() => setMode(undefined)}
        />
      )}
      {mode === 'confirm' &&
        panel(
          <Drawer
            title={trash ? uiText('永久删除所选记录？') : uiText('移至最近删除？')}
            short
            kind="note-folders"
            close={() => setMode(undefined)}
          >
            <p className="nb-caption">
              {trash
                ? uiText('所选的 ') + chosen.length + uiText(' 条记录和其中的附件将从本机永久移除，无法撤销。')
                : uiText('这 ') + chosen.length + uiText(' 条记录可以在「最近删除」中恢复。')}
            </p>
            <div className="nb-rows">
              <button
                disabled={disabled}
                className="nb-warning"
                onClick={() => {
                  setMode(undefined)
                  run({ kind: trash ? 'purge' : 'trash' })
                }}
              >
                <Trash2 />
                {trash ? uiText('确认永久删除') : uiText('确认删除')}
              </button>
              <button onClick={() => setMode(undefined)}>{uiText('取消')}</button>
            </div>
          </Drawer>,
        )}
    </div>
  )
}
