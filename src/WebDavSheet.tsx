import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { Prefs } from './Panels'
import { CloudUpload, Library, History, LockKeyhole, Circle, CircleCheck, ShieldCheck } from 'lucide-react'
import { useHistory } from './transfer/dav-history'
import { permission, selected, syncContent, useContentStatus } from './transfer/content-control'
import { Cloud, Copy, KeyRound, RefreshCw, Server, UserRound, Link2, ChevronRight, Check } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { Drawer } from './Drawer'
import { connectDav, disconnectDav, syncNow, useSync } from './sync'
import { readPairing, defaultDav, pairingURL, newSpace } from './webdav'
import './dav.css'

const CloudLibrary = lazy(() => import('./transfer/CloudLibrary'))
const AutoLibrary = lazy(() => import('./transfer/AutoLibrary'))
const SyncHistory = lazy(() => import('./transfer/SyncHistory'))
const NetworkHealth = lazy(() => import('./transfer/NetworkHealth'))

function showDirectory(url: string) {
  try {
    return decodeURI(url)
  } catch {
    return url
  }
}
function parseCode(text: string) {
  try {
    return readPairing(text)
  } catch {
    return undefined
  }
}
export function WebDavSheet({
  link,
  close,
  back,
  join,
  applyPrefs,
}: {
  applyPrefs?: (p: Prefs) => void
  join?: boolean
  link?: string
  close: () => void
  back?: () => void
}) {
  const { dav, status, entries, davMessage, lastSync } = useSync()
  const [joining, setJoining] = useState(!!link || !!join)
  const [activity, showActivity] = useState(false)
  const [health, showHealth] = useState(false)
  const [secure, setSecure] = useState(false)
  const [trusted, trust] = useState(false)
  const { previous } = useHistory()
  const kept = Object.values(previous).reduce((sum, item) => sum + 1 + (item.earlier?.length ?? 0), 0)
  const phrase = useRef<HTMLInputElement>(null)
  const repeat = useRef<HTMLInputElement>(null)
  function clearPasswords() {
    trust(false)
    for (const field of [phrase, repeat, secret]) if (field.current) field.current.value = ''
  }
  const [cloud, showCloud] = useState(false)
  const [auto, showAuto] = useState(false)
  const library = useContentStatus()
  const enabled = dav && selected(permission(dav))
  const [text, paste] = useState(link || '')
  const [directory, setDirectory] = useState(showDirectory(defaultDav))
  const [account, identify] = useState('')
  const [error, report] = useState('')
  const [edit, settings] = useState(false)
  const [copied, setCopied] = useState(false)
  const [manual, showManual] = useState(false)
  const [custom, chooseDirectory] = useState(false)
  const [pasting, focusLink] = useState(false)
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2200)
    return () => clearTimeout(timer)
  }, [copied])
  useEffect(() => {
    const scroller = page.current?.closest('.sheet-body')
    if (scroller) scroller.scrollTop = 0
  }, [dav, edit, joining])
  useEffect(() => {
    if (manual) {
      urlField.current?.focus()
      urlField.current?.select()
    }
  }, [manual])
  const [busy, wait] = useState(false)
  const [confirm, ask] = useState(false)
  const secret = useRef<HTMLInputElement>(null)
  const urlField = useRef<HTMLInputElement>(null)
  const alert = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (error || davMessage) alert.current?.scrollIntoView({ block: 'nearest' })
  }, [error, davMessage])
  const invite = joining ? parseCode(text) : undefined
  const url = dav?.url || invite?.url || directory
  const locked = dav ? dav.secure : joining ? invite?.secure : secure
  const customHost =
    joining && !dav && invite && !invite.url.startsWith('https://dav.jianguoyun.com/')
      ? new URL(invite.url).host
      : ''
  const code = dav ? pairingURL(dav) : ''
  const pending = Object.values(entries).filter((e) => e.dirty).length
  const mismatch =
    !!dav && !!link && (invite?.url !== dav.url || invite.space !== dav.space || invite.secure !== dav.secure)
  const working = busy || status === 'working'
  async function act(task: () => Promise<void>) {
    if (working) return
    report('')
    wait(true)
    try {
      await task()
    } catch (e) {
      report(e instanceof Error ? e.message : '操作失败，请重试。')
    } finally {
      wait(false)
    }
  }
  async function connect() {
    if (joining && !invite && !dav) throw Error('请粘贴完整的配对链接。')
    if (customHost && !trusted) throw Error('请先确认接收网盘密码的服务器。')
    const passphrase = locked ? phrase.current?.value : undefined
    if (locked && !dav && !joining && passphrase !== repeat.current?.value)
      throw Error('两次同步口令不同，请再核对一次。')
    await connectDav(
      dav || {
        user: account,
        space: invite?.space || newSpace(),
        url,
        secure: locked ? true : undefined,
      },
      secret.current?.value || '',
      !invite && !dav,
      passphrase,
    )
    clearPasswords()
    settings(false)
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
    } catch {
      showManual(true)
      urlField.current?.select()
    }
  }
  if (dav && health)
    return (
      <Drawer title="设备与诊断" kind="cloud-progress" back={() => showHealth(false)} close={close} done>
        <Suspense fallback={<p className="hint">正在读取本机状态…</p>}>
          <NetworkHealth
            profile={dav}
            credentials={() => {
              showHealth(false)
              settings(true)
              report('')
            }}
            activity={() => {
              showHealth(false)
              showActivity(true)
            }}
          />
        </Suspense>
      </Drawer>
    )
  if (dav && activity)
    return (
      <Drawer title="同步记录" kind="cloud-progress" back={() => showActivity(false)} close={close} done>
        <Suspense fallback={<p className="hint">正在读取本机记录…</p>}>
          <SyncHistory />
        </Suspense>
      </Drawer>
    )
  if (dav && auto)
    return (
      <Drawer title="自动同步内容" kind="cloud-progress" back={() => showAuto(false)} close={close} done>
        <Suspense fallback={<p className="hint">正在读取同步设置…</p>}>
          <AutoLibrary profile={dav} />
        </Suspense>
      </Drawer>
    )
  if (dav && cloud)
    return (
      <Drawer title="网盘备份" kind="cloud-progress" back={() => showCloud(false)} close={close} done>
        <Suspense fallback={<p className="hint">正在打开备份…</p>}>
          <CloudLibrary profile={dav} applyPrefs={applyPrefs} />
        </Suspense>
      </Drawer>
    )
  return (
    <Drawer title="进度同步" kind="cloud-progress" back={back} close={close} done>
      <div className="dav" ref={page}>
        {dav && !edit ? (
          <>
            {mismatch && <p role="alert">当前设备已加入其他空间。如需切换，请先断开本机。</p>}
            <div className="dav-account">
              {dav.secure ? <ShieldCheck /> : <Cloud />}
              <div>
                <strong>
                  {working ? '同步中…' : status === 'offline' ? '等待重试' : pending ? '等待上传' : '已同步'}
                </strong>
                <span>{dav.user}</span>
              </div>
              <button
                type="button"
                className="phone-bubble"
                aria-label="立即同步"
                disabled={working}
                onClick={() => {
                  void syncNow()
                  void syncContent(dav)
                }}
              >
                <RefreshCw size={19} className={working ? 'dav-spinning' : undefined} />
              </button>
            </div>
            <p className="hint" role="status">
              {dav.secure && '已加密 · '}
              {lastSync
                ? '最近同步 ' +
                  new Date(lastSync).toLocaleString('zh-CN', {
                    month: 'numeric',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '正在连接'}
              {pending ? ' · ' + pending + ' 本待上传' : ' · ' + Object.keys(entries).length + ' 本书'}
            </p>
            <button type="button" className="dav-row dav-select" onClick={() => showAuto(true)}>
              <Library />
              自动同步内容
              <span>
                {enabled
                  ? library.busy
                    ? '同步中…'
                    : library.conflicts.length
                      ? '需核对'
                      : library.error
                        ? '待重试'
                        : library.pending
                          ? '待上传'
                          : '已开启'
                  : '仅进度'}
              </span>
              <ChevronRight />
            </button>
            {enabled && library.error && (
              <p className="hint" role="alert">
                {library.message}
              </p>
            )}
            <button type="button" className="dav-row dav-select" onClick={() => showCloud(true)}>
              <CloudUpload />
              网盘备份<span>笔记、图书与设置</span>
              <ChevronRight />
            </button>
            <button type="button" className="dav-row dav-select" onClick={() => showActivity(true)}>
              <History />
              同步记录<span>{kept ? kept + ' 个原位置' : '本机'}</span>
              <ChevronRight />
            </button>
            <button type="button" className="dav-row dav-select" onClick={() => showHealth(true)}>
              <Server />
              设备与诊断<span>{status === 'offline' || library.error ? '检查连接' : '设备名称'}</span>
              <ChevronRight />
            </button>
            <div className="dav-code">
              <QRCodeSVG value={code} size={198} marginSize={4} level="M" title="配对二维码" />
            </div>
            <button className="dav-copy" aria-live="polite" onClick={copy}>
              {copied ? <Check /> : <Copy />}
              {copied ? '已复制' : '复制配对链接'}
            </button>
            <input
              className="dav-link"
              hidden={!manual}
              aria-label="配对链接"
              readOnly
              ref={urlField}
              value={code}
              onClick={(e) => e.currentTarget.select()}
            />
            <p className="hint">
              {manual ? '长按上方链接即可复制。' : ''}
              另一台设备扫码，或在「加入空间」粘贴链接。用同一网盘登录
              {dav.secure ? '并输入相同的同步口令' : ''}。链接中不含密码。
            </p>
            <button
              type="button"
              className="dav-row"
              disabled={working}
              onClick={() => {
                settings(true)
                report('')
              }}
            >
              更新应用密码
              <ChevronRight />
            </button>
            {confirm ? (
              <>
                <p className="hint">
                  {pending || library.pending ? '尚有更改未传到网盘。' : ''}
                  断开会清除本机凭据和同步记录，书籍、笔记与网盘文件保留。
                  {dav.secure && '再次加入需要原同步口令。'}
                </p>
                <div className="dav-split">
                  <button onClick={() => ask(false)}>取消</button>
                  <button
                    className="dav-red"
                    disabled={working}
                    onClick={() =>
                      void act(async () => {
                        await disconnectDav()
                        ask(false)
                        identify('')
                        clearPasswords()
                        setSecure(false)
                        showManual(false)
                        setCopied(false)
                        setJoining(!!link)
                      })
                    }
                  >
                    确认断开
                  </button>
                </div>
              </>
            ) : (
              <button className="dav-row dav-red" disabled={working} onClick={() => ask(true)}>
                断开本机
              </button>
            )}
          </>
        ) : (
          <>
            {!dav && (
              <div className="choices" role="group" aria-label="配对方式">
                {['创建空间', '加入空间'].map((title, i) => (
                  <button
                    key={title}
                    className={joining === !!i ? 'chosen' : ''}
                    aria-pressed={joining === !!i}
                    disabled={busy}
                    onClick={() => {
                      if (joining !== !!i) clearPasswords()
                      setJoining(!!i)
                      report('')
                    }}
                  >
                    {title}
                  </button>
                ))}
              </div>
            )}
            <h3>{dav ? '更新应用密码' : joining ? '在这台设备续读' : '在设备间续读'}</h3>
            <p className="hint">
              {dav
                ? '验证后更新本机保存的应用密码。'
                : joining
                  ? '粘贴配对链接，登录同一网盘。首次连接优先使用云端进度。连接后可选择需要同步的书籍、笔记和阅读设置。'
                  : '进度上传到网盘后，即使这台设备关机，也能在另一台设备接着读。'}
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void act(connect)
              }}
            >
              {!dav && joining && (
                <label className="dav-paste" data-ready={!!invite && !pasting}>
                  <Link2 />
                  配对链接
                  <input
                    aria-label="粘贴配对链接"
                    placeholder="粘贴链接"
                    autoCapitalize="none"
                    spellCheck={false}
                    onFocus={() => focusLink(true)}
                    onBlur={() => focusLink(false)}
                    value={text}
                    onChange={(e) => {
                      paste(e.target.value)
                      if (parseCode(e.target.value)) e.currentTarget.blur()
                      clearPasswords()
                    }}
                    required
                  />
                  {!!invite && !pasting && (
                    <span>
                      <Check />
                      链接已识别
                    </span>
                  )}
                </label>
              )}
              {joining && !dav && text.trim() && !invite && !pasting && (
                <p role="alert">链接不完整，请重新复制配对链接。</p>
              )}
              {!joining && !dav && !custom ? (
                <button type="button" className="dav-row dav-select" onClick={() => chooseDirectory(true)}>
                  <Server />
                  网盘目录<span>我的坚果云</span>
                  <ChevronRight />
                </button>
              ) : (
                <div className="dav-dir" role="group" aria-label="WebDAV 服务器">
                  <Server />
                  <span className="dav-name">
                    网盘目录
                    {!joining && !dav && (
                      <button
                        type="button"
                        onClick={() => {
                          chooseDirectory(false)
                          setDirectory(showDirectory(defaultDav))
                          if (secret.current) secret.current.value = ''
                        }}
                      >
                        使用坚果云
                      </button>
                    )}
                  </span>
                  {joining || dav ? (
                    <span dir="ltr">{dav || invite ? showDirectory(url) : '从配对链接读取'}</span>
                  ) : (
                    <input
                      aria-label="网盘目录"
                      value={directory}
                      type="url"
                      autoCapitalize="none"
                      placeholder="https://"
                      spellCheck={false}
                      onChange={(e) => {
                        setDirectory(e.target.value)
                        if (secret.current) secret.current.value = ''
                      }}
                      required
                    />
                  )}
                </div>
              )}
              {customHost && (
                <>
                  <p className="hint">登录时账号和应用密码将发往下方服务器。请核对域名，确认信任后勾选。</p>
                  <button
                    type="button"
                    className="dav-row dav-select dav-trust"
                    aria-label={'信任服务器 ' + customHost}
                    aria-pressed={trusted}
                    onClick={() => {
                      clearPasswords()
                      trust(!trusted)
                    }}
                  >
                    <ShieldCheck />
                    <bdi>{customHost}</bdi>
                    {trusted ? <CircleCheck /> : <Circle />}
                  </button>
                </>
              )}
              <label>
                <UserRound />
                账号
                <input
                  autoComplete="username"
                  value={dav?.user ?? account}
                  readOnly={!!dav}
                  disabled={!!customHost && !trusted}
                  onChange={(e) => identify(e.target.value)}
                  autoCapitalize="none"
                  placeholder="网盘账号"
                  required
                />
              </label>
              <label>
                <KeyRound />
                应用密码
                <input
                  type="password"
                  autoComplete="off"
                  ref={secret}
                  disabled={!!customHost && !trusted}
                  placeholder="WebDAV 应用密码"
                  required
                />
              </label>
              <p className="hint">
                {joining && !dav && !invite
                  ? '请先粘贴链接，核对网盘地址后再登录。'
                  : url.startsWith('https://dav.jianguoyun.com/')
                    ? '在坚果云「账户信息 → 安全选项 → 第三方应用管理」中生成应用密码。'
                    : '请核对上方服务器地址，只在你信任的网盘上输入凭据。使用已有的可写目录。'}
              </p>
              {!joining && !dav && (
                <button
                  type="button"
                  className="dav-row dav-toggle"
                  role="switch"
                  aria-checked={secure}
                  disabled={busy}
                  onClick={() => {
                    setSecure(!secure)
                    report('')
                  }}
                >
                  <LockKeyhole />
                  加密同步
                  <i aria-hidden="true" />
                </button>
              )}
              {locked && (
                <>
                  <label>
                    <LockKeyhole />
                    同步口令
                    <input
                      type="password"
                      autoComplete="off"
                      required={!dav}
                      ref={phrase}
                      disabled={!!customHost && !trusted}
                      placeholder={dav ? '留空沿用本机密钥' : joining ? '创建空间时的口令' : '至少 10 个字符'}
                    />
                  </label>
                  {!dav && !joining && (
                    <label>
                      <ShieldCheck />
                      确认口令
                      <input
                        type="password"
                        autoComplete="off"
                        required
                        ref={repeat}
                        placeholder="再输入一次"
                      />
                    </label>
                  )}
                  <p className="hint">
                    {dav
                      ? '只更新网盘密码时无需填写。若本机密钥失效，请输入原同步口令。'
                      : joining
                        ? '口令由创建空间的设备设置，与网盘应用密码不同。'
                        : '进度、所选内容与备份上传前在本机加密。请另存同步口令，换机时需要，丢失后无法找回。'}
                  </p>
                </>
              )}
              <button
                className="primary full"
                disabled={working || !!(!dav && joining && !invite) || (!!customHost && !trusted)}
              >
                {working ? '正在连接…' : dav ? '验证并更新' : joining ? '连接并同步' : '生成配对链接'}
              </button>
              {dav && (
                <button type="button" className="dav-row" onClick={() => settings(false)}>
                  取消
                </button>
              )}
            </form>
          </>
        )}
        {(error || davMessage) && (
          <p ref={alert} role="alert">
            {error || davMessage}
          </p>
        )}
        <p className="hint dav-policy">
          默认只同步阅读进度，其他内容需在每台设备上分别开启。AI 密钥和网盘密码不写入同步文件。
          {dav &&
            !dav.secure &&
            '当前空间未额外加密。如需加密，请先同步并保存配对链接，断开后创建加密空间。原文件仍在网盘。'}
        </p>
      </div>
    </Drawer>
  )
}
