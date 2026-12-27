import { uiText, interfaceLocale } from '../i18n'
import { useState } from 'react'
import {
  Check,
  ChevronRight,
  Cloud,
  History,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react'
import { managePeers, syncNow, useSync } from '../sync'
import { deliveryState, type Space } from '../webdav'
import { permission, selected, syncContent, useContentStatus } from './content-control'
import { knownPeers, localPeer, labelOf, type PeerEdit } from './peers'
import './recovery.css'

const stamp = (at: number) =>
  at
    ? new Date(at).toLocaleString(interfaceLocale(), {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '尚未同步'
export default function NetworkHealth({
  profile,
  credentials,
  activity,
}: {
  profile: Space
  credentials: () => void
  activity: () => void
}) {
  const { status, davMessage, entries, lastSync } = useSync()
  const state = useContentStatus()
  const content = permission(profile)
  const active = selected(content)
  const mine = localPeer()
  const peers = knownPeers()
  const local = peers.find((p) => p.id === mine)
  const [value, rename] = useState(local?.label || '')
  const [editing, show] = useState(false)
  const [target, confirm] = useState('')
  const [failure, fail] = useState('')
  const [message, report] = useState('')
  const [busy, wait] = useState(false)
  const disabled = status === 'working' || busy || state.busy
  const pending = Object.values(entries).filter((e) => e.dirty).length
  const error = davMessage || (active && state.error ? state.message : '')
  const server = new URL(profile.url).hostname
  const name = labelOf(value)
  const taken = peers.some((peer) => peer.id !== mine && peer.label === name)
  const fixPassword = /401|密码|403|授权|凭据/.test(error)
  const update = async (action: PeerEdit) => {
    wait(true)
    fail('')
    report('')
    try {
      await managePeers(action)
      report('remove' in action ? '已移除设备名称' : local ? '已更新本机名称' : '已登记这台设备')
      confirm('')
      show(false)
    } catch (e) {
      fail(e instanceof Error ? e.message : '未能更新设备，请重试。')
    } finally {
      wait(false)
    }
  }
  const retry = async () => {
    wait(true)
    fail('')
    report('')
    try {
      await syncNow()
      if (active) await syncContent(profile)
    } catch (e) {
      fail(e instanceof Error ? e.message : '同步中断，请重试。')
    } finally {
      wait(false)
    }
  }
  return (
    <div className="dav rc rc-health">
      <div className="dav-account">
        {profile.secure ? <ShieldCheck /> : <Cloud />}
        <div>
          <strong>
            {disabled
              ? uiText('正在同步…')
              : error
                ? uiText('同步中断')
                : pending || (active && state.pending)
                  ? uiText('等待上传')
                  : uiText('已连接')}
          </strong>
          <span>{server}</span>
        </div>
        <button
          type="button"
          className="phone-bubble"
          aria-label={uiText('重新同步')}
          disabled={disabled}
          onClick={() => void retry()}
        >
          <RefreshCw size={19} className={disabled ? 'dav-spinning' : undefined} />
        </button>
      </div>
      <p className="hint">
        {profile.secure ? uiText('已加密') : uiText('普通空间')} {uiText('· 最近同步')} {stamp(lastSync)}
        <br />
        {!!pending && uiText('阅读进度 ') + pending + uiText(' 本待上传 · ')}
        {active
          ? [content.notes && '笔记', content.books && '图书', content.prefs && '设置']
              .filter(Boolean)
              .join('、') +
            ' · ' +
            stamp(state.last) +
            (state.conflicts.length
              ? ' · ' + state.conflicts.length + uiText(' 本书目信息待核对')
              : state.pending
                ? uiText(' · 待上传')
                : '')
          : uiText('仅同步阅读进度')}
        <br />
        {deliveryState()}。{active && uiText('笔记与图书在使用应用时同步。')}
      </p>
      {error && (
        <>
          <p role="alert">{uiText(error)}</p>
          {fixPassword ? (
            <button className="dav-row" disabled={disabled} onClick={credentials}>
              <KeyRound />
              <span>{uiText('更新应用密码')}</span>
              <ChevronRight />
            </button>
          ) : (
            <button className="dav-row" disabled={disabled} onClick={() => void retry()}>
              <RefreshCw />
              <span>
                {uiText('重新同步')}<small>{uiText('本机记录已保留，联网后重试')}</small>
              </span>
              <ChevronRight />
            </button>
          )}
        </>
      )}
      <button className="dav-row" onClick={activity}>
        <History />
        <span>
          {uiText('同步记录')}<small>{uiText('查看传输结果与原来的阅读位置')}</small>
        </span>
        <ChevronRight />
      </button>
      <div className="rc-search">
        <strong>{uiText('已登记设备')}</strong>
        <button
          disabled={disabled}
          onClick={() => {
            show(!editing)
            rename(local?.label || '')
            confirm('')
            fail('')
            report('')
          }}
        >
          {editing ? uiText('取消') : local ? uiText('本机改名') : uiText('登记本机')}
        </button>
      </div>
      {editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!disabled && name) void update({ register: name })
          }}
        >
          <label>
            <Smartphone />
            <input
              autoFocus
              autoComplete="off"
              aria-label={uiText('本机名称')}
              maxLength={24}
              placeholder={uiText('例如，随身手机')}
              value={value}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          <p className="hint">{uiText('名称和最近上传时间会随进度共享。避免使用姓名、账号或密码。')}</p>
          {taken && <p role="alert">{uiText('已有同名设备，请换个名称。')}</p>}
          <button className="primary full" disabled={disabled || !name || taken || name === local?.label}>
            {uiText('保存名称')}
          </button>
        </form>
      )}
      {failure && failure !== error && <p role="alert">{uiText(failure)}</p>}
      {message && (
        <p role="status" className="rc-success">
          <Check />
          {uiText(message)}
        </p>
      )}
      {!peers.length && !editing && (
        <p className="hint">{uiText('可为手机、平板分别取名，查看它们最近一次上传进度的时间。未登记也能同步。')}</p>
      )}
      {peers.map((row) => (
        <div key={row.id}>
          <div className="dav-row">
            <Smartphone />
            <span>
              {row.label}
              {row.id === mine && uiText(' · 本机')}
              <small>{uiText('最近更新')} {stamp(row.at)}</small>
            </span>
            <button
              className="rc-remove"
              aria-label={uiText('移除 ') + row.label}
              disabled={disabled}
              onClick={() => {
                confirm(target === row.id ? '' : row.id)
                show(false)
                fail('')
                report('')
              }}
            >
              <Trash2 />
            </button>
          </div>
          {target === row.id && (
            <>
              <p className="hint">{uiText('只从共享列表移除名称。该设备仍能同步，网盘和本机数据都会保留。')}</p>
              <div className="dav-split">
                <button onClick={() => confirm('')}>{uiText('取消')}</button>
                <button
                  className="dav-red"
                  disabled={disabled}
                  onClick={() => void update({ remove: row.id })}
                >
                  {uiText('确认移除名称')}
                </button>
              </div>
            </>
          )}
        </div>
      ))}
      {!!peers.length && (
        <p className="hint">
          {uiText('列表仅展示主动登记的设备。若设备遗失，请到网盘撤销对应的应用密码。旧版应用同步时可能清除列表。')}
        </p>
      )}
    </div>
  )
}
