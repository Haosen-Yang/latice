import { uiText } from '../i18n'
import { Search } from 'lucide-react'
import { Cover } from '../BookCover'
import { useRef, useState, useEffect, useMemo } from 'react'
import { bookLookup } from '../book-filters'
import { CheckCircle2, Circle, Download, FileUp, LoaderCircle } from 'lucide-react'
import { Drawer } from '../Panels'
import { saveFile } from '../harmony/platform'
import { errorMessage, notebook, type Book } from '../library'
import { useSync } from '../sync'
import { exportLibrary, inspectLibrary, type Incoming } from './package'
import { restoreLibrary } from './restore'
import './transfer.css'

type Props = {
  receive?: boolean
  books: Book[]
  back?: () => void
  close: () => void
  adopt: (changes: Book[]) => void
}

export function Transfer({ receive, books, close, adopt, back }: Props) {
  const { entries } = useSync()
  const [importing, mode] = useState(!!receive)
  const [selection, select] = useState(new Set<string>())
  const [term, search] = useState('')
  const [limit, extend] = useState(36)
  const [rows, preview] = useState<Incoming[]>()
  const [busy, wait] = useState('')
  const [error, report] = useState('')
  const [result, tell] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const candidates = useMemo(
    () => books.filter((b) => b.id !== notebook.id || b.marks?.length).sort((a, b) => b.added - a.added),
    [books],
  )
  const visible = useMemo(() => candidates.filter(bookLookup(term)), [candidates, term])
  const picked = candidates.filter((b) => selection.has(b.id))
  const all = visible.length > 0 && visible.every((b) => selection.has(b.id))
  const toggle = (items: Book[], remove: boolean) => {
    const next = new Set(selection)
    for (const b of items)
      if (remove) next.delete(b.id)
      else next.add(b.id)
    select(next)
    tell('')
    report('')
  }
  function reset() {
    preview(undefined)
    extend(36)
    report('')
    tell('')
  }
  async function run(task: () => Promise<void>) {
    if (busy) return
    report('')
    tell('')
    try {
      await task()
    } catch (e) {
      report(e instanceof SyntaxError ? '文件内容无效，请选择完整的 latice 书库包。' : errorMessage(e))
    } finally {
      wait('')
    }
  }
  function progress(i: number, n: number) {
    if (!active.current) throw Error('已取消')
    wait((importing ? '正在检查' : '正在打包') + ' ' + i + ' / ' + n)
  }
  function download() {
    void run(async () => {
      const blob = await exportLibrary(picked, entries, progress)
      if (!active.current) return
      saveFile('latice-书库-' + new Date().toISOString().slice(0, 10) + '.json', blob)
      tell(
        '已打包 ' + picked.length + ' 项，' + (blob.size / 1048576).toFixed(2) + ' MiB。请保存到安全的位置。',
      )
    })
  }
  function read(file: File) {
    reset()
    void run(async () => {
      wait('正在检查文件')
      preview(await inspectLibrary(file, books, entries, progress))
    })
  }
  function confirm(items: Incoming[]) {
    void run(async () => {
      wait('正在合入书库')
      const next = await restoreLibrary(items)
      adopt(next.books)
      preview(undefined)
      tell('已新增 ' + next.added + ' 本书、' + next.notes + ' 条笔记和 ' + next.positions + ' 条阅读进度。')
    })
  }
  const status = (
    <>
      {busy && (
        <div role="status" className="inline">
          <LoaderCircle className="spin" size={17} />
          {busy}
        </div>
      )}
      {error && (
        <p role="alert" className="error">
          {uiText(error)}
        </p>
      )}
      {result && (
        <p className="detail" role="status">
          {result}
        </p>
      )}
    </>
  )
  return (
    <Drawer kind="transfer" back={back} title={uiText('迁移书库')} close={close} done>
      <div className="book-transfer">
        <div className="choices">
          {['导出书库', '导入书库'].map((name, i) => (
            <button
              disabled={!!busy}
              key={name}
              aria-pressed={importing === !!i}
              className={importing === !!i ? 'chosen' : ''}
              onClick={() => {
                if (importing !== !!i) {
                  mode(!!i)
                  reset()
                }
              }}
            >
              {name}
            </button>
          ))}
        </div>
        {importing ? (
          <div>
            <p className="detail">
              {uiText('先在旧设备点「导出书库」，把书库包传到这台设备。选中书库包后可预览，确认后再导入。')}
            </p>
            <button className="secondary full" disabled={!!busy} onClick={() => input.current?.click()}>
              <FileUp size={17} />
              {rows ? uiText('重新选择') : uiText('选择书库包')}
            </button>
            <input
              ref={input}
              hidden
              type="file"
              accept=".json,application/json"
              aria-label={uiText('选择书库包')}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) read(file)
              }}
            />
            {status}
            {rows && (
              <>
                <h3>{uiText('导入预览')}</h3>
                <p className="detail">
                  {uiText('新增')} {rows.filter((r) => !r.existed).length} {uiText('本书、')}
                  {rows.reduce((n, r) => n + r.addedMarks, 0)} {uiText('条笔记和')}{' '}
                  {rows.filter((r) => r.progress).length} {uiText('条阅读进度。')}
                </p>
                <p className="hint">
                  {uiText('相同内容自动跳过，同编号的不同笔记另存副本。保留已有进度与手动修改的书籍信息。')}
                </p>
                {rows.slice(0, limit).map(({ book: b, existed, addedMarks, progress }) => (
                  <div className="transfer-item" key={b.id}>
                    <span>
                      <strong className="cut">{b.title}</strong>
                      <small>
                        {b.format} {uiText('· 新增')} {addedMarks} {uiText('条笔记')}{progress ? uiText(' · 含进度') : ''}
                      </small>
                    </span>
                    <small>{b.id === notebook.id ? uiText('随手记') : existed ? uiText('本机已有') : uiText('新书')}</small>
                  </div>
                ))}
                {rows.length > limit && (
                  <button className="transfer-more" disabled={!!busy} onClick={() => extend(limit + 48)}>
                    {uiText('显示更多 · 还有')} {rows.length - limit} {uiText('项')}
                  </button>
                )}
                <div className="transfer-footer">
                  <button className="secondary" disabled={!!busy} onClick={reset}>
                    {uiText('取消')}
                  </button>
                  <button className="primary" disabled={!!busy} onClick={() => confirm(rows)}>
                    {uiText('确认导入')}
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            <p className="detail">
              {uiText('包含原书、阅读进度、收藏分组、书籍信息和手写笔记。单包最多 96 MiB，可分批打包。')}
            </p>
            <p className="hint">{uiText('书库包未加密，请妥善保存。不包含草稿、AI 对话、配对码和密钥。')}</p>
            <label className="filter-input">
              <Search size={20} />
              <input
                className="field"
                type="search"
                placeholder={uiText('书名、作者、ISBN 或标签')}
                value={term}
                onChange={(e) => {
                  search(e.target.value)
                  extend(36)
                }}
              />
            </label>
            <div className="transfer-select">
              <button disabled={!!busy || !visible.length} onClick={() => toggle(visible, all)}>
                {all ? uiText('取消全选') : uiText('全选')} · {visible.length}
              </button>
              <button disabled={!!busy || !selection.size} onClick={() => toggle(picked, true)}>
                {uiText('清空选择')}
              </button>
            </div>
            {visible.slice(0, limit).map((b) => (
              <button
                key={b.id}
                disabled={!!busy}
                className="transfer-item"
                aria-pressed={selection.has(b.id)}
                onClick={() => toggle([b], selection.has(b.id))}
              >
                {selection.has(b.id) ? <CheckCircle2 /> : <Circle />}
                {b.id !== notebook.id && <Cover book={b} />}
                <span>
                  <strong className="cut">{b.title}</strong>
                  <small className="cut">{[b.author, b.group, b.format].filter(Boolean).join(' · ')}</small>
                </span>
                <small>{b.marks?.length || 0} {uiText('条笔记')}</small>
              </button>
            ))}
            {visible.length > limit && (
              <button className="transfer-more" disabled={!!busy} onClick={() => extend(limit + 48)}>
                {uiText('显示更多 · 还有')} {visible.length - limit} {uiText('项')}
              </button>
            )}
            {!visible.length && <p className="hint">{uiText('找不到匹配的书籍。')}</p>}
            <div className="transfer-footer">
              {status}
              <button className="primary full" disabled={!!busy || !picked.length} onClick={download}>
                <Download size={18} />
                {uiText('打包所选 ·')} {picked.length} {uiText('项')}
              </button>
            </div>
          </>
        )}
      </div>
    </Drawer>
  )
}
