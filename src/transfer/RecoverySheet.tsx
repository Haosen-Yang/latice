import { uiText, interfaceLocale } from '../i18n'
import { useEffect, useState } from 'react'
import {
  ChevronRight,
  Check,
  CheckCircle,
  Clock3,
  Circle,
  HardDrive,
  History,
  Plus,
  Trash2,
} from 'lucide-react'
import { Drawer } from '../Drawer'
import { listBooks, notebook, errorMessage, type Book, type Mark } from '../library'
import { useSync } from '../sync'
import { reconcile, linkedRecords } from './mark-plan'
import { DamagedSnapshot, snapshots, readSnapshot, removeSnapshot } from './recovery'
import {
  enableSnapshots,
  snapshotEnabled,
  snapshotError,
  snapshotRunning,
  saveSnapshot,
} from './recovery-run'
import { restoreOrganizer } from './organizer'
import { restoreLibrary } from './restore'
import './recovery.css'

const stamp = (at: number) =>
  new Date(at).toLocaleString(interfaceLocale(), {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
const size = (n: number) =>
  n > 1024 * 1024 ? (n / (1024 * 1024)).toFixed(1) + ' MB' : Math.ceil(n / 1024) + ' KB'
const title = (mark: Mark) =>
  mark.note.trim() ||
  mark.quote.trim() ||
  mark.sheets?.find((s) => s.transcript?.trim())?.transcript?.trim() ||
  (mark.ink?.length ? '手写笔记' : mark.photos?.length ? '图片笔记' : '书签')
type Point = Awaited<ReturnType<typeof snapshots>>['rows'][number]
async function preview(point: Point) {
  const [loaded, books] = await Promise.all([readSnapshot(point.at), listBooks()])
  if (!books.some((b) => b.id === notebook.id)) books.push(notebook)
  const notes = reconcile(loaded.groups, books, 'rescue')
  const organizer = restoreOrganizer(loaded.organizer)
  return { point, notes, organizer, books, positions: loaded.positions }
}
type Preview = Awaited<ReturnType<typeof preview>>
export default function RecoverySheet({
  close,
  back,
  adopt,
}: {
  close: () => void
  back: () => void
  adopt: (books: Book[]) => void
}) {
  const { entries } = useSync()
  const [data, show] = useState<Awaited<ReturnType<typeof snapshots>>>()
  const [enabled, toggle] = useState(snapshotEnabled)
  const [current, select] = useState<Preview>()
  const [excluded, skip] = useState(new Set<string>())
  const [position, progress] = useState(true)
  const [folders, includeFolders] = useState(true)
  const [confirm, ask] = useState<'remove' | 'clear' | 'restore'>()
  const [damaged, damage] = useState<number>()
  const [busy, wait] = useState('')
  const [running, run] = useState(snapshotRunning)
  const [error, fail] = useState(snapshotError)
  const [message, report] = useState('')
  const [expand, more] = useState(false)
  const [filter, search] = useState('')
  const [limit, extend] = useState(30)
  const blocked = !!busy || running
  const rows = data?.rows || []
  const fresh = current
    ? Array.from(current.positions.keys()).filter(
        (id) => !entries[id] && current.books.some((b) => b.id === id),
      )
    : []
  useEffect(() => {
    let live = true
    const refresh = () => {
      run(snapshotRunning())
      const err = snapshotError()
      if (err) fail(err)
      void snapshots().then(
        (data) => {
          if (live) show(data)
        },
        () => {
          if (live) fail('无法读取本机快照，请检查存储空间。')
        },
      )
    }
    refresh()
    window.addEventListener('latice-snapshot-change', refresh)
    return () => {
      live = false
      window.removeEventListener('latice-snapshot-change', refresh)
    }
  }, [])
  function reset() {
    select(undefined)
    ask(undefined)
    search('')
    skip(new Set())
    includeFolders(true)
    progress(true)
    extend(30)
  }
  function previous() {
    if (busy) return
    fail('')
    report('')
    if (confirm) ask(undefined)
    else if (current) reset()
    else back()
  }
  async function act(caption: string, job: () => Promise<void>) {
    if (blocked) return
    wait(caption)
    fail('')
    report('')
    try {
      await job()
      damage(undefined)
      show(await snapshots())
    } catch (e) {
      damage(e instanceof DamagedSnapshot ? e.at : undefined)
      fail(errorMessage(e))
      ask(undefined)
    } finally {
      wait('')
      run(snapshotRunning())
    }
  }
  const selected = current ? current.notes.total - excluded.size : 0
  const linked = current ? linkedRecords(current.notes.changes, excluded) : new Set<string>()
  const canApply = selected || (fresh.length && position) || (current?.organizer && folders)
  async function restore() {
    if (!current || !canApply) return
    const additions = current.books
      .map((book) => {
        const marks = (current.notes.changes.get(book.id) || [])
          .filter((m) => !excluded.has(book.id + '#' + m.id))
          .map((mark) => {
            if (!mark.links?.some((ref) => excluded.has(ref.bookId + '#' + ref.id))) return mark
            return { ...mark, links: mark.links.filter((ref) => !excluded.has(ref.bookId + '#' + ref.id)) }
          })
        return {
          book: { ...book, marks },
          addedMarks: marks.length,
          existed: true,
          progress: position && fresh.includes(book.id) ? current.positions.get(book.id) : undefined,
        }
      })
      .filter((row) => row.addedMarks || row.progress)
    const result = await restoreLibrary(additions, folders ? current.organizer : undefined)
    adopt(result.books)
    reset()
    report(
      '已恢复 ' +
        result.notes +
        ' 条记录、' +
        result.positions +
        ' 个阅读进度' +
        (result.foldersChanged ? '，已合并笔记本。' : '。'),
    )
  }
  const options = current
    ? [...current.notes.changes].flatMap(([id, notes]) => {
        const book = current.books.find((b) => b.id === id)!
        return notes.map((mark) => ({ key: id + '#' + mark.id, mark, book }))
      })
    : []
  const query = filter.trim().toLowerCase()
  const matching = query
    ? options.filter(
        ({ book, mark }) =>
          [mark.note, mark.label, book.title, mark.quote, mark.folder].some((text) =>
            text?.toLowerCase().includes(query),
          ) ||
          mark.sheets?.some(
            (sheet) =>
              sheet.transcript?.toLowerCase().includes(query) ||
              sheet.views?.some((view) => view.name.toLowerCase().includes(query)),
          ) ||
          mark.ink?.some((line) => line.text?.toLowerCase().includes(query)),
      )
    : options
  const flag = (on: boolean) => (on ? <CheckCircle className="rc-selected" /> : <Circle />)
  const details =
    confirm === 'restore' ? '确认恢复' : confirm ? '删除快照' : current ? '恢复预览' : '本机快照'
  return (
    <Drawer
      key={details}
      title={details}
      back={previous}
      close={busy ? () => {} : close}
      done
      kind="cloud-progress"
    >
      <div className="dav rc">
        {!!busy && (
          <p role="status" className="hint">
            {busy}
          </p>
        )}
        {!busy && message && (
          <p role="status" className="rc-success">
            <Check />
            {uiText(message)}
          </p>
        )}
        {!!error && <p role="alert">{uiText(error)}</p>}
        {!confirm && !current && !!damaged && (
          <button className="dav-row dav-red" disabled={blocked} onClick={() => ask('remove')}>
            <Trash2 />
            {uiText('移除损坏的快照')}
          </button>
        )}
        {confirm ? (
          <>
            {confirm === 'restore' ? (
              <>
                <h3>{stamp(current!.point.at)}</h3>
                <p>
                  {uiText('将恢复')} {selected} {uiText('条记录和')} {position ? fresh.length : 0} {uiText('个缺少的进度。')}
                  {folders && current?.organizer ? uiText('同时合并笔记本与智能规则。') : ''}
                  {!!linked.size && uiText('指向未选记录的关联不会恢复。')}
                </p>
                <p className="hint">
                  {uiText('保留现有笔记和进度。冲突与已删除的记录将另存，不改动回收站。已开启自动同步的内容会随下一次同步上传。')}
                </p>
                <button
                  className="primary full"
                  disabled={blocked}
                  onClick={() => void act('正在恢复…', restore)}
                >
                  {uiText('确认恢复到本机')}
                </button>
              </>
            ) : (
              <>
                <h3>{confirm === 'clear' ? uiText('清空全部快照？') : uiText('移除这份快照？')}</h3>
                <p className="hint">
                  {uiText('只删除本机的')}
                  {confirm === 'clear' ? uiText('历史快照') : stamp(current?.point.at ?? damaged!) + uiText('快照')}
                  {uiText('。当前笔记、书籍和网盘文件会保留。此操作无法撤销。')}
                </p>
                <button
                  className="dav-row dav-red"
                  disabled={blocked}
                  onClick={() =>
                    void act('正在移除…', async () => {
                      const at = current?.point.at ?? damaged
                      if (confirm !== 'clear' && !at) throw Error('请重新选择快照。')
                      await removeSnapshot(confirm === 'clear' ? undefined : at)
                      reset()
                      report('已移除快照')
                    })
                  }
                >
                  {confirm === 'clear' ? uiText('确认清空全部快照') : uiText('确认移除快照')}
                </button>
              </>
            )}
            <button className="dav-row" disabled={blocked} onClick={() => ask(undefined)}>
              {uiText('取消')}
            </button>
          </>
        ) : current ? (
          <>
            <div className="rc-date">{stamp(current.point.at)}</div>
            <p className="hint">
              {uiText('已核对快照完整性。可找回')} {current.notes.total} {uiText('条，已有')} {current.notes.duplicates} {uiText('条。')}
              {!!current.notes.copies.size && uiText('其中 ') + current.notes.copies.size + uiText(' 条将另存副本。')}
            </p>
            {!!current.notes.missing.length && (
              <p className="hint">
                {uiText('请先重新导入《')}{current.notes.missing.slice(0, 3).join('》《')}》
                {current.notes.missing.length > 3 ? uiText('等 ') + current.notes.missing.length + uiText(' 本书') : ''}
                {uiText('，再恢复对应笔记。')}
              </p>
            )}
            {current.organizer && (
              <button className="dav-row" aria-pressed={folders} onClick={() => includeFolders(!folders)}>
                <span>
                  {uiText('笔记本与智能规则')}
                  <small>
                    {current.organizer.folders} {uiText('个笔记本 ·')} {current.organizer.rules} {uiText('条规则')}
                  </small>
                </span>
                {flag(folders)}
              </button>
            )}
            {!!fresh.length && (
              <button className="dav-row" aria-pressed={position} onClick={() => progress(!position)}>
                <span>
                  {uiText('补回阅读进度')}<small>{fresh.length} {uiText('本 · 只补缺少的位置')}</small>
                </span>
                {flag(position)}
              </button>
            )}
            {!!options.length && (
              <>
                <div className="rc-search">
                  <strong>{uiText('已选')} {selected} {uiText('条')}</strong>
                  <button
                    onClick={() => skip(excluded.size ? new Set() : new Set(options.map((x) => x.key)))}
                  >
                    {excluded.size ? uiText('全选') : uiText('取消全选')}
                  </button>
                </div>
                {!!linked.size && (
                  <button
                    type="button"
                    className="dav-row"
                    onClick={() => {
                      const next = new Set(excluded)
                      for (const key of linked) next.delete(key)
                      skip(next)
                    }}
                  >
                    <span>
                      {uiText('一并选中')} {linked.size} {uiText('条关联记录')}<small>{uiText('避免恢复后缺少笔记间的链接')}</small>
                    </span>
                  </button>
                )}
                {options.length > 6 && (
                  <input
                    type="search"
                    aria-label={uiText('搜索快照')}
                    value={filter}
                    onChange={(e) => {
                      search(e.target.value)
                      extend(30)
                    }}
                    placeholder={uiText('搜索书名或笔记')}
                  />
                )}
                {matching.slice(0, limit).map(({ mark, key, book }) => (
                  <button
                    key={key}
                    className="dav-row"
                    aria-pressed={!excluded.has(key)}
                    onClick={() => {
                      const next = new Set(excluded)
                      if (next.has(key)) next.delete(key)
                      else next.add(key)
                      skip(next)
                    }}
                  >
                    <span>
                      <span className="rc-note">{title(mark).slice(0, 100)}</span>
                      <small>
                        {current.notes.copies.has(key) ? uiText('另存副本 · ') : ''}
                        {book.title} · {mark.label || uiText('未命名')}
                      </small>
                    </span>
                    {flag(!excluded.has(key))}
                  </button>
                ))}
                {matching.length > limit && (
                  <button className="dav-row" onClick={() => extend(limit + 30)}>
                    {uiText('显示更多')}
                  </button>
                )}
                {!matching.length && <p className="hint">{uiText('没有找到相关记录。')}</p>}
              </>
            )}
            {current.positions.size > fresh.length && <p className="hint">{uiText('已有阅读进度保持不变。')}</p>}
            <button className="dav-row dav-red" disabled={blocked} onClick={() => ask('remove')}>
              <Trash2 />
              {uiText('移除此快照')}
            </button>
            {canApply && (
              <div className="rc-confirm">
                <button className="primary full" disabled={blocked} onClick={() => ask('restore')}>
                  {uiText('恢复所选内容')}
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <button
              className="dav-row"
              disabled={blocked}
              role="switch"
              aria-checked={enabled}
              onClick={() => {
                try {
                  enableSnapshots(!enabled)
                  toggle(!enabled)
                } catch {
                  fail('无法更改自动快照设置。')
                }
              }}
            >
              <History />
              <span>{uiText('自动保存快照')}</span>
              <i className="rc-switch" />
            </button>
            <p className="hint">{uiText('保存笔记、书签、笔记本与阅读进度。仅存在这台设备，也能找回曾经删除的笔记。')}</p>
            <button
              className="dav-row"
              disabled={blocked}
              onClick={() =>
                void act('正在保存快照…', async () => {
                  const result = await saveSnapshot(true)
                  report(result === 'empty' ? '还没有可保存的内容。' : '已保存本机快照')
                })
              }
            >
              <Plus />
              {uiText('立即保存快照')}
            </button>
            {running && !busy && (
              <p className="hint" role="status">
                {uiText('正在后台保存…')}
              </p>
            )}
            <div className="rc-search">
              <strong>{uiText('恢复记录')}</strong>
              {!!data && (
                <span>
                  <HardDrive size={15} />
                  {size(data.size)}
                </span>
              )}
            </div>
            {data && !rows.length && <p className="hint">{uiText('保存第一份快照后，就可以在这里预览和恢复。')}</p>}
            {rows.slice(0, expand ? 32 : 5).map((point) => (
              <button
                key={point.at}
                className="dav-row"
                disabled={blocked}
                onClick={() => void act('正在核对快照…', async () => select(await preview(point)))}
              >
                <Clock3 />
                <span>
                  {stamp(point.at)}
                  <small>
                    {point.damaged ? (
                      uiText('目录损坏 · 点按检查')
                    ) : (
                      <>
                        {point.manual ? uiText('手动') : uiText('自动')} · {point.notes} {uiText('条记录 ·')} {point.positions} {uiText('个进度')}
                      </>
                    )}
                  </small>
                </span>
                <ChevronRight />
              </button>
            ))}
            {rows.length > 5 && (
              <button className="dav-row" onClick={() => more(!expand)}>
                {expand ? uiText('收起') : uiText('查看全部 ') + rows.length + uiText(' 份快照')}
              </button>
            )}
            <p className="hint">
              {uiText('相同内容共用存储。最多保留 32 份，合计 192 MiB 以内，优先保留近期的手动快照。快照不含原书，卸载时会丢失。换机前请另行导出。')}
            </p>
            {!!rows.length && (
              <button className="dav-row dav-red" disabled={blocked} onClick={() => ask('clear')}>
                {uiText('清空本机快照')}
              </button>
            )}
          </>
        )}
      </div>
    </Drawer>
  )
}
