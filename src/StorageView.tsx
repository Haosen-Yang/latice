import { uiText } from './i18n'
import { useEffect, useState } from 'react'
import { ChevronRight, RefreshCw } from 'lucide-react'
import { Drawer } from './Drawer'
import type { Book } from './library'
import { Cover } from './BookCover'
import type { StorageReport } from './storage.worker'
import './storage.css'

const parts = {
  documents: ['图书原件', '#347bd9'],
  notes: ['笔记与书签', '#24a287'],
  covers: ['封面', '#8f72cf'],
  appearance: ['自选字体和背景', '#a07953'],
  snapshots: ['本机快照', '#da8237'],
  history: ['笔记历史版本', '#cf739c'],
  trash: ['图书和笔记回收站', '#90939a'],
}
import { fileBytes } from './book-resources'
export default function StorageView({
  books,
  close,
  manage,
  bin,
  backup,
}: {
  books: Book[]
  close: () => void
  manage: (book: Book) => void
  bin: () => void
  backup: () => void
}) {
  const [data, show] = useState<StorageReport>()
  const [failed, fail] = useState(false)
  const [stamp, reload] = useState(0)
  const [free, capacity] = useState<number>()
  const [limit, extend] = useState(5)
  useEffect(() => {
    show(undefined)
    fail(false)
    const available = window.LaticeReading?.freeSpace?.()
    capacity(available && available > 0 ? available : undefined)
    let worker: Worker
    try {
      worker = new Worker(new URL('./storage.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }) => {
        if (data.error) fail(true)
        else show(data.report)
        worker.terminate()
      }
      worker.onerror = () => {
        fail(true)
        worker.terminate()
      }
      worker.postMessage({})
    } catch {
      fail(true)
    }
    return () => worker?.terminate()
  }, [stamp])
  const occupied = data ? Object.values(data.usage).reduce((n, v) => n + v, 0) : 0
  const rows = data ? (Object.keys(parts) as (keyof typeof parts)[]).filter((key) => data.usage[key] > 0) : []
  const lookup = new Map(books.map((b) => [b.id, b]))
  const largest = data?.files.filter((f) => lookup.has(f.id)) || []
  return (
    <Drawer kind="storage" back={close} close={close} title={uiText('本机存储')} done>
      <div className="storage-list">
        {failed ? (
          <p role="alert">{uiText('暂时无法读取存储情况。请稍后重试。')}</p>
        ) : !data ? (
          <p className="hint" role="status">
            {uiText('正在统计本机数据…')}
          </p>
        ) : (
          <>
            <div className="storage-head">
              <div>
                <small>{uiText('书库数据约占')}</small>
                <strong>{fileBytes(occupied)}</strong>
              </div>
              <button
                type="button"
                className="phone-bubble"
                aria-label={uiText('重新统计')}
                onClick={() => reload((n) => n + 1)}
              >
                <RefreshCw size={19} />
              </button>
            </div>
            <div className="storage-bar" aria-hidden="true">
              {rows.map((k) => (
                <i
                  key={k}
                  style={{ background: parts[k][1], width: (data.usage[k] * 100) / occupied + '%' }}
                />
              ))}
            </div>
            {rows.map((k) => (
              <div className="storage-row" key={k}>
                <i style={{ background: parts[k][1] }} />
                {parts[k][0]}
                <span>{fileBytes(data.usage[k])}</span>
              </div>
            ))}
            {free !== undefined && (
              <div className="storage-row">
                {uiText('设备可用空间')}<span>{fileBytes(free)}</span>
              </div>
            )}
            {free !== undefined && free < 256 * 1024 * 1024 && (
              <p role="alert">{uiText('可用空间较少，建议先备份书籍和笔记，再清理不需要的文件。')}</p>
            )}
            <p className="hint">
              {uiText('按本机保存的内容估算，不含安装包、临时缓存及网盘文件。')}
              {data.limited ? uiText('此系统未提供快照和个性化资源的占用信息。') : ''}
            </p>
            <button type="button" className="storage-row" onClick={backup}>
              {uiText('迁移与备份')}<span>{uiText('管理快照')}</span>
              <ChevronRight />
            </button>
            <button type="button" className="storage-row" onClick={bin}>
              {uiText('图书回收站')}<span>{uiText('查看已移除的书')}</span>
              <ChevronRight />
            </button>
            {!!largest.length && (
              <>
                <h3>{uiText('占用较多的图书')}</h3>
                {largest.slice(0, limit).map((f) => {
                  const b = lookup.get(f.id)!
                  return (
                    <button type="button" key={f.id} className="storage-file" onClick={() => manage(b)}>
                      <Cover book={b} />
                      <span className="cut">{b.title}</span>
                      <small>{fileBytes(f.size)}</small>
                      <ChevronRight />
                    </button>
                  )
                })}
                {limit < largest.length && (
                  <button className="storage-more" onClick={() => extend((n) => n + 20)}>
                    {uiText('显示更多')}
                  </button>
                )}
              </>
            )}
          </>
        )}
        {failed && (
          <button className="storage-more" onClick={() => reload((n) => n + 1)}>
            {uiText('重新统计')}
          </button>
        )}
      </div>
    </Drawer>
  )
}
