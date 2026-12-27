import { useEffect, useState } from 'react'
import { Check, CircleAlert, RotateCcw } from 'lucide-react'
import { listBooks, type Position } from '../library'
import { setPosition, syncNow, useSync } from '../sync'
import { clearHistory, dismissPosition, useHistory } from './dav-history'
import { versionsOf, samePosition } from './position-history'

const stamp = (at: number) =>
  new Date(at).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
const describe = (pos: Position) =>
  '第 ' + (pos.chapter + 1) + ' 节 · ' + (pos.percent * 100).toFixed(1) + '%'
export default function SyncHistory() {
  const { events, previous } = useHistory()
  const { entries, status } = useSync()
  const [names, titles] = useState(new Map<string, string>())
  const [confirm, ask] = useState('')
  const [message, notify] = useState('')
  const conflicts = Object.entries(previous)
  useEffect(() => {
    if (conflicts.length) void listBooks().then((books) => titles(new Map(books.map((b) => [b.id, b.title]))))
  }, [conflicts.length])
  return (
    <div className="dav dav-log">
      {conflicts.length > 0 && (
        <>
          <h3>保留的原位置</h3>
          <p className="hint">每本书保留最近 5 个不同的位置。选回后会同步到其他设备，现位置也会留在这里。</p>
          {conflicts.map(([id, saved]) => (
            <div key={id}>
              {versionsOf(saved).map((old, index) => {
                const key = id + '-' + index + '-' + old.updatedAt
                const live = entries[id]?.progress
                const current = live && samePosition(live, old.progress)
                return (
                  <div key={key}>
                    <button
                      type="button"
                      className="dav-row"
                      aria-expanded={confirm === key}
                      onClick={() => ask(confirm === key ? '' : key)}
                    >
                      <span>
                        {names.get(id) || '未导入的图书 · ' + id.slice(0, 8)}
                        <small>
                          {old.source === 'remote'
                            ? '云端位置'
                            : old.source === 'restore'
                              ? '选回前'
                              : '本机位置'}{' '}
                          · {stamp(old.updatedAt)}
                        </small>
                        <small>原位置　{describe(old.progress)}</small>
                        {live && <small>现位置　{describe(live)}</small>}
                      </span>
                      <RotateCcw />
                    </button>
                    {confirm === key && (
                      <>
                        <p className="hint">
                          {current ? '已在这个位置。' : '选回后，重新打开图书即可生效。'}
                          选「保留现位置」只会清除此条历史。
                        </p>
                        <div className="dav-split">
                          <button onClick={() => ask('')}>取消</button>
                          <button
                            onClick={() => {
                              dismissPosition(id, old)
                              ask('')
                            }}
                          >
                            保留现位置
                          </button>
                          <button
                            disabled={current || status === 'working'}
                            onClick={() => {
                              try {
                                setPosition(id, old.progress)
                              } catch {
                                notify('本机空间不足，未清除此条记录。')
                                return
                              }
                              dismissPosition(id, old, live)
                              ask('')
                              notify('已选回原位置，重新打开图书后生效。')
                              void syncNow()
                            }}
                          >
                            用原位置
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
        </>
      )}
      {message && (
        <p role="status" className="hint">
          {message}
        </p>
      )}
      <h3>本机记录</h3>
      {!events.length && <p className="hint">暂无记录</p>}
      {events.map(({ at, area, failed, summary }, i) => (
        <div key={i} className="dav-row" data-error={failed}>
          {failed ? <CircleAlert /> : <Check />}
          <span>
            {area}
            <small>{summary}</small>
          </span>
          <time>{stamp(at)}</time>
        </div>
      ))}
      <p className="hint">
        若网盘提供版本号，系统可在后台尝试上传进度。未传完的内容会在下次打开应用时继续同步。
      </p>
      {(events.length > 0 || conflicts.length > 0) &&
        (confirm === 'all' ? (
          <>
            <p className="hint">一并清除保留的原位置。当前进度、图书及网盘文件会保留。</p>
            <div className="dav-split">
              <button type="button" onClick={() => ask('')}>
                取消
              </button>
              <button
                type="button"
                className="dav-red"
                onClick={() => {
                  clearHistory()
                  ask('')
                }}
              >
                确认清除
              </button>
            </div>
          </>
        ) : (
          <button type="button" className="dav-row dav-red" onClick={() => ask('all')}>
            清除本机记录
          </button>
        ))}
    </div>
  )
}
