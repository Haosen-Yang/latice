import { uiText } from './i18n'
import { android } from './android'
import { nativeReader, saveFile } from './harmony/platform'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Transfer } from './transfer/Transfer'
import { Cloud, History, Download, FileUp, Smartphone, LibraryBig, ChevronRight } from 'lucide-react'
import { Drawer } from './Panels'
import { errorMessage, notebook, type Book } from './library'
import { snapshotEnabled, snapshotError } from './transfer/recovery-run'
import { restoreLibrary } from './transfer/restore'
import { localOrganizer, restoreOrganizer } from './transfer/organizer'
import { backup, planRestore } from './notes/backup'

const Recovery = lazy(() => import('./transfer/RecoverySheet'))

export function Devices({
  back,
  sync,
  startTransfer,
  receive,
  books,
  close,
  adopt,
}: {
  sync?: () => void
  startTransfer?: boolean
  receive?: boolean
  books: Book[]
  back?: () => void
  close: () => void
  adopt: (books: Book[]) => void
}) {
  const [transfer, setTransfer] = useState(!!startTransfer)
  const [recovery, protect] = useState(false)
  const [organizer, planFolders] = useState<ReturnType<typeof restoreOrganizer>>()
  const [urls, list] = useState<string[]>([])
  const [localOnly, setLocalOnly] = useState(false)
  const [offline, setOffline] = useState(false)
  const [origin, pick] = useState('')
  const [quick, choose] = useState('')
  const [status, tell] = useState('')
  const [error, report] = useState('')
  const [plan, review] = useState<ReturnType<typeof planRestore>>()
  const [busy, wait] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (nativeReader) return
    let active = true
    const worker = window.isSecureContext ? navigator.serviceWorker : undefined
    function checkOffline() {
      if (active) setOffline(!!worker?.controller)
    }
    checkOffline()
    worker?.addEventListener('controllerchange', checkOffline)
    fetch('/api/network')
      .then((r) => r.json())
      .then((data) => {
        if (active) setLocalOnly(data.localOnly === true)
        if (active && data.urls?.length) {
          list(data.urls)
          pick(data.urls.includes(location.origin + '/') ? location.origin + '/' : data.urls[0])
        }
      })
      .catch(() => {
        if (active && location.protocol === 'https:') pick(location.origin + '/')
      })
    return () => {
      active = false
      worker?.removeEventListener('controllerchange', checkOffline)
    }
  }, [])
  const url = origin + quick
  const count = books.reduce((n, b) => n + (b.marks?.length || 0), 0)
  function download() {
    saveFile(
      'latice-笔记-' + new Date().toISOString().slice(0, 10) + '.json',
      new Blob([backup(books, android ? localOrganizer() : undefined)], { type: 'application/json' }),
    )
  }
  async function read(file: File) {
    tell('')
    report('')
    review(undefined)
    try {
      const local = books.some((b) => b.id === notebook.id) ? books : [...books, notebook]
      const next = planRestore(await file.text(), local, 'copy')
      planFolders(android && next.organizer ? restoreOrganizer(next.organizer) : undefined)
      review(next)
    } catch (e) {
      report(e instanceof SyntaxError ? '无法读出备份文件。' : errorMessage(e))
    }
  }
  async function restore() {
    if (!plan) return
    wait(true)
    try {
      const merged = await restoreLibrary(
        [...plan.changes].map(([id, marks]) => ({
          book: { ...(books.find((b) => b.id === id) ?? notebook), marks },
          existed: true,
          addedMarks: marks.length,
        })),
        organizer,
      )
      adopt(merged.books)
      tell(
        '已合入 ' + merged.notes + ' 条笔记' + (merged.foldersChanged ? '，已合并笔记本与智能规则。' : '。'),
      )
      review(undefined)
    } catch (e) {
      report('导入失败。' + errorMessage(e))
    } finally {
      wait(false)
    }
  }
  if (recovery)
    return (
      <Suspense
        fallback={
          <Drawer title={uiText('本机快照')} close={close}>
            <p className="hint">{uiText('正在打开快照…')}</p>
          </Drawer>
        }
      >
        <Recovery close={close} back={() => protect(false)} adopt={adopt} />
      </Suspense>
    )
  if (transfer)
    return (
      <Transfer
        receive={receive}
        books={books}
        back={android ? () => setTransfer(false) : undefined}
        close={android ? close : () => setTransfer(false)}
        adopt={adopt}
      />
    )
  return (
    <Drawer
      kind="devices"
      back={back}
      title={android ? uiText('迁移与备份') : nativeReader ? uiText('导入和备份笔记') : uiText('手机、平板与笔记备份')}
      close={close}
    >
      <button
        className="enter-transfer"
        disabled={busy}
        onClick={() => {
          review(undefined)
          report('')
          tell('')
          setTransfer(true)
        }}
      >
        <LibraryBig size={22} />
        <span>
          <strong>{uiText('迁移书库')}</strong>
          <small>{uiText('原文件、阅读进度、书签和笔记')}</small>
        </span>
        <ChevronRight size={18} />
      </button>
      {android && (
        <button className="enter-transfer" disabled={busy} onClick={() => protect(true)}>
          <History size={22} />
          <span>
            <strong>{uiText('本机快照')}</strong>
            <small>
              {snapshotError()
                ? uiText('最近一次保存未完成')
                : snapshotEnabled()
                  ? uiText('自动保存笔记、书签与进度')
                  : uiText('自动保存已关闭')}
            </small>
          </span>
          <ChevronRight size={18} />
        </button>
      )}
      {android && sync && (
        <button className="enter-transfer" disabled={busy} onClick={sync}>
          <Cloud size={22} />
          <span>
            <strong>{uiText('进度同步')}</strong>
            <small>{uiText('网盘续读、备份与恢复')}</small>
          </span>
          <ChevronRight size={18} />
        </button>
      )}
      {!nativeReader && (
        <>
          <section className="device-cluster">
            <div className="inline">
              <Smartphone size={18} />
              <b>{uiText('在其他设备打开')}</b>
            </div>
            <p className="detail">
              {location.protocol === 'https:'
                ? uiText('用 Safari 打开同一地址，点「共享」再选「添加到主屏幕」。')
                : uiText('局域网访问时，电脑和手机须连同一 Wi-Fi，电脑需保持运行。')}
            </p>
            <div className="choices">
              {[
                ['', '阅读器'],
                ['?quick=note', '随手记'],
                ['?quick=ink', '手写'],
                ['?quick=marks', '笔记库'],
              ].map(([key, title]) => (
                <button key={title} onClick={() => choose(key)} className={quick === key ? 'chosen' : ''}>
                  {uiText(title)}
                </button>
              ))}
            </div>
            {origin ? (
              <>
                {urls.length > 1 && (
                  <label className="row">
                    {uiText('连接地址')}
                    <select className="field" value={origin} onChange={(e) => pick(e.target.value)}>
                      {urls.map((u) => (
                        <option key={u} value={u}>
                          {new URL(u).host}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="qr">
                  <QRCodeSVG value={url} level="M" marginSize={4} size={182} />
                </div>
                <input
                  className="field"
                  readOnly
                  aria-label={uiText('设备访问地址')}
                  value={url}
                  onClick={(e) => e.currentTarget.select()}
                />
              </>
            ) : (
              <p className="hint">
                {localOnly
                  ? uiText('当前只允许本机访问。使用可信网络时，Windows 可从托盘菜单开启局域网，Mac 可按安装说明切换。')
                  : uiText('尚未获得电脑局域网地址，确认已连接 Wi-Fi 后再试。')}
              </p>
            )}
            <p className="hint">
              {offline
                ? uiText('已启用离线缓存。')
                : window.isSecureContext
                  ? uiText('请联网等待离线缓存就绪。')
                  : uiText('此地址需要联网访问。')}
              {uiText('文件与笔记保存在各自设备，换设备前请先备份。')}
            </p>
          </section>
        </>
      )}
      <section className="device-cluster">
        <h3>
          {android ? uiText('笔记与手写') : uiText('迁移笔记与手写')} · {count} {uiText('条')}
        </h3>
        <p className="detail">{uiText('先导入原书，再导入笔记。相同内容自动跳过，冲突会另存副本。')}</p>
        <div className="inline">
          <button className="secondary" disabled={!count} onClick={download}>
            <Download size={16} />
            {uiText('导出备份')}
          </button>
          <button className="primary" disabled={busy} onClick={() => input.current?.click()}>
            <FileUp size={16} />
            {uiText('导入备份')}
          </button>
          <input
            type="file"
            ref={input}
            hidden
            aria-label={uiText('选择笔记备份')}
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void read(f)
              e.target.value = ''
            }}
          />
        </div>
        {plan && (
          <>
            <p className="detail">
              {uiText('可新增')} {plan.total} {uiText('条，跳过已有记录')} {plan.duplicates} {uiText('条。')}
            </p>
            {!!plan.missing.length && (
              <p className="hint">
                {uiText('未找到原书，暂时跳过《')}{plan.missing.join('》《')}{uiText('》。导入原书后可再次导入备份。')}
              </p>
            )}
            {!!plan.copies.size && (
              <p className="hint">{uiText('其中')} {plan.copies.size} {uiText('条与本机版本不同，将另存副本。')}</p>
            )}
            {organizer && (
              <p className="hint">
                {uiText('合并')} {organizer.folders} {uiText('个笔记本、')}{organizer.rules} {uiText('条智能规则。')}
              </p>
            )}
            {(!!plan.total || !!organizer) && (
              <button className="primary full" disabled={busy} onClick={restore}>
                {plan.total ? uiText('确认合入 ') + plan.total + uiText(' 条') : uiText('合并笔记本')}
              </button>
            )}
          </>
        )}
        {status && (
          <p role="status" className="detail">
            {status}
          </p>
        )}
        {error && (
          <p role="alert" className="error">
            {uiText(error)}
          </p>
        )}
        <p className="hint">
          {uiText('备份文件为明文，含摘录、文字与可编辑的笔迹。原书、草稿、配对码和 API 密钥不在其中。')}
        </p>
      </section>
    </Drawer>
  )
}
