import { useState } from 'react'
import {
  BookOpen,
  NotebookPen,
  TextCursorInput,
  Circle,
  CircleCheck,
  History,
  ChevronRight,
  PauseCircle,
} from 'lucide-react'
import type { Space } from '../webdav'
import { points, type SavePoint } from './mirror-store'
import {
  permission,
  selected,
  startContent,
  stopContent,
  syncContent,
  useContentStatus,
  type Permission,
} from './content-control'
import './cloud.css'

const rows = [
  ['books', BookOpen, '导入的图书', '原文件、书名、封面、分组和收藏'],
  ['notes', NotebookPen, '笔记与书签', '含手写、图片、批注、笔记本和智能规则'],
  ['prefs', TextCursorInput, '阅读设置', '排版、配色、手势和每本书的独立设置'],
] as const
const date = (at: number) =>
  new Date(at).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
const nothing: Permission = { books: false, notes: false, prefs: false }

export default function AutoLibrary({ profile }: { profile: Space }) {
  const status = useContentStatus()
  const saved = permission(profile)
  const enabled = selected(saved)
  const [scope, choose] = useState(saved)
  const [versions, list] = useState<SavePoint[]>()
  const [point, select] = useState<SavePoint>()
  const [loading, wait] = useState(false)
  const [error, fail] = useState('')
  const [confirmed, ask] = useState(false)
  const active = selected(scope)
  const conflict = saved.books && status.conflicts[0]
  const busy = status.busy || loading
  const changed = rows.some(([key]) => scope[key] !== saved[key])
  async function history() {
    wait(true)
    fail('')
    try {
      list((await points(profile)).versions)
    } catch (e) {
      fail(e instanceof Error ? e.message : '无法读取同步历史。')
    } finally {
      wait(false)
    }
  }
  function leaveHistory() {
    select(undefined)
    list(undefined)
    choose(permission(profile))
  }
  function disable() {
    stopContent(true)
    choose(nothing)
    ask(false)
  }
  const showUndo = !!localStorage.getItem('latice-previous-synced-layout')
  return (
    <div className="dav vault auto-library">
      {versions && (
        <button
          disabled={busy}
          className="vault-back"
          onClick={() => (point ? select(undefined) : leaveHistory())}
        >
          返回{point ? '历史版本' : '同步设置'}
        </button>
      )}
      {versions && !point ? (
        <>
          <h3>同步历史</h3>
          <p className="hint">
            {versions.length
              ? '每次内容变动都会保留一个版本。选择时间查看可恢复的内容。'
              : '还没有成功上传的记录。'}
          </p>
          {versions.map((v) => (
            <button
              disabled={busy}
              key={v.at + '-' + v.catalog.parts[0]}
              className="dav-row"
              onClick={() => {
                choose({
                  books: v.counts[0] > 0,
                  notes: v.counts[1] > 0 || !!v.organizer,
                  prefs: false,
                })
                select(v)
              }}
            >
              <span>
                {date(v.at)}
                <small>
                  {v.counts[0]} 本书 · {v.counts[1]} 条笔记和书签
                  {v.organizer ? ' · 笔记本' : ''}
                  {v.counts[2] ? ' · 阅读设置' : ''}
                </small>
              </span>
              <ChevronRight />
            </button>
          ))}
        </>
      ) : (
        <>
          <h3>{point ? date(point.at) : '在这台设备上'}</h3>
          <p className="hint">
            {point
              ? '只取回勾选的内容。已有书籍不变，笔记有差异时另存副本。'
              : '选择要自动上传和接收的内容。另一台设备也需开启相同选项。'}
          </p>
          {rows.map(([key, Icon, title, detail], i) => {
            if (point && !point.counts[i] && !(key === 'notes' && point.organizer)) return null
            const Mark = scope[key] ? CircleCheck : Circle
            return (
              <button
                className="dav-row"
                type="button"
                key={key}
                aria-label={title}
                aria-pressed={scope[key]}
                disabled={busy}
                onClick={() => choose({ ...scope, [key]: !scope[key] })}
              >
                <Icon />
                <span>
                  {title}
                  <small>{detail}</small>
                </span>
                <Mark />
              </button>
            )
          })}
          {point ? (
            <p className="hint">
              {scope.prefs ? '恢复阅读设置会覆盖当前排版，可撤销一次。' : ''}
              确认后将下载所选内容。恢复不会开启自动同步。
            </p>
          ) : (
            <>
              <p className="hint">
                使用时自动同步，离线编辑联网后合并。删除只影响本机，两端修改同一条笔记会保留两份。
                {scope.prefs ? '首次同步优先使用网盘设置，可撤销。' : ''}
              </p>
              <p className="hint">
                {profile.secure ? '内容在本机加密后上传。' : '存入当前网盘，不额外加密。'}
                {scope.books ? '单本上限 512 MiB，建议连接无线网络。' : ''}
                保留最近 32 版，文件块不自动清除。
              </p>
            </>
          )}
          {busy ? (
            status.busy && (
              <button type="button" className="dav-row" onClick={() => stopContent()}>
                停止本次传输
              </button>
            )
          ) : point ? (
            <button
              className="primary full"
              disabled={!active}
              onClick={async () => {
                await syncContent(profile, point, scope)
                leaveHistory()
              }}
            >
              确认恢复
            </button>
          ) : (
            <button
              className="primary full"
              disabled={!active && !enabled}
              onClick={() => {
                fail('')
                void startContent(profile, scope)
              }}
            >
              {enabled
                ? !active
                  ? '改为仅同步进度'
                  : changed
                    ? '保存并同步'
                    : '同步所选内容'
                : '开启自动同步'}
            </button>
          )}
        </>
      )}
      <p role={error || status.error ? 'alert' : 'status'} className="vault-status">
        {loading ? '正在读取历史…' : error || status.message}
      </p>
      {!versions && (
        <>
          {conflict && (
            <section className="book-review">
              <h3>核对书目信息</h3>
              <p className="hint">
                《{conflict.title}
                》在两端有不同修改。下方选择只影响列出的项目，其他修改会合并，原书和笔记不变。
              </p>
              {conflict.fields.map((item) => (
                <div key={item.name} className="dav-row">
                  <span>
                    {item.name}
                    <small>本机　{item.here}</small>
                    <small>网盘　{item.there}</small>
                  </span>
                </div>
              ))}
              <div className="dav-split">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void syncContent(profile, undefined, undefined, false, { ...conflict, prefer: 'here' })
                  }
                >
                  保留本机修改
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void syncContent(profile, undefined, undefined, false, { ...conflict, prefer: 'there' })
                  }
                >
                  采用网盘修改
                </button>
              </div>
              {status.conflicts.length > 1 && (
                <p className="hint">处理后继续核对另外 {status.conflicts.length - 1} 本。</p>
              )}
            </section>
          )}
          {enabled && status.last > 0 && <p className="hint">最近同步 {date(status.last)}</p>}
          <button className="dav-row" disabled={busy} onClick={history}>
            <History />
            <span>
              同步历史<small>找回图书、笔记与设置</small>
            </span>
            <ChevronRight />
          </button>
          {showUndo && (
            <button
              className="dav-row"
              disabled={busy}
              onClick={async () => {
                const { undoSyncedPrefs } = await import('./mirror')
                undoSyncedPrefs()
                ask(false)
                choose({ ...scope })
              }}
            >
              撤销上次阅读设置同步
            </button>
          )}
          {enabled &&
            (confirmed ? (
              <div className="dav-split">
                <button onClick={() => ask(false)}>取消</button>
                <button onClick={disable}>仅同步进度</button>
              </div>
            ) : (
              <button className="dav-row" disabled={busy} onClick={() => ask(true)}>
                <PauseCircle />
                <span>
                  关闭内容同步<small>保留本机与网盘数据，继续同步进度</small>
                </span>
              </button>
            ))}
        </>
      )}
    </div>
  )
}
