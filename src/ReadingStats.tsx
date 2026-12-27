import { uiText } from './i18n'
import { android } from './android'
import { Cover } from './BookCover'
import { useState, useEffect } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown, Check, Trash2 } from 'lucide-react'
import { Drawer } from './Panels'
import {
  dayKey,
  shifted,
  weekOf,
  readingLog,
  resetLog,
  streak,
  sum,
  isCounting,
  type Day,
} from './reading-time'
import type { Book } from './library'
import './reading-stats.css'
import './phone-stats.css'
import AnnualReport from './AnnualReport'
const unit = 60000
function duration(t: number) {
  const m = Math.floor(t / unit)
  return m >= 60
    ? Math.floor(m / 60) + ' 小时 ' + (m % 60) + ' 分钟'
    : m
      ? m + ' 分钟'
      : t
        ? Math.max(1, Math.floor(t / 1000)) + ' 秒'
        : '0 分钟'
}
function short(d: Date) {
  return d.getMonth() + 1 + '月' + d.getDate() + '日'
}
export function ReadingStats({
  books,
  open,
  close,
  back,
}: {
  books: Book[]
  open: (b: Book) => void
  close: () => void
  back?: () => void
}) {
  const [log, show] = useState<Record<string, Day>>({})
  const [calendar, toggleCalendar] = useState(false)
  const [annual, showYear] = useState(false)
  const [month, stepMonth] = useState(0)
  const [week, move] = useState(0)
  const [focus, select] = useState('')
  const [goal, setGoal] = useState(() => Number(localStorage.getItem('moyu-goal')) || 20)
  const [on, enable] = useState(isCounting)
  const [confirm, ask] = useState(false)
  const [error, report] = useState('')
  useEffect(() => {
    readingLog()
      .then(show)
      .catch(() => report('无法打开本机阅读记录。'))
  }, [])
  const now = new Date()
  const today = dayKey(now)
  const first = new Date(now.getFullYear(), now.getMonth() + month, 1)
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const recent = calendar
    ? Array.from({ length: days }, (_, i) => shifted(first, i))
    : weekOf(shifted(now, week * 7))
  const times = recent.map((d) => sum(log[dayKey(d)]))
  const max = Math.max(goal * unit, ...times)
  const accumulated: Day = {}
  for (const d of recent) {
    if (focus && dayKey(d) !== focus) continue
    for (const [id, t] of Object.entries(log[dayKey(d)] || {})) accumulated[id] = (accumulated[id] || 0) + t
  }
  const sorted = books.filter((b) => accumulated[b.id]).sort((a, b) => accumulated[b.id] - accumulated[a.id])
  const elapsed = sum(log[today])

  function noRecords() {
    if (sum(accumulated)) return '此时段阅读的书已从书库移除。'
    if (!android) return '还没有记录。打开一本书，即可开始计时。'
    if (!on) return '阅读计时已关闭。'
    return focus || week ? '这段时间没有阅读记录。' : '打开一本书，即可开始计时。'
  }
  const target = (
    <select
      aria-label={uiText('每日阅读目标')}
      value={goal}
      onChange={(e) => {
        setGoal(Number(e.target.value))
        localStorage.setItem('moyu-goal', e.target.value)
        window.dispatchEvent(new Event('latice-reading-changed'))
      }}
    >
      {[5, 10, 15, 20, 30, 45, 60, 90, 120].map((n) => (
        <option key={n} value={n}>
          {n} {uiText('分钟')}
        </option>
      ))}
    </select>
  )
  function step(n: number) {
    move(week + n)
    select('')
  }
  return (
    <Drawer kind="stats" back={back} title={uiText('阅读记录')} close={close} done>
      <div className="time-log">
        <section className="day-summary">
          <div className="today-time">
            <div className="goal-ring">
              <svg
                viewBox="0 0 100 100"
                role="img"
                aria-label={uiText('今日目标完成 ') + Math.floor((elapsed * 100) / (goal * unit)) + '%'}
              >
                <circle cx="50" cy="50" r="43" stroke="var(--soft-fill)" />
                <circle
                  cx="50"
                  cy="50"
                  r="43"
                  stroke="var(--primary)"
                  pathLength="100"
                  strokeDasharray={Math.min(100, (elapsed * 100) / (goal * unit)) + ' 100'}
                  strokeLinecap={elapsed ? 'round' : 'butt'}
                  transform="rotate(-90 50 50)"
                />
              </svg>

              {android ? (
                <div className="goal-text">
                  <span>{uiText('今日阅读')}</span>
                  <strong data-long={elapsed >= unit * 1000} aria-label={duration(elapsed)}>
                    {elapsed && elapsed < unit
                      ? Math.max(1, Math.floor(elapsed / 1000))
                      : Math.floor(elapsed / unit)}
                    <small>{elapsed && elapsed < unit ? uiText('秒') : uiText('分钟')}</small>
                  </strong>
                  <label>
                    {uiText('目标')} {goal} {uiText('分钟')} <ChevronDown size={14} />
                    {target}
                  </label>
                </div>
              ) : (
                <span aria-hidden="true">
                  {Math.min(100, Math.floor((elapsed * 100) / (goal * unit)))}
                  <small>%</small>
                </span>
              )}
            </div>
            {!android && (
              <div>
                <span>{uiText('今天已读')}</span>
                <strong>{duration(elapsed)}</strong>
                <label>{uiText('每日目标')} {target}</label>
              </div>
            )}
          </div>
          <div className="time-milestones">
            <div>
              <strong>{streak(log, now)} {uiText('天')}</strong>{uiText('连续阅读')}
            </div>
            <div>
              <strong>{Object.keys(log).length} {uiText('天')}</strong>{uiText('累计阅读')}
            </div>
            <div>
              <strong>{books.filter((b) => b.finishedAt).length} {uiText('本')}</strong>{uiText('已读完')}
            </div>
          </div>
        </section>
        <section className="week-report">
          {android && (
            <div className="stats-switch">
              {['周', '月', '年'].map((x, i) => (
                <button
                  key={x}
                  onClick={() => {
                    toggleCalendar(i === 1)
                    showYear(i === 2)
                    select('')
                  }}
                  aria-pressed={i === (annual ? 2 : Number(calendar))}
                >
                  {x}
                </button>
              ))}
            </div>
          )}
          {annual ? (
            <AnnualReport
              log={log}
              books={books}
              open={open}
              month={(n) => {
                showYear(false)
                toggleCalendar(true)
                stepMonth(n)
                select('')
              }}
            />
          ) : (
            <>
              {calendar ? (
                <>
                  <div className="time-week">
                    <button
                      aria-label={uiText('上一月')}
                      onClick={() => {
                        stepMonth(month - 1)
                        select('')
                      }}
                    >
                      <ChevronLeft />
                    </button>
                    <strong>
                      {first.getFullYear()} {uiText('年')} {first.getMonth() + 1} {uiText('月')}
                    </strong>
                    <button
                      aria-label={uiText('下一月')}
                      disabled={!month}
                      onClick={() => {
                        stepMonth(month + 1)
                        select('')
                      }}
                    >
                      <ChevronRight />
                    </button>
                  </div>
                  <div className="stats-month">
                    {[...'一二三四五六日'].map((d) => (
                      <span key={d}>{d}</span>
                    ))}
                    {recent.map((d, i) => {
                      const key = dayKey(d)
                      return (
                        <button
                          key={key}
                          onClick={() => select(focus === key ? '' : key)}
                          aria-pressed={focus === key}
                          aria-label={short(d) + '，' + duration(times[i])}
                          disabled={key > today}
                          style={{ gridColumnStart: i ? undefined : ((first.getDay() + 6) % 7) + 1 }}
                        >
                          <span
                            style={{
                              background: times[i]
                                ? 'color-mix(in srgb,var(--fg) ' +
                                  Math.round(Math.min(35, 7 + (28 * times[i]) / (goal * unit))) +
                                  '%, transparent)'
                                : undefined,
                            }}
                          >
                            {i + 1}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </>
              ) : (
                <>
                  <div className="time-week">
                    <button aria-label={uiText('上一周')} onClick={() => step(-1)}>
                      <ChevronLeft />
                    </button>
                    <strong>
                      {short(recent[0])} – {short(recent[6])}
                    </strong>
                    <button aria-label={uiText('下一周')} disabled={!week} onClick={() => step(1)}>
                      <ChevronRight />
                    </button>
                  </div>
                  <div className="time-days" data-empty={!times.some(Boolean)}>
                    {recent.map((d, i) => {
                      const key = dayKey(d)
                      return (
                        <button
                          key={key}
                          data-today={key === today}
                          aria-pressed={key === focus}
                          aria-label={
                            short(d) +
                            '，' +
                            duration(times[i]) +
                            (android && times[i] >= goal * unit ? uiText('，已达标') : '')
                          }
                          disabled={key > today}
                          onClick={() => select(key === focus ? '' : key)}
                        >
                          <span>
                            {times[i] ? (times[i] < unit ? '<1' : Math.floor(times[i] / unit)) : ''}
                          </span>
                          <i data-read={!!times[i]}>
                            <b style={{ height: Math.max(times[i] ? 4 : 0, (times[i] / max) * 100) + '%' }} />
                            {times[i] >= goal * unit && (!android || times[i] / max >= 0.3) && (
                              <Check size={13} />
                            )}
                          </i>
                          <span>{key === today ? uiText('今') : '一二三四五六日'[i]}</span>
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
              <h3>
                <span>
                  {focus
                    ? short(recent.find((d) => dayKey(d) === focus)!)
                    : calendar
                      ? month
                        ? uiText('该月合计')
                        : uiText('本月合计')
                      : week
                        ? uiText('该周合计')
                        : uiText('本周已读')}
                </span>
                {!android && ' · '}
                {duration(sum(accumulated))}
              </h3>
              {sorted.map((b) => (
                <button className="time-title" key={b.id} onClick={() => open(b)}>
                  <Cover book={b} />
                  <span className="cut">{b.title}</span>
                  <span>{duration(accumulated[b.id])}</span>
                  <ChevronRight size={15} />
                </button>
              ))}
              {!sorted.length && <p className="hint">{noRecords()}</p>}
            </>
          )}
        </section>
        <div className="pref-list">
          <label className="time-toggle row">
            {uiText('记录阅读时间')}
            <input
              type="checkbox"
              checked={on}
              onChange={(e) => {
                localStorage.setItem('moyu-time-off', String(!e.target.checked))
                enable(e.target.checked)
                window.dispatchEvent(new Event('latice-reading-changed'))
              }}
            />
          </label>
        </div>
        <p className="hint">
          {android
            ? uiText('切到后台、打开面板或闲置 3 分钟后暂停。')
            : uiText('仅统计本机前台阅读时间。打开面板、切到后台或 3 分钟没有操作时暂停。点柱形可按天查看，数字以分钟计。')}
        </p>
        {error && <p role="alert">{uiText(error)}</p>}
        {Object.keys(log).length > 0 &&
          (confirm ? (
            <div className="row">
              <button className="secondary" onClick={() => ask(false)}>
                {uiText('取消')}
              </button>
              <button
                className="primary danger"
                onClick={async () => {
                  try {
                    await resetLog()
                    window.dispatchEvent(new Event('latice-reading-changed'))
                    show({})
                    ask(false)
                    step(-week)
                  } catch {
                    report('无法清空记录。')
                  }
                }}
              >
                {uiText('确认清空时长')}
              </button>
            </div>
          ) : (
            <button className="time-clear" onClick={() => ask(true)}>
              <Trash2 size={16} />
              {uiText('清空本机时长')}
            </button>
          ))}
      </div>
    </Drawer>
  )
}
