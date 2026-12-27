import { uiText, interfaceLocale } from './i18n'
import { useState, useMemo } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Day } from './reading-time'
import type { Book } from './library'
import { Cover } from './BookCover'
import { annualReading, annualGoal } from './annual-reading'
import './annual.css'

function format(t: number) {
  const min = Math.floor(t / 60000)
  if (!min) return t ? '不足 1 分钟' : '0 分钟'
  if (min < 60) return min + ' 分钟'
  return Math.floor(min / 60) + ' 小时' + (min % 60 ? ' ' + (min % 60) + ' 分' : '')
}
function Goal({ year, done, editable }: { year: number; done: number; editable: boolean }) {
  const key = 'latice-books-goal-' + year
  const [goal, change] = useState(() => annualGoal(localStorage.getItem(key)))
  const [value, edit] = useState<string>()
  const [error, fail] = useState(false)
  function save(next: number) {
    try {
      if (next) localStorage.setItem(key, String(next))
      else localStorage.removeItem(key)
      change(next)
      edit(undefined)
    } catch {
      fail(true)
    }
  }
  return (
    <div className="annual-target">
      <div className="annual-heading">
        <strong>
          {uiText('读完')} {done}
          {!!goal && <small> / {goal}</small>} {uiText('本')}
        </strong>
        {editable && (
          <button
            type="button"
            onClick={() => {
              fail(false)
              edit(value === undefined ? (goal ? String(goal) : '') : undefined)
            }}
          >
            {value !== undefined ? uiText('取消') : goal ? uiText('调整目标') : uiText('设置年度目标')}
          </button>
        )}
      </div>
      {!!goal && (
        <>
          <div
            className="annual-track"
            role="progressbar"
            aria-label={uiText('年度目标')}
            aria-valuenow={Math.min(goal, done)}
            aria-valuemin={0}
            aria-valuemax={goal}
          >
            <span style={{ width: Math.min((done * 100) / goal, 100) + '%' }} />
          </div>
          {done >= goal && (
            <p className="annual-achieved">
              {uiText('已达成年度目标')}{done > goal ? uiText('，多读了 ') + (done - goal) + uiText(' 本') : ''}
            </p>
          )}
        </>
      )}
      {value !== undefined && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (annualGoal(value)) save(annualGoal(value))
          }}
        >
          <input
            type="text"
            aria-label={uiText('年度读完本数')}
            maxLength={4}
            inputMode="numeric"
            placeholder={uiText('计划读完几本？')}
            value={value}
            onChange={(e) => edit(e.target.value.normalize('NFKC').replace(/[^0-9]/g, ''))}
          />
          <button type="submit" disabled={!annualGoal(value)}>
            {uiText('保存')}
          </button>
          {!!goal && (
            <button type="button" onClick={() => save(0)}>
              {uiText('不设目标')}
            </button>
          )}
        </form>
      )}
      {error && <p role="alert">{uiText('无法保存目标，请检查本机空间。')}</p>}
    </div>
  )
}
export default function AnnualReport({
  log,
  books,
  open,
  month,
}: {
  log: Record<string, Day>
  books: Book[]
  open: (book: Book) => void
  month: (step: number) => void
}) {
  const now = new Date(),
    today = now.getFullYear()
  const [year, move] = useState(today)
  const [limit, more] = useState(8)
  const { days, read, total, finished, months } = useMemo(
    () => annualReading(year, log, books),
    [year, log, books],
  )
  const max = Math.max(1, ...months.map((m) => m.time))
  return (
    <div className="annual">
      <div className="time-week">
        <button
          aria-label={uiText('上一年')}
          disabled={year <= 1900}
          onClick={() => {
            move(year - 1)
            more(8)
          }}
        >
          <ChevronLeft />
        </button>
        <strong>{year} {uiText('年')}</strong>
        <button
          aria-label={uiText('下一年')}
          disabled={year >= today}
          onClick={() => {
            move(year + 1)
            more(8)
          }}
        >
          <ChevronRight />
        </button>
      </div>
      <Goal key={year} year={year} done={finished.length} editable={year === today} />
      <p className="annual-caption">{uiText('按当前书库里的读完日期统计。')}</p>
      {!!finished.length && (
        <details>
          <summary>
            {uiText('已读书单 ·')} {finished.length} {uiText('本')}<ChevronRight size={16} />
          </summary>
          {finished.slice(0, limit).map((book) => (
            <button className="time-title" key={book.id} onClick={() => open(book)}>
              <Cover book={book} />
              <span className="cut">{book.title}</span>
              <span>
                {new Date(book.finishedAt!).toLocaleDateString(interfaceLocale(), { month: 'numeric', day: 'numeric' })}
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
          {limit < finished.length && (
            <button className="annual-more" onClick={() => more(limit + 20)}>
              {uiText('查看更多')}
            </button>
          )}
        </details>
      )}
      <div className="annual-heading">
        <strong>{format(total)}</strong>
      </div>
      <p className="annual-caption">
        {uiText('本机共阅读')} {days} {uiText('天 · 打开')} {read} {uiText('本书')}
      </p>
      <div className="annual-chart">
        {months.map(({ days, time }, i) => {
          const ahead = (year - today) * 12 + i - now.getMonth()
          if (ahead > 0) return null
          return (
            <button
              key={i}
              type="button"
              aria-label={i + 1 + uiText(' 月，阅读 ') + days + uiText(' 天，') + format(time)}
              onClick={() => month(ahead)}
            >
              <span>{i + 1} {uiText('月')}</span>
              <span className="annual-track">
                <span style={{ width: (100 * time) / max + '%' }} />
              </span>
              <small>{time ? format(time) : '—'}</small>
              <ChevronRight size={14} />
            </button>
          )
        })}
      </div>
    </div>
  )
}
