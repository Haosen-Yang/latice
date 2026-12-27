import { uiText, interfaceLocale } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  Check,
  Circle,
  CircleCheck,
  ChevronRight,
  FilePenLine,
  TextCursorInput,
} from 'lucide-react'
import type { Prefs } from '../Panels'
import type { Space } from '../webdav'
import { syncFailure } from './dav-history'
import { historyOf, type Scope, type Version } from './vault'
import {
  saveCloud,
  selectedRestore,
  previewCloud,
  applyCloud,
  automaticKey,
  describe,
  matches,
  undoPrefs,
  stopBackup,
  type Plan,
} from './cloud'
import { BookScope } from './BookScope'
import './cloud.css'

const scopeRows = [
  ['notes', FilePenLine, '笔记与书签', '含手写、图片、批注、笔记本和智能规则'],
  ['books', BookOpen, '导入的图书', '含原文件、封面与分组，不含内置书'],
  ['prefs', TextCursorInput, '阅读设置', '通用排版、配色与手势，不含本地字体'],
] as const
const short = (time: number) =>
  new Date(time).toLocaleString(interfaceLocale(), {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
const bytes = (v: Version) => {
  const n = Object.values(v.assets).reduce((sum, a) => sum + a.size, 0)
  return n < 1048576 ? Math.ceil(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB'
}
const initial = { notes: true, books: false, prefs: false }
export default function CloudLibrary({
  profile,
  applyPrefs,
}: {
  profile: Space
  applyPrefs?: (p: Prefs) => void
}) {
  const [selection, choose] = useState(initial)
  const [versions, setVersions] = useState<Version[]>()
  const [chosen, select] = useState<Version>()
  const [fullPlan, preview] = useState<Plan>()
  const [picked, pick] = useState<ReadonlySet<string>>()
  const [receiving, receive] = useState<ReadonlySet<string>>()
  const [verify, check] = useState(false)
  const plan = fullPlan && selectedRestore(fullPlan, receiving)
  const candidates = fullPlan?.rows.filter((row) => !row.existed).map((row) => row.book)
  const [busy, report] = useState('')
  const [notice, notify] = useState('')
  const [error, warn] = useState('')
  const [daily, setDaily] = useState(() => localStorage.getItem(automaticKey) === matches(profile))
  const [ask, confirm] = useState(false)
  const [saving, setSaving] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const message = useRef<HTMLParagraphElement>(null)
  const active = Object.values(selection).some(Boolean) && (chosen || !selection.books || picked?.size !== 0)
  const checked = Number(localStorage.getItem(automaticKey + '-checked') || 0)
  const last = localStorage.getItem(automaticKey + '-message')
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    const sheet = body.current?.closest('.sheet-body')
    if (sheet) sheet.scrollTop = 0
  }, [chosen, versions, fullPlan])
  useEffect(() => {
    if (error || notice || busy) message.current?.scrollIntoView({ block: 'nearest' })
  }, [error, notice, !!busy])
  function reset() {
    notify('')
    warn('')
    preview(undefined)
    receive(undefined)
    pick(undefined)
    check(false)
    select(undefined)
    choose(initial)
    confirm(false)
  }
  async function run(action: (signal: AbortSignal) => Promise<void>) {
    if (controller.current) return
    const handle = new AbortController()
    controller.current = handle
    notify('')
    warn('')
    report('正在准备…')
    try {
      await action(handle.signal)
    } catch (e) {
      if (chosen) syncFailure('备份恢复', e)
      warn(e instanceof Error && e.name !== 'AbortError' ? e.message : '已停止，之前的备份仍然保留。')
    } finally {
      controller.current = null
      report('')
      setSaving(false)
    }
  }
  function auto(on: boolean) {
    if (on) localStorage.setItem(automaticKey, matches(profile))
    else {
      localStorage.removeItem(automaticKey)
      localStorage.removeItem(automaticKey + '-checked')
      localStorage.removeItem(automaticKey + '-message')
      stopBackup()
    }
    confirm(false)
    setDaily(on)
  }
  function list() {
    void run(async () => {
      const fetched = await historyOf(profile)
      setVersions(fetched.versions)
    })
  }
  const toggle = (key: Scope) => choose({ ...selection, [key]: !selection[key] })
  return (
    <div className="dav vault" ref={body}>
      <div className="choices" role="group" aria-label={uiText('网盘操作')}>
        <button
          className={!versions ? 'chosen' : ''}
          aria-pressed={!versions}
          disabled={!!busy}
          onClick={() => {
            reset()
            setVersions(undefined)
          }}
        >
          {uiText('备份本机')}
        </button>
        <button
          className={versions ? 'chosen' : ''}
          aria-pressed={!!versions}
          disabled={!!busy}
          onClick={() => {
            reset()
            list()
          }}
        >
          {uiText('从网盘恢复')}
        </button>
      </div>
      {versions && !chosen ? (
        <>
          <h3>{uiText('历史备份')}</h3>
          <p className="hint">
            {versions.length ? uiText('选择一个版本，预览后再导入。') : uiText('当前空间还没有已完成的备份。')}
          </p>
          {versions.map((v) => (
            <button
              className="dav-row"
              key={v.id}
              disabled={!!busy}
              onClick={() => {
                reset()
                select(v)
                choose({
                  notes: !!v.assets.notes,
                  books: !!v.assets.books,
                  prefs: !!v.assets.prefs && !v.assets.books && !v.assets.notes && !!applyPrefs,
                })
              }}
            >
              <span>
                {short(v.at)}
                <small>
                  {describe(v)} · {bytes(v)}
                </small>
              </span>
              <ChevronRight />
            </button>
          ))}
        </>
      ) : (
        <>
          <h3>{chosen ? short(chosen.at) : uiText('备份内容')}</h3>
          {chosen && (
            <button className="vault-back" disabled={!!busy} onClick={reset}>
              {uiText('返回历史备份')}
            </button>
          )}
          {!plan && (
            <>
              {scopeRows.map(([key, Icon, title, detail]) => {
                if (chosen && !chosen.assets[key]) return null
                if (chosen && key === 'prefs' && !applyPrefs) return null
                const On = selection[key] ? CircleCheck : Circle
                return (
                  <button
                    key={key}
                    type="button"
                    className="dav-row"
                    aria-pressed={selection[key]}
                    aria-label={uiText(title)}
                    disabled={!!busy}
                    onClick={() => toggle(key)}
                  >
                    <Icon />
                    <span>
                      {uiText(title)}
                      <small>{detail}</small>
                    </span>
                    <On />
                  </button>
                )
              })}
              {!chosen && selection.books && <BookScope selected={picked} choose={pick} busy={!!busy} />}
              {!chosen && (
                <button
                  type="button"
                  className="dav-row"
                  aria-pressed={verify}
                  disabled={!!busy}
                  onClick={() => check(!verify)}
                >
                  <span>
                    {uiText('上传时校验')}
                    <small>{uiText('回读所选内容，缺失时从本机补回。会增加流量。')}</small>
                  </span>
                  {verify ? <CircleCheck /> : <Circle />}
                </button>
              )}
              <p className="hint">
                {chosen
                  ? uiText('预览会下载并校验所选内容。确认前不会改动本机。')
                  : (profile.secure
                      ? uiText('勾选内容在本机加密后上传。')
                      : uiText('仅上传勾选内容到当前网盘，未额外加密。')) +
                    uiText('每次限 96 MiB，最多保留 32 个版本，优先保留各类最近备份。旧文件块不会自动删除。')}
              </p>
              {busy ? null : chosen ? (
                <button
                  className="primary full"
                  disabled={!active}
                  onClick={() =>
                    void run(async (signal) =>
                      preview(await previewCloud(profile, chosen, selection, report, signal)),
                    )
                  }
                >
                  {uiText('预览恢复内容')}
                </button>
              ) : (
                <button
                  className="primary full"
                  disabled={!active}
                  onClick={() =>
                    void run(async () => {
                      setSaving(true)
                      notify(await saveCloud(profile, selection, report, { verify, bookIds: picked }))
                    })
                  }
                >
                  {uiText('立即备份')}
                </button>
              )}
            </>
          )}
          {plan && (
            <>
              {candidates && candidates.length > 0 && (
                <BookScope items={candidates} selected={receiving} choose={receive} busy={!!busy} />
              )}
              <p className="vault-total">
                {uiText('新增')} {plan.added} {uiText('本图书 ·')} {plan.notes} {uiText('条笔记与书签')}
              </p>
              <p className="hint">
                {uiText('保留本机已有图书、阅读进度和笔记，不恢复回收站中的记录。')}
                {plan.organizer &&
                  uiText('另合并 ') + plan.organizer.folders + uiText(' 个笔记本、') + plan.organizer.rules + uiText(' 条智能规则。')}
                {plan.skipped > 0 && uiText('跳过 ') + plan.skipped + uiText(' 条已有编号。')}
                {plan.copies > 0 && uiText('其中 ') + plan.copies + uiText(' 条与本机版本不同，将另存为副本。')}
                {plan.missing > 0 && uiText('缺少 ') + plan.missing + uiText(' 本关联图书，请先导入相同文件。')}
                {plan.settings && uiText('所选阅读设置将覆盖当前设置，可撤销一次。')}
              </p>
              <button
                className="primary full"
                disabled={!!busy || !(plan.added || plan.notes || plan.settings || plan.organizer)}
                onClick={() =>
                  void run(async () => {
                    const result = await applyCloud(plan, profile, applyPrefs)
                    reset()
                    setVersions(undefined)
                    notify(result)
                  })
                }
              >
                {uiText('确认导入')}
              </button>
              <button
                className="dav-row"
                disabled={!!busy}
                onClick={() => {
                  preview(undefined)
                }}
              >
                {uiText('重新选择')}
              </button>
            </>
          )}
        </>
      )}
      <p ref={message} className="vault-status" role={error ? 'alert' : 'status'}>
        {error || busy || uiText(notice)}
      </p>
      {busy && (saving || (!plan && chosen)) && (
        <button className="dav-row" onClick={() => (saving ? stopBackup() : controller.current?.abort())}>
          {uiText('停止传输')}
        </button>
      )}
      {!versions && (
        <>
          <button className="dav-row" disabled={!!busy} onClick={() => (daily ? auto(false) : confirm(!ask))}>
            <span>
              {uiText('每天自动备份笔记')}
              <small>{daily ? uiText('已开启 · 轻点停用') : uiText('仅限此设备 · 默认关闭')}</small>
            </span>
            {daily ? <Check /> : <ChevronRight />}
          </button>
          {ask && (
            <>
              <p className="hint">
                {uiText('使用应用时，每 24 小时将已保存的笔记、书签、批注及笔记图片备份到此网盘。可能使用移动数据。草稿和回收站不会上传。')}
              </p>
              <div className="dav-split">
                <button onClick={() => confirm(false)}>{uiText('取消')}</button>
                <button onClick={() => auto(true)}>{uiText('开启自动备份')}</button>
              </div>
            </>
          )}
          {daily && (
            <p className="hint">
              {checked ? uiText('最近检查 ') + short(checked) + ' · ' : ''}
              {last || uiText('下次在前台检查时自动备份。')}
            </p>
          )}
          {applyPrefs && localStorage.getItem('latice-before-restore') && (
            <button
              className="dav-row"
              disabled={!!busy}
              onClick={() =>
                void run(async () => {
                  undoPrefs(applyPrefs)
                  notify(uiText('已撤销上次阅读设置恢复'))
                })
              }
            >
              {uiText('撤销上次阅读设置恢复')}
            </button>
          )}
        </>
      )}
    </div>
  )
}
