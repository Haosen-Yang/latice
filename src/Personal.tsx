import { ChartPie, ArrowLeftRight, ChevronRight, Cloud, HardDrive, Moon, Settings2, Sun } from 'lucide-react'
import { dayKey, sum, streak, readingLog, isCounting } from './reading-time'
import { Drawer } from './Drawer'
import { LanguageRow } from './i18n/LanguageRow'
import { uiText, interfaceLocale } from './i18n'
import { Trash2, RotateCcw, LibraryBig } from 'lucide-react'
import { errorMessage, recoverBook, removedBooks } from './library'
import { lazy, Suspense, useState, useEffect, type ReactNode } from 'react'
import { Cover } from './BookCover'
import { Glyph } from './Glyph'
import type { Panel } from './Panels'
import type { Book } from './library'
import { useSync } from './sync'
import { useContentStatus } from './transfer/content-control'
import './phone-personal.css'
import { AboutLatice } from './AboutLatice'

const Storage = lazy(() => import('./StorageView'))
type PersonalProps = {
  manage: (book: Book) => void
  recovered: (book: Book) => void
  books: Book[]
  variant: string
  notes: number
  dark: boolean
  night: (dark: boolean) => void
  open: (panel: Panel) => void
  recent: () => void
  guide: () => void
  write: () => void
  turn: () => void
  notesHome?: () => void
}

function BookBin({ close, recovered }: { close: () => void; recovered: (b: Book) => void }) {
  const [items, set] = useState<Awaited<ReturnType<typeof removedBooks>>>()
  const [confirm, ask] = useState<number>()
  const [error, fail] = useState('')
  const [busy, lock] = useState(false)
  useEffect(() => {
    void removedBooks()
      .then(set)
      .catch((e) => fail(errorMessage(e)))
  }, [])
  async function handle(key: number, purge = false) {
    if (busy) return
    fail('')
    lock(true)
    try {
      const book = await recoverBook(key, purge)
      if (!purge) recovered(book)
      set((old) => old?.filter((x) => x.key !== key))
      ask(undefined)
    } catch (e) {
      fail(errorMessage(e))
    } finally {
      lock(false)
    }
  }
  return (
    <Drawer
      title={uiText('图书回收站')}
      close={close}
      back={confirm === undefined ? close : () => ask(undefined)}
      kind="bin"
    >
      <div className="bin-items">
        {error && <p role="alert">{uiText(error)}</p>}
        {items?.length === 0 ? (
          <div className="bin-clear">
            <LibraryBig size={38} strokeWidth={1.4} />
            <h3>{uiText('没有移除的图书')}</h3>
            <p>{uiText('移除的书和笔记会一起保留在这里。')}</p>
          </div>
        ) : (
          <p>{uiText('仅保存在这台设备上，彻底删除前可以随时恢复。')}</p>
        )}
        {items?.map((x) => (
          <section key={x.key}>
            <div>
              <b>{x.title}</b>
              <small>
                {new Date(x.removed).toLocaleDateString(interfaceLocale())} · {x.format} · {x.count} {uiText('条笔记')}
              </small>
            </div>
            {confirm === x.key ? (
              <div className="bin-confirm">
                <span>{uiText('永久删除这本书及笔记？操作无法撤销。')}</span>
                <button onClick={() => ask(undefined)}>{uiText('取消')}</button>
                <button className="bin-danger" disabled={busy} onClick={() => handle(x.key, true)}>
                  {uiText('彻底删除')}
                </button>
              </div>
            ) : (
              <>
                <button onClick={() => handle(x.key)} disabled={busy} aria-label={uiText('恢复') + x.title}>
                  <RotateCcw size={16} />
                  {uiText('恢复')}
                </button>
                <button
                  className="bin-danger"
                  onClick={() => ask(x.key)}
                  disabled={busy}
                  aria-label={uiText('删除') + x.title}
                >
                  <Trash2 size={18} />
                </button>
              </>
            )}
          </section>
        ))}
      </div>
    </Drawer>
  )
}

function SyncStatus() {
  const { dav, status, entries } = useSync()
  const library = useContentStatus()
  if (!dav) return uiText('扫码配对')
  if (status === 'working' || library.busy) return uiText('同步中')
  if (status !== 'online' || library.error) return uiText('待重试')
  if (library.pending) return uiText('待上传')
  return Object.values(entries).some((e) => e.dirty) ? uiText('待上传') : uiText('已同步')
}

function row(label: string, icon: ReactNode, go: () => void, detail?: ReactNode) {
  return (
    <button type="button" className="personal-row" onClick={go} aria-label={uiText(label)}>
      {icon}
      <span>{uiText(label)}</span>
      {detail && <small>{typeof detail === 'string' ? uiText(detail) : detail}</small>}
      <ChevronRight aria-hidden="true" />
    </button>
  )
}

export default function Personal({
  books,
  manage,
  variant,
  notes,
  dark,
  night,
  open,
  recent,
  guide,
  write,
  turn,
  notesHome,
  recovered,
}: PersonalProps) {
  const [bin, showBin] = useState(false)
  const [storage, showStorage] = useState(false)
  const [record, setRecord] = useState({ time: 0, days: 0 })
  const goal = Number(localStorage.getItem('moyu-goal')) || 20
  useEffect(() => {
    const refresh = () =>
      readingLog()
        .then((log) => {
          const now = new Date()
          setRecord({ time: Math.floor(sum(log[dayKey(now)]) / 60000), days: streak(log, now) })
        })
        .catch(() => setRecord({ time: -1, days: 0 }))
    void refresh()
    window.addEventListener('latice-reading-changed', refresh)
    return () => window.removeEventListener('latice-reading-changed', refresh)
  }, [])
  return (
    <div className="personal-page">
      <button type="button" className="personal-log" aria-label={uiText('阅读记录')} onClick={() => open('stats')}>
        <span>
          <small className="log-caption">
            {uiText('阅读记录')} <ChevronRight aria-hidden="true" size={14} />
          </small>
          <strong className="log-score">
            {record.time >= 0 && isCounting() ? (
              <>
                <b>{record.time}</b> {uiText('分钟')}
              </>
            ) : (
              uiText('今日阅读')
            )}
          </strong>
          <small>
            {record.time >= 0 && isCounting()
              ? (record.days > 1 ? uiText('连续 ') + record.days + uiText(' 天 · ') + uiText('目标 ') : uiText('今日目标 ')) + goal + uiText(' 分钟')
              : books.length + uiText(' 本书 · ') + notes + uiText(' 条笔记')}
          </small>
        </span>
        {books.length > 0 && (
          <span className="personal-covers" aria-hidden="true">
            {[...books]
              .sort((a, b) => (b.opened || 0) - (a.opened || 0))
              .slice(0, 3)
              .map((book) => (
                <Cover key={book.id} book={book} variant={variant} />
              ))}
          </span>
        )}
      </button>
      <div className="personal-actions" role="group" aria-label={uiText('快捷操作')}>
        <button onClick={recent}>
          <Glyph name="recent" />
          {uiText('最近阅读')}
        </button>
        <button onClick={() => open('note')}>
          <Glyph name="newNote" />
          {uiText('随手记')}
        </button>
        <button onClick={write}>
          <Glyph name="nib" />
          {uiText('手写笔记')}
        </button>
        <button onClick={() => night(!dark)} aria-label={dark ? uiText('切换到浅色') : uiText('切换到深色')}>
          {dark ? <Sun /> : <Moon />}
          {dark ? uiText('浅色模式') : uiText('深色模式')}
        </button>
      </div>
      <section aria-label={uiText('设置')}>
        <div className="personal-heading">
          <h2>{uiText('设置')}</h2>
          <button onClick={guide}>
            <Glyph name="search" size={17} />
            {uiText('查找功能与用法')}
          </button>
        </div>
        {row('外观与主题', <Glyph name="appearance" />, () => open('appearance'), '配色、壁纸与字体')}
        <LanguageRow personal />
        {row('阅读设置', <Settings2 />, () => open('settings'), '字体与排版')}
        {row('翻页与手势', <ArrowLeftRight />, turn, '音量键')}
        {row('AI 阅读助手', <Glyph name="assistant" />, () => open('ai'))}
      </section>
      <section aria-label={uiText('书库与数据')}>
        <div className="personal-heading">
          <h2>{uiText('书库与数据')}</h2>
        </div>
        {row('整理书库', <Glyph name="shelf" />, () => open('organize'))}
        {notesHome && row('全部笔记', <Glyph name="notes" />, notesHome, notes + uiText(' 条'))}
        {row('进度同步', <Cloud />, () => open('sync'), <SyncStatus />)}
        {row('迁移与备份', <HardDrive />, () => open('devices'))}
        {row('本机存储', <ChartPie />, () => showStorage(true))}
        {row('图书回收站', <Trash2 />, () => showBin(true))}
      </section>
      {bin && <BookBin close={() => showBin(false)} recovered={recovered} />}
      {storage && (
        <Suspense
          fallback={
            <Drawer title={uiText('本机存储')} close={() => showStorage(false)}>
              <p className="hint">{uiText('正在读取…')}</p>
            </Drawer>
          }
        >
          <Storage
            books={books}
            close={() => showStorage(false)}
            manage={(b) => {
              showStorage(false)
              manage(b)
            }}
            bin={() => {
              showStorage(false)
              showBin(true)
            }}
            backup={() => {
              showStorage(false)
              open('devices')
            }}
          />
        </Suspense>
      )}
      <AboutLatice backup={() => open('devices')} />
    </div>
  )
}
